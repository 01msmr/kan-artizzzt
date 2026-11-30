import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { aimController, frames, logText, openDesktop, openSpike, startEnv, stopEnv, trigger, type Env } from './helpers';

let env: Env;
beforeAll(async () => { env = await startEnv(); });
afterAll(async () => { await stopEnv(env); });

/** Führt Code im Browser aus. Hilfen: paint(), px(), decode(). */
function run<T>(page: Page, body: string, args: unknown = {}): Promise<T> {
  return page.evaluate(async ({ body, args }) => {
    const k = (window as any).__kan; const app = k.app;
    const W = 512, H = 384;
    const mk = () => { const painter = new k.painter.SegmentPainter(app.renderer, W, H); const session = new k.paintSession.PaintSession(painter, 1280, { seed: 2 }); return { painter, session }; };
    const paint = (m: any) => {
      const pts = (key: string, x0: number, y0: number, x1: number, y1: number, color: number, flow: number, r: number) => {
        for (let i = 0; i <= 12; i++) { m.session.extend(key, { x: x0 + ((x1 - x0) * i) / 12, y: y0 + ((y1 - y0) * i) / 12, r, flow, color, brush: { soft: 0.5, grain: 0.5 }, dripFactor: 0 }); m.session.update(1 / 72); }
        m.session.end(key); m.session.update(1 / 72);
      };
      pts('a', 30, 330, 250, 340, 0xe53935, 0.4, 9);       // oben links (y wächst nach oben im Canvas!)
      pts('b', 60, 120, 450, 160, 0x1e88e5, 0.7, 14);
    };
    const px = (m: any) => k.pngIO.readPixels(app.renderer, m.painter) as Uint8Array;
    const decode = async (blob: Blob) => { const bmp = await createImageBitmap(blob); const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const g = c.getContext('2d')!; g.drawImage(bmp, 0, 0); return g.getImageData(0, 0, c.width, c.height); };
    const fn = new Function('ctx', 'args', `return (async () => { ${body} })();`);
    return fn({ mk, paint, px, decode, k, app, W, H }, args);
  }, { body, args });
}

