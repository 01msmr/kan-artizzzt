import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { aimController, frames, logText, openSpike, squeeze, startEnv, stopEnv, trigger, type Env } from './helpers';

let env: Env;
beforeAll(async () => { env = await startEnv(); });
afterAll(async () => { await stopEnv(env); });

type V = [number, number, number];
type Hand = 'left' | 'right';
const press = async (page: Page, kind: 'trigger' | 'squeeze') => {
  const f = kind === 'trigger' ? trigger : squeeze;
  await f(page, 'right', 1); await frames(page, 3);
  await f(page, 'right', 0); await frames(page, 3);
};
const near = (a: number, b: number, tol = 0.01) => expect(Math.abs(a - b), `${a} ≈ ${b}`).toBeLessThanOrEqual(tol);
const ctl = (page: Page, hand: Hand, fn: string, ...args: unknown[]) =>
  page.evaluate(([h, f, a]) => (window as any).__iwer.device.controllers[h as string][f as string](...(a as unknown[])), [hand, fn, args] as const);

/** Poster an die Rückwand hängen, Regal entsteht rechts daneben. */
async function setup(): Promise<{ page: Page; errors: string[] }> {
  const o = await openSpike(env, 'm4', { mode: 'VR' });
  const page = o.page;
  await frames(page, 5);
  await aimController(page, 'right', [0, 1.4, 0], [-0.5, 1.8, -4.5]); await frames(page, 3); await press(page, 'trigger');
  await aimController(page, 'right', [0, 1.4, 0], [0.5, 1.0, -4.5]); await frames(page, 3); await press(page, 'trigger');
  return o;
}
const slotWorld = (page: Page, id: string) => page.evaluate((sid) => {
  const s = (window as any).__kan.spike; const slot = s.shelf.slot(sid); return s.view.toWorld(slot.pos) as V;
}, id);
const binWorld = (page: Page) => page.evaluate(() => { const s = (window as any).__kan.spike; return s.view.toWorld(s.shelf.binPos) as V; });
const heldInfo = (page: Page, side: Hand) => page.evaluate((sd) => {
  const h = (window as any).__kan.spike.held[sd as string]; return h ? { color: h.can.colorId as string, ml: h.can.volumeMl as number, shaken: h.can.shaken as number, empty: h.can.empty as boolean } : null;
}, side);
/** Hand mit Grip an eine Position bringen (Strahl zeigt zur Wand). */
const moveTo = async (page: Page, hand: Hand, p: V, look: V = [p[0], p[1], -4.6]) => { await aimController(page, hand, p, look); await frames(page, 3); };
const grab = async (page: Page, hand: Hand, id: string) => {
  const w = await slotWorld(page, id);
  await moveTo(page, hand, w);
  await ctl(page, hand, 'updateButtonValue', 'squeeze', 1); await frames(page, 3);
};
const alphaAt = (page: Page, u: number, v: number) => page.evaluate(([uu, vv]) => {
  const k = (window as any).__kan; const p = k.spike.poster.painter; const buf = new Uint8Array(p.width * p.height * 4);
  k.app.renderer.readRenderTargetPixels(p.rt, 0, 0, p.width, p.height, buf);
  const cx = Math.round(uu * p.width), cy = Math.round(vv * p.height); let a = 0, r = 0, g = 0;
  for (let dy = -8; dy <= 8; dy++) for (let dx = -8; dx <= 8; dx++) { const i = ((cy + dy) * p.width + cx + dx) * 4; if (buf[i + 3] > a) { a = buf[i + 3]; r = buf[i]; g = buf[i + 1]; } }
  return { a, r, g };
}, [u, v] as const);

