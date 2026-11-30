import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { aimController, frames, startEnv, stopEnv, trigger, type Env } from './helpers';
import { alphaAt, ctl, setup, type V } from './shelfHelpers';

let env: Env;
beforeAll(async () => { env = await startEnv(); });
afterAll(async () => { await stopEnv(env); });

const R = 0.005;
const spike = <T>(page: Page, expr: string) => page.evaluate(`(() => { const s = window.__kan.spike; return ${expr}; })()`) as Promise<T>;
const wallPos = (page: Page) => spike<{ x: number; y: number; z: number }>(page, 'window.__kan.spike.wallView.toWorld([0,0,0]).reduce((o,v,i)=>({...o,[["x","y","z"][i]]:v}),{})');
const fieldX = (id: string) => ({ save: -0.11, undo: 0, redo: 0.11 }[id]!);

/** Marker an der Wand ziehen: Spitze 1 cm vor der Wand, Controller 10 cm dahinter. */
async function strokeField(page: Page, id: string, rows: number, from = 0): Promise<void> {
  const w = await wallPos(page);
  const xc = w.x + fieldX(id), tipZ = w.z + 0.01;
  for (let i = from; i < from + rows; i++) {
    const y = w.y - 0.035 + R + i * 0.008;
    const a = i % 2 ? xc + 0.036 : xc - 0.036, b = i % 2 ? xc - 0.036 : xc + 0.036;
    await aimController(page, 'right', [a, y, tipZ + 0.1], [a, y, tipZ - 1]); await frames(page, 2);
    await trigger(page, 'right', 1); await frames(page, 1);
    await aimController(page, 'right', [b, y, tipZ + 0.1], [b, y, tipZ - 1]); await frames(page, 2);
    await trigger(page, 'right', 0); await frames(page, 1);
  }
}
const trackFired = (page: Page) => page.evaluate(() => {
  const s = (window as any).__kan.spike; (window as any).__fired = [];
  const orig = s.runField.bind(s);
  s.runField = (a: unknown, id: string, at: unknown) => { (window as any).__fired.push(id); orig(a, id, at); };
});
const fired = (page: Page) => page.evaluate(() => (window as any).__fired as string[]);
const maxAlpha = (page: Page) => page.evaluate(() => {
  const k = (window as any).__kan; const p = k.spike.poster.painter; const buf = new Uint8Array(p.width * p.height * 4);
  k.app.renderer.readRenderTargetPixels(p.rt, 0, 0, p.width, p.height, buf);
  let a = 0; for (let i = 3; i < buf.length; i += 4) if (buf[i] > a) a = buf[i];
  return a;
});
const coverage = (page: Page, id: string) => spike<number>(page, `s.markerWall.field('${id}').coverage`);