describe('PNG und Speicher', () => {
  it('Speichern → Laden ergibt (fast) die gleichen Pixel, auch bei halbtransparenter Farbe', async () => {
    const { page } = await openDesktop(env, 's2');
    const r = await run<any>(page, `
      const a = ctx.mk(); ctx.paint(a); const pa = ctx.px(a);
      const blob = await ctx.k.pngIO.canvasToPng(ctx.app.renderer, a.painter, false);
      const b = ctx.mk();
      await ctx.k.pngIO.loadPngInto(b.painter, blob);
      const pb = ctx.px(b);
      let maxDiff = 0, painted = 0, alphaDiff = 0;
      for (let i = 0; i < pa.length; i++) { const d = Math.abs(pa[i] - pb[i]); if (i % 4 === 3) { alphaDiff = Math.max(alphaDiff, d); if (pa[i] > 0) painted++; } else maxDiff = Math.max(maxDiff, d); }
      return { maxDiff, alphaDiff, painted, type: blob.type, size: blob.size };
    `);
    expect(r.painted).toBeGreaterThan(1000);
    expect(r.type).toBe('image/png');
    expect(r.alphaDiff).toBeLessThanOrEqual(1);
    expect(r.maxDiff).toBeLessThanOrEqual(3);          // Rundung beim Rückrechnen der Vormultiplikation
  });

  it('Ausrichtung stimmt (oben bleibt oben) und das Papier-PNG ist deckend mit Papierfarbe', async () => {
    const { page } = await openDesktop(env, 's2');
    const r = await run<any>(page, `
      const a = ctx.mk(); ctx.paint(a);
      const raw = ctx.px(a);
      const paper = await ctx.k.pngIO.canvasToPng(ctx.app.renderer, a.painter, true);
      const img = await ctx.decode(paper);
      const at = (x, y) => { const i = (y * img.width + x) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]]; };
      // Strich 'a' liegt im Canvas bei y=330..340 (von unten gezählt) → im PNG oben (Zeile 384-1-335 = 48)
      const top = at(140, 48), bottomLeft = at(5, 380), bottomRightEmpty = at(500, 370);
      // Strich 'b' (blau) bei y=120..160 von unten → PNG-Zeile ~ 384-140 = 244
      const blue = at(250, 384 - 1 - 140);           // Zeile 140 von unten = PNG-Zeile H-1-140
      // Papier-PNG gegen eigene Berechnung aus den rohen Pixeln (Mitte des blauen Strichs)
      const rawI = (140 * 512 + 250) * 4; const k = 255 - raw[rawI + 3];
      const expectB = raw[rawI + 2] + Math.round(0xea * k / 255);
      const composited = await ctx.k.pngIO.compositeOnPaper(await ctx.k.pngIO.canvasToPng(ctx.app.renderer, a.painter, false));
      const img2 = await ctx.decode(composited);
      const j = ((384 - 1 - 140) * 512 + 250) * 4;
      return { top, bottomLeft, bottomRightEmpty, blue, expectB, blueB: blue[2], compB: img2.data[j + 2], compA: img2.data[j + 3], w: img.width, h: img.height };
    `);
    expect([r.w, r.h]).toEqual([512, 384]);
    expect(r.bottomLeft).toEqual([0xf4, 0xf1, 0xea, 255]);               // leeres Papier
    expect(r.bottomRightEmpty).toEqual([0xf4, 0xf1, 0xea, 255]);
    expect(r.top[0]).toBeGreaterThan(r.top[2]);                           // rötlich oben (roter Strich)
    expect(r.blue[2]).toBeGreaterThan(r.blue[0]);                         // bläulich weiter unten
    expect(Math.abs(r.blueB - r.expectB)).toBeLessThanOrEqual(1);
    expect(Math.abs(r.compB - r.blueB)).toBeLessThanOrEqual(2);           // Papier-Variante aus dem gespeicherten PNG stimmt überein
    expect(r.compA).toBe(255);
  });

  it('Speicher: anlegen, sortiert auflisten (neueste zuerst), laden, löschen', async () => {
    const { page } = await openDesktop(env, 's2');
    const r = await run<any>(page, `
      const name = 'test-' + Math.random().toString(36).slice(2);
      const store = await ctx.k.store.PosterStore.open(name);
      const a = ctx.mk(); ctx.paint(a);
      const png = await ctx.k.pngIO.canvasToPng(ctx.app.renderer, a.painter, false);
      const thumb = await ctx.k.pngIO.canvasToThumb(ctx.app.renderer, a.painter, 128);
      const rect = { center: [0, 1.4, -4.5], right: [1, 0, 0], up: [0, 1, 0], normal: [0, 0, 1], width: 1, height: 0.75 };
      const mkRec = (id, t) => ({ id, name: 'Poster ' + id, createdAt: t, updatedAt: t, widthM: 1, heightM: 0.75, pxW: 512, pxH: 384, wall: 'virtual', rect, png, thumb });
      await store.put(mkRec('a', 1000)); await store.put(mkRec('c', 3000)); await store.put(mkRec('b', 2000));
      const ids = (await store.list()).map((x) => x.id);
      const got = await store.get('b');
      await store.put({ ...mkRec('b', 5000), name: 'umbenannt' });             // gleiche Id: aktualisiert
      const afterUpdate = (await store.list()).map((x) => x.id + ':' + x.name);
      await store.delete('c');
      const count = await store.count();
      const thumbImg = await createImageBitmap(thumb);
      store.close(); indexedDB.deleteDatabase(name);
      return { ids, gotName: got.name, gotPng: got.png.size > 100, afterUpdate, count, thumbW: thumbImg.width };
    `);
    expect(r.ids).toEqual(['c', 'b', 'a']);
    expect(r.gotName).toBe('Poster b');
    expect(r.gotPng).toBe(true);
    expect(r.afterUpdate[0]).toBe('b:umbenannt');
    expect(r.count).toBe(2);
    expect(r.thumbW).toBe(128);
  });
});

