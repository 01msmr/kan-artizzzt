import * as THREE from 'three';
import { XRControllerModelFactory } from 'three/examples/jsm/webxr/XRControllerModelFactory.js';
import type { App } from '../common/app';
import { APEX_BACK_M, coneSpec, poseFromRay, type ConeSpec } from '../common/cone';
import { computeSpray, luminance, SPRAY_LATEST, SPRAY_TECHNIQUES, sprayBrush, sprayTechnique } from '../common/spray';
import { CanState, CAPS, capById, SHAKE_FULL_S } from '../core/cans';
import { rayPlane } from '../core/posterMath';
import { ShakeDetector } from '../core/shaking';
import { SwipeDetector } from '../core/swipe';
import { SprayPlume } from '../shelf/sprayPlume';
import { WallShelf, type CanSlot } from '../core/shelf';
import { distance, type Vec3 } from '../core/vec';
import palette from '../data/palette.json';
import type { PlacedPoster } from '../poster/placedPoster';
import { CAN_NOZZLE_LOCAL, CAN_TOP, colorHex, colorName, makeCanMesh, ShelfView, type CanMesh } from '../shelf/shelfView';
import type { MenuItem } from '../ui/menuModel';
import { arcAzimuthClear, ARC_AZIMUTH_DEG, arcFrame } from '../walls/boundsWalls';
import { cloud, CloudError } from '../poster/cloud';
import { applyKey, isKeyId, nameKeyFields } from '../core/nameKeys';
import { missing, typing } from '../poster/cloudName';
import { MarkerWall, type FieldDef, type ScaleDef, type V2 } from '../core/markerWall';
import { nextStencil, STENCILS, stencilAt, stencilExtent, type StencilDef, type StencilMask } from '../core/stencils';
import { attachStencilPaint, disposeStencilMesh, makeStencilMesh, makeStencilShadow, setStencilShadow, setStencilTint, TINT_NORMAL, TINT_READY } from '../shelf/stencilView';
import { StencilPaint } from '../shelf/stencilPaint';
import { toUV } from '../core/posterMath';
import { makeMarkerMesh, MARKER_WIDTH_M, MarkerWallView } from '../shelf/markerWallView';
import { M1Placement } from './m1-placement';
import { edgeDistanceM, extendedHit, maskToWall, WALL_PX_PER_M, WallLayer } from '../poster/wallLayer';

type Side = 'left' | 'right';
interface Held { can: CanState; mesh: CanMesh; shake: ShakeDetector; pos: THREE.Vector3; vel: THREE.Vector3; accel: number; /** Düsenöffnung (Weltposition) und Sprührichtung: der Strahl beginnt dort und geht entlang der Düse. */ noz: THREE.Vector3; ndir: THREE.Vector3 }
interface HeldCap { capId: string; mesh: THREE.Group; pos: THREE.Vector3; dwell: number }
/** Angeheftete Schablone auf dem Poster. */
interface Pinned { def: StencilDef; mask: StencilMask; mesh: THREE.Group; paint: StencilPaint }
/** Poster in der Hand (von der Wand abgezogen). */
interface Torn { side: Side; grab: Vec3; m0: THREE.Matrix4; delta: Vec3 }
/** Poster verlässt die Szene: zerknüllt oder in die Mappe geschoben. */
interface Leaving { kind: 'crumple' | 'mappe'; t: number; m1: THREE.Matrix4; center: Vec3; target: Vec3 }
/** Losgelassene Dose, die zum Regalplatz (oder, wenn leer, zum Eimer) gezogen wird. */
interface Falling { can: CanState; mesh: CanMesh; pos: THREE.Vector3; vel: THREE.Vector3; landed: number; kind: 'slot' | 'bin'; slotId?: string }

const CONSUMPTION = [
  { name: 'realistisch (1x)', v: 1 },
  { name: 'Spaß (0,5x)', v: 0.5 },
  { name: 'Test (25x): Dose in ~30 s leer', v: 25 },
];
const DESKTOP_DIST = 0.15;
const DESKTOP_DWELL_FRAMES = 3;
const GRAB_RADIUS_XR = 0.1;
const GRAB_RADIUS_DESKTOP = 0.08;
const ATTACH_DIST = 0.035;     // Kopf näher als 3,5 cm an der Düse: aufstecken
const ATTACH_DIST_XR = 0.07;   // XR: Kopf (Spitze des Zielstrahls) näher als 7 cm an der Düsenöffnung
const CAP_REACH_XR = 0.15;     // XR: der Kopf hängt 15 cm vor dem Controller
const ATTACH_DWELL = 0.1;      // ... und kurz dort halten (s)
const NOZZLE_OFFSET = CAN_TOP;   // Oberkante des Sprühkopfs über dem Dosenmittelpunkt
/** Versatz der Düsenöffnung gegen den Grip-Ursprung (x rechts, y oben, z nach hinten, Meter; x für die linke Hand gespiegelt). Auf der Quest abzustimmen (?noz=x,y,z in cm). */
const CAN_NOZZLE_OFFSET: [number, number, number] = [0, 0, 0];
/**
 * Dose in der Hand, im Koordinatensystem des Controller-Griffs (Grip-Raum, in der Testanzeige: x rot, y grün, z blau): Die Düsenöffnung sitzt im Ursprung
 * (plus `canNozzleOffset`, Standard 0), die Dosenachse liegt in der grün-blauen Ebene und ist um diesen Winkel von Grün Richtung Blau gedreht.
 * Die Düse sprüht seitlich (rot, ±x): rechte Hand nach links, linke gespiegelt. Auf der Quest abzustimmen.
 */
const CAN_AXIS_TILT_DEG = 65;   // 30° + 40° um die Sprührichtung (violette Achse), davon 5° zurückgedreht, in der grün-blauen Ebene von Grün nach Blau
const SHELF_BOTTOM_Y = 0.85;   // Unterkante des Regals über dem Boden, obere Dosenreihe liegt dann auf ca. 1,45 m
const SHELF_REACH_M = 0.75;       // Luftwand: Regal und Marker-Wand höchstens so weit vom Nutzer (Armreichweite)
const SWIPE_MIN_WALL_DIST = 0.2;   // Wisch-Geste (Rückgängig/Wiederholen) zählt nur in der Luft, nicht beim Führen einer Schablone an der Wand
const PLUME_FREE_LENGTH_M = 0.6;   // Sprühnebel ohne Wand im Strahl: so lang wird er gezeichnet
const SHELF_GAP = 0.25;        // Abstand zwischen Poster und Regal
/** Vorzeichnung: Skizzenblau (wie der „Non-Photo-Blue"-Stift), Kreide-Charakter (matt, leicht körnig). */
const SKETCH_COLOR = 0x4f7cff;
/** Marker auf dem Poster: deckender, dicker Strich (Ø 1,6 cm) in Skizzenblau. */
const SKETCH_BRUSH = { soft: 0.1, grain: 0 };
const MARKER_POSTER_R_M = 0.008;
const GRAB_RADIUS_MARKER = 0.1;
const PIN_MAX_DIST = 0.02;       // Schablone an der Wand (weniger als 2 cm): Trigger = anheften
const PIN_MAX_SPEED = 0.1;       // ... und nicht, solange sie gerade schnell über die Wand wischt (m/s)
const PIN_Z_M = 0.004;           // angeheftete Schablone liegt fast an der Wand
const MAX_PINNED = 6;
const STENCIL_STICK = 0.7;
const WALL_ORIGIN_Y = 1.55;      // Höhe der Marker-Felder
const MARKER_REACH = 0.10;       // Länge des Markers vor dem Controller (Spitze)
const MARKER_KEY_DIST = 0.012;   // Taste drücken: Spitze höchstens 1,2 cm von der Wand (auch ohne Trigger), sonst Trigger
const MARKER_DRAW_DIST = 0.03;   // gezeichnet wird nur, wenn die Spitze weniger als 3 cm von der Wand entfernt ist
const DESKTOP_TEAR_OFF = 0.3;    // Desktop: abgezogenes Poster schwebt so weit vor der Wand
const TEAR_CORNER_R = 0.12;      // Poster abziehen: Controller-Spitze höchstens so weit von einer Ecke
const TAP_DIST = 0.05;           // Controller-Spitzen näher als 5 cm = Berührung
const TAP_SPEED = 0.3;           // ... mit mindestens 0,3 m/s Annäherung (sonst nur Vorbeiführen)
const TAP_WINDOW_S = 1.2;        // zwei Tipps in dieser Zeit = Zerknüllen
const LEAVE_S = 0.5;             // Dauer von Zerknüllen / In-die-Mappe-Schieben
const FIELDS: FieldDef[] = [
  { id: 'save', label: 'Speichern', x: -0.11, y: 0, size: 0.08, threshold: 0.8 },   // wichtig: erst bei 80 % Füllung
  { id: 'undo', label: 'Zurück', x: 0, y: 0, size: 0.08, threshold: 0.4 },
  { id: 'redo', label: 'Weiter', x: 0.11, y: 0, size: 0.08, threshold: 0.4 },
];
const tup = (v: THREE.Vector3): Vec3 => [v.x, v.y, v.z];
/** Intensitäts-Skalen unter den Feldern (Marker darüberziehen). Reihenfolge der Stufen: schwach → stark. */
const SCALES: ScaleDef[] = [
  { id: 'volume', label: 'Ton', x: 0, y: -0.12, w: 0.3, h: 0.06, labels: Array.from({ length: 11 }, (_, i) => (i === 0 ? 'aus' : `${i * 10} %`)) },
  { id: 'consumption', label: 'Verbrauch', x: 0, y: -0.19, w: 0.3, h: 0.06, labels: ['Spaß 0,5×', 'echt 1×', 'Test 25×'] },
  { id: 'scarcity', label: 'Vorrat', x: 0, y: -0.26, w: 0.3, h: 0.06, labels: ['unbegrenzt', 'knapp'] },
  { id: 'sketch', label: 'Skizze', x: 0, y: -0.33, w: 0.3, h: 0.06, labels: ['aus', 'sichtbar'] },
];
/** Stufe der Skala „Verbrauch" → Index in CONSUMPTION (dort: echt, Spaß, Test). */
const CONSUMPTION_BY_STEP = [1, 0, 2];
/**
 * M4/M5: Wandregal neben dem Poster, Dosen greifen (Grip halten), Farbe = andere Dose. Beide Hände können je eine Dose halten.
 * Dosen haben echte Füllmenge (400 ml), müssen geschüttelt werden, spucken bei wenig Druck und gehen leer. Leere Dosen kommen in den Eimer.
 * Baut auf der Poster-Platzierung aus M1 auf.
 */
export class M4Shelf extends M1Placement {
  title = 'M4–M6 · Regal, Dosen & Köpfe';
  help = [
    'Erst Poster aufhängen (Trigger A, Trigger B), dann erscheint das Regal rechts daneben',
    'Grip an einer Dose halten = Dose nehmen und halten, Grip loslassen: am Regal einrasten, im Eimer entsorgen, sonst fällt sie',
    'Trigger sprüht (Dose vorher schütteln!). Beide Hände können je eine Dose halten.',
    'Leere Hand = dicker Marker: Felder links vom Poster ausfüllen (Rückgängig/Wiederholen bei 40 %, Speichern bei 80 %). Poster mit Grip abziehen: in die Mappe = speichern, sonst wird es zerknüllt (B: zerknüllen)',
    'A: Rückgängig · Stick-Klick rechts: Wiederholen. Zu viel Farbe an einer Stelle läuft als Drip nach unten',
    'Köpfe: Dose in der einen Hand, Grip an einem Kopf auf dem unteren Brett mit der anderen, Kopf an die Düse halten = aufstecken',
    'Schnellwechsel: Thumbstick links/rechts (Desktop: Q/E) wechselt den Kopf der gehaltenen Dose · Fan: Controller drehen dreht den Fächer',
    'Skalen unter den Feldern (Ton, Verbrauch, Vorrat): Marker darüberziehen, Füllung = Wert, abgesetzt wird er übernommen. Handgelenk-Menü (ansehen, Strahl + Trigger; linkes X: Menü/Log) bleibt als Fallback',
    'Stick nach oben (rechts): Poster in die Galerie speichern (auch beim Entfernen). Galerie, Download, Fortsetzen: Seite #gallery',
  ];

