import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDesktop, startEnv, stopEnv, type Env } from './helpers';
import type { Page } from 'playwright-core';

/**
 * Pixeltests des SegmentPainters (Software-GL in Headless-Chromium): Verbindungen, Kappen, Verweilen.
 * Farbe weiß, Deckkraft 0.4, harter Rand: der Alphakanal enthält direkt die Deckkraft (0.4 * 255 = 102).
 */
const FLOW = 0.4;
const A = Math.round(FLOW * 255); // 102

interface Pt { x: number; y: number; r: number }
interface StrokeSpec { pts: Pt[]; end?: boolean }

let env: Env;
let page: Page;
beforeAll(async () => {
  env = await startEnv();
  page = (await openDesktop(env, 's2')).page;
});
afterAll(async () => { await stopEnv(env); });

/** Zeichnet die Striche in einen frischen 512x512-Painter und liefert den Alphawert (0..255) an den Prüfpunkten. */
async function alphaAt(strokes: StrokeSpec[], probes: [number, number][]): Promise<number[]> {
  return page.evaluate(async ({ strokes, probes, flow }) => {
    const app = (window as any).__kan.app;
    const mod = (window as any).__kan.painter;
    const painter = new mod.SegmentPainter(app.renderer, 512, 512);
    painter.setBrush(0, 0); // harter Rand, kein Korn
    const color = { r: 1, g: 1, b: 1 };
    for (const sp of strokes) {
      const st = new mod.Stroke(painter, color);
      for (const p of sp.pts) st.extend(p.x, p.y, p.r, flow);
      if (sp.end) st.end();
    }
    painter.flush();
    const buf = new Uint8Array(512 * 512 * 4);
    app.renderer.readRenderTargetPixels(painter.rt, 0, 0, 512, 512, buf);
    return probes.map(([x, y]) => buf[(Math.round(y) * 512 + Math.round(x)) * 4 + 3]);
  }, { strokes, probes, flow: FLOW });
}

const near = (v: number, e: number, tol = 3) => expect(Math.abs(v - e), `Alpha ${v}, erwartet ${e}`).toBeLessThanOrEqual(tol);
const line = (x0: number, y0: number, x1: number, y1: number, n: number, r: number): Pt[] =>
  Array.from({ length: n + 1 }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / n, y: y0 + ((y1 - y0) * i) / n, r }));

describe('SegmentPainter: Striche', () => {
  it('gerade Linie: überall gleiche Deckkraft, auch an den Segmentgrenzen', async () => {
    const pts = line(60, 256, 440, 256, 52, 10); // Schritt 7,3 px
    const probes: [number, number][] = [];
    for (let x = 100; x <= 400; x += 7.3 / 2) for (const dy of [0, -8, 8]) probes.push([x, 256 + dy]);
    const a = await alphaAt([{ pts }], probes);
    for (const v of a) near(v, A);
  });

  it('enge Kurve (Radius 50, Segmente 25 px): keine Doppeldeckkraft innen, keine Lücken außen', async () => {
    const pts: Pt[] = Array.from({ length: 10 }, (_, i) => {
      const th = i * 0.5;
      return { x: 256 + 50 * Math.cos(th), y: 256 + 50 * Math.sin(th), r: 14 };
    });
    const probes: [number, number][] = [];
    for (let i = 1; i < 9; i++) {
      const th = i * 0.5; // genau an den Gelenken, dort passieren die Fehler
      for (const rad of [50, 42, 58]) probes.push([256 + rad * Math.cos(th), 256 + rad * Math.sin(th)]);
    }
    const a = await alphaAt([{ pts }], probes);
    for (const v of a) near(v, A, 4);
  });

  it('90°-Ecke: runde Verbindung außen, innen nicht doppelt', async () => {
    const pts = [...line(100, 100, 250, 100, 5, 12), ...line(250, 100, 250, 250, 5, 12).slice(1)];
    const [outerA, outerB, inner, innerB, onRect] = await alphaAt([{ pts }], [
      [257, 93],   // außen, im runden Eck (Abstand ≈ 9,9 < 12)
      [259, 95],   // außen, weiter am Rand der Kappe (≈ 10,5 < 11, vor dem Antialiasing-Rand)
      [244, 106],  // innen, in beiden Rechtecken
      [240, 110],  // innen
      [200, 100],  // mitten im ersten Segment
    ]);
    near(outerA, A); near(outerB, A); near(inner, A); near(innerB, A); near(onRect, A);
  });

  it('Anfang rund, Ende (mit end()) rund, Kappen nicht doppelt', async () => {
    const pts = line(100, 100, 250, 100, 5, 12);
    const [startIn, startOut, endIn, endOut, endHalf] = await alphaAt([{ pts, end: true }], [
      [95, 100],   // hinter dem Start, innerhalb der Kappe
      [85, 100],   // außerhalb
      [256, 100],  // hinter dem Ende, innerhalb der Kappe
      [266, 100],  // außerhalb
      [244, 100],  // Endkappe überlappt hier das letzte Rechteck: nicht doppelt
    ]);
    near(startIn, A); near(startOut, 0, 2); near(endIn, A); near(endOut, 0, 2); near(endHalf, A);
  });

  it('langsame Bewegung (Segmente 2 px, kürzer als der Radius 10): weiterhin gleichmäßig, auch Kurve und Endkappe', async () => {
    const straight = line(60, 100, 300, 100, 120, 10); // Schritt 2 px
    const curve: Pt[] = Array.from({ length: 60 }, (_, i) => {
      const th = i * 0.04; // Bogen mit Radius 80, Segmente ca. 3,2 px
      return { x: 256 + 80 * Math.cos(th), y: 300 + 80 * Math.sin(th), r: 10 };
    });
    const probes: [number, number][] = [];
    for (let x = 80; x <= 280; x += 5) for (const dy of [0, -7, 7]) probes.push([x, 100 + dy]);
    for (let i = 5; i < 55; i += 3) { const th = i * 0.04; for (const rad of [80, 73, 87]) probes.push([256 + rad * Math.cos(th), 300 + rad * Math.sin(th)]); }
    const a = await alphaAt([{ pts: straight, end: true }, { pts: curve, end: true }], probes);
    for (const v of a) near(v, A, 4);
    const [capIn, capHalf] = await alphaAt([{ pts: straight, end: true }], [[306, 100], [296, 100]]);
    near(capIn, A); near(capHalf, A);
  });

  it('ohne end() bleibt das Ende stumpf (der Strich wächst im nächsten Frame weiter)', async () => {
    const [beyond] = await alphaAt([{ pts: line(100, 100, 250, 100, 5, 12) }], [[256, 100]]);
    near(beyond, 0, 2);
  });

  it('Verweilen: Farbe sammelt sich (1 - (1-f)^n)', async () => {
    const p: Pt = { x: 256, y: 256, r: 10 };
    // 1x Start (malt nichts) + 4x Verweilen + end() = 5 Scheiben
    const [a] = await alphaAt([{ pts: [p, p, p, p, p], end: true }], [[256, 256]]);
    near(a, Math.round((1 - Math.pow(1 - FLOW, 5)) * 255), 4);
  });

  it('Antippen ohne Bewegung: genau ein Punkt', async () => {
    const p: Pt = { x: 256, y: 256, r: 10 };
    const [center, edgeIn, edgeOut] = await alphaAt([{ pts: [p], end: true }], [[256, 256], [262, 256], [268, 256]]);
    near(center, A); near(edgeIn, A); near(edgeOut, 0, 2);
  });
});

