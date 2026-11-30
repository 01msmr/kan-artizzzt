import type * as THREE from 'three';
import type { Segment, SegmentPainter } from './painter';

/** Gespeicherte Werte je Segment (nur für Drips, die nachgezeichnet werden): ax ay bx by r0 r1 flow | r g b | prevDx prevDy prevLen | angle aspect | seed soft grain | Kegel: poseA(3) poseB(3) beta reach */
export const STRIDE = 26;

const MAX_BYTES_DEFAULT = 96 * 1024 * 1024;

/** Fläche, auf die ein Eintrag wirkt: Farbe oder Vorzeichnung (liegt darunter). */
export type Surface = 'paint' | 'sketch';
interface LayerEntry { id: number; group: number; seq: number; kind: 'layer'; surface: Surface; rt: THREE.WebGLRenderTarget; x: number; y: number; w: number; h: number }
interface ClearEntry { id: number; group: number; seq: number; kind: 'clear'; surface: Surface }
type Entry = LayerEntry | ClearEntry;

interface Open {
  group: number;
  data: number[];
  surface: Surface;
  scratch: THREE.WebGLRenderTarget | null;
  release: ((rt: THREE.WebGLRenderTarget) => void) | null;
  bb: { x0: number; y0: number; x1: number; y1: number } | null;
}

const bytesOf = (e: Entry): number => (e.kind === 'layer' ? e.w * e.h * 4 : 0);

/**
 * Undo/Redo mit Ebenen. Jeder Strich wird beim Abschluss als kompakte Textur (nur sein Rahmen) abgelegt, Undo nimmt die Ebene weg und
 * legt die übrigen über den Checkpoint, Redo legt sie wieder auf. Es wird nichts neu berechnet (keine Segmente, keine Tröpfchen): die
 * Kosten hängen nur von der Zahl der Ebenen ab (höchstens `maxGroups`), nicht von der Länge der Striche.
 *
 * Woher die Ebene kommt: Hand-Striche zeichnen parallel in eine Zwischenebene in Canvas-Größe (`scratch`, wird gepoolt), aus der beim
 * Abschluss der Rahmen ausgeschnitten wird. Drips (viele, kurz, nur runde Segmente) werden beim Abschluss aus ihren aufgezeichneten
 * Segmenten in eine kompakte Ebene gezeichnet. Ältere Gruppen jenseits von `maxGroups` oder `maxBytes` werden in den Checkpoint eingebrannt.
 *
 * Die Wiederherstellung ergibt dieselben Pixel bis auf Rundung (±1/255 je Kanal): live wird direkt aufs Canvas gezeichnet, beim Wiederaufbau
 * werden die Ebenen übereinandergelegt. Danach ist der Stand stabil (jeder Wiederaufbau liefert dasselbe).
 * Eine Gruppe = ein Strich samt seiner Drips. „Leeren" ist ein eigener Eintrag und damit ebenfalls rückgängig zu machen.
 */
export class PaintHistory {
  private entries: Entry[] = [];
  private redoStack: Entry[][] = [];
  private open = new Map<number, Open>();
  private nextId = 1;
  /** Abschlussreihenfolge aller Einträge: Die Zeichenreihenfolge folgt ihr, auch wenn eine Gruppe zurückgenommen und wiederholt wird. */
  private nextSeq = 1;
  private checkpoints = new Map<Surface, THREE.WebGLRenderTarget>();
  private painters = new Map<Surface, SegmentPainter>();

  /** `sketch`: optionale zweite Fläche für die Vorzeichnung. Die Historie ist eine gemeinsame Zeitleiste für beide. */
  constructor(painter: SegmentPainter, public maxGroups = 24, public maxBytes = MAX_BYTES_DEFAULT, sketch?: SegmentPainter) {
    this.painters.set('paint', painter);
    if (sketch) this.painters.set('sketch', sketch);
  }

  /** Speicher der Checkpoints (Bytes). */
  get checkpointBytes(): number { let n = 0; for (const c of this.checkpoints.values()) n += c.width * c.height * 4; return n; }

  /** Checkpoint der Farbfläche (eingebrannte ältere Striche). */
  get checkpoint(): THREE.WebGLRenderTarget | null { return this.checkpoints.get('paint') ?? null; }
  private pt(surface: Surface): SegmentPainter { return this.painters.get(surface)!; }

  get groupCount(): number { return new Set(this.entries.map((e) => e.group)).size; }
  get canUndo(): boolean { return this.entries.length > 0; }
  get canRedo(): boolean { return this.redoStack.length > 0; }
  /** Speicher der Ebenen (Bytes), ohne Checkpoint. */
  get layerBytes(): number { return this.entries.reduce((a, e) => a + bytesOf(e), 0) + this.redoStack.flat().reduce((a, e) => a + bytesOf(e), 0); }