  protected paintWithRightHand = false;
  protected gripRemovesPoster = false;

  shelf: WallShelf | null = null;
  view: ShelfView | null = null;
  held: Record<Side, Held | null> = { left: null, right: null };
  falling: Falling[] = [];
  heldCap: Record<Side, HeldCap | null> = { left: null, right: null };
  binned = 0;
  consumptionIdx = 0;
  /** Sprühtechnik (siehe common/spray.ts): v1 altes Dichtemodell, v2 Aerosol-Kegel, weitere zählen hoch. Standard: die neueste, URL ?spray=v1. */
  sprayTech: string = sprayTechnique(new URLSearchParams(location.search).get('spray') ?? SPRAY_LATEST).id;
  scarcity = false;

  nameBase = '';
  private nameHint = '';
  private claiming = false;
  private needNameHint = false;
  markerWall: MarkerWall | null = null;
  wallView: MarkerWallView | null = null;
  torn: Torn | null = null;
  leaving: Leaving | null = null;
  private markerMesh: Record<Side, THREE.Group | null> = { left: null, right: null };
  private plume: Record<Side, SprayPlume | null> = { left: null, right: null };
  private swipe: Record<Side, SwipeDetector> = { left: new SwipeDetector(), right: new SwipeDetector() };
  private shakeHintT: Record<Side, number> = { left: 0, right: 0 };
  private markerLast: Record<Side, V2 | null> = { left: null, right: null };
  /** Taste, die diese Hand gerade gedrückt hält (löst erst wieder aus, wenn die Hand die Taste verlassen hat). */
  private keyDown: Record<Side, string | null> = { left: null, right: null };
  /** Schablonen (D29): Auswahl der freien Hand (Index in STENCILS, STENCILS.length = keine), angeheftete auf dem Poster. */
  /** Düsenöffnung im Strahl-Koordinatensystem (siehe CAN_NOZZLE_OFFSET). Tests setzen sie auf 0. */
  /** Zum Abstimmen: ?noz=x,y,z in cm (Strahlsystem, x für die linke Hand gespiegelt). */
  canNozzleOffset: [number, number, number] = (() => {
    const v = new URLSearchParams(location.search).get('noz')?.split(',').map((t) => Number(t) / 100);
    return v && v.length === 3 && v.every(Number.isFinite) ? [v[0], v[1], v[2]] : [...CAN_NOZZLE_OFFSET];
  })();
  canAxisTiltDeg = CAN_AXIS_TILT_DEG;
  private readonly tmpBasis = new THREE.Matrix4();
  private readonly tmpQ = new THREE.Quaternion();
  stencilIdx = STENCILS.length;
  pinned: Pinned[] = [];
  /** Trigger wurde in der Luft gedrückt: Marker statt Schablone, bis der Trigger losgelassen wird. */
  penMode: Record<Side, boolean> = { left: false, right: false };
  private stencilMesh: Record<Side, THREE.Group | null> = { left: null, right: null };
  private stencilLatch: Record<Side, boolean> = { left: false, right: false };
  /** Marker in der Hand: wird wie eine Dose aus der Ablage neben der ersten Düse genommen (Grip), erneuter Grip-Druck legt ihn zurück. */
  markerHeld: Record<Side, boolean> = { left: false, right: false };
  private markerFlying: { mesh: THREE.Group; t: number } | null = null;
  /** XR: die Hand, die zuerst eine Dose gewählt hat. Sie ist die aktive Sprühhand und zeigt keine Schablonen (die hält die andere Hand). Wird mit dem Poster zurückgesetzt. */
  activeSide: Side | null = null;
  /** Farbe auf der gehaltenen Schablone je Hand und ihr Schatten auf der Wand. */
  private stencilPaint: Record<Side, StencilPaint | null> = { left: null, right: null };
  private stencilShadow: Record<Side, THREE.Group | null> = { left: null, right: null };
  private lastHandPos: Record<Side, Vec3 | null> = { left: null, right: null };
  private tap = { count: 0, first: 0, near: false, prevD: 1, clock: 0 };
  private handSpeed: Record<Side, number> = { left: 0, right: 0 };

  private hover: Record<Side, string | null> = { left: null, right: null };
  private capHover: Record<Side, string | null> = { left: null, right: null };
  private quickLatch: Record<Side, boolean> = { left: false, right: false };
  /** Düse, die zuletzt aufgedrückt wurde: erst wieder, wenn die Dose sich von der Düse entfernt hat. */
  private capLatch: Record<Side, string | null> = { left: null, right: null };
  private lastReport2 = 0;
  private sceneRef!: THREE.Scene;
  /** Farbnebel neben dem Poster: je Poster eine Wandschicht, bleibt nach dem Abnehmen stehen (bis zum Ende der Session). */
  private wallLayers = new Map<PlacedPoster, WallLayer>();
  /** Testsetting: zeigt für die Hand mit der Dose die Lage des echten Controllers (Modell, Achsen, Zielstrahl, Griffachse, Sprührichtung). */
  showController = new URLSearchParams(location.search).has('ctrl');
  private gizmo: Record<Side, THREE.Group | null> = { left: null, right: null };

  init(app: App): void {
    super.init(app);
    this.sceneRef = app.scene;
    cloud.on('needName', () => { this.needNameHint = true; app.sfx.once('tick'); });
    cloud.on('named', () => { this.needNameHint = false; });
  }

  // ---------------- Poster <-> Regal ----------------

  protected onPosterCreated(_app: App, poster: PlacedPoster): void {
    this.buildShelf(poster);
  }

  protected onPosterRemoved(app: App): void {
    app.rayHidden = false;
    for (const side of ['left', 'right'] as Side[]) { app.sfx.spray(side, null); app.sfx.rattle(side, null); }
    this.clearShelf(true);                 // Regal und Marker-Wand bleiben stehen (bis das nächste Poster sie neu aufbaut)
  }

  /** Poster wegnehmen = zerknüllen (mit Autosave, wenn bemalt). */
  protected requestRemove(app: App): void {
    if (!this.poster || this.leaving || this.torn) return;
    this.startLeaving(app, 'crumple');
  }

  private posterHandPoint(app: App, side: Side): Vec3 | null {
    const h = this.hand(app, side);
    if (!h.valid || !this.poster) return null;
    if (app.renderer.xr.isPresenting) return tup(h.gripPos);
    return this.poster.planePoint(tup(h.origin), tup(h.dir));      // Desktop: in der Ebene des Posters
  }

  private startLeaving(app: App, kind: Leaving['kind']): void {
    const poster = this.poster!;
    const delta = this.torn?.delta ?? [0, 0, 0];
    const c = poster.rect.center;
    this.leaving = {
      kind, t: 0, m1: poster.group.matrix.clone(), center: [c[0] + delta[0], c[1] + delta[1], c[2] + delta[2]],
      target: this.wallView ? this.wallView.toWorld(this.wallView.mappeLocal) : c,
    };
    this.torn = null;
    app.sfx.once(kind === 'crumple' ? 'crumple' : 'shelfReturn', this.leaving.center);
    if (kind === 'mappe') { app.sfx.once('chime', this.leaving.center); void this.save(app, 'Mappe'); }
  }

  /** Hand mit Dose, Kopf oder Poster beschäftigt: greift keine Ecke zum Größe-Ziehen. Nur eine Hand gleichzeitig am Poster. */
  protected handBusy(side: Side): boolean { return !!this.held[side] || !!this.heldCap[side] || !!this.torn; }

