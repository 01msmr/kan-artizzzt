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
  /** Schwarze Schutzkappe (Regal: auf; in der Hand: ab). */
  setOvercap(on: boolean): void;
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
export const CAN_NOZZLE_LOCAL = new THREE.Vector3(0, 0.0800, -0.0123);
/** Abstand Dosenmitte → Oberkante des Sprühkopfs. */
export const CAN_TOP = 0.088;

const labelCache = new Map<string, THREE.CanvasTexture>();

/** Gefahrenpiktogramm (Raute mit rotem Rand und Flamme), wie auf jeder Spraydose in Deutschland. */
function ghsDiamond(g: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  g.save(); g.translate(cx, cy); g.rotate(Math.PI / 4);
  g.fillStyle = '#fff'; g.fillRect(-r, -r, 2 * r, 2 * r);
  g.lineWidth = r * 0.24; g.strokeStyle = '#d32f2f'; g.strokeRect(-r * 0.88, -r * 0.88, 1.76 * r, 1.76 * r);
  g.restore();
  g.fillStyle = '#111'; g.beginPath();                                   // Flamme
  g.moveTo(cx, cy - r * 0.62); g.bezierCurveTo(cx + r * 0.55, cy - r * 0.15, cx + r * 0.5, cy + r * 0.5, cx, cy + r * 0.5);
  g.bezierCurveTo(cx - r * 0.5, cy + r * 0.5, cx - r * 0.45, cy - r * 0.05, cx - r * 0.12, cy - r * 0.3);
  g.bezierCurveTo(cx - r * 0.1, cy - r * 0.1, cx + r * 0.05, cy - r * 0.15, cx, cy - r * 0.62); g.fill();
}

/**
 * Druckbild einer modernen Lackspraydose: schwarzer Körper mit großer weißer Marke, gelber Zeile, rundem Farb-Etikett (Lackfarbe + Name),
 * Gefahrenpiktogrammen und „400 ml e". Zylindrische Schattierung; Bildmitte = Vorderseite (+Z).
 */
function canTexture(hex: string, name: string): THREE.CanvasTexture {
  const key = hex + name;
  const hit = labelCache.get(key);
  if (hit) return hit;
  const W = 512, H = 256, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const col = new THREE.Color(hex);
  const lum = 0.299 * col.r + 0.587 * col.g + 0.114 * col.b;
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#1a1e21'); grad.addColorStop(1, '#0c0e10');
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const maxW = 170;                                                                              // ±60° um die Mitte (von 512 px)
  const fit = (text: string, size: number, w = maxW): void => {                                  // Schrift so verkleinern, dass sie auf die sichtbare Vorderseite passt
    let px = size; g.font = `bold ${px}px system-ui, sans-serif`;
    while (g.measureText(text).width > w && px > 10) { px -= 2; g.font = `bold ${px}px system-ui, sans-serif`; }
  };
  g.fillStyle = '#ffffff';
  fit('KAN', 74); g.fillText('KAN', W / 2, H * 0.17);
  fit('ARTIZZZT', 40); g.fillText('ARTIZZZT', W / 2, H * 0.33);
  g.fillStyle = '#fdd835'; fit('ACRYL-LACKSPRAY', 20); g.fillText('ACRYL-LACKSPRAY', W / 2, H * 0.455);
  // rundes Farb-Etikett in der Lackfarbe, darin der Name
  g.beginPath(); g.arc(W / 2, H * 0.635, 42, 0, Math.PI * 2); g.fillStyle = hex; g.fill(); g.lineWidth = 4; g.strokeStyle = '#ffffff'; g.stroke();
  g.fillStyle = lum > 0.6 ? '#111111' : '#ffffff'; fit(name, 24, 70); g.fillText(name, W / 2, H * 0.635);
  ghsDiamond(g, W / 2 - 28, H * 0.853, 12); ghsDiamond(g, W / 2 + 28, H * 0.853, 12);
  g.fillStyle = '#fdd835'; fit('400 ml e', 18, 100); g.fillText('400 ml e', W / 2, H * 0.955);
  // zylindrische Schattierung: Vorderseite hell, Seiten dunkel
  const sh = g.createLinearGradient(0, 0, W, 0);
  sh.addColorStop(0, 'rgba(0,0,0,0.55)'); sh.addColorStop(0.18, 'rgba(0,0,0,0.18)'); sh.addColorStop(0.40, 'rgba(255,255,255,0.10)');
  sh.addColorStop(0.5, 'rgba(255,255,255,0.0)'); sh.addColorStop(0.6, 'rgba(0,0,0,0.0)'); sh.addColorStop(0.82, 'rgba(0,0,0,0.18)'); sh.addColorStop(1, 'rgba(0,0,0,0.55)');
  g.fillStyle = sh; g.fillRect(0, 0, W, H);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping; tex.offset.x = 0.5;      // Bildmitte → Vorderseite (+Z)
  labelCache.set(key, tex);
  return tex;
}

/**
 * Moderne Lack-Spraydose (400 ml, wie in Deutschland erhältlich): 65 mm, schwarzer Körper mit Druckbild zwischen silbernen Randringen,
 * silberne gewölbte Schulter mit abgestuftem Ventilteller, **schwarzer** Kunststoff-Sprühkopf mit Fingerauflage und Düseneinsatz vorn,
 * optional die breite schwarze Schutzkappe (Regal). Achse = Y, Düse zeigt nach −Z (CAN_NOZZLE_LOCAL), Vorderseite nach +Z.
 */
