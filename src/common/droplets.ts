/**
 * Sprühen als Tröpfchen (statt weichem Dichtefeld). Reine Rechnung ohne Engine, deterministisch aus Seed und Eingaben.
 *
 * Modell: Die Düse sitzt an der Spitze eines Kegels (halber Öffnungswinkel β, Profil mit weichem Rand). Jedes Tröpfchen fliegt auf einem
 * Strahl aus dem Kegel (Winkel θ zur Achse nach Profil · sinθ, Azimut gleichverteilt) und trifft die Wand dort, wo der Strahl sie schneidet.
 * Die Verteilung auf der Wand ergibt sich so von selbst: Menge ∝ Profil(θ) · cos φ / d² (wie im Dichtemodell, nur eben als Zufallsmuster).
 * Während eines Frames wandert die Düse vom Anfang zum Ende des Segments: die Tröpfchen verteilen sich auf diesen Weg (schnell = dünner).
 *
 * Gesamtmenge je Segment: Fläche aller Tröpfchen = Ω · dAchse² · ρ, mit der Deckung ρ = −ln(1 − flow) in der Achse (flow = Deckkraft pro Frame
 * wie im Dichtemodell; mehrere sich überdeckende Tröpfchen sättigen: 1 − e^(−ρ)).
 *
 * Auflösung: Die Pixel (≈ 0,8 mm) sind größer als die meisten Tröpfchen. Der Renderer verteilt sub-pixel-kleine Tröpfchen deshalb flächentreu
 * auf die Nachbarpixel (Deckung bleibt erhalten, das Korn entspricht der echten Poisson-Statistik); gröbere Tröpfchen (Spritzer) sind echte Scheiben.
 */

import { maskBlocks, maskLocal, type StencilMask } from '../core/stencils';
import { SPRAY_V2_GRAIN_OFFSET, SPRAY_V3_GRAIN_OFFSET, SPRAY_V4_GRAIN_OFFSET } from './spray';

export interface DropletConfig {
  /** Median des Tröpfchenradius (mm) der feinen Hauptmenge und Streuung (σ der Log-Normalverteilung). */
  medianMm: number; sigma: number;
  /** Anteil der Farbfläche, der als grobe Spritzer ankommt, und deren Radiusbereich (mm). */
  coarseShare: number; coarseMinMm: number; coarseMaxMm: number;
  /** Obergrenze je Segment. Darüber werden die Tröpfchen größer (Fläche bleibt erhalten). */
  maxPerSegment: number;
}

export const DEFAULT_DROPLETS: DropletConfig = {
  medianMm: 0.16, sigma: 0.45, coarseShare: 0.04, coarseMinMm: 0.5, coarseMaxMm: 1.6, maxPerSegment: 2500,
};

export interface ConeSegmentIn {
  ax: number; ay: number; bx: number; by: number;       // Treffpunkt der Achse am Anfang/Ende (Canvas-Pixel)
  poseA: readonly [number, number, number];              // Achsenkomponenten x, y und Düsenhöhe (Pixel)
  poseB: readonly [number, number, number];
  beta: number; reach: number; flow: number;
  /** Weichheit des Rands (0..1), wie `uSoft` des Dichtemodells. */
  soft: number;
  seed: number;
  pxPerM: number;
  /** Sprenkel-Stärke (Pinsel-`grain`, 0,6 = normal): bestimmt den Anteil grober Spritzer. Der Aufrufer koppelt sie an Abstand und Durchmischung (spray.ts, sprayBrush). */
  grain?: number;
  /** Schablonen zwischen Düse und Wand: Tröpfchen, die auf ihrem undurchlässigen Teil auftreffen, kommen nicht durch. */
  masks?: readonly StencilMask[];
}

/** Wachsender Puffer: je Tröpfchen x, y, Radius (Pixel). */
export class DropletBuffer {
  data = new Float32Array(3 * 4096);
  count = 0;
  push(x: number, y: number, r: number): void {
    if ((this.count + 1) * 3 > this.data.length) { const n = new Float32Array(this.data.length * 2); n.set(this.data); this.data = n; }
    const i = this.count++ * 3;
    this.data[i] = x; this.data[i + 1] = y; this.data[i + 2] = r;
  }
  /** Auf einer Schablone aufgefangene Tröpfchen: die Schablone und (u, v, Radius in m) je Tröpfchen. Der Aufrufer leert sie nach dem Weiterreichen. */
  blockedMask: StencilMask[] = [];
  blocked: number[] = [];
  clear(): void { this.count = 0; }
}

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

