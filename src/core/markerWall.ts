/**
 * Marker-Wand: Felder an der Wand, die man mit einem dicken Marker ausfüllt. Die Füllung ist der Fortschritt;
 * erst bei Erreichen der Schwelle (wichtige Aktionen höher) wird ausgelöst. Reine Logik ohne Engine.
 * Koordinaten: Meter in der Ebene der Wand (x rechts, y oben), Ursprung der Wand-Tafel.
 */
export type V2 = [number, number];

export interface FieldDef {
  id: string;
  label: string;
  /** Mitte des Feldes. */
  x: number; y: number;
  /** Kantenlänge (quadratisch). */
  size: number;
  /** Anteil der Fläche (0..1), ab dem ausgelöst wird. */
  threshold: number;
  /** Taste: wird durch Antippen ausgelöst, nicht durch Ausfüllen (keine Tinte). */
  press?: boolean;
}

/**
 * Intensitäts-Skala: Ein Balken mit `labels.length` Stufen. Der Marker wird über den Balken gezogen, der Wert folgt der
 * x-Position (links = erste Stufe, rechts = letzte); die Füllung des Balkens zeigt ihn. Abgesetzt wird der Wert übernommen.
 */
export interface ScaleDef {
  id: string;
  label: string;
  /** Mitte des Balkens. */
  x: number; y: number;
  w: number; h: number;
  labels: string[];
}

export class MarkerScale {
  /** Übernommener Wert (Stufenindex). */
  value = 0;
  /** Wert während des Ziehens (noch nicht übernommen), sonst null. */
  pending: number | null = null;
  rev = 0;
  constructor(readonly def: ScaleDef) {}
  get steps(): number { return this.def.labels.length; }
  get shown(): number { return this.pending ?? this.value; }
  /** Stufe an der x-Position (Wandkoordinate). */
  stepAt(x: number): number {
    const k = (x - (this.def.x - this.def.w / 2)) / this.def.w;
    return Math.max(0, Math.min(this.steps - 1, Math.round(k * (this.steps - 1))));
  }
  contains(p: V2, margin = 0): boolean {
    return Math.abs(p[0] - this.def.x) <= this.def.w / 2 + margin && Math.abs(p[1] - this.def.y) <= this.def.h / 2 + margin;
  }
}

export interface InkSegment { a: V2; b: V2 }

const N = 24;                 // Zellen pro Kante
export const DONE_HOLD_S = 0.7;
/** Tasten leuchten nur kurz auf, damit man schnell tippen kann. */
export const KEY_HOLD_S = 0.18;

export class MarkerField {
  readonly ink: InkSegment[] = [];
  private cells = new Uint8Array(N * N);
  private filled = 0;
  /** Sekunden seit dem Auslösen, solange das Feld „erledigt" ist (sonst -1). */
  doneT = -1;
  /** Zähler der Änderungen (für das Neuzeichnen der Ansicht). */
  rev = 0;
  constructor(readonly def: FieldDef) {}

  get coverage(): number { return this.filled / (N * N); }
  get done(): boolean { return this.doneT >= 0; }
  /** Fortschritt relativ zur Schwelle, 0..1. */
  get progress(): number { return Math.min(1, this.coverage / this.def.threshold); }

  /** Kapsel von a nach b (Weltmaß, Feldkoordinaten relativ zur Feldmitte) in die Zellen stempeln. */
  stamp(a: V2, b: V2, radius: number): boolean {
    const h = this.def.size / 2, cs = this.def.size / N;
    const dx = b[0] - a[0], dy = b[1] - a[1], len2 = dx * dx + dy * dy;
    let changed = false;
    const x0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - radius + h) / cs)), x1 = Math.min(N - 1, Math.floor((Math.max(a[0], b[0]) + radius + h) / cs));
    const y0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - radius + h) / cs)), y1 = Math.min(N - 1, Math.floor((Math.max(a[1], b[1]) + radius + h) / cs));
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      if (this.cells[j * N + i]) continue;
      const px = -h + (i + 0.5) * cs, py = -h + (j + 0.5) * cs;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / len2)) : 0;
      if (Math.hypot(px - (a[0] + dx * t), py - (a[1] + dy * t)) <= radius) { this.cells[j * N + i] = 1; this.filled++; changed = true; }
    }
    return changed;
  }

  reset(): void { this.cells.fill(0); this.filled = 0; this.ink.length = 0; this.doneT = -1; this.rev++; }
}

export class MarkerWall {
  readonly fields: MarkerField[];
  readonly scales: MarkerScale[];
  /** Skala, die gerade gezogen wird. */
  private active: MarkerScale | null = null;
  constructor(defs: FieldDef[], scaleDefs: ScaleDef[] = []) {
    this.fields = defs.map((d) => new MarkerField(d));
    this.scales = scaleDefs.map((d) => new MarkerScale(d));
  }

