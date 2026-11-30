import { expect } from 'vitest';
import type { Page } from 'playwright-core';
import { aimController, frames, openSpike, squeeze, trigger, type Env } from './helpers';

export type V = [number, number, number];
export type Hand = 'left' | 'right';
export const press = async (page: Page, kind: 'trigger' | 'squeeze') => {
  const f = kind === 'trigger' ? trigger : squeeze;
  await f(page, 'right', 1); await frames(page, 3);
  await f(page, 'right', 0); await frames(page, 3);
};
export const near = (a: number, b: number, tol = 0.01) => expect(Math.abs(a - b), `${a} ≈ ${b}`).toBeLessThanOrEqual(tol);
export const ctl = (page: Page, hand: Hand, fn: string, ...args: unknown[]) =>
  page.evaluate(([h, f, a]) => (window as any).__iwer.device.controllers[h as string][f as string](...(a as unknown[])), [hand, fn, args] as const);

/** Poster an die Rückwand hängen, Regal entsteht rechts daneben. */
export async function setup(env: Env, spike = 'm4', before?: (page: Page) => Promise<void>): Promise<{ page: Page; errors: string[] }> {
  const o = await openSpike(env, spike, { mode: 'VR' });
  const page = o.page;
  await frames(page, 5);
  if (before) await before(page);
  await aimController(page, 'right', [0, 1.4, 0], [-0.5, 1.8, -4.5]); await frames(page, 3); await press(page, 'trigger');
  await aimController(page, 'right', [0, 1.4, 0], [0.5, 1.0, -4.5]); await frames(page, 3); await press(page, 'trigger');
  return o;
}
export const slotWorld = (page: Page, id: string) => page.evaluate((sid) => {
  const s = (window as any).__kan.spike; const slot = s.shelf.slot(sid); return s.view.toWorld(slot.pos) as V;
}, id);
export const binWorld = (page: Page) => page.evaluate(() => { const s = (window as any).__kan.spike; return s.view.toWorld(s.shelf.binPos) as V; });
export const heldInfo = (page: Page, side: Hand) => page.evaluate((sd) => {
  const h = (window as any).__kan.spike.held[sd as string]; return h ? { color: h.can.colorId as string, ml: h.can.volumeMl as number, shaken: h.can.shaken as number, empty: h.can.empty as boolean } : null;
}, side);
/** Hand mit Grip an eine Position bringen (Strahl zeigt zur Wand). */
export const moveTo = async (page: Page, hand: Hand, p: V, look: V = [p[0], p[1], -4.6]) => { await aimController(page, hand, p, look); await frames(page, 3); };
export const grab = async (page: Page, hand: Hand, id: string) => {
  const w = await slotWorld(page, id);
  await moveTo(page, hand, w);
  await ctl(page, hand, 'updateButtonValue', 'squeeze', 1); await frames(page, 3);
};
/** Dose ablegen: Grip erst loslassen (die Dose bleibt in der Hand), dann erneut drücken. */
export const drop = async (page: Page, hand: Hand) => {
  await ctl(page, hand, 'updateButtonValue', 'squeeze', 0); await frames(page, 2);
  await ctl(page, hand, 'updateButtonValue', 'squeeze', 1); await frames(page, 3);
  await ctl(page, hand, 'updateButtonValue', 'squeeze', 0); await frames(page, 3);
};
export const alphaAt = (page: Page, u: number, v: number) => page.evaluate(([uu, vv]) => {
  const k = (window as any).__kan; const p = k.spike.poster.painter; const buf = new Uint8Array(p.width * p.height * 4);
  k.app.renderer.readRenderTargetPixels(p.rt, 0, 0, p.width, p.height, buf);
  const cx = Math.round(uu * p.width), cy = Math.round(vv * p.height); let a = 0, r = 0, g = 0;
  for (let dy = -8; dy <= 8; dy++) for (let dx = -8; dx <= 8; dx++) { const i = ((cy + dy) * p.width + cx + dx) * 4; if (buf[i + 3] > a) { a = buf[i + 3]; r = buf[i]; g = buf[i + 1]; } }
  return { a, r, g };
}, [u, v] as const);

