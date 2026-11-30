import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { aimController, frames, openDesktop, startEnv, stopEnv, trigger, type Env } from './helpers';
import { ctl, grab, moveTo, near, setup, slotWorld, type V } from './shelfHelpers';

let env: Env; let page: Page;
beforeAll(async () => { env = await startEnv(); page = (await openDesktop(env, 's2')).page; });
afterAll(async () => { await stopEnv(env); });

/**
 * Klangerzeugung: offline gerendert (OfflineAudioContext) und gemessen. Keine Hörprobe nötig:
 * Pegel, Spektralschwerpunkt, Zeitverlauf und Abklingen sind prüfbar.
 */
function dsp<T>(body: string, args: unknown = {}): Promise<T> {
  return page.evaluate(async ({ body, args }) => {
    const k = (window as any).__kan; const S = k.sfx; const SR = 44100;
    const rms = (x: Float32Array, a = 0, b = x.length) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, b - a)); };
    const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    const fft = (re: Float32Array, im: Float32Array) => {                      // iterative Radix-2
      const n = re.length;
      for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
      for (let len = 2; len <= n; len <<= 1) { const ang = (-2 * Math.PI) / len; const wr = Math.cos(ang), wi = Math.sin(ang);
        for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let j = 0; j < len / 2; j++) { const a = i + j, b = a + len / 2; const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr; re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } } }
    };
    const spectrum = (x: Float32Array, start = 0, n = 16384) => { const re = new Float32Array(n), im = new Float32Array(n);
      for (let i = 0; i < n; i++) re[i] = (x[start + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n)); fft(re, im);
      const mag = new Float32Array(n / 2); for (let i = 0; i < n / 2; i++) mag[i] = Math.hypot(re[i], im[i]); return mag; };
    const centroid = (x: Float32Array, start = 0, n = 16384) => { const m = spectrum(x, start, n); let a = 0, b = 0; for (let i = 1; i < m.length; i++) { a += i * (SR / n) * m[i]; b += m[i]; } return b > 0 ? a / b : 0; };
    const bandEnergy = (x: Float32Array, f: number, start = 0, n = 16384) => { const m = spectrum(x, start, n); const i = Math.round(f / (SR / n)); let s = 0; for (let j = i - 2; j <= i + 2; j++) s += m[j] * m[j]; return s; };
    const lowShare = (x: Float32Array, f = 300, n = 16384) => { const m = spectrum(x, 0, n); const k = Math.round(f / (SR / n)); let lo = 0, all = 0; for (let i = 1; i < m.length; i++) { const e = m[i] * m[i]; all += e; if (i < k) lo += e; } return all > 0 ? lo / all : 0; };
    const windowRms = (x: Float32Array, win: number) => { const out: number[] = []; for (let i = 0; i + win <= x.length; i += win) out.push(rms(x, i, i + win)); return out; };
    const fn = new Function('ctx', 'args', `return (async () => { ${body} })();`);
    return fn({ S, SR, rms, peak, centroid, bandEnergy, windowRms, lowShare }, args);
  }, { body, args });
}

