import * as THREE from 'three';
import type { PlaneData } from './planes';

function gridTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 256, 256);
  g.strokeStyle = 'rgba(160,200,230,0.75)'; g.lineWidth = 2;
  g.strokeRect(1, 1, 254, 254);
  g.strokeStyle = 'rgba(160,200,230,0.28)'; g.lineWidth = 1;
  for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, 256); g.stroke(); g.beginPath(); g.moveTo(0, i * 64); g.lineTo(256, i * 64); g.stroke(); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Luftwand (Stationary): leicht getönte Fläche mit feinem Raster, damit man sieht, wo die Wand liegt (alle 0,5 m eine Zelle). */
export function buildAirWallView(plane: PlaneData): THREE.Group {
  const group = new THREE.Group();
  const xs = plane.polygon.map((p) => p[0]), zs = plane.polygon.map((p) => p[1]);
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...zs) - Math.min(...zs);
  const tex = gridTexture(); tex.repeat.set(w / 0.5, h / 0.5);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, color: 0x6fa8dc, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }));
  mesh.matrixAutoUpdate = false;
  mesh.matrix.makeBasis(new THREE.Vector3(...plane.x), new THREE.Vector3(0, 1, 0), new THREE.Vector3(...plane.y)).setPosition(new THREE.Vector3(...plane.origin));   // senkrechte Wand: oben = Hochachse
  group.add(mesh);
  return group;
}
