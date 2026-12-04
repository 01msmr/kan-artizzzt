import type { Vec3 } from './vec';

/**
 * Wisch-Geste der freien Hand in der Luft: schnelle Bewegung quer zur Blickrichtung (rechts/links) über mindestens `minDist` Meter.
 * Großzügig ausgelegt (Handgelenk-Bogen, kurze Wischer): ≥ 16 cm, ≥ 0,55 m/s, Abweichung quer bis 45°. Gibt −1 (nach links: Rückgängig) oder +1 (nach rechts: Wiederholen) zurück, sonst 0. Nach einem Wisch kurze Sperre.
 * Reine Logik: Positionen (Welt) und die Rechts-Achse der Blickrichtung werden von außen eingespeist.
 */
export class SwipeDetector {
  private samples: { t: number; p: Vec3 }[] = [];
  private t = 0;
  private cooldown = 0;
  constructor(private minDist = 0.16, private windowS = 0.5, private minSpeed = 0.55, private cooldownS = 0.6) {}

  reset(): void { this.samples = []; this.cooldown = 0; }

  push(p: Vec3, dt: number, right: Vec3): -1 | 0 | 1 {
    this.t += dt;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.samples.push({ t: this.t, p });
    while (this.samples.length > 1 && this.t - this.samples[0].t > this.windowS) this.samples.shift();
    if (this.cooldown > 0 || this.samples.length < 3) return 0;
    const a = this.samples[0], b = this.samples[this.samples.length - 1];
    const dx = b.p[0] - a.p[0], dy = b.p[1] - a.p[1], dz = b.p[2] - a.p[2];
    const along = dx * right[0] + dy * right[1] + dz * right[2];
    const other = Math.hypot(dx - along * right[0], dy - along * right[1], dz - along * right[2]);
    const speed = Math.abs(along) / Math.max(b.t - a.t, 1e-3);
    if (Math.abs(along) < this.minDist || speed < this.minSpeed || other > 1.0 * Math.abs(along)) return 0;
    this.cooldown = this.cooldownS;
    this.samples = [];
    return along > 0 ? 1 : -1;
  }
}
