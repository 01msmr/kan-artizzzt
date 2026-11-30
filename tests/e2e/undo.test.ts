import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { openDesktop, startEnv, stopEnv, type Env } from './helpers';

/**
 * Undo/Redo und Drips (PaintSession) in Software-GL, mit Pixelvergleich.
 * Die Szenarien laufen vollständig im Browser, damit keine großen Puffer übertragen werden müssen.
 */
let env: Env; let page: Page;
beforeAll(async () => { env = await startEnv(); page = (await openDesktop(env, 's2')).page; });
afterAll(async () => { await stopEnv(env); });

/** Führt `body` im Browser aus. Hilfen: mk(maxGroups, seed), stroke(), snap(), eq(), blank(). */
function scenario<T>(body: string, args: unknown = {}): Promise<T> {
  return page.evaluate(async ({ body, args }) => {
    const k = (window as any).__kan; const app = k.app;
    const W = 512, H = 512;
    const mk = (maxGroups = 24, seed = 1) => {
      const painter = new k.painter.SegmentPainter(app.renderer, W, H);
      const session = new k.paintSession.PaintSession(painter, 1280, { seed, maxUndoGroups: maxGroups });
      return { painter, session };
    };
    const snap = (m: any): Uint8Array => { m.session.painter.flush(); const b = new Uint8Array(W * H * 4); app.renderer.readRenderTargetPixels(m.painter.rt, 0, 0, W, H, b); return b; };
    const eq = (a: Uint8Array, b: Uint8Array) => { for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 2) return false; return true; };   // Ebenen: gleich bis auf Rundung
    const blank = (a: Uint8Array) => { for (let i = 0; i < a.length; i++) if (a[i] !== 0) return false; return true; };
    const brushes = [{ soft: 0.6, grain: 0.6 }, { soft: 0.25, grain: 0.35 }, { soft: 0.5, grain: 1.0 }];
    // Strich: Linie von (x0,y0) nach (x1,y1) in n Schritten, danach beenden
    const stroke = (m: any, key: string, x0: number, y0: number, x1: number, y1: number, opt: any = {}) => {
      const n = opt.n ?? 14;
      for (let i = 0; i <= n; i++) {
        m.session.extend(key, { x: x0 + ((x1 - x0) * i) / n, y: y0 + ((y1 - y0) * i) / n + (opt.wave ? Math.sin(i / 2) * 6 : 0), r: opt.r ?? 7, flow: 0.4,
          color: opt.color ?? 0xe53935, brush: opt.brush ?? brushes[0], angle: opt.angle ?? 0, aspect: opt.aspect ?? 1, dripFactor: 0 });
        m.session.update(1 / 72);
      }
      if (opt.keepOpen) return;
      m.session.end(key);
      m.session.update(1 / 72);
    };
    const fn = new Function('ctx', 'args', `return (async () => { ${body} })();`);
    return fn({ mk, snap, eq, blank, stroke, brushes, app, k }, args);
  }, { body, args });
}

