import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { openDesktop, startEnv, stopEnv, type Env } from './helpers';

/**
 * Kegel-Pinsel: Der Fleck ist die schräge Schnittebene des Sprühkegels. Die Ausdehnung wird gegen die Formeln geprüft
 * (nahe Kante h·tan(α−β), ferne Kante h·tan(α+β), jeweils vom Fußpunkt der Düse aus), nicht gegen Augenmaß.
 */
let env: Env; let page: Page;
beforeAll(async () => { env = await startEnv(); page = (await openDesktop(env, 's2')).page; });
afterAll(async () => { await stopEnv(env); });

interface Pose { alpha: number; dir: [number, number]; h: number; beta: number }   // dir: Neigungsrichtung (Einheitsvektor im Canvas)

/** Zeichnet einen Punkt (Kegel-Pinsel) bei (256,256) und liefert den Alphakanal als flache Zeilenliste. */
function dot(pose: Pose, soft = 0.1, flow = 0.5): Promise<number[]> {
  return page.evaluate(({ pose, soft, flow }) => {
    const k = (window as any).__kan; const app = k.app;
    const painter = new k.painter.SegmentPainter(app.renderer, 512, 512); painter.sprayMode = 'density';
    painter.setBrush(soft, 0);
    const st = new k.painter.Stroke(painter, { r: 1, g: 1, b: 1 });
    const s = Math.sin(pose.alpha);
    const spec = { pose: { ax: s * pose.dir[0], ay: s * pose.dir[1], h: pose.h }, beta: pose.beta, reach: 400 };
    st.extend(256, 256, 1, flow, 0, 1, spec);
    st.end();
    painter.flush();
    const buf = new Uint8Array(512 * 512 * 4);
    app.renderer.readRenderTargetPixels(painter.rt, 0, 0, 512, 512, buf);
    const a = new Array(512 * 512);
    for (let i = 0; i < a.length; i++) a[i] = buf[i * 4 + 3];
    return a;
  }, { pose, soft, flow });
}
const row = (a: number[], y: number) => a.slice(y * 512, y * 512 + 512);
const col = (a: number[], x: number) => Array.from({ length: 512 }, (_, y) => a[y * 512 + x]);
/** Erste/letzte Position, an der der Wert die Schwelle erreicht (Pixelmitte → +0,5 für den Rand). */
const extent = (v: number[], thr: number) => { const i = v.findIndex((x) => x >= thr); const j = v.length - 1 - [...v].reverse().findIndex((x) => x >= thr); return i < 0 ? null : { lo: i, hi: j + 1 }; };
const tan = Math.tan;

