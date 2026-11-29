import { add, cross, dot, normalize, projectOnPlane, scale, sub, type Vec3 } from './vec';

export const WORLD_UP: Vec3 = [0, 1, 0];

export interface WallHit {
  point: Vec3;
  /** Wandnormale, zeigt von der Wand zum Nutzer. */
  normal: Vec3;
  wallId: string;
  /** Semantisches Label der Fläche (z. B. "wall", "window"), falls bekannt. */
  label?: string;
  /** false: Fläche ist keine Poster-Wand (Fenster, Bild, Tür …). Standard: true. */
  placeable?: boolean;
}

export interface PosterRect {
  center: Vec3;
  right: Vec3;
  up: Vec3;
  normal: Vec3;
  width: number;
  height: number;
}

export interface RectOptions {
  minSize: number;
  maxSize: number;
  /** Breite/Höhe, oder null für freie Proportionen. */
  aspect: number | null;
}

export type RectReason = 'ok' | 'tooSmall' | 'degenerate';

export interface RectResult {
  rect: PosterRect;
  valid: boolean;
  reason: RectReason;
}

/** Ist die Fläche annähernd senkrecht (Normale fast horizontal)? */
export function isWallLike(normal: Vec3, maxTiltDeg = 15): boolean {
  return Math.abs(normalize(normal)[1]) <= Math.sin((maxTiltDeg * Math.PI) / 180);
}

/** Wandbasis: right/up liegen in der Wandebene, up ist die Projektion der Schwerkraftrichtung. null bei waagerechten Flächen. */
export function wallBasis(normal: Vec3, worldUp: Vec3 = WORLD_UP): { right: Vec3; up: Vec3; normal: Vec3 } | null {
  const n = normalize(normal);
  const upRaw = projectOnPlane(worldUp, n);
  if (Math.hypot(...upRaw) < 1e-3) return null;
  const up = normalize(upRaw);
  const right = normalize(cross(up, n));
  return { right, up, normal: n };
}

/**
 * Rechteck aus zwei Wandpunkten (A, B = gegenüberliegende Ecken). Immer gravitationsausgerichtet.
 * B wird auf die Ebene durch A projiziert. Bei Seitenverhältnis-Sperre wird das Rechteck so gewählt,
 * dass es den Zielpunkt enthält (die größere Dimension bestimmt).
 */
export function rectFromPoints(a: Vec3, b: Vec3, normal: Vec3, opts: RectOptions): RectResult | null {
  const basis = wallBasis(normal);
  if (!basis) return null;
  const { right, up, normal: n } = basis;
  const d = projectOnPlane(sub(b, a), n);
  const dx = dot(d, right);
  const dy = dot(d, up);
  let w = Math.abs(dx);
  let h = Math.abs(dy);

  if (opts.aspect !== null && opts.aspect > 0) {
    if (h * opts.aspect > w) w = h * opts.aspect; else h = w / opts.aspect;
  }
  // Maximalgröße (Proportionen erhalten)
  const over = Math.max(w / opts.maxSize, h / opts.maxSize, 1);
  w /= over;
  h /= over;

  const sx = dx < 0 ? -1 : 1;
  const sy = dy < 0 ? -1 : 1;
  const center = add(add(a, scale(right, (sx * w) / 2)), scale(up, (sy * h) / 2));
  const rect: PosterRect = { center, right, up, normal: n, width: w, height: h };
  if (w < 1e-6 || h < 1e-6) return { rect, valid: false, reason: 'degenerate' };
  if (w < opts.minSize || h < opts.minSize) return { rect, valid: false, reason: 'tooSmall' };
  return { rect, valid: true, reason: 'ok' };
}

export type Corner = 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight';

export function corner(r: PosterRect, c: Corner): Vec3 {
  const sx = c.endsWith('Left') ? -1 : 1;
  const sy = c.startsWith('top') ? 1 : -1;
  return add(add(r.center, scale(r.right, (sx * r.width) / 2)), scale(r.up, (sy * r.height) / 2));
}

/** Weltpunkt → UV (0..1, Ursprung unten links) auf dem Poster. */
export function toUV(r: PosterRect, p: Vec3): { u: number; v: number } {
  const l = sub(p, r.center);
  return { u: dot(l, r.right) / r.width + 0.5, v: dot(l, r.up) / r.height + 0.5 };
}

/** Schnitt Strahl ↔ Ebene. t > 0 in Strahlrichtung, sonst null. */
export function rayPlane(origin: Vec3, dir: Vec3, planePoint: Vec3, normal: Vec3): { t: number; point: Vec3 } | null {
  const den = dot(dir, normal);
  if (Math.abs(den) < 1e-9) return null;
  const t = dot(sub(planePoint, origin), normal) / den;
  if (t <= 0) return null;
  return { t, point: add(origin, scale(dir, t)) };
}