  scale(id: string): MarkerScale | undefined { return this.scales.find((x) => x.def.id === id); }
  get activeScale(): MarkerScale | null { return this.active; }

  /**
   * Marker berührt die Wand an Punkt p. Beginnt der Strich auf einer Skala, bleibt er an dieser Skala, bis er abgesetzt wird
   * (auch wenn er etwas über den Rand hinaus gerät, dann zählt nur x). Gibt Skala und Stufe zurück, wenn sich die Stufe geändert hat.
   */
  touch(p: V2): { id: string; value: number } | null {
    if (!this.active) {
      const hit = this.scales.find((sc) => sc.contains(p, 0.003));
      if (!hit) return null;
      this.active = hit;
    } else if (!this.active.contains(p, 0.04)) return null;      // zu weit vom Balken weg: Wert bleibt
    const v = this.active.stepAt(p[0]);
    if (v === this.active.pending) return null;
    this.active.pending = v; this.active.rev++;
    return { id: this.active.def.id, value: v };
  }

  /** Marker abgesetzt: gezogenen Wert übernehmen. Gibt die Änderung zurück (oder null, wenn nichts gezogen/geändert wurde). */
  release(): { id: string; value: number } | null {
    const a = this.active;
    this.active = null;
    if (!a || a.pending === null) return null;
    const changed = a.pending !== a.value;
    const out = { id: a.def.id, value: a.pending };
    a.value = a.pending; a.pending = null; a.rev++;
    return changed ? out : null;
  }

  /** Wert von außen setzen (z. B. wenn er anderswo geändert wurde). Während des Ziehens wird nichts überschrieben. */
  setValue(id: string, value: number): void {
    const sc = this.scale(id);
    if (!sc || sc === this.active || sc.value === value) return;
    sc.value = value; sc.rev++;
  }

  field(id: string): MarkerField | undefined { return this.fields.find((f) => f.def.id === id); }

  /** Welches Feld liegt an diesem Punkt (mit Rand `margin`)? */
  fieldAt(p: V2, margin = 0): MarkerField | null {
    for (const f of this.fields) {
      const h = f.def.size / 2 + margin;
      if (Math.abs(p[0] - f.def.x) <= h && Math.abs(p[1] - f.def.y) <= h) return f;
    }
    return null;
  }

  /**
   * Markerstrich von a nach b. Nur der Teil innerhalb eines Feldes zählt, außerhalb entsteht keine Tinte.
   * Gibt die Ids der Felder zurück, die dabei ihre Schwelle erreicht haben (einmal pro Füllung).
   */
  stroke(a: V2, b: V2, radius: number): string[] {
    const fired: string[] = [];
    for (const f of this.fields) {
      if (f.done || f.def.press) continue;
      const { x, y, size } = f.def, h = size / 2;
      const la: V2 = [a[0] - x, a[1] - y], lb: V2 = [b[0] - x, b[1] - y];
      const c = clipSegment(la, lb, h);
      if (!c) continue;
      if (f.stamp(c[0], c[1], radius)) {
        f.ink.push({ a: c[0], b: c[1] });
        f.rev++;
        if (f.coverage >= f.def.threshold) { f.doneT = 0; fired.push(f.def.id); }
      }
    }
    return fired;
  }

  /** Taste an diesem Punkt antippen. Gibt die Taste zurück, wenn sie jetzt auslöst (nicht, solange sie noch „erledigt“ leuchtet). */
  press(p: V2): MarkerField | null {
    const f = this.fieldAt(p);
    if (!f || !f.def.press || f.done) return null;
    f.doneT = 0; f.rev++;
    return f;
  }

  /** Erledigte Felder bleiben kurz stehen, dann verblasst die Tinte und das Feld ist wieder frei. */
  tick(dt: number): void {
    for (const f of this.fields) if (f.done) { f.doneT += dt; if (f.doneT > (f.def.press ? KEY_HOLD_S : DONE_HOLD_S)) f.reset(); }
  }
}

/** Liang–Barsky: Teil der Strecke im Quadrat [-h,h]² (oder null). */
export function clipSegment(a: V2, b: V2, h: number): [V2, V2] | null {
  let t0 = 0, t1 = 1;
  const d = [b[0] - a[0], b[1] - a[1]];
  for (const [p, q] of [[-d[0], a[0] + h], [d[0], h - a[0]], [-d[1], a[1] + h], [d[1], h - a[1]]] as [number, number][]) {
    if (p === 0) { if (q < 0) return null; continue; }
    const r = q / p;
    if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; }
  }
  return [[a[0] + d[0] * t0, a[1] + d[1] * t0], [a[0] + d[0] * t1, a[1] + d[1] * t1]];
}
