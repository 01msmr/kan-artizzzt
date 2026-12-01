import { describe, expect, it } from 'vitest';
import { maskBlocks, STENCILS, type StencilMask } from '../core/stencils';
import { maskToWall, WALL_MARGIN_M, WALL_PX_PER_M } from './wallLayer';

describe('Schablone in der Wandschicht', () => {
  const PPM = 1280;
  const m: StencilMask = { def: STENCILS[0], cx: 640, cy: 500, angle: 0.3, zs: 5, pxPerM: PPM };   // gerade Kante, leicht gedreht

  it('gleicher Punkt der Wand: in Poster- und Wand-Pixeln gleich blockiert', () => {
    const w = maskToWall(m, PPM);
    expect(w.pxPerM).toBe(WALL_PX_PER_M);
    for (const [x, y] of [[640, 520], [640, 480], [300, 400], [900, 450], [640, 495], [640, 505]]) {
      const wx = (x / PPM + WALL_MARGIN_M) * WALL_PX_PER_M, wy = (y / PPM + WALL_MARGIN_M) * WALL_PX_PER_M;
      expect(maskBlocks(w, wx, wy), `${x},${y}`).toBe(maskBlocks(m, x, y));
    }
  });
  it('Höhe der Ebene bleibt in Metern gleich', () => {
    const w = maskToWall(m, PPM);
    expect(w.zs / WALL_PX_PER_M).toBeCloseTo(m.zs / PPM);
  });
});
