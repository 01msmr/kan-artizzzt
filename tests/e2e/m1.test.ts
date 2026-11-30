import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { aimController, frames, logText, openSpike, squeeze, startEnv, stopEnv, trigger, type Env } from './helpers';

let env: Env;
beforeAll(async () => { env = await startEnv(); });
afterAll(async () => { await stopEnv(env); });

type V = [number, number, number];
const press = async (page: Page, kind: 'trigger' | 'squeeze') => {
  const f = kind === 'trigger' ? trigger : squeeze;
  await f(page, 'right', 1); await frames(page, 3);
  await f(page, 'right', 0); await frames(page, 3);
};
const aim = async (page: Page, at: V, from: V = [0, 1.4, 0]) => { await aimController(page, 'right', from, at); await frames(page, 3); };
const near = (a: number, b: number, tol = 0.002) => expect(Math.abs(a - b), `${a} ≈ ${b}`).toBeLessThanOrEqual(tol);

/** Zustand des Spikes für Prüfungen */
const state = (page: Page) => page.evaluate(() => {
  const s = (window as any).__kan.spike;
  const p = s.poster;
  return {
    toolState: s.tool.state as string,
    posterRect: p ? { ...p.rect } : null,
    locked: p?.locked as boolean | undefined,
    pxW: p?.painter.width as number | undefined, pxH: p?.painter.height as number | undefined, pxPerM: p?.pxPerM as number | undefined,
    mr: !!s.mr,
  };
});

