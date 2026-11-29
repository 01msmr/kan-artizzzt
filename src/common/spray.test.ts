import { describe, expect, it } from 'vitest';
import { CAPS, computeSpray } from './spray';

describe('computeSpray (Spike-Modell)', () => {
  const standard = CAPS[1];
  it('Radius wächst mit dem Abstand', () => {
    expect(computeSpray(0.3, standard, 1, 1 / 72).radiusM).toBeGreaterThan(computeSpray(0.1, standard, 1, 1 / 72).radiusM);
  });
  it('Fat hat größeren Fleck als Skinny bei gleichem Abstand', () => {
    expect(computeSpray(0.1, CAPS[2], 1, 1 / 72).radiusM).toBeGreaterThan(computeSpray(0.1, CAPS[0], 1, 1 / 72).radiusM * 3);
  });
  it('Deckkraft sinkt mit dem Abstand und steigt mit dem Trigger', () => {
    expect(computeSpray(0.5, standard, 1, 1 / 72).flow).toBeLessThan(computeSpray(0.1, standard, 1, 1 / 72).flow);
    expect(computeSpray(0.1, standard, 0.2, 1 / 72).flow).toBeLessThan(computeSpray(0.1, standard, 1, 1 / 72).flow);
  });
  it('bleibt im Bereich 0..1 und klemmt extreme Abstände', () => {
    const r = computeSpray(0, standard, 1, 1);
    expect(r.flow).toBeGreaterThanOrEqual(0); expect(r.flow).toBeLessThanOrEqual(1);
    expect(computeSpray(10, standard, 1, 1 / 72).radiusM).toBeCloseTo(computeSpray(1, standard, 1, 1 / 72).radiusM);
  });
});
