import { describe, expect, it } from 'vitest';
import { SwipeDetector } from './swipe';

const R: [number, number, number] = [1, 0, 0];
function run(d: SwipeDetector, from: [number, number, number], to: [number, number, number], secs: number, steps = 25): number {
  let out = 0;
  for (let i = 1; i <= steps; i++) {
    const k = i / steps;
    const r = d.push([from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k, from[2] + (to[2] - from[2]) * k], secs / steps, R);
    if (r !== 0) out = r;
  }
  return out;
}

describe('Wisch-Geste', () => {
  it('schnell nach links = −1 (Rückgängig), nach rechts = +1 (Wiederholen)', () => {
    expect(run(new SwipeDetector(), [0, 1.2, -0.4], [-0.4, 1.2, -0.4], 0.25)).toBe(-1);
    expect(run(new SwipeDetector(), [0, 1.2, -0.4], [0.4, 1.2, -0.4], 0.25)).toBe(1);
  });
  it('langsames Bewegen, kurze Strecke und Bewegung nach vorn/oben lösen nicht aus', () => {
    expect(run(new SwipeDetector(), [0, 1.2, -0.4], [0.4, 1.2, -0.4], 2)).toBe(0);          // zu langsam
    expect(run(new SwipeDetector(), [0, 1.2, -0.4], [0.1, 1.2, -0.4], 0.1)).toBe(0);        // zu kurz
    expect(run(new SwipeDetector(), [0, 1.0, -0.4], [0.3, 1.9, -0.4], 0.25)).toBe(0);       // eher nach oben
    expect(run(new SwipeDetector(), [0, 1.2, 0], [0, 1.2, -0.5], 0.25)).toBe(0);            // nach vorn
  });
  it('nach einem Wisch kurze Sperre, damit der Rückschwung nicht auslöst', () => {
    const d = new SwipeDetector();
    expect(run(d, [0, 1.2, -0.4], [0.4, 1.2, -0.4], 0.25)).toBe(1);
    expect(run(d, [0.4, 1.2, -0.4], [0, 1.2, -0.4], 0.25)).toBe(0);                          // Rückholbewegung
  });
});
