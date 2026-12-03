import { APEX_BACK_M } from './cone';

/** Minimales Spraymodell für die Spikes. Das echte Modell kommt in M2/M3 (docs/PLAN.md, Abschnitt 6/7). */
export interface Cap {
  name: string;
  coneDeg: number; // voller Öffnungswinkel
  flow: number;    // Deckkraft pro Sekunde bei 10 cm Abstand und vollem Trigger
  soft: number;    // 0 = harte Kante, 1 = ganz weich
  grain: number;   // 0 = glatt, 1 = stark körnig
}

export const CAPS: Cap[] = [
  { name: 'Skinny', coneDeg: 3, flow: 20, soft: 0.25, grain: 0.35 },
  { name: 'Standard', coneDeg: 8, flow: 14, soft: 0.6, grain: 0.6 },
  { name: 'Fat', coneDeg: 18, flow: 9, soft: 0.8, grain: 0.8 },
];

export interface SprayParams {
  radiusM: number; // Radius des Sprühflecks auf der Wand (senkrechter Treffer)
  flow: number;    // Deckkraft dieses Frames (0..1)
}

export function computeSpray(distM: number, cap: Cap, trigger: number, dt: number): SprayParams {
  const d = Math.min(Math.max(distM, 0.02), 1.0);
  const radiusM = Math.tan((cap.coneDeg * Math.PI) / 360) * (d + APEX_BACK_M);
  const falloff = 1 / (1 + d / 0.15); // invers linear mit dem Abstand
  const nearBoost = 1 + 1.2 * Math.exp(-d / 0.06);                      // nah deckend: bei 3 cm ×1,7, bei 12 cm ×1,2, ab 25 cm ≈ ×1
  const flow = Math.min(1, cap.flow * trigger * dt * falloff * nearBoost * 4.1);
  return { radiusM, flow };
}

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * Pinsel des Kegelsprays nach Abstand und Durchmischung (Tröpfchenmodell):
 *  - Rand: nah eng und recht scharfkantig, mit Abstand breiter und weicher (nie ganz scharf)
 *  - Sprenkel (grain, 0,6 = normal): nah ungeschüttelt deutlich stärker, weit weg schwächer als zuvor, mit Abstand schwächer
 * @param spit Spuck-Stärke der Dose 0..1 (ungeschüttelt oder wenig Druck, siehe CanState.spray)
 */
export function sprayBrush(cap: { soft: number }, distM: number, spit: number): { soft: number; grain: number } {
  const near = Math.exp(-distM / 0.06);
  const soft = cap.soft * (0.5 + 0.9 * smooth(0.03, 0.30, distM));
  const base = 0.45 + 0.6 * Math.exp(-distM / 0.18);
  return { soft, grain: 0.6 * base * (1 + 5 * spit * near) };
}
