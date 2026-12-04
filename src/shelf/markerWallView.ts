import * as THREE from 'three';
import { MarkerWall, type MarkerField, type MarkerScale } from '../core/markerWall';
import { add, dot, scale, sub, type Vec3 } from '../core/vec';

export interface WallFrame { origin: Vec3; right: Vec3; up: Vec3; normal: Vec3 }

import { isKeyId, NAME_DISPLAY } from '../core/nameKeys';
const PX_PER_M = 2000;
export const INK_COLOR = '#4f7cff';       // Skizzenblau: derselbe Marker schreibt auf Feldern und auf dem Poster
/** Dicker Marker: 10 mm Strichbreite. */
export const MARKER_WIDTH_M = 0.010;

/** Aufschrift auf dem Marker-Etikett (rotes Rechteck, weiße Schrift), Modellnummer und Zeile darunter. */
export const MARKER_LABEL = 'adding';
export const MARKER_MODEL = '800';
export const MARKER_SUBLINE = 'permanent marker';

const SRGB = THREE.SRGBColorSpace;
const canvas2d = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')!] as const; };

/**
 * Schaft-Textur (ganzer Umfang × Länge, 640 × 800 px, Text entlang des Schafts): leicht bläulich-weißer Grund, großes rotes abgerundetes Etikett mit weißem Namen,
 * ® und Modellnummer, dazu die blaue Zeile „permanent marker“. Vorlage: Edding-800-Foto des Nutzers (ohne Eckmarke).
 */
function barrelTexture(): THREE.CanvasTexture {
  const W = 640, H = 800;
  const [c, g] = canvas2d(W, H);
  const t = new THREE.CanvasTexture(c); t.colorSpace = SRGB; t.anisotropy = 8;
  const FAMILY = '"Nunito Marker", "Arial Black", Arial, sans-serif';       // Nunito Black: runde, sehr fette Schrift, nah an der Vorlage
  const draw = () => {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#eef2f7'; g.fillRect(0, 0, W, H);
    const font = (px: number, wt = 900) => `${wt} ${px}px ${FAMILY}`;
    // Etikett wie im Foto: schmal und lang (≈ 5:1), ≈ 70° des Umfangs breit, fast über die ganze Schaftlänge; die blaue Zeile steht darunter
    const lw = 128, lx = 316, ly = 36, lh = 728, r = 30;
    const grad = g.createLinearGradient(lx, 0, lx + lw, 0);
    grad.addColorStop(0, '#d8341b'); grad.addColorStop(0.5, '#ee4022'); grad.addColorStop(1, '#d8341b');
    g.fillStyle = grad; g.beginPath(); g.roundRect(lx, ly, lw, lh, r); g.fill();
    // Name, ® und Modellnummer entlang des Schafts, von der Spitze zum Ende lesbar. Die Schrift im Foto ist deutlich breiter als normale Rundschriften:
    // Höhe aus der Etikettbreite (Ziffern ≈ 62 % davon), die Zeile wird in der Länge auf ≈ 93 % des Etiketts gedehnt und mit feiner Kontur gefettet.
    g.save(); g.translate(lx + lw / 2, ly + lh / 2); g.rotate(-Math.PI / 2);
    g.fillStyle = '#ffffff'; g.strokeStyle = '#ffffff'; g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.lineJoin = 'round';
    (g as any).letterSpacing = '0px';
    const em = Math.min(lw * 0.62 / 0.72, 120);                                                   // Nunito: Ziffernhöhe ≈ 0,72 em
    g.font = font(em); const nameW0 = g.measureText(MARKER_LABEL).width, modelW0 = g.measureText(MARKER_MODEL).width;
    g.font = font(em * 0.24); const regW0 = g.measureText('®').width;
    const gap0 = em * 0.16, total0 = nameW0 + regW0 + gap0 + modelW0;
    const xs = (lh * 0.93) / total0;                                                              // horizontal dehnen, bis die Zeile das Etikett füllt
    g.scale(xs, 1);
    const x0 = -total0 / 2, base = em * 0.36, bold = em * 0.035;
    g.lineWidth = bold;
    g.font = font(em); g.fillText(MARKER_LABEL, x0, base); g.strokeText(MARKER_LABEL, x0, base);
    g.font = font(em * 0.24); g.fillText('®', x0 + nameW0 + 2, base - em * 0.44);
    g.font = font(em); g.fillText(MARKER_MODEL, x0 + nameW0 + regW0 + gap0, base); g.strokeText(MARKER_MODEL, x0 + nameW0 + regW0 + gap0, base);
    g.restore();
    // blaue Zeile neben dem Etikett
    g.save(); g.translate(lx + lw + 52, ly + lh / 2); g.rotate(-Math.PI / 2);
    g.fillStyle = '#1c2a86'; g.textBaseline = 'middle'; g.textAlign = 'center'; (g as any).letterSpacing = '1px'; g.font = font(48, 800);
    g.fillText(MARKER_SUBLINE, 0, 0);
    g.restore();
    t.needsUpdate = true;
  };
  draw();
  if (typeof document !== 'undefined' && document.fonts) void document.fonts.load('900 100px "Nunito Marker"').then(draw).catch(() => { /* Ersatzschrift bleibt */ });
  return t;
}

