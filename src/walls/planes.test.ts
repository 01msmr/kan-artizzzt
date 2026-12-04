import { describe, expect, it } from 'vitest';
import { pointInPolygon, raycastPlanes, rectPlane, StaticWallProvider, virtualRoom } from './planes';
import { dot } from '../core/vec';

const close = (a: number, b: number, eps = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe('pointInPolygon', () => {
  const sq = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
  it('innen/außen/Rand', () => {
    expect(pointInPolygon(0, 0, sq)).toBe(true);
    expect(pointInPolygon(1.5, 0, sq)).toBe(false);
    expect(pointInPolygon(0, -1.01, sq)).toBe(false);
  });
  it('nicht konvexes Polygon (L-Form)', () => {
    const l = [[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]] as const;
    expect(pointInPolygon(0.5, 1.5, l)).toBe(true);
    expect(pointInPolygon(1.5, 1.5, l)).toBe(false);
  });
});

describe('raycastPlanes', () => {
  const wall = rectPlane('w', 'wall', true, [0, 1.5, -3], [0, 0, 1], [1, 0, 0], 2, 1.5);
  it('trifft die Wand an der erwarteten Stelle, Normale zeigt zum Nutzer', () => {
    const h = raycastPlanes([wall], [0.5, 1.2, 0], [0, 0, -1])!;
    close(h.t, 3);
    expect(h.point.map((x) => +x.toFixed(9))).toEqual([0.5, 1.2, -3]);
    expect(h.normal).toEqual([0, 0, 1]);
    expect(h.wallId).toBe('w');
    expect(h.placeable).toBe(true);
  });
  it('dreht die Normale, wenn man von der Rückseite zielt', () => {
    const h = raycastPlanes([wall], [0, 1.5, -6], [0, 0, 1])!;
    close(h.normal[2], -1);
    expect(dot(h.normal, [0, 0, 1])).toBeLessThan(0);
  });
  it('verfehlt außerhalb des Polygons und bei Parallelstrahl', () => {
    expect(raycastPlanes([wall], [3, 1.5, 0], [0, 0, -1])).toBeNull();
    expect(raycastPlanes([wall], [0, 1.5, 0], [1, 0, 0])).toBeNull();
    expect(raycastPlanes([wall], [0, 1.5, 0], [0, 0, 1])).toBeNull(); // von der Wand weg
  });
  it('nächste Fläche gewinnt (Fenster vor der Wand)', () => {
    const win = rectPlane('win', 'window', false, [0, 1.5, -2.99], [0, 0, 1], [1, 0, 0], 0.5, 0.5);
    const h = raycastPlanes([wall, win], [0, 1.5, 0], [0, 0, -1])!;
    expect(h.wallId).toBe('win');
    expect(h.placeable).toBe(false);
    expect(h.label).toBe('window');
  });
  it('rotierte Wand (Normale +x)', () => {
    const w2 = rectPlane('l', 'wall', true, [-3, 1.5, -2], [1, 0, 0], [0, 0, -1], 2.5, 1.5);
    const h = raycastPlanes([w2], [0, 1.5, -2], [-1, 0, 0])!;
    close(h.t, 3);
    expect(h.normal).toEqual([1, 0, 0]);
  });
});

describe('virtualRoom', () => {
  const room = new StaticWallProvider(virtualRoom());
  it('Rückwand ist platzierbar, Boden und Decke nicht', () => {
    expect(room.raycast([0, 1.5, 0], [0, 0, -1])!.wallId).toBe('back');
    const floor = room.raycast([0, 1.5, -1], [0, -1, 0])!;
    expect(floor.label).toBe('floor');
    expect(floor.placeable).toBe(false);
    expect(room.raycast([0, 1.5, -1], [0, 1, 0])!.label).toBe('ceiling');
  });
  it('Fenster und Bild sind nicht platzierbar', () => {
    const w = room.raycast([0, 1.6, -2.6], [-1, 0, 0])!;
    expect(w.label).toBe('window');
    expect(w.placeable).toBe(false);
    const art = room.raycast([0.6, 1.7, 0], [0, 0, -1])!;
    expect(art.label).toBe('wall art');
  });
  it('alle vier Wände sind von innen erreichbar, Normalen zeigen in den Raum', () => {
    for (const [dir, id] of [[[0, 0, -1], 'back'], [[0, 0, 1], 'front'], [[-1, 0, 0], 'left'], [[1, 0, 0], 'right']] as const) {
      const h = room.raycast([0, 1.0, -1], dir as any)!; // z = -1: an Fenster und Bild vorbei
      expect(h.wallId, `Richtung ${dir}`).toBe(id);
      expect(dot(h.normal, dir as any)).toBeLessThan(0);
    }
  });
});

describe('Randtoleranz und Diagnose', () => {
  const wall = rectPlane('w', 'wall', true, [0, 1, -2], [0, 0, 1], [1, 0, 0], 1, 1);
  it('trifft knapp neben dem Rand nur mit Toleranz', async () => {
    const { raycastPlanes } = await import('./planes');
    const dir: [number, number, number] = [Math.sin(0.55), 0, -Math.cos(0.55)];   // trifft bei x≈1.26
    expect(raycastPlanes([wall], [0, 1, 0], dir)).toBeNull();
    expect(raycastPlanes([wall], [0, 1, 0], dir, 0.3)).not.toBeNull();
  });
  it('nearestMiss nennt Label und Randabstand', async () => {
    const { nearestMiss } = await import('./planes');
    expect(nearestMiss([wall], [0, 1, 0], [Math.sin(0.55), 0, -Math.cos(0.55)])).toMatch(/wall .*Rand \d+cm/);
  });
});

describe('nearestPlaneDistance', () => {
  const wall = rectPlane('w', 'wall', true, [0, 1, -2], [0, 0, 1], [1, 0, 0], 2, 1.5);        // Normale zeigt zu +z (zum Nutzer)
  it('misst die Spitze vor der erkannten Wand (positiv = Ebene zu tief)', async () => {
    const { nearestPlaneDistance } = await import('./planes');
    const r = nearestPlaneDistance([wall], [0.5, 1, -1.94], [0, 1.6, 0]);
    expect(r?.d).toBeCloseTo(0.06);
  });
  it('negativ, wenn die Spitze hinter der Ebene liegt, und mit gedrehter Normale gleich', async () => {
    const { nearestPlaneDistance } = await import('./planes');
    const flipped = { ...wall, y: [0, 0, -1] as [number, number, number], x: [-1, 0, 0] as [number, number, number] };
    expect(nearestPlaneDistance([flipped], [0, 1, -2.04], [0, 1.6, 0])?.d).toBeCloseTo(-0.04);
  });
  it('ignoriert gesperrte, ferne und seitlich weit entfernte Ebenen', async () => {
    const { nearestPlaneDistance } = await import('./planes');
    expect(nearestPlaneDistance([{ ...wall, placeable: false }], [0, 1, -1.95], [0, 1.6, 0])).toBeNull();
    expect(nearestPlaneDistance([wall], [0, 1, -1.5], [0, 1.6, 0])).toBeNull();
    expect(nearestPlaneDistance([wall], [5, 1, -1.95], [0, 1.6, 0])).toBeNull();
  });
});
