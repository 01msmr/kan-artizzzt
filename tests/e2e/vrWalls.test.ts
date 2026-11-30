import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { aimController, frames, logText, openSpike, startEnv, stopEnv, type Env } from './helpers';
import { ctl } from './shelfHelpers';

let env: Env;
beforeAll(async () => { env = await startEnv(); });
afterAll(async () => { await stopEnv(env); });

const sp = <T>(page: Page, expr: string) => page.evaluate(`(() => { const k = window.__kan, s = k.spike; return ${expr}; })()`) as Promise<T>;

describe('VR-Wände: erkannte Raumebenen', () => {
  it('VR mit erkanntem Raum: Wände kommen aus den Ebenen, werden eingeblendet, der virtuelle Raum ist weg', async () => {
    const { page, errors } = await openSpike(env, 'm1', { mode: 'VR', environment: 'living_room' });
    await frames(page, 30);
    expect(await sp<string>(page, 's.wallSource')).toBe('planes');
    expect(await sp<number>(page, 's.mr.planes.filter((p) => p.placeable).length')).toBeGreaterThan(0);
    expect(await sp<boolean>(page, 's.room.visible')).toBe(false);                       // fester virtueller Raum aus
    expect(await sp<number>(page, 's.vrPlaneView ? s.vrPlaneView.children.length : 0')).toBeGreaterThan(3);   // erkannte Ebenen als Anzeige (kein Passthrough)
    expect(await logText(page)).toMatch(/Wände \(VR\): erkannte Raumebenen/);
    expect(errors).toEqual([]);
  });

  it('der Strahl trifft die erkannte Wand, nicht den festen virtuellen Raum; nur „wall" ist platzierbar', async () => {
    const { page } = await openSpike(env, 'm1', { mode: 'VR', environment: 'living_room' });
    await frames(page, 30);
    const hit = await page.evaluate(() => {
      const s = (window as any).__kan.spike;
      const walls = (s.mr.planes as any[]).filter((p) => p.placeable && p.polygon.length);
      walls.sort((a, b) => b.polygon.length - a.polygon.length);
      const w = walls[0];
      const user = [0, 1.6, 0], t = [w.origin[0], 1.4, w.origin[2]];
      const d = [t[0] - user[0], t[1] - user[1], t[2] - user[2]]; const l = Math.hypot(...d);
      const h = s.provider.raycast(user, d.map((x) => x / l));
      return h ? { id: h.wallId as string, placeable: h.placeable as boolean, fromPlanes: String(h.wallId).startsWith('plane-') } : null;
    });
    expect(hit).toBeTruthy();
    expect(hit!.fromPlanes).toBe(true);
    expect(hit!.placeable).toBe(true);
  });

  it('VR ohne erkannte Wand: nach der Wartezeit Rückfall auf den virtuellen Raum mit Hinweis', async () => {
    const { page } = await openSpike(env, 'm1', { mode: 'VR' });                    // Standardumgebung ohne Ebenen
    await frames(page, 10);
    expect(await sp<string>(page, 's.wallSource')).toBe('virtual');
    expect(await sp<boolean>(page, 's.room.visible')).toBe(true);
    expect(await sp<boolean>(page, '!s.vrPlaneView')).toBe(true);
    expect(await logText(page)).toMatch(/Keine Wand erkannt/);
  });

  it('Wartezeit: solange noch keine Wand erkannt ist (Gerät: erste Sekunden), bleibt die Quelle „planes"', async () => {
    const { page } = await openSpike(env, 'm1', { mode: 'VR' });
    await frames(page, 3);
    // Der Helfer hat die Wartezeit auf 0 gesetzt: für den echten Wert zurückstellen und eine neue Session simulieren
    await page.evaluate(() => { const s = (window as any).__kan.spike; s.noWallTimeoutS = 8; s.onSessionStart((window as any).__kan.app, (window as any).__kan.app.session); });
    await frames(page, 5);
    expect(await sp<string>(page, 's.wallSource')).toBe('planes');                   // wartet noch auf Ebenen
    await page.evaluate(() => { (window as any).__kan.spike.noWallTimeoutS = 0.1; });
    await frames(page, 12);
    expect(await sp<string>(page, 's.wallSource')).toBe('virtual');
  });
});

const ROOM: [number, number][] = [[-2, -1.5], [2, -1.5], [2, 1.5], [-2, 1.5]];          // 4 × 3 m, Nutzer in der Mitte
const rayHit = (page: Page, o: number[], d: number[]) => page.evaluate(([oo, dd]) => {
  const h = (window as any).__kan.spike.provider.raycast(oo, dd);
  return h ? { t: h.t as number, id: h.wallId as string, placeable: h.placeable as boolean, z: h.point[2] as number } : null;
}, [o, d] as const);

