import * as THREE from 'three';
import { premultipliedMaterial, SegmentPainter, Stroke } from '../common/painter';
import type { ConeSpec } from '../common/cone';
import { rayPlane, toUV, type PosterRect } from '../core/posterMath';
import type { StencilMask } from '../core/stencils';
import type { Vec3 } from '../core/vec';

/** Rand um das Poster, der Farbnebel aufnimmt (Meter je Seite). */
export const WALL_MARGIN_M = 0.4;
/** Größte Kantenlänge der Wandschicht in Pixeln (Speicher). */
export const WALL_MAX_TEX = 2560;
/** Auflösung, wenn nichts anderes bekannt ist (Tests). */
export const WALL_PX_PER_M = 400;

/**
 * Auflösung der Wandschicht = Auflösung des Posters, soweit der Speicher reicht. Eine gröbere Wandschicht zeigt dieselben Tröpfchen
 * mehrfach so groß und wirkt im Headset deutlich dichter als das Poster.
 */
export const wallPxPerM = (rect: PosterRect, posterPxPerM: number): number =>
  Math.min(posterPxPerM, WALL_MAX_TEX / (Math.max(rect.width, rect.height) + 2 * WALL_MARGIN_M));
const WALL_OFFSET = 0.0012;      // vor der Wand, hinter dem Poster (Poster liegt bei 0,003)

/** Das Poster samt Rand als Rechteck (gleiche Mitte und Ausrichtung). */
export const extendedRect = (rect: PosterRect, margin = WALL_MARGIN_M): PosterRect =>
  ({ ...rect, width: rect.width + 2 * margin, height: rect.height + 2 * margin });

/** Strahl ↔ Poster samt Rand: Abstand t und Lage (u, v, 0..1 im erweiterten Rechteck), sonst null. */
export function extendedHit(rect: PosterRect, origin: Vec3, dir: Vec3): { t: number; point: Vec3 } | null {
  const ext = extendedRect(rect);
  const r = rayPlane(origin, dir, ext.center, ext.normal);
  if (!r) return null;
  const { u, v } = toUV(ext, r.point);
  return u < 0 || u > 1 || v < 0 || v > 1 ? null : r;
}

/** Abstand eines Treffers (u, v im Poster) zum nächsten Posterrand in Metern. */
export const edgeDistanceM = (rect: PosterRect, uv: { u: number; v: number }): number =>
  Math.min(uv.u * rect.width, (1 - uv.u) * rect.width, uv.v * rect.height, (1 - uv.v) * rect.height);

export interface WallExtend {
  x: number; y: number; r: number; flow: number;
  color: THREE.Color | number | string;
  brush: { soft: number; grain: number };
  cone?: ConeSpec; angle?: number; aspect?: number; dwellFrames?: number;
  /** Schablonen in Pixeln der Wandschicht (siehe `maskToWall`). */
  masks?: readonly StencilMask[];
}

/** Schablone aus Poster-Pixeln in Pixel der Wandschicht umrechnen (Mitte, Höhe der Ebene, Maßstab). */
export const maskToWall = (m: StencilMask, posterPxPerM: number, wallPpm = WALL_PX_PER_M, margin = WALL_MARGIN_M): StencilMask => ({
  ...m, cx: (m.cx / posterPxPerM + margin) * wallPpm, cy: (m.cy / posterPxPerM + margin) * wallPpm,
  zs: (m.zs / posterPxPerM) * wallPpm, pxPerM: wallPpm,
});

/**
 * Wandschicht um ein Poster: Farbnebel, der über den Posterrand hinausgeht, landet auf der Wand (und auf den Klebestreifen).
 * Sie bleibt stehen, wenn das Poster abgenommen wird, bis die Session endet. Gespeichert wird sie nicht, Rückgängig gilt nicht für sie.
 * Angezeigt wird nur der Rahmen um das Poster (das Papier deckt die Mitte ab, die Wand darunter bleibt sauber).
 */
