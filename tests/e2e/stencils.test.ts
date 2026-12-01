import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { aimController, frames, startEnv, stopEnv, trigger, type Env } from './helpers';
import { ctl, grab, heldInfo, moveTo, setup } from './shelfHelpers';

let env: Env;
beforeAll(async () => { env = await startEnv(); });
afterAll(async () => { await stopEnv(env); });

const sp = <T>(page: Page, expr: string) => page.evaluate(`(() => { const s = window.__kan.spike; return ${expr}; })()`) as Promise<T>;
const stick = async (page: Page, x: number) => { await ctl(page, 'right', 'updateAxes', 'thumbstick', x, 0); await frames(page, 3); await ctl(page, 'right', 'updateAxes', 'thumbstick', 0, 0); await frames(page, 3); };
/** Freie (rechte) Hand: Position vor dem Poster (Abstand zur Papieroberfläche in m), zeigt zur Wand. */
const freeHand = async (page: Page, x: number, y: number, gap: number) => { await aimController(page, 'right', [x, y, -4.497 + gap], [x, y, -5]); await frames(page, 4); };
const alphaRows = (page: Page) => page.evaluate(() => {
  const k = (window as any).__kan; const p = k.spike.poster.painter; const buf = new Uint8Array(p.width * p.height * 4);
  k.app.renderer.readRenderTargetPixels(p.rt, 0, 0, p.width, p.height, buf);
  return { w: p.width as number, h: p.height as number, a: Array.from({ length: p.height }, (_, y) => { let s = 0; for (let x = 0; x < p.width; x++) s += buf[(y * p.width + x) * 4 + 3]; return s; }) };
});