describe('Kegel-Pinsel: Fleckform', () => {
  it('senkrecht: runder Fleck mit Radius h·tan(β), symmetrisch', async () => {
    const a = await dot({ alpha: 0, dir: [1, 0], h: 100, beta: 0.1 });
    const r = 100 * tan(0.1);
    const e = extent(row(a, 256), 4)!;
    expect(Math.abs((256 - e.lo) - (e.hi - 256))).toBeLessThanOrEqual(1);           // symmetrisch um den Treffpunkt
    expect(Math.abs((e.hi - e.lo) / 2 - r)).toBeLessThan(1.5);                       // Radius stimmt
    const c = extent(col(a, 256), 4)!;
    expect(Math.abs((c.hi - c.lo) - (e.hi - e.lo))).toBeLessThanOrEqual(1);          // rund
    expect(Math.abs(row(a, 256)[256] - 127)).toBeLessThanOrEqual(3);                 // Mitte: flow 0,5 → 127
  });

  it('geneigt: nahe und ferne Kante entsprechen h·tan(α∓β) vom Fußpunkt, die Mitte liegt jenseits des Treffpunkts', async () => {
    const h = 150, alpha = 0.7, beta = 0.15;
    const a = await dot({ alpha, dir: [1, 0], h, beta });
    const e = extent(row(a, 256), 4)!;
    const hit = h * tan(alpha);
    const expNear = 256 + (h * tan(alpha - beta) - hit), expFar = 256 + (h * tan(alpha + beta) - hit);
    expect(Math.abs(e.lo - expNear)).toBeLessThanOrEqual(2);
    expect(Math.abs(e.hi - expFar)).toBeLessThanOrEqual(2);
    expect(256 - e.lo).toBeLessThan(e.hi - 256);                                     // nahe Seite kürzer
    expect((e.lo + e.hi) / 2).toBeGreaterThan(256 + 2);                              // Mitte des Flecks jenseits der Achse
  });

  it('Neigungsrichtung dreht den Fleck (hier nach unten): Kanten entlang y', async () => {
    const h = 150, alpha = 0.7, beta = 0.15;
    const a = await dot({ alpha, dir: [0, -1], h, beta });
    const e = extent(col(a, 256), 4)!;
    const hit = h * tan(alpha);
    // Neigungsrichtung u = (0,-1): ferne Kante liegt bei y = 256 − (h·tan(α+β) − hit), die nahe bei y = 256 − (h·tan(α−β) − hit)
    const farY = 256 - (h * tan(alpha + beta) - hit), nearY = 256 - (h * tan(alpha - beta) - hit);
    expect(Math.abs(e.lo - farY)).toBeLessThanOrEqual(2);
    expect(Math.abs(e.hi - nearY)).toBeLessThanOrEqual(2);
  });

  it('nahe Kante scharf, ferne weich (10 %–90 % Übergangsbreite), nahe Seite dichter', async () => {
    const h = 150, alpha = 0.7, beta = 0.15;
    const a = await dot({ alpha, dir: [1, 0], h, beta }, 0.5);
    const r = row(a, 256);
    const plateau = Math.max(...r);
    const width = (from: number, to: number, step: number) => {            // Strecke, auf der der Wert von 10 % auf 90 % des Plateaus steigt
      let p10 = -1, p90 = -1;
      for (let x = from; x !== to; x += step) { if (p10 < 0 && r[x] >= plateau * 0.1) p10 = x; if (p90 < 0 && r[x] >= plateau * 0.9) { p90 = x; break; } }
      return Math.abs(p90 - p10);
    };
    const nearW = width(0, 256, 1), farW = width(511, 256, -1);
    expect(nearW, `nah ${nearW}, fern ${farW}`).toBeGreaterThan(0);
    expect(nearW).toBeLessThan(farW * 0.8);
    const mean = (x0: number, x1: number) => { let s = 0; for (let x = x0; x < x1; x++) s += r[x]; return s / (x1 - x0); };
    expect(mean(236, 251)).toBeGreaterThan(mean(261, 276) * 1.05);          // gleich weit vom Treffpunkt: links (nah) dichter
  });

  it('senkrecht gleich scharf auf beiden Seiten', async () => {
    const a = await dot({ alpha: 0, dir: [1, 0], h: 150, beta: 0.15 }, 0.5);
    const r = row(a, 256); const plateau = Math.max(...r);
    const w = (from: number, to: number, step: number) => { let p10 = -1, p90 = -1; for (let x = from; x !== to; x += step) { if (p10 < 0 && r[x] >= plateau * 0.1) p10 = x; if (p90 < 0 && r[x] >= plateau * 0.9) { p90 = x; break; } } return Math.abs(p90 - p10); };
    expect(Math.abs(w(0, 256, 1) - w(511, 256, -1))).toBeLessThanOrEqual(1);
  });

  it('α + β ≥ 90°: ferne Seite offen (läuft aus), nahe Kante stimmt weiter', async () => {
    const h = 100, alpha = 1.3, beta = 0.3;               // 74,5° + 17,2° > 90°
    const a = await dot({ alpha, dir: [1, 0], h, beta });
    const r = row(a, 256);
    const hit = h * tan(alpha);
    const expNear = 256 + (h * tan(alpha - beta) - hit);
    const e = extent(r, 2)!;
    expect(Math.abs(e.lo - expNear)).toBeLessThanOrEqual(3);
    expect(r[440]).toBeGreaterThan(0);                    // weit auf der fernen Seite noch Farbe
    expect(r[440]).toBeLessThan(r[256]);                  // aber dünner
    expect(r[Math.floor(expNear) - 6]).toBe(0);           // jenseits der nahen Kante nichts
  });

  it('flaches Auftreffen wird nie unendlich und nie leer: Farbe nur im Fleck, Werte im gültigen Bereich', async () => {
    const a = await dot({ alpha: 1.5, dir: [1, 0], h: 80, beta: 0.2 });
    const painted = a.filter((v) => v > 0).length;
    expect(painted).toBeGreaterThan(50);
    expect(a.reduce((m, v) => Math.max(m, v), 0)).toBeLessThanOrEqual(255);
  });
});