/** Poster am Desktop mit der Maus aufhängen und bemalen (Spike #m1, virtueller Raum). */
async function placeAndPaint(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.waitForTimeout(600);
  await page.mouse.move(120, 400); await page.waitForTimeout(100);
  await page.mouse.down(); await page.waitForTimeout(100); await page.mouse.up(); await page.waitForTimeout(100);
  await page.mouse.move(430, 600); await page.waitForTimeout(150);
  await page.mouse.down(); await page.waitForTimeout(100); await page.mouse.up(); await page.waitForTimeout(600);
  await page.mouse.move(200, 450); await page.mouse.down();
  for (let i = 0; i < 25; i++) { await page.mouse.move(200 + i * 8, 450 + Math.sin(i / 3) * 30); await page.waitForTimeout(16); }
  await page.mouse.up(); await page.waitForTimeout(200);
}
const snapshot = (page: Page) => page.evaluate(() => {
  const k = (window as any).__kan; const p = k.spike.poster; if (!p) return null;
  const buf = k.pngIO.readPixels(k.app.renderer, p.painter) as Uint8Array;
  let sum = 0, n = 0; for (let i = 3; i < buf.length; i += 4) { sum += buf[i]; if (buf[i] > 0) n++; }
  return { id: p.id as string, rect: JSON.parse(JSON.stringify(p.rect)), sum, n, w: p.painter.width as number, locked: p.locked as boolean, canUndo: p.paint.canUndo as boolean, shelf: !!k.spike.shelf, name: p.name as string };
});