describe('Klangerzeugung (offline gerendert)', () => {
  const NAMES = ['pin', 'slap', 'reject', 'chime', 'tick', 'capClick', 'grab', 'shelfReturn', 'bin', 'thud', 'crumple'];

  it('jeder Einzelklang: hörbar, nicht übersteuert, endet innerhalb einer Sekunde, ohne Gleichanteil', async () => {
    const r = await dsp<any>(`
      const out = {};
      for (const n of ${JSON.stringify(NAMES)}) {
        const x = await ctx.S.renderOneShot(n, {}, 1.2);
        const p = ctx.peak(x); let dc = 0; for (const v of x) dc += v; dc /= x.length;
        out[n] = { peak: p, tail: ctx.rms(x, Math.floor(1.0 * ctx.SR)), finite: x.every((v) => Number.isFinite(v)), dc: Math.abs(dc) };
      }
      return out;
    `);
    for (const n of NAMES) {
      expect(r[n].finite, n).toBe(true);
      expect(r[n].peak, `${n} zu leise`).toBeGreaterThan(0.03);
      expect(r[n].peak, `${n} übersteuert`).toBeLessThanOrEqual(1);
      expect(r[n].tail, `${n} klingt zu lange`).toBeLessThan(0.002);
      expect(r[n].dc, n).toBeLessThan(0.01);
    }
  });

  it('Klatschen der Klebestreifen: Schlag am Anfang, schnell abgeklungen; Klick sehr kurz', async () => {
    const r = await dsp<any>(`
      const sl = await ctx.S.renderOneShot('slap', {}, 0.6), ck = await ctx.S.renderOneShot('capClick', {}, 0.6);
      const t0 = Math.floor(0.02 * ctx.SR);
      const first = ctx.rms(sl, t0, t0 + Math.floor(0.05 * ctx.SR)), later = ctx.rms(sl, t0 + Math.floor(0.15 * ctx.SR), t0 + Math.floor(0.25 * ctx.SR));
      const peakAt = sl.reduce((bi, v, i) => Math.abs(v) > Math.abs(sl[bi]) ? i : bi, 0) / ctx.SR;
      let total = 0, early = 0; for (let i = 0; i < ck.length; i++) { const e = ck[i] * ck[i]; total += e; if (i < (0.02 + 0.06) * ctx.SR) early += e; }
      return { first, later, peakAt, clickEarly: early / total };
    `);
    expect(r.peakAt).toBeLessThan(0.02 + 0.03);                     // Maximum direkt nach dem Einsatz
    expect(r.later).toBeLessThan(r.first * 0.1);                     // dann schnell weg
    expect(r.clickEarly).toBeGreaterThan(0.95);                      // Klick: fast alle Energie in 60 ms
  });

  it('Klangfarbe: Thud tief, Klick hell, Chime hat zwei Töne (880 und 1318 Hz), Tonhöhenvariation wirkt', async () => {
    const r = await dsp<any>(`
      const c = {};
      for (const n of ['thud', 'grab', 'tick', 'capClick']) { const x = await ctx.S.renderOneShot(n, {}, 0.5); c[n] = { centroid: ctx.centroid(x, 0, 16384), low: ctx.lowShare(x, 300) }; }
      const ch = await ctx.S.renderOneShot('chime', {}, 1.0);
      const e880 = ctx.bandEnergy(ch, 880, 0), e1318 = ctx.bandEnergy(ch, 1318, 0), e1050 = ctx.bandEnergy(ch, 1050, 0);
      const lo = ctx.centroid(await ctx.S.renderOneShot('capClick', { rate: 0.8 }, 0.5)), hi = ctx.centroid(await ctx.S.renderOneShot('capClick', { rate: 1.25 }, 0.5));
      return { c, e880, e1318, e1050, lo, hi };
    `);
    // Tief = Energieanteil unter 300 Hz (der Rauschanteil verschiebt den Spektralschwerpunkt, deshalb nicht danach sortieren)
    expect(r.c.thud.low).toBeGreaterThan(r.c.grab.low);
    expect(r.c.grab.low).toBeGreaterThan(r.c.tick.low);
    expect(r.c.thud.low).toBeGreaterThan(0.5);
    expect(r.c.capClick.low).toBeLessThan(0.1);
    expect(r.c.capClick.centroid).toBeGreaterThan(r.c.thud.centroid * 2);                // Klick ist deutlich heller als der Aufprall
    expect(r.e880).toBeGreaterThan(r.e1050 * 5); expect(r.e1318).toBeGreaterThan(r.e1050 * 5);
    expect(r.hi).toBeGreaterThan(r.lo);
  });

  const SND = { skinny: { freq: 5200, q: 1.4, gain: 0.5 }, standard: { freq: 3600, q: 0.9, gain: 0.7 }, fat: { freq: 2200, q: 0.6, gain: 1.0 } };

  it('Zischen: Pegel wächst mit dem Trigger-Druck, bei 0 ist es still', async () => {
    const r = await dsp<any>(`
      const v = (level) => ({ level, ...${JSON.stringify(SND.standard)}, sputter: 0, air: false });
      const out = [];
      for (const l of [0, 0.2, 0.5, 1]) out.push(ctx.rms(await ctx.S.renderSpray(v(l), 1.0), ctx.SR * 0.3));
      return out;
    `);
    expect(r[0]).toBeLessThan(1e-4);
    expect(r[1]).toBeGreaterThan(0.005);
    expect(r[2]).toBeGreaterThan(r[1] * 1.8);
    expect(r[3]).toBeGreaterThan(r[2] * 1.5);
    expect(r[3]).toBeLessThan(0.8);
  });

  it('Zischen: dünne Köpfe hell und leise, dicke tief und laut', async () => {
    const r = await dsp<any>(`
      const out = {};
      for (const [n, s] of Object.entries(${JSON.stringify(SND)})) { const x = await ctx.S.renderSpray({ level: 0.8, ...s, sputter: 0, air: false }, 1.0); out[n] = { c: ctx.centroid(x, 20000), r: ctx.rms(x, ctx.SR * 0.3) }; }
      return out;
    `);
    expect(r.skinny.c).toBeGreaterThan(r.standard.c);
    expect(r.standard.c).toBeGreaterThan(r.fat.c);
    expect(r.fat.r).toBeGreaterThan(r.standard.r);
    expect(r.standard.r).toBeGreaterThan(r.skinny.r);
  });

  it('leere Dose (nur Treibgas): leiser und luftiger als mit Farbe', async () => {
    const r = await dsp<any>(`
      const base = { level: 0.8, ...${JSON.stringify(SND.standard)}, sputter: 0 };
      const full = await ctx.S.renderSpray({ ...base, air: false }, 1.0), air = await ctx.S.renderSpray({ ...base, air: true }, 1.0);
      return { rf: ctx.rms(full, ctx.SR * 0.3), ra: ctx.rms(air, ctx.SR * 0.3), cf: ctx.centroid(full, 20000), ca: ctx.centroid(air, 20000) };
    `);
    expect(r.ra).toBeLessThan(r.rf * 0.6);
    expect(r.ca).toBeGreaterThan(r.cf);
  });

  it('Spucken (ungeschüttelt, wenig Druck): Pegel springt, ohne Spucken ist er ruhig', async () => {
    const r = await dsp<any>(`
      const v = (sp) => ({ level: 0.8, ...${JSON.stringify(SND.standard)}, sputter: sp, air: false });
      const cv = (x) => { const w = ctx.windowRms(x.slice(ctx.SR * 0.3), Math.floor(ctx.SR * 0.025)); const m = w.reduce((a, b) => a + b, 0) / w.length; const s = Math.sqrt(w.reduce((a, b) => a + (b - m) ** 2, 0) / w.length); return s / m; };
      return { calm: cv(await ctx.S.renderSpray(v(0), 2.0)), rough: cv(await ctx.S.renderSpray(v(0.8), 2.0)) };
    `);
    expect(r.calm).toBeLessThan(0.15);
    expect(r.rough).toBeGreaterThan(r.calm * 3);
    expect(r.rough).toBeGreaterThan(0.25);
  });

  it('Rasseln: mehr Aufschläge bei stärkerem Schütteln, still ohne Schütteln, leere Dose heller, deterministisch', async () => {
    const r = await dsp<any>(`
      const count = (x) => ctx.windowRms(x, Math.floor(ctx.SR * 0.01)).filter((v) => v > 0.01).length;
      const full = (i) => ctx.S.renderRattle({ intensity: i, fill: 1 }, 1.0);
      const a = await full(1), b = await full(0.3), z = await full(0);
      const empty = await ctx.S.renderRattle({ intensity: 1, fill: 0 }, 1.0);
      const a2 = await ctx.S.renderRattle({ intensity: 1, fill: 1 }, 1.0, 5), a3 = await ctx.S.renderRattle({ intensity: 1, fill: 1 }, 1.0, 6);
      return { cA: count(a), cB: count(b), silent: ctx.rms(z), cFull: ctx.centroid(a, 0, 32768), cEmpty: ctx.centroid(empty, 0, 32768), same: a.every((v, i) => Math.abs(v - a2[i]) < 1e-6), differs: a.some((v, i) => Math.abs(v - a3[i]) > 1e-3) };
    `);
    expect(r.cA).toBeGreaterThan(r.cB * 2);
    expect(r.silent).toBe(0);
    expect(r.cEmpty).toBeGreaterThan(r.cFull + 400);
    expect(r.same).toBe(true);
    expect(r.differs).toBe(true);
  });

  it('Gesamtlautstärke skaliert linear, Stummschaltung ist still', async () => {
    const r = await dsp<any>(`
      const full = await ctx.S.renderOneShot('thud', { volume: 1 }, 0.6), half = await ctx.S.renderOneShot('thud', { volume: 0.5 }, 0.6), mute = await ctx.S.renderOneShot('thud', { muted: true }, 0.6);
      return { ratio: ctx.rms(half) / ctx.rms(full), mute: ctx.peak(mute) };
    `);
    expect(Math.abs(r.ratio - 0.5)).toBeLessThan(0.08);
    expect(r.mute).toBeLessThan(1e-6);
  });
});

