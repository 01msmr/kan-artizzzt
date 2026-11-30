import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { frames, startEnv, stopEnv, trigger, type Env } from './helpers';
import { alphaAt, ctl, grab, moveTo, setup, slotWorld } from './shelfHelpers';

let env: Env;
beforeAll(async () => { env = await startEnv(); });
afterAll(async () => { await stopEnv(env); });

const sp = <T>(page: Page, expr: string) => page.evaluate(`(() => { const k = window.__kan, s = k.spike; return ${expr}; })()`) as Promise<T>;

describe('Dose in der Hand', () => {
  it('Achse = Controller-Oben, Düse zeigt nach vorn (entlang des Strahls), der Sprühkopf sitzt am Trigger-Versatz', async () => {
    const { page, errors } = await setup(env, 'm4');
    await grab(page, 'right', 'can-red');
    await sp(page, 's.canNozzleOffset = [0, -0.035, 0.05]');
    await moveTo(page, 'right', [0.2, 1.4, -4.3], [0.2, 1.4, -5]);                    // Controller zeigt waagerecht nach −z
    const r = await sp<{ nozzle: number[]; ndir: number[]; up: number[]; fwd: number[]; origin: number[] }>(page, `(() => {
      const h = s.held.right, m = h.mesh, q = m.quaternion;
      const rot = (v) => { const x = v[0], y = v[1], z = v[2], qx = q.x, qy = q.y, qz = q.z, qw = q.w;
        const ix = qw * x + qy * z - qz * y, iy = qw * y + qz * x - qx * z, iz = qw * z + qx * y - qy * x, iw = -qx * x - qy * y - qz * z;
        return [ix * qw + iw * -qx + iy * -qz - iz * -qy, iy * qw + iw * -qy + iz * -qx - ix * -qz, iz * qw + iw * -qz + ix * -qy - iy * -qx]; };
      const o = k.app.input.right.origin;
      return { nozzle: h.noz.toArray(), ndir: h.ndir.toArray(), up: rot([0, 1, 0]), fwd: rot([0, 0, -1]), origin: [o.x, o.y, o.z] };
    })()`);
    const near = (a: number[], b: number[], tol = 0.01) => a.forEach((v, i) => expect(Math.abs(v - b[i]), `${a} ≈ ${b}`).toBeLessThan(tol));
    near(r.nozzle, [r.origin[0], r.origin[1] - 0.035, r.origin[2] + 0.05]);         // Offset im Strahlsystem (hier: Controller identisch ausgerichtet)
    near(r.ndir, [0, 0, -1]);                                                         // Strahl entlang der Düse = nach vorn
    near(r.fwd, r.ndir);                                                              // Düse der Dose zeigt in Sprührichtung
    near(r.up, [0, 1, 0]);                                                            // Dose steht aufrecht, Sprühkopf oben
    expect(errors).toEqual([]);
  });

  it('der Strahl beginnt an der Düsenöffnung: Treffer liegt auf Höhe der Düse, nicht der Controller-Spitze', async () => {
    const { page } = await setup(env, 'm4');
    await grab(page, 'right', 'can-red');
    await sp(page, 's.canNozzleOffset = [0, -0.04, 0.0]');
    await page.evaluate(() => { (window as any).__kan.spike.held.right.can.shaken = 1; });
    // Controller 4 cm über der Posterachse: die Düse (4 cm tiefer) trifft die Mitte des Posters (y = 1,4)
    await moveTo(page, 'right', [0, 1.44, -4.3], [0, 1.44, -5]);
    await ctl(page, 'right', 'updateButtonValue', 'squeeze', 1); await frames(page, 2);
    await trigger(page, 'right', 1); await frames(page, 10); await trigger(page, 'right', 0); await frames(page, 4);
    expect((await alphaAt(page, 0.5, 0.5)).a).toBeGreaterThan(30);                   // Mitte: dort sitzt die Düse
    expect((await alphaAt(page, 0.5, 0.5 + 0.04 / 0.8)).a).toBeLessThan(10);         // 4 cm höher (Controller-Spitze): fast nichts
  });

  it('Zielstrahl ist weg, solange eine Dose in der Hand ist oder das Poster bemalt ist; vorher sichtbar', async () => {
    const { page } = await setup(env, 'm4');
    await frames(page, 3);
    expect(await sp<boolean>(page, 'k.app.rayHidden')).toBe(false);                  // unbemaltes Poster: Strahl für die Ecken
    await grab(page, 'right', 'can-red');
    await frames(page, 2);
    expect(await sp<boolean>(page, 'k.app.rayHidden')).toBe(true);
    await ctl(page, 'right', 'updateButtonValue', 'squeeze', 0); await frames(page, 3);
    expect(await sp<boolean>(page, 'k.app.rayHidden')).toBe(false);
    await sp(page, 's.poster.lock()'); await frames(page, 3);
    expect(await sp<boolean>(page, 'k.app.rayHidden')).toBe(true);
  });

  it('Schutzkappe nur vor der ersten Verwendung: im Regal drauf, in der Hand ab, nach dem Sprühen bleibt sie auch im Regal ab; Düse trägt Farbreste', async () => {
    const { page, errors } = await setup(env, 'm4');
    await frames(page, 3);
    await sp(page, 's.shelf.respawnSec = 999; s.consumptionIdx = 2');            // Platz bleibt leer; Test-Verbrauch (25x)
    const shelfMesh = (id: string) => sp<{ overcap: boolean; residue: number }>(page, `({ overcap: s.view.cans.get('${id}').userData.overcap, residue: s.view.cans.get('${id}').userData.residue })`);
    expect((await shelfMesh('can-blue')).overcap).toBe(true);                    // frische Dose: Kappe drauf
    expect((await shelfMesh('can-red')).overcap).toBe(true);
    await grab(page, 'right', 'can-red');
    expect(await sp<boolean>(page, 's.held.right.mesh.userData.overcap')).toBe(false);   // in der Hand ohne Kappe
    expect(await sp<number>(page, 's.held.right.mesh.userData.residue')).toBe(0);         // noch sauber
    await sp(page, 's.held.right.can.shaken = 1');
    await moveTo(page, 'right', [0, 1.4, -4.3], [0, 1.4, -5]);
    await trigger(page, 'right', 1);
    await page.waitForFunction(() => (window as any).__kan.spike.held.right.mesh.userData.residue > 0.5, null, { timeout: 30000 });   // Düse zeigt Reste der Lackfarbe
    await trigger(page, 'right', 0); await frames(page, 3);
    // Dose zurückstellen: Kappe bleibt ab, Reste bleiben
    const red = await slotWorld(page, 'can-red');
    await moveTo(page, 'right', red);
    await ctl(page, 'right', 'updateButtonValue', 'squeeze', 0); await frames(page, 4);
    expect(await sp<boolean>(page, '!s.held.right')).toBe(true);
    const back = await shelfMesh('can-red');
    expect(back.overcap).toBe(false);
    expect(back.residue).toBeGreaterThan(0.5);
    expect((await shelfMesh('can-blue')).overcap).toBe(true);                    // andere Dosen bleiben zu
    expect(errors).toEqual([]);
  });
});
