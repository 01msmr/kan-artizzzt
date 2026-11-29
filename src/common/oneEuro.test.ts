import { describe, expect, it } from 'vitest';
import { OneEuro1D } from './oneEuro';

const rnd = (() => { let s = 7; return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296 - 0.5; }; })();
const std = (a: number[]) => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length); };

describe('OneEuro1D', () => {
  it('reduziert Rauschen bei ruhiger Hand deutlich', () => {
    const f = new OneEuro1D(1.5, 5);
    const raw: number[] = [], out: number[] = [];
    for (let i = 0; i < 720; i++) { const x = 1 + rnd() * 0.002; raw.push(x); out.push(f.filter(x, i / 72)); }
    expect(std(out.slice(72))).toBeLessThan(std(raw.slice(72)) * 0.5);
  });
  // Nachlauf (lag) bei konstanter Geschwindigkeit in mm, nach Einschwingen
  const lagMm = (minCutoff: number, beta: number, v: number) => {
    const f = new OneEuro1D(minCutoff, beta);
    let e = 0, n = 0;
    for (let i = 0; i < 200; i++) { const t = i / 72; const y = f.filter(v * t, t); if (i > 60) { e += v * t - y; n++; } }
    return (e / n) * 1000;
  };
  it('höheres beta verringert den Nachlauf', () => {
    for (const v of [0.1, 0.3, 1]) expect(lagMm(1.0, 50, v)).toBeLessThan(lagMm(1.0, 5, v));
  });
  it('Preset "fein" (1 Hz, β50): Nachlauf unter 4 mm bei 0,1–2 m/s', () => {
    for (const v of [0.1, 0.3, 1, 2]) expect(lagMm(1.0, 50, v)).toBeLessThan(4);
  });
  it('β = 5 ist für scharfe Kanten zu träge (dokumentiert den Grund für β ≥ 20)', () => {
    expect(lagMm(1.5, 5, 0.3)).toBeGreaterThan(10);
  });
});
