import type { Vec3 } from '../core/vec';
import { raycastPlanes, type PlaneData, type WallProvider } from './planes';

/** Labels der Quest-Raumerkennung, auf denen man Poster aufhängen darf. Fenster, Bilder, Türen usw. nicht. */
export const PLACEABLE_LABELS = new Set(['wall']);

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
          id, label, placeable: PLACEABLE_LABELS.has(label),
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

  raycast(origin: Vec3, dir: Vec3) { return raycastPlanes(this.planes, origin, dir); }
}