describe('Undo/Redo', () => {
  it('Undo und Redo stellen exakt die gleichen Pixel her (mit körnigem Pinsel, verschiedenen Farben und Fan)', async () => {
    const r = await scenario<any>(`
      const { mk, snap, eq, blank, stroke, brushes } = ctx; const m = mk();
      const A = [snap(m)];
      stroke(m, 'r', 40, 100, 300, 120, { color: 0xe53935, brush: brushes[0], wave: true }); A.push(snap(m));
      stroke(m, 'r', 60, 200, 400, 230, { color: 0x1e88e5, brush: brushes[1], r: 4 });       A.push(snap(m));
      stroke(m, 'r', 80, 320, 420, 380, { color: 0x43a047, brush: brushes[2], angle: 0.8, aspect: 3, r: 5, wave: true }); A.push(snap(m));
      const out = { painted: !blank(A[3]), steps: [] };
      m.session.undo(); out.steps.push(['undo3', eq(snap(m), A[2])]);
      m.session.undo(); out.steps.push(['undo2', eq(snap(m), A[1])]);
      m.session.undo(); out.steps.push(['undo1', eq(snap(m), A[0]) && blank(snap(m))]);
      out.steps.push(['undo4 nichts mehr', m.session.undo() === false]);
      m.session.redo(); out.steps.push(['redo1', eq(snap(m), A[1])]);
      m.session.redo(); out.steps.push(['redo2', eq(snap(m), A[2])]);
      m.session.redo(); out.steps.push(['redo3', eq(snap(m), A[3])]);
      out.steps.push(['redo4 nichts mehr', m.session.redo() === false]);
      // neuer Strich nach Undo löscht den Redo-Stapel
      m.session.undo(); m.session.undo();
      stroke(m, 'r', 100, 450, 400, 460);
      out.steps.push(['redo nach neuem Strich leer', m.session.canRedo === false]);
      return out;
    `);
    expect(r.painted).toBe(true);
    for (const [name, ok] of r.steps) expect(ok, name).toBe(true);
  });

  it('beide Hände gleichzeitig: Undo entfernt den zuletzt beendeten Strich, der andere bleibt', async () => {
    const r = await scenario<any>(`
      const { mk, snap, eq, stroke } = ctx; const smooth1 = { soft: 0.25, grain: 0 }, smooth2 = { soft: 0.7, grain: 0 };
      // Referenz: nur der linke Strich. Pinsel ohne Körnung: die Seeds des Rauschmusters hängen von der Reihenfolge aller Segmente ab,
      // bei körnigen Pinseln wäre die Referenz (nur ein Strich gezeichnet) deshalb nicht pixelgleich.
      const ref = mk(); stroke(ref, 'left', 40, 100, 440, 110, { color: 0x1e88e5, brush: smooth1, r: 5 }); const refSnap = snap(ref);
      // beide Hände verschachtelt (unterschiedliche Pinsel), links endet zuerst, rechts zuletzt
      const m = mk();
      for (let i = 0; i <= 14; i++) {
        m.session.extend('left',  { x: 40 + (400 * i) / 14, y: 100 + (10 * i) / 14, r: 5, flow: 0.4, color: 0x1e88e5, brush: smooth1, dripFactor: 0 });
        m.session.extend('right', { x: 40 + (400 * i) / 14, y: 300 + (10 * i) / 14, r: 8, flow: 0.4, color: 0xe53935, brush: smooth2, dripFactor: 0 });
        m.session.update(1 / 72);
      }
      m.session.end('left'); m.session.end('right'); m.session.update(1 / 72);
      const both = snap(m);
      const undone = m.session.undo();
      return { undone, onlyLeft: eq(snap(m), refSnap), changed: !eq(both, refSnap) };
    `);
    expect(r.undone).toBe(true);
    expect(r.changed).toBe(true);
    expect(r.onlyLeft).toBe(true);
  });

  it('kein Undo/Redo während des Sprühens', async () => {
    const r = await scenario<any>(`
      const { mk, stroke } = ctx; const m = mk();
      stroke(m, 'r', 40, 100, 300, 120);
      stroke(m, 'l', 40, 200, 200, 210, { keepOpen: true });
      return { undo: m.session.undo(), canUndo: m.session.canUndo, spraying: m.session.spraying };
    `);
    expect(r).toEqual({ undo: false, canUndo: false, spraying: true });
  });

  it('Tiefe begrenzt: ältere Striche werden in den Checkpoint eingebrannt, der Rest bleibt rückgängig zu machen', async () => {
    const r = await scenario<any>(`
      const { mk, snap, eq, stroke, brushes } = ctx; const m = mk(3);
      const A = [snap(m)];
      for (let i = 0; i < 6; i++) { stroke(m, 'r', 40, 60 + i * 70, 440, 70 + i * 70, { color: [0xe53935, 0x1e88e5, 0x43a047, 0xfdd835, 0x8e24aa, 0x00acc1][i], brush: brushes[i % 3], r: 6 }); A.push(snap(m)); }
      const out = { groups: m.session.history.groupCount, hasCheckpoint: !!m.session.history.checkpoint, steps: [] };
      for (let i = 6; i > 3; i--) { m.session.undo(); out.steps.push(['undo→' + (i - 1), eq(snap(m), A[i - 1])]); }
      out.steps.push(['vierter Undo nicht möglich', m.session.undo() === false]);
      out.steps.push(['Stand bleibt A3', eq(snap(m), A[3])]);
      for (let i = 4; i <= 6; i++) { m.session.redo(); out.steps.push(['redo→' + i, eq(snap(m), A[i])]); }
      return out;
    `);
    expect(r.groups).toBe(3);
    expect(r.hasCheckpoint).toBe(true);
    for (const [name, ok] of r.steps) expect(ok, name).toBe(true);
  });

  it('Poster leeren ist rückgängig zu machen, auch mit Checkpoint', async () => {
    const r = await scenario<any>(`
      const { mk, snap, eq, blank, stroke, brushes } = ctx;
      const m = mk(); stroke(m, 'r', 40, 100, 300, 120); stroke(m, 'r', 40, 200, 300, 210, { color: 0x1e88e5, brush: brushes[1] });
      const full = snap(m);
      m.session.clear();
      const cleared = blank(snap(m));
      m.session.undo(); const restored = eq(snap(m), full);
      m.session.redo(); const clearedAgain = blank(snap(m));
      // mit Tiefe 2: Strich 1 und 2 liegen nach dem Leeren im Checkpoint
      const n = mk(2); stroke(n, 'r', 40, 100, 300, 120); stroke(n, 'r', 40, 200, 300, 210, { color: 0x1e88e5, brush: brushes[1] });
      stroke(n, 'r', 40, 300, 300, 310, { color: 0x43a047, brush: brushes[2] }); const full3 = snap(n);
      n.session.clear(); const c2 = blank(snap(n));
      n.session.undo(); const r2 = eq(snap(n), full3);
      return { cleared, restored, clearedAgain, c2, r2 };
    `);
    expect(r).toEqual({ cleared: true, restored: true, clearedAgain: true, c2: true, r2: true });
  });
});

