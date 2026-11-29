import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { aimController, frames, logText, openSpike, startEnv, stopEnv, trigger, type Env } from './helpers';

let env: Env;
beforeAll(async () => { env = await startEnv(); });
afterAll(async () => { await stopEnv(env); });

describe('S2 Segment-Rendering in XR-Session', () => {
  it('malt per Controller in die Textur, ohne GL-Fehler und ohne die XR-Frames zu stören', async () => {
    const { page, errors } = await openSpike(env, 's2');
    await frames(page, 5);
    // Controller 0.5 m vor dem Poster (z=-1.5), Trigger voll, quer über das Poster wischen.
    await trigger(page, 'right', 1);
    await page.evaluate(() => new Promise<void>((res) => {
      const k = (window as any).__kan; const s = k.app.session as XRSession; const c = (window as any).__iwer.device.controllers.right;
      let i = 0;
      const f = () => {
        const x = -0.5 + i * 0.02;
        c.position.set(x, 1.4 + 0.1 * Math.sin(i / 4), -1.1);
        c.quaternion.set(0, 0, 0, 1);
        if (++i > 50) res(); else s.requestAnimationFrame(f);
      };
      s.requestAnimationFrame(f);
    }));
    await trigger(page, 'right', 0);
    await frames(page, 3);

    const res = await page.evaluate(() => {
      const k = (window as any).__kan; const r = k.app.renderer; const p = k.spike.poster.painter;
      const buf = new Uint8Array(p.width * p.height * 4);
      r.readRenderTargetPixels(p.rt, 0, 0, p.width, p.height, buf);
      let painted = 0; for (let i = 3; i < buf.length; i += 4) if (buf[i] > 8) painted++;
      return { painted, glError: r.getContext().getError(), presenting: r.xr.isPresenting };
    });
    expect(res.presenting).toBe(true);
    expect(res.painted).toBeGreaterThan(500);
    expect(res.glError).toBe(0);
    expect(errors).toEqual([]);
  });
});

describe('S1 Wand-Erkennung (simulierter Raum)', () => {
  it('erkennt Ebenen, wählt eine Wand und misst Drift; hit-test stimmt mit dem eigenen Schnitt überein', async () => {
    const { page, errors } = await openSpike(env, 's1', { environment: 'living_room' });
    await frames(page, 30);
    const planes = await page.evaluate(() => {
      const v = (window as any).__kan.spike.vis as Map<any, any>;
      return [...v.entries()].map(([p, vis]) => {
        const e = vis.group.matrix.elements; // Spalte 1 = Ebenen-Normale (planeSpace Y)
        return { label: p.semanticLabel, orientation: p.orientation, n: [e[4], e[5], e[6]], c: [e[12], e[13], e[14]], w: vis.w, h: vis.h };
      });
    });
    expect(planes.length).toBeGreaterThan(0);
    const wall = planes.filter((p) => p.orientation === 'vertical').sort((a, b) => b.w * b.h - a.w * a.h)[0];
    expect(wall, 'keine vertikale Ebene erkannt').toBeTruthy();

    // 1,2 m vor der Wand (entlang der Normale) auf die Wandmitte zielen
    const n = wall.n as number[];
    const from: [number, number, number] = [wall.c[0] + n[0] * 1.2, wall.c[1] + n[1] * 1.2, wall.c[2] + n[2] * 1.2];
    const to = wall.c as [number, number, number];
    await aimController(page, 'right', from, to);
    await frames(page, 15);
    await trigger(page, 'right', 1);
    await frames(page, 3);
    await trigger(page, 'right', 0);
    await frames(page, 40);

    const log = await logText(page);
    expect(log).toMatch(/gewählt: /);
    expect(log).toMatch(/Drift: Offset max/);
    // hit-test liefert die NÄCHSTE Fläche; der eigene Schnitt ist die Wandebene. Der hit-test darf also nie hinter der Wand liegen.
    // (Im simulierten Raum liegt davor ein Objekt, deshalb prüfen wir "nicht dahinter" statt Gleichheit.)
    expect(log).toMatch(/hit-test Δ: [\d.]+ mm/);
    const d = await page.evaluate(() => {
      const k = (window as any).__kan; const s = k.spike; const o = k.app.input.right.origin;
      return { own: s.markerOwn.position.distanceTo(o), hit: s.markerHit.position.distanceTo(o), ownVisible: s.markerOwn.visible, hitVisible: s.markerHit.visible };
    });
    expect(d.ownVisible && d.hitVisible).toBe(true);
    expect(d.hit).toBeLessThanOrEqual(d.own + 0.005);
    expect(errors).toEqual([]);
  });
});

