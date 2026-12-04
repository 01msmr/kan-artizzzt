/**
 * M4 (Regal, Dosen, Marker, Schablonen): Typen, Abstimm-Konstanten und feste Layouts der Marker-Wand.
 * Alle Maße in Metern, Zeiten in Sekunden, Winkel in Grad, sofern nicht anders angegeben. Die Konstanten sind auf der Quest abzustimmen;
 * die Logik, die sie benutzt, steht in `m4-shelf.ts`.
 */
import * as THREE from 'three';
import type { CanState } from '../core/cans';
import { CAN_TOP, type CanMesh } from '../shelf/shelfView';
import type { FieldDef, ScaleDef } from '../core/markerWall';
import type { ShakeDetector } from '../core/shaking';
import type { StencilDef, StencilMask } from '../core/stencils';
import type { StencilPaint } from '../shelf/stencilPaint';
import type { Vec3 } from '../core/vec';

export type Side = 'left' | 'right';
export interface Held { can: CanState; mesh: CanMesh; shake: ShakeDetector; pos: THREE.Vector3; vel: THREE.Vector3; accel: number; /** Düsenöffnung (Weltposition) und Sprührichtung: der Strahl beginnt dort und geht entlang der Düse. */ noz: THREE.Vector3; ndir: THREE.Vector3 }
export interface HeldCap { capId: string; mesh: THREE.Group; pos: THREE.Vector3; dwell: number }
/** Angeheftete Schablone auf dem Poster. */
export interface Pinned { def: StencilDef; mask: StencilMask; mesh: THREE.Group; paint: StencilPaint }
/** Poster in der Hand (von der Wand abgezogen). */
export interface Torn { side: Side; grab: Vec3; m0: THREE.Matrix4; delta: Vec3 }
/** Poster verlässt die Szene: zerknüllt oder in die Mappe geschoben. */
export interface Leaving { kind: 'crumple' | 'mappe'; t: number; m1: THREE.Matrix4; center: Vec3; target: Vec3 }
/** Losgelassene Dose, die zum Regalplatz (oder, wenn leer, zum Eimer) gezogen wird. */
export interface Falling { can: CanState; mesh: CanMesh; pos: THREE.Vector3; vel: THREE.Vector3; landed: number; kind: 'slot' | 'bin'; slotId?: string }

export const CONSUMPTION = [
  { name: 'realistisch (1x)', v: 1 },
  { name: 'Spaß (0,5x)', v: 0.5 },
  { name: 'Test (25x): Dose in ~30 s leer', v: 25 },
];
export const DESKTOP_DIST = 0.15;
export const DESKTOP_DWELL_FRAMES = 3;
export const GRAB_RADIUS_XR = 0.1;
export const GRAB_RADIUS_DESKTOP = 0.08;
export const ATTACH_DIST = 0.035;     // Kopf näher als 3,5 cm an der Düse: aufstecken
export const ATTACH_DIST_XR = 0.07;   // XR: Kopf (Spitze des Zielstrahls) näher als 7 cm an der Düsenöffnung
export const CAP_REACH_XR = 0.15;     // XR: der Kopf hängt 15 cm vor dem Controller
export const ATTACH_DWELL = 0.1;      // ... und kurz dort halten (s)
export const NOZZLE_OFFSET = CAN_TOP;   // Oberkante des Sprühkopfs über dem Dosenmittelpunkt
/** Versatz der Düsenöffnung gegen den Grip-Ursprung (x rechts, y oben, z nach hinten, Meter; x für die linke Hand gespiegelt). Auf der Quest abzustimmen (?noz=x,y,z in cm). */
export const CAN_NOZZLE_OFFSET: [number, number, number] = [0, 0, 0];
/**
 * Dose in der Hand, im Koordinatensystem des Controller-Griffs (Grip-Raum, in der Testanzeige: x rot, y grün, z blau): Die Düsenöffnung sitzt im Ursprung
 * (plus `canNozzleOffset`, Standard 0), die Dosenachse liegt in der grün-blauen Ebene und ist um diesen Winkel von Grün Richtung Blau gedreht.
 * Die Düse sprüht seitlich (rot, ±x): rechte Hand nach links, linke gespiegelt. Auf der Quest abzustimmen.
 */
