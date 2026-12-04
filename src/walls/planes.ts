import { add, cross, dot, normalize, scale, sub, type Vec3 } from '../core/vec';
import type { WallHit } from '../core/posterMath';

/**
 * Eine begrenzte, ebene Fläche (echte Raumebene aus der Plane Detection oder virtuelle Wand).
 * Achsen wie bei XRPlane: y = Normale, x und z liegen in der Ebene, `polygon` besteht aus (x, z)-Koordinaten relativ zu `origin`.
 */
export interface PlaneData {
  id: string;
  label: string;
  placeable: boolean;
  origin: Vec3;
  x: Vec3;
  y: Vec3;
  z: Vec3;
  polygon: readonly (readonly [number, number])[];
}

export interface WallProvider {
  /** Nächste Fläche entlang des Strahls (oder null). Die Normale zeigt zum Strahlursprung. */
  raycast(origin: Vec3, dir: Vec3): (WallHit & { t: number }) | null;
}

/** Punkt-in-Polygon (Even-Odd) in 2D. */
export function pointInPolygon(px: number, pz: number, poly: readonly (readonly [number, number])[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if ((zi > pz) !== (zj > pz) && px < ((xj - xi) * (pz - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Abstand eines Punkts zum Polygonrand (2D). */
export function polygonDistance(px: number, pz: number, poly: readonly (readonly [number, number])[]): number {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[j], [bx, bz] = poly[i];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const u = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
    best = Math.min(best, Math.hypot(px - (ax + u * dx), pz - (az + u * dz)));
  }
  return best;
}

/** Diagnose bei Fehltreffer: die Ebene, deren Rand dem Strahl am nächsten liegt (Label, Normale, Strahllänge, Abstand zum Rand). */
export function nearestMiss(planes: readonly PlaneData[], origin: Vec3, dir: Vec3): string {
  let best: { d: number; txt: string } | null = null;
  for (const pl of planes) {
    const den = dot(dir, pl.y);
    if (Math.abs(den) < 1e-6) continue;
    const t = dot(sub(pl.origin, origin), pl.y) / den;
    const rel = sub(add(origin, scale(dir, t)), pl.origin);
    const d = pointInPolygon(dot(rel, pl.x), dot(rel, pl.z), pl.polygon) ? 0 : polygonDistance(dot(rel, pl.x), dot(rel, pl.z), pl.polygon);
    const txt = `${pl.label} n=(${pl.y.map((v) => v.toFixed(2)).join(',')}) t=${t.toFixed(2)} Rand ${(d * 100).toFixed(0)}cm`;
    if (!best || (t > 0 ? d : d + 100) < best.d) best = { d: t > 0 ? d : d + 100, txt };
  }
  return best?.txt ?? 'keine Ebene schneidet den Strahl';
}

/** Normale der Ebene, die zum Punkt `toward` (z. B. Kopf) zeigt. */
export const normalToward = (pl: PlaneData, toward: Vec3): Vec3 => (dot(sub(toward, pl.origin), pl.y) < 0 ? scale(pl.y, -1) : pl.y);

/**
 * Platzierbare Ebene, auf der ein Punkt (Controller-Spitze) am nächsten liegt: Abstand `d` entlang der zum Kopf zeigenden Normale
 * (positiv = Spitze vor der erkannten Ebene, die Ebene liegt also zu tief), Punkt innerhalb des Polygons (+ `margin`).
 */
export function nearestPlaneDistance(planes: readonly PlaneData[], tip: Vec3, head: Vec3, maxD = 0.3, margin = 0.3): { plane: PlaneData; d: number } | null {
  let best: { plane: PlaneData; d: number } | null = null;
  for (const pl of planes) {
    if (!pl.placeable) continue;
    const n = normalToward(pl, head);
    const rel = sub(tip, pl.origin);
    const d = dot(rel, n);
    if (Math.abs(d) > maxD || (best && Math.abs(d) >= Math.abs(best.d))) continue;
    const px = dot(rel, pl.x), pz = dot(rel, pl.z);
    if (!pointInPolygon(px, pz, pl.polygon) && polygonDistance(px, pz, pl.polygon) > margin) continue;
    best = { plane: pl, d };
  }
  return best;
}

/** Rechteckige Fläche aus Mittelpunkt, Normale, "rechts"-Achse und Halbmaßen. */
export function rectPlane(
  id: string, label: string, placeable: boolean,
  center: Vec3, normal: Vec3, right: Vec3, halfW: number, halfH: number,
): PlaneData {
  const y = normalize(normal);
  const x = normalize(right);
  const z = cross(x, y);
  return {
    id, label, placeable, origin: center, x, y, z,
    polygon: [[-halfW, -halfH], [halfW, -halfH], [halfW, halfH], [-halfW, halfH]],
  };
}

/** Nächster Treffer des Strahls mit den Flächen. Die Normale wird zum Strahlursprung gedreht. */
export function raycastPlanes(planes: readonly PlaneData[], origin: Vec3, dir: Vec3, margin = 0): (WallHit & { t: number }) | null {
  let best: (WallHit & { t: number }) | null = null;
  for (const pl of planes) {
    const den = dot(dir, pl.y);
    if (Math.abs(den) < 1e-6) continue;
    const t = dot(sub(pl.origin, origin), pl.y) / den;
    if (t <= 0 || (best && t >= best.t)) continue;
    const point = add(origin, scale(dir, t));
    const rel = sub(point, pl.origin);
    if (!pointInPolygon(dot(rel, pl.x), dot(rel, pl.z), pl.polygon) && !(margin > 0 && polygonDistance(dot(rel, pl.x), dot(rel, pl.z), pl.polygon) <= margin)) continue;
    best = {
      t, point, wallId: pl.id, label: pl.label, placeable: pl.placeable,
      normal: den > 0 ? scale(pl.y, -1) : pl.y,
    };
  }
  return best;
}

export class StaticWallProvider implements WallProvider {
  constructor(public planes: readonly PlaneData[]) {}
  raycast(origin: Vec3, dir: Vec3) { return raycastPlanes(this.planes, origin, dir); }
}

/** Virtueller Testraum: Nutzer steht bei (0,0,0) und blickt nach -z. Enthält absichtlich Flächen, die man nicht bekleben darf. */
export function virtualRoom(): PlaneData[] {
  const W = 6, H = 3, D = 5, zc = -2; // Breite, Höhe, Tiefe, Mitte in z
  const hw = W / 2, hh = H / 2;
  return [
    rectPlane('back', 'wall', true, [0, hh, zc - D / 2], [0, 0, 1], [1, 0, 0], hw, hh),
    rectPlane('front', 'wall', true, [0, hh, zc + D / 2], [0, 0, -1], [-1, 0, 0], hw, hh),
    rectPlane('left', 'wall', true, [-hw, hh, zc], [1, 0, 0], [0, 0, -1], D / 2, hh),
    rectPlane('right', 'wall', true, [hw, hh, zc], [-1, 0, 0], [0, 0, 1], D / 2, hh),
    rectPlane('floor', 'floor', false, [0, 0, zc], [0, 1, 0], [1, 0, 0], hw, D / 2),
    rectPlane('ceiling', 'ceiling', false, [0, H, zc], [0, -1, 0], [1, 0, 0], hw, D / 2),
    // Fenster und Bild liegen leicht vor der Wand und sind keine Poster-Flächen
    rectPlane('window', 'window', false, [-hw + 0.01, 1.6, zc - 0.6], [1, 0, 0], [0, 0, -1], 0.7, 0.6),
    rectPlane('art', 'wall art', false, [0.6, 1.7, zc - D / 2 + 0.01], [0, 0, 1], [1, 0, 0], 0.35, 0.45),
  ];
}
