import type { PosterRect } from '../core/posterMath';
import { dot, sub, type Vec3 } from '../core/vec';

/**
 * Sprühkegel auf einer Wand. Die Düse ist die Spitze eines Kegels mit halbem Öffnungswinkel β. Trifft die Achse die Wand unter dem Winkel α
 * zur Wandnormale (α = 0: senkrecht), ist der Fleck eine schräge Schnittebene des Kegels (Kegelschnitt), bei Düsenhöhe h:
 *   nahe Kante  = h·tan(α − β)      gemessen vom Fußpunkt der Düse (Lot auf die Wand) entlang der Neigungsrichtung
 *   ferne Kante = h·tan(α + β)      (α + β ≥ 90°: offen, die Spur läuft ins Unendliche)
 * Die Achse trifft die Wand bei h·tan(α), also nicht in der Mitte des Flecks.
 * Pro Wandpunkt P gilt (Strahl von der Düse N nach P): Farbmenge ∝ Profil(θ/β) · cos φ / d², θ = Winkel zur Achse, φ = Auftreffwinkel, d = Abstand.
 */

/** Pose der Düse relativ zur Wand, in Canvas-Einheiten (Pixel): x/y wie das Poster-Canvas (rechts, oben), z = Höhe über der Wand. */
export interface ConePose {
  /** Komponenten der (normierten) Sprührichtung entlang Canvas-x und -y, die Wand-Komponente ergibt sich: |az| = sqrt(1 − ax² − ay²). */
  ax: number;
  ay: number;
  /** Höhe der Düse über der Wand in Pixeln. */
  h: number;
}

/** Kegel-Angaben eines Strichpunkts für den Painter. */
export interface ConeSpec {
  pose: ConePose;
  /** Halber Öffnungswinkel in rad. */
  beta: number;
  /** Maximale Reichweite des Flecks vom Treffpunkt der Achse aus (Pixel), bestimmt die Größe der Zeichenfläche. */
  reach: number;
}

/** Obergrenze für die Spur bei flachem Auftreffwinkel (Meter). */
export const MAX_REACH_M = 0.6;

export const tiltOf = (p: ConePose): number => Math.atan2(Math.hypot(p.ax, p.ay), Math.sqrt(Math.max(0, 1 - p.ax * p.ax - p.ay * p.ay)));

/** Ausdehnung des Flecks in Neigungsrichtung, gemessen vom Fußpunkt der Düse (Pixel). `far` = Infinity, wenn der Kegelschnitt offen ist. */
export function coneExtents(h: number, alpha: number, beta: number): { near: number; far: number } {
  return {
    near: h * Math.tan(alpha - beta),
    far: alpha + beta >= Math.PI / 2 ? Infinity : h * Math.tan(alpha + beta),
  };
}

/** Größte Entfernung des Flecks vom Treffpunkt der Achse (Pixel), nach oben begrenzt durch die maximale Reichweite. */
export function coneReach(pose: ConePose, beta: number, pxPerM: number): number {
  const max = MAX_REACH_M * pxPerM;
  const alpha = tiltOf(pose);
  const { near, far } = coneExtents(pose.h, alpha, beta);
  const hit = pose.h * Math.tan(alpha);                               // Treffpunkt der Achse, vom Fußpunkt aus
  const farFromHit = Number.isFinite(far) ? far - hit : max;
  const nearFromHit = Math.abs(near - hit);
  const lateral = (pose.h / Math.max(Math.cos(alpha), 0.05)) * Math.tan(beta) * 1.15;
  return Math.min(max, Math.max(farFromHit, nearFromHit, lateral) * 1.05 + 3);
}

/**
 * Düsenpose aus einem Strahl (Weltkoordinaten) und dem Poster. Der Strahl muss auf die Wand zeigen.
 * Der Abstand zur Wand wird in Pixel umgerechnet (pxPerM), die Richtung in Canvas-Komponenten.
 */
export function poseFromRay(origin: Vec3, dir: Vec3, rect: PosterRect, pxPerM: number, apexBackM = 0): ConePose | null {
  const h = dot(sub(origin, rect.center), rect.normal);               // Höhe über der Wand in Metern
  const toWall = dot(dir, rect.normal);                               // < 0: Strahl zeigt zur Wand
  if (h <= 0 || toWall >= 0) return null;
  // Scheitel des Kegels apexBackM hinter der Düse auf der Achse: Der Strahl hat schon an der Düse Breite (Treffpunkt der Achse bleibt gleich).
  return { ax: dot(dir, rect.right), ay: dot(dir, rect.up), h: (h - toWall * apexBackM) * pxPerM };
}

/**
 * Abstand des Kegelscheitels hinter der Düsenöffnung (Meter). 0: Der Kegel beginnt genau am Düsenauslass, die Breite ist dort null und wächst
 * linear mit dem Abstand (Radius = tan β · Abstand). Bleibt als Stellschraube, falls der Strahl nahe der Düse eine Grundbreite bekommen soll.
 */
export const APEX_BACK_M = 0;

export function coneSpec(pose: ConePose, coneDeg: number, pxPerM: number): ConeSpec {
  const beta = (coneDeg * Math.PI) / 360;
  return { pose, beta, reach: coneReach(pose, beta, pxPerM) };
}
