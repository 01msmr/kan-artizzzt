import type * as THREE from 'three';
import type { Segment, SegmentPainter } from './painter';

/** Gespeicherte Werte je Segment: ax ay bx by r0 r1 flow | r g b | prevDx prevDy prevLen | angle aspect | seed soft grain | Kegel: poseA(3) poseB(3) beta reach */
export const STRIDE = 26;

interface Entry { id: number; group: number; kind: 'paint' | 'clear'; data: Float32Array }

/**
 * Strichprotokoll für Undo/Redo. Statt Bild-Snapshots (16 MB pro Stück) werden die Segmente gespeichert (72 Byte) und bei Undo
 * neu gezeichnet. Die Zufallswerte (Seeds) werden mitgespeichert, die Wiederholung ergibt deshalb exakt die gleichen Pixel.
 * Ältere Gruppen jenseits von `maxGroups` werden in einen Checkpoint eingebrannt (ein zusätzliches Ziel) und sind nicht mehr rückgängig zu machen.
 * Eine Gruppe = ein Strich samt seiner Drips. Leeren des Posters ist ein eigener Eintrag und damit ebenfalls rückgängig zu machen.
 */
export class PaintHistory {
  private entries: Entry[] = [];
  private redoStack: Entry[][] = [];
  private open = new Map<number, { group: number; data: number[] }>();
  private nextId = 1;
  checkpoint: THREE.WebGLRenderTarget | null = null;

  constructor(private painter: SegmentPainter, public maxGroups = 24) {}

  get groupCount(): number { return new Set(this.entries.map((e) => e.group)).size; }
  get canUndo(): boolean { return this.entries.length > 0; }
  get canRedo(): boolean { return this.redoStack.length > 0; }

  /** Neuen Strich beginnen. `group`: zu welchem Strich er gehört (Drips gehören zum Strich, der sie ausgelöst hat). */
  begin(group?: number): number {
    const id = this.nextId++;
    this.open.set(id, { group: group ?? id, data: [] });
    return id;
  }

  /** Segment aufzeichnen, direkt NACH `painter.add` aufrufen (der Seed wird von dort übernommen). */
  record(id: number, s: Segment, soft: number, grain: number): void {
    const o = this.open.get(id);
    if (!o) return;
    o.data.push(s.ax, s.ay, s.bx, s.by, s.r0, s.r1, s.flow, s.color.r, s.color.g, s.color.b,
      s.prevDx ?? 0, s.prevDy ?? 0, s.prevLen ?? 0, s.angle ?? 0, s.aspect ?? 1, this.painter.lastSeed, soft, grain,
      ...(s.poseA ?? [0, 0, 0]), ...(s.poseB ?? s.poseA ?? [0, 0, 0]), s.beta ?? 0, s.reach ?? 0);
  }

  /** Strich abschließen und ins Protokoll aufnehmen (löscht den Redo-Stapel). */
  commit(id: number): void {
    const o = this.open.get(id);
    if (!o) return;
    this.open.delete(id);
    if (o.data.length === 0) return;
    this.push({ id, group: o.group, kind: 'paint', data: new Float32Array(o.data) });
  }

  /** Poster leeren als rückgängig zu machender Eintrag. */
  addClear(): void {
    const id = this.nextId++;
    this.push({ id, group: id, kind: 'clear', data: new Float32Array(0) });
  }

  undo(): boolean {
    if (this.entries.length === 0) return false;
    const g = this.entries[this.entries.length - 1].group;
    this.redoStack.push(this.entries.filter((e) => e.group === g));
    this.entries = this.entries.filter((e) => e.group !== g);
    this.painter.flush();
    this.rebuild();
    return true;
  }

  redo(): boolean {
    const unit = this.redoStack.pop();
    if (!unit) return false;
    this.painter.flush();
    this.entries.push(...unit);
    this.draw(unit, this.painter.rt);
    this.evict();
    return true;
  }

  /** Alles verwerfen (neues Poster). */
  reset(): void {
    this.entries = []; this.redoStack = []; this.open.clear();
    this.checkpoint?.dispose(); this.checkpoint = null;
  }

  dispose(): void { this.reset(); }

  // ---------------- intern ----------------

  private push(e: Entry): void {
    this.entries.push(e);
    this.redoStack = [];
    this.evict();
  }

  /** Zu viele Gruppen: die ältesten in den Checkpoint einbrennen. */
  private evict(): void {
    while (this.groupCount > this.maxGroups) {
      const g = this.entries[0].group;
      const old = this.entries.filter((e) => e.group === g);
      this.entries = this.entries.filter((e) => e.group !== g);
      this.checkpoint ??= this.painter.createTarget();
      this.painter.flush();
      this.draw(old, this.checkpoint);
    }
  }

  /** Canvas aus Checkpoint (oder leer) und allen Einträgen neu aufbauen. */
  private rebuild(): void {
    if (this.checkpoint) this.painter.copyFrom(this.checkpoint); else this.painter.clear();
    this.draw(this.entries, this.painter.rt);
  }

  private draw(list: Entry[], target: THREE.WebGLRenderTarget): void {
    const p = this.painter;
    const prevBrush = p.brush;                    // die Wiederholung darf den Pinsel der laufenden Striche nicht verstellen
    const prevAuto = p.autoTarget;
    p.autoTarget = target;                        // Zwischen-Flushes (Wechsel Segment/Tröpfchen) gehen ins Wiederholungsziel
    let soft = NaN, grain = NaN;
    const color = { r: 0, g: 0, b: 0 } as unknown as THREE.Color;
    for (const e of list) {
      if (e.kind === 'clear') { p.flush(target); p.clear(target); continue; }
      const d = e.data;
      for (let i = 0; i + STRIDE <= d.length; i += STRIDE) {
        if (d[i + 16] !== soft || d[i + 17] !== grain || p.pending >= p.maxSegments) {
          p.flush(target);
          soft = d[i + 16]; grain = d[i + 17];
          p.setBrush(soft, grain);
        }
        color.r = d[i + 7]; color.g = d[i + 8]; color.b = d[i + 9];
        p.add({
          ax: d[i], ay: d[i + 1], bx: d[i + 2], by: d[i + 3], r0: d[i + 4], r1: d[i + 5], flow: d[i + 6], color,
          prevDx: d[i + 10], prevDy: d[i + 11], prevLen: d[i + 12], angle: d[i + 13], aspect: d[i + 14], seed: d[i + 15],
          ...(d[i + 24] > 0 ? { poseA: [d[i + 18], d[i + 19], d[i + 20]], poseB: [d[i + 21], d[i + 22], d[i + 23]], beta: d[i + 24], reach: d[i + 25] } : {}),
        });
      }
    }
    p.flush(target);
    p.autoTarget = prevAuto;
    p.setBrush(prevBrush.soft, prevBrush.grain);
  }
}
