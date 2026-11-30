import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { frames, logText, startEnv, stopEnv, trigger, type Env } from './helpers';
import { ctl, grab, heldInfo, moveTo, near, setup, slotWorld, type Hand, type V } from './shelfHelpers';

let env: Env;
beforeAll(async () => { env = await startEnv(); });
afterAll(async () => { await stopEnv(env); });

const capSlotWorld = (page: Page, id: string) => page.evaluate((sid) => {
  const s = (window as any).__kan.spike; const slot = s.shelf.capSlots.find((c: any) => c.id === sid); return s.view.toWorld(slot.pos) as V;
}, id);
const nozzleWorld = (page: Page, side: Hand) => page.evaluate((sd) => {
  const h = (window as any).__kan.spike.held[sd as string];
  const q = h.mesh.quaternion; // Düse = Dosenmittelpunkt + 0,082 entlang der Dosenachse (Y gedreht)
  const x = q.x, y = q.y, z = q.z, w = q.w;
  const up = [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)];
  return [h.pos.x + up[0] * 0.082, h.pos.y + up[1] * 0.082, h.pos.z + up[2] * 0.082] as V;
}, side);
const capId = (page: Page, side: Hand) => page.evaluate((sd) => (window as any).__kan.spike.held[sd as string]?.can.capId as string | undefined, side);
const heldCapId = (page: Page, side: Hand) => page.evaluate((sd) => (window as any).__kan.spike.heldCap[sd as string]?.capId as string | null ?? null, side);
const flick = async (page: Page, hand: Hand, x: number) => {
  await ctl(page, hand, 'updateAxes', 'thumbstick', x, 0); await frames(page, 3);
  await ctl(page, hand, 'updateAxes', 'thumbstick', 0, 0); await frames(page, 3);
};
/** Gehaltenen Kopf (Position des Grips) auf ein Ziel bringen: Controller um die Abweichung verschieben. */
const placeCapAt = async (page: Page, hand: Hand, target: V) => {
  for (let i = 0; i < 4; i++) {
    const done = await page.evaluate(([hd, t]) => {
      const s = (window as any).__kan.spike; const c = (window as any).__iwer.device.controllers[hd as string];
      const hc = s.heldCap[hd as string];
      if (!hc) return true;                                   // schon aufgesteckt
      const g = hc.pos; const tt = t as number[];
      c.position.set(c.position.x + tt[0] - g.x, c.position.y + tt[1] - g.y, c.position.z + tt[2] - g.z);
      return false;
    }, [hand, target] as const);
    if (done) return;
    await frames(page, 2);
  }
};
const bbox = (page: Page) => page.evaluate(() => {
  const k = (window as any).__kan; const p = k.spike.poster.painter;
  const buf = new Uint8Array(p.width * p.height * 4);
  k.app.renderer.readRenderTargetPixels(p.rt, 0, 0, p.width, p.height, buf);
  let x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1;
  for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) if (buf[(y * p.width + x) * 4 + 3] > 10) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return x1 < 0 ? null : { w: x1 - x0 + 1, h: y1 - y0 + 1 };
});

