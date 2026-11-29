import { dot, sub } from './vec';
import { isWallLike, rectFromPoints, type PosterRect, type RectOptions, type RectReason, type WallHit } from './posterMath';

export type PlacementState = 'idle' | 'placingB' | 'done' | 'cancelled';
export type PlacementEvent = 'pinA' | 'confirmed' | 'rejected' | 'none';
export type PreviewReason = RectReason | 'otherWall' | 'noWall' | 'notPlaceable';

export interface Preview {
  rect: PosterRect | null;
  valid: boolean;
  reason: PreviewReason;
}

export interface PlacementOptions extends RectOptions {
  maxWallTiltDeg: number;
}

export const DEFAULT_PLACEMENT: PlacementOptions = { minSize: 0.2, maxSize: 2.0, aspect: null, maxWallTiltDeg: 15 };

/**
 * Zwei-Punkt-Platzierung (docs/PLAN.md 4.1): Trigger 1 = Punkt A (links oben), Trigger 2 = Punkt B (rechts unten).
 * Zustandsmaschine ohne Engine-Bezug. Der Aufrufer liefert pro Frame `hover(hit)` und bei Trigger `trigger()`.
 */
export class PosterPlacementTool {
  state: PlacementState = 'idle';
  a: WallHit | null = null;
  preview: Preview = { rect: null, valid: false, reason: 'noWall' };
  result: PosterRect | null = null;
  private lastHit: WallHit | null = null;

  constructor(public opts: PlacementOptions = { ...DEFAULT_PLACEMENT }) {}

  setAspect(aspect: number | null): void {
    this.opts = { ...this.opts, aspect };
    this.refresh();
  }

  hover(hit: WallHit | null): Preview {
    this.lastHit = hit;
    this.refresh();
    return this.preview;
  }

  trigger(): PlacementEvent {
    if (this.state === 'idle') {
      const h = this.lastHit;
      if (!h || h.placeable === false || !isWallLike(h.normal, this.opts.maxWallTiltDeg)) return 'rejected';
      this.a = h;
      this.state = 'placingB';
      this.refresh();
      return 'pinA';
    }
    if (this.state === 'placingB') {
      this.refresh();
      if (!this.preview.valid || !this.preview.rect) return 'rejected';
      this.result = this.preview.rect;
      this.state = 'done';
      return 'confirmed';
    }
    return 'none';
  }

  /** Grip: bricht ab. Ist Punkt A gesetzt, geht es zurück auf "idle", sonst gilt es als abgebrochen. */
  cancel(): void {
    if (this.state === 'placingB') { this.a = null; this.state = 'idle'; this.refresh(); return; }
    if (this.state === 'idle') this.state = 'cancelled';
  }

  reset(): void {
    this.state = 'idle'; this.a = null; this.result = null; this.refresh();
  }

  private refresh(): void {
    if (this.state !== 'placingB' || !this.a) {
      this.preview = { rect: null, valid: false, reason: this.lastHit ? 'ok' : 'noWall' };
      return;
    }
    const b = this.lastHit;
    if (!b) { this.preview = { rect: null, valid: false, reason: 'noWall' }; return; }
    if (b.placeable === false) { this.preview = { rect: null, valid: false, reason: 'notPlaceable' }; return; }
    if (!sameWall(this.a, b)) { this.preview = { rect: null, valid: false, reason: 'otherWall' }; return; }
    const r = rectFromPoints(this.a.point, b.point, this.a.normal, this.opts);
    this.preview = r ? { rect: r.rect, valid: r.valid, reason: r.reason } : { rect: null, valid: false, reason: 'noWall' };
  }
}

/** Gleiche Wand: gleiche Id, Normalen innerhalb von 5° und Punkt B liegt in der Ebene von A (±3 cm). */
function sameWall(a: WallHit, b: WallHit): boolean {
  if (a.wallId !== b.wallId) return false;
  if (dot(a.normal, b.normal) < Math.cos((5 * Math.PI) / 180)) return false;
  return Math.abs(dot(sub(b.point, a.point), a.normal)) <= 0.03;
}