/**
 * Matcaps (Kugelschattierung ohne Lichter, Szene hat keine): geben Zylindern Rundung und Glanz.
 * 'white' glänzender heller Kunststoff, 'black' glänzend schwarz mit Lichtreflex und Randlicht, 'felt' mattes Filz.
 */
const matcaps = new Map<string, THREE.CanvasTexture>();
function matcapTexture(kind: 'white' | 'black' | 'felt'): THREE.CanvasTexture {
  const hit = matcaps.get(kind);
  if (hit) return hit;
  const N = 256, [c, g] = canvas2d(N, N);
  const stops: Record<string, [number, string][]> = {
    white: [[0, '#ffffff'], [0.35, '#f4f6f9'], [0.7, '#cfd5dd'], [1, '#7d838c']],
    black: [[0, '#6b6e75'], [0.25, '#2c2e33'], [0.7, '#121316'], [1, '#050506']],
    felt: [[0, '#4a4b50'], [0.5, '#2b2c30'], [1, '#101012']],
  };
  const grad = g.createRadialGradient(N * 0.36, N * 0.3, N * 0.02, N / 2, N / 2, N * 0.52);
  for (const [o, col] of stops[kind]) grad.addColorStop(o, col);
  g.fillStyle = grad; g.fillRect(0, 0, N, N);
  if (kind === 'black') {                                                                   // Lichtreflex und Randlicht rechts, wie im Foto
    const hl = g.createRadialGradient(N * 0.34, N * 0.28, 2, N * 0.34, N * 0.28, N * 0.2);
    hl.addColorStop(0, 'rgba(255,255,255,0.95)'); hl.addColorStop(0.5, 'rgba(255,255,255,0.35)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = hl; g.fillRect(0, 0, N, N);
    const rim = g.createLinearGradient(N * 0.78, 0, N * 0.95, 0);
    rim.addColorStop(0, 'rgba(120,130,150,0)'); rim.addColorStop(0.5, 'rgba(120,130,150,0.45)'); rim.addColorStop(1, 'rgba(120,130,150,0)');
    g.fillStyle = rim; g.fillRect(0, 0, N, N);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = SRGB;
  matcaps.set(kind, t);
  return t;
}

/** Drehkörper um die y-Achse aus einem Profil (Radius, Höhe), unten (Spitze) beginnend. */
const lathe = (profile: [number, number][], segs = 64) => new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segs);

/**
 * Dicker Permanentmarker mit Keilspitze nach dem Vorbild eines Edding 800 (Länge ca. 16,6 cm, Ø 2,7 cm, Spitzenpartie ≈ 36 % der Länge): schwarze, zweistufige Spitzenhalterung mit abgerundeten Kanten
 * und glänzendem Lichtreflex, Keil-Filzspitze mit Fase, weißer Schaft mit großem rotem Etikett (weißer Schriftzug, ® und Modellnummer) und blauer Zusatzzeile, Schaftende
 * mit Metallring, kein Clip. Spitze im Ursprung, Körper entlang +y. Die Schreibfarbe des Strichs ist Skizzenblau.
 */
export function makeMarkerMesh(): THREE.Group {
  const g = new THREE.Group();
  const mat = (kind: 'white' | 'black' | 'felt', extra: THREE.MeshMatcapMaterialParameters = {}) => new THREE.MeshMatcapMaterial({ matcap: matcapTexture(kind), ...extra });
  const R = 0.0135;                                                           // Schaftradius (Ø 2,7 cm wie im Foto: Länge/Durchmesser ≈ 6)
  // Keil-Filzspitze (Breite ≈ halber Durchmesser): schräg geschnittenes Profil, in der Tiefe extrudiert, mit feiner Fase
  const nib = new THREE.Shape(), nw = 0.0086, nh = 0.0220;
  nib.moveTo(-nw, 0.0060); nib.lineTo(nw, 0.0008); nib.lineTo(nw, nh); nib.lineTo(-nw, nh); nib.lineTo(-nw, 0.0060);
  const nibGeo = new THREE.ExtrudeGeometry(nib, { depth: 0.0050, bevelEnabled: true, bevelSize: 0.0007, bevelThickness: 0.0007, bevelSegments: 2 });
  nibGeo.translate(0, 0, -0.0025);
  g.add(new THREE.Mesh(nibGeo, mat('felt')));
  // Spitzenhalterung: Hals (≈ 70 % des Durchmessers), Absatz mit Ring, breite glänzende Partie; alle Kanten abgerundet
  const holder: [number, number][] = [
    [0.0001, 0.0150], [0.0072, 0.0150], [0.0090, 0.0162], [0.0095, 0.0180], [0.0095, 0.0300], [0.0108, 0.0316], [0.0122, 0.0328], [0.0136, 0.0338],
    [0.0141, 0.0350], [0.0141, 0.0390], [0.0137, 0.0398], [0.0133, 0.0404], [0.0136, 0.0420], [0.0137, 0.0560], [0.0134, 0.0584], [0.0126, 0.0600], [0.0001, 0.0600],
  ];
  g.add(new THREE.Mesh(lathe(holder), mat('black', { side: THREE.DoubleSide })));
  // weißer Schaft mit Etikett: gerader Teil als echter Zylinder (gleichmäßige Textur), Enden abgerundet
  const bodyBottom = 0.0625, bodyTop = 0.1585;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(R, R, bodyTop - bodyBottom, 96, 1, true), mat('white', { map: barrelTexture() }));
  body.position.y = (bodyBottom + bodyTop) / 2; g.add(body);
  g.add(new THREE.Mesh(lathe([[0.0001, 0.0590], [R - 0.0010, 0.0590], [R - 0.0002, 0.0600], [R, bodyBottom]], 96), mat('white')));
  g.add(new THREE.Mesh(lathe([[R, bodyTop], [R - 0.0003, 0.1610], [R - 0.0012, 0.1625], [0.0001, 0.1625]], 96), mat('white')));
  // Schaftende: dunkler Ring und Kappe
  g.add(new THREE.Mesh(lathe([[0.0001, 0.1622], [R - 0.0012, 0.1622], [R - 0.0006, 0.1636], [R - 0.0006, 0.1654], [R - 0.0020, 0.1664], [0.0001, 0.1664]]), mat('black')));
  return g;
}

