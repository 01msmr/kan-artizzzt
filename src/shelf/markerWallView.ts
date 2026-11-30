import * as THREE from 'three';
import { MarkerWall, type MarkerField } from '../core/markerWall';
import { add, dot, scale, sub, type Vec3 } from '../core/vec';

export interface WallFrame { origin: Vec3; right: Vec3; up: Vec3; normal: Vec3 }

const PX_PER_M = 2000;
export const INK_COLOR = '#ff7a1a';
/** Dicker Marker: 10 mm Strichbreite. */
export const MARKER_WIDTH_M = 0.010;

/** Dicker Marker (Mesh, Spitze im Ursprung, Körper entlang +y). */
export function makeMarkerMesh(): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.0125, 0.0125, 0.12, 16), new THREE.MeshBasicMaterial({ color: 0xeceff1 }));
  body.position.y = 0.075;
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.0125, 0.015, 16), new THREE.MeshBasicMaterial({ color: INK_COLOR }));
  tip.position.y = 0.0075;
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.0135, 0.0135, 0.04, 16), new THREE.MeshBasicMaterial({ color: INK_COLOR }));
  cap.position.y = 0.14;
  g.add(body, tip, cap);
  return g;
}

/** Tafel mit Marker-Feldern und der Mappe (Poster hineinschieben speichert es). */
export class MarkerWallView {
  readonly group = new THREE.Group();
  /** Mitte der Mappe, lokal zur Tafel. */
  readonly mappeLocal: Vec3;
  readonly mappeRadius = 0.24;
  private panels = new Map<string, { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; rev: number; done: number }>();
  private mappe: THREE.Mesh;

  constructor(readonly wall: MarkerWall, readonly frame: WallFrame, mappeLocal: Vec3) {
    this.mappeLocal = mappeLocal;
    const v = (a: Vec3) => new THREE.Vector3(a[0], a[1], a[2]);
    this.group.matrixAutoUpdate = false;
    this.group.matrix.makeBasis(v(frame.right), v(frame.up), v(frame.normal)).setPosition(v(frame.origin));
    this.group.matrixWorldNeedsUpdate = true;

    const xs = wall.fields.map((f) => f.def.x), ys = wall.fields.map((f) => f.def.y);
    const half = Math.max(...wall.fields.map((f) => f.def.size)) / 2;
    const bx0 = Math.min(...xs) - half - 0.025, bx1 = Math.max(...xs) + half + 0.025, by0 = Math.min(...ys) - half - 0.03, by1 = Math.max(...ys) + half + 0.03;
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

  dispose(): void { this.group.removeFromParent(); }
}

const SYMBOLS: Record<string, string> = { save: '⬇', undo: '↶', redo: '↷' };