describe('Marker-Wand', () => {
  it('leere Hand = Marker; Füllung zählt, ausgelöst wird erst bei der Schwelle (Rückgängig 40 %, Speichern 80 %)', async () => {
    const { page, errors } = await setup(env, 'm4');
    await frames(page, 3);
    // etwas malen, damit Rückgängig sichtbar wird
    await page.evaluate(() => { const s = (window as any).__kan.spike; s.poster.paint.extend('right', { x: 200, y: 200, r: 30, flow: 1, color: 0xe53935, brush: { soft: 0.2, grain: 0 }, dripFactor: 0, dwellFrames: 0 }); s.poster.paint.end('right'); s.poster.lock(); });
    await frames(page, 3);
    expect(await maxAlpha(page)).toBeGreaterThan(0);
    await trackFired(page);

    await strokeField(page, 'undo', 2);
    expect(await fired(page)).toEqual([]);                                 // zu wenig Füllung
    expect(await coverage(page, 'undo')).toBeGreaterThan(0.15);
    expect(await coverage(page, 'undo')).toBeLessThan(0.4);
    await strokeField(page, 'undo', 3, 2);
    expect(await fired(page)).toEqual(['undo']);                           // 40 % erreicht → genau einmal
    await frames(page, 3);
    expect(await maxAlpha(page)).toBe(0);                                   // Rückgängig hat den Strich entfernt

    await strokeField(page, 'save', 6);
    expect(await fired(page)).toEqual(['undo']);                           // 72 % reichen für „Speichern" noch nicht
    expect(await coverage(page, 'save')).toBeGreaterThan(0.5);
    expect(await coverage(page, 'save')).toBeLessThan(0.8);
    await strokeField(page, 'save', 3, 6);
    expect(await fired(page)).toEqual(['undo', 'save']);
    // Nach der Bestätigung verblasst das Feld und ist wieder frei
    await page.waitForFunction(() => !(window as any).__kan.spike.markerWall.field('save').done && (window as any).__kan.spike.markerWall.field('save').coverage === 0, null, { timeout: 20000 });
    expect(errors).toEqual([]);
  });

  it('Marker zeichnet nur nahe an der Wand und nie auf das Poster', async () => {
    const { page } = await setup(env, 'm4');
    await frames(page, 3);
    const w = await wallPos(page);
    // 8 cm vor der Wand: kein Strich
    await aimController(page, 'right', [w.x - 0.03, w.y, w.z + 0.18], [w.x - 0.03, w.y, w.z - 1]); await frames(page, 2);
    await trigger(page, 'right', 1); await frames(page, 1);
    await aimController(page, 'right', [w.x + 0.03, w.y, w.z + 0.18], [w.x + 0.03, w.y, w.z - 1]); await frames(page, 3);
    await trigger(page, 'right', 0); await frames(page, 2);
    expect(await coverage(page, 'undo')).toBe(0);
    // direkt auf dem Poster (Mitte): kein Farbauftrag
    await aimController(page, 'right', [-0.1, 1.4, -4.39], [-0.1, 1.4, -5]); await frames(page, 2);
    await trigger(page, 'right', 1); await frames(page, 1);
    await aimController(page, 'right', [0.1, 1.4, -4.39], [0.1, 1.4, -5]); await frames(page, 3);
    await trigger(page, 'right', 0); await frames(page, 2);
    expect((await alphaAt(page, 0.5, 0.5)).a).toBe(0);
  });

  it('Poster abziehen: loslassen in der Luft schnappt zurück; Doppeltipp der Controller zerknüllt (Autosave bei Bemalung)', async () => {
    const { page, errors } = await setup(env, 'm4');
    await frames(page, 3);
    await page.evaluate(() => (window as any).__kan.spike.poster.lock());                     // bemalt: Ecken ziehen ab
    const grip = async (z: number) => { await aimController(page, 'right', [0.5, 1.0, z], [0.5, 1.0, -5]); await frames(page, 3); };      // untere rechte Ecke
    const tipp = async () => {                         // linker Controller: von weit weg schnell an die Spitze des rechten, wieder weg
      await aimController(page, 'left', [1.0, 1.0, -3.9], [1.0, 1.0, -5]); await frames(page, 2);
      await aimController(page, 'left', [0.54, 1.0, -3.9], [0.54, 1.0, -5]); await frames(page, 2);
    };
    // Tippen ohne gehaltenes Poster passiert nichts
    await tipp(); await tipp();
    expect(await spike<boolean>(page, '!s.torn && !s.leaving && !!s.poster')).toBe(true);
    await aimController(page, 'left', [1.0, 1.0, -3.9], [1.0, 1.0, -5]); await frames(page, 2);      // linke Hand wieder weg (Annäherung zählt in jede Richtung)
    // greifen, 5 cm abziehen und loslassen: zurück an die Wand
    await grip(-4.45);
    await ctl(page, 'right', 'updateButtonValue', 'squeeze', 1); await frames(page, 3);
    expect(await spike<boolean>(page, '!!s.torn')).toBe(true);
    await grip(-4.4);
    await ctl(page, 'right', 'updateButtonValue', 'squeeze', 0); await frames(page, 3);
    expect(await spike<boolean>(page, '!s.torn && !s.leaving && !!s.poster')).toBe(true);
    // weit abziehen: Poster folgt der Hand; in der Luft loslassen = ebenfalls zurück (nicht zerknüllen)
    await grip(-4.45);
    await ctl(page, 'right', 'updateButtonValue', 'squeeze', 1); await frames(page, 3);
    await grip(-3.9);
    expect(await spike<number>(page, 's.poster.group.matrix.elements[14]')).toBeGreaterThan(-4.2);   // Papier ist mit der Hand nach vorn gekommen
    await ctl(page, 'right', 'updateButtonValue', 'squeeze', 0); await frames(page, 3);
    expect(await spike<boolean>(page, '!s.torn && !s.leaving && !!s.poster')).toBe(true);
    // wieder greifen, abziehen: ein Tipp reicht nicht, der zweite zerknüllt
    await grip(-4.45);
    await ctl(page, 'right', 'updateButtonValue', 'squeeze', 1); await frames(page, 3);
    await grip(-3.9);
    await tipp();
    expect(await spike<string | null>(page, 's.leaving ? s.leaving.kind : null')).toBeNull();
    await tipp();
    expect(await spike<string | null>(page, 's.leaving ? s.leaving.kind : null')).toBe('crumple');
    await page.waitForFunction(() => (window as any).__kan.spike.poster == null, null, { timeout: 20000 });
    expect(await spike<boolean>(page, '!s.wallView && !s.torn && !s.leaving')).toBe(true);
    expect(errors).toEqual([]);
  });

  it('Poster in die Mappe schieben speichert es', async () => {
    const { page, errors } = await setup(env, 'm4');
    await frames(page, 3);
    await page.evaluate(() => { const s = (window as any).__kan.spike; s.poster.paint.extend('right', { x: 100, y: 100, r: 20, flow: 1, color: 0x1e88e5, brush: { soft: 0.2, grain: 0 }, dripFactor: 0, dwellFrames: 0 }); s.poster.paint.end('right'); s.poster.lock(); });
    const id = await spike<string>(page, 's.poster.id');
    await aimController(page, 'right', [0.5, 1.0, -4.45], [0.5, 1.0, -5]); await frames(page, 3);
    await ctl(page, 'right', 'updateButtonValue', 'squeeze', 1); await frames(page, 3);
    const m = await spike<V>(page, 's.wallView.toWorld(s.wallView.mappeLocal)');
    await aimController(page, 'right', [m[0], m[1], m[2] + 0.12], [m[0], m[1], -5]); await frames(page, 3);
    await ctl(page, 'right', 'updateButtonValue', 'squeeze', 0); await frames(page, 2);
    expect(await spike<string | null>(page, 's.leaving ? s.leaving.kind : null')).toBe('mappe');
    await page.waitForFunction(() => (window as any).__kan.spike.poster == null, null, { timeout: 20000 });
    const saved = await page.evaluate(async (pid) => {
      for (let i = 0; i < 100; i++) {
        const dbs = await indexedDB.databases();
        if (dbs.some((d) => d.name === 'kan-artizzzt')) {
          const db: IDBDatabase = await new Promise((res, rej) => { const r = indexedDB.open('kan-artizzzt'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
          const ok = db.objectStoreNames.contains('posters') && await new Promise<boolean>((res) => { const q = db.transaction('posters').objectStore('posters').get(pid); q.onsuccess = () => res(!!q.result); q.onerror = () => res(false); });
          db.close();
          if (ok) return true;
        }
        await new Promise((r) => setTimeout(r, 100));
      }
      return false;
    }, id);
    expect(saved).toBe(true);
    expect(errors).toEqual([]);
  });

  it('Eimer steht groß am Boden', async () => {
    const { page } = await setup(env, 'm4');
    const b = await spike<V>(page, 's.view.toWorld(s.shelf.binPos)');
    expect(b[1]).toBeLessThan(0.4);
    expect(await spike<number>(page, 's.shelf.binRadius')).toBeGreaterThanOrEqual(0.3);
  });
});

describe('Marker-Skalen', () => {
  const scaleRow = (id: string) => ({ volume: -0.12, consumption: -0.19, scarcity: -0.26 }[id]!);
  /** Marker über eine Skala ziehen: von fromU nach toU (0..1 über die Breite 0,30 m), bleibt am Ende abgesetzt. */
  async function drag(page: Page, id: string, fromU: number, toU: number, up = true): Promise<void> {
    const w = await wallPos(page);
    const y = w.y + scaleRow(id), tipZ = w.z + 0.01;
    const x = (u: number) => w.x - 0.15 + 0.3 * u;
    await aimController(page, 'right', [x(fromU), y, tipZ + 0.1], [x(fromU), y, tipZ - 1]); await frames(page, 2);
    await trigger(page, 'right', 1); await frames(page, 2);
    await aimController(page, 'right', [x(toU), y, tipZ + 0.1], [x(toU), y, tipZ - 1]); await frames(page, 3);
    if (up) { await trigger(page, 'right', 0); await frames(page, 3); }
  }
  const sfxState = (page: Page) => page.evaluate(() => { const s = (window as any).__kan.app.sfx; return { vol: s.volume as number, muted: s.muted as boolean }; });

  it('Ton: Marker über die Skala stellt die Lautstärke ein, ganz links = aus', async () => {
    const { page, errors } = await setup(env, 'm4');
    await frames(page, 3);
    await drag(page, 'volume', 0.05, 0.5);
    let st = await sfxState(page);
    expect(st.muted).toBe(false); expect(st.vol).toBeCloseTo(0.5, 5);
    expect(await spike<number>(page, "s.markerWall.scale('volume').value")).toBe(5);
    await drag(page, 'volume', 0.5, 1);
    expect((await sfxState(page)).vol).toBeCloseTo(1, 5);
    await drag(page, 'volume', 1, 0);
    st = await sfxState(page);
    expect(st.muted).toBe(true);
    expect(errors).toEqual([]);
  });

  it('Verbrauch und Vorrat werden erst beim Absetzen übernommen; Vorrat baut das Regal neu', async () => {
    const { page } = await setup(env, 'm4');
    await frames(page, 3);
    expect(await spike<number>(page, 's.consumptionIdx')).toBe(0);
    await drag(page, 'consumption', 0.02, 1, false);                       // gezogen, noch nicht abgesetzt
    expect(await spike<number>(page, 's.consumptionIdx')).toBe(0);
    expect(await spike<number>(page, "s.markerWall.scale('consumption').shown")).toBe(2);
    await trigger(page, 'right', 0); await frames(page, 3);
    expect(await spike<number>(page, 's.consumptionIdx')).toBe(2);         // Test 25x
    await drag(page, 'consumption', 1, 0.5);
    expect(await spike<number>(page, 's.consumptionIdx')).toBe(0);         // echt 1x
    expect(await spike<boolean>(page, 's.shelf.replenish')).toBe(true);
    await drag(page, 'scarcity', 0.05, 0.95);
    expect(await spike<boolean>(page, 's.scarcity')).toBe(true);
    expect(await spike<boolean>(page, 's.shelf.replenish')).toBe(false);
    expect(await spike<number>(page, "s.markerWall.scale('scarcity').value")).toBe(1);   // Skala zeigt den neuen Zustand
  });

  it('Skala zeigt Änderungen aus dem Handgelenk-Menü, und ein Strich, der außerhalb beginnt, erfasst sie nicht', async () => {
    const { page } = await setup(env, 'm4');
    await frames(page, 3);
    await page.evaluate(() => { const a = (window as any).__kan.app; a.menuItems().find((i: any) => i.id === 'scarcity').onPress(); });
    await frames(page, 3);
    expect(await spike<number>(page, "s.markerWall.scale('scarcity').value")).toBe(1);
    // Strich beginnt auf einem Feld und läuft in die Skala: die Skala bleibt unberührt
    const w = await wallPos(page);
    const tipZ = w.z + 0.01;
    await aimController(page, 'right', [w.x, w.y, tipZ + 0.1], [w.x, w.y, tipZ - 1]); await frames(page, 2);
    await trigger(page, 'right', 1); await frames(page, 2);
    await aimController(page, 'right', [w.x - 0.14, w.y + scaleRow('volume'), tipZ + 0.1], [w.x - 0.14, w.y + scaleRow('volume'), tipZ - 1]); await frames(page, 3);
    await trigger(page, 'right', 0); await frames(page, 3);
    expect(await spike<boolean>(page, "s.markerWall.scale('volume').pending === null && s.markerWall.scale('volume').value > 0")).toBe(true);
  });
});

describe('Vorzeichnung (Marker auf dem Poster)', () => {
  const maxA = (page: Page, which: 'painter' | 'sketchPainter') => page.evaluate((w) => {
    const k = (window as any).__kan; const p = k.spike.poster[w]; const buf = new Uint8Array(p.width * p.height * 4);
    k.app.renderer.readRenderTargetPixels(p.rt, 0, 0, p.width, p.height, buf);
    let a = 0; for (let i = 3; i < buf.length; i += 4) if (buf[i] > a) a = buf[i];
    return a;
  }, which);
  /** Marker waagerecht über das Poster ziehen (Spitze 1 cm vor dem Papier). */
  async function sketch(page: Page, y: number, x0 = -0.25, x1 = 0.25): Promise<void> {
    const tipZ = -4.5 + 0.013;
    await aimController(page, 'right', [x0, y, tipZ + 0.1], [x0, y, tipZ - 1]); await frames(page, 2);
    await trigger(page, 'right', 1); await frames(page, 2);
    await aimController(page, 'right', [x1, y, tipZ + 0.1], [x1, y, tipZ - 1]); await frames(page, 3);
    await trigger(page, 'right', 0); await frames(page, 3);
  }
  const paintStroke = (page: Page) => page.evaluate(() => { const s = (window as any).__kan.spike; for (let i = 0; i < 12; i++) { s.poster.paint.extend('right', { x: 100 + i * 10, y: 300, r: 12, flow: 0.8, color: 0xe53935, brush: { soft: 0.4, grain: 0 }, dripFactor: 0, dwellFrames: 0 }); s.poster.paint.update(1 / 72); } s.poster.paint.end('right'); s.poster.paint.update(1 / 72); s.poster.lock(); });

  it('Marker auf dem Poster zeichnet auf die Skizzenebene (nicht in die Farbe), sperrt Größenänderung und trifft keine Felder', async () => {
    const { page, errors } = await setup(env, 'm4');
    await frames(page, 3);
    expect(await maxA(page, 'sketchPainter')).toBe(0);
    await sketch(page, 1.4);
    expect(await maxA(page, 'sketchPainter')).toBeGreaterThan(150);
    expect(await maxA(page, 'painter')).toBe(0);                          // Export enthält keine Skizze
    expect(await spike<boolean>(page, 's.poster.locked')).toBe(true);
    expect(await coverage(page, 'undo')).toBe(0);
    expect(errors).toEqual([]);
  });

  it('gemeinsame Zeitleiste: Undo nimmt zuerst die Skizze, dann die Farbe zurück; Redo in umgekehrter Reihenfolge', async () => {
    const { page } = await setup(env, 'm4');
    await frames(page, 3);
    await paintStroke(page);
    await sketch(page, 1.4);
    expect(await maxA(page, 'painter')).toBeGreaterThan(100); expect(await maxA(page, 'sketchPainter')).toBeGreaterThan(100);
    await page.evaluate(() => (window as any).__kan.spike.poster.paint.undo()); await frames(page, 2);
    expect(await maxA(page, 'sketchPainter')).toBe(0); expect(await maxA(page, 'painter')).toBeGreaterThan(100);
    await page.evaluate(() => (window as any).__kan.spike.poster.paint.undo()); await frames(page, 2);
    expect(await maxA(page, 'painter')).toBe(0);
    await page.evaluate(() => { const p = (window as any).__kan.spike.poster.paint; p.redo(); }); await frames(page, 2);
    expect(await maxA(page, 'painter')).toBeGreaterThan(100); expect(await maxA(page, 'sketchPainter')).toBe(0);
    await page.evaluate(() => { const p = (window as any).__kan.spike.poster.paint; p.redo(); }); await frames(page, 2);
    expect(await maxA(page, 'sketchPainter')).toBeGreaterThan(100);
  });

  it('Skala „Skizze" blendet die Vorzeichnung aus und ein; die Skizze bleibt erhalten', async () => {
    const { page } = await setup(env, 'm4');
    await frames(page, 3);
    await sketch(page, 1.4);
    expect(await spike<boolean>(page, 's.poster.sketchVisible')).toBe(true);
    const w = await wallPos(page);
    const tipZ = w.z + 0.01, y = w.y - 0.33, x = (u: number) => w.x - 0.15 + 0.3 * u;
    await aimController(page, 'right', [x(0.95), y, tipZ + 0.1], [x(0.95), y, tipZ - 1]); await frames(page, 2);
    await trigger(page, 'right', 1); await frames(page, 2);
    await aimController(page, 'right', [x(0.02), y, tipZ + 0.1], [x(0.02), y, tipZ - 1]); await frames(page, 3);
    await trigger(page, 'right', 0); await frames(page, 3);
    expect(await spike<boolean>(page, 's.poster.sketchVisible')).toBe(false);
    expect(await maxA(page, 'sketchPainter')).toBeGreaterThan(100);        // nur ausgeblendet
  });
});
