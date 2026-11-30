import capsJson from '../data/caps.json';

export interface CapDef {
  id: string;
  name: string;
  coneDeg: number;
  mlPerSec: number;
  /** Deckkraft pro Sekunde bei 10 cm Abstand und vollem Trigger (Spraymodell, siehe common/spray.ts). */
  flow: number;
  soft: number;
  grain: number;
  ovalAspect: number;
  rollSensitive: boolean;
  /** Farbe des Kopfes (Darstellung). */
  hex: string;
  /** Wie leicht Farbe läuft (Drips): 0 = nie, 1 = sehr leicht. */
  dripFactor: number;
  /** Zischen: Mittenfrequenz (Hz), Güte und Lautstärke des Rauschens. Dünne Köpfe hell und leise, dicke tief und laut. */
  sound: { freq: number; q: number; gain: number };
}

export const CAPS: readonly CapDef[] = capsJson as CapDef[];
export const capById = (id: string): CapDef => {
  const c = CAPS.find((x) => x.id === id);
  if (!c) throw new Error(`Unbekannter Cap: ${id}`);
  return c;
};

/** Standard-Spraydose: 400 ml. */
export const CAN_CAPACITY_ML = 400;
/** Unter diesem Füllstand fällt der Druck ab (Stottern). */
export const LOW_PRESSURE_FRACTION = 0.1;

export interface SprayOptions {
  /** 1 = realistischer Verbrauch, 0.5 = "Spaß"-Modus (halber Verbrauch). */
  consumptionScale?: number;
}

export interface SprayTick {
  /** Faktor 0..1, mit dem Deckkraft/Fluss des Strichs multipliziert wird. */
  flow: number;
  consumedMl: number;
  stutter: boolean;
  empty: boolean;
}

export class CanState {
  /** Wie gut die Dose durchgemischt ist (0..1). */
  shaken: number;
  /** Schon einmal aus dem Regal genommen: Die Schutzkappe ist dann dauerhaft ab (auch wenn die Dose zurückgestellt wird). */
  opened = false;

  constructor(
    readonly colorId: string,
    public capId = 'standard',
    public volumeMl = CAN_CAPACITY_ML,
    shaken = 0,
  ) {
    this.shaken = shaken;
  }

  get fraction(): number { return Math.max(0, this.volumeMl / CAN_CAPACITY_ML); }
  get empty(): boolean { return this.volumeMl <= 0; }
  /** Farbreste an der Düse (0..1): wächst mit der gesprühten Menge, nach ca. 8 ml deckend. */
  get residue(): number { return Math.min(1, Math.max(0, (CAN_CAPACITY_ML - this.volumeMl) / 8)); }

  /** Controller-Beschleunigung (m/s²) → Durchmischung. Hartes Schütteln füllt in ~1,3 s. */
  shake(accelMps2: number, dt: number): void {
    const intensity = Math.min(1, Math.max(0, (accelMps2 - 4) / 16));
    this.shaken = Math.min(1, this.shaken + intensity * dt * 0.8);
  }

  /** Ruhezeit: Mischung setzt sich langsam ab. */
  rest(dt: number): void {
    this.shaken = Math.max(0, this.shaken - 0.003 * dt);
  }

  spray(trigger: number, dt: number, opts: SprayOptions = {}): SprayTick {
    if (this.empty || trigger < 0.02) return { flow: 0, consumedMl: 0, stutter: false, empty: this.empty };
    const cap = capById(this.capId);
    const scale = opts.consumptionScale ?? 1;
    const consumed = Math.min(this.volumeMl, cap.mlPerSec * scale * trigger * dt);
    this.volumeMl -= consumed;
    const f = this.fraction;
    const pressure = f >= LOW_PRESSURE_FRACTION ? 1 : 0.2 + 0.8 * (f / LOW_PRESSURE_FRACTION);
    const mix = 0.8 + 0.2 * this.shaken;
    return {
      flow: Math.min(1, trigger * pressure * mix),
      consumedMl: consumed,
      stutter: f < LOW_PRESSURE_FRACTION || this.shaken < 0.2,
      empty: this.empty,
    };
  }

  /** Dauer in Sekunden, die eine volle Dose mit diesem Cap bei vollem Trigger hält. */
  static runtimeSec(capId: string, consumptionScale = 1): number {
    return CAN_CAPACITY_ML / (capById(capId).mlPerSec * consumptionScale);
  }

  toJSON() { return { colorId: this.colorId, capId: this.capId, volumeMl: this.volumeMl, shaken: this.shaken, opened: this.opened }; }
  static fromJSON(j: { colorId: string; capId: string; volumeMl: number; shaken: number; opened?: boolean }): CanState {
    const c = new CanState(j.colorId, j.capId, j.volumeMl, j.shaken);
    c.opened = !!j.opened;
    return c;
  }
}
