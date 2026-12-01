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
  const flow = Math.min(1, cap.flow * trigger * dt * falloff * 4.56);
  return { radiusM, flow };
}
