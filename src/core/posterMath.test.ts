import { describe, expect, it } from 'vitest';
import { corner, isWallLike, rayPlane, rectFromPoints, toUV, wallBasis } from './posterMath';
import { dot, type Vec3 } from './vec';

const OPTS = { minSize: 0.2, maxSize: 2, aspect: null as number | null };
const close = (a: number, b: number, eps = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe('wallBasis', () => {
  it('Wand mit Normale +z: right = +x, up = +y', () => {
    const b = wallBasis([0, 0, 1])!;
    expect(b.right.map((x) => Math.round(x))).toEqual([1, 0, 0]);
    expect(b.up.map((x) => Math.round(x))).toEqual([0, 1, 0]);
  });
  it('Wand mit Normale +x: right zeigt von der Wand aus gesehen nach rechts (-z)', () => {
    const b = wallBasis([1, 0, 0])!;
    expect(b.right.map((x) => Math.round(x + 0))).toEqual([0, 0, -1]);
  });
  it('liefert null für Boden/Decke', () => {
    expect(wallBasis([0, 1, 0])).toBeNull();
    expect(isWallLike([0, 1, 0])).toBe(false);
    expect(isWallLike([0, 0.1, 1])).toBe(true);   // ~6° Neigung
    expect(isWallLike([0, 0.5, 0.87])).toBe(false); // 30° Neigung
  });
});

describe('rectFromPoints', () => {
  it('A links oben, B rechts unten: Breite/Höhe/Mitte stimmen', () => {
    const r = rectFromPoints([-0.5, 1.8, -2], [0.5, 1.0, -2], [0, 0, 1], OPTS)!;
    expect(r.valid).toBe(true);
    close(r.rect.width, 1.0); close(r.rect.height, 0.8);
    expect(r.rect.center).toEqual([0, 1.4, -2]);
  });
  it('ist gravitationsausgerichtet, auch wenn B leicht vor/hinter der Wand liegt', () => {
    const r = rectFromPoints([-0.5, 1.8, -2], [0.5, 1.0, -1.97], [0, 0, 1], OPTS)!;
    close(r.rect.center[2], -2); // Mitte bleibt in der Ebene von A
    close(dot(r.rect.up, [0, 1, 0]), 1);
  });
  it('akzeptiert beliebige Diagonalen (B links oben von A)', () => {
    const r = rectFromPoints([0.5, 1.0, -2], [-0.5, 1.8, -2], [0, 0, 1], OPTS)!;
    close(r.rect.width, 1.0); close(r.rect.height, 0.8);
    expect(r.rect.center.map((x) => +x.toFixed(6))).toEqual([0, 1.4, -2]);
  });
  it('funktioniert auf gedrehten Wänden (Normale +x)', () => {
    // Wand bei x=3, Nutzer links davon; right = -z
    const r = rectFromPoints([3, 1.8, 0.5], [3, 1.0, -0.5], [1, 0, 0], OPTS)!;
    close(r.rect.width, 1.0); close(r.rect.height, 0.8);
    expect(r.rect.center.map((x) => +x.toFixed(6))).toEqual([3, 1.4, 0]);
  });
  it('markiert zu kleine Rechtecke als ungültig', () => {
    const r = rectFromPoints([0, 1, -2], [0.1, 0.9, -2], [0, 0, 1], OPTS)!;
    expect(r.valid).toBe(false);
    expect(r.reason).toBe('tooSmall');
  });
  it('erkennt entartete Rechtecke', () => {
    const r = rectFromPoints([0, 1, -2], [0, 1, -2], [0, 0, 1], OPTS)!;
    expect(r.reason).toBe('degenerate');
  });
  it('begrenzt die Größe und erhält die Proportionen', () => {
    const r = rectFromPoints([0, 3, -2], [4, 1, -2], [0, 0, 1], OPTS)!;
    close(r.rect.width, 2); close(r.rect.height, 1);
  });
  it('Seitenverhältnis-Sperre 16:9: B-Punkt wird enthalten, Verhältnis exakt', () => {
    const r = rectFromPoints([0, 2, -2], [1.6, 1.5, -2], [0, 0, 1], { ...OPTS, aspect: 16 / 9 })!;
    close(r.rect.width / r.rect.height, 16 / 9);
    expect(r.rect.width).toBeGreaterThanOrEqual(1.6 - 1e-9);
    expect(r.rect.height).toBeGreaterThanOrEqual(0.5 - 1e-9);
  });
  it('null bei waagerechter Fläche', () => {
    expect(rectFromPoints([0, 0, 0], [1, 0, 1], [0, 1, 0], OPTS)).toBeNull();
  });
});

describe('corner / toUV / rayPlane', () => {
  const rect = rectFromPoints([-0.5, 1.8, -2], [0.5, 1.0, -2], [0, 0, 1], OPTS)!.rect;
  it('Ecken stimmen', () => {
    expect(corner(rect, 'topLeft').map((x) => +x.toFixed(6))).toEqual([-0.5, 1.8, -2]);
    expect(corner(rect, 'bottomRight').map((x) => +x.toFixed(6))).toEqual([0.5, 1.0, -2]);
  });
  it('UV: Mitte = (.5,.5), unten links = (0,0), oben rechts = (1,1)', () => {
    const c = toUV(rect, rect.center); close(c.u, 0.5); close(c.v, 0.5);
    const bl = toUV(rect, corner(rect, 'bottomLeft')); close(bl.u, 0); close(bl.v, 0);
    const tr = toUV(rect, corner(rect, 'topRight')); close(tr.u, 1); close(tr.v, 1);
  });
  it('Strahl trifft die Wand an der erwarteten Stelle', () => {
    const o: Vec3 = [0, 1.4, 0];
    const hit = rayPlane(o, [0, 0, -1], [0, 0, -2], [0, 0, 1])!;
    close(hit.t, 2);
    expect(hit.point).toEqual([0, 1.4, -2]);
    expect(rayPlane(o, [0, 0, 1], [0, 0, -2], [0, 0, 1])).toBeNull(); // von der Wand weg
    expect(rayPlane(o, [1, 0, 0], [0, 0, -2], [0, 0, 1])).toBeNull(); // parallel
  });
});
