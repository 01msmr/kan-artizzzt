import * as THREE from 'three';
import palette from '../data/palette.json';
import { CAPS } from '../core/cans';
import type { WallShelf } from '../core/shelf';
import { add, dot, scale, sub, type Vec3 } from '../core/vec';
import { makeMarkerMesh } from './markerWallView';

/** Abstand Boden → Dosenmitte × 2 (die Dose reicht von −0,105 bis +0,0645 um ihre Mitte; Regalbretter liegen unter dem Boden). */
export const CAN_HEIGHT = 0.21;
export const CAN_RADIUS = 0.033;

export const colorHex = (colorId: string): string => palette.find((p) => p.id === colorId)?.hex ?? '#888888';
export const colorName = (colorId: string): string => palette.find((p) => p.id === colorId)?.name ?? colorId;

export interface CanMesh extends THREE.Group {
  setFill(fraction: number): void;
  setCapColor(hex: string): void;
  /** Schwarze Schutzkappe: nur vor der ersten Verwendung auf. */
  setOvercap(on: boolean): void;
  /** Farbreste an der Düse: Lackfarbe und Menge 0..1 (wächst mit dem Sprühen). */
  setResidue(hex: string, amount: number): void;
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
export const CAN_NOZZLE_LOCAL = new THREE.Vector3(0, 0.0605, -0.0108);
/** Abstand Dosenmitte → Oberkante des Sprühkopfs. */
export const CAN_TOP = 0.0645;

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
  const W = 512, H = 348, c = document.createElement('canvas');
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
  const body = new THREE.Mesh(new THREE.CylinderGeometry(CAN_RADIUS, CAN_RADIUS, 0.139, 32, 1, true), new THREE.MeshBasicMaterial({ map: canTexture(hex, name) }));
  body.position.y = -0.0355;                                          // −0,105 … +0,034
  const bandBottom = new THREE.Mesh(new THREE.CylinderGeometry(CAN_RADIUS + 0.0004, CAN_RADIUS + 0.0004, 0.0085, 32), silver);
  bandBottom.position.y = -0.1008;
  const bottom = new THREE.Mesh(new THREE.CircleGeometry(CAN_RADIUS - 0.001, 32), silverDark);
  bottom.rotation.x = Math.PI / 2; bottom.position.y = -0.1050;
  // Rollrand am Körper (nach außen gewölbter Metallring), darüber die S-förmige Schulter bis zur Plateaukante
  const rollProf = [[0.0328, 0.0345], [0.0338, 0.0360], [0.0341, 0.0385], [0.0337, 0.0410], [0.0322, 0.0428], [0.0302, 0.0436]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  const bandTop = new THREE.Mesh(new THREE.LatheGeometry(rollProf, 32), new THREE.MeshBasicMaterial({ color: 0xb9c1c6, side: THREE.DoubleSide }));
  const domeProf = [[0.0302, 0.0436], [0.0278, 0.0448], [0.0250, 0.0466], [0.0226, 0.0483], [0.0212, 0.0492], [0.0205, 0.0497]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  const shoulder = new THREE.Mesh(new THREE.LatheGeometry(domeProf, 32), new THREE.MeshBasicMaterial({ color: 0xc6cdd1, side: THREE.DoubleSide }));
  // dunkle Rille um den Ventilteller und der gerollte Ring des Ventiltellers
  const groove = new THREE.Mesh(new THREE.RingGeometry(0.0150, 0.0206, 32), new THREE.MeshBasicMaterial({ color: 0x23282b, side: THREE.DoubleSide }));
  groove.rotation.x = -Math.PI / 2; groove.position.y = 0.0498;
  const ringProf = [[0.0136, 0.0497], [0.0150, 0.0501], [0.0153, 0.0512], [0.0147, 0.0525], [0.0132, 0.0531]].map(([r, y]) => new THREE.Vector2(r, y));
  const bead = new THREE.Mesh(new THREE.LatheGeometry(ringProf, 28), new THREE.MeshBasicMaterial({ color: 0xaab3b8, side: THREE.DoubleSide }));
  const cup = new THREE.Mesh(new THREE.CircleGeometry(0.0132, 28), silverDark);
  cup.rotation.x = -Math.PI / 2; cup.position.y = 0.0531;
  // kleiner schwarzer Sprühkopf (≈ 16 mm breit, 11 mm hoch), leicht nach oben verjüngt, flache Oberseite
  const headProf = [[0.0090, 0.0530], [0.0091, 0.0545], [0.0084, 0.0592], [0.0080, 0.0636], [0.0076, 0.0645]].map(([r, y]) => new THREE.Vector2(r, y));
  const head = new THREE.Mesh(new THREE.LatheGeometry(headProf, 28), black);
  const headTop = new THREE.Mesh(new THREE.CircleGeometry(0.0076, 28), new THREE.MeshBasicMaterial({ color: 0x2b3338 }));
  headTop.rotation.x = -Math.PI / 2; headTop.position.y = 0.0646;
  // Düse: ovaler Knubbel vorn oben (Farbe = Kopftyp) mit Öffnung
  const CLEAN = new THREE.Color(0xcfd8dc);
  const insertMat = new THREE.MeshBasicMaterial({ color: CLEAN.clone() });
  const insert = new THREE.Mesh(new THREE.SphereGeometry(0.0029, 16, 12), insertMat);
  insert.scale.set(1, 1.15, 0.7); insert.position.set(0, CAN_NOZZLE_LOCAL.y, -0.0083);
  const hole = new THREE.Mesh(new THREE.CircleGeometry(0.0010, 12), new THREE.MeshBasicMaterial({ color: 0x111111 }));
  hole.rotation.y = Math.PI; hole.position.set(0, CAN_NOZZLE_LOCAL.y, CAN_NOZZLE_LOCAL.z - 0.0002);
  // dünner Farbring am Kopffuß: zeigt den Kopftyp (Düse selbst zeigt Farbreste)
  const collarMat = new THREE.MeshBasicMaterial({ color: 0xcfd8dc });
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.0094, 0.0096, 0.0022, 28), collarMat);
  collar.position.y = 0.0541;
  // Lackrest unter der Düse (läuft ein Stück am Kopf herab), erst sichtbar, wenn viel Farbe dran ist
  const dripMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const drip = new THREE.Mesh(new THREE.SphereGeometry(0.0016, 10, 8), dripMat);
  drip.scale.set(0.8, 2.4, 0.6); drip.position.set(0.0006, 0.0568, -0.0086); drip.visible = false;
  // Schutzkappe (Regal): breit, glänzend schwarz, deckt Kopf und Schulter
  const over = new THREE.Group();
  const overBody = new THREE.Mesh(new THREE.CylinderGeometry(0.0318, 0.0322, 0.040, 32), new THREE.MeshBasicMaterial({ color: 0x0f1316 }));
  overBody.position.y = 0.0625;
  const overTop = new THREE.Mesh(new THREE.CircleGeometry(0.0312, 32), new THREE.MeshBasicMaterial({ color: 0x1d2327 }));
  overTop.rotation.x = -Math.PI / 2; overTop.position.y = 0.0826;
  over.add(overBody, overTop);
  over.visible = false;
  // Füllstandsfenster (Vorderseite, links neben dem Druckbild)
  const th = -1.35, wx = CAN_RADIUS * Math.sin(th), wz = CAN_RADIUS * Math.cos(th) + 0.0008;
  const track = new THREE.Mesh(new THREE.BoxGeometry(0.0055, 0.062, 0.0016), new THREE.MeshBasicMaterial({ color: 0x78909c }));
  track.position.set(wx, -0.056, wz); track.rotation.y = th;
  const fill = new THREE.Mesh(new THREE.BoxGeometry(0.0038, 1, 0.0022), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  fill.rotation.y = th;
  g.add(body, bandBottom, bandTop, bottom, shoulder, groove, bead, cup, head, headTop, collar, insert, hole, drip, over, track, fill);
  g.setCapColor = (c: string) => { collarMat.color.set(c); };
  g.setOvercap = (on: boolean) => { over.visible = on; g.userData.overcap = on; };
  g.setResidue = (hexC: string, amount: number) => {
    const a = Math.max(0, Math.min(1, amount)), paint = new THREE.Color(hexC);
    insertMat.color.copy(CLEAN).lerp(paint, a);
    dripMat.color.copy(paint); drip.visible = a > 0.6;
    g.userData.residue = a;
  };
  g.userData.overcap = false; g.userData.residue = 0;
  g.setFill = (f: number) => {
    const h = Math.max(0.001, Math.min(1, f)) * 0.058;
    fill.scale.y = h;
    fill.position.set(wx + Math.sin(th) * 0.0008, -0.085 + h / 2, wz + Math.cos(th) * 0.0008);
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
  /** Zufälliger Stand je Platz (Versatz in x/z, Drehung um y); wird neu gewürfelt, wenn eine andere Dose dort steht. */
  private jitter = new Map<string, { can: unknown; dx: number; dz: number; rot: number }>();
  private caps = new Map<string, THREE.Group>();
  /** Marker-Ablage: kleines Brett links neben dem Düsen-Tablett, der Marker liegt neben der ersten Düse. */
  readonly markerSlot: Vec3;
  readonly markerMesh: THREE.Group;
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
    // Marker liegt unten neben der ersten Düse auf einem eigenen kleinen Brett, das das Tablett nach links verlängert
    const mx = -width / 2 - 0.1;
    const mboard = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.014, 0.1), wood);
    mboard.position.set(mx, trayY - 0.017, 0.05);
    this.group.add(mboard);
    this.markerSlot = [mx, trayY + 0.002, 0.045];
    this.markerMesh = makeMarkerMesh();
    this.markerMesh.rotation.z = Math.PI / 2;                      // liegt waagerecht: Körper nach links, Spitze (Ursprung des Meshes) rechts, zur ersten Düse hin
    this.markerMesh.rotation.y = 0.2;
    this.markerMesh.position.set(mx + 0.0825, trayY + 0.003, 0.045);
    this.group.add(this.markerMesh);
    for (const cs of shelf.capSlots) {
      const def = CAPS.find((c) => c.id === cs.capId)!;
      const m = makeCapMesh(def.hex);
      // liegend am vorderen Rand des Bretts, Öffnung zum Nutzer (+z): die Dose wird von vorn aufgedrückt
      m.rotation.x = -Math.PI / 2;
      m.position.set(cs.pos[0] + (Math.random() - 0.5) * 0.012, cs.pos[1] + 0.005, cs.pos[2] + (Math.random() - 0.5) * 0.006);
      m.rotation.z = (Math.random() - 0.5) * 0.8;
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

  /** Marker auf dem Brett zeigen/verbergen (verborgen, solange eine Hand ihn hält) und hervorheben. */
  setMarker(visible: boolean, hover = false): void { this.markerMesh.visible = visible; this.markerMesh.scale.setScalar(hover ? 1.15 : 1); }

  /** Sichtbarkeit, Füllstand und Hervorhebung der Dosen im Regal aus dem Logikzustand übernehmen. */
  sync(): void {
    for (const s of this.shelf.canSlots) {
      const m = this.cans.get(s.id)!;
      m.visible = !!s.can;
      let j = this.jitter.get(s.id);
      if (!j || j.can !== s.can) { j = { can: s.can, dx: (Math.random() - 0.5) * 0.03, dz: (Math.random() - 0.5) * 0.03, rot: (Math.random() - 0.5) * 0.7 }; this.jitter.set(s.id, j); }
      m.position.set(s.pos[0] + j.dx, s.pos[1], s.pos[2] + j.dz);
      m.rotation.y = j.rot;
      if (s.can) { m.setFill(s.can.fraction); m.setOvercap(!s.can.opened); m.setResidue(colorHex(s.colorId), s.can.residue); }
      m.scale.setScalar(this.hover.has(s.id) ? 1.18 : 1);
    }
    for (const [id, m] of this.caps) m.scale.setScalar(this.capHover.has(id) ? 1.4 : 1);
  }

  dispose(): void {
    this.group.removeFromParent();
  }
}
