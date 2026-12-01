import * as THREE from 'three';
import { premultipliedMaterial, SegmentPainter } from '../common/painter';
import { stencilExtent, type StencilDef, type StencilPaintSink } from '../core/stencils';

const PX_PER_M = 600;

/** Farbe, die beim Sprühen auf einer Schablone hängen bleibt. Eigene kleine Zeichenfläche über der Platte (lokal: x = u, y = v in Metern). */
export class StencilPaint implements StencilPaintSink {
  readonly painter: SegmentPainter;
  readonly mesh: THREE.Mesh;
  private x0: number; private y0: number;
  readonly def: string;

  constructor(renderer: THREE.WebGLRenderer, def: StencilDef) {
    this.def = def.id;
    const e = stencilExtent(def);
    this.x0 = e.x0; this.y0 = e.y0;
    const w = e.x1 - e.x0, h = e.y1 - e.y0;
    this.painter = new SegmentPainter(renderer, Math.max(16, Math.round(w * PX_PER_M)), Math.max(16, Math.round(h * PX_PER_M)), 1024);
    this.painter.pxPerM = PX_PER_M;
    this.painter.setBrush(0.5, 0.5);
    const mat = premultipliedMaterial(); mat.map = this.painter.rt.texture; mat.side = THREE.DoubleSide;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    this.mesh.position.set((e.x0 + e.x1) / 2, (e.y0 + e.y1) / 2, 0.0008);
    this.mesh.renderOrder = 22;
  }

  splat(u: number, v: number, rM: number, r: number, g: number, b: number): void {
    this.painter.addRaw((u - this.x0) * PX_PER_M, (v - this.y0) * PX_PER_M, Math.max(0.5, rM * PX_PER_M), r, g, b);
  }

  flush(): void { this.painter.flush(); }

  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.painter.dispose(); }
}