describe('Zeigereingabe (Touch/Maus)', () => {
  it('neuer Strich beginnt am Berührungspunkt, ohne Verbindungslinie zum letzten Ort', async () => {
    const { page: p } = await openDesktop(env, 's2');
    await p.setViewportSize({ width: 1000, height: 700 });
    await p.waitForTimeout(500);
    const A = { x: 350, y: 300 }, B = { x: 650, y: 450 };

    // 1. Strich bei A mit echten Mausereignissen
    await p.mouse.move(A.x, A.y); await p.mouse.down();
    await p.mouse.move(A.x + 20, A.y); await p.waitForTimeout(80);
    await p.mouse.up(); await p.waitForTimeout(80);

    const result = await p.evaluate(async ({ A, B }) => {
      const k = (window as any).__kan; const app = k.app; const poster = k.spike.poster;
      const segs: number[][] = [];
      const orig = poster.painter.add.bind(poster.painter);
      poster.painter.add = (s: any) => { segs.push([s.ax, s.ay, s.bx, s.by]); return orig(s); };
      const px = (pt: { x: number; y: number }) => {
        const r = app.renderer.domElement.getBoundingClientRect();
        const ray = (app.input as any).ray;
        ray.setFromCamera({ x: ((pt.x - r.left) / r.width) * 2 - 1, y: -((pt.y - r.top) / r.height) * 2 + 1 }, app.camera);
        return poster.intersect(ray.ray.origin, ray.ray.direction)?.px;
      };
      const wait = (ms: number) => new Promise((res) => setTimeout(res, ms));
      const canvas = app.renderer.domElement as HTMLCanvasElement;
      const ev = (type: string, pt: { x: number; y: number }) =>
        new PointerEvent(type, { clientX: pt.x, clientY: pt.y, bubbles: true, pointerType: 'touch' });
      // Finger setzt bei B auf: pointerdown OHNE vorheriges pointermove (so verhält sich Touch)
      canvas.dispatchEvent(ev('pointerdown', B));
      await wait(120);
      canvas.dispatchEvent(ev('pointermove', { x: B.x + 14, y: B.y }));
      await wait(120);
      window.dispatchEvent(ev('pointerup', { x: B.x + 14, y: B.y }));
      await wait(60);
      const a = px(A), b = px(B);
      return { segs, a: a && [a.x, a.y], b: b && [b.x, b.y] };
    }, { A, B });

    expect(result.a && result.b).toBeTruthy();
    const [ax, ay] = result.a!, [bx, by] = result.b!;
    expect(Math.hypot(ax - bx, ay - by)).toBeGreaterThan(300); // A und B liegen weit auseinander
    expect(result.segs.length).toBeGreaterThan(0);
    for (const [x0, y0, x1, y1] of result.segs) {
      for (const [x, y] of [[x0, y0], [x1, y1]]) {
        expect(Math.hypot(x - bx, y - by), `Punkt (${x.toFixed(0)}, ${y.toFixed(0)}) nicht nahe B`).toBeLessThan(80);
        expect(Math.hypot(x - ax, y - ay), `Punkt (${x.toFixed(0)}, ${y.toFixed(0)}) nahe dem alten Ort A`).toBeGreaterThan(200);
      }
    }
  });
});