describe('Kegel-Pinsel: Striche', () => {
  /** Gerader Strich entlang y (Neigung in +x), Segmente von 7 px. Liefert Alphawerte entlang des Strichs an festen x-Abständen. */
  function stroke(alpha: number, soft = 0.4): Promise<{ [dx: string]: number[] }> {
    return page.evaluate(({ alpha, soft }) => {
      const k = (window as any).__kan; const app = k.app;
      const painter = new k.painter.SegmentPainter(app.renderer, 512, 512); painter.sprayMode = 'density';
      painter.setBrush(soft, 0);
      const st = new k.painter.Stroke(painter, { r: 1, g: 1, b: 1 });
      const spec = { pose: { ax: Math.sin(alpha), ay: 0, h: 120 }, beta: 0.12, reach: 300 };
      for (let y = 60; y <= 450; y += 7) st.extend(200, y, 1, 0.4, 0, 1, spec);
      st.end(); painter.flush();
      const buf = new Uint8Array(512 * 512 * 4);
      app.renderer.readRenderTargetPixels(painter.rt, 0, 0, 512, 512, buf);
      const out: { [dx: string]: number[] } = {};
      for (const dx of [-20, -10, 0, 10, 20]) { const v: number[] = []; for (let y = 120; y <= 390; y += 1) v.push(buf[(y * 512 + 200 + dx) * 4 + 3]); out[dx] = v; }
      return out;
    }, { alpha, soft });
  }
  const spread = (v: number[]) => Math.max(...v) - Math.min(...v);

  it('senkrecht: gleichmäßige Deckkraft entlang des Strichs ohne Nähte (Segmente kürzer als der Fleck)', async () => {
    const o = await stroke(0);
    for (const dx of Object.keys(o)) expect(spread(o[dx]), `x ${dx}`).toBeLessThanOrEqual(2);
  });

  it('geneigt: ebenfalls gleichmäßig, trotz großem, asymmetrischem Fleck (Verbindungen ohne Doppelmalen)', async () => {
    const o = await stroke(0.7);
    for (const dx of Object.keys(o)) expect(spread(o[dx]), `x ${dx}`).toBeLessThanOrEqual(2);
    expect(Math.max(...o['0'])).toBeGreaterThan(20);
    // quer zum Strich asymmetrisch: nahe Seite (links) und ferne (rechts) unterscheiden sich
    expect(Math.abs(o['-20'][50] - o['20'][50])).toBeGreaterThan(2);
  });
});

describe('Kegel-Pinsel: Undo/Redo', () => {
  it('Wiederholen ergibt pixelgleich dasselbe (Kegel-Felder werden mitgespeichert)', async () => {
    const r = await page.evaluate(() => {
      const k = (window as any).__kan; const app = k.app;
      const painter = new k.painter.SegmentPainter(app.renderer, 512, 512);
      const session = new k.paintSession.PaintSession(painter, 1280, { seed: 3 });
      const snap = () => { session.painter.flush(); const b = new Uint8Array(512 * 512 * 4); app.renderer.readRenderTargetPixels(painter.rt, 0, 0, 512, 512, b); return b; };
      const eq = (a: Uint8Array, b: Uint8Array) => { for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 2) return false; return true; };   // Ebenen: gleich bis auf Rundung
      const A0 = snap();
      for (let i = 0; i <= 20; i++) {
        const spec = { pose: { ax: 0.5 + 0.01 * i, ay: 0.1, h: 130 }, beta: 0.1, reach: 300 };
        session.extend('r', { x: 80 + i * 17, y: 250 + Math.sin(i / 3) * 40, r: 5, flow: 0.4, color: 0xe53935, brush: { soft: 0.5, grain: 0.6 }, dripFactor: 0, cone: spec });
        session.update(1 / 72);
      }
      session.end('r'); session.update(1 / 72);
      const A1 = snap();
      session.undo(); const blank = eq(snap(), A0);
      session.redo(); const same = eq(snap(), A1);
      let painted = 0; for (let i = 3; i < A1.length; i += 4) if (A1[i] > 0) painted++;
      return { blank, same, painted };
    });
    expect(r.painted).toBeGreaterThan(1000);
    expect(r.blank).toBe(true);
    expect(r.same).toBe(true);
  });
});

