import { describe, expect, it } from 'vitest';
import { coneExtents, coneReach, coneSpec, MAX_REACH_M, poseFromRay, tiltOf } from './cone';
import type { PosterRect } from '../core/posterMath';

const rad = (d: number) => (d * Math.PI) / 180;
const rect: PosterRect = { center: [0, 1.4, -4.5], right: [1, 0, 0], up: [0, 1, 0], normal: [0, 0, 1], width: 1, height: 0.8 };

describe('coneExtents (Kegelschnitt)', () => {
  it('senkrecht: symmetrisch, Radius h·tan(β)', () => {
    const e = coneExtents(100, 0, rad(10));
    expect(e.far).toBeCloseTo(100 * Math.tan(rad(10)));
    expect(e.near).toBeCloseTo(-100 * Math.tan(rad(10)));
  });
  it('geneigt: nahe Kante kürzer, ferne länger, die Achse trifft nicht die Mitte', () => {
    const h = 100, a = rad(40), b = rad(8);
    const e = coneExtents(h, a, b);
    const hit = h * Math.tan(a);
    expect(e.near).toBeCloseTo(h * Math.tan(a - b), 9);
    expect(e.far).toBeCloseTo(h * Math.tan(a + b), 9);
    expect(hit - e.near).toBeLessThan(e.far - hit);                 // nahe Seite ist kürzer
    expect((e.near + e.far) / 2).toBeGreaterThan(hit);              // die Mitte des Flecks liegt jenseits des Achsen-Treffpunkts
  });
  it('α + β ≥ 90°: offen (Parabel/Hyperbel)', () => {
    expect(coneExtents(100, rad(80), rad(10)).far).toBe(Infinity);
    expect(coneExtents(100, rad(85), rad(10)).far).toBe(Infinity);
    expect(Number.isFinite(coneExtents(100, rad(70), rad(10)).far)).toBe(true);
  });
  it('α < β: Der Fußpunkt liegt im Fleck, die nahe Kante auf der Gegenseite', () => {
    expect(coneExtents(100, rad(3), rad(8)).near).toBeLessThan(0);
  });
});

describe('poseFromRay / tiltOf', () => {
  it('senkrecht: Neigung 0, Höhe in Pixeln', () => {
    const p = poseFromRay([0.2, 1.5, -3.9], [0, 0, -1], rect, 1280)!;
    expect(p.ax).toBeCloseTo(0); expect(p.ay).toBeCloseTo(0);
    expect(p.h).toBeCloseTo(0.6 * 1280);
    expect(tiltOf(p)).toBeCloseTo(0);
  });
  it('30° nach rechts oben geneigt: Komponenten und Winkel stimmen', () => {
    const s = Math.sin(rad(30)), c = Math.cos(rad(30));
    const p = poseFromRay([0, 1.4, -4.0], [s * Math.SQRT1_2, s * Math.SQRT1_2, -c], rect, 1000)!;
    expect(p.ax).toBeCloseTo(s * Math.SQRT1_2); expect(p.ay).toBeCloseTo(s * Math.SQRT1_2);
    expect(tiltOf(p)).toBeCloseTo(rad(30));
    expect(p.h).toBeCloseTo(500);
  });
  it('gedrehte Wand: Komponenten folgen rect.right/up', () => {
    const left: PosterRect = { ...rect, center: [-3, 1.4, -2], right: [0, 0, -1], normal: [1, 0, 0] };
    const p = poseFromRay([-2.5, 1.4, -2], [-Math.cos(rad(20)), 0, -Math.sin(rad(20))], left, 1000)!;
    expect(p.ax).toBeCloseTo(Math.sin(rad(20)));                   // -z ist "rechts" auf dieser Wand
    expect(tiltOf(p)).toBeCloseTo(rad(20));
  });
  it('Strahl von der Wand weg oder hinter der Wand: null', () => {
    expect(poseFromRay([0, 1.4, -3.9], [0, 0, 1], rect, 1000)).toBeNull();
    expect(poseFromRay([0, 1.4, -5], [0, 0, -1], rect, 1000)).toBeNull();
    expect(poseFromRay([0, 1.4, -3.9], [1, 0, 0], rect, 1000)).toBeNull();
  });
});

describe('coneReach', () => {
  it('senkrecht: etwa der Radius, mit Reserve', () => {
    const r = coneReach({ ax: 0, ay: 0, h: 100 }, rad(5), 1280);
    expect(r).toBeGreaterThan(100 * Math.tan(rad(5)));
    expect(r).toBeLessThan(100 * Math.tan(rad(5)) * 1.5 + 5);
  });
  it('geneigt: größer als senkrecht, deckt die ferne Kante ab', () => {
    const pose = { ax: Math.sin(rad(50)), ay: 0, h: 100 };
    const r = coneReach(pose, rad(8), 1280);
    const far = 100 * Math.tan(rad(58)) - 100 * Math.tan(rad(50));
    expect(r).toBeGreaterThanOrEqual(far);
    expect(r).toBeGreaterThan(coneReach({ ax: 0, ay: 0, h: 100 }, rad(8), 1280));
  });
  it('offener Kegelschnitt wird bei der maximalen Reichweite gekappt', () => {
    const r = coneReach({ ax: Math.sin(rad(82)), ay: 0, h: 100 }, rad(10), 1280);
    expect(r).toBe(MAX_REACH_M * 1280);
  });
  it('coneSpec: halber Öffnungswinkel aus dem vollen', () => {
    expect(coneSpec({ ax: 0, ay: 0, h: 100 }, 8, 1280).beta).toBeCloseTo(rad(4));
  });
});