describe('M1 virtueller Raum (VR)', () => {
  it('zwei Punkte → Poster sitzt exakt auf der Rückwand, Größe und Lage stimmen', async () => {
    const { page, errors } = await openSpike(env, 'm1', { mode: 'VR' });
    await frames(page, 5);
    await aim(page, [-0.5, 1.8, -4.5]);       // A: links oben
    await press(page, 'trigger');
    expect((await state(page)).toolState).toBe('placingB');
    await aim(page, [0.5, 1.0, -4.5]);        // B: rechts unten
    await press(page, 'trigger');

    const st = await state(page);
    expect(st.toolState).toBe('done');
    const r = st.posterRect!;
    near(r.width, 1.0); near(r.height, 0.8);
    near(r.center[0], 0); near(r.center[1], 1.4); near(r.center[2], -4.5);
    expect(r.normal).toEqual([0, 0, 1]);
    // Papier liegt 3 mm vor der Wand (Z-Fighting), Weltmatrix prüfen
    const z = await page.evaluate(() => (window as any).__kan.spike.poster.group.matrix.elements[14]);
    near(z, -4.5 + 0.003, 1e-6);
    expect(st.locked).toBe(false);
    expect(errors).toEqual([]);
  });

  it('Fenster, Boden und Decke werden abgelehnt, nichts wird gesetzt', async () => {
    const { page } = await openSpike(env, 'm1', { mode: 'VR' });
    await frames(page, 5);
    for (const target of [[-3, 1.6, -2.6], [0, 0, -2], [0, 3, -2]] as V[]) {   // Fenster, Boden, Decke
      await aim(page, target);
      await press(page, 'trigger');
      expect((await state(page)).toolState, `Ziel ${target}`).toBe('idle');
    }
    expect(await logText(page)).toMatch(/Hinweis: hier nicht: window|Hinweis: .*(nicht|schräg)/);
  });

  it('Punkt B auf dem Fenster ist ungültig, Rückwand-Bild wird nicht beklebt', async () => {
    const { page } = await openSpike(env, 'm1', { mode: 'VR' });
    await frames(page, 5);
    await aim(page, [-0.5, 1.8, -4.5]); await press(page, 'trigger');      // A auf Rückwand
    await aim(page, [-3, 1.6, -2.6]);                                       // B auf dem Fenster (andere Wand)
    await press(page, 'trigger');
    expect((await state(page)).toolState).toBe('placingB');                 // nicht bestätigt
    await press(page, 'squeeze');                                           // Grip: Punkt A zurücknehmen
    expect((await state(page)).toolState).toBe('idle');
    await aim(page, [0.6, 1.7, -4.5]);                                       // das Bild an der Rückwand
    await press(page, 'trigger');
    expect((await state(page)).toolState).toBe('idle');
  });

  it('Seitenverhältnis-Sperre (B-Taste): 16:9', async () => {
    const { page } = await openSpike(env, 'm1', { mode: 'VR' });
    await frames(page, 5);
    await aim(page, [-1.0, 2.0, -4.5]); await press(page, 'trigger');
    await page.evaluate(() => (window as any).__iwer.device.controllers.right.updateButtonValue('b-button', 1));
    await frames(page, 3);
    await page.evaluate(() => (window as any).__iwer.device.controllers.right.updateButtonValue('b-button', 0));
    await frames(page, 3);
    // 3x B → "16:9" (frei → A quer → A hoch → 16:9)
    for (let i = 0; i < 2; i++) {
      await page.evaluate(() => (window as any).__iwer.device.controllers.right.updateButtonValue('b-button', 1)); await frames(page, 3);
      await page.evaluate(() => (window as any).__iwer.device.controllers.right.updateButtonValue('b-button', 0)); await frames(page, 3);
    }
    await aim(page, [0.6, 1.2, -4.5]); await press(page, 'trigger');
    const r = (await state(page)).posterRect!;
    near(r.width / r.height, 16 / 9, 0.01);
  });

  it('Eck-Griff: Poster vergrößern, Textur wird passend neu angelegt, gesperrt nach dem Malen', async () => {
    const { page } = await openSpike(env, 'm1', { mode: 'VR' });
    await frames(page, 5);
    await aim(page, [-0.5, 1.8, -4.5]); await press(page, 'trigger');
    await aim(page, [0.5, 1.0, -4.5]); await press(page, 'trigger');
    // untere rechte Ecke greifen und nach (1.5, 0.5) ziehen
    await aim(page, [0.5, 1.0, -4.5]);
    await squeeze(page, 'right', 1); await frames(page, 3);
    await aim(page, [1.0, 0.7, -4.5]); await frames(page, 2);
    await aim(page, [1.5, 0.5, -4.5]); await frames(page, 3);
    await squeeze(page, 'right', 0); await frames(page, 3);

    const st = await state(page);
    expect(st.toolState).toBe('done');                       // Poster bleibt, wurde nicht entfernt
    const r = st.posterRect!;
    near(r.width, 2.0); near(r.height, 1.3);                  // gedeckelt auf maxSize 2,0 m? Breite 2.0, Höhe 1.3
    near(st.pxW! / st.pxPerM!, r.width, 0.01); near(st.pxH! / st.pxPerM!, r.height, 0.01);
    // die gegenüberliegende Ecke (links oben) blieb fest
    near(r.center[0] - r.width / 2, -0.5, 0.002); near(r.center[1] + r.height / 2, 1.8, 0.002);

    // sprühen sperrt das Poster, danach zieht der Grip keine Ecke mehr, sondern entfernt das Poster
    await aim(page, [0, 1.4, -4.5]);
    await trigger(page, 'right', 1); await frames(page, 6); await trigger(page, 'right', 0); await frames(page, 3);
    expect((await state(page)).locked).toBe(true);
    await aim(page, [1.5, 0.5, -4.5]);
    await press(page, 'squeeze');
    expect((await state(page)).toolState).toBe('idle');
  });

  it('Sprühen auf einer gedrehten Wand: UV-Abbildung stimmt (rechts = -z auf der linken Wand)', async () => {
    const { page, errors } = await openSpike(env, 'm1', { mode: 'VR' });
    await frames(page, 5);
    // Linke Wand (x=-3, Normale +x), unterhalb/neben dem Fenster: z von -0.5 (links im Blick) bis -1.5 (rechts)
    const from: V = [0, 1.4, -1.0];
    await aim(page, [-3, 1.8, -0.5], from); await press(page, 'trigger');
    await aim(page, [-3, 1.0, -1.5], from); await press(page, 'trigger');
    const st = await state(page);
    expect(st.toolState).toBe('done');
    const r = st.posterRect!;
    expect(r.normal.map((x: number) => Math.round(x))).toEqual([1, 0, 0]);
    near(r.width, 1.0); near(r.height, 0.8);

    // Auf den Punkt z = -1.3 zielen (0,3 m rechts der Mitte) und sprühen
    await aim(page, [-3, 1.4, -1.3], from);
    await trigger(page, 'right', 1); await frames(page, 8); await trigger(page, 'right', 0); await frames(page, 4);
    const px = await page.evaluate(() => {
      const k = (window as any).__kan; const p = k.spike.poster.painter; const r = k.app.renderer;
      const buf = new Uint8Array(p.width * p.height * 4);
      r.readRenderTargetPixels(p.rt, 0, 0, p.width, p.height, buf);
      const a = (u: number, v: number) => { let m = 0; const cx = Math.round(u * p.width), cy = Math.round(v * p.height);
        for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) m = Math.max(m, buf[((cy + dy) * p.width + cx + dx) * 4 + 3]); return m; };
      return { right: a(0.8, 0.5), left: a(0.2, 0.5), top: a(0.8, 0.9) };
    });
    expect(px.right).toBeGreaterThan(20);   // u = 0.8: Farbe dort, wo gezielt wurde
    expect(px.left).toBe(0);                // Spiegelverkehrt wäre hier u = 0.2
    expect(px.top).toBe(0);
    expect(errors).toEqual([]);
  });
});

