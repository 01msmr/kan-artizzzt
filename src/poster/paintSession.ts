import * as THREE from 'three';
import { DEFAULT_DRIP, DripSystem } from '../common/drips';
import { PaintHistory } from '../common/history';
import { Stroke, type Segment, type SegmentPainter } from '../common/painter';
import type { ConeSpec } from '../common/cone';

export interface Brush { soft: number; grain: number }

export interface ExtendOpts {
  x: number; y: number;           // Canvas-Pixel
  r: number;                      // Radius in Pixeln (Nebenachse beim Fan)
  flow: number;                   // Deckkraft dieses Frames
  color: THREE.Color | number | string;
  brush: Brush;
  /** Wie leicht Farbe läuft (0 = nie). Kommt vom Sprühkopf. */
  dripFactor?: number;
  angle?: number; aspect?: number;
  /** Kegel-Pinsel: Düsenpose, β und Reichweite (siehe `coneSpec`). Ersetzt dann den runden Fleck. */
  cone?: ConeSpec;
  /** Frames ohne Bewegung, bevor Verweilen Farbe sammelt (Zeigereingabe ≈ 3, Controller 0). */
  dwellFrames?: number;
}

interface Active { stroke: Stroke; id: number; brush: Brush; colorHex: number; layer: THREE.WebGLRenderTarget | null }

/**
 * Alles rund ums Malen auf einem Poster: Striche je Hand, Strichprotokoll (Undo/Redo/Leeren) und Drips.
 * Pinselparameter (weich/körnig) gelten pro Draw: beim Wechsel zwischen Händen wird vorher geflusht.
 */
export class PaintSession {
  readonly history: PaintHistory;
  readonly drips: DripSystem;
  private strokes = new Map<string, Active>();
  private dripStrokes = new Map<number, Active>();
  private brush: Brush = { soft: -1, grain: -1 };
  private cellArea: number;
  /** Zwischenebenen in Canvas-Größe für laufende Hand-Striche (höchstens eine je Hand, wird wiederverwendet). */
  private pool: THREE.WebGLRenderTarget[] = [];

  constructor(readonly painter: SegmentPainter, readonly pxPerM: number, opts: { seed?: number; maxUndoGroups?: number; threshold?: number; dryPerSec?: number } = {}) {
    this.history = new PaintHistory(painter, opts.maxUndoGroups ?? 24);
    this.drips = new DripSystem({
      ...DEFAULT_DRIP, threshold: opts.threshold ?? DEFAULT_DRIP.threshold, dryPerSec: opts.dryPerSec ?? DEFAULT_DRIP.dryPerSec,
      pxPerM, seed: opts.seed ?? (Date.now() & 0x7fffffff),
    });
    this.cellArea = DEFAULT_DRIP.cellPx * DEFAULT_DRIP.cellPx;
  }

  get canUndo(): boolean { return this.strokes.size === 0 && this.history.canUndo; }
  get canRedo(): boolean { return this.strokes.size === 0 && this.history.canRedo; }
  get spraying(): boolean { return this.strokes.size > 0; }

  private toHex(c: THREE.Color | number | string): number { return typeof c === 'number' ? c : new THREE.Color(c as THREE.ColorRepresentation).getHex(); }

  private useBrush(b: Brush): void {
    if (b.soft === this.brush.soft && b.grain === this.brush.grain) return;
    this.painter.flush();                         // anhängige Segmente noch mit dem alten Pinsel zeichnen
    this.painter.setBrush(b.soft, b.grain);
    this.brush = { soft: b.soft, grain: b.grain };
  }

  private acquire(): THREE.WebGLRenderTarget { return this.pool.pop() ?? this.painter.createLayerTarget(this.painter.width, this.painter.height); }
  private release = (rt: THREE.WebGLRenderTarget): void => { this.pool.push(rt); };