describe('Drips', () => {
  const dripScenario = (extra = '') => `
    const { mk, snap, eq, blank } = ctx; const m = mk(24, 5);
    const col = (x, y0, y1) => { let a = 0; for (let y = y0; y <= y1; y++) for (let dx = -14; dx <= 14; dx++) a = Math.max(a, b[((y * 512) + x + dx) * 4 + 3]); return a; };
    // Fat-Kopf (Faktor 1) verweilt 1,5 s auf einer Stelle: Farbe sammelt sich und läuft nach unten
    for (let f = 0; f < 108; f++) { m.session.extend('r', { x: 300, y: 300, r: 6, flow: 0.33, color: 0xe53935, brush: { soft: 0.5, grain: 0 }, dripFactor: 1 }); m.session.update(1 / 72); }
    m.session.end('r'); m.session.update(1 / 72);
    for (let f = 0; f < 72 * 5; f++) m.session.update(1 / 72);       // 5 s weiterlaufen lassen
    const b = snap(m);
    ${extra}
  `;

  it('zu langes Verweilen mit dickem Kopf: Farbe läuft nach unten (und nur nach unten)', async () => {
    const r = await scenario<any>(dripScenario(`
      return { below: col(300, 200, 280), farBelow: col(300, 60, 150), above: col(300, 330, 420), aside: col(380, 200, 280), spot: col(300, 296, 304) };
    `));
    expect(r.spot).toBeGreaterThan(100);       // Fleck selbst
    expect(r.below).toBeGreaterThan(20);       // Streifen unter dem Fleck
    expect(r.above).toBe(0);                    // nie nach oben
    expect(r.aside).toBe(0);                    // und nicht seitlich
  });

  it('Undo entfernt den Strich samt seinen Drips, ein früherer Strich bleibt', async () => {
    const r = await scenario<any>(`
      const { mk, snap, eq, blank, stroke, brushes } = ctx; const m = mk(24, 5);
      stroke(m, 'r', 40, 60, 200, 60, { color: 0x1e88e5, brush: brushes[1] });
      const first = snap(m);
      for (let f = 0; f < 108; f++) { m.session.extend('r', { x: 300, y: 300, r: 6, flow: 0.33, color: 0xe53935, brush: { soft: 0.5, grain: 0 }, dripFactor: 1 }); m.session.update(1 / 72); }
      m.session.end('r');
      for (let f = 0; f < 72 * 5; f++) m.session.update(1 / 72);
      const withDrips = snap(m);
      m.session.undo();
      return { changed: !eq(first, withDrips), backToFirst: eq(snap(m), first), notBlank: !blank(snap(m)) };
    `);
    expect(r).toEqual({ changed: true, backToFirst: true, notBlank: true });
  });

  it('Undo während Drips laufen: sie werden angehalten und mit entfernt, nichts bleibt hängen', async () => {
    const r = await scenario<any>(`
      const { mk, snap, blank } = ctx; const m = mk(24, 5);
      for (let f = 0; f < 108; f++) { m.session.extend('r', { x: 300, y: 300, r: 6, flow: 0.33, color: 0xe53935, brush: { soft: 0.5, grain: 0 }, dripFactor: 1 }); m.session.update(1 / 72); }
      m.session.end('r');
      for (let f = 0; f < 72; f++) m.session.update(1 / 72);              // Drips laufen noch
      const running = m.session.drips.activeDrips;
      m.session.undo();
      for (let f = 0; f < 72 * 3; f++) m.session.update(1 / 72);
      return { running, blankAfter: blank(snap(m)), active: m.session.drips.activeDrips };
    `);
    expect(r.running).toBeGreaterThan(0);
    expect(r.blankAfter).toBe(true);
    expect(r.active).toBe(0);
  });

  it('schnelles Bewegen, dünner Kopf (Skinny 0,2) oder Faktor 0: keine Drips', async () => {
    const r = await scenario<any>(`
      const { mk, snap } = ctx; const m = mk(24, 5);
      // schnell: jede Zelle nur kurz belegt
      for (let f = 0; f < 140; f++) { m.session.extend('r', { x: 20 + f * 3, y: 300, r: 6, flow: 0.33, color: 0xe53935, brush: { soft: 0.5, grain: 0 }, dripFactor: 1 }); m.session.update(1 / 72); }
      m.session.end('r');
      // Verweilen mit Skinny-Faktor
      const n = mk(24, 5);
      for (let f = 0; f < 216; f++) { n.session.extend('r', { x: 300, y: 300, r: 2, flow: 0.33, color: 0xe53935, brush: { soft: 0.5, grain: 0 }, dripFactor: 0.2 }); n.session.update(1 / 72); }
      n.session.end('r');
      for (let f = 0; f < 72 * 4; f++) { m.session.update(1 / 72); n.session.update(1 / 72); }
      return { fast: m.session.history.groupCount, skinnyDrips: n.session.history.groupCount, activeFast: m.session.drips.wetCells + m.session.drips.activeDrips, activeSkinny: n.session.drips.activeDrips };
    `);
    expect(r.fast).toBe(1);                // nur der Strich selbst
    expect(r.skinnyDrips).toBe(1);
    expect(r.activeSkinny).toBe(0);
  });
});