describe('Ton-Ereignisse in den Spikes (aufgezeichnet)', () => {
  const rec = (page: Page) => page.evaluate(() => { const k = (window as any).__kan; k.app.sfx = new k.sfx.RecordingSfx(); });
  const onces = (page: Page, name?: string) => page.evaluate((n) => ((window as any).__kan.app.sfx.onces(n) as any[]).map((c) => ({ name: c.name as string, pos: c.pos as V | undefined, delay: c.opts?.delay as number | undefined, rate: c.opts?.rate as number | undefined })), name);
  const clear = (page: Page) => page.evaluate(() => (window as any).__kan.app.sfx.clear());
  const sprays = (page: Page, key = 'right') => page.evaluate((k) => ((window as any).__kan.app.sfx.sprayCalls(k) as any[]).map((c) => c.v), key);
  const press = async (page: Page, kind: 'trigger' | 'squeeze', hand: 'left' | 'right' = 'right') => { await ctl(page, hand, 'updateButtonValue', kind, 1); await frames(page, 3); await ctl(page, hand, 'updateButtonValue', kind, 0); await frames(page, 3); };

  it('Platzieren: Pin-Ton am Punkt A, vier Klatscher an den Ecken (je 60 ms versetzt), Ablehnung bei Fenster', async () => {
    const { page } = await setup(env, 'm4', rec);                          // Poster hängt, Aufzeichnung lief von Anfang an
    const pin = await onces(page, 'pin'), slaps = await onces(page, 'slap');
    expect(pin).toHaveLength(1);
    near(pin[0].pos![0], -0.5, 0.02); near(pin[0].pos![1], 1.8, 0.02); near(pin[0].pos![2], -4.5, 0.02);
    expect(slaps).toHaveLength(4);
    near(slaps[1].delay! - slaps[0].delay!, 0.06, 1e-6); near(slaps[3].delay! - slaps[0].delay!, 0.18, 1e-6);
    expect(slaps.map((s) => s.rate)).toEqual([...slaps.map((s) => s.rate)].sort((a, b) => a! - b!));    // Tonhöhe steigt leicht
    const xs = slaps.map((s) => s.pos![0]), ys = slaps.map((s) => s.pos![1]);
    near(Math.min(...xs), -0.5, 0.02); near(Math.max(...xs), 0.5, 0.02); near(Math.min(...ys), 1.0, 0.02); near(Math.max(...ys), 1.8, 0.02);
    // Fenster ablehnen: neues Poster nötig (hier: Poster entfernen mit B, dann auf das Fenster zielen)
    await press(page, 'trigger', 'right');                                   // (Trigger ohne Wirkung auf dem Poster, nur Sicherheit)
    await ctl(page, 'right', 'updateButtonValue', 'b-button', 1); await frames(page, 3); await ctl(page, 'right', 'updateButtonValue', 'b-button', 0); await frames(page, 3);
    await page.waitForFunction(() => !(window as any).__kan.spike.poster, null, { timeout: 20000 });      // zerknüllen dauert 0,5 s (Animation), nicht an Frames koppeln
    await clear(page);
    await aimController(page, 'right', [0, 1.4, 0], [-3, 1.6, -2.6]); await frames(page, 3);
    await press(page, 'trigger');
    expect((await onces(page, 'reject')).length).toBe(1);
  });

  it('Regal: Greifen, Einrasten, Eimer, Aufprall am Boden', async () => {
    const { page } = await setup(env, 'm4', rec);
    await clear(page);
    await grab(page, 'right', 'can-red');
    const g = await onces(page, 'grab'); const red = await slotWorld(page, 'can-red');
    expect(g).toHaveLength(1); near(g[0].pos![0], red[0], 0.01); near(g[0].pos![1], red[1], 0.01);
    await moveTo(page, 'right', red); await ctl(page, 'right', 'updateButtonValue', 'squeeze', 0); await frames(page, 3);
    expect(await onces(page, 'shelfReturn')).toHaveLength(1);
    await grab(page, 'right', 'can-blue');
    const bin = await page.evaluate(() => { const s = (window as any).__kan.spike; return s.view.toWorld(s.shelf.binPos) as V; });
    await moveTo(page, 'right', bin); await ctl(page, 'right', 'updateButtonValue', 'squeeze', 0); await frames(page, 3);
    expect(await onces(page, 'bin')).toHaveLength(1);
    await grab(page, 'right', 'can-green');
    await moveTo(page, 'right', [0, 1.5, -2]); await ctl(page, 'right', 'updateButtonValue', 'squeeze', 0); await frames(page, 3);
    // (Ob der Aufprall nach genau 3 Frames schon passiert ist, hängt von der Runner-Last ab: nur Ort und Einmaligkeit prüfen)
    await page.waitForFunction(() => (window as any).__kan.app.sfx.onces('thud').length === 1, null, { timeout: 20000 });
    const thud = (await onces(page, 'thud'))[0];
    near(thud.pos![1], 0.08, 0.02);                                         // am Boden
    await frames(page, 15);
    expect((await onces(page, 'thud')).length).toBe(1);                      // nur einmal
  });

  it('Köpfe: Greifen und Schnellwechsel ticken, Aufstecken klickt am Kopf', async () => {
    const { page } = await setup(env, 'm4', rec);
    await grab(page, 'right', 'can-red');
    await moveTo(page, 'right', [0.3, 1.2, -3.8], [0.3, 1.2, -4.5]);
    await clear(page);
    await ctl(page, 'right', 'updateAxes', 'thumbstick', 1, 0); await frames(page, 3); await ctl(page, 'right', 'updateAxes', 'thumbstick', 0, 0); await frames(page, 3);
    expect((await onces(page, 'tick')).length).toBe(1);
    const fan = await page.evaluate(() => { const s = (window as any).__kan.spike; return s.view.toWorld(s.shelf.capSlots.find((c: any) => c.id === 'cap-fan').pos) as V; });
    await clear(page);
    await moveTo(page, 'left', fan); await ctl(page, 'left', 'updateButtonValue', 'squeeze', 1); await frames(page, 3);
    expect((await onces(page, 'tick')).length).toBe(1);                      // Kopf gegriffen
    for (let i = 0; i < 4; i++) {
      const done = await page.evaluate(() => {
        const s = (window as any).__kan.spike; const hc = s.heldCap.left; if (!hc) return true;
        const h = s.held.right; const q = h.mesh.quaternion; const x = q.x, y = q.y, z = q.z, w = q.w;
        const up = [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)];
        const t = [h.pos.x + up[0] * 0.082, h.pos.y + up[1] * 0.082, h.pos.z + up[2] * 0.082]; const c = (window as any).__iwer.device.controllers.left;
        c.position.set(c.position.x + t[0] - hc.pos.x, c.position.y + t[1] - hc.pos.y, c.position.z + t[2] - hc.pos.z); return false;
      });
      if (done) break; await frames(page, 2);
    }
    await frames(page, 6);
    const click = await onces(page, 'capClick');
    expect(click).toHaveLength(1);
    expect(click[0].pos![1]).toBeGreaterThan(1.0);
  });

  it('Zischen: Klang folgt dem Kopf, Pegel dem Trigger, aus beim Loslassen; leer = luftig, ungeschüttelt = spuckt', async () => {
    const { page } = await setup(env, 'm4', rec);
    await grab(page, 'right', 'can-red');
    await page.evaluate(() => { (window as any).__kan.spike.held.right.can.shaken = 1; });
    await moveTo(page, 'right', [0, 1.4, -4.2]);
    await ctl(page, 'right', 'updateButtonValue', 'squeeze', 1);
    await clear(page);
    await trigger(page, 'right', 0.6); await frames(page, 4);
    let v = (await sprays(page)).filter(Boolean).pop();
    expect(v.level).toBeGreaterThan(0.3); expect(v.level).toBeLessThanOrEqual(0.7);
    expect([v.freq, v.q, v.gain]).toEqual([3600, 0.9, 0.7]);               // Standard-Kopf
    expect(v.air).toBe(false); expect(v.sputter).toBe(0);
    near(v.pos[2], -4.2, 0.02);                                              // an der Düse
    // anderer Kopf: Fat
    await trigger(page, 'right', 0); await frames(page, 2);
    await ctl(page, 'right', 'updateAxes', 'thumbstick', 1, 0); await frames(page, 3); await ctl(page, 'right', 'updateAxes', 'thumbstick', 0, 0); await frames(page, 3);
    await clear(page); await trigger(page, 'right', 1); await frames(page, 4);
    v = (await sprays(page)).filter(Boolean).pop();
    expect([v.freq, v.q, v.gain]).toEqual([2200, 0.6, 1]);
    expect(v.level).toBeGreaterThan(0.8);
    // Trigger los: Stimme aus
    await clear(page); await trigger(page, 'right', 0); await frames(page, 3);
    expect((await sprays(page)).pop()).toBeNull();
    // ungeschüttelt: spuckt
    await page.evaluate(() => { (window as any).__kan.spike.held.right.can.shaken = 0; });
    await clear(page); await trigger(page, 'right', 1); await frames(page, 3);
    v = (await sprays(page)).filter(Boolean).pop(); expect(v.sputter).toBeGreaterThan(0.5); expect(v.air).toBe(false);
    // leer: nur Gas
    await page.evaluate(() => { const c = (window as any).__kan.spike.held.right.can; c.volumeMl = 0.2; c.shaken = 1; });
    await frames(page, 8);
    await clear(page); await frames(page, 3);
    v = (await sprays(page)).filter(Boolean).pop(); expect(v.air).toBe(true); expect(v.sputter).toBe(0); expect(v.level).toBeGreaterThan(0.8);
    // Dose loslassen: Stimme aus
    await trigger(page, 'right', 0);
    await clear(page); await ctl(page, 'right', 'updateButtonValue', 'squeeze', 0); await frames(page, 3);
    expect((await sprays(page)).pop()).toBeNull();
  });

  it('Rasseln: Stimme mit Intensität und Füllstand beim Schütteln, aus in Ruhe und nach dem Loslassen', async () => {
    const { page } = await setup(env, 'm4', rec);
    await grab(page, 'right', 'can-purple');
    const start = await slotWorld(page, 'can-purple');
    await page.evaluate(() => { (window as any).__kan.spike.fixedShakeDt = 1 / 72; });
    await clear(page);
    await page.evaluate((s) => new Promise<void>((res) => {
      const sess = (window as any).__kan.app.session as XRSession; const c = (window as any).__iwer.device.controllers.right; let i = 0;
      const f = () => { c.position.set(s[0], s[1] + 0.04 * Math.sin((2 * Math.PI * 5 * i) / 72), s[2]); if (++i > 60) res(); else sess.requestAnimationFrame(f); };
      sess.requestAnimationFrame(f);
    }), start);
    const calls = await page.evaluate(() => ((window as any).__kan.app.sfx.rattleCalls('right') as any[]).map((c) => c.v));
    const active = calls.filter(Boolean);
    expect(active.length).toBeGreaterThan(10);
    expect(Math.max(...active.map((a: any) => a.intensity))).toBeGreaterThan(0.5);
    expect(active.every((a: any) => a.fill === 1)).toBe(true);              // volle Dose
    // ruhig: Stimme aus. Das Erkennungsfenster (9 Frames) muss erst durchlaufen, deshalb erst abwarten und dann erneut aufzeichnen.
    await frames(page, 14); await clear(page); await frames(page, 12);
    expect((await page.evaluate(() => ((window as any).__kan.app.sfx.rattleCalls('right') as any[]).map((c) => c.v))).filter(Boolean)).toHaveLength(0);
    // Dose loslassen beendet die Stimme sicher (Aufruf mit null)
    await clear(page); await ctl(page, 'right', 'updateButtonValue', 'squeeze', 0); await frames(page, 3);
    expect((await page.evaluate(() => ((window as any).__kan.app.sfx.rattleCalls('right') as any[]).map((c) => c.v))).pop()).toBeNull();
  });

  it('Hörerposition wird jedes Frame gesetzt; Taste M schaltet am Desktop stumm', async () => {
    const { page } = await setup(env, 'm4', rec);
    await clear(page); await frames(page, 6);
    expect(await page.evaluate(() => ((window as any).__kan.app.sfx.calls as any[]).filter((c) => c.type === 'listener').length)).toBeGreaterThanOrEqual(5);
    const d = (await openDesktop(env, 'm1')).page;
    await d.keyboard.press('m');
    expect(await d.evaluate(() => (window as any).__kan.app.sfx.muted)).toBe(true);
    await d.keyboard.press('m');
    expect(await d.evaluate(() => (window as any).__kan.app.sfx.muted)).toBe(false);
  });
});