describe('S3 Präzision: One-Euro-Filter im echten Frame-Loop', () => {
  it('reduziert den Treffer-Jitter bei ruhig gehaltenem, verrauschtem Controller', async () => {
    const { page, errors } = await openSpike(env, 's3');
    await frames(page, 5);
    await aimController(page, 'right', [0, 1.4, -0.7], [0, 1.4, -0.8]);
    await frames(page, 5);
    await page.evaluate(() => (window as any).__iwer.device.controllers.right.updateButtonValue('squeeze', 1));
    await page.evaluate(() => new Promise<void>((res) => {
      const s = (window as any).__kan.app.session as XRSession; const c = (window as any).__iwer.device.controllers.right;
      let seed = 12345; const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296 - 0.5; };
      let i = 0;
      const f = () => {
        // ±0,5 mm Positionsrauschen + minimales Winkelrauschen um die Zielrichtung
        c.position.set(rnd() * 0.001, 1.4 + rnd() * 0.001, -0.7 + rnd() * 0.001);
        c.quaternion.set(rnd() * 0.002, rnd() * 0.002, 0, 1);
        if (++i > 120) res(); else s.requestAnimationFrame(f);
      };
      s.requestAnimationFrame(f);
    }));
    await page.evaluate(() => (window as any).__iwer.device.controllers.right.updateButtonValue('squeeze', 0));
    await frames(page, 5);
    const log = await logText(page);
    const m = log.match(/ERGEBNIS Jitter n=(\d+) @(\d+)cm: Treffer roh σ=([\d.]+) mm, gefiltert σ=([\d.]+) mm/);
    expect(m, 'keine Jitter-Auswertung im Log:\n' + log).toBeTruthy();
    const raw = parseFloat(m![3]), fil = parseFloat(m![4]);
    expect(raw).toBeGreaterThan(0.3);
    // Der Filter ist zeitbasiert: Mit Software-GL (CI, wenige fps) glättet er schwächer als bei 72 Hz.
    // Die 72-Hz-Wirkung prüft der Unit-Test (oneEuro.test.ts); hier nur: deutlich besser als roh.
    expect(fil).toBeLessThan(raw * 0.85);
    expect(errors).toEqual([]);
  });
});

describe('S4 Anchors', () => {
  it('erzeugt einen Anchor, persistiert ihn und trackt ihn', async () => {
    const { page, errors } = await openSpike(env, 's4');
    await frames(page, 5);
    await aimController(page, 'right', [0.3, 1.2, -0.5], [0.3, 1.2, -1.5]);
    await frames(page, 3);
    await trigger(page, 'right', 1);
    await frames(page, 3);
    await trigger(page, 'right', 0);
    await frames(page, 20);
    const log = await logText(page);
    expect(log).toMatch(/Anchor erzeugt/);
    expect(log).toMatch(/Anchors: 1 angelegt, 1 getrackt/);
    expect(log).toMatch(/ERGEBNIS S4: persistiert/);
    expect(errors).toEqual([]);
  });

  it('restauriert den Anchor nach Session-Ende und Neustart (Emulator-Verhalten)', async () => {
    const { page, errors } = await openSpike(env, 's4');
    await frames(page, 5);
    await aimController(page, 'right', [0.3, 1.2, -0.5], [0.3, 1.2, -1.5]);
    await frames(page, 3);
    await trigger(page, 'right', 1);
    await frames(page, 3);
    await trigger(page, 'right', 0);
    await frames(page, 15);
    expect(await logText(page)).toMatch(/ERGEBNIS S4: persistiert/);

    await page.evaluate(() => (window as any).__kan.app.session.end());
    await page.waitForFunction(() => !(window as any).__kan.app.session);
    await page.evaluate(() => { for (const m of (window as any).__kan.spike.anchors.values()) m.visible = false; (window as any).__kan.spike.anchors.clear(); });
    await page.click('#btns button:has-text("AR")');
    await page.waitForFunction(() => !!(window as any).__kan.app.session);
    await frames(page, 20);
    const log = await logText(page);
    expect(log).toMatch(/ERGEBNIS S4: Anchor restauriert/);
    expect(errors).toEqual([]);
  });
});