describe('M6 Köpfe', () => {
  it('Cap-Tablett: fünf Köpfe auf dem untersten Brett unter den Dosen', async () => {
    const { page, errors } = await setup(env);
    const info = await page.evaluate(() => { const s = (window as any).__kan.spike; return s.shelf.capSlots.map((c: any) => c.capId as string); });
    expect(info).toEqual(['skinny', 'standard', 'fat', 'fan', 'soft']);
    const fan = await capSlotWorld(page, 'cap-fan'), red = await slotWorld(page, 'can-purple');
    expect(fan[1]).toBeLessThan(red[1] - 0.2);                  // unter der zweiten Dosenreihe
    near(fan[2], red[2] - 0.01, 0.02);
    expect(errors).toEqual([]);
  });

  it('Schnellwechsel (Thumbstick): schaltet durch alle Köpfe, auch rückwärts und im Kreis', async () => {
    const { page } = await setup(env);
    await grab(page, 'right', 'can-red');
    expect(await capId(page, 'right')).toBe('standard');
    await flick(page, 'right', 1); expect(await capId(page, 'right')).toBe('fat');
    await flick(page, 'right', 1); expect(await capId(page, 'right')).toBe('fan');
    await flick(page, 'right', -1); await flick(page, 'right', -1); expect(await capId(page, 'right')).toBe('standard');
    await flick(page, 'right', -1); expect(await capId(page, 'right')).toBe('skinny');
    await flick(page, 'right', -1); expect(await capId(page, 'right')).toBe('soft');          // im Kreis
    expect(await logText(page)).toMatch(/Rechte Dose: Rot · Soft/);
  });

  it('Aufstecken: Kopf in der einen Hand an die Düse der Dose in der anderen halten', async () => {
    const { page, errors } = await setup(env);
    await grab(page, 'right', 'can-red');
    await moveTo(page, 'right', [0.3, 1.2, -3.8], [0.3, 1.2, -4.5]);
    expect(await capId(page, 'right')).toBe('standard');

    // Kopf "fan" mit der linken Hand vom Tablett nehmen
    const fanPos = await capSlotWorld(page, 'cap-fan');
    await moveTo(page, 'left', fanPos);
    await ctl(page, 'left', 'updateButtonValue', 'squeeze', 1); await frames(page, 3);
    expect(await heldCapId(page, 'left')).toBe('fan');

    // zu weit weg: nichts passiert
    await placeCapAt(page, 'left', [0.3 + 0.2, 1.2, -3.8]);
    await frames(page, 5);
    expect(await heldCapId(page, 'left')).toBe('fan');
    expect(await capId(page, 'right')).toBe('standard');

    // an die Düse: aufgesteckt, Hand ist wieder leer
    await placeCapAt(page, 'left', await nozzleWorld(page, 'right'));
    await frames(page, 6);
    expect(await capId(page, 'right')).toBe('fan');
    expect(await heldCapId(page, 'left')).toBeNull();
    expect(await logText(page)).toMatch(/Rechte Dose: Rot · Fan/);
    expect(errors).toEqual([]);
  });

  it('Kopf woanders loslassen: verschwindet (zurück aufs Tablett), die Dose bleibt unverändert', async () => {
    const { page } = await setup(env);
    await grab(page, 'right', 'can-blue');
    await moveTo(page, 'right', [0.3, 1.2, -3.8], [0.3, 1.2, -4.5]);
    await moveTo(page, 'left', await capSlotWorld(page, 'cap-fat'));
    await ctl(page, 'left', 'updateButtonValue', 'squeeze', 1); await frames(page, 3);
    expect(await heldCapId(page, 'left')).toBe('fat');
    await moveTo(page, 'left', [-1, 1.2, -2]);
    await ctl(page, 'left', 'updateButtonValue', 'squeeze', 0); await frames(page, 3);
    expect(await heldCapId(page, 'left')).toBeNull();
    expect(await capId(page, 'right')).toBe('standard');
  });

  it('Fan-Kopf malt einen elliptischen Fleck, den der Controller-Roll dreht (3:1)', async () => {
    const { page, errors } = await setup(env);
    await grab(page, 'right', 'can-red');
    await page.evaluate(() => { (window as any).__kan.spike.held.right.can.shaken = 1; });
    await flick(page, 'right', 1); await flick(page, 'right', 1);        // standard → fat → fan
    expect(await capId(page, 'right')).toBe('fan');
    await ctl(page, 'right', 'updateButtonValue', 'squeeze', 1);

    const spot = async (rollDeg: number) => {
      await page.evaluate(() => (window as any).__kan.spike.poster.painter.clear());
      await moveTo(page, 'right', [0, 1.4, -4.2], [0, 1.4, -4.5]);
      await page.evaluate((deg) => {
        const c = (window as any).__iwer.device.controllers.right; const a = (deg * Math.PI) / 180 / 2;
        c.quaternion.set(0, 0, Math.sin(a), Math.cos(a));                   // Roll um die Strahlachse
      }, rollDeg);
      await frames(page, 3);
      await trigger(page, 'right', 1); await frames(page, 6); await trigger(page, 'right', 0); await frames(page, 3);
      return bbox(page);
    };
    const flat = (await spot(0))!, tall = (await spot(90))!;
    expect(flat.w / flat.h, `Roll 0°: ${flat.w} x ${flat.h}`).toBeGreaterThan(2.4);
    expect(flat.w / flat.h).toBeLessThan(3.6);
    expect(tall.h / tall.w, `Roll 90°: ${tall.w} x ${tall.h}`).toBeGreaterThan(2.4);
    expect(tall.h / tall.w).toBeLessThan(3.6);
    expect(errors).toEqual([]);
  });

  it('Runde Köpfe bleiben rund, Skinny ist enger als Fat (gleicher Abstand)', async () => {
    const { page } = await setup(env);
    await grab(page, 'right', 'can-green');
    await page.evaluate(() => { (window as any).__kan.spike.held.right.can.shaken = 1; });
    await ctl(page, 'right', 'updateButtonValue', 'squeeze', 1);
    const size = async () => {
      await page.evaluate(() => (window as any).__kan.spike.poster.painter.clear());
      await moveTo(page, 'right', [0, 1.4, -4.2], [0, 1.4, -4.5]);
      await trigger(page, 'right', 1); await frames(page, 6); await trigger(page, 'right', 0); await frames(page, 3);
      return (await bbox(page))!;
    };
    await flick(page, 'right', -1);                                 // standard → skinny
    const skinny = await size();
    await flick(page, 'right', 1); await flick(page, 'right', 1);   // → fat
    const fat = await size();
    expect(Math.abs(skinny.w / skinny.h - 1)).toBeLessThan(0.15);
    expect(Math.abs(fat.w / fat.h - 1)).toBeLessThan(0.15);
    expect(fat.w).toBeGreaterThan(skinny.w * 3);                    // Kegel 18° gegen 3°
  });
});