describe('Kegel-Pinsel: flache Winkel (30°, 20°, 10° zur Wand)', () => {
  const WALL = [30, 20, 10];          // Winkel zwischen Sprührichtung und Wand (90° = senkrecht)
  const CONES = [3, 8, 18];           // voller Öffnungswinkel: Skinny, Standard, Fat
  const H = 100, FLOW = 0.5;

  interface Measure { max: number; argmax: number; atHit: number; lo: number; hi: number; painted: number; reach: number; top: number }
  /** Dwell-Punkt mit der echten `coneSpec` (inkl. Reichweitenbegrenzung), gemessen in der Mittelzeile um den Treffpunkt (256). */
  function measure(wallDeg: number, coneDeg: number): Promise<Measure> {
    return page.evaluate(({ wallDeg, coneDeg, H, FLOW }) => {
      const k = (window as any).__kan; const app = k.app;
      const alpha = ((90 - wallDeg) * Math.PI) / 180;
      const painter = new k.painter.SegmentPainter(app.renderer, 512, 512); painter.sprayMode = 'density'; painter.setBrush(0.1, 0);
      const st = new k.painter.Stroke(painter, { r: 1, g: 1, b: 1 });
      const spec = k.cone.coneSpec({ ax: Math.sin(alpha), ay: 0, h: H }, coneDeg, 1280);
      st.extend(256, 256, 1, FLOW, 0, 1, spec); st.end(); painter.flush();
      const buf = new Uint8Array(512 * 512 * 4); app.renderer.readRenderTargetPixels(painter.rt, 0, 0, 512, 512, buf);
      const r: number[] = []; for (let x = 0; x < 512; x++) r.push(buf[(256 * 512 + x) * 4 + 3]);
      let top = 0, painted = 0; for (let i = 3; i < buf.length; i += 4) { if (buf[i] > top) top = buf[i]; if (buf[i] > 0) painted++; }
      const max = r.reduce((m, v) => Math.max(m, v), 0);
      const thr = Math.max(2, max * 0.02);
      return { max, argmax: r.indexOf(max) - 256, atHit: r[256], lo: r.findIndex((v) => v >= thr) - 256, hi: 511 - [...r].reverse().findIndex((v) => v >= thr) + 1 - 256, painted, reach: spec.reach, top };
    }, { wallDeg, coneDeg, H, FLOW });
  }
  const geometry = (wallDeg: number, coneDeg: number) => {
    const alpha = ((90 - wallDeg) * Math.PI) / 180, beta = (coneDeg * Math.PI) / 360, hit = H * tan(alpha);
    return { alpha, near: H * tan(alpha - beta) - hit, far: alpha + beta >= Math.PI / 2 ? Infinity : H * tan(alpha + beta) - hit };
  };

  for (const wallDeg of WALL) for (const coneDeg of CONES) {
    it(`${wallDeg}° zur Wand, Kegel ${coneDeg}°: Kanten, Dichte an der Achse und dichteste Stelle stimmen mit dem Modell`, async () => {
      const m = await measure(wallDeg, coneDeg);
      const g = geometry(wallDeg, coneDeg);
      // Farbmenge genau an der Achse = flow · cos α (θ = 0, d = Abstand entlang der Achse, φ = α)
      expect(Math.abs(m.atHit - Math.round(FLOW * Math.cos(g.alpha) * 255))).toBeLessThanOrEqual(1);
      // dichteste Stelle liegt auf der nahen Seite und ist dichter als die Achse (dort ist die Wand näher an der Düse)
      expect(m.argmax).toBeLessThan(0);
      expect(m.max).toBeGreaterThanOrEqual(m.atHit * 1.05);
      // nahe Kante: h·tan(α−β) (solange sie im Bild liegt)
      if (g.near > -250) expect(Math.abs(m.lo - g.near), `nahe Kante ${m.lo} statt ${g.near.toFixed(1)}`).toBeLessThanOrEqual(2);
      // ferne Kante: nie jenseits der Geometrie. Bei kleinen Flecken stimmt sie, bei langen reicht die Farbe unter der Schwelle nicht bis dorthin
      if (Number.isFinite(g.far) && g.far < 256) {
        expect(m.hi).toBeLessThanOrEqual(g.far + 2);
        if (g.far < 120) expect(m.hi).toBeGreaterThanOrEqual(g.far * 0.9 - 3);
      }
      expect(m.top).toBeLessThanOrEqual(255);
      expect(m.painted).toBeGreaterThan(10);
    });
  }

  it('je flacher, desto länger die Spur (Fläche wächst), und bei 10° mit dickem Kegel greift die 60-cm-Grenze', async () => {
    for (const coneDeg of CONES) {
      const painted = [];
      for (const wallDeg of WALL) painted.push((await measure(wallDeg, coneDeg)).painted);
      expect(painted[1], `Kegel ${coneDeg}°: ${painted}`).toBeGreaterThan(painted[0]);       // 20° länger als 30°
      expect(painted[2]).toBeGreaterThan(painted[1]);                                          // 10° länger als 20°
    }
    const worst = await measure(10, 18);                                                       // α + β = 89°: nach der Geometrie fast unendlich lang
    expect(worst.reach).toBe(0.6 * 1280);                                                      // gekappt (60 cm)
    expect(worst.top).toBeLessThanOrEqual(255);
  });

  it('Farbe an der Achse nimmt mit flacherem Winkel ab (cos α), die Farbmenge bleibt endlich', async () => {
    const at = [];
    for (const wallDeg of [90, ...WALL]) at.push((await measure(wallDeg, 8)).atHit);
    expect(at[0]).toBeGreaterThan(at[1]); expect(at[1]).toBeGreaterThan(at[2]); expect(at[2]).toBeGreaterThan(at[3]);
    expect(at[0]).toBeLessThanOrEqual(128);
  });
});