export const CAN_AXIS_TILT_DEG = 65;   // 30° + 40° um die Sprührichtung (violette Achse), davon 5° zurückgedreht, in der grün-blauen Ebene von Grün nach Blau
export const SHELF_BOTTOM_Y = 0.85;   // Unterkante des Regals über dem Boden, oberste der drei Dosenreihen liegt dann auf ca. 1,75 m
export const SHELF_REACH_M = 0.75;       // Luftwand: Regal und Marker-Wand höchstens so weit vom Nutzer (Armreichweite)
export const SWIPE_MIN_WALL_DIST = 0.12;   // Wisch-Geste (Rückgängig/Wiederholen) zählt nur in der Luft, nicht beim Führen einer Schablone an der Wand
export const PLUME_FREE_LENGTH_M = 0.6;   // Sprühnebel ohne Wand im Strahl: so lang wird er gezeichnet
export const SHELF_GAP = 0.25;        // Abstand zwischen Poster und Regal
/** Vorzeichnung: Skizzenblau (wie der „Non-Photo-Blue"-Stift), Kreide-Charakter (matt, leicht körnig). */
export const SKETCH_COLOR = 0x4f7cff;
/** Marker auf dem Poster: deckender, dicker Strich (Ø 1,6 cm) in Skizzenblau. */
export const SKETCH_BRUSH = { soft: 0.1, grain: 0 };
export const MARKER_POSTER_R_M = 0.008;
export const GRAB_RADIUS_MARKER = 0.1;
export const PIN_MAX_DIST = 0.02;       // Schablone an der Wand (weniger als 2 cm): Trigger = anheften
export const PIN_MAX_SPEED = 0.1;       // ... und nicht, solange sie gerade schnell über die Wand wischt (m/s)
export const PIN_Z_M = 0.004;           // angeheftete Schablone liegt fast an der Wand
export const MAX_PINNED = 6;
export const STENCIL_STICK = 0.7;
export const WALL_ORIGIN_Y = 1.55;      // Höhe der Marker-Felder
export const MARKER_REACH = 0.10;       // Länge des Markers vor dem Controller (Spitze)
export const MARKER_KEY_DIST = 0.012;   // Taste drücken: Spitze höchstens 1,2 cm von der Wand (auch ohne Trigger), sonst Trigger
export const MARKER_DRAW_DIST = 0.03;   // gezeichnet wird nur, wenn die Spitze weniger als 3 cm von der Wand entfernt ist
export const DESKTOP_TEAR_OFF = 0.3;    // Desktop: abgezogenes Poster schwebt so weit vor der Wand
export const TEAR_CORNER_R = 0.12;      // Poster abziehen: Controller-Spitze höchstens so weit von einer Ecke
export const TAP_DIST = 0.05;           // Controller-Spitzen näher als 5 cm = Berührung
export const TAP_SPEED = 0.3;           // ... mit mindestens 0,3 m/s Annäherung (sonst nur Vorbeiführen)
export const TAP_WINDOW_S = 1.2;        // zwei Tipps in dieser Zeit = Zerknüllen
export const LEAVE_S = 0.5;             // Dauer von Zerknüllen / In-die-Mappe-Schieben
export const FIELDS: FieldDef[] = [
  { id: 'save', label: 'Speichern', x: -0.11, y: 0, size: 0.08, threshold: 0.8 },   // wichtig: erst bei 80 % Füllung
  { id: 'undo', label: 'Zurück', x: 0, y: 0, size: 0.08, threshold: 0.4 },
  { id: 'redo', label: 'Weiter', x: 0.11, y: 0, size: 0.08, threshold: 0.4 },
];
export const tup = (v: THREE.Vector3): Vec3 => [v.x, v.y, v.z];
/** Intensitäts-Skalen unter den Feldern (Marker darüberziehen). Reihenfolge der Stufen: schwach → stark. */
export const SCALES: ScaleDef[] = [
  { id: 'volume', label: 'Ton', x: 0, y: -0.12, w: 0.3, h: 0.06, labels: Array.from({ length: 11 }, (_, i) => (i === 0 ? 'aus' : `${i * 10} %`)) },
  { id: 'consumption', label: 'Verbrauch', x: 0, y: -0.19, w: 0.3, h: 0.06, labels: ['Spaß 0,5×', 'echt 1×', 'Test 25×'] },
  { id: 'scarcity', label: 'Vorrat', x: 0, y: -0.26, w: 0.3, h: 0.06, labels: ['unbegrenzt', 'knapp'] },
  { id: 'sketch', label: 'Skizze', x: 0, y: -0.33, w: 0.3, h: 0.06, labels: ['aus', 'sichtbar'] },
];
/** Stufe der Skala „Verbrauch" → Index in CONSUMPTION (dort: echt, Spaß, Test). */
export const CONSUMPTION_BY_STEP = [1, 0, 2];