describe('Schablonen', () => {
  it('Daumenstick der freien Hand wechselt rotierend durch alle Schablonen und „keine"', async () => {
    const { page, errors } = await setup(env, 'm4');
    await frames(page, 3);
    expect(await sp<number>(page, 's.stencilIdx')).toBe(7);                     // Start: keine (Marker)
    const seen: number[] = [];
    for (let i = 0; i < 8; i++) { await stick(page, 1); seen.push(await sp<number>(page, 's.stencilIdx')); }
    expect(seen).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);                              // vorwärts im Kreis
    await stick(page, -1);
    expect(await sp<number>(page, 's.stencilIdx')).toBe(6);                      // rückwärts
    expect(errors).toEqual([]);
  });

  it('Trigger an der Wand heftet an (grüner Hinweis), in der Luft ist er Marker; angeheftete Schablone bleibt', async () => {
    const { page } = await setup(env, 'm4');
    await frames(page, 3);
    await stick(page, 1);                                                        // gerade Kante
    // in der Luft (20 cm vor dem Poster): Marker-Modus, nichts angeheftet
    await freeHand(page, 0, 1.4, 0.2);
    await trigger(page, 'right', 1); await frames(page, 3);
    expect(await sp<boolean>(page, 's.penMode.right')).toBe(true);
    expect(await sp<number>(page, 's.pinned.length')).toBe(0);
    await trigger(page, 'right', 0); await frames(page, 3);
    expect(await sp<boolean>(page, 's.penMode.right')).toBe(false);
    // an der Wand (1 cm), ruhig: anheften
    await freeHand(page, 0, 1.4, 0.01);
    await frames(page, 3);
    await trigger(page, 'right', 1); await frames(page, 3); await trigger(page, 'right', 0); await frames(page, 3);
    expect(await sp<number>(page, 's.pinned.length')).toBe(1);
    expect(await sp<string>(page, 's.pinned[0].def.id')).toBe('edge');
    expect(await sp<boolean>(page, 's.penMode.right')).toBe(false);
  });

  it('Anheften nur auf dem Poster und nicht beim schnellen Wischen', async () => {
    const { page } = await setup(env, 'm4');
    await frames(page, 3);
    await stick(page, 1);
    await freeHand(page, 1.5, 1.4, 0.01);                                        // neben dem Poster (Wand daneben)
    await trigger(page, 'right', 1); await frames(page, 3); await trigger(page, 'right', 0); await frames(page, 3);
    expect(await sp<number>(page, 's.pinned.length')).toBe(0);
    expect(await sp<boolean>(page, 's.penMode.right')).toBe(false);              // losgelassen
  });

  it('gerade Kante angeheftet: kein Sprühnebel hinter der Kante, darüber normal; Grip nimmt sie ab', async () => {
    const { page } = await setup(env, 'm4');
    await frames(page, 3);
    await stick(page, 1);                                                        // gerade Kante
    await freeHand(page, 0, 1.4, 0.01); await frames(page, 3);
    await trigger(page, 'right', 1); await frames(page, 3); await trigger(page, 'right', 0); await frames(page, 3);
    expect(await sp<number>(page, 's.pinned.length')).toBe(1);
    // linke Hand: Dose, Düse 10 cm vor der Kante, zielt auf die Kante (Posterhöhe 1,4)
    await grab(page, 'left', 'can-red');
    await page.evaluate(() => { (window as any).__kan.spike.held.left.can.shaken = 1; });
    await moveTo(page, 'left', [0, 1.4, -4.4], [0, 1.4, -5]);
    await ctl(page, 'left', 'updateButtonValue', 'squeeze', 1); await frames(page, 2);
    await trigger(page, 'left', 1); await frames(page, 12); await trigger(page, 'left', 0); await frames(page, 4);
    const { w, h, a } = await alphaRows(page);
    const cy = Math.round(h / 2), band = 40;
    const above = a.slice(cy + 2, cy + band).reduce((x, y) => x + y, 0), below = a.slice(Math.max(0, cy - band), cy - 3).reduce((x, y) => x + y, 0);
    expect(w).toBeGreaterThan(100);
    expect(above).toBeGreaterThan(2000);
    expect(below).toBeLessThan(above * 0.03);                                    // hinter der Kante praktisch nichts
    // Grip der freien Hand auf der angehefteten Schablone nimmt sie ab, das Poster bleibt hängen
    await freeHand(page, 0, 1.34, 0.01); await frames(page, 2);
    await ctl(page, 'right', 'updateButtonValue', 'squeeze', 1); await frames(page, 3);
    await ctl(page, 'right', 'updateButtonValue', 'squeeze', 0); await frames(page, 3);
    expect(await sp<number>(page, 's.pinned.length')).toBe(0);
    expect(await sp<number>(page, 's.stencilIdx')).toBe(0);
    expect(await sp<boolean>(page, '!!s.poster && !s.torn && !s.leaving')).toBe(true);
  });

  it('Innenradius angeheftet: Farbe nur im Loch', async () => {
    const { page } = await setup(env, 'm4');
    await frames(page, 3);
    for (let i = 0; i < 5; i++) await stick(page, 1);                            // Index 4 = Innenradius eng (5 cm)
    expect(await sp<number>(page, 's.stencilIdx')).toBe(4);
    await freeHand(page, 0, 1.4, 0.01); await frames(page, 3);
    await trigger(page, 'right', 1); await frames(page, 3); await trigger(page, 'right', 0); await frames(page, 3);
    expect(await sp<number>(page, 's.pinned.length')).toBe(1);
    await grab(page, 'left', 'can-blue');
    await page.evaluate(() => { (window as any).__kan.spike.held.left.can.shaken = 1; });
    await moveTo(page, 'left', [0, 1.4, -4.3], [0, 1.4, -5]);                    // 20 cm: Kegel ≈ 2,8 cm Radius, Loch 5 cm
    await ctl(page, 'left', 'updateButtonValue', 'squeeze', 1); await frames(page, 2);
    await trigger(page, 'left', 1); await frames(page, 12); await trigger(page, 'left', 0); await frames(page, 4);
    const r = await page.evaluate(() => {
      const k = (window as any).__kan; const p = k.spike.poster.painter; const buf = new Uint8Array(p.width * p.height * 4);
      k.app.renderer.readRenderTargetPixels(p.rt, 0, 0, p.width, p.height, buf);
      const cx = p.width / 2, cy = p.height / 2, ppm = k.spike.poster.pxPerM; let inHole = 0, plate = 0;
      for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) { if (buf[(y * p.width + x) * 4 + 3] === 0) continue; const d = Math.hypot(x - cx, y - cy) / ppm; if (d < 0.048) inHole++; else if (d < 0.16) plate++; }
      return { inHole, plate };
    });
    expect(r.inHole).toBeGreaterThan(20);
    expect(r.plate).toBeLessThan(r.inHole * 0.05);
  });

  it('Marker-Modus mit gewählter Schablone: Trigger in der Luft, dann zur Wand führen und zeichnen (Vorzeichnung), nichts angeheftet', async () => {
    const { page } = await setup(env, 'm4');
    await frames(page, 3);
    await stick(page, 1);
    await freeHand(page, -0.2, 1.4, 0.2);
    await trigger(page, 'right', 1); await frames(page, 3);
    expect(await sp<boolean>(page, 's.penMode.right')).toBe(true);
    await aimController(page, 'right', [-0.2, 1.4, -4.497 + 0.113], [-0.2, 1.4, -5]); await frames(page, 3);   // Spitze (10 cm vor dem Controller) 1,3 cm vor dem Papier
    await aimController(page, 'right', [0.2, 1.4, -4.497 + 0.113], [0.2, 1.4, -5]); await frames(page, 4);
    await trigger(page, 'right', 0); await frames(page, 3);
    expect(await sp<number>(page, 's.pinned.length')).toBe(0);
    const a = await page.evaluate(() => {
      const k = (window as any).__kan; const p = k.spike.poster.sketchPainter; const buf = new Uint8Array(p.width * p.height * 4);
      k.app.renderer.readRenderTargetPixels(p.rt, 0, 0, p.width, p.height, buf);
      let m = 0; for (let i = 3; i < buf.length; i += 4) if (buf[i] > m) m = buf[i]; return m;
    });
    expect(a).toBeGreaterThan(100);
  });

  it('Eine Dose zur Zeit: Greift die andere Hand eine Dose, geht die erste zurück ins Regal', async () => {
    const { page } = await setup(env, 'm4');
    await frames(page, 3);
    await grab(page, 'right', 'can-red');
    expect((await heldInfo(page, 'right'))?.color).toBe('red');
    await ctl(page, 'right', 'updateButtonValue', 'squeeze', 0); await frames(page, 2);
    await grab(page, 'right', 'can-red');
    await grab(page, 'left', 'can-blue');
    expect(await heldInfo(page, 'left')).not.toBeNull();
    expect(await heldInfo(page, 'right')).toBeNull();
  });

  it('Schablonen sind nur mit Poster und werden mit ihm entfernt', async () => {
    const { page } = await setup(env, 'm4');
    await frames(page, 3);
    await stick(page, 1);
    await freeHand(page, 0, 1.4, 0.01); await frames(page, 3);
    await trigger(page, 'right', 1); await frames(page, 3); await trigger(page, 'right', 0); await frames(page, 3);
    expect(await sp<number>(page, 's.pinned.length')).toBe(1);
    await page.evaluate(() => (window as any).__kan.spike.removePoster((window as any).__kan.app));
    await frames(page, 3);
    expect(await sp<number>(page, 's.pinned.length')).toBe(0);
  });

  it('Lose Schablone mit Abstand wirft einen Schatten auf die Wand, angeheftet nicht; Farbe bleibt auf der Schablone hängen', async () => {
    const { page, errors } = await setup(env, 'm4');
    await frames(page, 3);
    await stick(page, 1);                                                        // gerade Kante
    await freeHand(page, 0, 1.4, 0.15); await frames(page, 4);                   // 15 cm vor der Wand, lose
    const shadow = () => sp<boolean>(page, '!!s.stencilShadow.right && s.stencilShadow.right.visible');
    // Kopf (Licht) steht im Test nahe der Wand; der Schatten braucht Abstand zwischen Kopf und Schablone
    await sp(page, 'window.__kan.app.renderer.xr.getCamera().position.set(0, 1.5, 0)');
    await frames(page, 3);
    expect(await shadow()).toBe(true);
    await freeHand(page, 0, 1.4, 0.01); await frames(page, 3);
    await trigger(page, 'right', 1); await frames(page, 3); await trigger(page, 'right', 0); await frames(page, 3);
    expect(await sp<number>(page, 's.pinned.length')).toBe(1);
    await frames(page, 3);
    expect(await shadow()).toBe(false);
    // Spray von der linken Hand auf die Kante: unterhalb landet Farbe auf der Schablone
    await grab(page, 'left', 'can-red');
    await page.evaluate(() => { (window as any).__kan.spike.held.left.can.shaken = 1; });
    await moveTo(page, 'left', [0, 1.34, -4.4], [0, 1.34, -5]);
    await ctl(page, 'left', 'updateButtonValue', 'squeeze', 1); await frames(page, 2);
    await trigger(page, 'left', 1); await frames(page, 12); await trigger(page, 'left', 0); await frames(page, 4);
    const onStencil = await page.evaluate(() => {
      const k = (window as any).__kan; const p = k.spike.pinned[0].paint.painter; const buf = new Uint8Array(p.width * p.height * 4);
      k.app.renderer.readRenderTargetPixels(p.rt, 0, 0, p.width, p.height, buf);
      let n = 0; for (let i = 3; i < buf.length; i += 4) if (buf[i] > 30) n++;
      return n;
    });
    expect(onStencil).toBeGreaterThan(50);
    expect(errors).toEqual([]);
  });
});
