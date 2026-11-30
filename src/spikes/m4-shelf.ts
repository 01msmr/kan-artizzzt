import * as THREE from 'three';
import type { App } from '../common/app';
import { coneSpec, poseFromRay, type ConeSpec } from '../common/cone';
import { computeSpray } from '../common/spray';
import { CanState, CAPS, capById } from '../core/cans';
import { rayPlane } from '../core/posterMath';
import { ShakeDetector } from '../core/shaking';
import { WallShelf, type CanSlot } from '../core/shelf';
import { distance, type Vec3 } from '../core/vec';
import palette from '../data/palette.json';
import type { PlacedPoster } from '../poster/placedPoster';
import { colorHex, colorName, makeCanMesh, makeCapMesh, ShelfView, type CanMesh } from '../shelf/shelfView';
import type { MenuItem } from '../ui/menuModel';
import { M1Placement } from './m1-placement';

type Side = 'left' | 'right';
interface Held { can: CanState; mesh: CanMesh; shake: ShakeDetector; pos: THREE.Vector3; vel: THREE.Vector3; accel: number }
interface HeldCap { capId: string; mesh: THREE.Group; pos: THREE.Vector3; dwell: number }
interface Falling { can: CanState; mesh: CanMesh; pos: THREE.Vector3; vel: THREE.Vector3; landed: number }