describe('SegmentPainter: elliptischer Fleck (Fan-Kopf)', () => {
  /** Strich mit Fan-Form (Winkel, Seitenverhältnis) */
  async function alphaFan(strokes: { pts: Pt[]; angle: number; aspect: number; end?: boolean }[], probes: [number, number][]): Promise<number[]> {
    return page.evaluate(async ({ strokes, probes, flow }) => {
      const app = (window as any).__kan.app; const mod = (window as any).__kan.painter;
      const painter = new mod.SegmentPainter(app.renderer, 512, 512);
      painter.setBrush(0, 0);
      const color = { r: 1, g: 1, b: 1 };
      for (const sp of strokes) {
        const st = new mod.Stroke(painter, color);
        for (const p of sp.pts) st.extend(p.x, p.y, p.r, flow, sp.angle, sp.aspect);
        if (sp.end) st.end();
      }
      painter.flush();
      const buf = new Uint8Array(512 * 512 * 4);
      app.renderer.readRenderTargetPixels(painter.rt, 0, 0, 512, 512, buf);
      return probes.map(([x, y]) => buf[(Math.round(y) * 512 + Math.round(x)) * 4 + 3]);
    }, { strokes, probes, flow: FLOW });
  }
  const dot = (angle: number, aspect: number): StrokeSpec & { angle: number; aspect: number } => ({ pts: [{ x: 256, y: 256, r: 6 }], angle, aspect, end: true });

  it('Punkt: Hauptachse 3x so lang wie die Nebenachse, Winkel dreht die Ellipse', async () => {
    // Winkel 0: Hauptachse waagerecht (Radius 18), Nebenachse senkrecht (Radius 6)
    // (der Antialiasing-Rand ist entlang der Hauptachse 3x so breit: Prüfpunkte mit Abstand zum Rand)
    const [h0, h1, v0, v1] = await alphaFan([dot(0, 3)], [[256 + 12, 256], [256 + 22, 256], [256, 256 + 4], [256, 256 + 9]]);
    near(h0, A); near(h1, 0, 2); near(v0, A); near(v1, 0, 2);
    // Winkel 90°: gedreht
    const [a, b, c, d] = await alphaFan([dot(Math.PI / 2, 3)], [[256, 256 + 12], [256, 256 + 22], [256 + 4, 256], [256 + 9, 256]]);
    near(a, A); near(b, 0, 2); near(c, A); near(d, 0, 2);
    // Winkel 45°: Diagonale lang
    const [e, f] = await alphaFan([dot(Math.PI / 4, 3)], [[256 + 8, 256 + 8], [256 + 11, 256 - 11]]);
    near(e, A); near(f, 0, 2);
  });

  it('Seitenverhältnis 1 verhält sich wie der runde Fleck (Winkel egal)', async () => {
    const [a, b] = await alphaFan([dot(1.0, 1)], [[256 + 3, 256], [256 + 9, 256]]);
    near(a, A); near(b, 0, 2);
  });

  it('Fan-Strich: gleichmäßige Deckkraft über die Breite, auch quer und längs zur Hauptachse, ohne Nähte', async () => {
    // Waagerechter Strich mit senkrecht stehender Hauptachse (Winkel 90°): Breite des Strichs = 3 * r = 18 px
    const pts = line(60, 256, 440, 256, 52, 6);
    const probes: [number, number][] = [];
    for (let x = 100; x <= 400; x += 7.3 / 2) for (const dy of [0, -14, 14]) probes.push([x, 256 + dy]);
    const a = await alphaFan([{ pts, angle: Math.PI / 2, aspect: 3, end: true }], probes);
    for (const v of a) near(v, A, 4);
    // außerhalb der Breite nichts
    const [out] = await alphaFan([{ pts, angle: Math.PI / 2, aspect: 3, end: true }], [[250, 256 + 21]]);
    near(out, 0, 2);
  });

  it('Fan-Strich um die Ecke: keine Doppeldeckkraft innen, keine Lücke außen', async () => {
    const pts = [...line(100, 100, 250, 100, 15, 6), ...line(250, 100, 250, 250, 15, 6).slice(1)];
    // Hauptachse diagonal; Prüfpunkte 3–4 px vom Eck entfernt, auf der Außenseite (unten rechts) und Innenseite (oben links)
    const [outer, inner, mid] = await alphaFan([{ pts, angle: Math.PI / 4, aspect: 3, end: true }], [[253, 97], [247, 103], [180, 100]]);
    near(outer, A, 4); near(inner, A, 4); near(mid, A, 4);
  });
});
