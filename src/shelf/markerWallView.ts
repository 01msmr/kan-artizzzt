import * as THREE from 'three';
import { MarkerWall, type MarkerField, type MarkerScale } from '../core/markerWall';
import { add, dot, scale, sub, type Vec3 } from '../core/vec';

export interface WallFrame { origin: Vec3; right: Vec3; up: Vec3; normal: Vec3 }

const PX_PER_M = 2000;
export const INK_COLOR = '#4f7cff';       // Skizzenblau: derselbe Marker schreibt auf Feldern und auf dem Poster
/** Dicker Marker: 10 mm Strichbreite. */
export const MARKER_WIDTH_M = 0.010;

/** Aufschrift auf dem Marker-Etikett (rotes Rechteck, weiße Schrift), Modellnummer und Zeile darunter. */
export const MARKER_LABEL = 'adding';
export const MARKER_MODEL = '800';
export const MARKER_SUBLINE = 'permanent marker';

/**
 * Schaft-Textur (ganzer Umfang × Länge, 448 × 552 px, Text entlang des Schafts): weißer Grund, rotes abgerundetes Etikett mit weißem Namen und Modellnummer,
 * dazu die blaue Zeile „permanent marker“ daneben. Vorlage: Edding-800-Foto des Nutzers (ohne Eckmarke).
 */
function barrelTexture(): THREE.CanvasTexture {
  const W = 448, H = 552;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f1f3f6'; g.fillRect(0, 0, W, H);
  const font = (px: number, wt = 800) => `${wt} ${px}px "Hanken Grotesk", Arial, sans-serif`;
  // rotes Etikett, abgerundet
  const lx = 70, ly = 70, lw = 176, lh = 440, r = 30;
  g.fillStyle = '#e63a1f';
  g.beginPath(); g.roundRect(lx, ly, lw, lh, r); g.fill();
  // Text läuft entlang des Schafts (nach oben lesbar von der Spitze zum Ende)
  g.save(); g.translate(lx + lw / 2, ly + lh / 2); g.rotate(Math.PI / 2);
  g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.textAlign = 'left';
  g.font = font(82); const nameW = g.measureText(MARKER_LABEL).width;
  g.font = font(82); const modelW = g.measureText(MARKER_MODEL).width;
  const gap = 22, total = nameW + gap + modelW, x0 = -total / 2;
  g.font = font(82); g.fillText(MARKER_LABEL, x0, 5);
  g.font = font(82); g.fillText(MARKER_MODEL, x0 + nameW + gap, 5);
  g.restore();
  // blaue Zeile daneben
  g.save(); g.translate(lx + lw + 52, ly + lh / 2); g.rotate(Math.PI / 2);
  g.fillStyle = '#1b2a86'; g.textBaseline = 'middle'; g.textAlign = 'center'; g.font = font(40, 700);
  g.fillText(MARKER_SUBLINE, 0, 0);
  g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Matcap (Kugelschattierung ohne Lichter): helle Stelle oben links, zum Rand dunkler. Gibt Zylindern Rundung, auch in der sonst unbeleuchteten Szene. */
let matcap: THREE.CanvasTexture | null = null;
function matcapTexture(): THREE.CanvasTexture {
  if (matcap) return matcap;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(46, 40, 4, 64, 64, 66);
  grad.addColorStop(0, '#ffffff'); grad.addColorStop(0.30, '#f2f2f2'); grad.addColorStop(0.65, '#bdbdbd'); grad.addColorStop(1, '#585858');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  matcap = new THREE.CanvasTexture(c); matcap.colorSpace = THREE.SRGBColorSpace;
  return matcap;
}

/**
 * Dicker Permanentmarker mit Keilspitze nach dem Vorbild eines Edding 800 (Länge ca. 15,5 cm, Ø 2,3 cm): schwarze, zweistufige Spitzenhalterung mit Keil-Filzspitze,
 * weißer Schaft mit rotem Etikett (weißer Schriftzug und Modellnummer) und blauer Zusatzzeile, dunkles Schaftende, kein Clip.
 * Spitze im Ursprung, Körper entlang +y. Die Schreibfarbe des Strichs ist Skizzenblau.
 */
export function makeMarkerMesh(): THREE.Group {
  const g = new THREE.Group();
  const mat = (c: number) => new THREE.MeshMatcapMaterial({ color: c, matcap: matcapTexture() });
  const part = (geo: THREE.BufferGeometry, color: number, y: number) => { const m = new THREE.Mesh(geo, mat(color)); m.position.y = y; g.add(m); return m; };
  const cyl = (r: number, h: number) => new THREE.CylinderGeometry(r, r, h, 40);
  // Keil-Filzspitze: Profil mit schräg geschnittenem Ende, in der Tiefe extrudiert
  const nib = new THREE.Shape();
  nib.moveTo(-0.0095, 0.0048); nib.lineTo(0.0095, 0); nib.lineTo(0.0095, 0.018); nib.lineTo(-0.0095, 0.018); nib.lineTo(-0.0095, 0.0048);
  const nibGeo = new THREE.ExtrudeGeometry(nib, { depth: 0.0062, bevelEnabled: false });
  nibGeo.translate(0, 0, -0.0031);
  g.add(new THREE.Mesh(nibGeo, mat(0x303136)));
  part(cyl(0.0088, 0.020), 0x2a2b30, 0.026);                         // schmale Halterung der Spitze
  part(cyl(0.0126, 0.004), 0x55565c, 0.038);                         // heller Ring an der Stufe
  part(cyl(0.0124, 0.026), 0x2a2b30, 0.053);                         // breite, glänzende schwarze Partie
  const white = mat(0xf1f3f6);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.0116, 0.0116, 0.092, 48), [new THREE.MeshMatcapMaterial({ map: barrelTexture(), matcap: matcapTexture() }), white, white]);
  barrel.position.y = 0.112; g.add(barrel);                           // weißer Schaft mit Etikett
  part(cyl(0.0117, 0.006), 0x55565c, 0.1615);                        // dunkles Schaftende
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
    g.fillStyle = '#f2ede0'; g.beginPath(); g.roundRect(0, 0, S, S, S * 0.08); g.fill();
    // Schablone: Beschriftung und Symbol blass, damit die Tinte darüber sichtbar bleibt
    g.fillStyle = 'rgba(40,50,56,0.55)'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `bold ${S * 0.42}px system-ui, sans-serif`; g.fillText(SYMBOLS[f.def.id] ?? '•', c, c - S * 0.08);
    g.font = `bold ${S * 0.13}px system-ui, sans-serif`; g.fillText(f.def.label, c, S * 0.86);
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
