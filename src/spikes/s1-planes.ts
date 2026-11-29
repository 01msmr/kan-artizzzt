import * as THREE from 'three';
import type { App, Spike } from '../common/app';

interface PlaneVis { group: THREE.Group; changed: number; w: number; h: number; polygon: THREE.Vector2[]; }

const LABEL_COLOR: Record<string, number> = {
  wall: 0x00e5ff, floor: 0x76ff03, ceiling: 0xffea00, table: 0xff9100, couch: 0xd500f9,
};

/**
 * S1: Wanderkennung. Zeigt erkannte Ebenen (WebXR plane-detection), wählt per Trigger die Ebene unter dem Strahl
 * und misst deren Stabilität (Offset-/Normalendrift). Vergleicht den eigenen Strahl-Ebenen-Schnitt mit hit-test.
 */
export class S1Planes implements Spike {
  title = 'S1 · Wand-Erkennung';
  help = [
    'Nur AR. Voraussetzung: Raum-Setup (Space Setup) auf der Quest durchgeführt, Berechtigung für Raumdaten erlaubt',
    'Trigger: Ebene unter dem Strahl wählen und Drift messen · B: Auswahl aufheben',
    'Cyan = Wand, Grün = Boden, Gelb = Decke; weiß = eigener Schnitt, rot = hit-test (Ebenen), orange = hit-test (Meshes)',
  ];
  private vis = new Map<any, PlaneVis>();
  private markerOwn = new THREE.Mesh(new THREE.SphereGeometry(0.01), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  private markerHit = new THREE.Mesh(new THREE.SphereGeometry(0.01), new THREE.MeshBasicMaterial({ color: 0xff1744 }));
  private hitSource: any = null;      // hit-test nur gegen Ebenen (vergleichbar mit dem eigenen Schnitt)
  private meshSource: any = null;     // hit-test gegen Meshes (kann Möbel/Objekte vor der Wand treffen)
  private markerMesh = new THREE.Mesh(new THREE.SphereGeometry(0.01), new THREE.MeshBasicMaterial({ color: 0xff9100 }));
  private meshDelta = NaN;
  private hitTried = false;
  private selected: any = null;
  private selP0 = new THREE.Vector3();
  private selN0 = new THREE.Vector3();
  private selPoint = new THREE.Vector3();
  private offsetMax = 0;
  private normalMax = 0;
  private selChanges = 0;
  private selStart = 0;
  private lastReport = 0;
  private hitDelta = NaN;

  init(app: App): void {
    app.scene.add(this.markerOwn, this.markerHit, this.markerMesh);
    this.markerMesh.visible = false;
    this.markerOwn.visible = false;
    this.markerHit.visible = false;
  }

  onSessionStart(app: App, session: XRSession): void {
    const feats = (session as any).enabledFeatures as string[] | undefined;
    if (feats && !feats.includes('plane-detection')) app.log.log('!! plane-detection NICHT aktiv. Fallback: nur hit-test.');
    this.hitTried = false;
  }

  onSessionEnd(): void { this.hitSource = null; this.meshSource = null; }

  private build(p: any, matrix: THREE.Matrix4): PlaneVis {
    const group = new THREE.Group();
    group.matrixAutoUpdate = false;
    const poly: THREE.Vector2[] = (p.polygon as DOMPointReadOnly[]).map((q) => new THREE.Vector2(q.x, q.z));
    const col = LABEL_COLOR[p.semanticLabel ?? ''] ?? (p.orientation === 'vertical' ? 0x00e5ff : 0x90a4ae);
    const verts: number[] = [];
    const c = poly.reduce((s, v) => s.add(v), new THREE.Vector2()).multiplyScalar(1 / Math.max(1, poly.length));
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      verts.push(c.x, 0, c.y, a.x, 0, a.y, b.x, 0, b.y);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    group.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false })));
    const line = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(poly.map((v) => new THREE.Vector3(v.x, 0, v.y))),
      new THREE.LineBasicMaterial({ color: col }),
    );
    group.add(line);
    group.matrix.copy(matrix);
    const xs = poly.map((v) => v.x), zs = poly.map((v) => v.y);
    return { group, changed: p.lastChangedTime, w: Math.max(...xs) - Math.min(...xs), h: Math.max(...zs) - Math.min(...zs), polygon: poly };
  }

  /** Liest das erste Ergebnis einer hit-test-Quelle, setzt den Marker und gibt den Abstand zum eigenen Schnitt in mm zurück. */
  private readHit(f: any, refSpace: XRReferenceSpace, source: any, marker: THREE.Mesh, own?: THREE.Vector3): number {
    marker.visible = false;
    if (!source) return NaN;
    const pose = f.getHitTestResults(source)?.[0]?.getPose(refSpace);
    if (!pose) return NaN;
    marker.visible = true;
    marker.position.set(pose.transform.position.x, pose.transform.position.y, pose.transform.position.z);
    return own ? marker.position.distanceTo(own) * 1000 : NaN;
  }

  private pointInPoly(pt: THREE.Vector2, poly: THREE.Vector2[]): boolean {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  }

  update(app: App, _dt: number, frame?: XRFrame): void {
    if (!frame || !app.session) return;
    const refSpace = app.renderer.xr.getReferenceSpace();
    if (!refSpace) return;
    const f: any = frame;
    const h = app.input.right;

    // hit-test-Quelle am Controllerstrahl
    if (!this.hitTried && app.session.inputSources.length) {
      const src = [...app.session.inputSources].find((s) => s.handedness === 'right') ?? app.session.inputSources[0];
      this.hitTried = true;
      const req = (types: string[], set: (s: any) => void) =>
        (app.session as any).requestHitTestSource?.({ space: src.targetRaySpace, entityTypes: types })
          ?.then((s: any) => { set(s); app.log.log(`hit-test-Quelle aktiv (${types.join('+')})`); })
          .catch((e: unknown) => app.log.log(`hit-test ${types.join('+')} fehlgeschlagen:`, String(e)));
      req(['plane'], (s) => { this.hitSource = s; });
      req(['mesh'], (s) => { this.meshSource = s; });
    }

    // Ebenen synchronisieren
    const detected: Set<any> | undefined = f.detectedPlanes;
    const labels: Record<string, number> = {};
    if (detected) {
      for (const p of detected) {
        const pose = frame.getPose(p.planeSpace, refSpace);
        if (!pose) continue;
        const m = new THREE.Matrix4().fromArray(pose.transform.matrix);
        let v = this.vis.get(p);
        if (!v || v.changed !== p.lastChangedTime) {
          if (v) { app.scene.remove(v.group); if (p === this.selected) this.selChanges++; }
          v = this.build(p, m);
          this.vis.set(p, v);
          app.scene.add(v.group);
        }
        v.group.matrix.copy(m);
        const lab = p.semanticLabel ?? p.orientation ?? '?';
        labels[lab] = (labels[lab] ?? 0) + 1;
      }
      for (const [p, v] of this.vis) if (!detected.has(p)) { app.scene.remove(v.group); this.vis.delete(p); }
    }

    // eigener Strahl-Ebenen-Schnitt
    let own: { t: number; point: THREE.Vector3; plane: any } | null = null;
    if (h.valid) {
      for (const [p, v] of this.vis) {
        const m = v.group.matrix;
        const n = new THREE.Vector3(0, 1, 0).transformDirection(m);
        const p0 = new THREE.Vector3().setFromMatrixPosition(m);
        const den = n.dot(h.dir);
        if (Math.abs(den) < 1e-4) continue;
        const t = p0.clone().sub(h.origin).dot(n) / den;
        if (t <= 0 || (own && t >= own.t)) continue;
        const pt = h.origin.clone().addScaledVector(h.dir, t);
        const loc = pt.clone().applyMatrix4(m.clone().invert());
        if (this.pointInPoly(new THREE.Vector2(loc.x, loc.z), v.polygon)) own = { t, point: pt, plane: p };
      }
    }
    this.markerOwn.visible = !!own;
    if (own) this.markerOwn.position.copy(own.point);

    // hit-test-Ergebnisse
    this.hitDelta = this.readHit(f, refSpace, this.hitSource, this.markerHit, own?.point);
    this.meshDelta = this.readHit(f, refSpace, this.meshSource, this.markerMesh, own?.point);

    // Auswahl + Driftmessung
    if (h.pressed('trigger') && own) {
      this.selected = own.plane;
      const m = this.vis.get(own.plane)!.group.matrix;
      this.selP0.setFromMatrixPosition(m);
      this.selN0.set(0, 1, 0).transformDirection(m);
      this.selPoint.copy(own.point);
      this.offsetMax = 0; this.normalMax = 0; this.selChanges = 0; this.selStart = performance.now();
      const v = this.vis.get(own.plane)!;
      const tilt = (Math.asin(Math.min(1, Math.abs(this.selN0.y))) * 180) / Math.PI;
      app.log.log(`gewählt: ${own.plane.semanticLabel ?? own.plane.orientation} ${v.w.toFixed(2)}x${v.h.toFixed(2)} m, Neigung gg. Lot ${tilt.toFixed(1)}°`);
    }
    if (h.pressed('b')) { this.selected = null; }
    if (this.selected && this.vis.has(this.selected)) {
      const m = this.vis.get(this.selected)!.group.matrix;
      const n = new THREE.Vector3(0, 1, 0).transformDirection(m);
      const p0 = new THREE.Vector3().setFromMatrixPosition(m);
      const off = Math.abs(n.dot(this.selPoint.clone().sub(p0))) * 1000;
      const ang = (n.angleTo(this.selN0) * 180) / Math.PI;
      this.offsetMax = Math.max(this.offsetMax, off);
      this.normalMax = Math.max(this.normalMax, ang);
    }

    if (performance.now() - this.lastReport > 500) {
      this.lastReport = performance.now();
      app.log.setStatus('Ebenen', `${this.vis.size} (${Object.entries(labels).map(([k, n]) => `${k}:${n}`).join(' ') || '-'}) · Meshes ${f.detectedMeshes?.size ?? 'n/a'}`);
      app.log.setStatus('Strahl', own ? `${(own.t * 100).toFixed(0)} cm` : '-');
      app.log.setStatus('hit-test Δ', Number.isFinite(this.hitDelta) ? `${this.hitDelta.toFixed(1)} mm zum eigenen Schnitt` : '-');
      app.log.setStatus('mesh Δ', Number.isFinite(this.meshDelta) ? `${this.meshDelta.toFixed(0)} mm (Objekte vor der Wand?)` : '-');
      if (this.selected) {
        const dur = ((performance.now() - this.selStart) / 1000).toFixed(0);
        app.log.setStatus('Drift', `Offset max ${this.offsetMax.toFixed(1)} mm, Normale max ${this.normalMax.toFixed(2)}° in ${dur}s, Updates ${this.selChanges}`);
      }
    }
  }
}