describe('Poster speichern und wiederherstellen (virtueller Raum)', () => {
  it('Speichern (Taste K), Seite neu laden, #m4?restore=: gleiche Lage, gleicher Inhalt, gesperrt, ohne Undo-Verlauf, Regal da', async () => {
    const { page, errors } = await openDesktop(env, 'm1');
    await placeAndPaint(page);
    const before = (await snapshot(page))!;
    expect(before.n).toBeGreaterThan(500);
    await page.keyboard.down('k'); await page.waitForTimeout(150); await page.keyboard.up('k');
    await page.waitForFunction(() => document.getElementById('hudlog')?.textContent?.includes('Gespeichert'), null, { timeout: 15000 });

    // Neustart der Seite mit einem anderen Spike (M4): stellt dasselbe Poster wieder her
    await page.goto(env.url + '/#m4?restore=' + before.id);
    await page.waitForFunction(() => !!(window as any).__kan?.spike?.poster, null, { timeout: 20000 });
    const after = (await snapshot(page))!;
    expect(after.id).toBe(before.id);
    expect(after.rect).toEqual(before.rect);
    expect(after.w).toBe(before.w);
    expect(Math.abs(after.sum - before.sum) / before.sum).toBeLessThan(0.01);   // Rundung der Vormultiplikation
    expect(Math.abs(after.n - before.n)).toBeLessThan(before.n * 0.02);
    expect(after.locked).toBe(true);
    expect(after.canUndo).toBe(false);
    expect(after.shelf).toBe(true);
    expect(await logText(page)).toMatch(/Wiederhergestellt:/);
    expect(errors).toEqual([]);
  });

  it('Entfernen eines bemalten Posters speichert automatisch, ein leeres wird nicht gespeichert', async () => {
    const { page } = await openDesktop(env, 'm1');
    await page.setViewportSize({ width: 1000, height: 700 });
    await page.waitForTimeout(600);
    await page.mouse.move(120, 400); await page.mouse.down(); await page.waitForTimeout(100); await page.mouse.up(); await page.waitForTimeout(100);
    await page.mouse.move(430, 600); await page.waitForTimeout(150); await page.mouse.down(); await page.waitForTimeout(100); await page.mouse.up(); await page.waitForTimeout(500);
    const count = () => page.evaluate(async () => { const s = await (window as any).__kan.store.PosterStore.open(); const n = await s.count(); s.close(); return n as number; });
    // leer entfernen (Grip = Taste G, Mauszeiger weg von den Ecken)
    await page.mouse.move(280, 500); await page.waitForTimeout(100);
    await page.keyboard.down('g'); await page.waitForTimeout(150); await page.keyboard.up('g'); await page.waitForTimeout(400);
    expect(await page.evaluate(() => !!(window as any).__kan.spike.poster)).toBe(false);
    expect(await count()).toBe(0);
    // neu aufhängen, bemalen, entfernen
    await page.mouse.move(120, 400); await page.mouse.down(); await page.waitForTimeout(100); await page.mouse.up(); await page.waitForTimeout(100);
    await page.mouse.move(430, 600); await page.waitForTimeout(150); await page.mouse.down(); await page.waitForTimeout(100); await page.mouse.up(); await page.waitForTimeout(500);
    await page.mouse.move(200, 450); await page.mouse.down();
    for (let i = 0; i < 20; i++) { await page.mouse.move(200 + i * 8, 450); await page.waitForTimeout(16); }
    await page.mouse.up(); await page.waitForTimeout(200);
    await page.mouse.move(280, 520); await page.waitForTimeout(100);
    await page.keyboard.down('g'); await page.waitForTimeout(150); await page.keyboard.up('g');
    await page.waitForFunction(() => document.getElementById('hudlog')?.textContent?.includes('Gespeichert (beim Entfernen)'), null, { timeout: 15000 });
    expect(await count()).toBe(1);
  });

  it('Poster aus dem echten Raum (MR) wird im virtuellen Raum nicht aufgehängt, mit Hinweis', async () => {
    const { page } = await openDesktop(env, 's2');
    await page.evaluate(async () => {
      const k = (window as any).__kan; const store = await k.store.PosterStore.open();
      const png = await new Promise<Blob>((res) => { const c = document.createElement('canvas'); c.width = 8; c.height = 8; c.toBlob((b) => res(b!), 'image/png'); });
      await store.put({ id: 'mr1', name: 'MR-Poster', createdAt: 1, updatedAt: 1, widthM: 1, heightM: 1, pxW: 8, pxH: 8, wall: 'mr', png, thumb: png,
        rect: { center: [0, 1.4, -2], right: [1, 0, 0], up: [0, 1, 0], normal: [0, 0, 1], width: 1, height: 1 } });
      store.close();
    });
    await page.goto(env.url + '/#m1?restore=mr1');
    await page.waitForFunction(() => document.getElementById('hudlog')?.textContent?.includes('hier nicht möglich'), null, { timeout: 15000 });
    expect(await page.evaluate(() => (window as any).__kan.spike.poster)).toBeNull();
  });

  it('Speichern per Stick nach oben in der simulierten Quest (VR, virtueller Raum)', async () => {
    const { page, errors } = await openSpike(env, 'm1', { mode: 'VR' });
    await frames(page, 5);
    await aimController(page, 'right', [0, 1.4, 0], [-0.5, 1.8, -4.5]); await frames(page, 3);
    await trigger(page, 'right', 1); await frames(page, 3); await trigger(page, 'right', 0); await frames(page, 3);
    await aimController(page, 'right', [0, 1.4, 0], [0.5, 1.0, -4.5]); await frames(page, 3);
    await trigger(page, 'right', 1); await frames(page, 3); await trigger(page, 'right', 0); await frames(page, 3);
    await aimController(page, 'right', [0, 1.4, -4.2], [0, 1.4, -4.5]); await frames(page, 3);
    await trigger(page, 'right', 1); await frames(page, 8); await trigger(page, 'right', 0); await frames(page, 3);
    await page.evaluate(() => (window as any).__iwer.device.controllers.right.updateAxes('thumbstick', 0, -1));
    await frames(page, 4);
    await page.evaluate(() => (window as any).__iwer.device.controllers.right.updateAxes('thumbstick', 0, 0));
    await page.waitForFunction(() => document.getElementById('hudlog')?.textContent?.includes('Gespeichert (manuell)'), null, { timeout: 20000 });
    expect(errors).toEqual([]);
  });
});

