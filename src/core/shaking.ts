import { distance, scale, sub, type Vec3 } from './vec';

/**
 * Schüttel-Erkennung aus der Controllerposition. Schätzt die Beschleunigung über ein Fenster von 8 Frames (Geschwindigkeit aus
 * zwei Halbfenstern), das unterdrückt das Positionsrauschen (~1 mm bei 72 Hz) und trennt Schütteln von gleichmäßigem Bewegen.
 */
export class ShakeDetector {
  private pos: Vec3[] = [];
  private dts: number[] = [];
  private static readonly N = 9; // 8 Intervalle

  reset(): void { this.pos = []; this.dts = []; }

  /** Neue Position (m) und Frame-Zeit (s) einspeisen. Liefert die geschätzte Beschleunigung in m/s². */
  push(p: Vec3, dt: number): number {
    this.pos.push(p);
    this.dts.push(dt);
    if (this.pos.length > ShakeDetector.N) { this.pos.shift(); this.dts.shift(); }
    if (this.pos.length < ShakeDetector.N) return 0;
    const h = (ShakeDetector.N - 1) / 2;
    const t0 = this.dts.slice(1, 1 + h).reduce((a, b) => a + b, 0);       // Zeit des ersten Halbfensters
    const t1 = this.dts.slice(1 + h).reduce((a, b) => a + b, 0);          // Zeit des zweiten Halbfensters
    if (t0 <= 0 || t1 <= 0) return 0;
    const v0 = scale(sub(this.pos[h], this.pos[0]), 1 / t0);
    const v1 = scale(sub(this.pos[ShakeDetector.N - 1], this.pos[h]), 1 / t1);
    return distance(v1, v0) / ((t0 + t1) / 2);
  }
}
