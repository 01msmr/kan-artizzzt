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

  it('Sprühtechniken: aufsteigend nummeriert, v1 = altes Verhalten, v2 = neu, Standard = neueste', async () => {
    const m = await import('./spray');
    expect(m.SPRAY_TECHNIQUES.map((t) => t.id)).toEqual(['v1', 'v2', 'v3', 'v4']);
    expect(m.SPRAY_TECHNIQUES.map((t) => t.version)).toEqual([1, 2, 3, 4]);
    expect(m.SPRAY_LATEST).toBe('v4');
    expect(m.sprayTechnique('gibtsnicht').id).toBe('v4');
    const cap = { soft: 0.6, grain: 0.6 };
    expect(m.sprayBrush(cap, 0.1, 0.5, 'v1')).toEqual({ soft: 0.6, grain: 0.6 });          // v1: Pinsel unverändert
    const near = m.sprayBrush(cap, 0.03, 1, 'v2'), far = m.sprayBrush(cap, 0.4, 1, 'v2'), farShaken = m.sprayBrush(cap, 0.4, 0, 'v2');
    expect(near.grain).toBeGreaterThanOrEqual(m.SPRAY_V2_GRAIN_OFFSET);                    // v2 im grain markiert
    expect(near.grain - 10).toBeGreaterThan((far.grain - 10) * 3);                          // nah ungeschüttelt: deutlich mehr Sprenkel
    expect(far.grain - 10).toBeLessThan(0.6 * 1.2);                                         // weit weg schwächer
    expect(farShaken.grain - 10).toBeLessThan(0.5);
    expect(near.soft).toBeLessThan(far.soft);                                                // nah schärfer, weit weg weicher
    expect(m.computeSpray(0.03, { ...CAPS[1] }, 1, 1 / 72, 'v2').flow).toBeGreaterThan(m.computeSpray(0.03, { ...CAPS[1] }, 1, 1 / 72, 'v1').flow);   // v2: nah deckender
    // v3: wie v2, aber eigene Markierung im grain und nah schärferer Rand; v2 bleibt unverändert
    const near3 = m.sprayBrush(cap, 0.03, 1, 'v3'), near2 = m.sprayBrush(cap, 0.03, 1, 'v2');
    expect(near3.grain).toBeGreaterThanOrEqual(m.SPRAY_V3_GRAIN_OFFSET);
    expect(near2.grain).toBeLessThan(m.SPRAY_V3_GRAIN_OFFSET);
    expect(near2.soft).toBeCloseTo(0.6 * 0.5, 6);
    expect(near3.soft).toBeCloseTo(0.6 * 0.25, 6);
    expect(m.sprayBrush(cap, 1, 1, 'v3').soft).toBeCloseTo(0.6 * 1.4, 6);
    // v4: eigene Markierung, Sprenkel nach Abstand und Druck, helle Farben mit schärferem Rand
    const sp = (d: number, trig: number, spit = 0, lum = 0) => m.sprayBrush(cap, d, spit, 'v4', trig, lum).grain - m.SPRAY_V4_GRAIN_OFFSET;
    expect(m.sprayBrush(cap, 0.1, 0, 'v4', 1).grain).toBeGreaterThanOrEqual(m.SPRAY_V4_GRAIN_OFFSET);
    expect(m.sprayBrush(cap, 0.1, 0, 'v3', 1).grain).toBeLessThan(m.SPRAY_V4_GRAIN_OFFSET);
    expect(sp(0.03, 0.15)).toBeGreaterThan(sp(0.03, 1) * 1.5);                       // nah: wenig Druck → deutlich mehr Sprenkel
    expect(sp(0.3, 0.9)).toBeLessThan(sp(0.3, 0.2) * 0.4);                           // ab 20 cm: viel Druck → stark weniger
    expect(sp(0.1, 0.9)).toBeGreaterThan(sp(0.3, 0.9) * 2);                          // unter 20 cm nimmt auch bei viel Druck nichts stark ab
    expect(sp(0.3, 0.3)).toBeGreaterThan(sp(0.3, 0.9));                              // unter 40 % Druck keine Abnahme
    expect(sp(0.03, 1)).toBeLessThan(m.sprayBrush(cap, 0.03, 0, 'v3').grain - m.SPRAY_V3_GRAIN_OFFSET);     // insgesamt seltener als v3
    expect(m.sprayBrush(cap, 0.3, 0, 'v4', 1, 0.95).soft).toBeLessThan(m.sprayBrush(cap, 0.3, 0, 'v4', 1, 0.1).soft * 0.7);   // Gelb: schärferer Rand
    expect(m.luminance('#ffee00')).toBeGreaterThan(0.85); expect(m.luminance(0x000000)).toBe(0);
  });
});
