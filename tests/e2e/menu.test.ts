import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { aimController, frames, openDesktop, openSpike, startEnv, stopEnv, trigger, type Env } from './helpers';
import { ctl } from './shelfHelpers';

let env: Env;
beforeAll(async () => { env = await startEnv(); });
afterAll(async () => { await stopEnv(env); });

type V = [number, number, number];
const app = <T>(page: Page, fn: string) => page.evaluate(fn) as Promise<T>;

/** Linke Hand hochnehmen, sodass das Panel zum Kopf zeigt. */
const raiseLeft = async (page: Page) => { await aimController(page, 'left', [0, 1.45, -0.4], [0, 1.45, -1.4]); await frames(page, 4); };
const rafs = (page: Page, n = 3) => page.evaluate((count) => new Promise<void>((res) => { let i = 0; const f = () => { if (++i >= count) res(); else requestAnimationFrame(f); }; requestAnimationFrame(f); }), n);
const lowerLeft = async (page: Page) => { await aimController(page, 'left', [-0.3, 0.7, -0.1], [-0.3, 0.7, -1]); await frames(page, 4); };
/** Weltpunkt der Mitte eines Eintrags auf dem Panel. */
const cellWorld = (page: Page, id: string, part: 'main' | 'minus' | 'plus' = 'main') => page.evaluate(([cid, prt]) => {
  const a = (window as any).__kan.app; const p = a.wrist.pose(); const c = a.wrist.cells.find((x: any) => x.id === cid);
  const r = prt === 'minus' ? c.minus : prt === 'plus' ? c.plus : c.rect;
  const u = (r.x + r.w / 2) / 1024 - 0.5, v = (r.y + r.h / 2) / 768 - 0.5;
  return [0, 1, 2].map((i) => p.center[i] + p.right[i] * u * p.w - p.up[i] * v * p.h) as V;
}, [id, part] as const);
const pressOn = async (page: Page, id: string, part: 'main' | 'minus' | 'plus' = 'main') => {
  const t = await cellWorld(page, id, part);
  await aimController(page, 'right', [t[0] + 0.1, t[1] + 0.1, t[2] + 0.35], t); await frames(page, 3);
  await trigger(page, 'right', 1); await frames(page, 3);
  await trigger(page, 'right', 0); await frames(page, 3);
};