describe('M1 Mixed Reality (erkannte Ebenen, simuliertes Wohnzimmer)', () => {
  it('nutzt die erkannten Ebenen, lehnt Fenster/Bilder ab und hängt ein Poster exakt in die Wandebene', async () => {
    const { page, errors } = await openSpike(env, 'm1', { mode: 'AR', environment: 'living_room' });
    await frames(page, 30);
    expect((await state(page)).mr).toBe(true);
    expect(await logText(page)).toMatch(/Wände: erkannte Raumebenen/);

    // Eine freie Stelle auf der größten platzierbaren Wand finden (Provider fragen, damit Möbel/Bilder berücksichtigt sind)
    const plan = await page.evaluate(() => {
      const k = (window as any).__kan; const s = k.spike;
      const user: V = [0, 1.6, 0];
      const planes = (s.mr.planes as any[]).filter((p) => p.placeable);
      planes.sort((a, b) => (b.polygon.length ? 1 : 0) - (a.polygon.length ? 1 : 0));
      const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      for (const pl of planes) {
        const xs = pl.polygon.map((q: number[]) => q[0]), zs = pl.polygon.map((q: number[]) => q[1]);
        const w = Math.max(...xs) - Math.min(...xs);
        if (w < 1.6) continue;
        let n: V = pl.y; const toUser: V = [user[0] - pl.origin[0], user[1] - pl.origin[1], user[2] - pl.origin[2]];
        if (dot(n, toUser) < 0) n = [-n[0], -n[1], -n[2]];
        const up: V = [0, 1, 0];
        const right: V = [up[1] * n[2] - up[2] * n[1], up[2] * n[0] - up[0] * n[2], up[0] * n[1] - up[1] * n[0]];
        // Suche A (links oben) / B (rechts unten) in 0,7 x 0,5 m auf dieser Wand, frei von Hindernissen
        for (let dx = -Math.floor(w / 2) + 0.5; dx <= w / 2 - 0.5; dx += 0.25) {
          const at = (ox: number, oy: number): V => [pl.origin[0] + right[0] * ox, 1.4 + oy, pl.origin[2] + right[2] * ox];
          const A = at(dx, 0.25), B = at(dx + 0.7, -0.25);
          const ok = (pt: V) => { const dir: V = [pt[0] - user[0], pt[1] - user[1], pt[2] - user[2]]; const l = Math.hypot(...dir); const d: V = [dir[0] / l, dir[1] / l, dir[2] / l];
            const h = s.provider.raycast(user, d); return !!h && h.wallId === pl.id && h.placeable; };
          if (ok(A) && ok(B) && ok(at(dx + 0.35, 0))) return { A, B, id: pl.id, n, origin: pl.origin as V, y: pl.y as V };
        }
      }
      return null;
    });
    expect(plan, 'keine freie Wandfläche gefunden').toBeTruthy();

    // 1. Fenster/Bild werden abgelehnt (falls vorhanden)
    const nonPlaceable = await page.evaluate(() => {
      const s = (window as any).__kan.spike;
      const p = (s.mr.planes as any[]).find((q) => !q.placeable && (q.label === 'window' || q.label === 'wall art'));
      return p ? { label: p.label as string, at: p.origin as number[] } : null;
    });
    if (nonPlaceable) {
      await aim(page, nonPlaceable.at as V, [0, 1.6, 0]);
      await press(page, 'trigger');
      expect((await state(page)).toolState, `${nonPlaceable.label} darf nicht beklebt werden`).toBe('idle');
    }

    // 2. Poster auf der freien Wandfläche
    await aim(page, plan!.A, [0, 1.6, 0]); await press(page, 'trigger');
    await aim(page, plan!.B, [0, 1.6, 0]); await press(page, 'trigger');
    const st = await state(page);
    expect(st.toolState).toBe('done');
    const r = st.posterRect!;
    expect(r.width).toBeGreaterThan(0.5); expect(r.height).toBeGreaterThan(0.3);
    // alle vier Ecken liegen in der Wandebene (±2 mm), die Normale zeigt zum Nutzer
    const dist = await page.evaluate(({ rect, origin, y }) => {
      const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const out: number[] = [];
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        const p = [0, 1, 2].map((i) => rect.center[i] + rect.right[i] * sx * rect.width / 2 + rect.up[i] * sy * rect.height / 2);
        out.push(Math.abs(dot([p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]], y)));
      }
      return out;
    }, { rect: r, origin: plan!.origin, y: plan!.y });
    for (const d of dist) expect(d).toBeLessThan(0.002);
    expect(r.normal[0] * -plan!.A[0] + r.normal[1] * (1.6 - plan!.A[1]) + r.normal[2] * -plan!.A[2]).toBeGreaterThan(0); // zeigt zum Nutzer
    expect(errors).toEqual([]);
  });
});

