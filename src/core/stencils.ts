/**
 * Schablonen (Kantenmasken). Reine Geometrie ohne Engine.
 *
 * Eine Schablone liegt in einer Ebene parallel zur Wand. In ihren lokalen Koordinaten (Meter, x nach rechts, y nach oben) gibt es einen
 * undurchlässigen Bereich: dort bleibt Farbe auf der Schablone hängen. Jedes Tröpfchen des Sprays ist ein Strahl von der Düse zur Wand;
 * wo er die Schablonenebene schneidet, entscheidet die Maske, ob es durchkommt. Der Abstand der Schablone zur Wand ergibt von selbst
 * den weichen Overspray-Rand (Andrücken: scharfe Kante).
 */
export type StencilKind = 'edge' | 'outer' | 'inner' | 'triangle';

export interface StencilDef {
  id: string;
  name: string;
  kind: StencilKind;
  /** Radius (m) bei Außen-/Innenradius. */
  radiusM?: number;
  /** Dreieck: Seitenlänge (m) des gleichseitigen Dreiecks (Spitze oben, Schwerpunkt in der Mitte). */
  sideM?: number;
  /** Gerade Kante: Länge und Tiefe der Platte (m). */
  lengthM?: number; depthM?: number;
}

/** Reihenfolge der Auswahl mit dem Daumenstick; danach folgt „keine Schablone". */
export const STENCILS: StencilDef[] = [
  { id: 'edge', name: 'Gerade Kante', kind: 'edge', lengthM: 0.6, depthM: 0.25 },
  { id: 'outer-s', name: 'Außenradius eng (5 cm)', kind: 'outer', radiusM: 0.05 },
  { id: 'outer-m', name: 'Außenradius mittel (15 cm)', kind: 'outer', radiusM: 0.15 },
  { id: 'outer-l', name: 'Außenradius groß (32 cm)', kind: 'outer', radiusM: 0.32 },
  { id: 'inner-s', name: 'Innenradius eng (5 cm)', kind: 'inner', radiusM: 0.05 },
  { id: 'inner-m', name: 'Innenradius mittel (15 cm)', kind: 'inner', radiusM: 0.15 },
  { id: 'inner-l', name: 'Innenradius groß (32 cm)', kind: 'inner', radiusM: 0.32 },
  { id: 'tri-s', name: 'Dreieck klein (10 cm)', kind: 'triangle', sideM: 0.1 },
  { id: 'tri-l', name: 'Dreieck groß (24 cm)', kind: 'triangle', sideM: 0.24 },
];

/** Eckpunkte des gleichseitigen Dreiecks (Spitze oben, Schwerpunkt im Ursprung). */
export function triangleVertices(sideM: number): [number, number][] {
  const R = sideM / Math.sqrt(3);
  return [[0, R], [sideM / 2, -R / 2], [-sideM / 2, -R / 2]];
}
function inTriangle(sideM: number, u: number, v: number): boolean {
  const [a, b, c] = triangleVertices(sideM);
  const s = (p: [number, number], q: [number, number]) => (q[0] - p[0]) * (v - p[1]) - (q[1] - p[1]) * (u - p[0]);
  return s(a, b) <= 0 && s(b, c) <= 0 && s(c, a) <= 0;       // Eckpunkte im Uhrzeigersinn: innen = rechts von jeder Kante
}

/** Plattenrand bei Innenradius: so weit reicht die Platte über den Lochrand hinaus (m). */
export const INNER_MARGIN_M = 0.12;

/** Auswahlindex → Schablone (null = „keine"). Der Index läuft von 0 bis STENCILS.length (letzter Wert = keine). */
export const stencilAt = (idx: number): StencilDef | null => STENCILS[idx] ?? null;
export const nextStencil = (idx: number, dir: number): number => {
  const n = STENCILS.length + 1;
  return ((idx + dir) % n + n) % n;
};