export class WallLayer {
  readonly ext: PosterRect;
  readonly painter: SegmentPainter;
  readonly group = new THREE.Group();
  readonly pxPerM: number;
  private strokes = new Map<string, { stroke: Stroke; soft: number; grain: number }>();
  private brush = { soft: -1, grain: -1 };
  private geo = new THREE.BufferGeometry();

  constructor(renderer: THREE.WebGLRenderer, rect: PosterRect, pxPerM = WALL_PX_PER_M) {
    this.pxPerM = pxPerM;
    this.ext = extendedRect(rect);
    const W = this.ext.width, H = this.ext.height;
    this.painter = new SegmentPainter(renderer, Math.max(16, Math.round(W * this.pxPerM)), Math.max(16, Math.round(H * this.pxPerM)), 8192);
    this.painter.pxPerM = this.pxPerM;

    // Rahmen aus vier Rechtecken (links, rechts, oben, unten), UV ins erweiterte Rechteck
    const w = rect.width / 2, h = rect.height / 2, Wh = W / 2, Hh = H / 2;
    const quads: [number, number, number, number][] = [[-Wh, -Hh, -w, Hh], [w, -Hh, Wh, Hh], [-w, h, w, Hh], [-w, -Hh, w, -h]];
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    quads.forEach(([x0, y0, x1, y1], i) => {
      for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) { pos.push(x, y, 0); uv.push((x + Wh) / W, (y + Hh) / H); }
      idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    });
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    this.geo.setIndex(idx);
    const mat = premultipliedMaterial();
    mat.map = this.painter.rt.texture;
    const mesh = new THREE.Mesh(this.geo, mat);
    mesh.renderOrder = -1;                                     // unter Poster und Streifen
    this.group.add(mesh);
    this.group.matrixAutoUpdate = false;
    const v3 = (a: Vec3) => new THREE.Vector3(a[0], a[1], a[2]);
    this.group.matrix.makeBasis(v3(rect.right), v3(rect.up), v3(rect.normal)).setPosition(v3(rect.center).addScaledVector(v3(rect.normal), WALL_OFFSET));
    this.group.matrixWorldNeedsUpdate = true;
  }

  get texture(): THREE.Texture { return this.painter.rt.texture; }

  /** Treffer im erweiterten Rechteck in Pixeln der Wandschicht. */
  px(point: Vec3): { x: number; y: number } {
    const { u, v } = toUV(this.ext, point);
    return { x: u * this.painter.width, y: v * this.painter.height };
  }

  extend(key: string, o: WallExtend): void {
    let a = this.strokes.get(key);
    const hex = typeof o.color === 'number' ? o.color : new THREE.Color(o.color as THREE.ColorRepresentation).getHex();
    if (!a) {
      a = { stroke: new Stroke(this.painter, new THREE.Color(hex), o.dwellFrames ?? 0, (s) => this.add(s, a!)), soft: o.brush.soft, grain: o.brush.grain };
      this.strokes.set(key, a);
    }
    a.soft = o.brush.soft; a.grain = o.brush.grain;
    a.stroke.color.setHex(hex);
    a.stroke.masks = o.masks;
    a.stroke.extend(o.x, o.y, o.r, o.flow, o.angle ?? 0, o.aspect ?? 1, o.cone);
  }

  private add(s: Parameters<SegmentPainter['add']>[0], a: { soft: number; grain: number }): void {
    if (a.soft !== this.brush.soft || a.grain !== this.brush.grain) {
      this.painter.flush();
      this.painter.setBrush(a.soft, a.grain);
      this.brush = { soft: a.soft, grain: a.grain };
    }
    this.painter.add(s);
  }

  end(key: string): void {
    const a = this.strokes.get(key);
    if (!a) return;
    this.strokes.delete(key);
    a.stroke.end();
  }

  flush(): void { this.painter.flush(); }

  dispose(): void {
    this.group.removeFromParent();
    this.geo.dispose();
    this.painter.dispose();
  }
}
