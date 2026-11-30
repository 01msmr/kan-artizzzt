import * as THREE from 'three';
import palette from '../data/palette.json';
import { CAPS } from '../core/cans';
import type { WallShelf } from '../core/shelf';
import { add, dot, scale, sub, type Vec3 } from '../core/vec';

export const CAN_HEIGHT = 0.16;
export const CAN_RADIUS = 0.033;

export const colorHex = (colorId: string): string => palette.find((p) => p.id === colorId)?.hex ?? '#888888';
export const colorName = (colorId: string): string => palette.find((p) => p.id === colorId)?.name ?? colorId;

export interface CanMesh extends THREE.Group {
  setFill(fraction: number): void;
  setCapColor(hex: string): void;
}

/** Sprühkopf (Cap) zum Aufstecken. */
export function makeCapMesh(hex: string): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.015, 0.016, 16), new THREE.MeshBasicMaterial({ color: hex }));
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.006, 12), new THREE.MeshBasicMaterial({ color: 0x263238 }));
  top.position.y = 0.011;
  g.add(body, top);
  return g;
}

/** Spraydose: Körper in der Farbe, Schulter, Düse und ein Füllstandsfenster an der Seite. Achse = Y, Düse oben. */
export function makeCanMesh(hex: string): CanMesh {
  const g = new THREE.Group() as CanMesh;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(CAN_RADIUS, CAN_RADIUS, 0.13, 20), new THREE.MeshBasicMaterial({ color: hex }));
  body.position.y = -0.015;
  const shoulder = new THREE.Mesh(new THREE.CylinderGeometry(0.014, CAN_RADIUS, 0.02, 20), new THREE.MeshBasicMaterial({ color: 0xb0bec5 }));
  shoulder.position.y = 0.06;
  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.014, 12), new THREE.MeshBasicMaterial({ color: 0xfafafa }));
  nozzle.position.y = 0.077;
  const track = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.1, 0.004), new THREE.MeshBasicMaterial({ color: 0x263238 }));
  track.position.set(CAN_RADIUS + 0.001, -0.02, 0);
  const fill = new THREE.Mesh(new THREE.BoxGeometry(0.008, 1, 0.006), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  fill.position.x = CAN_RADIUS + 0.002;
  g.add(body, shoulder, nozzle, track, fill);
  g.setCapColor = (c: string) => { (nozzle.material as THREE.MeshBasicMaterial).color.set(c); };
  g.setFill = (f: number) => {
    const h = Math.max(0.001, Math.min(1, f)) * 0.096;
    fill.scale.y = h;
    fill.position.y = -0.068 + h / 2;
    fill.visible = f > 0.001;
  };
  g.setFill(1);
  return g;
}

export interface ShelfFrame { origin: Vec3; right: Vec3; up: Vec3; normal: Vec3 }

/** Wandregal: Bretter, Dosen auf ihren Slots, Eimer. Die Slot-Positionen kommen aus der Logik (`WallShelf`). */
export class ShelfView {
  readonly group = new THREE.Group();
  private cans = new Map<string, CanMesh>();
  private caps = new Map<string, THREE.Group>();
  private capHover = new Set<string>();
  private hover = new Set<string>();

  constructor(readonly shelf: WallShelf, readonly frame: ShelfFrame) {
    this.group.matrixAutoUpdate = false;
    const v = (a: Vec3) => new THREE.Vector3(a[0], a[1], a[2]);
    this.group.matrix.makeBasis(v(frame.right), v(frame.up), v(frame.normal)).setPosition(v(frame.origin));
    this.group.matrixWorldNeedsUpdate = true;

    const rows = [...new Set(shelf.canSlots.map((s) => s.pos[1]))];
    const xs = shelf.canSlots.map((s) => s.pos[0]);
    const width = Math.max(...xs) - Math.min(...xs) + 0.1;
    const wood = new THREE.MeshBasicMaterial({ color: 0x8d6e63 });
    for (const y of rows) {
      const board = new THREE.Mesh(new THREE.BoxGeometry(width, 0.014, 0.13), wood);
      board.position.set(0, y - CAN_HEIGHT / 2 - 0.007, 0.065);
      this.group.add(board);
    }
    const back = new THREE.Mesh(new THREE.BoxGeometry(width, Math.max(...rows) - Math.min(...rows) + 0.26, 0.012), new THREE.MeshBasicMaterial({ color: 0x5d4037 }));
    back.position.set(0, (Math.max(...rows) + Math.min(...rows)) / 2, 0.006);
    this.group.add(back);

    const bin = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.08, 0.2, 20, 1, true), new THREE.MeshBasicMaterial({ color: 0x455a64, side: THREE.DoubleSide }));
    bin.position.set(shelf.binPos[0], shelf.binPos[1], shelf.binPos[2]);
    this.group.add(bin);

    // Cap-Tablett (unterster Boden)
    const trayY = shelf.capSlots[0]?.pos[1] ?? 0.06;
    const tray = new THREE.Mesh(new THREE.BoxGeometry(width, 0.014, 0.1), wood);
    tray.position.set(0, trayY - 0.017, 0.05);
    this.group.add(tray);
    for (const cs of shelf.capSlots) {
      const def = CAPS.find((c) => c.id === cs.capId)!;
      const m = makeCapMesh(def.hex);
      m.position.set(cs.pos[0], cs.pos[1], cs.pos[2]);
      this.caps.set(cs.id, m);
      this.group.add(m);
    }

    for (const s of shelf.canSlots) {
      const m = makeCanMesh(colorHex(s.colorId));
      m.position.set(s.pos[0], s.pos[1], s.pos[2]);
      this.cans.set(s.id, m);
      this.group.add(m);
    }
    this.sync();
  }

  toLocal(world: Vec3): Vec3 {
    const d = sub(world, this.frame.origin);
    return [dot(d, this.frame.right), dot(d, this.frame.up), dot(d, this.frame.normal)];
  }

  toWorld(local: Vec3): Vec3 {
    return add(add(add(this.frame.origin, scale(this.frame.right, local[0])), scale(this.frame.up, local[1])), scale(this.frame.normal, local[2]));
  }

  setHover(ids: Iterable<string>, capIds: Iterable<string> = []): void { this.hover = new Set(ids); this.capHover = new Set(capIds); }

  /** Sichtbarkeit, Füllstand und Hervorhebung der Dosen im Regal aus dem Logikzustand übernehmen. */
  sync(): void {
    for (const s of this.shelf.canSlots) {
      const m = this.cans.get(s.id)!;
      m.visible = !!s.can;
      if (s.can) m.setFill(s.can.fraction);
      m.scale.setScalar(this.hover.has(s.id) ? 1.18 : 1);
    }
    for (const [id, m] of this.caps) m.scale.setScalar(this.capHover.has(id) ? 1.4 : 1);
  }

  dispose(): void {
    this.group.removeFromParent();
  }
}
