import { Vector3 } from 'three';

/** One-Euro-Filter (Casiez et al. 2012): wenig Jitter bei langsamer, wenig Lag bei schneller Bewegung. */
class LowPass {
  y: number | null = null;
  filter(x: number, alpha: number): number {
    this.y = this.y === null ? x : alpha * x + (1 - alpha) * this.y;
    return this.y;
  }
}

const alphaFor = (cutoff: number, dt: number) => 1 / (1 + 1 / (2 * Math.PI * cutoff) / dt);

export class OneEuro1D {
  private x = new LowPass();
  private dx = new LowPass();
  private prev: number | null = null;
  private prevT = 0;
  constructor(public minCutoff = 1.0, public beta = 0.0, public dCutoff = 1.0) {}

  filter(value: number, tSec: number): number {
    if (this.prev === null) {
      this.prev = value;
      this.prevT = tSec;
      return this.x.filter(value, 1);
    }
    const dt = Math.max(tSec - this.prevT, 1e-4);
    const rawDx = (value - this.prev) / dt;
    const edx = this.dx.filter(rawDx, alphaFor(this.dCutoff, dt));
    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    this.prev = value;
    this.prevT = tSec;
    return this.x.filter(value, alphaFor(cutoff, dt));
  }
}

export class OneEuroVec3 {
  private f = [new OneEuro1D(), new OneEuro1D(), new OneEuro1D()];
  private out = new Vector3();
  constructor(minCutoff = 1.0, beta = 0.0) { this.set(minCutoff, beta); }
  set(minCutoff: number, beta: number): void {
    for (const f of this.f) { f.minCutoff = minCutoff; f.beta = beta; }
  }
  filter(v: Vector3, tSec: number): Vector3 {
    return this.out.set(
      this.f[0].filter(v.x, tSec),
      this.f[1].filter(v.y, tSec),
      this.f[2].filter(v.z, tSec),
    );
  }
}