describe('Galerie-Seite', () => {
  it('listet gespeicherte Poster (neueste zuerst), lädt PNG mit Papier herunter, löscht mit Rückfrage', async () => {
    const { page } = await openDesktop(env, 's2');
    await page.evaluate(async () => {
      const k = (window as any).__kan; const store = await k.store.PosterStore.open();
      const mkPng = (color: string) => new Promise<Blob>((res) => { const c = document.createElement('canvas'); c.width = 40; c.height = 30; const g = c.getContext('2d')!; g.fillStyle = color; g.fillRect(10, 8, 20, 14); c.toBlob((b) => res(b!), 'image/png'); });
      const rect = { center: [0, 1.4, -4.5], right: [1, 0, 0], up: [0, 1, 0], normal: [0, 0, 1], width: 1, height: 0.75 };
      for (const [id, name, t, wall] of [['g1', 'Alt', 1000, 'virtual'], ['g2', 'Neu', 2000, 'mr']] as const) {
        const png = await mkPng(id === 'g1' ? '#e53935' : '#1e88e5');
        await store.put({ id, name, createdAt: t, updatedAt: t, widthM: 1, heightM: 0.75, pxW: 40, pxH: 30, wall, rect, png, thumb: png });
      }
      store.close();
    });
    await page.goto(env.url + '/#gallery');
    await page.waitForSelector('#gallery .card');
    const names = await page.$$eval('#gallery .card b', (els) => els.map((e) => e.textContent));
    expect(names).toEqual(['Neu', 'Alt']);                                            // neueste zuerst
    // Fortsetzen nur für Poster aus dem virtuellen Raum
    expect(await page.$$eval('#gallery .card', (cs) => cs.map((c) => !!c.querySelector('[data-act=resume]')))).toEqual([false, true]);
    expect(await page.getAttribute('#gallery .card[data-id=g1] [data-act=resume]', 'href')).toBe('#m4?restore=g1');

    // Download: PNG mit Papierhintergrund
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#gallery .card[data-id=g1] [data-act=dl]')]);
    expect(dl.suggestedFilename()).toBe('Alt.png');
    const path = await dl.path();
    const fs = await import('node:fs');
    const bytes = fs.readFileSync(path!);
    expect([...bytes.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);               // PNG-Signatur
    const px = await page.evaluate(async (b64) => {
      const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      const bmp = await createImageBitmap(new Blob([u], { type: 'image/png' })); const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
      const g = c.getContext('2d')!; g.drawImage(bmp, 0, 0); return [Array.from(g.getImageData(2, 2, 1, 1).data), Array.from(g.getImageData(20, 15, 1, 1).data)];
    }, bytes.toString('base64'));
    expect(px[0]).toEqual([0xf4, 0xf1, 0xea, 255]);                                    // Papier
    expect(px[1][0]).toBeGreaterThan(200);                                              // roter Block in der Mitte
    expect(px[1][3]).toBe(255);

    // Löschen mit Rückfrage
    page.once('dialog', (d) => d.dismiss());
    await page.click('#gallery .card[data-id=g2] [data-act=del]');
    expect(await page.$$('#gallery .card')).toHaveLength(2);                           // abgebrochen: bleibt
    page.once('dialog', (d) => d.accept());
    await page.click('#gallery .card[data-id=g2] [data-act=del]');
    await page.waitForFunction(() => document.querySelectorAll('#gallery .card').length === 1);
    expect(await page.$$eval('#gallery .card b', (els) => els.map((e) => e.textContent))).toEqual(['Alt']);
  });

  it('leere Galerie zeigt einen Hinweis', async () => {
    const { page } = await openDesktop(env, 's2');
    await page.goto(env.url + '/#gallery');
    await page.waitForSelector('#gallery .empty');
    expect(await page.textContent('#gallery .empty')).toMatch(/Noch keine Poster/);
  });
});
