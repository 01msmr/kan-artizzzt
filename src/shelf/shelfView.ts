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

/** Düsenöffnung des Sprühkopfs im Koordinatensystem der Dose (Mitte der Dose = Ursprung, Y = Achse, Düse zeigt nach −Z). */
export const CAN_NOZZLE_LOCAL = new THREE.Vector3(0, 0.078, -0.0225);
/** Abstand Dosenmitte → Oberkante des Sprühkopfs. */
export const CAN_TOP = 0.0855;

const labelCache = new Map<string, THREE.CanvasTexture>();
/** Etikett: Lackfarbe oben/unten, weißes Etikett mit Marke, Farbname und Inhalt, zylindrische Schattierung. Mitte des Bildes = Vorderseite (+Z). */
function canTexture(hex: string, name: string): THREE.CanvasTexture {
  const key = hex + name;
  const hit = labelCache.get(key);
  if (hit) return hit;
  const W = 512, H = 256, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = hex; g.fillRect(0, 0, W, H);
  // Etikett (weiß) über die mittleren zwei Drittel, Farbstreifen darunter
  g.fillStyle = '#f4f1ea'; g.fillRect(0, H * 0.2, W, H * 0.58);
  g.fillStyle = hex; g.fillRect(0, H * 0.78, W, H * 0.05); g.fillRect(0, H * 0.17, W, H * 0.03);
  g.fillStyle = '#263238'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold 44px system-ui, sans-serif'; g.fillText('KAN', W / 2, H * 0.34);
  g.font = 'bold 26px system-ui, sans-serif'; g.fillText('ARTIZZZT', W / 2, H * 0.46);
  g.font = 'bold 30px system-ui, sans-serif'; g.fillText(name.toUpperCase(), W / 2, H * 0.60);
  g.font = '22px system-ui, sans-serif'; g.fillText('400 ml · Lackspray', W / 2, H * 0.71);
  // zylindrische Schattierung: Vorderseite hell, Seiten dunkel (Mitte des Bildes = Vorderseite)
  const sh = g.createLinearGradient(0, 0, W, 0);
  sh.addColorStop(0, 'rgba(0,0,0,0.55)'); sh.addColorStop(0.18, 'rgba(0,0,0,0.18)'); sh.addColorStop(0.42, 'rgba(255,255,255,0.10)');
  sh.addColorStop(0.5, 'rgba(255,255,255,0.0)'); sh.addColorStop(0.58, 'rgba(0,0,0,0.0)'); sh.addColorStop(0.82, 'rgba(0,0,0,0.18)'); sh.addColorStop(1, 'rgba(0,0,0,0.55)');
  g.fillStyle = sh; g.fillRect(0, 0, W, H);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping; tex.offset.x = 0.5;      // Bildmitte → Vorderseite (+Z)
  labelCache.set(key, tex);
  return tex;
}

/**
 * Lackspraydose wie in echt: 65 mm Durchmesser, 16 cm hoch, Etikett, silberne Schulter und Bodenrand, Ventilteller, Sprühkopf mit
 * Düsenröhrchen und Fingerauflage. Achse = Y, Düse zeigt nach −Z (CAN_NOZZLE_LOCAL), Vorderseite (Etikett, Füllstandsfenster) nach +Z.
 */
export function makeCanMesh(hex: string, name = ''): CanMesh {
  const g = new THREE.Group() as CanMesh;
  const silver = new THREE.MeshBasicMaterial({ color: 0xc5cdd2 });
  const dark = new THREE.MeshBasicMaterial({ color: 0x263238 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(CAN_RADIUS, CAN_RADIUS, 0.12, 32, 1, true), new THREE.MeshBasicMaterial({ map: canTexture(hex, name) }));
  body.position.y = -0.018;                                           // −0,078 … +0,042
  // Schulter: Drehfläche vom Körperrand zum Hals
  const prof = [[0.0330, 0.042], [0.0322, 0.046], [0.0295, 0.0505], [0.0245, 0.0550], [0.0185, 0.0585], [0.0140, 0.0605], [0.0135, 0.0620]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  const shoulder = new THREE.Mesh(new THREE.LatheGeometry(prof, 32), new THREE.MeshBasicMaterial({ color: 0xb7c0c6, side: THREE.DoubleSide }));
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(CAN_RADIUS, CAN_RADIUS - 0.001, 0.004, 32), silver);     // Bodenrand
  rim.position.y = -0.080;
  const bottom = new THREE.Mesh(new THREE.CircleGeometry(CAN_RADIUS - 0.001, 32), silver);
  bottom.rotation.x = Math.PI / 2; bottom.position.y = -0.0785;
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.0135, 0.0135, 0.0045, 24), silver);                     // Ventilteller
  cup.position.y = 0.0642;
  const capMat = new THREE.MeshBasicMaterial({ color: 0xfafafa });
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.0105, 0.0112, 0.0175, 24), capMat);                      // Sprühkopf
  cap.position.y = 0.0768;
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.0088, 0.0088, 0.0022, 24), dark);                        // Fingerauflage
  pad.position.y = 0.0865;
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.0034, 0.0034, 0.012, 12), dark);                       // Düsenröhrchen nach vorn
  spout.rotation.x = Math.PI / 2; spout.position.set(0, CAN_NOZZLE_LOCAL.y, -0.0165);
  const hole = new THREE.Mesh(new THREE.CircleGeometry(0.0016, 10), new THREE.MeshBasicMaterial({ color: 0x000000 }));
  hole.rotation.y = Math.PI; hole.position.set(0, CAN_NOZZLE_LOCAL.y, CAN_NOZZLE_LOCAL.z - 0.0001);
  // Füllstandsfenster auf dem Etikett (Vorderseite, leicht seitlich)
  const th = 1.0, wx = CAN_RADIUS * Math.sin(th), wz = CAN_RADIUS * Math.cos(th) + 0.0008;
  const track = new THREE.Mesh(new THREE.BoxGeometry(0.0055, 0.062, 0.0016), new THREE.MeshBasicMaterial({ color: 0x546e7a }));
  track.position.set(wx, -0.006, wz); track.rotation.y = th;
  const fill = new THREE.Mesh(new THREE.BoxGeometry(0.0055, 1, 0.0022), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  fill.rotation.y = th;
  g.add(body, shoulder, rim, bottom, cup, cap, pad, spout, hole, track, fill);
  g.setCapColor = (c: string) => { capMat.color.set(c); };
  g.setFill = (f: number) => {
  const h = Math.max(0.001, Math.min(1, f)) * 0.058;
    fill.scale.y = h;
    fill.position.set(wx + Math.sin(th) * 0.0008, -0.035 + h / 2, wz + Math.cos(th) * 0.0008);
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
      const m = makeCanMesh(colorHex(s.colorId), colorName(s.colorId));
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
