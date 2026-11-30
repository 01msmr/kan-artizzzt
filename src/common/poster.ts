import * as THREE from 'three';
import { SegmentPainter } from './painter';

export interface PosterHit {
  t: number;              // Strahlenabstand in m
  local: THREE.Vector2;   // Meter relativ zur Postermitte (x rechts, y oben)
  px: THREE.Vector2;      // Canvas-Pixel
}

/** Senkrecht stehendes Poster (Normale +z) mit Papier, optionaler Vorlage und Farbschicht. */
export class Poster {
  readonly group = new THREE.Group();
  readonly painter: SegmentPainter;
  readonly pxPerM: number;

  constructor(renderer: THREE.WebGLRenderer, readonly width: number, readonly height: number, pxWidth: number,
              center: THREE.Vector3, baseTexture?: THREE.Texture) {
    const pxHeight = Math.round((pxWidth * height) / width);
    this.pxPerM = pxWidth / width;
    this.painter = new SegmentPainter(renderer, pxWidth, pxHeight, 8192, { mipmaps: true });   // wie das echte Poster: Mipmaps + Anisotropie mitmessen
    this.group.position.copy(center);

    const paper = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      new THREE.MeshBasicMaterial({ color: 0xf4f1ea, map: baseTexture ?? null }),
    );
    paper.position.z = -0.0005;
    const paint = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      new THREE.MeshBasicMaterial({ map: this.painter.rt.texture, transparent: true, premultipliedAlpha: true, depthWrite: false }),
    );
    this.group.add(paper, paint);
    // vier "Klebestreifen" (nur Optik, M1 macht das richtig)
    const tapeGeo = new THREE.PlaneGeometry(0.07, 0.025);
    const tapeMat = new THREE.MeshBasicMaterial({ color: 0xe8d9a0, transparent: true, opacity: 0.85 });
    for (const [sx, sy] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
      const tape = new THREE.Mesh(tapeGeo, tapeMat);
      tape.position.set((sx * width) / 2, (sy * height) / 2, 0.002);
      tape.rotation.z = sx * sy * 0.7;
      this.group.add(tape);
    }
  }

  get center(): THREE.Vector3 { return this.group.position; }

  /** Schnitt Strahl ↔ Posterebene (analytisch, ohne Collider). */
  intersect(origin: THREE.Vector3, dir: THREE.Vector3): PosterHit | null {
    const c = this.group.position;
    if (Math.abs(dir.z) < 1e-5) return null;
    const t = (c.z - origin.z) / dir.z;
    if (t <= 0) return null;
    const x = origin.x + dir.x * t - c.x;
    const y = origin.y + dir.y * t - c.y;
    if (Math.abs(x) > this.width / 2 || Math.abs(y) > this.height / 2) return null;
    return {
      t,
      local: new THREE.Vector2(x, y),
      px: new THREE.Vector2((x / this.width + 0.5) * this.painter.width, (y / this.height + 0.5) * this.painter.height),
    };
  }
}