  /** `layer`: Zwischenebene des Strichs (Hand-Strich) oder null (Drips). */
  private emitter(id: number, brush: Brush, layer: THREE.WebGLRenderTarget | null): (s: Segment) => void {
    return (s) => {
      this.painter.layerTarget = layer;
      this.useBrush(brush);
      this.painter.add(s);
      this.painter.layerTarget = null;
      this.history.record(id, s, brush.soft, brush.grain);
    };
  }

  /** Strich der Hand `key` um einen Punkt verlängern (beginnt automatisch einen neuen Strich). */
  extend(key: string, o: ExtendOpts): void {
    let a = this.strokes.get(key);
    const hex = this.toHex(o.color);
    if (!a) {
      const layer = this.acquire();
      const id = this.history.begin(undefined, layer, this.release);
      a = { stroke: new Stroke(this.painter, new THREE.Color(hex), o.dwellFrames ?? 0, this.emitter(id, o.brush, layer)), id, brush: o.brush, colorHex: hex, layer };
      this.strokes.set(key, a);
    }
    a.brush = o.brush;
    a.stroke.color.setHex(hex);
    a.colorHex = hex;
    // Pinsel und Emitter: der Emitter hat den Pinsel beim Anlegen gebunden. Bei Wechsel mitten im Strich neu verdrahten.
    a.stroke.emit = this.emitter(a.id, o.brush, a.layer);
    a.stroke.extend(o.x, o.y, o.r, o.flow, o.angle ?? 0, o.aspect ?? 1, o.cone);
    const area = Math.min(1, (Math.PI * o.r * o.r) / this.cellArea);
    this.drips.deposit(o.x, o.y, o.flow * area, o.dripFactor ?? 0, hex, a.id);
  }

  /** Strich der Hand beenden (runde Endkappe, ins Protokoll). */
  end(key: string): void {
    const a = this.strokes.get(key);
    if (!a) return;
    this.strokes.delete(key);
    a.stroke.emit = this.emitter(a.id, a.brush, a.layer);
    a.stroke.end();
    this.history.commit(a.id);
  }

  /** Einmal pro Frame: Drips fortschreiben und alles zeichnen. */
  update(dt: number): void {
    for (const s of this.drips.update(dt)) {
      let d = this.dripStrokes.get(s.id);
      const brush: Brush = { soft: 0.3, grain: 0.15 };
      if (!d) {
        const id = this.history.begin(s.group);
        d = { stroke: new Stroke(this.painter, new THREE.Color(s.color), 0, this.emitter(id, brush, null)), id, brush, colorHex: s.color, layer: null };
        this.dripStrokes.set(s.id, d);
        d.stroke.extend(s.x0, s.y0, s.r0, s.flow);
      }
      d.stroke.extend(s.x1, s.y1, s.r1, s.flow);
      if (s.done) { d.stroke.end(); this.history.commit(d.id); this.dripStrokes.delete(s.id); }
    }
    this.painter.flush();
  }

  /** Laufende Drips anhalten und festschreiben (vor Undo/Redo/Leeren). */
  private freezeDrips(): void {
    for (const d of this.dripStrokes.values()) { d.stroke.end(); this.history.commit(d.id); }
    this.dripStrokes.clear();
    this.drips.reset();
  }

  undo(): boolean {
    if (this.strokes.size > 0) return false;      // während des Sprühens kein Undo
    this.freezeDrips();
    return this.history.undo();
  }

  redo(): boolean {
    if (this.strokes.size > 0) return false;
    this.freezeDrips();
    return this.history.redo();
  }

  /** Poster leeren (rückgängig zu machen). */
  clear(): void {
    for (const key of [...this.strokes.keys()]) this.end(key);
    this.freezeDrips();
    this.painter.flush();
    this.history.addClear();
    this.painter.clear();
  }

  dispose(): void {
    this.history.dispose();
    for (const rt of this.pool) rt.dispose();
    this.pool = [];
    this.painter.dispose();
  }
}