  /** Poster abziehen, tragen, loslassen (Mappe = speichern, sonst zerknüllen), und die Austritts-Animation. */
  private updatePosterMotion(app: App, dt: number): void {
    const poster = this.poster;
    if (!poster) return;
    const n = poster.rect.normal;

    if (this.leaving) {
      const L = this.leaving;
      L.t += dt;
      const k = Math.min(1, L.t / LEAVE_S), e = k * k * (3 - 2 * k);
      const c = new THREE.Vector3(...L.center);
      const m = new THREE.Matrix4();
      if (L.kind === 'crumple') {
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.9 * e, 0.6 * e, 5 * e));
        const sc = 1 - 0.85 * e;
        m.makeTranslation(c.x, c.y, c.z)
          .multiply(new THREE.Matrix4().makeRotationFromQuaternion(q))
          .multiply(new THREE.Matrix4().makeScale(sc, sc * (1 - 0.3 * e), sc))
          .multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
      } else {
        const t = new THREE.Vector3(...L.target).sub(c).multiplyScalar(e);
        const sc = 1 - 0.8 * e;
        m.makeTranslation(c.x + t.x, c.y + t.y, c.z + t.z)
          .multiply(new THREE.Matrix4().makeScale(sc, sc, 1))
          .multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
      }
      poster.group.matrix.copy(m.multiply(L.m1));
      poster.group.matrixWorldNeedsUpdate = true;
      if (k >= 1) { this.leaving = null; this.removePoster(app); }
      return;
    }

    // Poster tragen
    if (this.torn) {
      const T = this.torn, h = this.hand(app, T.side);
      const p = this.posterHandPoint(app, T.side);
      const xr = app.renderer.xr.isPresenting;
      if (p) {
        T.delta = [p[0] - T.grab[0], p[1] - T.grab[1], p[2] - T.grab[2]];
        if (!xr) T.delta = [T.delta[0] + n[0] * DESKTOP_TEAR_OFF, T.delta[1] + n[1] * DESKTOP_TEAR_OFF, T.delta[2] + n[2] * DESKTOP_TEAR_OFF];
        poster.group.matrix.copy(new THREE.Matrix4().makeTranslation(...T.delta).multiply(T.m0));
        poster.group.matrixWorldNeedsUpdate = true;
        const hot = this.wallView && p ? distance(p, this.wallView.toWorld(this.wallView.mappeLocal)) <= this.wallView.mappeRadius : false;
        this.wallView?.setMappeHot(hot);
      }
      // Zerknüllen: mit dem anderen Controller zweimal gegen den haltenden tippen
      if (xr && this.detectDoubleTap(app, dt, T.side)) { this.wallView?.setMappeHot(false); this.startLeaving(app, 'crumple'); return; }
      if (!h.held('squeeze')) {
        this.wallView?.setMappeHot(false);
        const pos = p ?? T.grab;
        const onMappe = this.wallView ? distance(pos, this.wallView.toWorld(this.wallView.mappeLocal)) <= this.wallView.mappeRadius : false;
        if (onMappe) this.startLeaving(app, 'mappe');
        else if (xr) {                                   // XR: woanders loslassen = zurück an die Wand (zerknüllt wird mit dem Doppeltipp)
          poster.group.matrix.copy(T.m0); poster.group.matrixWorldNeedsUpdate = true; this.torn = null;
          app.sfx.once('slap', poster.rect.center);
        } else this.startLeaving(app, 'crumple');        // Desktop/iPad: ohne Controller direkt zerknüllen
      }
      return;
    }

    // Abziehen: in XR nur an einer Ecke eines bemalten Posters (Klebestreifen!), jede Hand, aber nur eine gleichzeitig.
    // Unbemaltes Poster: die Ecke zieht die Größe (M1). Desktop/iPad: Grip auf dem Papier.
    if (this.drag) return;
    for (const side of (app.renderer.xr.isPresenting ? ['left', 'right'] : ['right']) as Side[]) {
      const h = this.hand(app, side);
      if (!h.valid || !h.pressed('squeeze') || this.held[side] || this.heldCap[side] || this.hover[side] || this.capHover[side]) continue;
      const p = this.posterHandPoint(app, side);
      if (!p) continue;
      const xr = app.renderer.xr.isPresenting;
      if (xr) {
        if (!poster.locked) continue;
        const q = this.stencilPoint(app, side);
        if (!q || !poster.cornerNear(q, TEAR_CORNER_R)) continue;
        if (this.pinnedAt(q, xr)) continue;                        // Grip auf einer angehefteten Schablone nimmt sie ab, nicht das Poster
      } else {
        const uv = toUV(poster.rect, p);
        if (uv.u < 0 || uv.u > 1 || uv.v < 0 || uv.v > 1) continue;
        if (poster.cornerNear(p, 0.1)) continue;                   // Ecke = Größe ziehen
        if (this.pinnedAt(p, xr)) continue;
      }
      this.endPaintHands();
      const la = this.hand(app, 'left'), ra = this.hand(app, 'right');
      const d0 = la.valid && ra.valid ? Math.hypot(la.origin.x - ra.origin.x, la.origin.y - ra.origin.y, la.origin.z - ra.origin.z) : 1;
      this.tap = { count: 0, first: 0, near: d0 < TAP_DIST, prevD: d0, clock: 0 };    // wer beim Greifen schon nahe ist, tippt nicht
      this.torn = { side, grab: p, m0: poster.group.matrix.clone(), delta: [0, 0, 0] };
      app.input.pulse(h, 0.5, 40);
      app.sfx.once('slap', p);
      break;
    }
  }

  /** Zwei Tipps der Controller-Spitzen innerhalb von TAP_WINDOW_S: true im Frame des zweiten Tipps. */
  private detectDoubleTap(app: App, dt: number, holder: Side): boolean {
    const t = this.tap;
    t.clock += dt;
    const a = this.hand(app, 'left'), b = this.hand(app, 'right');
    if (!a.valid || !b.valid) { t.near = false; return false; }
    const d = Math.hypot(a.origin.x - b.origin.x, a.origin.y - b.origin.y, a.origin.z - b.origin.z);
    const speed = (t.prevD - d) / Math.max(dt, 1 / 240);          // Annäherung (m/s), positiv = aufeinander zu
    const near = d < TAP_DIST;
    let tapped = false;
    if (near && !t.near && speed > TAP_SPEED) {
      if (t.count === 0 || t.clock - t.first > TAP_WINDOW_S) { t.count = 1; t.first = t.clock; } else t.count++;
      tapped = true;
      app.input.pulse(a, 0.5, 30); app.input.pulse(b, 0.5, 30);
      app.sfx.once('tick', [(a.origin.x + b.origin.x) / 2, (a.origin.y + b.origin.y) / 2, (a.origin.z + b.origin.z) / 2]);
    }
    t.near = near; t.prevD = d;
    void holder;
    if (tapped && t.count >= 2) { t.count = 0; return true; }
    return false;
  }

  private endPaintHands(): void { for (const s of ["left", "right"] as Side[]) { this.poster?.paint.end(s); this.plume[s]?.hide(); } }

  /** Leere Hand = dicker Marker: zeichnet nur auf den Feldern der Marker-Wand. */
  private markerStep(app: App, side: Side, active = true): void {
    const wall = this.markerWall, view = this.wallView;
    const h = this.hand(app, side);
    let mesh = this.markerMesh[side];
    if (!active) {                                                    // Schablone in der Hand: kein Marker
      if (mesh) mesh.visible = false;
      this.markerLast[side] = null;
      this.poster?.paint.end(`sketch-${side}`);
      return;
    }
    if (!wall || !view || !h.valid || (this.torn?.side === side)) { if (mesh) mesh.visible = false; this.markerLast[side] = null; return; }
    if (!mesh) { mesh = makeMarkerMesh(); this.sceneRef.add(mesh); this.markerMesh[side] = mesh; }
    const xr = app.renderer.xr.isPresenting;
    const o = tup(h.origin), d = tup(h.dir);
    const f = view.frame;
    const planePt: Vec3 = [f.origin[0], f.origin[1], f.origin[2]];
    let tip: Vec3, dist: number;
    if (xr) {
      tip = [o[0] + d[0] * MARKER_REACH, o[1] + d[1] * MARKER_REACH, o[2] + d[2] * MARKER_REACH];
      dist = (tip[0] - planePt[0]) * f.normal[0] + (tip[1] - planePt[1]) * f.normal[1] + (tip[2] - planePt[2]) * f.normal[2];
    } else {
      const hit = rayPlane(o, d, planePt, f.normal);
      if (!hit) { mesh.visible = false; this.markerLast[side] = null; return; }
      tip = hit.point; dist = 0;
    }
    // Marker an der Hand zeigen: Spitze vorn, Körper zur Hand hin
    mesh.visible = true;
    mesh.position.set(tip[0], tip[1], tip[2]);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), xr ? new THREE.Vector3(-d[0], -d[1], -d[2]) : new THREE.Vector3(f.normal[0], f.normal[1], f.normal[2]));

    const drawing = h.valid && h.trigger > 0.3 && Math.abs(dist) <= MARKER_DRAW_DIST;
    const loc = view.toLocal(tip);
    const cur: V2 = [loc[0], loc[1]];
    // Tasten: antippen genügt (Spitze an die Taste oder Trigger), nicht ausmalen
    const overKey = wall.fieldAt(cur)?.def.press ? wall.fieldAt(cur)! : null;
    if (overKey && (drawing || (xr && Math.abs(dist) <= MARKER_KEY_DIST))) {
      if (this.keyDown[side] !== overKey.def.id) {
        this.keyDown[side] = overKey.def.id;
        const k = wall.press(cur);
        if (k) { app.input.pulse(h, 0.35, 25); this.runField(app, k.def.id, tup(h.origin)); }
      }
    } else this.keyDown[side] = null;
    const onWall = !!wall.fieldAt(cur, 0.02) || wall.scales.some((sc) => sc.contains(cur, 0.02)) || !!wall.activeScale;
    // Vorzeichnung auf dem Poster (Skizzenebene unter der Farbe), wenn der Marker nicht über der Marker-Wand ist
    this.sketchStep(app, side, tip, h.trigger > 0.3 && !onWall);          // Kontakt wird gegen die Posterebene geprüft (sketchStep)
    if (!drawing || !onWall) {
      if (this.markerLast[side]) this.finishScale(app, h);        // Marker abgesetzt: gezogene Skala übernehmen
      this.markerLast[side] = null;
      return;
    }
    const first = this.markerLast[side] === null;
    const last = this.markerLast[side] ?? cur;
    this.markerLast[side] = cur;
    const touched = first || wall.activeScale ? wall.touch(cur) : null;      // eine Skala wird nur von einem Strich erfasst, der auf ihr beginnt
    if (touched) { app.input.pulse(h, 0.25, 15); this.applyScale(app, touched.id, touched.value, false); }
    const fired = wall.activeScale ? [] : wall.stroke(last, cur, MARKER_WIDTH_M / 2);
    if (wall.fieldAt(cur, 0.002)) app.input.pulse(h, 0.12, 20);
    for (const id of fired) {
      app.input.pulse(h, 0.6, 60);
      this.runField(app, id, tup(h.origin));
    }
  }

  /** Marker auf dem Poster: Strich auf der Skizzenebene (liegt unter der Farbe, kommt nicht in den Export). */
  private sketchStep(app: App, side: Side, tip: Vec3, on: boolean): void {
    const poster = this.poster;
    const key = `sketch-${side}`;
    if (!poster || this.torn || this.leaving) { poster?.paint.end(key); return; }
    const r = poster.rect;
    const uv = toUV(r, tip);
    const off = (tip[0] - r.center[0]) * r.normal[0] + (tip[1] - r.center[1]) * r.normal[1] + (tip[2] - r.center[2]) * r.normal[2];
    const inside = uv.u >= 0 && uv.u <= 1 && uv.v >= 0 && uv.v <= 1 && Math.abs(off) <= MARKER_DRAW_DIST + 0.004;
    if (!on || !inside) { poster.paint.end(key); return; }
    poster.paint.extend(key, {
      x: uv.u * poster.painter.width, y: uv.v * poster.painter.height, r: Math.max(1, MARKER_POSTER_R_M * poster.pxPerM), flow: 0.98,
      color: SKETCH_COLOR, brush: SKETCH_BRUSH, dripFactor: 0, surface: 'sketch', dwellFrames: app.renderer.xr.isPresenting ? 0 : DESKTOP_DWELL_FRAMES,
    });
    poster.lock();
    poster.hasSketch = true;
    app.input.pulse(this.hand(app, side), 0.1, 20);
  }

  private finishScale(app: App, h: ReturnType<M4Shelf['hand']>): void {
    const r = this.markerWall?.release();
    if (!r) return;
    app.input.pulse(h, 0.5, 40);
    this.applyScale(app, r.id, r.value, true);
  }

  /** Skalenwert anwenden. Lautstärke sofort (mit Tick zum Hören), alles andere erst beim Absetzen (Vorrat baut das Regal neu). */
  private applyScale(app: App, id: string, value: number, final: boolean): void {
    if (id === 'volume') {
      app.sfx.muted = value === 0;
      if (value > 0) app.sfx.volume = value / 10;
      if (value > 0 || final) app.sfx.once('tick');
      return;
    }
    if (id === 'sketch') { this.poster?.setSketchVisible(value === 1); return; }
    if (!final) return;
    if (id === 'consumption') this.consumptionIdx = CONSUMPTION_BY_STEP[value] ?? 0;
    else if (id === 'scarcity') {
      const next = value === 1;
      if (next !== this.scarcity && this.poster) { this.scarcity = next; this.buildShelf(this.poster); }
    }
  }

  /** Skalen zeigen den tatsächlichen Zustand, auch wenn er anderswo (Handgelenk-Menü) geändert wurde. */
  private syncScales(app: App): void {
    const w = this.markerWall;
    if (!w) return;
    w.setValue('volume', app.sfx.muted ? 0 : Math.round(app.sfx.volume * 10));
    w.setValue('consumption', Math.max(0, CONSUMPTION_BY_STEP.indexOf(this.consumptionIdx)));
    w.setValue('scarcity', this.scarcity ? 1 : 0);
    w.setValue('sketch', this.poster?.sketchVisible === false ? 0 : 1);
  }

  /** Namens-Tastatur: Taste auslösen, bei OK den Namen beim Server anlegen (bisherige Poster werden dabei hochgeladen). */
  private runKey(app: App, id: string, at: Vec3): void {
    app.sfx.once('tick', at);
    if (this.claiming) return;
    const r = applyKey(this.nameBase, id);
    this.nameBase = r.base;
    if (id.endsWith(':ok') && !r.submit) { this.nameHint = `!noch ${missing(r.base)} Zeichen`; return; }
    this.nameHint = '';
    if (!r.submit) return;
    this.claiming = true; this.nameHint = 'wird angelegt …';
    cloud.claim(r.base).then((n) => { this.nameBase = ''; this.nameHint = ''; app.sfx.once('chime', at); app.log.log(`Name angelegt: ${n}. Merk ihn dir, er ist dein Zugang zur Galerie.`); })
      .catch((e) => { this.nameHint = '!' + (e instanceof CloudError ? e.message : 'Fehler'); app.log.log('Name anlegen fehlgeschlagen:', String(e)); })
      .finally(() => { this.claiming = false; });
  }

  /** Anzeige über den Tasten: Name beim Tippen, sonst der vorhandene Name; Hinweis, wenn nach dem Speichern noch kein Name da ist. */
  private updateNameDisplay(): void {
    const n = cloud.name;
    const typed = this.nameBase.length > 0 || !n;
    const hint = this.nameHint || (n && !this.nameBase ? 'Dein Name. Neuen tippen: Tasten mit der Markerspitze antippen' : !n && this.needNameHint ? '!Poster gespeichert. Lege einen Namen an: Tasten antippen, dann OK' : 'Name anlegen: Tasten mit der Markerspitze antippen, dann OK');
    this.wallView?.setDisplay(typed ? typing(this.nameBase) : n!, hint);
  }

  private runField(app: App, id: string, at: Vec3): void {
    if (isKeyId(id)) { this.runKey(app, id, at); return; }
    const poster = this.poster;
    if (!poster) return;
    if (id === 'save') { app.sfx.once('chime', at); void this.save(app, 'Marker'); }
    else if (id === 'undo') { app.sfx.once('tick', at); poster.paint.undo(); }
    else if (id === 'redo') { app.sfx.once('tick', at); poster.paint.redo(); }
  }

  // ---------------- Schablonen (D29) ----------------

  /** Eine Dose zur Zeit: Greift die eine Hand eine Dose, legt die andere ihre zurück ins Regal. */
  private stowOther(app: App, side: Side): void {
    const other: Side = side === 'left' ? 'right' : 'left';
    const hd = this.held[other];
    if (!hd) return;
    this.held[other] = null;
    this.poster?.paint.end(other);
    app.sfx.spray(other, null); app.sfx.rattle(other, null);
    if (!hd.can.empty) {
      const slot = this.shelf?.canSlots.find((sl) => sl.colorId === hd.can.colorId);
      if (slot) this.shelf!.returnCan(hd.can, slot.pos);
    } else this.binned++;
    hd.mesh.removeFromParent();
    app.sfx.once('shelfReturn', tup(hd.pos));
    app.input.pulse(this.hand(app, other), 0.3, 40);
  }

  /** Punkt der freien Hand für Schablonen: XR die Controller-Spitze (die drückt man an die Wand), Desktop der Zeigerpunkt in der Posterebene. */
  private stencilPoint(app: App, side: Side): Vec3 | null {
    const h = this.hand(app, side);
    if (!h.valid || !this.poster) return null;
    if (app.renderer.xr.isPresenting) return tup(h.origin);
    return this.poster.planePoint(tup(h.origin), tup(h.dir));
  }

  /** Lage der gehaltenen Schablone der freien Hand relativ zum Poster (Maske in Canvas-Pixeln, Weltposition der Platte). */
  private stencilPose(app: App, side: Side): { mask: StencilMask; world: Vec3; dz: number; inside: boolean; angle: number } | null {
    const poster = this.poster, def = stencilAt(this.stencilIdx), h = this.hand(app, side);
    if (!poster || !def || !h.valid) return null;
    const P = this.stencilPoint(app, side);
    if (!P) return null;
    const r = poster.rect, xr = app.renderer.xr.isPresenting;
    const uv = toUV(r, P);
    const dz = xr ? (P[0] - r.center[0]) * r.normal[0] + (P[1] - r.center[1]) * r.normal[1] + (P[2] - r.center[2]) * r.normal[2] : 0;
    const zm = Math.max(dz, PIN_Z_M);
    let angle = 0;
    if (xr) {                                                         // Drehung der Schablone folgt dem Controller-Roll (wie beim Fan)
      const x = new THREE.Vector3(1, 0, 0).applyQuaternion(h.rayQuat);
      angle = Math.atan2(x.x * r.up[0] + x.y * r.up[1] + x.z * r.up[2], x.x * r.right[0] + x.y * r.right[1] + x.z * r.right[2]);
    }
    const w = (uv.u - 0.5) * r.width, hh = (uv.v - 0.5) * r.height;
    const world: Vec3 = [0, 1, 2].map((i) => r.center[i] + r.right[i] * w + r.up[i] * hh + r.normal[i] * zm) as unknown as Vec3;
    return {
      mask: { def, cx: uv.u * poster.painter.width, cy: uv.v * poster.painter.height, angle, zs: zm * poster.pxPerM, pxPerM: poster.pxPerM, paint: this.stencilPaint[side] ?? undefined },
      world, dz, angle, inside: uv.u >= -0.02 && uv.u <= 1.02 && uv.v >= -0.02 && uv.v <= 1.02,
    };
  }

  private placeStencilMesh(mesh: THREE.Group, world: Vec3, angle: number): void {
    const r = this.poster!.rect;
    const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(...r.right), new THREE.Vector3(...r.up), new THREE.Vector3(...r.normal));
    const q = new THREE.Quaternion().setFromRotationMatrix(basis).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), angle));
    mesh.position.set(world[0], world[1], world[2]);
    mesh.quaternion.copy(q);
  }

  /** Die Schablone, die die freie Hand gerade hält und sichtbar hat (nicht im Marker-Modus), sonst null. */
  private heldStencilMask(app: App, side: Side): StencilMask | null {
    if (this.held[side] || this.heldCap[side] || this.torn?.side === side || this.penMode[side] || this.noStencils(side)) return null;
    return this.stencilPose(app, side)?.mask ?? null;
  }

  /** Alle Schablonen, die für einen Sprühstrahl von `spraySide` wirken: angeheftete und die der anderen (freien) Hand. */
  private stencilMasks(app: App, spraySide: Side): StencilMask[] | undefined {
    const out = this.pinned.map((p) => p.mask);
    const other: Side = spraySide === 'left' ? 'right' : 'left';
    const held = this.heldStencilMask(app, other);
    if (held) out.push(held);
    return out.length ? out : undefined;
  }

  /** Angeheftete Schablone an einem Weltpunkt (Grip zum Abnehmen). */
  private pinnedAt(P: Vec3, xr: boolean): Pinned | null {
    const poster = this.poster;
    if (!poster) return null;
    const r = poster.rect, uv = toUV(r, P);
    const off = (P[0] - r.center[0]) * r.normal[0] + (P[1] - r.center[1]) * r.normal[1] + (P[2] - r.center[2]) * r.normal[2];
    if (xr && Math.abs(off) > 0.12) return null;
    const x = uv.u * poster.painter.width, y = uv.v * poster.painter.height;
    for (let i = this.pinned.length - 1; i >= 0; i--) {
      const e = this.pinned[i], m = e.mask, ext = stencilExtent(e.def), mg = 0.02;
      const dx = x - m.cx, dy = y - m.cy, c = Math.cos(m.angle), sn = Math.sin(m.angle);
      const u = (dx * c + dy * sn) / m.pxPerM, v = (-dx * sn + dy * c) / m.pxPerM;
      if (u >= ext.x0 - mg && u <= ext.x1 + mg && v >= ext.y0 - mg && v <= ext.y1 + mg) return e;
    }
    return null;
  }

  private announceStencil(app: App, side: Side): void {
    const d = stencilAt(this.stencilIdx);
    app.log.log(`Schablone: ${d ? d.name : 'keine (Marker)'}`);
    app.input.pulse(this.hand(app, side), 0.3, 30);
    app.sfx.once('tick', tup(this.hand(app, side).origin));
  }

  cycleStencil(app: App, dir: number, side: Side = 'right'): void {
    this.stencilIdx = nextStencil(this.stencilIdx, dir);
    const m = this.stencilMesh[side];
    if (m) { disposeStencilMesh(m); this.stencilMesh[side] = null; }
    this.announceStencil(app, side);
  }

  private pinStencil(app: App, side: Side, pose: NonNullable<ReturnType<M4Shelf['stencilPose']>>): void {
    const poster = this.poster!, def = pose.mask.def, r = poster.rect;
    const paint = this.stencilPaint[side] ?? new StencilPaint(app.renderer, def);
    this.stencilPaint[side] = null;                                   // die Hand bekommt beim nächsten Frame eine frische Schablone
    const old = this.stencilMesh[side];
    if (old) { old.userData.paint = undefined; paint.mesh.removeFromParent(); disposeStencilMesh(old); this.stencilMesh[side] = null; }
    const mask: StencilMask = { ...pose.mask, zs: PIN_Z_M * poster.pxPerM, paint };
    const mesh = makeStencilMesh(def);
    attachStencilPaint(mesh, paint);
    const w: Vec3 = [0, 1, 2].map((i) => pose.world[i] - r.normal[i] * Math.max(pose.dz, PIN_Z_M) + r.normal[i] * (PIN_Z_M + 0.003)) as unknown as Vec3;
    this.placeStencilMesh(mesh, w, pose.angle);
    this.sceneRef.add(mesh);
    this.pinned.push({ def, mask, mesh, paint });
    while (this.pinned.length > MAX_PINNED) disposeStencilMesh(this.pinned.shift()!.mesh);
    app.input.pulse(this.hand(app, side), 0.5, 40);
    app.sfx.once('slap', w);
    app.log.log(`Schablone angeheftet: ${def.name}`);
  }

  private unpin(app: App, side: Side, e: Pinned): void {
    this.pinned.splice(this.pinned.indexOf(e), 1);
    e.mesh.userData.paint = undefined; e.paint.mesh.removeFromParent();
    disposeStencilMesh(e.mesh);
    const hm = this.stencilMesh[side];
    if (hm) { disposeStencilMesh(hm); this.stencilMesh[side] = null; }   // entsorgt auch die Farbschicht der bisher gehaltenen Schablone
    this.stencilPaint[side] = e.paint;                                // die Farbe bleibt auf der Schablone in der Hand
    this.stencilIdx = STENCILS.findIndex((x) => x.id === e.def.id);
    app.input.pulse(this.hand(app, side), 0.4, 40);
    app.sfx.once('tick', tup(this.hand(app, side).origin));
    app.log.log(`Schablone abgenommen: ${e.def.name}`);
  }

  clearPinned(app: App): void {
    if (!this.pinned.length) return;
    for (const p of this.pinned) disposeStencilMesh(p.mesh);
    this.pinned = [];
    app.sfx.once('tick');
  }

  /**
   * Die freie Hand (ohne Dose, Kopf oder Poster): hält die gewählte Schablone (Daumenstick wechselt rotierend, zuletzt „keine") oder den Marker.
   * Trigger: Schablone an der Wand = anheften; sonst Marker, solange der Trigger gedrückt ist (die Entscheidung gilt ab dem Drücken).
   */
  /** Die aktive Sprühhand (XR) hat keine Schablonen. */
  private noStencils(side: Side): boolean { return this.sceneRef !== undefined && (this.activeSide === side || this.markerHeld[side]); }

  /** Wisch-Geste der freien Hand in der Luft (mind. 20 cm vom Poster, ohne Trigger): nach links = Rückgängig, nach rechts = Wiederholen. */
  private swipeStep(app: App, side: Side, dt: number, h: ReturnType<M4Shelf['hand']>): void {
    const poster = this.poster;
    if (!poster || !app.renderer.xr.isPresenting || !h.valid || this.torn || this.leaving) { this.swipe[side].reset(); return; }
    const p = tup(h.gripPos), r = poster.rect;
    const off = (p[0] - r.center[0]) * r.normal[0] + (p[1] - r.center[1]) * r.normal[1] + (p[2] - r.center[2]) * r.normal[2];
    if (h.held('trigger') || h.held('squeeze') || Math.abs(off) < SWIPE_MIN_WALL_DIST) { this.swipe[side].reset(); return; }
    const hd = this.head(app), n = Math.hypot(hd.fwd[0], hd.fwd[2]) || 1;
    const dir = this.swipe[side].push(p, dt, [-hd.fwd[2] / n, 0, hd.fwd[0] / n]);
    if (dir === 0) return;
    const ok = dir < 0 ? poster.paint.undo() : poster.paint.redo();
    if (ok) { app.sfx.once('tick', p); app.input.pulse(h, 0.35, 30); app.log.log(dir < 0 ? 'Wisch links: Rückgängig' : 'Wisch rechts: Wiederholen'); }
  }

  private freeHandStep(app: App, side: Side, dt: number): void {
    const h = this.hand(app, side);
    const xr = app.renderer.xr.isPresenting;
    const none = xr && this.noStencils(side);
    this.swipeStep(app, side, dt, h);
    // Auswahl wechseln
    if (!none && Math.abs(h.stickX) > STENCIL_STICK) {
      if (!this.stencilLatch[side]) { this.stencilLatch[side] = true; this.cycleStencil(app, h.stickX > 0 ? 1 : -1, side); }
    } else this.stencilLatch[side] = false;

    const P = this.stencilPoint(app, side);
    if (P) {
      const last = this.lastHandPos[side];
      this.handSpeed[side] = last ? Math.hypot(P[0] - last[0], P[1] - last[1], P[2] - last[2]) / Math.max(dt, 1 / 240) : 0;
      this.lastHandPos[side] = P;
    } else this.lastHandPos[side] = null;

    // Grip auf einer angehefteten Schablone nimmt sie ab (sie ist dann in der Hand)
    if (!none && h.pressed('squeeze') && P) {
      const e = this.pinnedAt(P, xr);
      if (e) { this.unpin(app, side, e); }
    }

    if (!h.held('trigger')) this.penMode[side] = false;
    const pose = none ? null : this.stencilPose(app, side);
    if (!pose) {
      const m = this.stencilMesh[side]; if (m) m.visible = false;
      this.updateStencilShadow(app, side, null, false);
      this.markerStep(app, side, false);
      return;
    }
    const canPin = pose.inside && (xr ? pose.dz <= PIN_MAX_DIST && pose.dz >= -0.02 : true) && this.handSpeed[side] < PIN_MAX_SPEED;
    if (h.pressed('trigger') && canPin) this.pinStencil(app, side, pose);
    let m = this.stencilMesh[side];
    if (!m || m.userData.defId !== pose.mask.def.id) {
      if (m) disposeStencilMesh(m);
      const keep = this.stencilPaint[side];
      if (!keep || keep.def !== pose.mask.def.id) { keep?.dispose(); this.stencilPaint[side] = new StencilPaint(app.renderer, pose.mask.def); }
      m = makeStencilMesh(pose.mask.def); this.sceneRef.add(m); this.stencilMesh[side] = m;
      attachStencilPaint(m, this.stencilPaint[side]!);
    }
    m.visible = !this.penMode[side];
    if (m.visible) { this.placeStencilMesh(m, pose.world, pose.angle); setStencilTint(m, canPin ? TINT_READY : TINT_NORMAL); }
    this.updateStencilShadow(app, side, m.visible ? pose : null, canPin);
    this.markerStep(app, side, false);
  }

  /** Schatten der losen Schablone auf der Wand (Licht = Kopf): Position perspektivisch, weicher und blasser mit dem Abstand. */
  private updateStencilShadow(app: App, side: Side, pose: NonNullable<ReturnType<M4Shelf['stencilPose']>> | null, canPin: boolean): void {
    let sh = this.stencilShadow[side];
    const poster = this.poster;
    const show = !!pose && !!poster && app.renderer.xr.isPresenting && pose.dz > 0.012 && !canPin;
    if (!show) { if (sh) sh.visible = false; return; }
    const r = poster!.rect, n = new THREE.Vector3(...r.normal), c = new THREE.Vector3(...r.center);
    const cam = app.renderer.xr.getCamera(); cam.updateMatrixWorld();
    const hp = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld);
    const hh = hp.clone().sub(c).dot(n), dz = pose!.dz;
    if (hh <= dz + 0.05) { if (sh) sh.visible = false; return; }          // Kopf nicht vor der Schablone: kein Schatten
    if (!sh || sh.userData.defId !== pose!.mask.def.id) {
      if (sh) disposeStencilMesh(sh);
      sh = makeStencilShadow(pose!.mask.def); this.sceneRef.add(sh); this.stencilShadow[side] = sh;
    }
    const S = new THREE.Vector3(...pose!.world);
    const S0 = S.clone().addScaledVector(n, -S.clone().sub(c).dot(n)), H0 = hp.clone().addScaledVector(n, -hh);
    const k = hh / (hh - dz);                                             // perspektivische Vergrößerung vom Kopf aus
    const P = H0.clone().add(S0.sub(H0).multiplyScalar(k)).addScaledVector(n, 0.0045);
    this.placeStencilMesh(sh, [P.x, P.y, P.z], pose!.angle);
    sh.scale.setScalar(k);
    sh.visible = true;
    setStencilShadow(sh, dz * 0.35, 0.4 / (1 + dz * 6));
  }

  /** Sprühtechnik wechseln (v1, v2, …); gilt für neue Striche. */
  private stepSprayTech(app: App, dir: number): void {
    const n = SPRAY_TECHNIQUES.length, i = SPRAY_TECHNIQUES.findIndex((t) => t.id === this.sprayTech);
    this.sprayTech = SPRAY_TECHNIQUES[((i + dir) % n + n) % n].id;
    const t = sprayTechnique(this.sprayTech);
    app.log.log(`Sprühtechnik: ${t.name}: ${t.note}`);
  }

  menu(app: App): MenuItem[] {
    const poster = this.poster;
    return [
      ...super.menu(app),
      { id: 'consumption', kind: 'cycle', label: 'Verbrauch', value: CONSUMPTION[this.consumptionIdx].name, onPress: () => { this.consumptionIdx = (this.consumptionIdx + 1) % CONSUMPTION.length; } },
      { id: 'spraytech', kind: 'stepper', label: 'Sprühtechnik', value: sprayTechnique(this.sprayTech).name,
        onMinus: () => this.stepSprayTech(app, -1), onPlus: () => this.stepSprayTech(app, 1) },
      { id: 'stencil', kind: 'cycle', label: 'Schablone', value: stencilAt(this.stencilIdx)?.name ?? 'keine (Marker)', onPress: () => this.cycleStencil(app, 1) },
      { id: 'unpin', kind: 'button', label: 'Schablonen abnehmen', enabled: this.pinned.length > 0, onPress: () => this.clearPinned(app) },
      { id: 'ctrl', kind: 'toggle', label: 'Controller anzeigen (Test)', value: this.showController, onPress: () => { this.showController = !this.showController; } },
      { id: 'scarcity', kind: 'toggle', label: 'Knappheit', value: this.scarcity, onPress: () => { this.scarcity = !this.scarcity; if (poster) this.buildShelf(poster); } },
    ];
  }

  /** Controller-Anzeige (Testsetting): nur an der aktiven Hand mit Dose. Grip-Achsen x rot, y grün, z blau; gelb = Dosenachse, magenta = Sprührichtung ab der Düsenöffnung (statt des normalen Zielstrahls, Kugel = Düse). */
  private updateGizmo(app: App): void {
    for (const side of ['left', 'right'] as Side[]) {
      const held = this.held[side], h = this.hand(app, side);
      const on = this.showController && !!held && h.valid && app.renderer.xr.isPresenting;
      let g = this.gizmo[side];
      if (!on) { if (g) g.visible = false; continue; }
      if (!g) {
        g = new THREE.Group();
        const line = (c: number) => { const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]), new THREE.LineBasicMaterial({ color: c, depthTest: false })); l.renderOrder = 999; return l; };
        const grip = new THREE.Group(); grip.name = 'grip';
        grip.add(new THREE.AxesHelper(0.1));
        try { grip.add(new XRControllerModelFactory().createControllerModel(app.input.grip(side === 'left' ? 0 : 1))); } catch { /* Modell optional */ }
        const axis = line(0xffd600), spray = line(0xff00ff);
        axis.name = 'axis'; spray.name = 'spray';
        const tip = new THREE.Mesh(new THREE.SphereGeometry(0.008), new THREE.MeshBasicMaterial({ color: 0xff00ff, depthTest: false })); tip.name = 'tip'; tip.renderOrder = 999;
        g.add(grip, axis, spray, tip);
        this.sceneRef.add(g);
        this.gizmo[side] = g;
      }
      g.visible = true;
      const grip = g.getObjectByName('grip')!, tip = g.getObjectByName('tip')!, axis = g.getObjectByName('axis')!, spray = g.getObjectByName('spray')!;
      grip.position.copy(h.gripPos); grip.quaternion.copy(h.gripQuat);
      tip.position.copy(held!.noz);
      // Dosenachse: Mesh-Y, Sprührichtung: Düse (ndir) ab der Düsenöffnung
      axis.position.copy(held!.noz); axis.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0).applyQuaternion(held!.mesh.quaternion)); axis.scale.setScalar(0.15);
      spray.position.copy(held!.noz); spray.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), held!.ndir); spray.scale.setScalar(0.6);
    }
  }

  private buildShelf(poster: PlacedPoster): void {
    const r = poster.rect;
    // Frames von Regal und Marker-Wand: neben dem Poster auf der Wand, in der Luftwand (Stationary) im Bogen um den Nutzer (Armreichweite)
    let shelfFrame: { origin: Vec3; right: Vec3; up: Vec3; normal: Vec3 };
    let wallFrame: { origin: Vec3; right: Vec3; up: Vec3; normal: Vec3 };
    if (this.wallSource === 'air' && this.airWallPlane) {
      const radius = Math.min(SHELF_REACH_M, Math.hypot(r.center[0] - this.airCenter[0], r.center[2] - this.airCenter[1]));     // Regal und Marker-Wand bleiben in Armreichweite, auch wenn die Wand weiter weg ist
      // Immer außerhalb des Posters: Der Bogen-Winkel wächst, bis Regal bzw. Marker-Wand (Halbbreite) den Abstand zur Postergrundlinie einhalten
      const azS = arcAzimuthClear(this.airCenter, this.airFwd, radius, 1, r, (6 * 0.12 + 0.1) / 2, SHELF_GAP, ARC_AZIMUTH_DEG);
      const azW = arcAzimuthClear(this.airCenter, this.airFwd, radius, -1, r, 0.25, SHELF_GAP, ARC_AZIMUTH_DEG);
      const sf = arcFrame(this.airCenter, this.airFwd, radius, azS), mf = arcFrame(this.airCenter, this.airFwd, radius, -azW);
      shelfFrame = { origin: [sf.origin[0], SHELF_BOTTOM_Y, sf.origin[2]], right: sf.right, up: [0, 1, 0], normal: sf.normal };
      wallFrame = { origin: [mf.origin[0], WALL_ORIGIN_Y, mf.origin[2]], right: mf.right, up: [0, 1, 0], normal: mf.normal };
    } else {
      const shelfWidth = 6 * 0.12 + 0.1;
      const along = r.width / 2 + SHELF_GAP + shelfWidth / 2;
      const base = [0, 1, 2].map((i) => r.center[i] + r.right[i] * along + r.normal[i] * 0.003) as unknown as Vec3;
      shelfFrame = { origin: [base[0], SHELF_BOTTOM_Y, base[2]], right: r.right, up: [0, 1, 0], normal: r.normal };
      const wAlong = -(r.width / 2 + SHELF_GAP + 0.2);
      const wBase = [0, 1, 2].map((i) => r.center[i] + r.right[i] * wAlong + r.normal[i] * 0.003) as unknown as Vec3;
      wallFrame = { origin: [wBase[0], WALL_ORIGIN_Y, wBase[2]], right: r.right, up: [0, 1, 0], normal: r.normal };
    }
    this.shelf = new WallShelf({
      colorIds: palette.map((p) => p.id),
      replenish: !this.scarcity, stockPerColor: 2, respawnSec: 1.5,
      binPos: [0, 0.3 - SHELF_BOTTOM_Y, 0.3], binRadius: 0.35,       // großer Eimer am Boden unter dem Regal
    });
    this.view?.dispose();
    this.view = new ShelfView(this.shelf, shelfFrame);
    this.sceneRef.add(this.view.group);

    // Marker-Wand (links vom Poster bzw. links im Bogen), darunter die Mappe
    this.markerWall = new MarkerWall([...FIELDS, ...nameKeyFields()], SCALES);
    this.wallView?.dispose();
    this.wallView = new MarkerWallView(this.markerWall, wallFrame, [0, -0.58, 0]);
    this.sceneRef.add(this.wallView.group);
  }

  private clearShelf(keepEnvironment = false): void {
    this.torn = null; this.leaving = null;
    this.activeSide = null;
    this.markerHeld = { left: false, right: false };
    this.markerFlying?.mesh.removeFromParent(); this.markerFlying = null;
    this.view?.setMarker(true);
    for (const p of this.pinned) disposeStencilMesh(p.mesh);
    this.pinned = [];
    for (const sd of ['left', 'right'] as Side[]) { if (this.stencilMesh[sd]) disposeStencilMesh(this.stencilMesh[sd]!); this.stencilMesh[sd] = null; this.penMode[sd] = false; this.stencilPaint[sd] = null; if (this.stencilShadow[sd]) { disposeStencilMesh(this.stencilShadow[sd]!); this.stencilShadow[sd] = null; } }
    if (!keepEnvironment) { this.wallView?.dispose(); this.wallView = null; this.markerWall = null; }
    for (const side of ['left', 'right'] as Side[]) { this.markerMesh[side]?.removeFromParent(); this.markerMesh[side] = null; this.markerLast[side] = null; }
    for (const side of ['left', 'right'] as Side[]) {
      const h = this.held[side];
      if (h) { h.mesh.removeFromParent(); this.held[side] = null; }
      this.plume[side]?.hide();
      this.poster?.paint.end(side);
    }
    for (const side of ['left', 'right'] as Side[]) { this.heldCap[side]?.mesh.removeFromParent(); this.heldCap[side] = null; }
    for (const f of this.falling) f.mesh.removeFromParent();
    this.falling = [];
    if (!keepEnvironment) { this.view?.dispose(); this.view = null; this.shelf = null; }
  }

  // ---------------- pro Frame ----------------

  protected beforeFlush(app: App, dt: number): void {
    const poster = this.poster;
    const shelf = this.shelf, view = this.view;
    if (!poster || !shelf || !view) return;

    shelf.tick(dt);
    // Zielstrahl nur zeigen, wo man ihn braucht: beim Platzieren/Größe ziehen (unbemaltes Poster); sonst ist er Ballast (Dose, Marker, Schablone in der Hand)
    app.rayHidden = poster.locked || !!this.held.right || !!this.heldCap.right;
    this.updatePosterMotion(app, dt);
    if (!this.poster) return;
    this.markerWall?.tick(dt);
    this.syncScales(app);

    const sides: Side[] = app.renderer.xr.isPresenting ? ['left', 'right'] : ['right'];
    for (const side of sides) {
      this.handle(app, side, dt, poster);
    }
    this.updateFalling(app, dt);
    this.updateMarkerFlight(app, dt);

    view.setHover(sides.map((s) => this.hover[s]).filter((x): x is string => !!x), sides.map((s) => this.capHover[s]).filter((x): x is string => !!x));
    view.sync();
    this.updateNameDisplay();
    this.wallView?.sync();
    for (const w of this.wallLayers.values()) w.flush();
    for (const sd of ['left', 'right'] as Side[]) this.stencilPaint[sd]?.flush();
    for (const p of this.pinned) p.paint.flush();
    this.updateGizmo(app);
    this.report2(app);
  }

  private hand(app: App, side: Side) { return side === 'left' ? app.input.left : app.input.right; }

  /** XR: Position der Hand (Grip). Desktop: Schnittpunkt des Strahls mit der Ebene der Regal-Slots. */
  private interactionPoint(app: App, side: Side): Vec3 | null {
    const h = this.hand(app, side);
    if (!h.valid) return null;
    if (app.renderer.xr.isPresenting) return tup(h.gripPos);
    const f = this.view!.frame;
    const planePt: Vec3 = [f.origin[0] + f.normal[0] * 0.05, f.origin[1] + f.normal[1] * 0.05, f.origin[2] + f.normal[2] * 0.05];
    return rayPlane(tup(h.origin), tup(h.dir), planePt, f.normal)?.point ?? null;
  }

  private nearestSlot(pt: Vec3, radius: number): CanSlot | null {
    let best: CanSlot | null = null, bd = radius;
    for (const s of this.shelf!.canSlots) {
      if (!s.can) continue;
      const d = distance(pt, this.view!.toWorld(s.pos));
      if (d <= bd) { best = s; bd = d; }
    }
    return best;
  }

  /** Eine Hand trägt einen Kopf: folgt der Hand, steckt sich an die Düse der Dose in der anderen Hand. */
  private handleCap(app: App, side: Side, dt: number, hc: HeldCap): void {
    const h = this.hand(app, side);
    const xr = app.renderer.xr.isPresenting;
    // XR: Der Kopf hängt eine Armlänge vor dem Controller (Zielstrahl-Richtung), nicht im Controller selbst. So kann man ihn an die Düse der anderen Hand führen,
    // ohne dass die Controller aneinanderstoßen.
    if (h.valid) { if (xr) hc.pos.copy(h.origin).addScaledVector(h.dir, CAP_REACH_XR); else hc.pos.set(h.gripPos.x, h.gripPos.y, h.gripPos.z); }
    hc.mesh.position.copy(hc.pos);
    const other: Side = side === 'left' ? 'right' : 'left';
    const oc = this.held[other];
    let near = false;
    if (oc) {
      if (xr) near = hc.pos.distanceTo(oc.noz) <= ATTACH_DIST_XR;
      else {
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(oc.mesh.quaternion);
        near = hc.pos.distanceTo(oc.pos.clone().addScaledVector(up, NOZZLE_OFFSET)) <= ATTACH_DIST;
      }
    }
    hc.mesh.scale.setScalar(near ? 1.3 : 1);
    hc.dwell = near ? hc.dwell + dt : 0;
    const released = !h.held('squeeze');
    if (oc && near && (hc.dwell >= ATTACH_DWELL || released)) {
      this.attachCap(app, oc, hc.capId);
      app.sfx.once('capClick', [hc.pos.x, hc.pos.y, hc.pos.z]);
      app.input.pulse(h, 0.6, 40); app.input.pulse(this.hand(app, other), 0.6, 40);
      hc.mesh.removeFromParent(); this.heldCap[side] = null;
      return;
    }
    if (released) { hc.mesh.removeFromParent(); this.heldCap[side] = null; } // woanders losgelassen: zurück aufs Tablett
  }

  /**
   * Düse wechseln: Die Düsen liegen vorn am Regalboden, Öffnung zu dir. Die Dose mit dem Kopf voran von vorn gegen eine Düse drücken (Kopf zeigt ins Regal):
   * ein Leuchten und stärker werdendes Vibrieren zeigen die Düse, beim Eindrücken rastet sie hörbar auf der Dose ein.
   */
  private capPressStep(app: App, side: Side, held: Held): void {
    const view = this.view, shelf = this.shelf;
    if (!view || !shelf) return;
    const n = new THREE.Vector3(...view.frame.normal);                                  // zeigt aus dem Regal zum Nutzer
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(held.mesh.quaternion);
    const valve = held.pos.clone().addScaledVector(up, CAN_TOP);                       // Oberkante des Sprühkopfs
    const aligned = up.dot(n) < -0.7;                                                   // Kopf der Dose zeigt ins Regal
    let best: WallShelf['capSlots'][number] | null = null, bestLat = Infinity, bestOut = 0;
    for (const cs of shelf.capSlots) {
      const open = new THREE.Vector3(...view.toWorld([cs.pos[0], cs.pos[1] + 0.005, cs.pos[2] + 0.010]));   // Öffnung der Düse
      const rel = valve.clone().sub(open), out = rel.dot(n), lat = rel.clone().addScaledVector(n, -out).length();
      if (lat < bestLat) { best = cs; bestLat = lat; bestOut = out; }
    }
    if (!best || !aligned || bestLat > 0.035 || bestOut > 0.09 || bestOut < -0.05) { this.capHover[side] = null; if (bestOut > 0.1 || bestLat > 0.08) this.capLatch[side] = null; return; }
    this.capHover[side] = best.id;
    const depth = Math.max(0, Math.min(1, (0.06 - bestOut) / 0.06));                    // 0 = noch weit, 1 = eingedrückt
    app.input.pulse(this.hand(app, side), 0.05 + 0.3 * depth, 20);                      // wird stärker, je tiefer
    if (bestOut <= 0.004 && bestLat <= 0.022 && this.capLatch[side] !== best.id) {
      this.capLatch[side] = best.id;
      if (held.can.capId !== best.capId) {
        this.attachCap(app, held, best.capId);
        app.sfx.once('capClick', tup(valve));
        app.input.pulse(this.hand(app, side), 0.7, 50);
        app.log.log(`Düse aufgedrückt: ${capById(best.capId).name}`);
      }
    }
  }

  private attachCap(_app: App, held: Held, capId: string): void {
    held.can.capId = capId;
    held.mesh.setCapColor(capById(capId).hex);
  }

  private cycleCap(app: App, side: Side, dir: number): void {
    const held = this.held[side]!;
    const ids = CAPS.map((c) => c.id);
    const next = ids[(ids.indexOf(held.can.capId) + dir + ids.length) % ids.length];
    this.attachCap(app, held, next);
    app.input.pulse(this.hand(app, side), 0.3, 25);
    app.sfx.once('tick', [held.pos.x, held.pos.y, held.pos.z]);
  }

  private handle(app: App, side: Side, dt: number, poster: PlacedPoster): void {
    const h = this.hand(app, side);
    const xr = app.renderer.xr.isPresenting;
    const pt = this.interactionPoint(app, side);
    let held = this.held[side];

    if (this.torn?.side === side) { poster.paint.end(side); this.markerStep(app, side, this.markerHeld[side]); return; }
    if (this.markerHeld[side]) { this.handleMarker(app, side); return; }
    const hc = this.heldCap[side];
    if ((held || hc) && this.markerMesh[side]) this.markerMesh[side]!.visible = false;
    if ((held || hc) && this.stencilMesh[side]) this.stencilMesh[side]!.visible = false;
    if ((held || hc) && this.stencilShadow[side]) this.stencilShadow[side]!.visible = false;      // die Dosenhand hat keine Schablone, also auch keinen Schatten
    if (hc) { this.hover[side] = null; this.capHover[side] = null; this.handleCap(app, side, dt, hc); return; }

    let justGrabbed = false;
    if (!held) {
      const mk = this.view && pt && !this.markerHeld.left && !this.markerHeld.right && !this.markerFlying && distance(pt, this.view.toWorld(this.view.markerSlot)) <= (xr ? GRAB_RADIUS_MARKER : GRAB_RADIUS_MARKER - 0.01);
      this.view?.setMarker(!this.markerHeld.left && !this.markerHeld.right && !this.markerFlying, !!mk);
      if (mk && h.pressed('squeeze')) {
        this.markerHeld[side] = true;
        this.view!.setMarker(false);
        this.hover[side] = null; this.capHover[side] = null;
        app.input.pulse(h, 0.5, 40); app.sfx.once('grab', this.view!.toWorld(this.view!.markerSlot));
        return;
      }
      const cand = pt ? this.nearestSlot(pt, xr ? GRAB_RADIUS_XR : GRAB_RADIUS_DESKTOP) : null;
      this.hover[side] = cand?.id ?? null;
      this.capHover[side] = null;
      if (cand && h.pressed('squeeze')) {
        const can = this.shelf!.takeCan(cand.id);
        if (can) {
          if (!xr) can.shaken = 1; // am Desktop gibt es kein Schütteln
          const mesh = makeCanMesh(colorHex(can.colorId), colorName(can.colorId));
          this.sceneRef.add(mesh);
          held = { can, mesh, shake: new ShakeDetector(), pos: new THREE.Vector3(), vel: new THREE.Vector3(), accel: 0, noz: new THREE.Vector3(), ndir: new THREE.Vector3(0, 0, -1) };
          this.held[side] = held;
          justGrabbed = true;
          if (xr && !this.activeSide) this.activeSide = side;
          this.stowOther(app, side);
          this.hover[side] = null;
          app.input.pulse(h, 0.5, 40);
          app.sfx.once('grab', this.view!.toWorld(cand.pos));
        }
      }
      if (!held) { poster.paint.end(side); this.plume[side]?.hide(); this.freeHandStep(app, side, dt); return; }
    }

    // --- Dose folgt der Hand ---
    const prev = held.pos.clone();
    if (xr && h.valid) {
      // Dose wie in echt in der Hand: Achse = Controller-Oben, Düse nach vorn, der Sprühkopf sitzt am Trigger (Offset im Strahlsystem).
      // Der Strahl beginnt an der Düsenöffnung und geht entlang der Düse (nach vorn, wie der Controller zeigt).
      // Dosenbasis im Grip-Raum: y' = Dosenoberseite, entgegen der Achse (grün, um canAxisTiltDeg Richtung blau gedreht; die Achse bleibt, nur die Orientierung ist umgekehrt),
      // z' = entgegen der Sprührichtung (−z' ist die Düse), x' = y' × z'
      const t = THREE.MathUtils.degToRad(this.canAxisTiltDeg), sd = side === 'right' ? -1 : 1;   // rechte Hand sprüht nach links (−x)
      const y = new THREE.Vector3(0, -Math.cos(t), -Math.sin(t)), z = new THREE.Vector3(-sd, 0, 0), x = new THREE.Vector3().crossVectors(y, z);
      const q = this.tmpQ.setFromRotationMatrix(this.tmpBasis.makeBasis(x, y, z)).premultiply(h.gripQuat);
      held.ndir.set(0, 0, -1).applyQuaternion(q);
      held.noz.set(this.canNozzleOffset[0] * (side === 'right' ? 1 : -1), this.canNozzleOffset[1], this.canNozzleOffset[2]).applyQuaternion(h.gripQuat).add(h.gripPos);
      held.mesh.quaternion.copy(q);
      held.pos.copy(held.noz).sub(CAN_NOZZLE_LOCAL.clone().applyQuaternion(q));
      const sdt = dt;
      held.accel = held.shake.push(tup(h.gripPos), sdt);
      held.can.shake(held.accel, sdt);
      // Rasseln: Intensität aus der Beschleunigung, Klang nach Füllstand (leer: hell und klingend)
      if (held.accel > 4) app.input.pulse(h, 0.25 + 0.6 * Math.min(1, (held.accel - 4) / 16), 30);   // Rumble im Takt des Schüttelns
      // Ungemischte Dose rasselt schon bei leichter Bewegung leise (die Mischkugel), je ungemischter, desto deutlicher
      const shakeI = held.accel > 4 ? Math.min(1, (held.accel - 4) / 16) : 0;
      const loose = held.accel > 1.5 && held.can.quality < 0.95 ? 0.3 * (1 - held.can.quality) * Math.min(1, held.accel / 4) : 0;
      const rattleI = Math.max(shakeI, loose);
      app.sfx.rattle(side, rattleI > 0 ? { intensity: rattleI, fill: held.can.fraction, pos: [held.pos.x, held.pos.y, held.pos.z] } : null);
    } else if (!xr && pt) {
      const n = this.view!.frame.normal;
      held.pos.set(pt[0] + n[0] * 0.08, pt[1] + n[1] * 0.08, pt[2] + n[2] * 0.08);
      held.mesh.quaternion.identity();
      held.noz.copy(held.pos).add(CAN_NOZZLE_LOCAL); held.ndir.set(0, 0, -1);
    }
    held.mesh.position.copy(held.pos);
    held.mesh.setResidue(colorHex(held.can.colorId), held.can.residue);
    if (dt > 0) held.vel.copy(held.pos).sub(prev).divideScalar(dt);
    held.can.rest(dt);
    held.mesh.setFill(held.can.fraction);

    // --- Düsen von vorn aufdrücken (Düsen liegen vorn am Regalboden) ---
    if (xr) this.capPressStep(app, side, held);

    // --- Loslassen: Die Dose bleibt in der Hand, auch ohne gedrückten Grip. Erneutes Drücken des Grips legt sie ab (Regal, Eimer, sonst fällt sie). ---
    if (!justGrabbed && h.pressed('squeeze')) { this.release(app, side, pt); return; }

    // --- Schnellwechsel des Kopfes (Thumbstick) ---
    if (Math.abs(h.stickX) > 0.7) {
      if (!this.quickLatch[side]) { this.quickLatch[side] = true; this.cycleCap(app, side, h.stickX > 0 ? 1 : -1); }
    } else this.quickLatch[side] = false;

    // --- Sprühen ---
    this.spray(app, side, dt, poster, h);
  }

  /** Hand mit Marker: zeichnet auf der Marker-Wand und dem Poster; erneuter Grip-Druck legt ihn zurück (er fliegt zur Ablage neben der ersten Düse). */
  private handleMarker(app: App, side: Side): void {
    const h = this.hand(app, side);
    if (this.stencilMesh[side]) this.stencilMesh[side]!.visible = false;
    if (this.stencilShadow[side]) this.stencilShadow[side]!.visible = false;
    if (h.valid && h.pressed('squeeze')) { this.releaseMarker(app, side); return; }
    this.markerStep(app, side, true);
  }

  private releaseMarker(app: App, side: Side): void {
    this.markerHeld[side] = false;
    this.poster?.paint.end(`sketch-${side}`);
    this.markerLast[side] = null;
    const mesh = this.markerMesh[side];
    this.markerMesh[side] = null;
    app.input.pulse(this.hand(app, side), 0.3, 40);
    if (mesh && this.view) { this.markerFlying = { mesh, t: 0 }; app.sfx.once('tick', tup(mesh.position)); }
    else { mesh?.removeFromParent(); this.view?.setMarker(true); }
  }

  /** Der losgelassene Marker wird zur Ablage gezogen, dreht sich in die liegende Lage und rastet ein. */
  private updateMarkerFlight(app: App, dt: number): void {
    const f = this.markerFlying;
    if (!f || !this.view) return;
    f.t += dt;
    const slotWorld = new THREE.Vector3(...this.view.toWorld(this.view.markerSlot));
    const trayQ = new THREE.Quaternion(); this.view.group.getWorldQuaternion(trayQ); trayQ.multiply(this.view.markerMesh.quaternion);
    const target = new THREE.Vector3(); this.view.markerMesh.getWorldPosition(target);
    const to = target.clone().sub(f.mesh.position), dist = to.length();
    const step = Math.min(dist, (Math.min(5, 0.7 + 7 * f.t) + dist * 2) * dt);
    if (dist > 1e-4) f.mesh.position.addScaledVector(to, step / dist);
    f.mesh.quaternion.slerp(trayQ, Math.min(1, 10 * dt));
    if (dist - step <= 0.01 || f.t > 3) {
      f.mesh.removeFromParent();
      this.markerFlying = null;
      this.view.setMarker(true);
      app.sfx.once('shelfReturn', tup(slotWorld));
    }
  }

  private release(app: App, side: Side, pt: Vec3 | null): void {
    const held = this.held[side]!;
    this.held[side] = null;
    this.poster?.paint.end(side);
    app.sfx.spray(side, null); app.sfx.rattle(side, null);
    const h = this.hand(app, side);
    if (pt) {
      const r = this.shelf!.returnCan(held.can, this.view!.toLocal(pt));
      if (r.kind === 'slot') { held.mesh.removeFromParent(); app.input.pulse(h, 0.5, 50); app.sfx.once('shelfReturn', pt); return; }
      if (r.kind === 'bin') { held.mesh.removeFromParent(); this.binned++; app.input.pulse(h, 0.3, 50); app.sfx.once('bin', pt); return; }
    }
    // sonst wird die Dose zurück ins Regal gezogen (leer: in den Eimer), sie fällt nicht zu Boden
    const slot = held.can.empty ? null : this.shelf!.canSlots.find((sl) => sl.colorId === held.can.colorId && !sl.can);
    this.falling.push({ can: held.can, mesh: held.mesh, pos: held.pos.clone(), vel: held.vel.clone().multiplyScalar(0.5), landed: 0, kind: slot ? 'slot' : 'bin', slotId: slot?.id });
    app.sfx.once('tick', tup(held.pos));
  }

  /** Losgelassene Dosen: werden mit anziehender Geschwindigkeit zu ihrem Regalplatz (leer: zum Eimer) gezogen, richten sich auf und rasten dort ein. */
  private updateFalling(app: App, dt: number): void {
    if (!this.view || !this.shelf) return;
    const worldQ = new THREE.Quaternion();
    this.view.group.getWorldQuaternion(worldQ);
    for (let i = this.falling.length - 1; i >= 0; i--) {
      const f = this.falling[i];
      let slot = f.kind === 'slot' && f.slotId ? this.shelf.canSlots.find((sl) => sl.id === f.slotId) : null;
      if (slot && (slot.can || f.can.empty)) slot = null;                       // Platz inzwischen belegt oder Dose leer geworden: Eimer
      const targetLocal: Vec3 = slot ? slot.pos : this.shelf.binPos;
      const target = new THREE.Vector3(...this.view.toWorld(targetLocal));
      f.landed += dt;
      const to = target.clone().sub(f.pos), dist = to.length();
      const speed = Math.min(5, 0.7 + 7 * f.landed) + dist * 2;                 // zieht an: erst langsam, dann schneller, nahe am Ziel sanft
      const step = Math.min(dist, speed * dt);
      if (dist > 1e-4) f.pos.addScaledVector(to, step / dist);
      f.mesh.quaternion.slerp(worldQ, Math.min(1, 10 * dt));
      f.mesh.position.copy(f.pos);
      if (dist - step <= 0.01 || f.landed > 4) {
        const r = slot ? this.shelf.returnCan(f.can, targetLocal) : { kind: 'bin' as const };
        if (r.kind === 'slot') app.sfx.once('shelfReturn', tup(f.pos));
        else { if (!slot) this.shelf.returnCan(f.can, this.shelf.binPos); this.binned++; app.sfx.once('bin', tup(f.pos)); }   // Eimer räumt auch zugehörige Platzreservierung frei
        f.mesh.removeFromParent();
        this.falling.splice(i, 1);
      }
    }
  }

  private spray(app: App, side: Side, dt: number, poster: PlacedPoster, h: ReturnType<M4Shelf['hand']>): void {
    if (this.torn || this.leaving) { poster.paint.end(side); app.sfx.spray(side, null); this.plume[side]?.hide(); return; }
    const held = this.held[side]!;
    const trig = h.valid ? h.trigger : 0;
    const tick = held.can.spray(trig, dt, { consumptionScale: CONSUMPTION[this.consumptionIdx].v });
    if (trig > 0.05 && tick.flow <= 0) { app.input.pulse(h, 0.05, 20); } // leer: nur Zischen
    // Schütteln-Hinweis: Wer mit schlecht gemischter Dose sprüht, hört einen Hinweiston (höchstens alle 4 s) und liest, wie lange noch
    this.shakeHintT[side] -= dt;
    if (trig > 0.3 && !held.can.empty && held.can.quality < 0.6 && this.shakeHintT[side] <= 0) {
      this.shakeHintT[side] = 4;
      const left = (1 - held.can.quality) * SHAKE_FULL_S;
      app.sfx.once('reject', tup(app.renderer.xr.isPresenting ? held.noz : h.origin));
      app.log.log(`Dose schütteln: noch ca. ${left.toFixed(0)} s hartes Schütteln für volle Qualität (mindestens ${SHAKE_FULL_S} s)`);
    }

    // Zischen: Lautstärke folgt Druck und Durchmischung, Klang dem Kopf. Leer: nur Treibgas (luftig, leise). Wenig Druck/ungeschüttelt: Spucken.
    if (trig > 0.05) {
      const snd = capById(held.can.capId).sound;
      const air = held.can.empty || tick.flow <= 0;
      app.sfx.spray(side, { level: air ? trig : tick.flow, freq: snd.freq, q: snd.q, gain: snd.gain, sputter: air ? 0 : tick.sputter, air, pos: tup(app.renderer.xr.isPresenting ? held.noz : h.origin) });
    } else app.sfx.spray(side, null);

    if (trig < 0.05 || tick.flow <= 0) { poster.paint.end(side); this.plume[side]?.hide(); return; }

    const xrNow = app.renderer.xr.isPresenting;
    const o = xrNow ? tup(held.noz) : tup(h.origin), d = xrNow ? tup(held.ndir) : tup(h.dir);      // XR: Strahl aus der Düsenöffnung entlang der Düse
    const eh = extendedHit(poster.rect, o, d);                                                       // Poster samt Rand (Wandschicht)
    this.updatePlume(app, side, dt, o, d, eh ? eh.t : PLUME_FREE_LENGTH_M, capById(held.can.capId).coneDeg, tick.flow, colorHex(held.can.colorId));
    const wall0 = this.wallLayers.get(poster);
    if (!eh) { poster.paint.end(side); wall0?.end(side); return; }
    const hit = poster.intersect(o, d);

    const cap = capById(held.can.capId);
    const dist = xrNow ? eh.t : DESKTOP_DIST;
    const sp = computeSpray(dist, cap, trig, dt, this.sprayTech);
    let factor = tick.flow / Math.max(trig, 1e-3);            // Druck und Durchmischung der Dose
    // Spucken (ungeschüttelt oder wenig Druck): Aussetzer und Spritzer im Strich
    if (tick.sputter > 0.05) {
      const r = Math.random();
      if (r < 0.45 * tick.sputter) factor *= 0.08;
      else if (r > 1 - 0.25 * tick.sputter) factor *= 3;
    }
    const flow = Math.min(0.98, sp.flow * factor);
    // Fan: Hauptachse folgt dem Controller-Roll (x-Achse des Controllers, auf die Posterebene projiziert)
    let angle = 0;
    if (cap.rollSensitive && xrNow) {
      const x = new THREE.Vector3(1, 0, 0).applyQuaternion(h.rayQuat);
      const r = poster.rect;
      angle = Math.atan2(x.x * r.up[0] + x.y * r.up[1] + x.z * r.up[2], x.x * r.right[0] + x.y * r.right[1] + x.z * r.right[2]);
    }
    // Runde Köpfe: Kegel-Pinsel. In XR aus der echten Düsenpose (Neigung gegen die Wand → schräge Schnittebene des Sprühkegels),
    // am Desktop senkrecht in festem Abstand. Der Fan behält vorerst seinen elliptischen Fleck (Sonderfall, folgt).
    const conePx = (ppm: number): ConeSpec | undefined => {
      if (cap.rollSensitive) return undefined;
      const pose = xrNow ? poseFromRay(o, d, poster.rect, ppm, APEX_BACK_M) : { ax: 0, ay: 0, h: (DESKTOP_DIST + APEX_BACK_M) * ppm };
      return pose ? coneSpec(pose, cap.coneDeg, ppm) : undefined;
    };
    const color = colorHex(held.can.colorId), brush = cap.rollSensitive ? { soft: cap.soft, grain: cap.grain } : sprayBrush(cap, dist, tick.sputter, this.sprayTech, trig, luminance(colorHex(held.can.colorId)));
    const dwellFrames = xrNow ? 0 : DESKTOP_DWELL_FRAMES;

    const masks = this.stencilMasks(app, side);
    // Poster (innerhalb)
    if (hit) {
      const cone = conePx(poster.pxPerM);
      poster.paint.extend(side, {
        cone, x: hit.px.x, y: hit.px.y, r: Math.max(0.6, sp.radiusM * poster.pxPerM), flow, color, brush, dripFactor: cap.dripFactor,
        angle, aspect: cap.ovalAspect, dwellFrames, masks: cone ? masks : undefined,
      });
    } else poster.paint.end(side);

    // Wand und Klebestreifen: außerhalb des Posters, und am Rand, wo der Kegel über das Poster hinausreicht
    const coneW = conePx(WALL_PX_PER_M);
    const reachM = coneW ? coneW.reach / WALL_PX_PER_M : sp.radiusM;
    if (!hit || edgeDistanceM(poster.rect, hit.uv) < reachM) {
      poster.lock();                                          // Poster fest, sobald gesprüht wird (auch daneben)
      const wall = this.wallLayerFor(app, poster);
      const px = wall.px(eh.point);
      wall.extend(side, { x: px.x, y: px.y, r: Math.max(0.6, sp.radiusM * WALL_PX_PER_M), flow, color, brush, cone: coneW, angle, aspect: cap.ovalAspect, dwellFrames, masks: coneW && masks ? masks.map((m) => maskToWall(m, poster.pxPerM)) : undefined });
    } else wall0?.end(side);
    if (!hit) { app.input.pulse(h, (0.12 + 0.3 * trig) * Math.min(1, factor), 30); return; }
    poster.lock();
    app.input.pulse(h, (0.12 + 0.3 * trig) * Math.min(1, factor), 30);
  }

  /** Sprühnebel (Kegel mit Farbnebel) von der Düse bis zur Wand, Dichte = Strahlstärke (Tastendruck · Mischung). */
  private updatePlume(app: App, side: Side, dt: number, o: Vec3, d: Vec3, length: number, coneDeg: number, strength: number, color: string): void {
    let p = this.plume[side];
    if (!p) { p = new SprayPlume(); this.sceneRef.add(p.mesh); this.plume[side] = p; }
    p.update(dt, new THREE.Vector3(o[0], o[1], o[2]), new THREE.Vector3(d[0], d[1], d[2]), length, (coneDeg * Math.PI) / 360, strength, color);
    void app;
  }

  /** Wandschicht des Posters (entsteht beim ersten Sprühen am Rand oder daneben). */
  private wallLayerFor(app: App, poster: PlacedPoster): WallLayer {
    let w = this.wallLayers.get(poster);
    if (!w) {
      w = new WallLayer(app.renderer, poster.rect);
      this.sceneRef.add(w.group);
      poster.paintTapes(w.texture, w.ext.width, w.ext.height);
      this.wallLayers.set(poster, w);
    }
    return w;
  }

  onSessionEnd(): void {
    this.activeSide = null;
    for (const w of this.wallLayers.values()) w.dispose();      // Wandfarbe gilt nur für die Session
    this.wallLayers.clear();
    super.onSessionEnd();
  }

  // ---------------- Anzeige ----------------

  private describe(h: Held | null): string {
    if (!h) return '-';
    const c = h.can;
    const mix = c.shaken < 0.2 ? ' · ungeschüttelt' : c.shaken < 0.7 ? ' · halb gemischt' : '';
    return `${colorName(c.colorId)} · ${capById(c.capId).name} · ${(c.fraction * 100).toFixed(0)} % (${c.volumeMl.toFixed(0)} ml)${c.empty ? ' LEER' : ''}${mix}`;
  }

  private report2(app: App): void {
    const now = performance.now();
    if (now - this.lastReport2 < 300) return;
    this.lastReport2 = now;
    const L = app.log;
    L.setStatus('Linke Dose', this.describe(this.held.left));
    L.setStatus('Rechte Dose', this.describe(this.held.right));
    L.setStatus('Verbrauch', CONSUMPTION[this.consumptionIdx].name);
    L.setStatus('Sprühtechnik', sprayTechnique(this.sprayTech).name);
    L.setStatus('Frame', `${app.perf.ms.toFixed(1)} ms (${app.perf.fps.toFixed(0)} fps) · Update ${app.perf.updateMs.toFixed(1)} · Render-JS ${app.perf.renderMs.toFixed(1)} ms`);
    if (this.poster) {
      const m = this.poster.paint.memory(), mb = (b: number) => (b / 1048576).toFixed(1);
      L.setStatus('Speicher', `${this.poster.painter.width}×${this.poster.painter.height} px · Poster ${mb(m.paint)} + Skizze ${mb(m.sketch)} + Zwischen ${mb(m.scratch)} + Ebenen ${mb(m.layers)} + Checkpoint ${mb(m.checkpoints)} = ${mb(m.total)} MB · Mips ${this.poster.painter.mipUpdates}×`);
    }
    const pt = this.poster?.painter;
    if (pt) L.setStatus('Tröpfchen', `${pt.dropletsLastFlush}/Frame · CPU ${pt.dropGenMs.toFixed(2)} ms${pt.hasGpuTimer ? ` · GPU ${pt.gpuMs.toFixed(2)} ms` : ''}`);
    const stock = this.shelf ? (this.shelf.replenish ? 'unbegrenzt' : `${palette.reduce((n, p) => n + this.shelf!.remainingStock(p.id), 0)} Dosen`) : '-';
    L.setStatus('Vorrat', `${stock} · Eimer: ${this.binned}${this.falling.length ? ` · unterwegs: ${this.falling.length}` : ''}`);
  }
}