/** Ist der Punkt (u, v) in lokalen Metern auf dem undurchlässigen Teil der Schablone? */
export function blockedAt(def: StencilDef, u: number, v: number): boolean {
  switch (def.kind) {
    case 'edge': {
      const L = def.lengthM ?? 0.6, D = def.depthM ?? 0.25;
      return Math.abs(u) <= L / 2 && v <= 0 && v >= -D;            // Platte unter der geraden Kante bei v = 0
    }
    case 'outer': {
      const r = def.radiusM ?? 0.05;
      return u * u + v * v < r * r;                                 // Scheibe: innen blockiert, Farbe landet außen
    }
    case 'triangle': {
      const a = def.sideM ?? 0.1, p = a / Math.sqrt(3) + INNER_MARGIN_M;
      return Math.abs(u) <= p && Math.abs(v) <= p && !inTriangle(a, u, v);          // Platte mit dreieckigem Loch
    }
    case 'inner': {
      const r = def.radiusM ?? 0.05, p = r + INNER_MARGIN_M;
      return Math.abs(u) <= p && Math.abs(v) <= p && u * u + v * v >= r * r;   // Platte mit rundem Loch: Farbe nur im Loch
    }
  }
}

/** Ausdehnung der Platte (halbe Breite/Höhe um die lokale Mitte) für die Darstellung. */
export function stencilExtent(def: StencilDef): { x0: number; x1: number; y0: number; y1: number } {
  switch (def.kind) {
    case 'edge': { const L = def.lengthM ?? 0.6, D = def.depthM ?? 0.25; return { x0: -L / 2, x1: L / 2, y0: -D, y1: 0 }; }
    case 'outer': { const r = def.radiusM ?? 0.05; return { x0: -r, x1: r, y0: -r, y1: r }; }
    case 'inner': { const p = (def.radiusM ?? 0.05) + INNER_MARGIN_M; return { x0: -p, x1: p, y0: -p, y1: p }; }
    case 'triangle': { const p = (def.sideM ?? 0.1) / Math.sqrt(3) + INNER_MARGIN_M; return { x0: -p, x1: p, y0: -p, y1: p }; }
  }
}

/** Maske in Canvas-Pixeln: Lage der Schablone relativ zur Wand, so wie der Tröpfchen-Generator sie braucht. */
export interface StencilMask {
  def: StencilDef;
  /** Mitte (Canvas-Pixel) und Drehung in der Ebene (rad, gegen den Uhrzeigersinn, wie die Canvas-Achsen x rechts / y oben). */
  cx: number; cy: number; angle: number;
  /** Höhe der Schablonenebene über der Wand (Pixel). */
  zs: number;
  /** Pixel je Meter (rechnet die lokalen Meter um). */
  pxPerM: number;
  /** Fängt Tröpfchen auf, die auf dem undurchlässigen Teil landen (Farbe bleibt auf der Schablone). */
  paint?: StencilPaintSink;
}

/** Empfänger für Farbe, die auf der Schablone hängen bleibt: lokale Lage (m), Tröpfchenradius (m), Farbe 0..1. */
export interface StencilPaintSink { splat(u: number, v: number, rM: number, r: number, g: number, b: number): void }

/** Wird ein Strahl, der die Schablonenebene bei (sx, sy) (Canvas-Pixel) schneidet, abgefangen? */
export function maskBlocks(m: StencilMask, sx: number, sy: number): boolean {
  const dx = sx - m.cx, dy = sy - m.cy;
  const c = Math.cos(m.angle), s = Math.sin(m.angle);
  const u = (dx * c + dy * s) / m.pxPerM, v = (-dx * s + dy * c) / m.pxPerM;
  return blockedAt(m.def, u, v);
}

/** Lokale Schablonenkoordinaten (m) eines Punkts der Schablonenebene (Canvas-Pixel). */
export function maskLocal(m: StencilMask, sx: number, sy: number): [number, number] {
  const dx = sx - m.cx, dy = sy - m.cy;
  const c = Math.cos(m.angle), s = Math.sin(m.angle);
  return [(dx * c + dy * s) / m.pxPerM, (-dx * s + dy * c) / m.pxPerM];
}