const CONSUMPTION = [
  { name: 'realistisch (1x)', v: 1 },
  { name: 'Spaß (0,5x)', v: 0.5 },
  { name: 'Test (25x): Dose in ~30 s leer', v: 25 },
];
const DESKTOP_DIST = 0.15;
const DESKTOP_DWELL_FRAMES = 3;
const GRAB_RADIUS_XR = 0.1;
const GRAB_RADIUS_DESKTOP = 0.08;
const GRAB_RADIUS_CAP = 0.06;
const ATTACH_DIST = 0.035;     // Kopf näher als 3,5 cm an der Düse: aufstecken
const ATTACH_DWELL = 0.1;      // ... und kurz dort halten (s)
const NOZZLE_OFFSET = 0.082;   // Düsenspitze über dem Dosenmittelpunkt
const SHELF_BOTTOM_Y = 0.85;   // Unterkante des Regals über dem Boden, obere Dosenreihe liegt dann auf ca. 1,45 m
const SHELF_GAP = 0.25;        // Abstand zwischen Poster und Regal
const FLOOR_Y = 0.08;
const tup = (v: THREE.Vector3): Vec3 => [v.x, v.y, v.z];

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
    'Trigger sprüht (Dose vorher schütteln!). Beide Hände können je eine Dose halten. B (rechts): Poster entfernen',
    'A: Rückgängig · Stick-Klick rechts: Wiederholen · Stick-Klick links: Poster leeren (rückgängig zu machen). Zu viel Farbe an einer Stelle läuft als Drip nach unten',
    'Köpfe: Dose in der einen Hand, Grip an einem Kopf auf dem unteren Brett mit der anderen, Kopf an die Düse halten = aufstecken',
    'Schnellwechsel: Thumbstick links/rechts (Desktop: Q/E) wechselt den Kopf der gehaltenen Dose · Fan: Controller drehen dreht den Fächer',
    'Linke Hand: Menü am Handgelenk ansehen (Verbrauch, Knappheit), Strahl + Trigger; linkes X wechselt Menü/Log',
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
  /** Nur für Tests: feste Frame-Zeit für die Schüttel-Erkennung (Software-GL rendert nur ~10 fps, die Erkennung rechnet mit 72 Hz). */
  fixedShakeDt: number | null = null;
  consumptionIdx = 0;
  scarcity = false;

  private hover: Record<Side, string | null> = { left: null, right: null };
  private capHover: Record<Side, string | null> = { left: null, right: null };
  private quickLatch: Record<Side, boolean> = { left: false, right: false };
  private lastReport2 = 0;
  private sceneRef!: THREE.Scene;

  init(app: App): void {
    super.init(app);
    this.sceneRef = app.scene;
  }

  // ---------------- Poster <-> Regal ----------------

  protected onPosterCreated(_app: App, poster: PlacedPoster): void {
    this.buildShelf(poster);
  }

  protected onPosterRemoved(app: App): void {
    for (const side of ['left', 'right'] as Side[]) { app.sfx.spray(side, null); app.sfx.rattle(side, null); }
    this.clearShelf();
  }

  menu(app: App): MenuItem[] {
    const poster = this.poster;
    return [
      ...super.menu(app),
      { id: 'consumption', kind: 'cycle', label: 'Verbrauch', value: CONSUMPTION[this.consumptionIdx].name, onPress: () => { this.consumptionIdx = (this.consumptionIdx + 1) % CONSUMPTION.length; } },
      { id: 'scarcity', kind: 'toggle', label: 'Knappheit', value: this.scarcity, onPress: () => { this.scarcity = !this.scarcity; if (poster) this.buildShelf(poster); } },
    ];
  }

  private buildShelf(poster: PlacedPoster): void {
    const r = poster.rect;
    // Regalmitte rechts neben dem Poster, gleiche Wandebene, feste Höhe
    const shelfWidth = 6 * 0.12 + 0.1;
    const along = r.width / 2 + SHELF_GAP + shelfWidth / 2;
    const base = [0, 1, 2].map((i) => r.center[i] + r.right[i] * along + r.normal[i] * 0.003) as unknown as Vec3;
    const origin: Vec3 = [base[0], SHELF_BOTTOM_Y, base[2]];
    this.shelf = new WallShelf({
      colorIds: palette.map((p) => p.id),
      replenish: !this.scarcity, stockPerColor: 2, respawnSec: 1.5,
    });
    this.view?.dispose();
    this.view = new ShelfView(this.shelf, { origin, right: r.right, up: [0, 1, 0], normal: r.normal });
    this.sceneRef.add(this.view.group);
  }

  private clearShelf(): void {
    for (const side of ['left', 'right'] as Side[]) {
      const h = this.held[side];
      if (h) { h.mesh.removeFromParent(); this.held[side] = null; }
      this.poster?.paint.end(side);
    }
    for (const side of ['left', 'right'] as Side[]) { this.heldCap[side]?.mesh.removeFromParent(); this.heldCap[side] = null; }
    for (const f of this.falling) f.mesh.removeFromParent();
    this.falling = [];
    this.view?.dispose();
    this.view = null;
    this.shelf = null;
  }

  // ---------------- pro Frame ----------------

  protected beforeFlush(app: App, dt: number): void {
    const poster = this.poster;
    const shelf = this.shelf, view = this.view;
    if (!poster || !shelf || !view) return;

    shelf.tick(dt);

    const sides: Side[] = app.renderer.xr.isPresenting ? ['left', 'right'] : ['right'];
    for (const side of sides) {
      this.handle(app, side, dt, poster);
    }
    this.updateFalling(app, dt);

    view.setHover(sides.map((s) => this.hover[s]).filter((x): x is string => !!x), sides.map((s) => this.capHover[s]).filter((x): x is string => !!x));
    view.sync();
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

  private nearestCapSlot(pt: Vec3, radius: number) {
    let best = null as WallShelf['capSlots'][number] | null, bd = radius;
    for (const cs of this.shelf!.capSlots) {
      const d = distance(pt, this.view!.toWorld(cs.pos));
      if (d <= bd) { best = cs; bd = d; }
    }
    return best;
  }

  /** Eine Hand trägt einen Kopf: folgt der Hand, steckt sich an die Düse der Dose in der anderen Hand. */
  private handleCap(app: App, side: Side, dt: number, hc: HeldCap): void {
    const h = this.hand(app, side);
    if (h.valid) hc.pos.set(h.gripPos.x, h.gripPos.y, h.gripPos.z);
    hc.mesh.position.copy(hc.pos);
    const other: Side = side === 'left' ? 'right' : 'left';
    const oc = this.held[other];
    let near = false;
    if (oc) {
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(oc.mesh.quaternion);
      near = hc.pos.distanceTo(oc.pos.clone().addScaledVector(up, NOZZLE_OFFSET)) <= ATTACH_DIST;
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

    const hc = this.heldCap[side];
    if (hc) { this.hover[side] = null; this.capHover[side] = null; this.handleCap(app, side, dt, hc); return; }

    if (!held) {
      const cand = pt ? this.nearestSlot(pt, xr ? GRAB_RADIUS_XR : GRAB_RADIUS_DESKTOP) : null;
      const capCand = xr && pt && !cand ? this.nearestCapSlot(pt, GRAB_RADIUS_CAP) : null;
      this.hover[side] = cand?.id ?? null;
      this.capHover[side] = capCand?.id ?? null;
      if (capCand && h.pressed('squeeze')) {
        const def = capById(capCand.capId);
        const mesh = makeCapMesh(def.hex);
        this.sceneRef.add(mesh);
        this.heldCap[side] = { capId: def.id, mesh, pos: new THREE.Vector3(h.gripPos.x, h.gripPos.y, h.gripPos.z), dwell: 0 };
        this.capHover[side] = null;
        app.input.pulse(h, 0.4, 40);
        app.sfx.once('tick', tup(h.gripPos));
        return;
      }
      if (cand && h.pressed('squeeze')) {
        const can = this.shelf!.takeCan(cand.id);
        if (can) {
          if (!xr) can.shaken = 1; // am Desktop gibt es kein Schütteln
          const mesh = makeCanMesh(colorHex(can.colorId));
          this.sceneRef.add(mesh);
          held = { can, mesh, shake: new ShakeDetector(), pos: new THREE.Vector3(), vel: new THREE.Vector3(), accel: 0 };
          this.held[side] = held;
          this.hover[side] = null;
          app.input.pulse(h, 0.5, 40);
          app.sfx.once('grab', this.view!.toWorld(cand.pos));
        }
      }
      if (!held) { poster.paint.end(side); return; }
    }

    // --- Dose folgt der Hand ---
    const prev = held.pos.clone();
    if (xr && h.valid) {
      const d = new THREE.Vector3(...tup(h.dir));
      held.pos.set(h.origin.x, h.origin.y, h.origin.z).addScaledVector(d, -0.07); // Düse an der Strahlspitze
      held.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
      const sdt = this.fixedShakeDt ?? dt;
      held.accel = held.shake.push(tup(h.gripPos), sdt);
      held.can.shake(held.accel, sdt);
      // Rasseln: Intensität aus der Beschleunigung, Klang nach Füllstand (leer: hell und klingend)
      app.sfx.rattle(side, held.accel > 4 ? { intensity: Math.min(1, (held.accel - 4) / 16), fill: held.can.fraction, pos: [held.pos.x, held.pos.y, held.pos.z] } : null);
    } else if (!xr && pt) {
      const n = this.view!.frame.normal;
      held.pos.set(pt[0] + n[0] * 0.08, pt[1] + n[1] * 0.08, pt[2] + n[2] * 0.08);
      held.mesh.quaternion.identity();
    }
    held.mesh.position.copy(held.pos);
    if (dt > 0) held.vel.copy(held.pos).sub(prev).divideScalar(dt);
    held.can.rest(dt);
    held.mesh.setFill(held.can.fraction);

    // --- Loslassen ---
    if (!h.held('squeeze')) { this.release(app, side, pt); return; }

    // --- Schnellwechsel des Kopfes (Thumbstick) ---
    if (Math.abs(h.stickX) > 0.7) {
      if (!this.quickLatch[side]) { this.quickLatch[side] = true; this.cycleCap(app, side, h.stickX > 0 ? 1 : -1); }
    } else this.quickLatch[side] = false;

    // --- Sprühen ---
    this.spray(app, side, dt, poster, h);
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
    // sonst fällt die Dose (mit der Handgeschwindigkeit)
    this.falling.push({ can: held.can, mesh: held.mesh, pos: held.pos.clone(), vel: held.vel.clone().multiplyScalar(0.8), landed: 0 });
  }

  private updateFalling(app: App, dt: number): void {
    for (let i = this.falling.length - 1; i >= 0; i--) {
      const f = this.falling[i];
      f.vel.y -= 9.81 * dt;
      f.pos.addScaledVector(f.vel, dt);
      if (f.pos.y <= FLOOR_Y) {
        if (f.landed === 0) app.sfx.once('thud', [f.pos.x, FLOOR_Y, f.pos.z]);          // Aufprall, einmal
        f.pos.y = FLOOR_Y; f.vel.set(0, 0, 0); f.landed += dt;
        f.mesh.rotation.z = Math.PI / 2;
      }
      f.mesh.position.copy(f.pos);
      if (f.landed > 3) {
        // nach 3 s zurück ins Regal (angebrochen und Platz frei), sonst weg
        if (!f.can.empty) {
          const slot = this.shelf!.canSlots.find((s) => s.colorId === f.can.colorId);
          if (slot) this.shelf!.returnCan(f.can, slot.pos);
        }
        f.mesh.removeFromParent();
        this.falling.splice(i, 1);
      }
    }
  }

  private spray(app: App, side: Side, dt: number, poster: PlacedPoster, h: ReturnType<M4Shelf['hand']>): void {
    const held = this.held[side]!;
    const trig = h.valid ? h.trigger : 0;
    const tick = held.can.spray(trig, dt, { consumptionScale: CONSUMPTION[this.consumptionIdx].v });
    if (trig > 0.05 && tick.flow <= 0) { app.input.pulse(h, 0.05, 20); } // leer: nur Zischen

    // Zischen: Lautstärke folgt Druck und Durchmischung, Klang dem Kopf. Leer: nur Treibgas (luftig, leise). Wenig Druck/ungeschüttelt: Spucken.
    if (trig > 0.05) {
      const snd = capById(held.can.capId).sound;
      const air = held.can.empty || tick.flow <= 0;
      app.sfx.spray(side, { level: air ? trig : tick.flow, freq: snd.freq, q: snd.q, gain: snd.gain, sputter: !air && tick.stutter ? 0.7 : 0, air, pos: tup(h.origin) });
    } else app.sfx.spray(side, null);

    if (trig < 0.05 || tick.flow <= 0) { poster.paint.end(side); return; }

    const o = tup(h.origin), d = tup(h.dir);
    const hit = poster.intersect(o, d);
    if (!hit) { poster.paint.end(side); return; }

    const cap = capById(held.can.capId);
    const dist = app.renderer.xr.isPresenting ? hit.t : DESKTOP_DIST;
    const sp = computeSpray(dist, cap, trig, dt);
    const factor = tick.flow / Math.max(trig, 1e-3);          // Druck und Durchmischung der Dose
    // Fan: Hauptachse folgt dem Controller-Roll (x-Achse des Controllers, auf die Posterebene projiziert)
    let angle = 0;
    if (cap.rollSensitive && app.renderer.xr.isPresenting) {
      const x = new THREE.Vector3(1, 0, 0).applyQuaternion(h.rayQuat);
      const r = poster.rect;
      angle = Math.atan2(x.x * r.up[0] + x.y * r.up[1] + x.z * r.up[2], x.x * r.right[0] + x.y * r.right[1] + x.z * r.right[2]);
    }
    // Runde Köpfe: Kegel-Pinsel. In XR aus der echten Düsenpose (Neigung gegen die Wand → schräge Schnittebene des Sprühkegels),
    // am Desktop senkrecht in festem Abstand. Der Fan behält vorerst seinen elliptischen Fleck (Sonderfall, folgt).
    let cone: ConeSpec | undefined;
    if (!cap.rollSensitive) {
      const pose = app.renderer.xr.isPresenting ? poseFromRay(o, d, poster.rect, poster.pxPerM) : { ax: 0, ay: 0, h: DESKTOP_DIST * poster.pxPerM };
      if (pose) cone = coneSpec(pose, cap.coneDeg, poster.pxPerM);
    }
    poster.paint.extend(side, {
      cone,
      x: hit.px.x, y: hit.px.y, r: Math.max(0.6, sp.radiusM * poster.pxPerM), flow: sp.flow * factor,
      color: colorHex(held.can.colorId), brush: { soft: cap.soft, grain: cap.grain }, dripFactor: cap.dripFactor,
      angle, aspect: cap.ovalAspect, dwellFrames: app.renderer.xr.isPresenting ? 0 : DESKTOP_DWELL_FRAMES,
    });
    poster.lock();
    app.input.pulse(h, (0.12 + 0.3 * trig) * Math.min(1, factor), 30);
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
    const stock = this.shelf ? (this.shelf.replenish ? 'unbegrenzt' : `${palette.reduce((n, p) => n + this.shelf!.remainingStock(p.id), 0)} Dosen`) : '-';
    L.setStatus('Vorrat', `${stock} · Eimer: ${this.binned}${this.falling.length ? ` · am Boden: ${this.falling.length}` : ''}`);
  }
}
