import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { frames, startEnv, stopEnv, trigger, type Env } from './helpers';
import { grab, moveTo, setup } from './shelfHelpers';

let env: Env;
beforeAll(async () => { env = await startEnv(); });
afterAll(async () => { await stopEnv(env); });

/** Alpha der Wandschicht um einen Weltpunkt (Radius 4 px). */
const wallAlpha = (page: import('playwright-core').Page, x: number, y: number) => page.evaluate(([xx, yy]) => {
  const k = (window as any).__kan, s = k.spike; const w = [...s.wallLayers.values()][0]; if (!w) return -1;
  const r = [...s.wallLayers.keys()][0].rect;
  const px = w.px([xx, yy, r.center[2]]); const p = w.painter;
  const buf = new Uint8Array(p.width * p.height * 4); k.app.renderer.readRenderTargetPixels(p.rt, 0, 0, p.width, p.height, buf);
  let a = 0; for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) a = Math.max(a, buf[((Math.round(px.y) + dy) * p.width + Math.round(px.x) + dx) * 4 + 3]);
  return a;
}, [x, y] as const);

const sprayAt = async (page: import('playwright-core').Page, x: number, y: number) => {
  await moveTo(page, 'right', [x, y, -4.3], [x, y, -5]);
  await trigger(page, 'right', 1); await frames(page, 10); await trigger(page, 'right', 0); await frames(page, 4);
};

describe('Wandschicht', () => {
  it('Sprühen neben dem Poster landet auf der Wand, bleibt nach dem Abnehmen des Posters; Klebestreifen werden mitlackiert', async () => {
    const { page, errors } = await setup(env, 'm4');
    await grab(page, 'right', 'can-red');
    await page.evaluate(() => { (window as any).__kan.spike.held.right.can.shaken = 1; });
    await sprayAt(page, -0.62, 1.4);                                     // 12 cm links neben dem Poster (x −0,5 … 0,5)
    expect(await wallAlpha(page, -0.62, 1.4)).toBeGreaterThan(30);
    expect(await wallAlpha(page, 0.4, 1.0)).toBeLessThanOrEqual(5);      // woanders nichts
    await sprayAt(page, -0.49, 1.79);                                     // linke obere Ecke: dort klebt ein Streifen
    expect(await wallAlpha(page, -0.49, 1.79)).toBeGreaterThan(30);
    const before = await page.evaluate(() => { const s = (window as any).__kan.spike; return { layers: s.wallLayers.size, patches: s.poster.tapePatches.length }; });
    expect(before).toEqual({ layers: 1, patches: 4 });
    await page.evaluate(() => { const k = (window as any).__kan; k.spike.removePoster(k.app); });
    await frames(page, 4);
    expect(await wallAlpha(page, -0.62, 1.4)).toBeGreaterThan(30);        // Farbe bleibt auf der Wand
    expect(await page.evaluate(() => (window as any).__kan.spike.wallLayers.size)).toBe(1);
    expect(errors).toEqual([]);
  });
});