export function makeCanMesh(hex: string, name = ''): CanMesh {
  const g = new THREE.Group() as CanMesh;
  const silver = new THREE.MeshBasicMaterial({ color: 0xc9d1d5 });
  const silverDark = new THREE.MeshBasicMaterial({ color: 0x9aa4aa });
  const black = new THREE.MeshBasicMaterial({ color: 0x15191c });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(CAN_RADIUS, CAN_RADIUS, 0.1055, 32, 1, true), new THREE.MeshBasicMaterial({ map: canTexture(hex, name) }));
  body.position.y = -0.0188;                                          // −0,0715 … +0,034
  const bandBottom = new THREE.Mesh(new THREE.CylinderGeometry(CAN_RADIUS + 0.0004, CAN_RADIUS + 0.0004, 0.0085, 32), silver);
  bandBottom.position.y = -0.0757;
  const bandTop = new THREE.Mesh(new THREE.CylinderGeometry(CAN_RADIUS + 0.0004, CAN_RADIUS + 0.0004, 0.0085, 32), silver);
  bandTop.position.y = 0.0383;
  const bottom = new THREE.Mesh(new THREE.CircleGeometry(CAN_RADIUS - 0.001, 32), silverDark);
  bottom.rotation.x = Math.PI / 2; bottom.position.y = -0.0800;
  // gewölbte Schulter (Metall), darauf der abgestufte Ventilteller
  const prof = [[0.0330, 0.0425], [0.0320, 0.0440], [0.0300, 0.0458], [0.0268, 0.0474], [0.0228, 0.0488], [0.0205, 0.0495], [0.0195, 0.0498]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  const shoulder = new THREE.Mesh(new THREE.LatheGeometry(prof, 32), new THREE.MeshBasicMaterial({ color: 0xb4bdc2, side: THREE.DoubleSide }));
  const plate = new THREE.Mesh(new THREE.CircleGeometry(0.0196, 32), silverDark);
  plate.rotation.x = -Math.PI / 2; plate.position.y = 0.0499;
  const bead = new THREE.Mesh(new THREE.CylinderGeometry(0.0150, 0.0150, 0.0022, 28), silver);
  bead.position.y = 0.0510;
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.0128, 0.0128, 0.0036, 28), silverDark);
  cup.position.y = 0.0528;
  // Sprühkopf (schwarz)
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.0125, 0.0127, 0.008, 28), black);
  skirt.position.y = 0.0586;
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.0105, 0.0112, 0.024, 28), black);
  head.position.y = 0.0746;
  const flare = new THREE.Mesh(new THREE.CylinderGeometry(0.0118, 0.0108, 0.004, 28), black);
  flare.position.y = 0.0846;
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.0096, 0.0096, 0.0014, 28), new THREE.MeshBasicMaterial({ color: 0x2b3338 }));
  pad.position.y = 0.0873;
  // Düseneinsatz vorn (kleiner heller Ring, Farbe = Kopftyp) mit Öffnung
  const insertMat = new THREE.MeshBasicMaterial({ color: 0xcfd8dc });
  const insert = new THREE.Mesh(new THREE.CylinderGeometry(0.0046, 0.0046, 0.0016, 18), insertMat);
  insert.rotation.x = Math.PI / 2; insert.position.set(0, CAN_NOZZLE_LOCAL.y, -0.0114);
  const hole = new THREE.Mesh(new THREE.CircleGeometry(0.0014, 12), new THREE.MeshBasicMaterial({ color: 0x000000 }));
  hole.rotation.y = Math.PI; hole.position.set(0, CAN_NOZZLE_LOCAL.y, CAN_NOZZLE_LOCAL.z - 0.0002);
  // Schutzkappe (Regal)
  const over = new THREE.Group();
  const overBody = new THREE.Mesh(new THREE.CylinderGeometry(0.0318, 0.0322, 0.052, 32), new THREE.MeshBasicMaterial({ color: 0x0f1316 }));
  overBody.position.y = 0.0685;
  const overTop = new THREE.Mesh(new THREE.CircleGeometry(0.0312, 32), new THREE.MeshBasicMaterial({ color: 0x1d2327 }));
  overTop.rotation.x = -Math.PI / 2; overTop.position.y = 0.0946;
  over.add(overBody, overTop);
  over.visible = false;
  // Füllstandsfenster (Vorderseite, links neben dem Druckbild)
  const th = -1.35, wx = CAN_RADIUS * Math.sin(th), wz = CAN_RADIUS * Math.cos(th) + 0.0008;
  const track = new THREE.Mesh(new THREE.BoxGeometry(0.0055, 0.062, 0.0016), new THREE.MeshBasicMaterial({ color: 0x78909c }));
  track.position.set(wx, -0.012, wz); track.rotation.y = th;
  const fill = new THREE.Mesh(new THREE.BoxGeometry(0.0038, 1, 0.0022), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  fill.rotation.y = th;
  g.add(body, bandBottom, bandTop, bottom, shoulder, plate, bead, cup, skirt, head, flare, pad, insert, hole, over, track, fill);
  g.setCapColor = (c: string) => { insertMat.color.set(c); };
  g.setOvercap = (on: boolean) => { over.visible = on; };
  g.setFill = (f: number) => {
    const h = Math.max(0.001, Math.min(1, f)) * 0.058;
    fill.scale.y = h;
    fill.position.set(wx + Math.sin(th) * 0.0008, -0.041 + h / 2, wz + Math.cos(th) * 0.0008);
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
      m.setOvercap(true);                                              // im Regal steht die Dose mit Schutzkappe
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
