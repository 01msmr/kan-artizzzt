import type { Vec3 } from '../core/vec';
import { add, scale } from '../core/vec';
import { nearestMiss, normalToward, raycastPlanes, type PlaneData, type WallProvider } from './planes';

/**
 * Labels der Quest-Raumerkennung, auf denen man KEIN Poster aufhängen darf (Möbel, Öffnungen, Boden/Decke). Alles andere an einer senkrechten
 * Ebene gilt als Wand, auch "wall art", "other" oder fehlende Labels: Die Raumerkennung beschriftet echte Wände oft ungenau.
 */
export const BLOCKED_LABELS = new Set(['floor', 'ceiling', 'table', 'couch', 'door frame', 'window frame', 'window', 'door', 'storage', 'bed', 'screen', 'lamp', 'plant', 'horizontal']);

/** Platzierbar = senkrechte Ebene (Normale ~ waagerecht) mit einem Label, das nicht gesperrt ist. */
export function isPlaceable(label: string, normalY: number): boolean {
  return !BLOCKED_LABELS.has(label) && Math.abs(normalY) < 0.5;
}

/** Toleranz am Rand erkannter Ebenen (m). */
export const EDGE_MARGIN_M = 0.3;

/**
 * Wand-Quelle für Mixed Reality: übernimmt die von WebXR erkannten Ebenen (`frame.detectedPlanes`).
 * Ebenen ohne Label gelten als Wand, wenn sie senkrecht sind. Einmal pro Frame `update()` aufrufen.
 */
/** Gespeicherter Versatz (m) der erkannten Wände zur echten Wand: positiv = Ebene liegt zu tief (hinter der echten Wand). */
export const BIAS_KEY = 'kan.mrWallBias';
export const MAX_BIAS_M = 0.25;

export class MrWallProvider implements WallProvider {
  planes: PlaneData[] = [];
  /** Kopfposition (Welt) für die Richtung der Korrektur; vor `update` setzen. */
  head: Vec3 = [0, 1.6, 0];
  /** Versatz für alle Wände, plus Feinabgleich je Ebene (nach dem Berühren mit dem Controller). */
  bias = 0;
  private offsets = new Map<string, number>();
  constructor() { try { const v = parseFloat(localStorage.getItem(BIAS_KEY) ?? ''); if (Number.isFinite(v)) this.bias = Math.max(-MAX_BIAS_M, Math.min(MAX_BIAS_M, v)); } catch { /* ohne Speicher */ }}

  offsetFor(id: string): number { return this.offsets.get(id) ?? this.bias; }

  /** Abgleich: Die Controller-Spitze liegt `d` Meter vor der Ebene `id`, die echte Wand ist dort. Ebene (und Standard für alle) entsprechend verschieben. */
  calibrate(id: string, d: number): number {
    const off = Math.max(-MAX_BIAS_M, Math.min(MAX_BIAS_M, this.offsetFor(id) + d));
    this.offsets.set(id, off);
    this.bias = off;
    this.apply();
    try { localStorage.setItem(BIAS_KEY, String(off)); } catch { /* ohne Speicher */ }
    return off;
  }

  /** Versatz nur zurücksetzen. */
  resetCalibration(): void { this.offsets.clear(); this.bias = 0; try { localStorage.removeItem(BIAS_KEY); } catch { /* ohne Speicher */ } }

  private raw = new Map<string, Vec3>();
  private apply(): void {
    for (const p of this.planes) {
      const o = this.raw.get(p.id); if (!o) continue;
      p.origin = p.placeable ? add(o, scale(normalToward({ ...p, origin: o }, this.head), this.offsetFor(p.id))) : o;
    }
  }
  private ids = new WeakMap<object, string>();
  private counter = 0;

  update(frame: XRFrame, refSpace: XRReferenceSpace): void {
    const detected: Set<any> | undefined = (frame as any).detectedPlanes;
    const out: PlaneData[] = [];
    if (detected) {
      for (const p of detected) {
        const pose = frame.getPose(p.planeSpace, refSpace);
        if (!pose) continue;
        const m = pose.transform.matrix; // spaltenweise: x, y (Normale), z, Ursprung
        const label: string = p.semanticLabel || (p.orientation === 'vertical' ? 'wall' : p.orientation === 'horizontal' ? 'horizontal' : 'unknown');
        let id = this.ids.get(p);
        if (!id) { id = `plane-${++this.counter}`; this.ids.set(p, id); }
        out.push({
          id, label, placeable: isPlaceable(label, m[5]),
          origin: [m[12], m[13], m[14]] as Vec3,
          x: [m[0], m[1], m[2]] as Vec3,
          y: [m[4], m[5], m[6]] as Vec3,
          z: [m[8], m[9], m[10]] as Vec3,
          polygon: (p.polygon as DOMPointReadOnly[]).map((q) => [q.x, q.z] as [number, number]),
        });
      }
    }
    this.planes = out;
    this.raw = new Map(out.map((p) => [p.id, p.origin]));
    this.apply();
  }

  /** Strahl auf die Ebenen; trifft er keine Fläche, wird eine kleine Toleranz am Rand zugelassen (Raumerkennung ist ungenau). */
  raycast(origin: Vec3, dir: Vec3) { return raycastPlanes(this.planes, origin, dir) ?? raycastPlanes(this.planes, origin, dir, EDGE_MARGIN_M); }

  /** Für die Fehlersuche: nächste verfehlte Ebene. */
  miss(origin: Vec3, dir: Vec3): string { return nearestMiss(this.planes, origin, dir); }
}