  /**
   * Neuen Strich beginnen. `group`: zu welchem Strich er gehört (Drips gehören zum Strich, der sie ausgelöst hat).
   * `scratch`: Zwischenebene in Canvas-Größe, in die der Strich parallel gezeichnet wird; `release` gibt sie nach dem Abschluss zurück.
   */
  begin(group?: number, scratch?: THREE.WebGLRenderTarget | null, release?: (rt: THREE.WebGLRenderTarget) => void, surface: Surface = 'paint'): number {
    const id = this.nextId++;
    this.open.set(id, { group: group ?? id, data: [], surface, scratch: scratch ?? null, release: release ?? null, bb: null });
    return id;
  }

  /** Segment aufzeichnen (Rahmen der Ebene; ohne Zwischenebene auch die Segmentdaten), direkt NACH `painter.add` aufrufen. */
  record(id: number, s: Segment, soft: number, grain: number): void {
    const o = this.open.get(id);
    if (!o) return;
    const cone = (s.beta ?? 0) > 0;
    const pad = cone ? (s.reach ?? 0) + 2 : (Math.max(s.r0, s.r1) + 2) * Math.max(s.aspect ?? 1, 1) + 1;
    const x0 = Math.min(s.ax, s.bx) - pad, x1 = Math.max(s.ax, s.bx) + pad, y0 = Math.min(s.ay, s.by) - pad, y1 = Math.max(s.ay, s.by) + pad;
    const b = o.bb;
    o.bb = b ? { x0: Math.min(b.x0, x0), y0: Math.min(b.y0, y0), x1: Math.max(b.x1, x1), y1: Math.max(b.y1, y1) } : { x0, y0, x1, y1 };
    if (o.scratch) return;
    o.data.push(s.ax, s.ay, s.bx, s.by, s.r0, s.r1, s.flow, s.color.r, s.color.g, s.color.b,
      s.prevDx ?? 0, s.prevDy ?? 0, s.prevLen ?? 0, s.angle ?? 0, s.aspect ?? 1, this.pt(o.surface).lastSeed, soft, grain,
      ...(s.poseA ?? [0, 0, 0]), ...(s.poseB ?? s.poseA ?? [0, 0, 0]), s.beta ?? 0, s.reach ?? 0);
  }

  /** Strich abschließen und als Ebene ins Protokoll aufnehmen (löscht den Redo-Stapel). */
  commit(id: number): void {
    const o = this.open.get(id);
    if (!o) return;
    this.open.delete(id);
    const p = this.pt(o.surface);
    const bb = o.bb;
    if (!bb) { if (o.scratch) o.release?.(o.scratch); return; }
    p.flush();                                                       // alles Anhängige ist jetzt auch in der Zwischenebene
    const x0 = Math.max(0, Math.floor(bb.x0)), y0 = Math.max(0, Math.floor(bb.y0));
    const x1 = Math.min(p.width, Math.ceil(bb.x1)), y1 = Math.min(p.height, Math.ceil(bb.y1));
    const w = x1 - x0, h = y1 - y0;
    if (w <= 0 || h <= 0) { if (o.scratch) { p.clearRegion(o.scratch, 0, 0, p.width, p.height); o.release?.(o.scratch); } return; }
    let rt: THREE.WebGLRenderTarget;
    if (o.scratch) {
      rt = p.crop(o.scratch, x0, y0, w, h);
      p.clearRegion(o.scratch, x0, y0, w, h);
      o.release?.(o.scratch);
    } else {
      if (o.data.length === 0) return;
      rt = this.renderCompact(p, new Float32Array(o.data), x0, y0, w, h);
    }
    this.push({ id, group: o.group, seq: this.nextSeq++, kind: 'layer', surface: o.surface, rt, x: x0, y: y0, w, h });
  }

  /** Poster leeren als rückgängig zu machender Eintrag. */
  addClear(): void {
    const id = this.nextId++;
    this.push({ id, group: id, seq: this.nextSeq++, kind: 'clear', surface: 'paint' });
  }

  undo(): boolean {
    if (this.entries.length === 0) return false;
    const g = this.entries[this.entries.length - 1].group;       // Einträge sind nach Abschluss geordnet: der letzte ist der jüngste
    const unit = this.entries.filter((e) => e.group === g);
    this.redoStack.push(unit);
    this.entries = this.entries.filter((e) => e.group !== g);
    this.flushAll();
    for (const sf of new Set(unit.map((e) => e.surface))) this.rebuild(sf);
    return true;
  }

  redo(): boolean {
    const unit = this.redoStack.pop();
    if (!unit) return false;
    this.flushAll();
    const newest = this.entries.length ? this.entries[this.entries.length - 1].seq : 0;
    this.entries.push(...unit);
    this.entries.sort((a, b) => a.seq - b.seq);
    if (unit[0].seq > newest) this.compose(unit);                // kam nach allem Vorhandenen: einfach auflegen
    else for (const sf of new Set(unit.map((e) => e.surface))) this.rebuild(sf);   // gehört dazwischen (z. B. ein später Drip): von unten neu stapeln
    this.evict();
    return true;
  }

  /** Alles verwerfen (neues Poster). */
  reset(): void {
    for (const e of this.entries) this.dispose1(e);
    for (const u of this.redoStack) for (const e of u) this.dispose1(e);
    for (const o of this.open.values()) if (o.scratch) o.release?.(o.scratch);
    this.entries = []; this.redoStack = []; this.open.clear();
    for (const c of this.checkpoints.values()) c.dispose();
    this.checkpoints.clear();
  }

