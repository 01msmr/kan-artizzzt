import * as THREE from 'three';
import { premultipliedMaterial, SegmentPainter } from '../common/painter';
import { PaintSession } from './paintSession';
import { corner, rayPlane, toUV, type Corner, type PosterRect } from '../core/posterMath';
import { distance, type Vec3 } from '../core/vec';

export const CORNERS: Corner[] = ['topLeft', 'topRight', 'bottomLeft', 'bottomRight'];
const MAX_TEX = 2048;
const MAX_PX_PER_M = 1280;
const WALL_OFFSET = 0.003; // gegen Z-Fighting

export interface PosterHit {
  t: number;
  point: Vec3;
  uv: { u: number; v: number };
  px: { x: number; y: number };
}

const v3 = (a: Vec3) => new THREE.Vector3(a[0], a[1], a[2]);

/**
 * Ein an der Wand befestigtes Poster beliebiger Ausrichtung: Papier, Farbschicht (RenderTarget), vier Klebestreifen, Eck-Griffe.
 * Die Lage kommt aus einem `PosterRect` (src/core/posterMath.ts), Treffer und UV werden mit derselben Kernmathe berechnet.
 */
export class PlacedPoster {
  readonly group = new THREE.Group();
  painter!: SegmentPainter;
  /** Vorzeichnung: eigene Fläche unter der Farbe, kommt nicht in den Export. */
  sketchPainter!: SegmentPainter;
  /** Striche, Undo/Redo und Drips dieses Posters. */
  paint!: PaintSession;
  pxPerM = 0;
  locked = false;
  /** Wurde auf die Vorzeichnung gezeichnet? (nur dann wird sie mitgespeichert) */
  hasSketch = false;
  /** Für die Galerie: stabile Id, Name, Anlegezeitpunkt. */
  id = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `p${Date.now()}${Math.floor(Math.random() * 1e6)}`;
  createdAt = Date.now();
  name = `Poster ${new Date().toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}`;
  private paper: THREE.Mesh;
  private paintMesh: THREE.Mesh;
  private sketchMesh: THREE.Mesh;
  private tapes: THREE.Mesh[] = [];
  private handles = new Map<Corner, THREE.Mesh>();
  private tapePatches: THREE.Mesh[] = [];
  private wallTex: { tex: THREE.Texture; W: number; H: number } | null = null;
  private slapT = -1;
  private hovered: Corner | null = null;

