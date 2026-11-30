import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { frames, startEnv, stopEnv, type Env } from './helpers';
import { setup } from './shelfHelpers';

let env: Env;
beforeAll(async () => { env = await startEnv(); });
afterAll(async () => { await stopEnv(env); });

const maxAlpha = (page: Page, which: 'painter' | 'sketchPainter') => page.evaluate((w) => {
  const k = (window as any).__kan; const p = k.spike.poster[w]; const buf = new Uint8Array(p.width * p.height * 4);
  k.app.renderer.readRenderTargetPixels(p.rt, 0, 0, p.width, p.height, buf);
  let a = 0; for (let i = 3; i < buf.length; i += 4) if (buf[i] > a) a = buf[i];
  return a;
}, which);

describe('Vorzeichnung in der Galerie', () => {
  it('Speichern und Wiederherstellen bringt die Skizze zurück; Farbe und Download bleiben ohne Skizze', async () => {
    const { page } = await setup(env, 'm4');
    await frames(page, 3);
    const id = await page.evaluate(async () => {
      const k = (window as any).__kan; const s = k.spike;
      for (let i = 0; i < 14; i++) { s.poster.paint.extend('r', { x: 120 + i * 12, y: 200, r: 6, flow: 0.9, color: 0x4f7cff, brush: { soft: 0.25, grain: 0.5 }, dripFactor: 0, surface: 'sketch', dwellFrames: 0 }); s.poster.paint.update(1 / 72); }
      s.poster.paint.end('r'); s.poster.paint.update(1 / 72);
      s.poster.hasSketch = true; s.poster.lock();
      await s.save(k.app, 'test');
      return s.poster.id as string;
    });
    // Neustart mit demselben Poster (Desktop)
    await page.goto(env.url + '/#m4?restore=' + id);
    await page.waitForFunction(() => !!(window as any).__kan?.spike?.poster, null, { timeout: 30000 });
    expect(await page.evaluate(() => (window as any).__kan.spike.poster.hasSketch)).toBe(true);
    expect(await maxAlpha(page, 'sketchPainter')).toBeGreaterThan(150);          // Skizze ist wieder da
    expect(await maxAlpha(page, 'painter')).toBe(0);                             // Farbfläche bleibt leer
    // Gespeicherter Datensatz: Skizze getrennt, das Download-PNG (Papier) enthält sie nicht
    const rec = await page.evaluate(async (pid) => {
      const k = (window as any).__kan; const store = await k.store.PosterStore.open();
      const r = await store.get(pid); store.close();
      return { hasSketch: !!r.sketchPng, sketchBytes: r.sketchPng?.size ?? 0 };
    }, id);
    expect(rec.hasSketch).toBe(true); expect(rec.sketchBytes).toBeGreaterThan(50);
  });

  it('Poster ohne Skizze speichert keine (kein sketchPng)', async () => {
    const { page } = await setup(env, 'm4');
    await frames(page, 3);
    const has = await page.evaluate(async () => {
      const k = (window as any).__kan; const s = k.spike;
      s.poster.paint.extend('r', { x: 100, y: 100, r: 12, flow: 0.9, color: 0xe53935, brush: { soft: 0.4, grain: 0 }, dripFactor: 0, dwellFrames: 0 });
      s.poster.paint.end('r'); s.poster.paint.update(1 / 72); s.poster.lock();
      await s.save(k.app, 'test');
      const store = await k.store.PosterStore.open(); const r = await store.get(s.poster.id); store.close();
      return !!r.sketchPng;
    });
    expect(has).toBe(false);
  });
});
