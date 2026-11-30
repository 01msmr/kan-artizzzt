import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { aimController, frames, logText, openSpike, startEnv, stopEnv, trigger, type Env } from './helpers';
import { ctl } from './shelfHelpers';

let env: Env;
beforeAll(async () => { env = await startEnv(); });
afterAll(async () => { await stopEnv(env); });

const sp = <T>(page: Page, expr: string) => page.evaluate(`(() => { const k = window.__kan, s = k.spike; return ${expr}; })()`) as Promise<T>;
const CIRCLE: [number, number][] = Array.from({ length: 16 }, (_, i) => [Math.cos((i / 16) * Math.PI * 2), Math.sin((i / 16) * Math.PI * 2)]);      // Stationary: Kreis, Radius 1 m
const press = async (page: Page) => { await trigger(page, 'right', 1); await frames(page, 3); await trigger(page, 'right', 0); await frames(page, 3); };

describe('Stationary: Luftwand und Bogen-Layout', () => {
  it('Wandmodus „Luftwand": Wand in Armreichweite (70 cm) quer zur Blickrichtung, sichtbar, virtueller Raum aus', async () => {
    const { page, errors } = await openSpike(env, 'm4', { mode: 'VR' });
    await sp(page, "s.wallMode = 'air'");
    await frames(page, 6);
    expect(await sp<string>(page, 's.wallSource')).toBe('air');
    expect(await sp<boolean>(page, 's.room.visible')).toBe(false);
    expect(await sp<number>(page, 's.vrPlaneView ? s.vrPlaneView.children.length : 0')).toBe(1);
    const head = await sp<number[]>(page, 's.airCenter');
    const hit = await page.evaluate(([cx, cz]) => { const h = (window as any).__kan.spike.provider.raycast([cx, 1.6, cz], [0, 0, -1]); return h ? { t: h.t as number, placeable: h.placeable as boolean, nz: h.normal[2] as number } : null; }, head as [number, number]);
    expect(hit!.t).toBeGreaterThan(0.65); expect(hit!.t).toBeLessThan(0.75);
    expect(hit!.placeable).toBe(true); expect(hit!.nz).toBeGreaterThan(0.99);
    expect(await logText(page)).toMatch(/Luftwand in Armreichweite/);
    expect(errors).toEqual([]);
  });

  it('Automatik: eine kleine Begrenzung (Stationary-Kreis, < 4 m²) ergibt die Luftwand; große Begrenzung nicht', async () => {
    const { page } = await openSpike(env, 'm4', { mode: 'VR' });
    await page.evaluate((poly) => (window as any).__kan.spike.bounds.setPolygon(poly), CIRCLE);
    await frames(page, 6);
    expect(await sp<string>(page, 's.wallSource')).toBe('air');
    expect(await logText(page)).toMatch(/Stationary-Begrenzung erkannt/);
    await page.evaluate(() => (window as any).__kan.spike.bounds.setPolygon([[-2, -1.5], [2, -1.5], [2, 1.5], [-2, 1.5]]));
    await frames(page, 6);
    expect(await sp<string>(page, 's.wallSource')).toBe('bounds');                      // Roomscale-Raum: Luftwand wird verlassen
    expect(await sp<boolean>(page, '!s.airWallPlane')).toBe(true);
  });

  it('Stick-Klick: Controller-Spitze bestimmt Abstand und Richtung der Luftwand (auf 40–90 cm begrenzt)', async () => {
    const { page } = await openSpike(env, 'm4', { mode: 'VR' });
    await sp(page, "s.wallMode = 'air'");
    await frames(page, 5);
    const head = await sp<number[]>(page, 's.airCenter');
    const click = async () => { await ctl(page, 'right', 'updateButtonValue', 'thumbstick', 1); await frames(page, 3); await ctl(page, 'right', 'updateButtonValue', 'thumbstick', 0); await frames(page, 3); };
    // 55 cm vor dir, leicht rechts
    await aimController(page, 'right', [head[0] + 0.2, 1.4, head[1] - 0.5], [head[0] + 0.2, 1.4, -5]); await frames(page, 3);
    await click();
    const d = Math.hypot(0.2, 0.5);
    const hit = await page.evaluate(([cx, cz, dx, dz]) => { const l = Math.hypot(dx, dz); const h = (window as any).__kan.spike.provider.raycast([cx, 1.6, cz], [dx / l, 0, dz / l]); return h ? h.t as number : null; }, [head[0], head[1], 0.2, -0.5] as const);
    expect(hit).toBeGreaterThan(d - 0.03); expect(hit).toBeLessThan(d + 0.03);
    expect(await logText(page)).toMatch(/Luftwand gesetzt: 54 cm/);
    // zu weit (2 m): auf 90 cm begrenzt
    await aimController(page, 'right', [head[0], 1.4, head[1] - 2], [head[0], 1.4, -5]); await frames(page, 3);
    await click();
    expect(await logText(page)).toMatch(/Luftwand gesetzt: 90 cm/);
  });

  it('Bogen-Layout: Poster vor dir, Regal 55° rechts, Marker-Wand 55° links, beide im Abstand der Wand und dir zugewandt', async () => {
    const { page, errors } = await openSpike(env, 'm4', { mode: 'VR' });
    await sp(page, "s.wallMode = 'air'");
    await frames(page, 5);
    const o = await sp<number[]>(page, 's.airWallPlane.origin');
    const c = await sp<number[]>(page, 's.airCenter');
    // Poster 0,8 × 0,7 m auf der Luftwand aufhängen (zwei Trigger-Punkte)
    await aimController(page, 'right', [c[0], 1.4, c[1]], [o[0] - 0.4, 1.75, o[2]]); await frames(page, 3); await press(page);
    await aimController(page, 'right', [c[0], 1.4, c[1]], [o[0] + 0.4, 1.05, o[2]]); await frames(page, 3); await press(page);
    expect(await sp<boolean>(page, '!!s.poster && !!s.view && !!s.wallView')).toBe(true);
    const r = await page.evaluate(() => {
      const s = (window as any).__kan.spike;
      return { shelf: { o: s.view.frame.origin as number[], n: s.view.frame.normal as number[], r: s.view.frame.right as number[] }, wall: { o: s.wallView.frame.origin as number[], n: s.wallView.frame.normal as number[] }, poster: s.poster.rect.center as number[] };
    });
    const radius = Math.hypot(r.poster[0] - c[0], r.poster[2] - c[1]);
    expect(radius).toBeGreaterThan(0.6); expect(radius).toBeLessThan(0.8);
    const az = (o: number[]) => (Math.atan2(o[0] - c[0], -(o[2] - c[1])) * 180) / Math.PI;       // 0° = geradeaus (−z), positiv = rechts
    expect(az(r.shelf.o)).toBeGreaterThan(50); expect(az(r.shelf.o)).toBeLessThan(60);
    expect(az(r.wall.o)).toBeLessThan(-50); expect(az(r.wall.o)).toBeGreaterThan(-60);
    for (const f of [r.shelf, r.wall]) {
      expect(Math.hypot(f.o[0] - c[0], f.o[2] - c[1])).toBeGreaterThan(radius - 0.02); expect(Math.hypot(f.o[0] - c[0], f.o[2] - c[1])).toBeLessThan(radius + 0.02);
      const tu = [c[0] - f.o[0], c[1] - f.o[2]]; const l = Math.hypot(...tu);
      expect((f.n[0] * tu[0] + f.n[2] * tu[1]) / l).toBeGreaterThan(0.99);                       // dem Nutzer zugewandt
    }
    expect(errors).toEqual([]);
  });

  it('Menü „Wand": automatisch → Luftwand → virtueller Raum → automatisch', async () => {
    const { page } = await openSpike(env, 'm4', { mode: 'VR' });
    await frames(page, 4);
    const press1 = () => page.evaluate(() => { const k = (window as any).__kan; k.app.menuItems().find((i: any) => i.id === 'wallmode').onPress(); });
    expect(await sp<string>(page, 's.wallMode')).toBe('auto');
    await press1(); await frames(page, 5);
    expect(await sp<string>(page, 's.wallMode')).toBe('air'); expect(await sp<string>(page, 's.wallSource')).toBe('air');
    await press1(); await frames(page, 5);
    expect(await sp<string>(page, 's.wallMode')).toBe('virtual'); expect(await sp<string>(page, 's.wallSource')).toBe('virtual');
    expect(await sp<boolean>(page, 's.room.visible')).toBe(true);
    await press1(); await frames(page, 5);
    expect(await sp<string>(page, 's.wallMode')).toBe('auto');
    expect(await sp<string>(page, 's.wallSource')).toBe('virtual');                           // Standardumgebung ohne Ebenen/Begrenzung
  });
});
