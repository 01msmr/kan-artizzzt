import { add, cross, dot, normalize, scale, sub, type Vec3 } from '../core/vec';
import { pointInPolygon, rectPlane, type PlaneData } from './planes';

/**
 * Wände aus der Roomscale-Begrenzung (WebXR `bounded-floor`, Polygon in x/z) und aus Berührungen mit dem Controller.
 * Reine Geometrie ohne Engine. Die Begrenzung ist **nicht** die Wand (der Guardian liegt oft einen halben Meter davor): Sie ist ein Startpunkt,
 * der durch Berühren der echten Wand abgeglichen wird (`refineOffset`).
 */
export type Poly = readonly (readonly [number, number])[];

export const ROOM_HEIGHT = 2.5;
/** Kürzere Kanten (nach dem Zusammenfassen) werden nicht zur Wand. */
export const MIN_WALL_LEN = 0.8;
/** Aufeinanderfolgende Kanten mit kleinerem Knick gelten als eine Wand. */
export const COLLINEAR_DEG = 8;
/** Kleinere Flächen sind eine Stationary-Begrenzung (fester Kreis um den Standort), kein Raum. */
export const MIN_ROOM_AREA = 4;

export function polygonArea(p: Poly): number {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += p[j][0] * p[i][1] - p[i][0] * p[j][1];
  return Math.abs(a) / 2;
}

export function polygonCentroid(p: Poly): [number, number] {
  const n = Math.max(1, p.length);
  return [p.reduce((s, q) => s + q[0], 0) / n, p.reduce((s, q) => s + q[1], 0) / n];
}

/** Gleicht eine Begrenzung zu einem stabilen Schlüssel (für gespeicherte Abgleiche). */
export function boundsKey(p: Poly): string {
  let h = 5381;
  for (const q of p) for (const v of q) h = ((h << 5) + h + Math.round(v * 100)) | 0;
  return (h >>> 0).toString(16);
}

interface Edge { a: [number, number]; b: [number, number]; len: number }

/** Kanten des Polygons, aufeinanderfolgende fast gerade Kanten zu einer verschmolzen. */
export function mergedEdges(p: Poly, collinearDeg = COLLINEAR_DEG): Edge[] {
  const n = p.length;
  if (n < 3) return [];
  const raw: Edge[] = [];
  for (let i = 0; i < n; i++) {
    const a = p[i], b = p[(i + 1) % n];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len > 1e-6) raw.push({ a: [a[0], a[1]], b: [b[0], b[1]], len });
  }
  const cosMin = Math.cos((collinearDeg * Math.PI) / 180);
  const out: Edge[] = [];
  for (const e of raw) {
    const last = out[out.length - 1];
    if (last) {
      const d1 = [(last.b[0] - last.a[0]) / last.len, (last.b[1] - last.a[1]) / last.len], d2 = [(e.b[0] - e.a[0]) / e.len, (e.b[1] - e.a[1]) / e.len];
      if (d1[0] * d2[0] + d1[1] * d2[1] >= cosMin) { last.b = e.b; last.len = Math.hypot(last.b[0] - last.a[0], last.b[1] - last.a[1]); continue; }
    }
    out.push({ ...e });
  }
  // letzte und erste Kante ebenfalls zusammenfassen, wenn sie fast gerade sind
  if (out.length > 3) {
    const f = out[0], l = out[out.length - 1];
    const d1 = [(l.b[0] - l.a[0]) / l.len, (l.b[1] - l.a[1]) / l.len], d2 = [(f.b[0] - f.a[0]) / f.len, (f.b[1] - f.a[1]) / f.len];
    if (d1[0] * d2[0] + d1[1] * d2[1] >= cosMin) { l.b = f.b; l.len = Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1]); out.shift(); }
  }
  return out;
}

/**
 * Wandflächen aus der Begrenzung: je Kante eine senkrechte Wand (2,5 m hoch), Normale ins Rauminnere, `offsets` (Meter entlang der Normale
 * ins Rauminnere, negativ = nach außen) gleichen die Lage an die echte Wand an. Dazu Boden und Decke (nur zur Anzeige, nicht platzierbar).
 */
