import { CAPS } from './cans';
import { CanState } from './cans';
import { distance, type Vec3 } from './vec';

export interface CanSlot {
  id: string;
  colorId: string;
  /** Position relativ zum Regal (x rechts, y oben, z von der Wand weg), in Metern. */
  pos: Vec3;
  can: CanState | null;
  respawnIn: number;
  /** Die aus diesem Slot genommene Dose, solange sie unterwegs ist: Solange sie nicht leer ist, erscheint keine neue Dose. */
  out?: CanState | null;
}

export interface CapSlot { id: string; capId: string; pos: Vec3; }

export interface ShelfOptions {
  colorIds: string[];
  /** true: leere Plätze füllen sich mit frischen Dosen. false ("Knappheits-Modus"): begrenzter Vorrat. */
  replenish?: boolean;
  respawnSec?: number;
  /** Nur im Knappheits-Modus: Dosen pro Farbe insgesamt (inkl. der im Regal stehenden). */
  stockPerColor?: number;
  snapRadius?: number;
  columns?: number;
  /** Eimer für leere/aussortierte Dosen, relativ zum Regal. */
  binPos?: Vec3;
  binRadius?: number;
}

export type ReturnResult = { kind: 'slot'; slotId: string } | { kind: 'bin' } | { kind: 'rejected' };

/** Wandregal: obere Böden = Dosen (nach Farbe), unterer Boden = Caps. Reine Logik, Rendering/Physik macht der Aufrufer. */
export class WallShelf {
  readonly canSlots: CanSlot[] = [];
  readonly capSlots: CapSlot[] = [];
  readonly replenish: boolean;
  readonly respawnSec: number;
  readonly snapRadius: number;
  readonly binPos: Vec3;
  readonly binRadius: number;
  private reserve = new Map<string, number>();

  constructor(opts: ShelfOptions) {
    this.replenish = opts.replenish ?? true;
    this.respawnSec = opts.respawnSec ?? 1.5;
    this.snapRadius = opts.snapRadius ?? 0.12;
    this.binPos = opts.binPos ?? [0, -0.14, 0.08];
    this.binRadius = opts.binRadius ?? 0.2;
    const cols = opts.columns ?? 6;
    const dx = 0.12, rowCount = Math.ceil(opts.colorIds.length / cols);
    const rowY = (row: number): number => 0.34 + 0.28 * (rowCount - 1 - row);       // unterste Dosenreihe fix (über den Köpfen), weitere Reihen darüber
    opts.colorIds.forEach((colorId, i) => {
      const col = i % cols, row = Math.floor(i / cols);
      this.canSlots.push({
        id: `can-${colorId}`, colorId,
        pos: [(col - (cols - 1) / 2) * dx, rowY(row), 0.05],
        can: new CanState(colorId), respawnIn: 0,
      });
      this.reserve.set(colorId, this.replenish ? Infinity : Math.max(0, (opts.stockPerColor ?? 2) - 1));
    });
    CAPS.forEach((c, i) => this.capSlots.push({
      id: `cap-${c.id}`, capId: c.id, pos: [(i - (CAPS.length - 1) / 2) * dx, 0.06, 0.082],   // vorn am Rand des Bretts
    }));
  }

  slot(id: string): CanSlot {
    const s = this.canSlots.find((x) => x.id === id);
    if (!s) throw new Error(`Unbekannter Slot: ${id}`);
    return s;
  }

  /** Dose aus dem Regal nehmen. Der Platz füllt sich nach `respawnSec`, wenn Vorrat da ist. */
  takeCan(slotId: string): CanState | null {
    const s = this.slot(slotId);
    const can = s.can;
    if (!can) return null;
    s.can = null;
    s.out = can;
    s.respawnIn = this.respawnSec;
    can.opened = true;                                   // Schutzkappe ab, für immer
    return can;
  }

  /**
   * Dose loslassen an `localPos` (Regal-Koordinaten): im Eimer-Bereich → Eimer (egal ob leer), sonst eine angebrochene Dose
   * in den nächsten freien Slot ihrer Farbe in Reichweite. Leere Dosen gehören nur in den Eimer. Sonst `rejected` (fällt zu Boden).
   */
  returnCan(can: CanState, localPos: Vec3): ReturnResult {
    if (distance(this.binPos, localPos) <= this.binRadius) {
      for (const s of this.canSlots) if (s.out === can) s.out = null;          // weggeworfen: Der Platz darf sich wieder füllen
      return { kind: 'bin' };
    }
    if (can.empty) return { kind: 'rejected' };
    let best: CanSlot | null = null;
    let bestD = this.snapRadius;
    for (const s of this.canSlots) {
      if (s.colorId !== can.colorId || s.can) continue;
      const d = distance(s.pos, localPos);
      if (d <= bestD) { best = s; bestD = d; }
    }
    if (!best) return { kind: 'rejected' };
    best.can = can;
    best.out = null;
    best.respawnIn = 0;
    return { kind: 'slot', slotId: best.id };
  }

  /** Zeit fortschreiben: leere Plätze füllen sich mit frischen Dosen. */
  tick(dt: number): void {
    for (const s of this.canSlots) {
      if (s.can || s.respawnIn <= 0) continue;
      if (s.out && !s.out.empty) continue;                  // die Dose ist noch nicht leer: noch keine neue
      s.respawnIn -= dt;
      if (s.respawnIn > 0) continue;
      const left = this.reserve.get(s.colorId) ?? 0;
      if (left > 0) {
        s.can = new CanState(s.colorId);
        if (Number.isFinite(left)) this.reserve.set(s.colorId, left - 1);
        s.respawnIn = 0;
      } else s.respawnIn = 0;
    }
  }

  remainingStock(colorId: string): number {
    const slotHas = this.canSlots.find((s) => s.colorId === colorId)?.can ? 1 : 0;
    return (this.reserve.get(colorId) ?? 0) + slotHas;
  }
}
