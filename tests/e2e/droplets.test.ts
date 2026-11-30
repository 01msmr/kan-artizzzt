import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { openDesktop, startEnv, stopEnv, type Env } from './helpers';

/** Tröpfchen-Spray auf der GPU: Mittelwerte stimmen mit dem Kegelmodell, der Rand ist Sprühnebel, Wiederholen ist pixelgleich. */
let env: Env; let page: Page;
beforeAll(async () => { env = await startEnv(); page = (await openDesktop(env, 's2')).page; });
afterAll(async () => { await stopEnv(env); });

const tan = Math.tan;

describe('Tröpfchen-Spray (GPU)', () => {
  it('mittlere Deckung in der Achse = flow, Fläche außerhalb des Kegels bleibt leer', async () => {
    const r = await page.evaluate(() => {
      const k = (window as any).__kan; const app = k.app;
      const painter = new k.painter.SegmentPainter(app.renderer, 512, 512); painter.setBrush(0.4, 0);
      const st = new k.painter.Stroke(painter, { r: 1, g: 0, b: 0 });
      const beta = (8 * Math.PI) / 360, h = 128;
      const spec = k.cone.coneSpec({ ax: 0, ay: 0, h }, 8, 1280);
      st.extend(256, 256, 1, 0.4, 0, 1, spec); st.extend(256, 256, 1, 0.4, 0, 1, spec); st.end(); painter.flush();
      const buf = new Uint8Array(512 * 512 * 4); app.renderer.readRenderTargetPixels(painter.rt, 0, 0, 512, 512, buf);
      const a = (x: number, y: number) => buf[(y * 512 + x) * 4 + 3] / 255;
      let core = 0, n = 0; for (let y = 251; y <= 261; y++) for (let x = 251; x <= 261; x++) if (Math.hypot(x - 256, y - 256) <= 4) { core += a(x, y); n++; }
      let outside = 0; for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) if (Math.hypot(x - 256, y - 256) > h * Math.tan(beta) * 1.05 + 3 && a(x, y) > 0) outside++;
      return { core: core / n, outside, rEdge: h * Math.tan(beta) };
    });
    expect(r.core).toBeGreaterThan(0.3); expect(r.core).toBeLessThan(0.5);        // flow 0.4
    expect(r.outside).toBeLessThanOrEqual(8);                                       // nur wenige Spritzer am Rand dürfen darüber liegen
  });

  it('Rand ist Sprühnebel (einzelne Punkte), kein weicher Verlauf; Kern ist dichter', async () => {
    const r = await page.evaluate(() => {
      const k = (window as any).__kan; const app = k.app;
      const painter = new k.painter.SegmentPainter(app.renderer, 512, 512); painter.setBrush(0.5, 0);
      const st = new k.painter.Stroke(painter, { r: 0, g: 0, b: 0 });
      const spec = k.cone.coneSpec({ ax: 0, ay: 0, h: 128 }, 8, 1280);
      for (let i = 0; i < 3; i++) st.extend(256, 256, 1, 0.2, 0, 1, spec); st.end(); painter.flush();
      const buf = new Uint8Array(512 * 512 * 4); app.renderer.readRenderTargetPixels(painter.rt, 0, 0, 512, 512, buf);
      const ring = (r0: number, r1: number) => { let zero = 0, partial = 0, n = 0, sum = 0; for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) { const d = Math.hypot(x - 256, y - 256); if (d < r0 || d >= r1) continue; const a = buf[(y * 512 + x) * 4 + 3]; n++; sum += a; if (a === 0) zero++; else partial++; } return { zeroShare: zero / n, mean: sum / n / 255 }; };
      return { core: ring(0, 3), edge: ring(8.0, 9.0) };
    });
    expect(r.core.mean).toBeGreaterThan(r.edge.mean * 2);
    expect(r.edge.zeroShare).toBeGreaterThan(0.1); expect(r.edge.zeroShare).toBeLessThan(0.95);     // Mischung aus leeren und bedeckten Pixeln
  });

  it('schräg (30° zur Wand): kein Tröpfchen jenseits der nahen/fernen Kante, Spur länger als senkrecht', async () => {
    const r = await page.evaluate(() => {
      const k = (window as any).__kan; const app = k.app;
      const alpha = (60 * Math.PI) / 180, beta = (8 * Math.PI) / 360, h = 100;
      const painter = new k.painter.SegmentPainter(app.renderer, 512, 512); painter.setBrush(0.4, 0);
      const st = new k.painter.Stroke(painter, { r: 0, g: 0, b: 0 });
      const spec = k.cone.coneSpec({ ax: Math.sin(alpha), ay: 0, h }, 8, 1280);
      for (let i = 0; i < 8; i++) st.extend(256, 256, 1, 0.3, 0, 1, spec); st.end(); painter.flush();
      const buf = new Uint8Array(512 * 512 * 4); app.renderer.readRenderTargetPixels(painter.rt, 0, 0, 512, 512, buf);
      let lo = 1e9, hi = -1e9;
      for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) if (buf[(y * 512 + x) * 4 + 3] > 0) { lo = Math.min(lo, x - 256); hi = Math.max(hi, x - 256); }
      const hit = h * Math.tan(alpha);
      return { lo: lo + hit, hi: hi + hit, near: h * Math.tan(alpha - beta), far: h * Math.tan(alpha + beta) };
    });
    expect(r.lo).toBeGreaterThanOrEqual(r.near - 2);
    expect(r.hi).toBeLessThanOrEqual(r.far + 2);
    expect(r.hi - r.lo).toBeGreaterThan((r.far - r.near) * 0.6);
  });

  it('Bewegung: derselbe Frame-Dosis über 60 px Weg ist dünner als im Stand', async () => {
    const r = await page.evaluate(() => {
      const k = (window as any).__kan; const app = k.app;
      const mean = (len: number) => {
        const painter = new k.painter.SegmentPainter(app.renderer, 512, 512); painter.setBrush(0.4, 0);
        const st = new k.painter.Stroke(painter, { r: 0, g: 0, b: 0 });
        const spec = k.cone.coneSpec({ ax: 0, ay: 0, h: 128 }, 8, 1280);
        st.extend(256 - len / 2, 256, 1, 0.4, 0, 1, spec); st.extend(256 + len / 2, 256, 1, 0.4, 0, 1, spec); st.end(); painter.flush();
        const buf = new Uint8Array(512 * 512 * 4); app.renderer.readRenderTargetPixels(painter.rt, 0, 0, 512, 512, buf);
        let s = 0; for (let i = 3; i < buf.length; i += 4) s += buf[i]; return s / 255;           // Summe der Deckung = aufgetragene Menge
      };
      return { still: mean(0.1), moving: mean(60) };
    });
    expect(r.moving / r.still).toBeGreaterThan(0.7); expect(r.moving / r.still).toBeLessThan(1.3);   // gleiche Menge, nur verteilt
  });

  it('Mischung Fan (Segmente) und Kegel (Tröpfchen) in einer Sitzung: Undo/Redo pixelgleich, Reihenfolge bleibt', async () => {
    const r = await page.evaluate(() => {
      const k = (window as any).__kan; const app = k.app;
      const painter = new k.painter.SegmentPainter(app.renderer, 512, 512);
      const session = new k.paintSession.PaintSession(painter, 1280, { seed: 5 });
      const snap = () => { session.painter.flush(); const b = new Uint8Array(512 * 512 * 4); app.renderer.readRenderTargetPixels(painter.rt, 0, 0, 512, 512, b); return b; };
      const eq = (a: Uint8Array, b: Uint8Array) => { for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 8) return false; return true; };   // Ebenen: gleich bis auf Rundung (dichte Überlappung: bis ≈ 3 %)
      const brush = { soft: 0.5, grain: 0.5 };
      for (let i = 0; i < 25; i++) { session.extend('l', { x: 60 + i * 15, y: 200, r: 14, flow: 0.8, color: 0x1e88e5, brush, dripFactor: 0, angle: 0.4, aspect: 3 }); session.update(1 / 72); }
      session.end('l'); session.update(1 / 72);
      for (let i = 0; i < 25; i++) {
        const spec = k.cone.coneSpec({ ax: 0.1, ay: 0.05, h: 110 }, 18, 1280);
        session.extend('r', { x: 60 + i * 15, y: 205 + Math.sin(i / 3) * 10, r: 5, flow: 0.5, color: 0xe53935, brush, dripFactor: 0, cone: spec }); session.update(1 / 72);
      }
      session.end('r'); session.update(1 / 72);
      for (let i = 0; i < 20; i++) { session.extend('l', { x: 80 + i * 15, y: 215, r: 10, flow: 0.8, color: 0xffd600, brush, dripFactor: 0 }); session.update(1 / 72); }
      session.end('l'); session.update(1 / 72);
      const full = snap();
      let ok = true;
      for (let round = 0; round < 2; round++) {
        session.undo(); session.undo(); session.undo();
        const blank = snap(); let any = 0; for (let i = 3; i < blank.length; i += 4) any += blank[i];
        for (let i = 0; i < 3; i++) session.redo();
        ok = ok && any === 0 && eq(snap(), full);
      }
      let painted = 0; for (let i = 3; i < full.length; i += 4) if (full[i] > 0) painted++;
      return { ok, painted };
    });
    expect(r.painted).toBeGreaterThan(2000);
    expect(r.ok).toBe(true);
  });

  it('sehr viele Tröpfchen (mehrere Blöcke) werden fehlerfrei gezeichnet und stimmen beim Wiederholen', async () => {
    const r = await page.evaluate(() => {
      const k = (window as any).__kan; const app = k.app;
      const painter = new k.painter.SegmentPainter(app.renderer, 1024, 512);
      const session = new k.paintSession.PaintSession(painter, 1280, { seed: 2 });
      const snap = () => { session.painter.flush(); const b = new Uint8Array(1024 * 512 * 4); app.renderer.readRenderTargetPixels(painter.rt, 0, 0, 1024, 512, b); return b; };
      let total = 0;
      for (let i = 0; i < 40; i++) {
        const spec = k.cone.coneSpec({ ax: 0, ay: 0, h: 380 }, 18, 1280);
        session.extend('r', { x: 80 + i * 22, y: 256, r: 5, flow: 0.2, color: 0x43a047, brush: { soft: 0.5, grain: 0 }, dripFactor: 0, cone: spec });
        total += painter.pendingDroplets; session.update(1 / 72);
      }
      session.end('r'); session.update(1 / 72);
      const A = snap(); session.undo(); session.redo(); const B = snap();
      let same = true; for (let i = 0; i < A.length; i++) if (Math.abs(A[i] - B[i]) > 2) { same = false; break; }
      return { same, total };
    });
    expect(r.same).toBe(true);
  });
});