export function wallsFromBounds(p: Poly, offsets: Readonly<Record<string, number>> = {}): PlaneData[] {
  const edges = mergedEdges(p).filter((e) => e.len >= MIN_WALL_LEN);
  const out: PlaneData[] = [];
  edges.forEach((e, k) => {
    const dir: Vec3 = [(e.b[0] - e.a[0]) / e.len, 0, (e.b[1] - e.a[1]) / e.len];
    let n: Vec3 = [-dir[2], 0, dir[0]];                                  // senkrecht zur Kante in der Bodenebene
    const mid: [number, number] = [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2];
    if (!pointInPolygon(mid[0] + n[0] * 0.05, mid[1] + n[2] * 0.05, p)) n = [-n[0], 0, -n[2]];    // ins Innere zeigen
    const id = `bound-${k}`;
    const off = offsets[id] ?? 0;
    out.push(rectPlane(id, 'wall', true, [mid[0] + n[0] * off, ROOM_HEIGHT / 2, mid[1] + n[2] * off], n, dir, e.len / 2, ROOM_HEIGHT / 2));
  });
  const [cx, cz] = polygonCentroid(p);
  const rel = p.map((q) => [q[0] - cx, q[1] - cz] as [number, number]);
  out.push({ id: 'bound-floor', label: 'floor', placeable: false, origin: [cx, 0, cz], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], polygon: rel });
  out.push({ id: 'bound-ceiling', label: 'ceiling', placeable: false, origin: [cx, ROOM_HEIGHT, cz], x: [1, 0, 0], y: [0, -1, 0], z: [0, 0, -1], polygon: rel.map(([x, z]) => [x, -z] as [number, number]) });
  return out;
}

/** Nächste Wand zu einem Punkt (Controller-Spitze): geringster Abstand zur Wandebene, Punkt innerhalb der Wandbreite (± `slack`). */
export function pickWall(walls: readonly PlaneData[], pt: Vec3, maxDist = 1, slack = 0.5): { wall: PlaneData; dist: number } | null {
  let best: { wall: PlaneData; dist: number } | null = null;
  for (const w of walls) {
    if (!w.placeable) continue;
    const rel = sub(pt, w.origin);
    const dist = dot(rel, w.y);
    const halfW = Math.max(...w.polygon.map((q) => Math.abs(q[0])));
    if (Math.abs(dot(rel, w.x)) > halfW + slack || pt[1] < -slack || pt[1] > ROOM_HEIGHT + slack) continue;
    if (Math.abs(dist) > maxDist) continue;
    if (!best || Math.abs(dist) < Math.abs(best.dist)) best = { wall: w, dist };
  }
  return best;
}

/** Wie weit (Meter, entlang der Normale) muss die Wand verschoben werden, damit sie durch den Punkt geht? */
export const refineOffset = (wall: PlaneData, pt: Vec3): number => dot(sub(pt, wall.origin), wall.y);

/**
 * Wand aus Berührungen: Ein Punkt → senkrechte Wand quer zur Blickrichtung (vom Kopf zum Punkt) durch den Punkt, 4 m breit.
 * Zwei Punkte (≥ 30 cm auseinander) → senkrechte Wand durch beide. Die Normale zeigt zum Kopf.
 */
export function wallFromTouches(points: readonly Vec3[], head: Vec3, id = 'touch'): PlaneData | null {
  if (!points.length) return null;
  const p1 = points[0];
  let right: Vec3;
  let center: Vec3;
  let halfW = 2;
  const p2 = points.length > 1 ? points[1] : null;
  if (p2 && Math.hypot(p2[0] - p1[0], p2[2] - p1[2]) >= 0.3) {
    right = normalize([p2[0] - p1[0], 0, p2[2] - p1[2]]);
    center = [(p1[0] + p2[0]) / 2, ROOM_HEIGHT / 2, (p1[2] + p2[2]) / 2];
    halfW = Math.max(2, Math.hypot(p2[0] - p1[0], p2[2] - p1[2]) / 2 + 1);
  } else {
    const f = normalize([p1[0] - head[0], 0, p1[2] - head[2]]);
    right = [-f[2], 0, f[0]];
    center = [p1[0], ROOM_HEIGHT / 2, p1[2]];
  }
  let n: Vec3 = [-right[2], 0, right[0]];
  if (dot(n, sub(head, center)) < 0) n = scale(n, -1);
  return rectPlane(id, 'wall', true, center, n, right, halfW, ROOM_HEIGHT / 2);
}

/** Punkt der Wandebene unter einem Weltpunkt (Projektion), z. B. für Anzeigen. */
export const projectOnWall = (wall: PlaneData, pt: Vec3): Vec3 => sub(pt, scale(wall.y, dot(sub(pt, wall.origin), wall.y)));

/** Entfernungen der Luftwand (Stationary): Armreichweite. */
export const AIR_DIST_MIN = 0.4;
export const AIR_DIST_MAX = 0.9;
export const AIR_DIST_DEFAULT = 0.7;
/** Azimut von Regal und Marker-Wand im Bogen um den Nutzer (Grad von der Blickrichtung zur Wand). */
export const ARC_AZIMUTH_DEG = 55;

