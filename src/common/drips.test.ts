import { describe, expect, it } from 'vitest';
import { DEFAULT_DRIP, DripSystem, mulberry32, type DripStep } from './drips';

const make = (seed = 1) => new DripSystem({ ...DEFAULT_DRIP, pxPerM: 1280, seed });
const run = (d: DripSystem, seconds: number, dt = 1 / 72): DripStep[] => {
  const out: DripStep[] = [];
  for (let t = 0; t < seconds; t += dt) out.push(...d.update(dt));
  return out;
};

describe('mulberry32', () => {
  it('deterministisch und gleichverteilt im Bereich [0,1)', () => {
    const a = mulberry32(5), b = mulberry32(5), c = mulberry32(6);
    const va = Array.from({ length: 5 }, () => a()), vb = Array.from({ length: 5 }, () => b()), vc = Array.from({ length: 5 }, () => c());
    expect(va).toEqual(vb);
    expect(va).not.toEqual(vc);
    for (const v of va) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1); }
  });
});

describe('DripSystem', () => {
  it('unter der Schwelle gibt es keine Tropfen, die Nässe trocknet', () => {
    const d = make();
    d.deposit(300, 300, 10, 1, 0xff0000, 1);                       // Schwelle 12
    expect(d.wetnessAt(300, 300)).toBeCloseTo(10);
    expect(run(d, 4)).toEqual([]);
    expect(d.wetCells).toBe(0);                                      // getrocknet
  });

  it('starker Auftrag löst einen Tropfen aus, der nach unten läuft und endet', () => {
    const d = make();
    d.deposit(300, 300, 40, 1, 0x00ff00, 7);
    const steps = run(d, 8);
    expect(steps.length).toBeGreaterThan(5);
    const ids = new Set(steps.map((s) => s.id));
    expect(ids.size).toBeGreaterThanOrEqual(1);
    for (const s of steps) {
      expect(s.y1).toBeLessThan(s.y0);                              // nur nach unten
      expect(Math.abs(s.x1 - s.x0)).toBeLessThan(2);                // kaum seitlich
      expect(s.color).toBe(0x00ff00);
      expect(s.group).toBe(7);
      expect(s.r1).toBeGreaterThan(0.5);
    }
    // jeder Tropfen endet mit genau einem done-Schritt
    for (const id of ids) expect(steps.filter((s) => s.id === id && s.done).length).toBe(1);
    expect(d.activeDrips).toBe(0);
  });

  it('Schritte eines Tropfens sind lückenlos verkettet', () => {
    const d = make();
    d.deposit(300, 300, 60, 1, 1, 1);
    const steps = run(d, 8);
    const byId = new Map<number, DripStep[]>();
    for (const s of steps) byId.set(s.id, [...(byId.get(s.id) ?? []), s]);
    for (const list of byId.values()) for (let i = 1; i < list.length; i++) {
      expect(list[i].x0).toBeCloseTo(list[i - 1].x1, 9);
      expect(list[i].y0).toBeCloseTo(list[i - 1].y1, 9);
    }
  });

  it('Lauflänge begrenzt (höchstens ca. 10 cm) und stoppt am unteren Rand', () => {
    const d = make();
    d.deposit(300, 600, 200, 1, 1, 1);                              // sehr nass
    const steps = run(d, 10);
    const byId = new Map<number, number>();
    for (const s of steps) byId.set(s.id, (byId.get(s.id) ?? 0) + (s.y0 - s.y1));
    for (const len of byId.values()) expect(len).toBeLessThan(1280 * 0.11);
    const d2 = make();
    d2.deposit(300, 14, 200, 1, 1, 1);                              // fast am unteren Rand
    const s2 = run(d2, 6);
    expect(s2.length).toBeGreaterThan(0);
    expect(Math.min(...s2.map((s) => s.y1))).toBeGreaterThan(-30);
    expect(s2.filter((s) => s.done).length).toBe(new Set(s2.map((s) => s.id)).size);
  });

  it('dripFactor 0 (und 0,2 bei moderatem Auftrag): läuft nicht', () => {
    const a = make();
    a.deposit(300, 300, 500, 0, 1, 1);
    expect(run(a, 4)).toEqual([]);
    const b = make();
    for (let i = 0; i < 40; i++) { b.deposit(300, 300, 1.5, 0.2, 1, 1); b.update(1 / 72); }   // schwach: Skinny-Kopf
    expect(run(b, 3)).toEqual([]);
  });

  it('realistischer Auftrag: kurzes Bewegen läuft nicht, langes Verweilen mit Fat läuft', () => {
    // Bewegen: jede Zelle nur ~5 Frames lang belegt (0,07 s) mit Deckkraft 0,33
    const mv = make();
    let drips = 0;
    for (let f = 0; f < 72 * 2; f++) { mv.deposit(100 + f * 2, 300, 0.33, 1, 1, 1); drips += mv.update(1 / 72).length; }
    expect(drips).toBe(0);
    // Verweilen (Fat, Faktor 1): ~0,33 pro Frame = 24 pro Sekunde, Trocknung 6: Schwelle in unter 1 s
    const dw = make();
    let first = -1;
    for (let f = 0; f < 72 * 3; f++) { dw.deposit(300, 300, 0.33, 1, 1, 1); if (dw.update(1 / 72).length && first < 0) first = f / 72; }
    expect(first).toBeGreaterThan(0.3);
    expect(first).toBeLessThan(2);
  });

  it('deterministisch pro Seed', () => {
    const go = (seed: number) => { const d = make(seed); d.deposit(300, 300, 40, 1, 1, 1); return run(d, 6); };
    expect(go(3)).toEqual(go(3));
    expect(go(3)).not.toEqual(go(4));
  });

  it('reset verwirft Nässe und laufende Tropfen', () => {
    const d = make();
    d.deposit(300, 300, 60, 1, 1, 1);
    run(d, 1.2);
    d.reset();
    expect(d.wetCells).toBe(0); expect(d.activeDrips).toBe(0);
    expect(run(d, 3)).toEqual([]);
  });
});
