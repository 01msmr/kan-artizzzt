import { describe, expect, it } from 'vitest';
import { ShakeDetector } from './shaking';
import type { Vec3 } from './vec';

const DT = 1 / 72;
const rnd = (() => { let s = 3; return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296 - 0.5; }; })();
const run = (f: (t: number) => Vec3, seconds: number): number[] => {
  const d = new ShakeDetector(); const out: number[] = [];
  for (let i = 0; i < seconds / DT; i++) out.push(d.push(f(i * DT), DT));
  return out;
};
const max = (a: number[]) => a.reduce((m, x) => Math.max(m, x), 0);
const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;

describe('ShakeDetector', () => {
  it('ruhige Hand mit 1 mm Rauschen: weit unter der Schüttel-Schwelle (4 m/s²)', () => {
    const a = run(() => [rnd() * 0.002, 1.4 + rnd() * 0.002, rnd() * 0.002], 3);
    expect(max(a)).toBeLessThan(2);
  });
  it('gleichmäßige Bewegung (0,5 m/s): keine Beschleunigung', () => {
    const a = run((t) => [0.5 * t, 1.4, 0], 2);
    expect(max(a.slice(10))).toBeLessThan(0.2);
  });
  it('Schütteln (5 Hz, ±4 cm): deutlich über der Schwelle', () => {
    const a = run((t) => [0, 1.4 + 0.04 * Math.sin(2 * Math.PI * 5 * t), 0], 2);
    expect(mean(a.slice(20))).toBeGreaterThan(8);
  });
  it('Schütteln mit Rauschen wird weiter erkannt', () => {
    const a = run((t) => [rnd() * 0.002, 1.4 + 0.04 * Math.sin(2 * Math.PI * 5 * t) + rnd() * 0.002, 0], 2);
    expect(mean(a.slice(20))).toBeGreaterThan(8);
  });
  it('liefert 0, solange das Fenster nicht voll ist', () => {
    const d = new ShakeDetector();
    for (let i = 0; i < 8; i++) expect(d.push([i, 0, 0], DT)).toBe(0);
  });
});