/**
 * Luftwand für den Stationary-Modus: senkrechte Ebene quer zur Blickrichtung `fwd` (nur die Horizontalkomponente zählt) im Abstand `dist`
 * (auf Armreichweite begrenzt), 3 m breit, Normale zum Nutzer. Es gibt nichts zum Anfassen, die Wand liegt in der Luft.
 */
export function airWall(head: Vec3, fwd: Vec3, dist = AIR_DIST_DEFAULT, halfW = 1.5, id = 'air'): PlaneData {
  const f = normalize([fwd[0], 0, fwd[2]]);
  const d = Math.min(AIR_DIST_MAX, Math.max(AIR_DIST_MIN, dist));
  const center: Vec3 = [head[0] + f[0] * d, ROOM_HEIGHT / 2, head[2] + f[2] * d];
  return rectPlane(id, 'wall', true, center, [-f[0], 0, -f[2]], [-f[2], 0, f[0]], halfW, ROOM_HEIGHT / 2);
}

/** Drehung eines horizontalen Vektors um die Hochachse (positiv = gegen den Uhrzeigersinn von oben). */
export const rotateY = (v: Vec3, deg: number): Vec3 => {
  const t = (deg * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
};

/**
 * Bogen-Layout um den Standort `center` (x, z): Das Objekt steht im Abstand `radius` in einer um `azimuthDeg` gedrehten Richtung
 * (positiv = nach rechts, von oben gesehen im Uhrzeigersinn) zur Blickrichtung `fwd` und schaut zum Nutzer.
 * Rückgabe: Ursprung auf dem Boden, rechts-Achse und Normale (zum Nutzer), wie `ShelfFrame`.
 */
export function arcFrame(center: readonly [number, number], fwd: Vec3, radius: number, azimuthDeg: number): { origin: Vec3; right: Vec3; normal: Vec3 } {
  const f = normalize([fwd[0], 0, fwd[2]]);
  const dir = rotateY(f, -azimuthDeg);
  const origin: Vec3 = [center[0] + dir[0] * radius, 0, center[1] + dir[2] * radius];
  const normal: Vec3 = [-dir[0], 0, -dir[2]];
  const right = normalize(cross([0, 1, 0], normal));
  return { origin, right, normal };
}

type V2 = readonly [number, number];
const segPointDist = (p: V2, a: V2, b: V2): number => {
  const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dz));
};
/** Abstand zweier Strecken in der Grundrissebene (x/z); 0, wenn sie sich kreuzen. */
export function segmentDistance2D(a0: V2, a1: V2, b0: V2, b1: V2): number {
  const o = (p: V2, q: V2, r: V2) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  if (o(a0, a1, b0) * o(a0, a1, b1) < 0 && o(b0, b1, a0) * o(b0, b1, a1) < 0) return 0;
  return Math.min(segPointDist(a0, b0, b1), segPointDist(a1, b0, b1), segPointDist(b0, a0, a1), segPointDist(b1, a0, a1));
}

/**
 * Kleinster Azimut ab `startDeg` (in 5°-Schritten bis 120°), bei dem ein Element der Halbbreite `half` im Bogen (arcFrame) mindestens `gap` Abstand
 * von der Postergrundlinie (Mitte ± right·w/2, x/z) hat. `sign` = +1 rechts (Regal), −1 links (Marker-Wand).
 */
export function arcAzimuthClear(center: readonly [number, number], fwd: Vec3, radius: number, sign: 1 | -1, poster: { center: Vec3; right: Vec3; width: number }, half: number, gap: number, startDeg = ARC_AZIMUTH_DEG): number {
  const a0: V2 = [poster.center[0] - poster.right[0] * poster.width / 2, poster.center[2] - poster.right[2] * poster.width / 2];
  const a1: V2 = [poster.center[0] + poster.right[0] * poster.width / 2, poster.center[2] + poster.right[2] * poster.width / 2];
  for (let az = startDeg; az <= 120; az += 5) {
    const f = arcFrame(center, fwd, radius, sign * az);
    const b0: V2 = [f.origin[0] - f.right[0] * half, f.origin[2] - f.right[2] * half], b1: V2 = [f.origin[0] + f.right[0] * half, f.origin[2] + f.right[2] * half];
    if (segmentDistance2D(a0, a1, b0, b1) >= gap) return az;
  }
  return 120;
}
void add;