/** 32-Bit-Hash aus ganzen Zahlen (Seed + Position) für den Zufallsstrom eines Segments. */
export function hashSeed(...v: number[]): number {
  let h = 0x811c9dc5;
  for (const x of v) { h ^= (x | 0); h = Math.imul(h, 0x01000193); h ^= h >>> 15; }
  return h >>> 0;
}

const TABLE = 32;
/**
 * Streuung hinter der Schablone: Die Düse ist eine ideale Punktquelle, ein Tröpfchen fliegt also geradlinig bis zur Schablonenebene (hier wird entschieden, ob es
 * durchkommt). Auf dem Rest des Wegs zur Wand (Abstand zs) wird es von der mitgerissenen Luft seitlich abgelenkt: Seitenversatz ~ N(0, (SCATTER · zs)²).
 * Dichte der Tröpfchen steigt so von unter der Schablone zu neben ihr allmählich an (Tröpfchen bleiben scharf), die Breite des Übergangs wächst mit dem Abstand zur
 * Wand und ist an der Wand null (scharfe Kante).
 */
const SCATTER = 0.1;
/** Mitte des Kegels ist bis zu 1,5-mal dichter als der Rand (relativ zur Achse: Rand 0,67). */
const CENTER_BOOST = 0.5;
/** Unregelmäßigkeit: räumliches Rauschen (Zellen ≈ 4 mm und 10 mm, ortsfest) und flache Keulen im Azimut. Mittelwerte werden über mehr Tröpfchen ausgeglichen. */
const NOISE_A = 0.3, LOBE_A = 0.2;
const E_NOISE = 1 - NOISE_A * 0.5, E_LOBE = 1 / (1 + LOBE_A);
const ihash = (x: number, y: number): number => { let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** Ortsfestes Wertrauschen 0..1 (bilinear, zwei Größen): gleiche Stellen der Wand bleiben dichter oder dünner, egal wie oft man darüber sprüht. */
function valueNoise(x: number, y: number, cell1: number, cell2: number): number {
  const one = (cell: number) => {
    const gx = x / cell, gy = y / cell, ix = Math.floor(gx), iy = Math.floor(gy), fx = gx - ix, fy = gy - iy;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = ihash(ix, iy), b = ihash(ix + 1, iy), c = ihash(ix, iy + 1), d = ihash(ix + 1, iy + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
  return 0.6 * one(cell1) + 0.4 * one(cell2);
}
const fr = Math.fround;

/** Profil des Kegels: 1 im Kern, weicher Abfall zum Rand (Breite im Winkelraum: β · soft, mindestens ein Zwanzigstel). */
function profile(theta: number, beta: number, soft: number): number {
  const we = Math.max(beta * Math.max(soft, 0.05), 1e-6);
  const x = Math.min(1, Math.max(0, (theta - (beta - we)) / we));
  return 1 - x * x * (3 - 2 * x);
}

export interface DropletStats { count: number; area: number; expectedArea: number }

/**
 * Tröpfchen eines Segments erzeugen und an `out` anhängen. Eingaben werden auf Float32 gerundet (das Strichprotokoll speichert Float32,
 * so entstehen beim Wiederholen exakt dieselben Tröpfchen).
 */
export function generateDroplets(s: ConeSegmentIn, cfg: DropletConfig, out: DropletBuffer): DropletStats {
  const ax = fr(s.ax), ay = fr(s.ay), bx = fr(s.bx), by = fr(s.by);
  const pA = [fr(s.poseA[0]), fr(s.poseA[1]), fr(s.poseA[2])], pB = [fr(s.poseB[0]), fr(s.poseB[1]), fr(s.poseB[2])];
  const beta = fr(s.beta), reach = fr(s.reach), flow = fr(s.flow), soft = fr(s.soft);
  const masks = s.masks && s.masks.length ? s.masks : null;
  const stats: DropletStats = { count: 0, area: 0, expectedArea: 0 };
  if (!(flow > 0) || !(beta > 0)) return stats;
  const v2 = (s.grain ?? 0) >= SPRAY_V2_GRAIN_OFFSET - 0.5;          // Technik v2 (siehe spray.ts) oder v1 (altes Dichtemodell, kein Rauschen, kein Mitten-Schwerpunkt)
  const v3 = (s.grain ?? 0) >= SPRAY_V3_GRAIN_OFFSET - 0.5;                 // v3: wie v2, nah schärfer (spray.ts) und feinere Partikel
  const v4 = (s.grain ?? 0) >= SPRAY_V4_GRAIN_OFFSET - 0.5;                 // v4: wie v3, noch feinere Partikel (gleiche Fläche), Sprenkel siehe spray.ts
  const cBoost = v2 ? CENTER_BOOST : 0;

  // Profil-Tabelle (Gewicht je Winkelstufe: Profil · sinθ) und Raumwinkel
  const cdf = new Float64Array(TABLE + 1);
  const dth = beta / TABLE;
  let omega = 0;
  for (let i = 0; i < TABLE; i++) {
    const th = (i + 0.5) * dth;
    const w = profile(th, beta, soft) * Math.sin(th) * dth * (1 + cBoost * (1 - (i + 0.5) / TABLE)) / (1 + cBoost);   // Mitte voller, Rand dünner (Achse bleibt = Deckung ρ)
    omega += w; cdf[i + 1] = omega;
  }
  omega *= 2 * Math.PI;
  for (let i = 1; i <= TABLE; i++) cdf[i] /= cdf[TABLE];

  // Gesamtfläche aller Tröpfchen dieses Segments (Pixel²), mit mittlerer Düsenpose
  const hMid = Math.max((pA[2] + pB[2]) / 2, 1e-3);
  const axMid = (pA[0] + pB[0]) / 2, ayMid = (pA[1] + pB[1]) / 2;
  const azMid = Math.sqrt(Math.max(1 - axMid * axMid - ayMid * ayMid, 0.0025));
  const dAxis = hMid / azMid;
  const rho = -Math.log(1 - Math.min(flow, 0.98));
  const total = omega * dAxis * dAxis * rho;
  stats.expectedArea = total;

  const mmPx = s.pxPerM / 1000;
  const rng = mulberry32(hashSeed(s.seed, Math.round(ax * 16), Math.round(ay * 16), Math.round(bx * 16), Math.round(by * 16)));
  const gauss = (() => { let spare: number | null = null; return () => {
    if (spare !== null) { const v = spare; spare = null; return v; }
    const u = Math.max(rng(), 1e-12), v = rng();
    const m = Math.sqrt(-2 * Math.log(u)); spare = m * Math.sin(2 * Math.PI * v); return m * Math.cos(2 * Math.PI * v);
  }; })();

  const speckle = v2 ? (s.grain as number) - (v4 ? SPRAY_V4_GRAIN_OFFSET : v3 ? SPRAY_V3_GRAIN_OFFSET : SPRAY_V2_GRAIN_OFFSET) : 0.6;
  const coarseShare = v2 ? Math.min(0.45, cfg.coarseShare * Math.max(0.05, speckle / 0.6)) : cfg.coarseShare;       // Sprenkel: stärker bei kleinem Abstand und ungeschüttelt (spray.ts)
  const distM = hMid / s.pxPerM;
  const medScale = v2 ? (v4 ? 0.5 : v3 ? 0.8 : 1.2) - (v4 ? 0.17 : v3 ? 0.25 : 0.5) * Math.min(1, Math.max(0, (distM - 0.04) / 0.31)) : 1;                          // nah etwas gröbere, weiter weg feinere Partikel (kaum einzeln sichtbar)
  const comp = v2 ? 1 / (E_NOISE * E_LOBE) : 1;                                                                  // Ausgleich für die Ausdünnung unten
  const fineArea = total * comp * (1 - coarseShare), coarseArea = total * comp * coarseShare;
  const medPx = cfg.medianMm * medScale * mmPx;
  const meanFine = Math.PI * medPx * medPx * Math.exp(2 * cfg.sigma * cfg.sigma);     // E[π r²] der Log-Normalverteilung
  const c0 = cfg.coarseMinMm * mmPx, c1 = cfg.coarseMaxMm * mmPx;
  const meanCoarse = Math.PI * (c0 * c0 + c0 * c1 + c1 * c1) / 3;

  let nFine = fineArea / meanFine, nCoarse = coarseArea / meanCoarse;
  let grow = 1;
  if (nFine > cfg.maxPerSegment) { grow = Math.sqrt(nFine / cfg.maxPerSegment); nFine = cfg.maxPerSegment; }
  const stoch = (n: number) => Math.floor(n) + (rng() < n - Math.floor(n) ? 1 : 0);
  nFine = stoch(nFine); nCoarse = stoch(nCoarse);

  const emit = (r: number) => {
    const t = rng();
    const hx = ax + (bx - ax) * t, hy = ay + (by - ay) * t;
    const px = pA[0] + (pB[0] - pA[0]) * t, py = pA[1] + (pB[1] - pA[1]) * t, ph = Math.max(pA[2] + (pB[2] - pA[2]) * t, 1e-3);
    const az = Math.sqrt(Math.max(1 - px * px - py * py, 0.0025));
    const dA = ph / az;
    let nx = hx - dA * px, ny = hy - dA * py;                       // Düse (Fußpunkt), Höhe ph
    // Winkel nach Tabelle (Inverse der Verteilungsfunktion, linear in der Stufe)
    const u = rng();
    let k = 0; while (k < TABLE - 1 && cdf[k + 1] < u) k++;
    const f = (u - cdf[k]) / Math.max(cdf[k + 1] - cdf[k], 1e-12);
    const th = (k + f) * dth;
    const psi = 2 * Math.PI * rng();
    // Achse (px, py, −az) und zwei dazu senkrechte Vektoren (skalar gerechnet: keine Allokation je Tröpfchen, schont den GC)
    const norm = Math.hypot(px, py, az);
    const a0 = px / norm, a1 = py / norm, a2 = -az / norm;
    // e1 = normalize(cross(A, ez)); ist A parallel zu ez, dann ex
    let ux = a1, uy = -a0;
    let ul = Math.hypot(ux, uy);
    if (ul < 1e-6) { ux = 1; uy = 0; ul = 1; }
    const e10 = ux / ul, e11 = uy / ul;                              // e1.z = 0
    const e20 = -a2 * e11, e21 = a2 * e10, e22 = a0 * e11 - a1 * e10;
    const ct = Math.cos(th), st = Math.sin(th), cp = Math.cos(psi), sp = Math.sin(psi);
    const dx = a0 * ct + st * (cp * e10 + sp * e20);
    const dy = a1 * ct + st * (cp * e11 + sp * e21);
    const dz = a2 * ct + st * (sp * e22);
    if (dz > -1e-4) return;                                         // fliegt von der Wand weg (offener Kegel): trifft nie
    const sdist = ph / -dz;
    const wx = nx + dx * sdist, wy = ny + dy * sdist;
    if (Math.hypot(wx - hx, wy - hy) > reach) return;               // außerhalb der Reichweite (Begrenzung der Spur)
    // leicht unregelmäßiger Kegel: ortsfestes Rauschen und flache Keulen im Azimut (langsam wechselnd mit der Lage der Düse)
    if (v2 && rng() > 1 - NOISE_A * (1 - valueNoise(wx, wy, 4 * mmPx, 10 * mmPx))) return;
    const ph1 = !v2 ? 0 : ihash(Math.round(hx / (24 * mmPx)), Math.round(hy / (24 * mmPx))) * 6.2832;
    const lobe = 0.5 * Math.sin(2 * psi + ph1) + 0.3 * Math.sin(3 * psi + 1.7 * ph1) + 0.2 * Math.sin(5 * psi + 2.3 * ph1);
    if (v2 && rng() > (1 + LOBE_A * lobe) / (1 + LOBE_A)) return;
    let scatterPx = 0;                                              // Streuung dieses Tröpfchens (nur an der Kante einer Schablone, siehe SCATTER)
    if (masks) {                                                    // Strahl ↔ Schablonenebene (Höhe zs über der Wand)
      for (const m of masks) {
        if (m.zs >= ph) continue;                                   // Schablone hinter der Düse: wirkt nicht
        const k = (ph - Math.max(m.zs, 0)) / ph;
        const sx = nx + (wx - nx) * k, sy = ny + (wy - ny) * k;
        if (maskBlocks(m, sx, sy)) {
          if (m.paint) { const [u, v] = maskLocal(m, sx, sy); out.blockedMask.push(m); out.blocked.push(u, v, r / s.pxPerM); }
          return;
        }
        const sg = SCATTER * Math.max(m.zs, 0), d = 5 * sg;           // nur Tröpfchen nahe der Kante dieser Schablone werden von ihr beeinflusst
        if (sg > 0.25 && sg > scatterPx && (maskBlocks(m, sx + d, sy) || maskBlocks(m, sx - d, sy) || maskBlocks(m, sx, sy + d) || maskBlocks(m, sx, sy - d))) scatterPx = sg;
      }
    }
    if (scatterPx > 0) { out.push(wx + gauss() * scatterPx, wy + gauss() * scatterPx, r); stats.count++; stats.area += Math.PI * r * r; return; }
    out.push(wx, wy, r);
    stats.count++; stats.area += Math.PI * r * r;
  };

  for (let i = 0; i < nFine; i++) emit(Math.min(Math.exp(Math.log(medPx) + cfg.sigma * gauss()), 0.6 * mmPx) * grow);
  for (let i = 0; i < nCoarse; i++) emit(c0 + (c1 - c0) * rng());
  return stats;
}