describe('M1 geneigte Dose: schräge Schnittebene des Sprühkegels (simulierte Quest)', () => {
  it('senkrecht symmetrisch, stark geneigt asymmetrisch gemäß h·tan(α∓β): nahe Seite kürzer, ferne länger', async () => {
    const { page, errors } = await openSpike(env, 'm1', { mode: 'VR' });
    await frames(page, 5);
    await aim(page, [-0.5, 1.8, -4.5]); await press(page, 'trigger');
    await aim(page, [0.5, 1.0, -4.5]); await press(page, 'trigger');           // Poster 1,0 x 0,8 m, Mitte (0, 1,4, -4,5): Canvas 1280 x 1024 px
    expect((await state(page)).toolState).toBe('done');

    /** Dwell mit gegebener Handpose, liefert die äußeren Kanten (3 % vom Maximum) des Flecks in der Mittelzeile (Canvas-px) */
    const spot = async (from: V) => {
      await page.evaluate(() => (window as any).__kan.spike.poster.paint.clear());
      await frames(page, 2);
      await aimController(page, 'right', from, [0, 1.4, -4.5]); await frames(page, 3);
      await trigger(page, 'right', 1); await frames(page, 10); await trigger(page, 'right', 0); await frames(page, 3);
      return page.evaluate(() => {
        const k = (window as any).__kan; const p = k.spike.poster.painter;
        const buf = new Uint8Array(p.width * p.height * 4);
        k.app.renderer.readRenderTargetPixels(p.rt, 0, 0, p.width, p.height, buf);
        const y = Math.round(p.height / 2);
        const r: number[] = []; for (let x = 0; x < p.width; x++) r.push(buf[(y * p.width + x) * 4 + 3]);
        const max = Math.max(...r); const lo = r.findIndex((v) => v >= max * 0.03); const hi = r.length - 1 - [...r].reverse().findIndex((v) => v >= max * 0.03);
        return { lo, hi: hi + 1, max, cx: p.width / 2, pxPerM: k.spike.poster.pxPerM as number };
      });
    };
    const perp = await spot([0, 1.4, -4.2]);
    expect(perp.max).toBeGreaterThan(30);
    expect(Math.abs((perp.cx - perp.lo) - (perp.hi - perp.cx))).toBeLessThanOrEqual(4);   // senkrecht: symmetrisch

    const tilt = await spot([-0.6, 1.4, -4.3]);                                           // von links, α ≈ 71,6°, h = 0,2 m
    const h = 0.2 * perp.pxPerM, alpha = Math.atan2(0.6, 0.2), beta = (8 * Math.PI) / 360;
    const hit = h * Math.tan(alpha);
    // Die äußere Kante (3 % vom Maximum) liegt zwischen der 50-%-Kante des Randprofils (Standard-Kopf, soft 0,6 → θ ≈ 0,7·β) und der vollen Kegelkante (θ = β).
    // Die Farbdichte fällt zur fernen Seite auf ca. 40 % (Abstand³), dort liegt die Kante etwas weiter innen als bei gleichmäßiger Dichte.
    const edge = (b: number) => ({ near: h * Math.tan(alpha - b) - hit, far: h * Math.tan(alpha + b) - hit });
    const half = edge(0.7 * beta), full = edge(beta);
    expect(tilt.lo - tilt.cx).toBeGreaterThanOrEqual(full.near - 6);
    expect(tilt.lo - tilt.cx).toBeLessThanOrEqual(half.near + 6);
    expect(tilt.hi - tilt.cx).toBeGreaterThanOrEqual(half.far - 6);
    expect(tilt.hi - tilt.cx).toBeLessThanOrEqual(full.far + 6);
    expect(tilt.hi - tilt.cx).toBeGreaterThan((tilt.cx - tilt.lo) * 1.25);               // ferne Seite deutlich länger
    expect(errors).toEqual([]);
  });
});

