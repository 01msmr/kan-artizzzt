import * as THREE from 'three';
import type { App, Spike } from '../common/app';
import { APEX_BACK_M, coneSpec, poseFromRay } from '../common/cone';
import { CAPS, computeSpray } from '../common/spray';
import { PosterPlacementTool, type PreviewReason } from '../core/placement';
import { corner, rectFromPoints, type Corner, type PosterRect, type WallHit } from '../core/posterMath';
import type { Vec3 } from '../core/vec';
import { hashParams } from '../common/params';
import { PlacedPoster } from '../poster/placedPoster';
import type { MenuItem } from '../ui/menuModel';
import { loadRecord, restorePoster, savePoster } from '../poster/posterIO';
import { cloud } from '../poster/cloud';
import { MrWallProvider } from '../walls/mrWall';
import { buildPlaneOutlines, describePlane } from '../walls/planeOutlineView';
import { HintLabel } from '../ui/hintLabel';
import { nearestPlaneDistance, StaticWallProvider, virtualRoom, type WallProvider } from '../walls/planes';
import { buildRoomView } from '../walls/virtualRoomView';
import { BoundsTracker } from '../walls/boundsTracker';
import { airWall, AIR_DIST_DEFAULT, AIR_DIST_MAX, AIR_DIST_MIN, boundsKey, MIN_ROOM_AREA, pickWall, polygonArea, refineOffset, wallFromTouches, wallsFromBounds } from '../walls/boundsWalls';
import { buildAirWallView } from '../walls/airWallView';
import type { PlaneData } from '../walls/planes';

const ASPECTS: { name: string; v: number | null }[] = [
  { name: 'frei', v: null }, { name: 'A quer', v: Math.SQRT2 }, { name: 'A hoch', v: Math.SQRT1_2 }, { name: '16:9', v: 16 / 9 }, { name: '1:1', v: 1 },
];
const REASON: Record<PreviewReason, string> = {
  ok: '', tooSmall: 'zu klein (min. 20 cm)', degenerate: 'Punkte zu nah', otherWall: 'andere Wand', noWall: 'keine Wand', notPlaceable: 'hier nicht (Fenster/Bild/…)',
};
const OPPOSITE: Record<Corner, Corner> = { topLeft: 'bottomRight', bottomRight: 'topLeft', topRight: 'bottomLeft', bottomLeft: 'topRight' };
const DESKTOP_DIST = 0.15;
const DESKTOP_DWELL_FRAMES = 3;
const tup = (v: THREE.Vector3): Vec3 => [v.x, v.y, v.z];

/**
 * M1: Poster-Platzierung. Zwei Punkte (links oben, rechts unten), Vorschau, Klebestreifen, Eck-Griffe zum Anpassen, dann sprühen.
 * Wände kommen aus einem `WallProvider`: virtueller Raum (Desktop/VR) oder erkannte Raumebenen (MR, Plane Detection).
 */
export class M1Placement implements Spike {
  title = 'M1 · Poster-Platzierung';
  help = [
    'Trigger: Punkt A (links oben), dann Punkt B (rechts unten) · Grip: abbrechen bzw. Poster entfernen',
    'B: Seitenverhältnis (frei / A quer / A hoch / 16:9 / 1:1) · Grip an einer Ecke: Größe ziehen (nur solange nicht bemalt)',
    'MR: Wand sitzt zu tief? Controller-Spitze an die echte Wand + Stick-Klick gleicht die erkannte Ebene ab',
    'Nach dem Aufhängen: Trigger sprüht · A: Rückgängig · Stick-Klick: Wiederholen',
    'Stick nach oben: Poster in die Galerie speichern (geschieht auch beim Entfernen). Galerie, Download, Fortsetzen: Seite #gallery',
    'Fenster/Bilder werden nicht beklebt. Desktop: Maus + Tasten A/B/G',
  ];

  // für Tests/Diagnose öffentlich
  tool = new PosterPlacementTool();
  poster: PlacedPoster | null = null;
  provider: WallProvider = new StaticWallProvider(virtualRoom());
  mr: MrWallProvider | null = null;
  /** Woher die Wände kommen: erkannte Raumebenen (AR und, wenn der Browser sie liefert, auch VR) oder der feste virtuelle Raum. */
  wallSource: 'planes' | 'bounds' | 'touch' | 'air' | 'virtual' = 'virtual';
  /** Wandmodus in VR: automatisch (Ebenen > Begrenzung > Berühren > virtuell, kleine Begrenzung = Stationary), Luftwand (Stationary) oder virtueller Raum. */
  wallMode: 'auto' | 'air' | 'virtual' = 'auto';
  /** Luftwand (Stationary): Ebene in Armreichweite, Standort und Blickrichtung dazu (für das Bogen-Layout). */
  airWallPlane: PlaneData | null = null;
  airCenter: [number, number] = [0, 0];
  airFwd: Vec3 = [0, 0, -1];
  /** Roomscale-Begrenzung (VR) und Abgleich der Wände durch Berühren mit dem Controller. */
  bounds = new BoundsTracker();
  boundsWalls: PlaneData[] = [];
  wallOffsets: Record<string, number> = {};
  touchPoints: Vec3[] = [];
  touchWall: PlaneData | null = null;
  private boundsPolyKey = '';
  /** VR ohne Passthrough: erkannte Wände werden eingeblendet; ohne erkannte Wand nach dieser Zeit (s) Rückfall auf den virtuellen Raum. */
  noWallTimeoutS = 8;
  private vrPlaneView: THREE.Group | null = null;
  /** Griff der Luftwand: Mitte der Wand, Abstand vom Kopf, gefasst mit Grip (nur solange noch kein Poster hängt). */
  private airHandle: THREE.Mesh | null = null;
  private airDist = AIR_DIST_DEFAULT;
  private airGrab: 'left' | 'right' | null = null;
  private planeSig = '';
  private noWallS = 0;
  private inVr = false;
  /** Mixed Reality (Passthrough): echte Wand per Raumerkennung, sonst Rückfall auf Berührung oder Luftwand. */
  private inAr = false;
  private hint = new HintLabel();
  /** Ecke wird gezogen (Größe ändern). Jede Hand darf, aber nur eine gleichzeitig. */
  drag: { corner: Corner; opposite: Vec3; side: 'left' | 'right' } | null = null;

