import { describe, expect, it } from 'vitest';
import { isPlaceable } from './mrWall';

describe('isPlaceable', () => {
  it('lässt Wände und ungenau beschriftete senkrechte Ebenen zu', () => {
    for (const l of ['wall', 'wall art', 'other', 'unknown', '']) expect(isPlaceable(l, 0.02)).toBe(true);
  });
  it('sperrt Möbel, Öffnungen, Boden und Decke', () => {
    for (const l of ['floor', 'ceiling', 'table', 'couch', 'door frame', 'window frame', 'screen', 'horizontal']) expect(isPlaceable(l, 0.02)).toBe(false);
  });
  it('sperrt waagerechte Ebenen auch mit Label "wall"', () => {
    expect(isPlaceable('wall', 1)).toBe(false);
    expect(isPlaceable('wall', -1)).toBe(false);
  });
});

describe('MrWallProvider Abgleich', () => {
  it('verschiebt platzierbare Ebenen zum Nutzer und merkt den Versatz', async () => {
    const { MrWallProvider } = await import('./mrWall');
    const mr = new MrWallProvider();
    mr.head = [0, 1.6, 0];
    mr.planes = [{ id: 'a', label: 'wall', placeable: true, origin: [0, 1, -2], x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0], polygon: [[-1, -1], [1, -1], [1, 1], [-1, 1]] }];
    (mr as any).raw = new Map([['a', [0, 1, -2]]]);
    const off = mr.calibrate('a', 0.06);
    expect(off).toBeCloseTo(0.06);
    expect(mr.planes[0].origin[2]).toBeCloseTo(-1.94);
    expect(mr.calibrate('a', 0.9)).toBeCloseTo(0.25);                    // begrenzt
  });
});