describe('VR-Wände: Roomscale-Begrenzung und Berühren', () => {
  it('ohne erkannte Ebenen, aber mit Roomscale-Begrenzung: Wände aus dem Polygon, Strahl trifft die Begrenzungswand', async () => {
    const { page, errors } = await openSpike(env, 'm1', { mode: 'VR' });
    await page.evaluate((poly) => (window as any).__kan.spike.bounds.setPolygon(poly), ROOM);
    await frames(page, 6);
    expect(await sp<string>(page, 's.wallSource')).toBe('bounds');
    expect(await sp<boolean>(page, 's.room.visible')).toBe(false);
    expect(await sp<number>(page, 's.boundsWalls.filter((p) => p.label === "wall").length')).toBe(4);
    const hit = await rayHit(page, [0, 1.5, 0], [0, 0, -1]);
    expect(hit!.id).toMatch(/^bound-/); expect(hit!.t).toBeCloseTo(1.5, 3); expect(hit!.placeable).toBe(true);
    expect(await logText(page)).toMatch(/Roomscale-Begrenzung/);
    expect(errors).toEqual([]);
  });

  it('Controller-Spitze an die echte Wand + Stick-Klick: Begrenzungswand wird dorthin verschoben und gespeichert', async () => {
    const { page } = await openSpike(env, 'm1', { mode: 'VR' });
    await page.evaluate((poly) => { localStorage.clear(); (window as any).__kan.spike.bounds.setPolygon(poly); }, ROOM);
    await frames(page, 6);
    // Spitze 20 cm hinter der Begrenzung (die echte Wand liegt weiter weg), Stick-Klick
    await aimController(page, 'right', [0.3, 1.4, -1.7], [0.3, 1.4, -5]); await frames(page, 3);
    await ctl(page, 'right', 'updateButtonValue', 'thumbstick', 1); await frames(page, 3);
    await ctl(page, 'right', 'updateButtonValue', 'thumbstick', 0); await frames(page, 3);
    expect((await rayHit(page, [0, 1.5, 0], [0, 0, -1]))!.t).toBeCloseTo(1.7, 3);              // Wand liegt jetzt bei z = −1,7
    expect((await rayHit(page, [0, 1.5, 0], [0, 0, 1]))!.t).toBeCloseTo(1.5, 3);               // andere Wände unverändert
    expect(await logText(page)).toMatch(/Wand abgeglichen: -20 cm/);
    // gespeichert je Begrenzung: nach Neustart der Quelle bleibt der Abgleich
    await page.evaluate((poly) => { const s = (window as any).__kan.spike; s.wallSource = 'virtual'; s.onSessionStart((window as any).__kan.app, (window as any).__kan.app.session); s.bounds.setPolygon(poly); s.noWallTimeoutS = 0; }, ROOM);
    await frames(page, 8);
    expect((await rayHit(page, [0, 1.5, 0], [0, 0, -1]))!.t).toBeCloseTo(1.7, 3);
  });

  it('ohne Ebenen und ohne Begrenzung: Berühren setzt die Wand (eine Berührung quer zur Blickrichtung, zwei durch beide Punkte)', async () => {
    const { page } = await openSpike(env, 'm1', { mode: 'VR' });
    await frames(page, 6);
    expect(await sp<string>(page, 's.wallSource')).toBe('virtual');
    const stickClick = async () => { await ctl(page, 'right', 'updateButtonValue', 'thumbstick', 1); await frames(page, 3); await ctl(page, 'right', 'updateButtonValue', 'thumbstick', 0); await frames(page, 3); };
    await aimController(page, 'right', [0.1, 1.4, -1.2], [0.1, 1.4, -5]); await frames(page, 3);
    await stickClick();
    expect(await sp<string>(page, 's.wallSource')).toBe('touch');
    const hit1 = await rayHit(page, [0, 1.6, 0], [0, 0, -1]);
    expect(hit1!.id).toBe('touch'); expect(hit1!.t).toBeGreaterThan(1.1); expect(hit1!.t).toBeLessThan(1.3);
    // zweite Berührung 1 m seitlich und etwas tiefer: Wand wird schräg durch beide Punkte
    await aimController(page, 'right', [1.1, 1.4, -1.6], [1.1, 1.4, -5]); await frames(page, 3);
    await stickClick();
    expect(await sp<number>(page, 's.touchPoints.length')).toBe(2);
    const hit2 = await rayHit(page, [1.1, 1.6, 0], [0, 0, -1]);
    expect(hit2!.t).toBeGreaterThan(1.5); expect(hit2!.t).toBeLessThan(1.7);
    // nachdem ein Poster hängt, ändern Stick-Klicks die Wand nicht mehr (Stick = Wiederholen)
    expect(await logText(page)).toMatch(/Wand gesetzt/);
  });

  it('erkannte Ebenen gewinnen immer: kommen sie später, wechselt die Quelle von Begrenzung auf planes', async () => {
    const { page } = await openSpike(env, 'm1', { mode: 'VR', environment: 'living_room' });
    await frames(page, 30);
    await page.evaluate((poly) => (window as any).__kan.spike.bounds.setPolygon(poly), ROOM);
    await frames(page, 5);
    expect(await sp<string>(page, 's.wallSource')).toBe('planes');                      // Begrenzung ist nur Rückfall
  });
});
