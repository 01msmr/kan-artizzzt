import { describe, expect, it } from 'vitest';
import { arcAzimuthClear, arcFrame, segmentDistance2D, ARC_AZIMUTH_DEG } from './boundsWalls';

describe('Regal/Marker-Wand außerhalb des Posters', () => {
  it('segmentDistance2D: Abstand und Kreuzung', () => {
    expect(segmentDistance2D([0, 0], [2, 0], [1, 1], [1, 3])).toBeCloseTo(1);
    expect(segmentDistance2D([0, 0], [2, 2], [0, 2], [2, 0])).toBe(0);
  });
  const center: [number, number] = [0, 0];
  const poster = (w: number) => ({ center: [0, 1.4, -1.5] as [number, number, number], right: [1, 0, 0] as [number, number, number], width: w });
  it('kleines Poster: Standard-Winkel genügt', () => {
    expect(arcAzimuthClear(center, [0, 0, -1], 1.5, 1, poster(0.6), 0.41, 0.25)).toBe(ARC_AZIMUTH_DEG);
  });
  it('Poster dort, wo sonst das Regal stünde: Winkel wächst, Abstand zur Postergrundlinie bleibt ≥ Lücke (beide Seiten)', () => {
    for (const sign of [1, -1] as const) {
      const p = { center: [sign * 1.2, 1.4, -0.9] as [number, number, number], right: [1, 0, 0] as [number, number, number], width: 1.0 };
      const az = arcAzimuthClear(center, [0, 0, -1], 1.5, sign, p, 0.41, 0.25);
      expect(az).toBeGreaterThan(ARC_AZIMUTH_DEG);
      const f = arcFrame(center, [0, 0, -1], 1.5, sign * az);
      const d = segmentDistance2D([p.center[0] - 0.5, p.center[2]], [p.center[0] + 0.5, p.center[2]], [f.origin[0] - f.right[0] * 0.41, f.origin[2] - f.right[2] * 0.41], [f.origin[0] + f.right[0] * 0.41, f.origin[2] + f.right[2] * 0.41]);
      expect(d).toBeGreaterThanOrEqual(0.25);
    }
  });
});
