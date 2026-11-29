import * as THREE from 'three';
import type { App, Spike } from '../common/app';

const KEY = 'kan.s4.handles';

/**
 * S4: Anchors + Persistenz. Trigger setzt einen Anchor an der Controllerspitze (Position = Strahlursprung).
 * Danach App neu laden/Session beenden und prüfen, ob die Würfel am selben realen Ort wieder erscheinen.
 */
export class S4Anchors implements Spike {
  title = 'S4 · Anchors';
  help = [
    'Trigger: Anchor an der Controllerspitze setzen (z. B. Wandecke berühren) · B: alle Anchors löschen',
    'Dann Session beenden, Seite neu laden, AR starten: restaurierte Anchors sind orange',
    'Ergebnis im Log: welche Persistenz-API existiert und ob die Anchors am selben realen Ort sind',
  ];
  private anchors = new Map<any, THREE.Mesh>();
  private restored = false;
  private lastReport = 0;
  private cubeGeo = new THREE.BoxGeometry(0.05, 0.05, 0.05);

  init(): void {}

  onSessionStart(app: App): void {
    this.restored = false;
    app.log.log('Gespeicherte Handles:', this.loadHandles().length);
  }

  private loadHandles(): string[] {
    try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; }
  }
  private saveHandles(h: string[]): void { try { localStorage.setItem(KEY, JSON.stringify(h)); } catch { /* ignore */ } }

  private addVisual(app: App, anchor: any, color: number): void {
    const m = new THREE.Mesh(this.cubeGeo, new THREE.MeshBasicMaterial({ color }));
    m.matrixAutoUpdate = false;
    m.visible = false;
    app.scene.add(m);
    this.anchors.set(anchor, m);
  }

  update(app: App, _dt: number, frame?: XRFrame): void {
    if (!frame || !app.session) return;
    const refSpace = app.renderer.xr.getReferenceSpace();
    if (!refSpace) return;
    const session: any = app.session;
    const f: any = frame;
    const h = app.input.right;

    if (!this.restored) {
      this.restored = true;
      const handles = this.loadHandles();
      app.log.log('restorePersistentAnchor:', typeof session.restorePersistentAnchor, '· persistentAnchors:', session.persistentAnchors ? [...session.persistentAnchors].length : 'n/a');
      for (const handle of handles) {
        if (typeof session.restorePersistentAnchor !== 'function') break;
        session.restorePersistentAnchor(handle)
          .then((a: any) => { this.addVisual(app, a, 0xff9800); app.log.log('ERGEBNIS S4: Anchor restauriert', handle.slice(0, 8)); })
          .catch((e: unknown) => app.log.log('Restore fehlgeschlagen:', String(e)));
      }
    }

    if (h.pressed('trigger') && h.valid) {
      if (typeof f.createAnchor !== 'function') app.log.log('createAnchor FEHLT');
      else {
        const tr = new XRRigidTransform({ x: h.origin.x, y: h.origin.y, z: h.origin.z }, { x: 0, y: 0, z: 0, w: 1 });
        f.createAnchor(tr, refSpace).then((anchor: any) => {
          this.addVisual(app, anchor, 0x00e676);
          app.log.log('Anchor erzeugt. requestPersistentHandle:', typeof anchor.requestPersistentHandle);
          if (typeof anchor.requestPersistentHandle === 'function') {
            anchor.requestPersistentHandle()
              .then((handle: string) => { this.saveHandles([...this.loadHandles(), handle]); app.log.log('ERGEBNIS S4: persistiert', handle.slice(0, 8)); })
              .catch((e: unknown) => app.log.log('Persistieren fehlgeschlagen:', String(e)));
          } else app.log.log('ERGEBNIS S4: KEINE Persistenz-API (Anchor nur für diese Session)');
        }).catch((e: unknown) => app.log.log('createAnchor fehlgeschlagen:', String(e)));
      }
    }

    if (h.pressed('b')) {
      for (const handle of this.loadHandles()) session.deletePersistentAnchor?.(handle)?.catch?.(() => {});
      this.saveHandles([]);
      for (const [a, m] of this.anchors) { a.delete?.(); app.scene.remove(m); }
      this.anchors.clear();
      app.log.log('Alle Anchors gelöscht');
    }

    let tracked = 0;
    for (const [a, m] of this.anchors) {
      const pose = frame.getPose(a.anchorSpace, refSpace);
      if (pose) { m.matrix.fromArray(pose.transform.matrix); m.visible = true; tracked++; } else m.visible = false;
    }
    if (performance.now() - this.lastReport > 500) {
      this.lastReport = performance.now();
      app.log.setStatus('Anchors', `${this.anchors.size} angelegt, ${tracked} getrackt, ${this.loadHandles().length} gespeichert`);
    }
  }
}
