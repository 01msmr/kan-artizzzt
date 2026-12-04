import type { Vec3 } from '../core/vec';
import { nearestMiss, raycastPlanes, type PlaneData, type WallProvider } from './planes';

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
export class MrWallProvider implements WallProvider {
  planes: PlaneData[] = [];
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
  }

  /** Strahl auf die Ebenen; trifft er keine Fläche, wird eine kleine Toleranz am Rand zugelassen (Raumerkennung ist ungenau). */
  raycast(origin: Vec3, dir: Vec3) { return raycastPlanes(this.planes, origin, dir) ?? raycastPlanes(this.planes, origin, dir, EDGE_MARGIN_M); }

  /** Für die Fehlersuche: nächste verfehlte Ebene. */
  miss(origin: Vec3, dir: Vec3): string { return nearestMiss(this.planes, origin, dir); }
}