  dispose(): void { this.reset(); }

  // ---------------- intern ----------------

  private dispose1(e: Entry): void { if (e.kind === 'layer') e.rt.dispose(); }

  private push(e: Entry): void {
    this.entries.push(e);
    for (const u of this.redoStack) for (const x of u) this.dispose1(x);
    this.redoStack = [];
    this.evict();
  }

  /**
   * Zu viele Gruppen oder zu viel Speicher: die ältesten in den Checkpoint einbrennen. Der Checkpoint ist die Grundlage der Zeitleiste und
   * kann nur ein *zeitlicher Anfang* sein: Eingebrannt wird der kürzeste Anfang, der die älteste Gruppe vollständig enthält (ein später Drip
   * kann dafür weitere Einträge dazwischen mitnehmen), sonst läge er im Checkpoint unter Strichen, die live darunter lagen.
   */
  private evict(): void {
    while (this.groupCount > this.maxGroups || (this.groupCount > 1 && this.layerBytes > this.maxBytes)) {
      const last = new Map<number, number>();                      // Gruppe → Index ihres letzten Eintrags
      this.entries.forEach((e, i) => last.set(e.group, i));
      const cut = last.get(this.entries[0].group)!;                // älteste Gruppe vollständig im Anfang
      let end = cut;
      for (let i = 0; i <= end; i++) end = Math.max(end, last.get(this.entries[i].group)!);   // dessen Gruppen ebenfalls vollständig
      if (end >= this.entries.length - 1) break;                                           // würde die ganze Zeitleiste verschlucken (später Drip der ältesten Gruppe): später erneut
      const old = this.entries.slice(0, end + 1);
      this.entries = this.entries.slice(end + 1);
      this.flushAll();
      for (const e of old) {
        let cp = this.checkpoints.get(e.surface);
        if (!cp) { cp = this.pt(e.surface).createTarget(); this.checkpoints.set(e.surface, cp); }
        this.compose([e], cp);
      }
      for (const e of old) this.dispose1(e);
    }
  }

  private flushAll(): void { for (const p of this.painters.values()) p.flush(); }

  /** Fläche aus Checkpoint (oder leer) und allen Ebenen neu aufbauen. */
  private rebuild(surface: Surface): void {
    const p = this.pt(surface);
    const cp = this.checkpoints.get(surface);
    if (cp) p.copyFrom(cp); else p.clear();
    this.compose(this.entries.filter((e) => e.surface === surface));
  }

  /** Ebenen der Reihe nach über ihre Fläche legen (oder über `target`, z. B. den Checkpoint). */
  private compose(list: Entry[], target?: THREE.WebGLRenderTarget): void {
    for (const e of list) {
      const p = this.pt(e.surface);
      if (e.kind === 'clear') p.clear(target ?? p.rt);
      else p.drawLayer(e.rt, e.x, e.y, target ?? p.rt);
    }
  }

  /** Aufgezeichnete Segmente (Drips) in eine kompakte Ebene zeichnen. */
  private renderCompact(p: SegmentPainter, d: Float32Array, x0: number, y0: number, w: number, h: number): THREE.WebGLRenderTarget {
    const rt = p.createLayerTarget(w, h);
    const prevBrush = p.brush, prevAuto = p.autoTarget, prevLayer = p.layerTarget;
    p.layerTarget = null;
    p.autoTarget = rt;
    p.setViewSize(w, h, x0, y0);                  // Körnung hängt an der Canvas-Position, nicht an der Lage in der kompakten Ebene
    let soft = NaN, grain = NaN;
    const color = { r: 0, g: 0, b: 0 } as unknown as THREE.Color;
    for (let i = 0; i + STRIDE <= d.length; i += STRIDE) {
      if (d[i + 16] !== soft || d[i + 17] !== grain || p.pending >= p.maxSegments) {
        p.flush(rt);
        soft = d[i + 16]; grain = d[i + 17];
        p.setBrush(soft, grain);
      }
      color.r = d[i + 7]; color.g = d[i + 8]; color.b = d[i + 9];
      p.add({
        ax: d[i] - x0, ay: d[i + 1] - y0, bx: d[i + 2] - x0, by: d[i + 3] - y0, r0: d[i + 4], r1: d[i + 5], flow: d[i + 6], color,
        prevDx: d[i + 10], prevDy: d[i + 11], prevLen: d[i + 12], angle: d[i + 13], aspect: d[i + 14], seed: d[i + 15],
        ...(d[i + 24] > 0 ? { poseA: [d[i + 18], d[i + 19], d[i + 20]], poseB: [d[i + 21], d[i + 22], d[i + 23]], beta: d[i + 24], reach: d[i + 25] } : {}),
      });
    }
    p.flush(rt);
    p.setViewSize(p.width, p.height, 0, 0);
    p.autoTarget = prevAuto; p.layerTarget = prevLayer;
    p.setBrush(prevBrush.soft, prevBrush.grain);
    return rt;
  }
}