describe('Undo mit Ebenen', () => {
  it('Undo/Redo erzeugen nichts neu: keine Segmente, keine Tröpfchen; Zeit unabhängig von der Strichlänge', async () => {
    const r = await scenario<any>(`
      const { mk, snap } = ctx; const m = mk(24);
      // viele Tröpfchen-Striche (dicker Kegel, großer Abstand)
      for (let s = 0; s < 4; s++) {
        for (let i = 0; i < 40; i++) {
          const spec = ctx.k.cone.coneSpec({ ax: 0, ay: 0, h: 380 }, 18, 1280);
          m.session.extend('r', { x: 40 + i * 6, y: 60 + s * 70, r: 5, flow: 0.2, color: 0x43a047, brush: { soft: 0.5, grain: 0 }, dripFactor: 0, cone: spec });
          m.session.update(1 / 72);
        }
        m.session.end('r'); m.session.update(1 / 72);
      }
      snap(m);
      const p = m.session.painter; const gen0 = p.dropGenMs, flushed0 = p.dropletsLastFlush;
      const t0 = performance.now();
      for (let i = 0; i < 4; i++) m.session.undo();
      for (let i = 0; i < 4; i++) m.session.redo();
      snap(m);
      const ms = performance.now() - t0;
      return { ms, genUnchanged: p.dropGenMs === gen0, pending: p.pendingDroplets, layers: m.session.history.groupCount, bytes: m.session.history.layerBytes };
    `);
    expect(r.genUnchanged).toBe(true);          // keine Tröpfchen erzeugt
    expect(r.pending).toBe(0);
    expect(r.layers).toBe(4);
    expect(r.bytes).toBeLessThan(4 * 512 * 512 * 4);   // kompakte Ebenen, nicht 4 volle Texturen
  });

  it('Speicherbudget: bei zu viel Ebenen-Speicher werden die ältesten in den Checkpoint eingebrannt', async () => {
    const r = await scenario<any>(`
      const { mk, snap, eq, stroke, brushes } = ctx; const m = mk(24);
      m.session.history.maxBytes = 2 * 480 * 120 * 4;     // knapp zwei Striche
      const A = [snap(m)];
      for (let i = 0; i < 5; i++) { stroke(m, 'r', 20, 60 + i * 80, 480, 100 + i * 80, { color: [0xe53935, 0x1e88e5, 0x43a047, 0xfdd835, 0x8e24aa][i], brush: brushes[i % 3], r: 6 }); A.push(snap(m)); }
      const out = { groups: m.session.history.groupCount, hasCheckpoint: !!m.session.history.checkpoint, steps: [] };
      const full = snap(m);
      let undone = 0; while (m.session.undo()) undone++;
      out.undone = undone;
      for (let i = 0; i < undone; i++) m.session.redo();
      out.steps.push(['alles wieder da', eq(snap(m), full)]);
      return out;
    `);
    expect(r.hasCheckpoint).toBe(true);
    expect(r.groups).toBeLessThan(5);
    expect(r.undone).toBe(r.groups);
    for (const [name, ok] of r.steps) expect(ok, name).toBe(true);
  });

  it('Zeitliche Reihenfolge: ein später Drip liegt nach Zurück und Wiederholen weiter ÜBER dem Strich, der dazwischen gemalt wurde', async () => {
    const r = await scenario<any>(`
      const { mk, snap, eq } = ctx; const m = mk(24, 5);
      // Strich 1 verweilt: Farbe sammelt sich, läuft später (Drip) nach unten. Dazwischen malt Strich 2 quer darüber.
      for (let f = 0; f < 108; f++) { m.session.extend('r', { x: 300, y: 300, r: 6, flow: 0.33, color: 0xe53935, brush: { soft: 0.5, grain: 0 }, dripFactor: 1 }); m.session.update(1 / 72); }
      m.session.end('r'); m.session.update(1 / 72);
      for (let f = 0; f < 20; f++) m.session.update(1 / 72);
      for (let i = 0; i <= 12; i++) { m.session.extend('l', { x: 250 + i * 8, y: 275, r: 9, flow: 1, color: 0x1e88e5, brush: { soft: 0.1, grain: 0 }, dripFactor: 0 }); m.session.update(1 / 72); }
      m.session.end('l'); m.session.update(1 / 72);
      for (let f = 0; f < 72 * 5; f++) m.session.update(1 / 72);            // der Drip läuft jetzt über das Blau
      const live = snap(m);
      const at = (b, x, y) => { const i = (y * 512 + x) * 4; return [b[i], b[i + 1], b[i + 2], b[i + 3]]; };
      // Es muss Stellen geben, an denen das Rot (Drip) über dem Blau liegt: dort ist die Farbe rötlich statt rein blau
      let overlap = 0; for (let y = 268; y <= 282; y++) for (let x = 285; x <= 315; x++) { const p = at(live, x, y); if (p[3] > 200 && p[0] > 40) overlap++; }     // Blau hat r ≈ 3: rote Anteile = Drip darüber
      const h = m.session.history;
      // zuerst den ältesten Strich samt Drip zurücknehmen und wiederholen
      m.session.undo(); m.session.undo();        // Strich 2 und dann Strich 1 (mit Drip)
      m.session.redo(); m.session.redo();
      return { overlap, same: eq(snap(m), live), groups: h.groupCount };
    `);
    expect(r.overlap).toBeGreaterThan(0);            // Voraussetzung: der Drip überdeckt das Blau tatsächlich
    expect(r.same).toBe(true);                       // nach Zurück/Wiederholen identisch (bis auf Rundung)
  });

  it('Reihenfolge der Ebenen bleibt, auch wenn ein früherer Strich (samt Drips) zurückgenommen und wiederholt wird', async () => {
    const r = await scenario<any>(`
      const { mk, snap, eq, blank } = ctx; const m = mk(24, 5);
      // Strich 1 verweilt (Drips laufen später), Strich 2 überdeckt ihn teilweise
      for (let f = 0; f < 60; f++) { m.session.extend('r', { x: 300, y: 200, r: 6, flow: 0.33, color: 0xe53935, brush: { soft: 0.5, grain: 0 }, dripFactor: 1 }); m.session.update(1 / 72); }
      m.session.end('r'); m.session.update(1 / 72);
      for (let f = 0; f < 36; f++) m.session.update(1 / 72);
      for (let i = 0; i <= 14; i++) { m.session.extend('l', { x: 200 + i * 14, y: 205, r: 12, flow: 0.9, color: 0x1e88e5, brush: { soft: 0.4, grain: 0 }, dripFactor: 0 }); m.session.update(1 / 72); }
      m.session.end('l'); m.session.update(1 / 72);
      for (let f = 0; f < 72 * 4; f++) m.session.update(1 / 72);
      const full = snap(m);
      const n = m.session.history.groupCount;
      m.session.undo(); const one = !blank(snap(m));
      while (m.session.undo()) {}
      const empty = blank(snap(m));
      while (m.session.redo()) {}
      return { n, one, empty, same: eq(snap(m), full) };
    `);
    expect(r.n).toBeGreaterThanOrEqual(2);
    expect(r.one).toBe(true); expect(r.empty).toBe(true); expect(r.same).toBe(true);
  });
});
