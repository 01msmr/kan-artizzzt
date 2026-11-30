/**
 * Drips: Farbe läuft nach unten, wenn an einer Stelle zu viel aufgetragen wurde (zu nah, zu langsam, zu lange).
 * Reine Logik ohne GPU/Engine: Eine grobe Nässe-Karte (Zellen von ca. 1 cm) sammelt den Auftrag, trocknet langsam und löst bei Überschreiten
 * einer Schwelle Tropfen aus, die als dünne Striche nach unten laufen. Deterministisch über einen Seed.
 * Canvas-Koordinaten in Pixeln, y wächst nach oben (Poster ist schwerkraftausgerichtet), Tropfen laufen also Richtung kleiner y.
 */
export interface DripOptions {
  /** Zellgröße in Pixeln (ca. 1 cm). */
  cellPx: number;
  /** Nässe, ab der Tropfen entstehen. Eine Einheit = eine Zelle voll bedeckt mit Deckkraft 1 für einen Frame. */
  threshold: number;
  /** Trocknung pro Sekunde. */
  dryPerSec: number;
  pxPerM: number;
  seed: number;
}

export interface DripStep {
  id: number;
  x0: number; y0: number; x1: number; y1: number;
  r0: number; r1: number;
  flow: number;
  color: number;
  group: number;
  /** Letzter Schritt dieses Tropfens (Strich beenden). */
  done: boolean;
}

interface Cell { w: number; color: number; group: number; cx: number; cy: number }
interface Drip { id: number; x: number; y: number; r: number; baseR: number; speed: number; life: number; left: number; color: number; group: number }

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const DEFAULT_DRIP: Omit<DripOptions, 'pxPerM' | 'seed'> = { cellPx: 12, threshold: 12, dryPerSec: 6 };

export class DripSystem {
  private cells = new Map<number, Cell>();
  private drips: Drip[] = [];
  private rng: () => number;
  private nextId = 1;

  constructor(private o: DripOptions) { this.rng = mulberry32(o.seed); }

  get activeDrips(): number { return this.drips.length; }
  get wetCells(): number { return this.cells.size; }
  wetnessAt(x: number, y: number): number { return this.cells.get(this.key(Math.floor(x / this.o.cellPx), Math.floor(y / this.o.cellPx)))?.w ?? 0; }

  private key(cx: number, cy: number): number { return cy * 65536 + cx; }

  /** Farbauftrag an einer Stelle. `amount` = Deckkraft·Fläche-Anteil, `factor` = dripFactor des Kopfes (0 = läuft nie). */
  deposit(x: number, y: number, amount: number, factor: number, color: number, group: number): void {
    if (factor <= 0 || amount <= 0) return;
    const cx = Math.floor(x / this.o.cellPx), cy = Math.floor(y / this.o.cellPx);
    if (cx < 0 || cy < 0) return;
    const k = this.key(cx, cy);
    let c = this.cells.get(k);
    if (!c) { c = { w: 0, color, group, cx, cy }; this.cells.set(k, c); }
    c.w += amount * factor;
    c.color = color;
    c.group = group;
  }

  /** Alles verwerfen (nach Undo/Redo/Leeren). */
  reset(): void { this.cells.clear(); this.drips = []; }

  update(dt: number): DripStep[] {
    const o = this.o, steps: DripStep[] = [];
    // Trocknen und Tropfen auslösen
    for (const [k, c] of this.cells) {
      c.w -= o.dryPerSec * dt;
      if (c.w <= 0) { this.cells.delete(k); continue; }
      if (c.w > o.threshold) {
        const rate = ((c.w - o.threshold) / o.threshold) * 2 + 0.3;       // je nasser, desto eher
        if (this.rng() < 1 - Math.exp(-rate * dt)) {
          const mass = (c.w - o.threshold) / o.threshold + 0.4;           // ~0,4 .. mehr
          const life = Math.min(4, 0.8 + mass * 1.2);
          this.drips.push({
            id: this.nextId++,
            x: (c.cx + 0.5) * o.cellPx + (this.rng() - 0.5) * o.cellPx * 0.5,
            y: (c.cy + 0.5) * o.cellPx,
            r: Math.max(2, o.pxPerM * 0.0025), baseR: Math.max(2, o.pxPerM * 0.0025),     // ca. 2,5 mm Radius, läuft dünner aus
            speed: o.pxPerM * 0.02 * (0.7 + 0.6 * this.rng()),
            life, left: life, color: c.color, group: c.group,
          });
          c.w = o.threshold * 0.4;
        }
      }
    }
    // Tropfen laufen lassen
    for (let i = this.drips.length - 1; i >= 0; i--) {
      const d = this.drips[i];
      const x0 = d.x, y0 = d.y, r0 = d.r;
      d.y -= d.speed * dt;
      d.x += (this.rng() - 0.5) * 0.12 * d.speed * dt;
      d.left -= dt;
      d.r = d.baseR * (0.7 + 0.4 * (1 - Math.max(0, d.left) / d.life));      // gleichmäßig breit, am Ende eine kleine Perle
      const done = d.left <= 0 || d.y <= 0;
      steps.push({ id: d.id, x0, y0, x1: d.x, y1: d.y, r0, r1: d.r, flow: 0.7, color: d.color, group: d.group, done });
      if (done) this.drips.splice(i, 1);
    }
    return steps;
  }
}