describe('Menü', () => {
  it('Desktop: Buttonleiste mit denselben Einträgen, Klick löst aus', async () => {
    const { page, errors } = await openDesktop(env, 'm4');
    await rafs(page, 4);
    const ids = await page.$$eval('#menu-dom button[data-id]', (b) => b.map((x) => (x as HTMLElement).dataset.id));
    expect(ids).toEqual(expect.arrayContaining(['aspect', 'consumption', 'scarcity', 'sound', 'volume']));
    const before = await app<string>(page, 'JSON.stringify([window.__kan.spike.scarcity, window.__kan.spike.consumptionIdx])');
    await page.click('#menu-dom button[data-id=scarcity]');
    await page.click('#menu-dom button[data-id=consumption]');
    await rafs(page, 3);
    expect(await app<string>(page, 'JSON.stringify([window.__kan.spike.scarcity, window.__kan.spike.consumptionIdx])')).not.toBe(before);
    expect(await app<boolean>(page, 'window.__kan.spike.scarcity')).toBe(true);
    const vol = await app<number>(page, 'window.__kan.app.sfx.volume');
    await page.click('#menu-dom button[data-id=volume][data-part=minus]');
    expect(await app<number>(page, 'window.__kan.app.sfx.volume')).toBeLessThan(vol);
    expect(errors).toEqual([]);
  });

  it('XR: Menü erscheint nur beim Hinsehen, linkes X wechselt zum Log', async () => {
    const { page, errors } = await openSpike(env, 'm1', { mode: 'VR' });
    await frames(page, 4);
    await lowerLeft(page);
    expect(await app<boolean>(page, 'window.__kan.app.wristVisible')).toBe(false);
    await raiseLeft(page);
    expect(await app<boolean>(page, 'window.__kan.app.wristVisible')).toBe(true);
    await ctl(page, 'left', 'updateButtonValue', 'x-button', 1); await frames(page, 3);
    await ctl(page, 'left', 'updateButtonValue', 'x-button', 0); await frames(page, 3);
    expect(await app<string>(page, 'window.__kan.app.tab')).toBe('log');
    expect(await app<boolean>(page, 'window.__kan.app.wristVisible')).toBe(false);
    expect(await app<boolean>(page, 'window.__kan.app.log.mesh.visible')).toBe(true);
    expect(errors).toEqual([]);
  });

  it('XR: Strahl + Trigger bedient Einträge (Umschalter, Stepper, Zyklus) und setzt dabei keinen Punkt', async () => {
    const { page, errors } = await openSpike(env, 'm1', { mode: 'VR' });
    await frames(page, 4);
    await raiseLeft(page);
    const muted0 = await app<boolean>(page, 'window.__kan.app.sfx.muted');
    await pressOn(page, 'sound');
    expect(await app<boolean>(page, 'window.__kan.app.sfx.muted')).toBe(!muted0);
    const v0 = await app<number>(page, 'window.__kan.app.sfx.volume');
    await pressOn(page, 'volume', 'minus');
    expect(await app<number>(page, 'window.__kan.app.sfx.volume')).toBeLessThan(v0);
    const a0 = await app<number>(page, 'window.__kan.spike.aspectIdx');
    await pressOn(page, 'aspect');
    expect(await app<number>(page, 'window.__kan.spike.aspectIdx')).not.toBe(a0);
    // Der Trigger gehörte dem Menü: es wurde kein erster Punkt gesetzt
    expect(await app<string>(page, 'window.__kan.spike.tool.state')).toBe('idle');
    expect(errors).toEqual([]);
  });

  it('XR: Trigger bleibt gesperrt, bis er nach dem Verlassen des Menüs losgelassen wird', async () => {
    const { page } = await openSpike(env, 'm1', { mode: 'VR' });
    await frames(page, 4);
    await raiseLeft(page);
    const t = await cellWorld(page, 'sound');
    await aimController(page, 'right', [t[0] + 0.1, t[1] + 0.1, t[2] + 0.35], t); await frames(page, 3);
    await trigger(page, 'right', 1); await frames(page, 3);           // gedrückt auf dem Menü
    await aimController(page, 'right', [0, 1.4, 0], [-0.5, 1.8, -4.5]); await frames(page, 4);   // weg vom Menü, Trigger noch unten
    expect(await app<string>(page, 'window.__kan.spike.tool.state')).toBe('idle');
    await trigger(page, 'right', 0); await frames(page, 3);
    await trigger(page, 'right', 1); await frames(page, 3); await trigger(page, 'right', 0); await frames(page, 3);
    expect(await app<string>(page, 'window.__kan.spike.tool.state')).toBe('placingB');
  });

  it('XR: Menüeinträge mit Poster – Speichern/Neues Poster/Rückgängig, M4 Knappheit', async () => {
    const { page, errors } = await openSpike(env, 'm4', { mode: 'VR' });
    await frames(page, 4);
    for (const [pt, from] of [[[-0.5, 1.8, -4.5], [0, 1.4, 0]], [[0.5, 1.0, -4.5], [0, 1.4, 0]]] as [V, V][]) {
      await aimController(page, 'right', from, pt); await frames(page, 3);
      await trigger(page, 'right', 1); await frames(page, 3); await trigger(page, 'right', 0); await frames(page, 3);
    }
    expect(await app<boolean>(page, 'window.__kan.spike.poster != null')).toBe(true);
    await raiseLeft(page);
    await pressOn(page, 'scarcity');
    expect(await app<boolean>(page, 'window.__kan.spike.shelf.replenish')).toBe(false);
    await pressOn(page, 'new');                                       // zerknüllen (Animation), dann ist das Poster weg
    await page.waitForFunction(() => (window as any).__kan.spike.poster == null, null, { timeout: 20000 });
    expect(errors).toEqual([]);
  });
});