describe('M1 flache Winkel mit dem Controller (30°, 20°, 10° zur Wand)', () => {
  for (const wallDeg of [30, 20, 10]) {
    it(`${wallDeg}° zur Wand: nahe Kante nach Formel, dichteste Stelle auf der nahen Seite, ferne Seite läuft aus`, async () => {
      const { page, errors } = await openSpike(env, 'm1', { mode: 'VR' });
      await frames(page, 5);
      await aim(page, [-0.5, 1.8, -4.5]); await press(page, 'trigger');
      await aim(page, [0.5, 1.0, -4.5]); await press(page, 'trigger');
      expect((await state(page)).toolState).toBe('done');

      const alpha = ((90 - wallDeg) * Math.PI) / 180, beta = (8 * Math.PI) / 360;
      const hM = 0.2;                                                                    // Düsenhöhe über der Wand
      const from: V = [-hM * Math.tan(alpha), 1.4, -4.5 + hM];                            // von links, Strahl trifft die Postermitte
      await page.evaluate(() => (window as any).__kan.spike.poster.paint.clear());
      await frames(page, 2);
      await aimController(page, 'right', from, [0, 1.4, -4.5]); await frames(page, 3);
      await trigger(page, 'right', 1); await frames(page, 10); await trigger(page, 'right', 0); await frames(page, 3);
      const m = await page.evaluate(() => {
        const k = (window as any).__kan; const p = k.spike.poster.painter;
        const buf = new Uint8Array(p.width * p.height * 4);
        k.app.renderer.readRenderTargetPixels(p.rt, 0, 0, p.width, p.height, buf);
        const y = Math.round(p.height / 2);
        const r: number[] = []; for (let x = 0; x < p.width; x++) r.push(buf[(y * p.width + x) * 4 + 3]);
        const max = r.reduce((a, v) => Math.max(a, v), 0);
        return { lo: r.findIndex((v) => v >= max * 0.03), hi: r.length - 1 - [...r].reverse().findIndex((v) => v >= max * 0.03) + 1, argmax: r.indexOf(max), cx: p.width / 2, max, pxPerM: k.spike.poster.pxPerM as number };
      });
      const h = hM * m.pxPerM, hit = h * Math.tan(alpha);
      const half = h * Math.tan(alpha - 0.7 * beta) - hit, full = h * Math.tan(alpha - beta) - hit;
      expect(m.max).toBeGreaterThan(10);
      expect(m.lo - m.cx).toBeGreaterThanOrEqual(full - 6);                               // nahe Kante zwischen voller und 50-%-Kegelkante
      expect(m.lo - m.cx).toBeLessThanOrEqual(half + 6);
      expect(m.argmax).toBeLessThan(m.cx);                                                // dichteste Stelle auf der nahen Seite
      expect(m.hi - m.cx).toBeGreaterThan(0);                                             // ferne Seite hat Farbe, jenseits der Achse
      expect(errors).toEqual([]);
    });
  }
});