/** Tafel mit Marker-Feldern und der Mappe (Poster hineinschieben speichert es). */
export class MarkerWallView {
  readonly group = new THREE.Group();
  /** Mitte der Mappe, lokal zur Tafel. */
  readonly mappeLocal: Vec3;
  readonly mappeRadius = 0.24;
  private panels = new Map<string, { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; rev: number; done: number }>();
  private scalePanels = new Map<string, { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; rev: number }>();
  private mappe: THREE.Mesh;
  private display: { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; text: string; hint: string } | null = null;

  constructor(readonly wall: MarkerWall, readonly frame: WallFrame, mappeLocal: Vec3) {
    this.mappeLocal = mappeLocal;
    const v = (a: Vec3) => new THREE.Vector3(a[0], a[1], a[2]);
    this.group.matrixAutoUpdate = false;
    this.group.matrix.makeBasis(v(frame.right), v(frame.up), v(frame.normal)).setPosition(v(frame.origin));
    this.group.matrixWorldNeedsUpdate = true;

    const rects = [
      ...wall.fields.map((f) => ({ x0: f.def.x - f.def.size / 2, x1: f.def.x + f.def.size / 2, y0: f.def.y - f.def.size / 2, y1: f.def.y + f.def.size / 2 })),
      ...wall.scales.map((c) => ({ x0: c.def.x - c.def.w / 2, x1: c.def.x + c.def.w / 2, y0: c.def.y - c.def.h / 2, y1: c.def.y + c.def.h / 2 })),
    ];
    const hasKeys = wall.fields.some((f) => isKeyId(f.def.id));
    if (hasKeys) rects.push({ x0: NAME_DISPLAY.x - NAME_DISPLAY.w / 2, x1: NAME_DISPLAY.x + NAME_DISPLAY.w / 2, y0: NAME_DISPLAY.y - NAME_DISPLAY.h / 2, y1: NAME_DISPLAY.y + NAME_DISPLAY.h / 2 });
    const bx0 = Math.min(...rects.map((r) => r.x0)) - 0.025, bx1 = Math.max(...rects.map((r) => r.x1)) + 0.025;
    const by0 = Math.min(...rects.map((r) => r.y0)) - 0.03, by1 = Math.max(...rects.map((r) => r.y1)) + 0.03;
    const board = new THREE.Mesh(new THREE.PlaneGeometry(bx1 - bx0, by1 - by0), new THREE.MeshBasicMaterial({ color: 0x37474f }));
    board.position.set((bx0 + bx1) / 2, (by0 + by1) / 2, 0.002);
    this.group.add(board);

    for (const f of wall.fields) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = Math.round(f.def.size * PX_PER_M);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(f.def.size, f.def.size), new THREE.MeshBasicMaterial({ map: tex }));
      m.position.set(f.def.x, f.def.y, 0.004);
      this.group.add(m);
      this.panels.set(f.def.id, { canvas, tex, rev: -1, done: -2 });
    }

    for (const c of wall.scales) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(c.def.w * PX_PER_M); canvas.height = Math.round(c.def.h * PX_PER_M);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(c.def.w, c.def.h), new THREE.MeshBasicMaterial({ map: tex }));
      m.position.set(c.def.x, c.def.y, 0.004);
      this.group.add(m);
      this.scalePanels.set(c.def.id, { canvas, tex, rev: -1 });
    }

    if (hasKeys) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(NAME_DISPLAY.w * PX_PER_M); canvas.height = Math.round(NAME_DISPLAY.h * PX_PER_M);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(NAME_DISPLAY.w, NAME_DISPLAY.h), new THREE.MeshBasicMaterial({ map: tex }));
      m.position.set(NAME_DISPLAY.x, NAME_DISPLAY.y, 0.004);
      this.group.add(m);
      this.display = { canvas, tex, text: '\u0000', hint: '\u0000' };
    }

    // Mappe: aufgestellte Kartonmappe mit Beschriftung
    const label = document.createElement('canvas'); label.width = 256; label.height = 340;
    const g = label.getContext('2d')!;
    g.fillStyle = '#c9a66b'; g.fillRect(0, 0, 256, 340);
    g.fillStyle = '#b08d57'; g.fillRect(0, 0, 256, 44);
    g.fillStyle = '#3e2f1c'; g.font = 'bold 40px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText('MAPPE', 128, 190);
    g.font = '26px system-ui, sans-serif'; g.fillText('Poster hierher', 128, 232); g.fillText('= speichern', 128, 266);
    const tex = new THREE.CanvasTexture(label); tex.colorSpace = THREE.SRGBColorSpace;
    this.mappe = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.345), new THREE.MeshBasicMaterial({ map: tex }));
    this.mappe.position.set(mappeLocal[0], mappeLocal[1], 0.006);
    this.group.add(this.mappe);
    this.sync();
  }

  toLocal(world: Vec3): Vec3 {
    const d = sub(world, this.frame.origin);
    return [dot(d, this.frame.right), dot(d, this.frame.up), dot(d, this.frame.normal)];
  }
  toWorld(local: Vec3): Vec3 {
    return add(add(add(this.frame.origin, scale(this.frame.right, local[0])), scale(this.frame.up, local[1])), scale(this.frame.normal, local[2]));
  }

  setMappeHot(on: boolean): void { this.mappe.scale.setScalar(on ? 1.08 : 1); }

  /** Anzeige über der Namens-Tastatur: große Zeile (Name) und kleine Zeile (Hinweis, mit „!“ vorn orange). Zeichnet nur bei Änderung. */
  setDisplay(text: string, hint: string): void {
    const d = this.display;
    if (!d || (d.text === text && d.hint === hint)) return;
    d.text = text; d.hint = hint;
    const g = d.canvas.getContext('2d')!, W = d.canvas.width, H = d.canvas.height;
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#f2ede0'; g.beginPath(); g.roundRect(0, 0, W, H, H * 0.14); g.fill();
    g.textBaseline = 'middle'; g.textAlign = 'left';
    g.fillStyle = 'rgba(40,50,56,0.95)'; g.font = `bold ${H * 0.5}px system-ui, sans-serif`;
    g.fillText(text, W * 0.02, H * 0.36);
    g.fillStyle = hint.startsWith('!') ? '#c24e00' : 'rgba(40,50,56,0.7)'; g.font = `${H * 0.24}px system-ui, sans-serif`;
    g.fillText(hint.replace(/^!/, ''), W * 0.02, H * 0.82);
    d.tex.needsUpdate = true;
  }

  /** Nur neu zeichnen, wenn sich Tinte oder Zustand geändert haben. */
  sync(): void {
    for (const c of this.wall.scales) {
      const p = this.scalePanels.get(c.def.id)!;
      if (p.rev === c.rev) continue;
      p.rev = c.rev;
      this.drawScale(c, p.canvas);
      p.tex.needsUpdate = true;
    }
    for (const f of this.wall.fields) {
      const p = this.panels.get(f.def.id)!;
      const doneKey = f.done ? Math.floor(f.doneT * 30) : -1;
      if (p.rev === f.rev && p.done === doneKey) continue;
      p.rev = f.rev; p.done = doneKey;
      this.draw(f, p.canvas);
      p.tex.needsUpdate = true;
    }
  }

  private draw(f: MarkerField, canvas: HTMLCanvasElement): void {
    const g = canvas.getContext('2d')!, S = canvas.width, c = S / 2;
    g.clearRect(0, 0, S, S);
    const key = isKeyId(f.def.id);
    g.fillStyle = key ? '#3b4249' : '#f2ede0'; g.beginPath(); g.roundRect(0, 0, S, S, S * (key ? 0.16 : 0.08)); g.fill();
    // Schablone: Beschriftung und Symbol blass, damit die Tinte darüber sichtbar bleibt
    g.fillStyle = key ? 'rgba(245,245,245,0.92)' : 'rgba(40,50,56,0.55)'; g.textAlign = 'center'; g.textBaseline = 'middle';
    if (isKeyId(f.def.id)) { g.font = `${S * 0.55}px system-ui, sans-serif`; g.fillText(f.def.label, c, c + S * 0.03); }
    else {
      g.font = `bold ${S * 0.42}px system-ui, sans-serif`; g.fillText(SYMBOLS[f.def.id] ?? '•', c, c - S * 0.08);
      g.font = `bold ${S * 0.13}px system-ui, sans-serif`; g.fillText(f.def.label, c, S * 0.86);
    }
    const fade = f.done ? Math.max(0, 1 - f.doneT / 0.7) : 1;
    g.globalAlpha = fade; g.strokeStyle = INK_COLOR; g.lineCap = 'round'; g.lineWidth = MARKER_WIDTH_M * PX_PER_M;
    for (const s of f.ink) {
      g.beginPath();
      g.moveTo(c + s.a[0] * PX_PER_M, c - s.a[1] * PX_PER_M);
      g.lineTo(c + s.b[0] * PX_PER_M + 0.01, c - s.b[1] * PX_PER_M);
      g.stroke();
    }
    g.globalAlpha = 1;
    // Kein Ring, keine Leiste: Die Füllung selbst ist der Fortschritt, bestätigt wird erst bei Erreichen der Schwelle (grün).
    if (f.done) { g.fillStyle = `rgba(67,160,71,${0.55 * fade})`; g.beginPath(); g.roundRect(0, 0, S, S, S * 0.08); g.fill(); }
  }

  /** Balken: Beschriftung und Wert oben, darunter die mit Tinte gefüllte Skala mit Stufenmarken. */
  private drawScale(c: MarkerScale, canvas: HTMLCanvasElement): void {
    const g = canvas.getContext('2d')!, W = canvas.width, H = canvas.height;
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#f2ede0'; g.beginPath(); g.roundRect(0, 0, W, H, H * 0.14); g.fill();
    const shown = c.shown, n = c.steps;
    const barY = H * 0.5, barH = H * 0.42, x0 = W * 0.04, x1 = W * 0.96;
    g.fillStyle = 'rgba(40,50,56,0.9)'; g.textBaseline = 'middle';
    g.font = `bold ${H * 0.28}px system-ui, sans-serif`;
    g.textAlign = 'left'; g.fillText(c.def.label, x0, H * 0.24);
    g.textAlign = 'right'; g.fillStyle = c.pending !== null ? '#c24e00' : 'rgba(40,50,56,0.9)'; g.fillText(c.def.labels[shown], x1, H * 0.24);
    g.fillStyle = 'rgba(0,0,0,0.14)'; g.beginPath(); g.roundRect(x0, barY, x1 - x0, barH, barH / 2); g.fill();
    const fx = x0 + (n > 1 ? shown / (n - 1) : 1) * (x1 - x0);
    if (shown > 0 || n === 1) { g.fillStyle = INK_COLOR; g.beginPath(); g.roundRect(x0, barY, Math.max(barH, fx - x0), barH, barH / 2); g.fill(); }
    g.strokeStyle = 'rgba(40,50,56,0.55)'; g.lineWidth = 2;
    for (let i = 0; i < n; i++) { const x = x0 + (n > 1 ? i / (n - 1) : 0) * (x1 - x0); g.beginPath(); g.moveTo(x, barY + barH * 0.7); g.lineTo(x, barY + barH); g.stroke(); }
  }

  dispose(): void { this.group.removeFromParent(); }
}

const SYMBOLS: Record<string, string> = { save: '⬇', undo: '↶', redo: '↷' };
