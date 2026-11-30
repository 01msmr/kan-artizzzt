import * as THREE from 'three';
import { INNER_MARGIN_M, stencilExtent, type StencilDef } from '../core/stencils';

const fillMat = () => new THREE.MeshBasicMaterial({ color: 0x90a4ae, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
const lineMat = () => new THREE.LineBasicMaterial({ color: 0xeceff1 });
export const TINT_NORMAL = 0xeceff1;
export const TINT_READY = 0x43e060;       // anheftbar: Schablone liegt an der Wand

function shapeOf(def: StencilDef): THREE.Shape {
  const e = stencilExtent(def);
  const s = new THREE.Shape();
  if (def.kind === 'outer') { s.absarc(0, 0, def.radiusM ?? 0.05, 0, Math.PI * 2, false); return s; }
  s.moveTo(e.x0, e.y0); s.lineTo(e.x1, e.y0); s.lineTo(e.x1, e.y1); s.lineTo(e.x0, e.y1); s.lineTo(e.x0, e.y0);
  if (def.kind === 'inner') {
    const hole = new THREE.Path(); hole.absarc(0, 0, def.radiusM ?? 0.05, 0, Math.PI * 2, true);
    s.holes.push(hole);
  }
  return s;
}

/** Schablone als halbtransparente Platte mit heller Kante. Lokal: x = u, y = v (Meter), z = Normale der Platte. */
export function makeStencilMesh(def: StencilDef): THREE.Group {
  const g = new THREE.Group();
  const shape = shapeOf(def);
  const fill = new THREE.Mesh(new THREE.ShapeGeometry(shape, 48), fillMat());
  fill.renderOrder = 20;
  const pts = shape.getPoints(64);
  const outline = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(p.x, p.y, 0.0005))), lineMat());
  outline.renderOrder = 21;
  g.add(fill, outline);
  if (def.kind === 'inner') {
    const hp = shape.holes[0].getPoints(64);
    const ho = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(hp.map((p) => new THREE.Vector3(p.x, p.y, 0.0005))), lineMat());
    ho.renderOrder = 21; g.add(ho);
  }
  g.userData.defId = def.id;
  return g;
}

export function setStencilTint(g: THREE.Group, color: number): void {
  for (const c of g.children) if (c instanceof THREE.LineLoop) (c.material as THREE.LineBasicMaterial).color.setHex(color);
}

export function disposeStencilMesh(g: THREE.Group): void {
  g.removeFromParent();
  g.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material | undefined)?.dispose(); });
}

export { INNER_MARGIN_M };