  constructor(private renderer: THREE.WebGLRenderer, public rect: PosterRect) {
    this.group.matrixAutoUpdate = false;
    const unit = new THREE.PlaneGeometry(1, 1);
    this.paper = new THREE.Mesh(unit, new THREE.MeshBasicMaterial({ color: 0xf4f1ea }));
    this.paper.position.z = -0.0005;
    this.paintMesh = new THREE.Mesh(unit, premultipliedMaterial());
    this.sketchMesh = new THREE.Mesh(unit, premultipliedMaterial());
    this.paper.renderOrder = 0; this.sketchMesh.renderOrder = 1; this.paintMesh.renderOrder = 2;     // Papier, Vorzeichnung, Farbe
    this.group.add(this.paper, this.sketchMesh, this.paintMesh);

    const tapeGeo = new THREE.PlaneGeometry(0.07, 0.022);
    for (let i = 0; i < 4; i++) {
      const tape = new THREE.Mesh(tapeGeo, new THREE.MeshBasicMaterial({ color: 0xe8d9a0, transparent: true, opacity: 0.9 }));
      this.tapes.push(tape);
      this.group.add(tape);
    }
    const ring = new THREE.RingGeometry(0.022, 0.034, 24);
    for (const c of CORNERS) {
      const h = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ color: 0x4fc3f7, transparent: true, opacity: 0.8, depthTest: false }));
      h.renderOrder = 10;
      this.handles.set(c, h);
      this.group.add(h);
    }
    this.setRect(rect);
    this.reallocate();
  }

  /** Lage/Größe ändern (ohne Textur neu anzulegen, z. B. während des Ziehens). */
  setRect(rect: PosterRect): void {
    this.rect = rect;
    const { right, up, normal, center, width, height } = rect;
    const o = v3(center).addScaledVector(v3(normal), WALL_OFFSET);
    this.group.matrix.makeBasis(v3(right), v3(up), v3(normal)).setPosition(o);
    this.group.matrixWorldNeedsUpdate = true;
    for (const m of [this.paper, this.sketchMesh, this.paintMesh]) m.scale.set(width, height, 1);
    const inset = 0.012;
    CORNERS.forEach((c, i) => {
      const sx = c.endsWith('Left') ? -1 : 1, sy = c.startsWith('top') ? 1 : -1;
      this.tapes[i].position.set(sx * (width / 2 - inset), sy * (height / 2 - inset), 0.002);
      this.tapes[i].rotation.z = sx * sy * 0.7;
      this.handles.get(c)!.position.set(sx * width / 2, sy * height / 2, 0.004);
    });
    this.refreshTapePatches();
  }

  /**
   * Klebestreifen mitlackieren: Über jedem Streifen liegt ein Stück der Wandschicht (gleiche Textur, UV nach der Lage des Streifens), das den dort
   * aufgefangenen Farbnebel zeigt. Die Streifen gehören zum Poster und verschwinden mit ihm.
   */
  paintTapes(tex: THREE.Texture, W: number, H: number): void {
    this.wallTex = { tex, W, H };
    this.refreshTapePatches();
  }

  private refreshTapePatches(): void {
    for (const p of this.tapePatches) { p.removeFromParent(); p.geometry.dispose(); (p.material as THREE.Material).dispose(); }
    this.tapePatches = [];
    if (!this.wallTex) return;
    const { tex, W, H } = this.wallTex;
    this.tapes.forEach((tape) => {
      const g = tape.geometry.clone();
      const pos = g.getAttribute('position'), uv = new Float32Array(pos.count * 2);
      const c = Math.cos(tape.rotation.z), s = Math.sin(tape.rotation.z);
      for (let i = 0; i < pos.count; i++) {
        const x = tape.position.x + c * pos.getX(i) - s * pos.getY(i), y = tape.position.y + s * pos.getX(i) + c * pos.getY(i);
        uv[i * 2] = (x + W / 2) / W; uv[i * 2 + 1] = (y + H / 2) / H;
      }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      const m = premultipliedMaterial(); m.map = tex;
      const patch = new THREE.Mesh(g, m);
      patch.position.z = 0.0006; patch.renderOrder = 4;
      tape.add(patch);
      this.tapePatches.push(patch);
    });
  }

  /** Farbschicht passend zur aktuellen Größe neu anlegen. Nur sinnvoll, solange noch nichts gemalt wurde. */
  reallocate(): void {
    const { width, height } = this.rect;
    this.pxPerM = Math.min(MAX_PX_PER_M, MAX_TEX / Math.max(width, height));
    this.paint?.dispose();     // gibt auch den Painter frei
    this.painter = new SegmentPainter(this.renderer, Math.max(16, Math.round(width * this.pxPerM)), Math.max(16, Math.round(height * this.pxPerM)), 8192, { mipmaps: true });
    this.painter.pxPerM = this.pxPerM;
    this.sketchPainter = new SegmentPainter(this.renderer, this.painter.width, this.painter.height, 8192, { mipmaps: true });
    this.sketchPainter.pxPerM = this.pxPerM;
    this.paint = new PaintSession(this.painter, this.pxPerM, { sketch: this.sketchPainter });
    const sm = this.sketchMesh.material as THREE.MeshBasicMaterial;
    sm.map = this.sketchPainter.rt.texture;
    sm.needsUpdate = true;
    const mat = (this.paintMesh.material) as THREE.MeshBasicMaterial;
    mat.map = this.painter.rt.texture;
    mat.needsUpdate = true;
  }

  /** Vorzeichnung ein-/ausblenden (liegt weiter in der Historie, nur die Anzeige ändert sich). */
  setSketchVisible(v: boolean): void { this.sketchMesh.visible = v; }
  get sketchVisible(): boolean { return this.sketchMesh.visible; }

  lock(): void { this.locked = true; this.setHandlesVisible(false); }

  setHandlesVisible(v: boolean): void { for (const h of this.handles.values()) h.visible = v && !this.locked; }

  /** Klebestreifen "klatschen" lassen (Animation, ca. 0,3 s). */
  slap(): void { this.slapT = 0; }

  update(dt: number): void {
    if (this.slapT >= 0) {
      this.slapT += dt;
      this.tapes.forEach((t, i) => {
        const k = Math.min(1, Math.max(0, (this.slapT - i * 0.06) / 0.18));
        const ease = 1 - Math.pow(1 - k, 3);
        t.scale.setScalar(1.8 - 0.8 * ease);
        (t.material as THREE.MeshBasicMaterial).opacity = 0.9 * ease;
      });
      if (this.slapT > 0.6) this.slapT = -1;
    }
  }

  /** Schnitt Strahl ↔ Poster (analytisch, Kernmathe). */
  intersect(origin: Vec3, dir: Vec3): PosterHit | null {
    const r = rayPlane(origin, dir, this.rect.center, this.rect.normal);
    if (!r) return null;
    const uv = toUV(this.rect, r.point);
    if (uv.u < 0 || uv.u > 1 || uv.v < 0 || uv.v > 1) return null;
    return { t: r.t, point: r.point, uv, px: { x: uv.u * this.painter.width, y: uv.v * this.painter.height } };
  }

  /** Strahl ↔ Posterebene ohne Randprüfung (zum Ziehen der Ecken über den Rand hinaus). */
  planePoint(origin: Vec3, dir: Vec3): Vec3 | null {
    return rayPlane(origin, dir, this.rect.center, this.rect.normal)?.point ?? null;
  }

  cornerNear(point: Vec3, radius = 0.08): Corner | null {
    let best: Corner | null = null, bd = radius;
    for (const c of CORNERS) {
      const d = distance(corner(this.rect, c), point);
      if (d <= bd) { best = c; bd = d; }
    }
    return best;
  }

  highlight(c: Corner | null): void {
    if (c === this.hovered) return;
    this.hovered = c;
    for (const [k, h] of this.handles) {
      const m = h.material as THREE.MeshBasicMaterial;
      m.color.set(k === c ? 0xffd54f : 0x4fc3f7);
      h.scale.setScalar(k === c ? 1.35 : 1);
    }
  }

  dispose(): void {
    for (const p of this.tapePatches) { p.geometry.dispose(); (p.material as THREE.Material).dispose(); }
    this.group.removeFromParent();
    this.paint.dispose();
  }
}