describe('M4 Wandregal', () => {
  it('Regal hängt in der Wandebene rechts neben dem Poster, 12 Dosen in zwei Reihen', async () => {
    const { page, errors } = await setup();
    const info = await page.evaluate(() => { const s = (window as any).__kan.spike; return { n: s.shelf.canSlots.length, full: s.shelf.canSlots.every((x: any) => x.can && x.can.fraction === 1) }; });
    expect(info.n).toBe(12); expect(info.full).toBe(true);
    const red = await slotWorld(page, 'can-red'), blue = await slotWorld(page, 'can-blue'), purple = await slotWorld(page, 'can-purple');
    near(red[0], 0.86); near(red[1], 1.47);   // Regalmitte 0,5 + 0,25 + 0,41 = 1,16, erste Spalte 30 cm links davon
     near(red[2], -4.5 + 0.003 + 0.05, 0.005);   // Wandebene + 3 mm + Slot-Tiefe
    near(blue[0] - red[0], 0.6, 0.002);                                                // 5 Abstände à 12 cm
    near(red[1] - purple[1], 0.28, 0.002);                                             // zweite Reihe 28 cm tiefer
    expect(red[0]).toBeGreaterThan(0.5 + 0.25);                                        // rechts vom Poster mit Abstand
    expect(errors).toEqual([]);
  });

  it('Grip an einer Dose: nehmen, Slot leer, Farbe = Dose; Loslassen am Slot rastet ein', async () => {
    const { page } = await setup();
    await grab(page, 'right', 'can-red');
    expect(await heldInfo(page, 'right')).toMatchObject({ color: 'red', empty: false });
    expect(await page.evaluate(() => (window as any).__kan.spike.shelf.slot('can-red').can)).toBeNull();
    // am Slot loslassen → zurück ins Regal (dieselbe angebrochene Dose)
    await page.evaluate(() => { const h = (window as any).__kan.spike.held.right.can; h.volumeMl = 123; });
    await ctl(page, 'right', 'updateButtonValue', 'squeeze', 0); await frames(page, 3);
    expect(await heldInfo(page, 'right')).toBeNull();
    const back = await page.evaluate(() => (window as any).__kan.spike.shelf.slot('can-red').can?.volumeMl);
    expect(back).toBe(123);
  });

  it('Sprühen mit der gehaltenen Dose malt in ihrer Farbe und verbraucht Inhalt, Wechsel = andere Dose', async () => {
    const { page, errors } = await setup();
    await grab(page, 'right', 'can-red');
    await page.evaluate(() => { (window as any).__kan.spike.held.right.can.shaken = 1; });
    await moveTo(page, 'right', [0, 1.4, -4.2]);                       // 30 cm vor dem Poster
    await ctl(page, 'right', 'updateButtonValue', 'squeeze', 1);
    await trigger(page, 'right', 1); await frames(page, 10); await trigger(page, 'right', 0); await frames(page, 3);
    const red = await alphaAt(page, 0.5, 0.5);
    expect(red.a).toBeGreaterThan(30);
    expect(red.r).toBeGreaterThan(red.g * 2);                          // rot
    const used = await heldInfo(page, 'right');
    expect(used!.ml).toBeLessThan(400);
    expect(used!.ml).toBeGreaterThan(390);                             // ein paar Frames: wenige ml

    // Dose zurückstellen, blaue greifen und woanders sprühen
    const w = await slotWorld(page, 'can-red');
    await moveTo(page, 'right', w); await ctl(page, 'right', 'updateButtonValue', 'squeeze', 0); await frames(page, 3);
    await grab(page, 'right', 'can-blue');
    await page.evaluate(() => { (window as any).__kan.spike.held.right.can.shaken = 1; });
    await moveTo(page, 'right', [0.3, 1.2, -4.2], [0.3, 1.2, -4.5]);
    await trigger(page, 'right', 1); await frames(page, 10); await trigger(page, 'right', 0); await frames(page, 3);
    const blue = await alphaAt(page, 0.8, 0.25);
    expect(blue.a).toBeGreaterThan(30);
    expect(blue.g + blue.r).toBeLessThan(blue.a);                      // bläulich: Rot/Grün klar unter dem Alphawert
    expect(errors).toEqual([]);
  });

  it('Leere Dose: kein Farbauftrag mehr, Anzeige LEER, in den Eimer geben', async () => {
    const { page } = await setup();
    await grab(page, 'right', 'can-green');
    await page.evaluate(() => { const c = (window as any).__kan.spike.held.right.can; c.volumeMl = 0.3; c.shaken = 1; });
    await moveTo(page, 'right', [0, 1.4, -4.2]);
    await ctl(page, 'right', 'updateButtonValue', 'squeeze', 1);
    await trigger(page, 'right', 1); await frames(page, 12);               // verbraucht den Rest
    expect((await heldInfo(page, 'right'))!.empty).toBe(true);
    await page.evaluate(() => (window as any).__kan.spike.poster.painter.clear());
    await frames(page, 3);
    await moveTo(page, 'right', [0.2, 1.3, -4.2], [0.2, 1.3, -4.5]);       // leer weiter sprühen: nichts malen
    await frames(page, 10);
    expect((await alphaAt(page, 0.7, 0.4)).a).toBe(0);
    await trigger(page, 'right', 0);
    expect(await logText(page)).toMatch(/Rechte Dose: .*LEER/);
    // in den Eimer
    const bin = await binWorld(page);
    await moveTo(page, 'right', bin);
    await ctl(page, 'right', 'updateButtonValue', 'squeeze', 0); await frames(page, 3);
    expect(await page.evaluate(() => (window as any).__kan.spike.binned)).toBe(1);
    expect(await heldInfo(page, 'right')).toBeNull();
  });

  it('Loslassen abseits fällt zu Boden und kommt später zurück ins Regal', async () => {
    const { page } = await setup();
    await grab(page, 'right', 'can-yellow');
    await moveTo(page, 'right', [0, 1.5, -2]);
    await ctl(page, 'right', 'updateButtonValue', 'squeeze', 0); await frames(page, 3);
    expect(await page.evaluate(() => (window as any).__kan.spike.falling.length)).toBe(1);
    await frames(page, 20);
    const y = await page.evaluate(() => (window as any).__kan.spike.falling[0]?.pos.y ?? 99);
    expect(y).toBeLessThan(1.5);
    await page.waitForFunction(() => (window as any).__kan.spike.falling.length === 0, null, { timeout: 30000 });
    expect(await page.evaluate(() => !!(window as any).__kan.spike.shelf.slot('can-yellow').can)).toBe(true);
  });

  it('Beide Hände: links blau, rechts rot, beide sprühen unabhängig', async () => {
    const { page } = await setup();
    await grab(page, 'right', 'can-red');
    await grab(page, 'left', 'can-blue');
    expect((await heldInfo(page, 'right'))!.color).toBe('red');
    expect((await heldInfo(page, 'left'))!.color).toBe('blue');
    await page.evaluate(() => { const s = (window as any).__kan.spike; s.held.right.can.shaken = 1; s.held.left.can.shaken = 1; });
    await moveTo(page, 'right', [0.3, 1.2, -4.2], [0.3, 1.2, -4.5]);
    await moveTo(page, 'left', [-0.3, 1.6, -4.2], [-0.3, 1.6, -4.5]);
    await ctl(page, 'right', 'updateButtonValue', 'squeeze', 1);
    await trigger(page, 'right', 1); await trigger(page, 'left', 1); await frames(page, 10);
    await trigger(page, 'right', 0); await trigger(page, 'left', 0); await frames(page, 3);
    const r = await alphaAt(page, 0.8, 0.25), b = await alphaAt(page, 0.2, 0.75);
    expect(r.a).toBeGreaterThan(30); expect(r.r).toBeGreaterThan(r.g * 2);
    expect(b.a).toBeGreaterThan(30); expect(b.r + b.g).toBeLessThan(b.a);
    const both = await page.evaluate(() => { const s = (window as any).__kan.spike; return [s.held.left.can.volumeMl, s.held.right.can.volumeMl]; });
    expect(both[0]).toBeLessThan(400); expect(both[1]).toBeLessThan(400);
  });

  it('Schütteln mischt die Dose (Erkennung im echten Frame-Loop)', async () => {
    const { page } = await setup();
    await grab(page, 'right', 'can-purple');
    expect((await heldInfo(page, 'right'))!.shaken).toBe(0);
    const start = await slotWorld(page, 'can-purple');
    // Der Emulator rendert in Software nur ~10 fps. Die Erkennung rechnet mit 72 Hz, deshalb feste Frame-Zeit und eine
    // Bewegung als Funktion des Frame-Index (5 Hz, ±4 cm), so sieht sie dieselbe Zeitreihe wie auf der Quest.
    await page.evaluate(() => { (window as any).__kan.spike.fixedShakeDt = 1 / 72; });
    await page.evaluate((s) => new Promise<void>((res) => {
      const sess = (window as any).__kan.app.session as XRSession; const c = (window as any).__iwer.device.controllers.right;
      let i = 0;
      const f = () => {
        c.position.set(s[0], s[1] + 0.04 * Math.sin((2 * Math.PI * 5 * i) / 72), s[2]);
        if (++i > 130) res(); else sess.requestAnimationFrame(f);
      };
      sess.requestAnimationFrame(f);
    }), start);
    expect((await heldInfo(page, 'right'))!.shaken).toBeGreaterThan(0.5);

    // ruhig gehalten (gleiche feste Zeit, nur Rauschen): bleibt ungeschüttelt
    const fresh = await page.evaluate(() => { const s = (window as any).__kan.spike; s.held.right.can.shaken = 0; s.held.right.shake.reset(); return true; });
    expect(fresh).toBe(true);
    await frames(page, 20);
    expect((await heldInfo(page, 'right'))!.shaken).toBeLessThan(0.05);
  });

  it('Knappheit (linke Y-Taste): begrenzter Vorrat statt Nachschub', async () => {
    const { page } = await setup();
    await ctl(page, 'left', 'updateButtonValue', 'y-button', 1); await frames(page, 3);
    await ctl(page, 'left', 'updateButtonValue', 'y-button', 0); await frames(page, 3);
    const rep = await page.evaluate(() => (window as any).__kan.spike.shelf.replenish);
    expect(rep).toBe(false);
    expect(await logText(page)).toMatch(/Vorrat: 24 Dosen/);
  });
});