  protected room!: THREE.Group;
  private previewGroup = new THREE.Group();
  private previewFill!: THREE.Mesh;
  private previewLine!: THREE.LineLoop;
  private pin = new THREE.Mesh(new THREE.SphereGeometry(0.012), new THREE.MeshBasicMaterial({ color: 0x4fc3f7 }));
  private reticle = new THREE.Mesh(new THREE.RingGeometry(0.012, 0.018, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true }));
  private aspectIdx = 0;
  private armed = true;
  protected message = '';
  private pendingRestore: string | null = null;
  private saveLatch = false;
  private saving = false;
  private lastSaved = '';

  // Einhängepunkte für Erweiterungen (M4)
  protected paintWithRightHand = true;   // M1: rechter Controller sprüht mit fester Farbe
  protected gripRemovesPoster = true;    // M1: Grip abseits der Ecken entfernt das Poster (M4 braucht den Grip für Dosen)
  protected onPosterCreated(_app: App, _poster: PlacedPoster): void {}
  protected onPosterRemoved(_app: App): void {}
  protected beforeFlush(_app: App, _dt: number): void {}
  private lastReport = 0;

  init(app: App): void {
    this.pendingRestore = hashParams().get('restore');
    this.room = buildRoomView(virtualRoom());
    app.scene.add(this.room);

    this.previewGroup.matrixAutoUpdate = false;
    this.previewFill = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x66bb6a, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }));
    this.previewLine = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([x, y]) => new THREE.Vector3(x, y, 0))),
      new THREE.LineBasicMaterial({ color: 0x66bb6a }),
    );
    this.previewGroup.add(this.previewFill, this.previewLine);
    this.previewGroup.visible = false;
    this.pin.visible = false;
    this.reticle.visible = false;
    this.reticle.renderOrder = 20;
    app.scene.add(this.previewGroup, this.pin, this.reticle, this.hint.sprite);

    // Desktop-Ansicht: näher an die Rückwand
    app.camera.position.set(0, 1.5, -1.6);
    app.camera.lookAt(0, 1.5, -4.5);
  }

  onSessionStart(app: App, session: XRSession): void {
    const feats = (session as any).enabledFeatures as string[] | undefined;
    const blend = (session as any).environmentBlendMode as string | undefined;
    const ar = blend ? blend !== 'opaque' : true;
    this.inVr = !ar;
    this.inAr = ar;
    this.noWallS = 0;
    if (!ar) void this.bounds.start(session);
    if (feats?.includes('plane-detection')) {
      this.mr = new MrWallProvider();
      this.provider = this.mr;
      this.wallSource = 'planes';
      this.room.visible = false;
      app.log.log(ar ? 'Wände: erkannte Raumebenen (nur Label "wall" ist platzierbar)' : 'Wände (VR): erkannte Raumebenen, als Anzeige eingeblendet (nur Label "wall" ist platzierbar)');
    } else {
      this.useVirtualRoom();
      app.log.log('Wände: virtueller Raum' + (ar ? ' (plane-detection fehlt)' : ' (VR ohne Raumerkennung)'));
    }
  }

  private useVirtualRoom(): void {
    this.mr = null;
    this.provider = new StaticWallProvider(virtualRoom());
    this.wallSource = 'virtual';
    this.room.visible = true;
    this.clearPlaneView();
  }

  private clearPlaneView(): void {
    if (this.vrPlaneView) { this.vrPlaneView.removeFromParent(); this.vrPlaneView = null; }
    this.planeSig = '';
  }

  onSessionEnd(): void {
    this.inVr = false;
    this.inAr = false;
    this.hint.sprite.visible = false;
    this.bounds.stop();
    this.useVirtualRoom();
  }

  /** Statische Wände (Begrenzung oder Berührung) als Quelle setzen und in VR anzeigen. */
  private useStaticWalls(app: App, source: 'bounds' | 'touch' | 'air', planes: PlaneData[]): void {
    this.provider = new StaticWallProvider(planes);
    this.wallSource = source;
    this.room.visible = false;
    this.vrPlaneView?.removeFromParent();
    this.vrPlaneView = source === 'air' ? buildAirWallView(planes[0]) : buildRoomView(planes);
    app.scene.add(this.vrPlaneView);
    this.planeSig = '';
  }

  /** Kopfpose (Welt) für Luftwand und Berührungen. */
  protected head(app: App): { pos: Vec3; fwd: Vec3 } {
    const cam = app.renderer.xr.getCamera(); cam.updateMatrixWorld();
    const m = cam.matrixWorld;
    return { pos: [m.elements[12], m.elements[13], m.elements[14]], fwd: [-m.elements[8], -m.elements[9], -m.elements[10]] };
  }

  /** Stationary: Luftwand in Armreichweite quer zur Blickrichtung (einmal erzeugt, mit Stick-Klick neu gesetzt). */
  private ensureAirWall(app: App, why: string): void {
    if (this.wallSource === 'air' && this.airWallPlane) return;
    const h = this.head(app);
    this.airFwd = h.fwd; this.airCenter = [h.pos[0], h.pos[2]];
    this.airDist = AIR_DIST_DEFAULT;
    this.airWallPlane = airWall(h.pos, h.fwd, this.airDist);
    this.useStaticWalls(app, 'air', [this.airWallPlane]);
    app.log.log(`Wände (VR): Luftwand in Armreichweite (${why}). Abstand ändern: den Griff rechts an der Wand mit Grip fassen und vor/zurück ziehen (${AIR_DIST_MIN}–${AIR_DIST_MAX} m), oder Controller dorthin halten und Stick drücken.`);
  }

  /**
   * Griff der Luftwand: eine orange Kapsel rechts an der Wand in Brusthöhe. Hand dran + Grip halten = Wand folgt der Hand vor/zurück
   * (Abstand zum Kopf, auf die Blickrichtung der Wand projiziert). Sichtbar nur, solange kein Poster hängt (das Poster bliebe sonst zurück).
   */
  private updateAirHandle(app: App): void {
    const plane = this.airWallPlane;
    const show = (this.inVr || this.inAr) && this.wallSource === 'air' && !!plane && !this.poster;
    if (!show) {
      if (this.airHandle) this.airHandle.visible = false;
      this.airGrab = null;
      return;
    }
    if (!this.airHandle) {
      const geo = new THREE.CapsuleGeometry(0.025, 0.14, 6, 12);
      this.airHandle = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xff9800 }));
      this.airHandle.renderOrder = 30;
      app.scene.add(this.airHandle);
    }
    const hd = this.airHandle;
    hd.visible = true;
    const [cx, cz] = this.airCenter;
    const f = this.airFwd, n = Math.hypot(f[0], f[2]) || 1;
    const fx = f[0] / n, fz = f[2] / n;
    const right: Vec3 = [-fz, 0, fx];                                   // Blick nach −z: rechts = +x
    // Fassen / Loslassen
    const sides: ('right' | 'left')[] = ['right', 'left'];
    const handPos = (s: 'right' | 'left'): Vec3 | null => { const x = app.input[s]; return x.valid ? [x.gripPos.x, x.gripPos.y, x.gripPos.z] : null; };
    if (!this.airGrab) {
      for (const s of sides) {
        const p = handPos(s);
        if (!p) continue;
        const dx = p[0] - hd.position.x, dy = p[1] - hd.position.y, dz = p[2] - hd.position.z;
        const near = dx * dx + dy * dy + dz * dz < 0.12 * 0.12;
        hd.scale.setScalar(near ? 1.25 : 1);
        if (near && app.input[s].pressed('squeeze')) { this.airGrab = s; app.input.pulse(app.input[s], 0.4, 40); app.sfx.once('pin', p); break; }
      }
    } else {
      const x = app.input[this.airGrab], p = handPos(this.airGrab);
      if (!x.held('squeeze') || !p) { this.airGrab = null; hd.scale.setScalar(1); app.log.log(`Luftwand: ${(this.airDist * 100).toFixed(0)} cm vor dir`); }
      else {
        const d = Math.min(AIR_DIST_MAX, Math.max(AIR_DIST_MIN, (p[0] - cx) * fx + (p[2] - cz) * fz));
        if (Math.abs(d - this.airDist) > 0.004) {
          this.airDist = d;
          this.airWallPlane = airWall([cx, 0, cz], [fx, 0, fz], d);
          this.useStaticWalls(app, 'air', [this.airWallPlane]);
          app.input.pulse(x, 0.12, 15);
        }
      }
    }
    const d = this.airDist;
    hd.position.set(cx + fx * d + right[0] * 0.75, 1.05, cz + fz * d + right[2] * 0.75);
    hd.scale.setScalar(this.airGrab ? 1.3 : hd.scale.x);
  }

  private storeKey(): string | null { return this.bounds.polygon ? `kan.wallOffsets.${boundsKey(this.bounds.polygon)}` : null; }

  private rebuildBounds(app: App): void {
    const poly = this.bounds.polygon!;
    const key = this.storeKey()!;
    try { this.wallOffsets = JSON.parse(localStorage.getItem(key) ?? '{}'); } catch { this.wallOffsets = {}; }
    this.boundsWalls = wallsFromBounds(poly, this.wallOffsets);
    this.boundsPolyKey = boundsKey(poly);
    this.useStaticWalls(app, 'bounds', this.boundsWalls);
    app.log.log(`Wände (VR): Roomscale-Begrenzung (${polygonArea(poly).toFixed(1)} m²), Stationary-Modus wird erkannt, wenn sie fehlt oder kleiner als ${MIN_ROOM_AREA} m² ist. Echte Wand zum Abgleich mit dem Controller berühren und Stick drücken.`);
  }

  /**
   * VR: Wandquelle wählen. Rangfolge: erkannte Ebenen (genau) > Roomscale-Begrenzung (Start, durch Berühren abzugleichen) > Berührungen (Wand per Controller gesetzt)
   * > fester virtueller Raum. Erkannte Ebenen gewinnen jederzeit, auch wenn sie erst später eintreffen.
   */
  private updateVrWalls(app: App, dt: number): void {
    if (!this.inVr && !this.inAr) return;
    if (this.inAr) { this.updateArWalls(app, dt); return; }
    const poly0 = this.bounds.polygon;
    const smallBounds = !!poly0 && poly0.length >= 3 && polygonArea(poly0) < MIN_ROOM_AREA;      // Stationary: kleiner fester Kreis um den Standort
    if (this.wallMode === 'virtual') { if (this.wallSource !== 'virtual') this.useVirtualRoom(); return; }
    if (this.wallMode === 'air' || smallBounds) { this.ensureAirWall(app, this.wallMode === 'air' ? 'gewählt' : 'Stationary-Begrenzung erkannt'); return; }
    if (this.wallSource === 'air') { this.airWallPlane = null; this.wallSource = 'virtual'; this.clearPlaneView(); this.room.visible = true; }   // Modus verlassen
    const planes = this.mr?.planes ?? [];
    const havePlaneWalls = planes.some((p) => p.placeable);
    if (havePlaneWalls) {
      this.noWallS = 0;
      if (this.wallSource !== 'planes' && this.mr) { this.provider = this.mr; this.wallSource = 'planes'; this.room.visible = false; this.planeSig = ''; app.log.log('Wände (VR): erkannte Raumebenen'); }
      const sig = planes.map((p) => `${p.id}${p.label}${p.origin.map((v) => v.toFixed(2)).join(',')}${p.polygon.length}`).join('|');
      if (sig !== this.planeSig) {
        this.planeSig = sig;
        this.vrPlaneView?.removeFromParent();
        this.vrPlaneView = buildRoomView(planes);
        app.scene.add(this.vrPlaneView);
      }
      return;
    }
    this.noWallS += dt;
    if (this.noWallS <= this.noWallTimeoutS) return;                     // Raumerkennung bekommt Zeit
    const poly = this.bounds.polygon;
    if (poly && poly.length >= 3 && polygonArea(poly) >= MIN_ROOM_AREA) {
      if (this.wallSource !== 'bounds' || this.boundsPolyKey !== boundsKey(poly)) this.rebuildBounds(app);
    } else if (this.touchWall) {
      if (this.wallSource !== 'touch') this.useStaticWalls(app, 'touch', [this.touchWall]);
    } else if (this.wallSource !== 'virtual') {
      this.useVirtualRoom();
      app.log.log('Keine Wand erkannt (Raum in den Quest-Einstellungen einrichten) und keine Roomscale-Begrenzung: virtueller Raum. Echte Wand mit dem Controller berühren und Stick drücken, um sie zu setzen.');
    }
  }

  /**
   * MR: erkannte Wand-Ebenen gewinnen jederzeit. Kommen keine (Raum nicht eingerichtet, Berechtigung verweigert, keine Raumerkennung), gibt es nach
   * `noWallTimeoutS` eine per Berührung gesetzte Wand, sonst eine Luftwand vor dir, damit man nie ohne Wand dasteht.
   */
  private updateArWalls(app: App, dt: number): void {
    const planes = this.mr?.planes ?? [];
    const sig = planes.map((p) => `${p.id}${p.origin.map((v) => v.toFixed(1)).join(',')}${p.polygon.length}`).join('|');
    if (sig !== this.planeSig && this.wallSource === 'planes') {                       // Umrisse der erkannten Ebenen (Kontrolle gegen die echten Wände)
      this.planeSig = sig;
      this.vrPlaneView?.removeFromParent();
      this.vrPlaneView = buildPlaneOutlines(planes);
      app.scene.add(this.vrPlaneView);
    }
    if (planes.some((p) => p.placeable)) {
      this.noWallS = 0;
      if (this.wallSource !== 'planes' && this.mr && !this.poster) {
        this.provider = this.mr; this.wallSource = 'planes'; this.airWallPlane = null; this.clearPlaneView();
        app.log.log('Wände (MR): erkannte Raumebenen');
      }
      return;
    }
    if (this.poster || this.wallSource === 'air' || this.wallSource === 'touch') return;
    this.noWallS += dt;
    if (this.noWallS <= this.noWallTimeoutS) return;
    if (this.touchWall) this.useStaticWalls(app, 'touch', [this.touchWall]);
    else this.ensureAirWall(app, this.mr ? `keine Wand erkannt: ${planes.length} Ebenen, Raum in den Quest-Einstellungen einrichten` : 'keine Raumerkennung');
  }

  /**
   * Stick-Klick beim Platzieren: Die Controller-Spitze berührt die echte Wand. Begrenzung: nächste Wand dorthin verschieben (wird je Begrenzung
   * gespeichert). Sonst: Wand durch die Berührung legen (eine Berührung = quer zur Blickrichtung, zwei = Richtung durch beide Punkte).
   */
  /**
   * Erkannte Wand zu tief/zu hoch? Controller-Spitze an die echte Wand halten + Stick-Klick: Die Ebene wird dorthin verschoben
   * (gilt als Standard für alle Wände und wird gemerkt). Nur solange noch kein Poster hängt.
   */
  private calibratePlane(app: App, tip: Vec3): void {
    const mr = this.mr;
    if (!mr) return;
    const pick = nearestPlaneDistance(mr.planes, tip, this.head(app).pos);
    if (!pick) { this.hint.show('Keine erkannte Wand in 30 cm Nähe\nController direkt an die Wand halten', [tip[0], tip[1] + 0.12, tip[2]]); app.log.log('Abgleich: keine erkannte Wand in der Nähe der Controller-Spitze.'); app.sfx.once('reject', tip); return; }
    const off = mr.calibrate(pick.plane.id, pick.d);
    this.planeSig = '';
    app.log.log(`Wand abgeglichen: ${(pick.d * 100).toFixed(1)} cm verschoben (insgesamt ${(off * 100).toFixed(1)} cm zur erkannten Ebene).`);
    this.hint.show(`Wand abgeglichen: ${(pick.d * 100).toFixed(1)} cm\n(gesamt ${(off * 100).toFixed(1)} cm)`, [tip[0], tip[1] + 0.12, tip[2]]);
  }

  protected touchRealWall(app: App, tip: Vec3): void {
    if ((!this.inVr && !this.inAr) || this.poster) return;
    if (this.wallSource === 'air') {
      const h = this.head(app);
      const dir: Vec3 = [tip[0] - h.pos[0], 0, tip[2] - h.pos[2]];
      const dist = Math.hypot(dir[0], dir[2]);
      if (dist < 0.05) return;
      this.airFwd = dir; this.airCenter = [h.pos[0], h.pos[2]];
      this.airDist = Math.min(AIR_DIST_MAX, Math.max(AIR_DIST_MIN, dist));
      this.airWallPlane = airWall(h.pos, dir, dist);
      this.useStaticWalls(app, 'air', [this.airWallPlane]);
      app.log.log(`Luftwand gesetzt: ${(Math.min(AIR_DIST_MAX, Math.max(AIR_DIST_MIN, dist)) * 100).toFixed(0)} cm vor dir.`);
      app.input.pulse(app.input.right, 0.5, 40); app.sfx.once('pin', tip);
      return;
    }
    if (this.wallSource === 'planes' && this.mr?.planes.some((p) => p.placeable)) { this.calibratePlane(app, tip); return; }
    if (this.wallSource === 'bounds' && this.inVr) {
      const pick = pickWall(this.boundsWalls, tip);
      if (!pick) { app.log.log('Keine Begrenzungswand in der Nähe (näher an die Wand gehen).'); return; }
      const delta = refineOffset(pick.wall, tip);
      this.wallOffsets[pick.wall.id] = (this.wallOffsets[pick.wall.id] ?? 0) + delta;
      const key = this.storeKey();
      if (key) { try { localStorage.setItem(key, JSON.stringify(this.wallOffsets)); } catch { /* ohne Speicher weiter */ } }
      this.boundsWalls = wallsFromBounds(this.bounds.polygon!, this.wallOffsets);
      this.useStaticWalls(app, 'bounds', this.boundsWalls);
      app.log.log(`Wand abgeglichen: ${(delta * 100).toFixed(0)} cm verschoben (${(this.wallOffsets[pick.wall.id] * 100).toFixed(0)} cm gegenüber der Begrenzung).`);
    } else {
      const cam = app.renderer.xr.getCamera(); cam.updateMatrixWorld();
      const head = tup(new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld));
      this.touchPoints = this.touchPoints.length >= 2 ? [tip] : [...this.touchPoints, tip];          // dritte Berührung beginnt neu
      this.touchWall = wallFromTouches(this.touchPoints, head);
      if (this.touchWall) this.useStaticWalls(app, 'touch', [this.touchWall]);
      app.log.log(this.touchPoints.length === 1 ? 'Wand gesetzt (quer zur Blickrichtung). Für die genaue Richtung eine zweite Stelle an derselben Wand berühren.' : 'Wand gesetzt (Richtung durch beide Berührungen).');
    }
    app.input.pulse(app.input.right, 0.5, 40);
    app.sfx.once('pin', tip);
  }

  update(app: App, dt: number, frame?: XRFrame): void {
    const h = app.input.right;
    if (this.pendingRestore) { const id = this.pendingRestore; this.pendingRestore = null; void this.restore(app, id); }
    if (this.mr && frame) {
      const ref = app.renderer.xr.getReferenceSpace();
      if (ref) { this.mr.head = this.head(app).pos; this.mr.update(frame, ref); }
    }
    if (frame && this.inVr) { const ref = app.renderer.xr.getReferenceSpace(); if (ref) this.bounds.update(frame, ref); }
    this.updateVrWalls(app, dt);
    this.updateAirHandle(app);
    const o = tup(h.origin), d = tup(h.dir);
    const wallHit = h.valid ? this.provider.raycast(o, d) : null;

    this.updateReticle(wallHit);
    if (!this.poster) this.placing(app, h, wallHit); else this.placed(app, h, o, d, dt);
    if (this.poster) { this.poster.update(dt); this.beforeFlush(app, dt); this.poster?.paint.update(dt); }
    this.hint.update(dt);
    this.report(app, wallHit);
  }

  /** Zweite Hinweiszeile: was die Raumerkennung gerade liefert. */
  private wallSummary(hit: WallHit | null): string {
    const n = this.mr?.planes.length;
    const src = this.wallSource === 'planes' ? `${n} Ebenen erkannt` : ({ air: 'Luftwand', touch: 'berührte Wand', virtual: 'virtueller Raum', bounds: 'Begrenzung' } as const)[this.wallSource];
    return hit ? `"${hit.label ?? '?'}" · ${src}` : src;
  }

  // ---------------- Platzieren ----------------

  protected placing(app: App, h: App['input']['right'], wallHit: (WallHit & { t: number }) | null): void {
    for (const hd of [app.input.right, app.input.left]) if (hd.valid && hd.pressed('stick')) this.touchRealWall(app, tup(hd.origin));   // Controller-Spitze an die echte Wand + Stick-Klick
    const preview = this.tool.hover(wallHit);

    if (h.pressed('b')) {
      this.aspectIdx = (this.aspectIdx + 1) % ASPECTS.length;
      this.tool.setAspect(ASPECTS[this.aspectIdx].v);
    }
    if (h.pressed('squeeze')) {
      this.tool.cancel();
      if (this.tool.state === 'cancelled') this.tool.reset();
      app.input.pulse(h, 0.2, 40);
    }
    if (h.pressed('trigger')) {
      const ev = this.tool.trigger();
      if (ev === 'pinA') { app.input.pulse(h, 0.4, 40); this.message = ''; if (this.tool.a) app.sfx.once('pin', this.tool.a.point); }
      else if (ev === 'confirmed') { this.createPoster(app, this.tool.result!); app.input.pulse(h, 0.8, 90); }
      else if (ev === 'rejected') {
        app.input.pulse(h, 0.25, 30);
        app.sfx.once('reject', tup(h.origin));
        this.message = this.tool.state === 'idle'
          ? (wallHit && wallHit.placeable === false ? `hier nicht: ${wallHit.label}` : wallHit ? 'zu schräg (keine senkrechte Wand)' : 'keine Wand getroffen')
          : REASON[preview.reason];
        const tilt = wallHit ? (Math.asin(Math.min(1, Math.abs(wallHit.normal[1]))) * 180) / Math.PI : 0;
        const hp = wallHit ? wallHit.point : [h.origin.x + h.dir.x * 0.6, h.origin.y + h.dir.y * 0.6, h.origin.z + h.dir.z * 0.6] as Vec3;
        const miss = !wallHit && this.mr ? this.mr.miss(tup(h.origin), tup(h.dir)) : '';
    if (miss) app.log.log(`Strahl verfehlt alle Ebenen. Nächste: ${miss}`);
    if (miss && this.mr) { const hd = this.head(app).pos; for (const pl of this.mr.planes.slice(0, 12)) app.log.log(describePlane(pl, hd)); }
    this.hint.show(`${this.message}\n${this.wallSummary(wallHit)}${miss ? `\n${miss}` : ''}`, [hp[0], hp[1] + 0.14, hp[2]]);
        app.log.log(`Poster abgelehnt (${this.tool.state === 'idle' ? 'Punkt A' : 'Punkt B'}): ${this.message}`
          + (wallHit ? ` · Fläche "${wallHit.label}" (${wallHit.placeable ? 'platzierbar' : 'nicht platzierbar'}), ${(wallHit.t * 100).toFixed(0)} cm, Neigung ${tilt.toFixed(0)}° (max. 15°), Quelle ${this.wallSource}` : ` · keine Fläche getroffen, Quelle ${this.wallSource}`));
      }
    }

    // Vorschau
    const a = this.tool.a;
    this.pin.visible = this.tool.state === 'placingB' && !!a;
    if (a) this.pin.position.set(a.point[0] + a.normal[0] * 0.006, a.point[1] + a.normal[1] * 0.006, a.point[2] + a.normal[2] * 0.006);
    const r = this.tool.state === 'placingB' ? this.tool.preview.rect : null;
    this.previewGroup.visible = !!r;
    if (r) {
      this.setBasis(this.previewGroup, r, 0.004);
      const col = this.tool.preview.valid ? 0x66bb6a : 0xef5350;
      (this.previewFill.material as THREE.MeshBasicMaterial).color.set(col);
      (this.previewLine.material as THREE.LineBasicMaterial).color.set(col);
    }
  }

  private setBasis(g: THREE.Object3D, r: PosterRect, offset: number): void {
    const right = new THREE.Vector3(...r.right).multiplyScalar(r.width);
    const up = new THREE.Vector3(...r.up).multiplyScalar(r.height);
    const n = new THREE.Vector3(...r.normal);
    g.matrix.makeBasis(right, up, n).setPosition(new THREE.Vector3(...r.center).addScaledVector(n, offset));
    g.matrixWorldNeedsUpdate = true;
  }

  private createPoster(app: App, rect: PosterRect): void {
    this.poster = new PlacedPoster(app.renderer, rect);
    app.scene.add(this.poster.group);
    this.onPosterCreated(app, this.poster);
    this.poster.setHandlesVisible(true);
    this.poster.slap();
    // Klatschen der vier Klebestreifen, im Takt der Animation (je 60 ms versetzt), an der jeweiligen Ecke
    (['topLeft', 'topRight', 'bottomLeft', 'bottomRight'] as const).forEach((c, i) => app.sfx.once('slap', corner(rect, c), { delay: 0.12 + i * 0.06, rate: 0.9 + 0.07 * i }));
    this.armed = false; // Trigger erst loslassen, sonst wird beim Bestätigen sofort gesprüht
    this.previewGroup.visible = false;
    this.pin.visible = false;
    this.message = '';
  }

  // ---------------- Aufgehängt: Griffe, Sprühen ----------------

  menu(app: App): MenuItem[] {
    const poster = this.poster;
    const items: MenuItem[] = [];
    if (poster) {
      items.push(
        { id: 'save', kind: 'button', label: 'Speichern', onPress: () => { void this.save(app, 'Menü'); } },
        { id: 'new', kind: 'button', label: 'Neues Poster', onPress: () => this.requestRemove(app) },
        { id: 'undo', kind: 'button', label: 'Rückgängig', onPress: () => { poster.paint.undo(); } },
        { id: 'redo', kind: 'button', label: 'Wiederholen', onPress: () => { poster.paint.redo(); } },
      );
    }
    if (this.inVr) items.push({ id: 'wallmode', kind: 'cycle', label: 'Wand', value: ({ auto: 'automatisch', air: 'Luftwand (Stationary)', virtual: 'virtueller Raum' } as const)[this.wallMode], onPress: () => { this.wallMode = this.wallMode === 'auto' ? 'air' : this.wallMode === 'air' ? 'virtual' : 'auto'; this.airWallPlane = null; this.noWallS = 0; } });
    items.push({
      id: 'aspect', kind: 'cycle', label: 'Seitenverhältnis', value: ASPECTS[this.aspectIdx].name,
      onPress: () => { this.aspectIdx = (this.aspectIdx + 1) % ASPECTS.length; this.tool.setAspect(ASPECTS[this.aspectIdx].v); },
    });
    return items;
  }

  /** Poster wegnehmen auf Wunsch des Nutzers (Taste, Menü). Spikes mit Animation überschreiben das. */
  protected requestRemove(app: App): void { this.removePoster(app); }

  protected removePoster(app: App): void {
    this.endStroke();
    if (this.poster?.locked) void this.save(app, 'beim Entfernen');   // bemaltes Poster nicht verlieren
    this.poster?.dispose();
    this.poster = null;
    this.tool.reset();
    this.onPosterRemoved(app);
  }

  /** Hand mit etwas anderem beschäftigt (Dose, Poster in der Hand ...): greift keine Ecke. Spikes überschreiben das. */
  protected handBusy(_side: 'left' | 'right'): boolean { return false; }

  protected placed(app: App, h: App['input']['right'], o: Vec3, d: Vec3, dt: number): void {
    const poster = this.poster!;
    const xr = app.renderer.xr.isPresenting;
    const sides: ('right' | 'left')[] = xr ? ['right', 'left'] : ['right'];
    const handOf = (s: 'right' | 'left') => (s === 'right' ? h : app.input.left);
    const rayOf = (s: 'right' | 'left'): [Vec3, Vec3] => (s === 'right' ? [o, d] : [tup(app.input.left.origin), tup(app.input.left.dir)]);
    const ptOf = (s: 'right' | 'left') => { const hd = handOf(s); if (!hd.valid) return null; const [oo, dd] = rayOf(s); return poster.planePoint(oo, dd); };

    // Ecken: jede Hand darf ziehen, aber nur eine gleichzeitig (wer zuerst greift)
    let nearAny: Corner | null = null;
    if (!poster.locked) for (const s of sides) { const p = ptOf(s); const c = p ? poster.cornerNear(p) : null; if (c) { nearAny = c; break; } }
    poster.highlight(this.drag?.corner ?? nearAny);

    if (!this.drag && !poster.locked) {
      for (const s of sides) {
        const hd = handOf(s);
        if (!hd.valid || !hd.pressed('squeeze') || this.handBusy(s)) continue;
        const p = ptOf(s), c = p ? poster.cornerNear(p) : null;
        if (!c) continue;
        this.endStroke();
        this.drag = { corner: c, opposite: corner(poster.rect, OPPOSITE[c]), side: s };
        app.input.pulse(hd, 0.3, 40);
        break;
      }
    }
    if (h.pressed('squeeze') && !this.drag && this.gripRemovesPoster) { this.removePoster(app); return; }
    if (!this.gripRemovesPoster && h.pressed('b')) { this.requestRemove(app); return; }

    if (this.drag) {
      const dh = handOf(this.drag.side), pt = ptOf(this.drag.side);
      if (dh.held('squeeze')) {
        if (pt) {
          const r = rectFromPoints(this.drag.opposite, pt, poster.rect.normal, this.tool.opts);
          if (r && r.valid) poster.setRect(r.rect);
        }
      } else { poster.reallocate(); this.drag = null; }
      return;
    }

    if (!this.armed && h.trigger < 0.2) this.armed = true;
    // Speichern: Stick nach oben (Desktop: K)
    if (h.stickY < -0.7) { if (!this.saveLatch) { this.saveLatch = true; app.input.pulse(h, 0.3, 40); void this.save(app, 'manuell'); } } else this.saveLatch = false;
    // Undo/Redo (nicht während des Sprühens)
    if (h.pressed('a') && poster.paint.undo()) app.sfx.once('tick', tup(h.origin));
    if (h.pressed('stick') && poster.paint.redo()) app.sfx.once('tick', tup(h.origin));
    if (!this.paintWithRightHand) return;

    const hit = h.valid && this.armed && h.trigger > 0.05 ? poster.intersect(o, d) : null;
    if (hit) {
      const cap = CAPS[1];
      const dist = app.renderer.xr.isPresenting ? hit.t : DESKTOP_DIST;
      const sp = computeSpray(dist, cap, h.trigger, dt);
      const pose = app.renderer.xr.isPresenting ? poseFromRay(o, d, poster.rect, poster.pxPerM, APEX_BACK_M) : { ax: 0, ay: 0, h: (DESKTOP_DIST + APEX_BACK_M) * poster.pxPerM };
      poster.paint.extend('right', {
        cone: pose ? coneSpec(pose, cap.coneDeg, poster.pxPerM) : undefined,
        x: hit.px.x, y: hit.px.y, r: Math.max(0.6, sp.radiusM * poster.pxPerM), flow: sp.flow, color: 0xe53935,
        brush: { soft: cap.soft, grain: cap.grain }, dripFactor: 0.5, dwellFrames: app.renderer.xr.isPresenting ? 0 : DESKTOP_DWELL_FRAMES,
      });
      poster.lock();
      app.input.pulse(h, 0.15 + 0.35 * h.trigger, 30);
    } else this.endStroke();
  }

  private endStroke(): void { this.poster?.paint.end('right'); }

  // ---------------- Galerie: Speichern und Wiederherstellen ----------------

  protected wallKind(): 'virtual' | 'mr' { return this.mr ? 'mr' : 'virtual'; }

  /** Poster in die Galerie speichern. Liest die Pixel sofort, das Poster darf direkt danach entfernt werden. */
  protected async save(app: App, reason: string): Promise<void> {
    const poster = this.poster;
    if (!poster || this.saving) return;
    this.saving = true;
    try {
      poster.paint.update(0);                                  // anhängige Segmente zeichnen
      const meta = await savePoster(app.renderer, poster, this.wallKind());
      this.lastSaved = new Date().toLocaleTimeString('de-DE');
      app.log.log(`Gespeichert (${reason}): ${meta.name}`);
      this.message = 'gespeichert';
      app.sfx.once('chime');
    } catch (e) {
      app.log.log('Speichern fehlgeschlagen:', String(e));
      this.message = 'Speichern fehlgeschlagen';
    } finally { this.saving = false; }
  }

  private async restore(app: App, id: string): Promise<void> {
    try {
      // `cloud:<name>:<id>` = aus der Galerie auf dem Server, sonst aus der lokalen Galerie
      const parts = id.startsWith('cloud:') ? id.split(':') : null;
      const rec = parts ? await cloud.fetchRecord(parts[1], parts[2]) : await loadRecord(id);
      if (!rec) { app.log.log('Wiederherstellen: Poster nicht gefunden:', id); return; }
      if (rec.wall !== this.wallKind()) {
        app.log.log(`Wiederherstellen: Poster hing im ${rec.wall === 'mr' ? 'echten Raum (MR)' : 'virtuellen Raum'}, hier nicht möglich. In der Galerie als PNG laden.`);
        return;
      }
      if (this.poster) return;
      const poster = await restorePoster(app.renderer, rec);
      this.poster = poster;
      app.scene.add(poster.group);
      poster.setHandlesVisible(false);
      this.onPosterCreated(app, poster);
      this.previewGroup.visible = false; this.pin.visible = false;
      app.log.log(`Wiederhergestellt: ${rec.name}`);
    } catch (e) {
      app.log.log('Wiederherstellen fehlgeschlagen:', String(e));
    }
  }

  // ---------------- Anzeige ----------------

  private updateReticle(hit: WallHit | null): void {
    this.reticle.visible = !!hit;
    if (!hit) return;
    this.reticle.position.set(hit.point[0] + hit.normal[0] * 0.006, hit.point[1] + hit.normal[1] * 0.006, hit.point[2] + hit.normal[2] * 0.006);
    this.reticle.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...hit.normal));
    (this.reticle.material as THREE.MeshBasicMaterial).color.set(hit.placeable === false ? 0xffa726 : 0xffffff);
  }

  private report(app: App, hit: (WallHit & { t: number }) | null): void {
    const now = performance.now();
    if (now - this.lastReport < 300) return;
    this.lastReport = now;
    const L = app.log;
    L.setStatus('Wände', this.mr ? `MR, ${this.mr.planes.length} Ebenen` : 'virtueller Raum');
    const state = this.poster ? (this.drag ? 'Ecke ziehen' : this.poster.locked ? 'aufgehängt, bemalt' : 'aufgehängt') : this.tool.state === 'placingB' ? 'Punkt B setzen' : 'Punkt A setzen';
    L.setStatus('Zustand', state);
    L.setStatus('Seitenverh.', ASPECTS[this.aspectIdx].name);
    L.setStatus('Fläche', hit ? `${hit.label ?? '?'}${hit.placeable === false ? ' (nicht platzierbar)' : ''}, ${(hit.t * 100).toFixed(0)} cm` : '-');
    const r = this.poster?.rect ?? (this.tool.state === 'placingB' ? this.tool.preview.rect : null);
    L.setStatus('Größe', r ? `${r.width.toFixed(2)} x ${r.height.toFixed(2)} m` : '-');
    const reason = this.tool.state === 'placingB' ? REASON[this.tool.preview.reason] : '';
    L.setStatus('Hinweis', reason || this.message || '-');
    if (this.lastSaved) L.setStatus('Galerie', `zuletzt gespeichert ${this.lastSaved}`);
  }
}
