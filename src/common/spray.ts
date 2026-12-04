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

/**
 * Sprühtechniken, aufsteigend nummeriert. Neue Technik = neuer Eintrag mit der nächsten Nummer (v3, v4 …), `SPRAY_LATEST` zeigt auf die neueste.
 * Alte Techniken bleiben im Spiel wählbar (Handgelenk-Menü „Sprühtechnik“, URL ?spray=v1). Jeder Strich merkt sich seine Technik (siehe SPRAY_V2_GRAIN_OFFSET),
 * ein Wechsel ändert also nur neue Striche, nicht das schon Gemalte oder Rückgängig/Wiederholen.
 */
export interface SprayTechnique { id: string; version: number; name: string; note: string }
export const SPRAY_TECHNIQUES: readonly SprayTechnique[] = [
  { id: 'v1', version: 1, name: 'v1 · Dichtemodell', note: 'glatter Kegel: Profil nach Rand, gleichmäßige Körnung, Sprenkel fest (Stand bis PR 40)' },
  { id: 'v2', version: 2, name: 'v2 · Aerosol-Kegel', note: 'nah eng, deckend und fast scharf; mit Abstand breiter und feinkörniger; Sprenkel nach Abstand und Durchmischung; Mitte voller; leicht unregelmäßig (ab PR 41)' },
  { id: 'v3', version: 3, name: 'v3 · Aerosol schärfer', note: 'wie v2, nah aber sehr scharf (Rand ×0,25) und mit feineren Partikeln (nah ×0,8, weit weg ×0,55) (ab PR 45)' },
  { id: 'v4', version: 4, name: 'v4 · feiner, weniger Sprenkel', note: 'wie v3, aber noch feinere Partikel (gleiche Farbmenge), seltener Sprenkel (nah und bei wenig Druck mehr, ab 40 % Druck und 20 cm stark weniger), helle Farben mit schärferem Rand' },
];
export const SPRAY_LATEST = SPRAY_TECHNIQUES[SPRAY_TECHNIQUES.length - 1].id;
export const sprayTechnique = (id: string): SprayTechnique => SPRAY_TECHNIQUES.find((t) => t.id === id) ?? SPRAY_TECHNIQUES[SPRAY_TECHNIQUES.length - 1];
/** Technik v2 steckt im Pinsel-`grain` des Strichs (das Strichprotokoll speichert Pinsel je Segment): grain ≥ 10 → v2, Sprenkelwert = grain − 10. */
export const SPRAY_V2_GRAIN_OFFSET = 10;
/** v3 ebenso: grain ≥ 20 → v3, Sprenkelwert = grain − 20. */
export const SPRAY_V3_GRAIN_OFFSET = 20;
/** v4: grain ≥ 30 → v4, Sprenkelwert = grain − 30. */
export const SPRAY_V4_GRAIN_OFFSET = 30;

export interface SprayParams {
  radiusM: number; // Radius des Sprühflecks auf der Wand (senkrechter Treffer)
  flow: number;    // Deckkraft dieses Frames (0..1)
}

export function computeSpray(distM: number, cap: Cap, trigger: number, dt: number, tech: string = SPRAY_LATEST): SprayParams {
  const d = Math.min(Math.max(distM, 0.02), 1.0);
  const radiusM = Math.tan((cap.coneDeg * Math.PI) / 360) * (d + APEX_BACK_M);
  const falloff = 1 / (1 + d / 0.15); // invers linear mit dem Abstand
  if (tech === 'v1') return { radiusM, flow: Math.min(1, cap.flow * trigger * dt * falloff * 4.56) };
  const nearBoost = 1 + 1.2 * Math.exp(-d / 0.06);                      // v2: nah deckend: bei 3 cm ×1,7, bei 12 cm ×1,2, ab 25 cm ≈ ×1
  const flow = Math.min(1, cap.flow * trigger * dt * falloff * nearBoost * 4.1);
  return { radiusM, flow };
}

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * Pinsel des Kegelsprays je Technik.
 * v1: Pinsel der Düse unverändert.
 * v2 (Tröpfchenmodell, nach Abstand und Durchmischung):
 *  - Rand: nah eng und recht scharfkantig, mit Abstand breiter und weicher (nie ganz scharf)
 *  - Sprenkel (grain, 0,6 = normal): nah ungeschüttelt deutlich stärker, weit weg schwächer als zuvor, mit Abstand schwächer
 * @param spit Spuck-Stärke der Dose 0..1 (ungeschüttelt oder wenig Druck, siehe CanState.spray)
 */
/** Helligkeit einer Farbe 0..1 (Rec. 709 auf den sRGB-Werten, reicht für „hell oder dunkel"). */
export const luminance = (hex: string | number): number => {
  const n = typeof hex === 'number' ? hex : parseInt(hex.replace('#', ''), 16);
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
};

/**
 * @param trigger Tastendruck 0..1 (nur v4: Sprenkel nah und bei wenig Druck mehr, ab 40 % Druck und 20 cm Abstand stark weniger)
 * @param lum Helligkeit der Farbe 0..1 (nur v4: helle Farben, z. B. Gelb, bekommen einen schärferen Rand, sonst wirkt er auf dem hellen Papier durchsichtig)
 */
export function sprayBrush(cap: { soft: number; grain: number }, distM: number, spit: number, tech: string = SPRAY_LATEST, trigger = 1, lum = 0): { soft: number; grain: number } {
  if (tech === 'v1') return { soft: cap.soft, grain: cap.grain };
  const near = Math.exp(-distM / 0.06);
  if (tech === 'v4') {
    const light = 1 - 0.4 * smooth(0.55, 0.9, lum);
    const soft = cap.soft * (0.25 + 1.15 * smooth(0.03, 0.30, distM)) * light;
    const base = 0.3 + 0.45 * Math.exp(-distM / 0.15);                                    // insgesamt seltener als v3 (0,45 + 0,6 …)
    const lowPressure = 1 - smooth(0.2, 0.6, trigger);
    const boost = 1 + 5 * spit * near + 3 * near * lowPressure;                           // nah und wenig Druck: mehr Spritzer
    const fade = 1 - 0.85 * smooth(0.4, 0.7, trigger) * smooth(0.2, 0.3, distM);          // ab 40 % Druck und 20 cm Abstand stark abnehmend
    return { soft, grain: SPRAY_V4_GRAIN_OFFSET + 0.6 * base * boost * fade };
  }
  const v3 = tech === 'v3';
  const soft = cap.soft * ((v3 ? 0.25 : 0.5) + (v3 ? 1.15 : 0.9) * smooth(0.03, 0.30, distM));
  const base = 0.45 + 0.6 * Math.exp(-distM / 0.18);
  return { soft, grain: (v3 ? SPRAY_V3_GRAIN_OFFSET : SPRAY_V2_GRAIN_OFFSET) + 0.6 * base * (1 + 5 * spit * near) };
}
