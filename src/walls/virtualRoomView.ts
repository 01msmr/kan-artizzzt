import * as THREE from 'three';
import { cross } from '../core/vec';
import type { PlaneData } from './planes';

function brickTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#8d6e63'; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#5d4037'; g.lineWidth = 3;
  for (let row = 0; row < 8; row++) {
    const y = row * 32;
    g.beginPath(); g.moveTo(0, y); g.lineTo(256, y); g.stroke();
    for (let x = (row % 2) * 32; x < 256; x += 64) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 32); g.stroke(); }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Einfache Darstellung des virtuellen Raums (Ziegelwände, Boden, Decke, Fenster, Bild). Nur für Desktop/VR ohne echte Wände. */
export function buildRoomView(planes: readonly PlaneData[]): THREE.Group {
  const group = new THREE.Group();
  const brick = brickTexture();
  for (const pl of planes) {
    const xs = pl.polygon.map((p) => p[0]), zs = pl.polygon.map((p) => p[1]);
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...zs) - Math.min(...zs);
    const up = cross(pl.y, pl.x); // Plane-Mesh: x = rechts, Blick entlang der Normale
    let mat: THREE.Material;
    if (pl.label === 'wall') {
      const tex = brick.clone(); tex.needsUpdate = true; tex.repeat.set(w / 1.0, h / 1.0);
      mat = new THREE.MeshBasicMaterial({ map: tex });
    } else if (pl.label === 'window') mat = new THREE.MeshBasicMaterial({ color: 0x81d4fa, transparent: true, opacity: 0.55 });
    else if (pl.label === 'wall art') mat = new THREE.MeshBasicMaterial({ color: 0xff8a65 });
    else mat = new THREE.MeshBasicMaterial({ color: pl.label === 'floor' ? 0x37474f : 0x546e7a });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.makeBasis(new THREE.Vector3(...pl.x), new THREE.Vector3(...up), new THREE.Vector3(...pl.y)).setPosition(new THREE.Vector3(...pl.origin));
    group.add(mesh);
  }
  return group;
}
