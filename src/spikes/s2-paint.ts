import * as THREE from 'three';
import type { App, Spike } from '../common/app';
import { Poster } from '../common/poster';
import { Stroke } from '../common/painter';
import { CAPS, computeSpray } from '../common/spray';

/**
 * S2: Segment-Rendering. Pass-Kriterium (docs/SPIKES.md): Quest 3 hält 72 Hz mit >= 400 Segmenten/Frame
 * auf einem 2048-px-Poster, Linien bleiben bei schnellen Strichen lückenlos.
 */
/** Am Desktop/iPad gibt es keinen Controller im Raum: Ein fester Sprühabstand macht Spotgröße und Deckkraft realistisch. */
const DESKTOP_DIST = 0.15;
const DESKTOP_DWELL_FRAMES = 3; // Zeigerereignisse kommen seltener als Frames

export class S2Paint implements Spike {
  title = 'S2 · Segment-Rendering';
  help = [
    'Trigger: sprühen · B: Cap wechseln · A: Poster löschen',
    'Linker Trigger (Desktop: T): Stresstest an/aus · Rechter Stick hoch/runter: Segmente/Frame ±100',
    'Desktop: Maus = Controller, Tasten A/B/T',
  ];
  private poster!: Poster;
  private cap = 0;
  private stroke: Stroke | null = null;
  private stress = false;
  private segPerFrame = 400;
  private stressSamples: number[] = [];
  private idleSamples: number[] = [];
  private pens: { s: number; a: number; b: number; stroke: Stroke | null }[] = Array.from({ length: 8 }, (_, i) => ({ s: i * 7.3, a: 0.7 + i * 0.13, b: 1.1 + i * 0.07, stroke: null }));
  private color = new THREE.Color(0xe53935);
  private stickLatch = false;
  private lastReport = 0;

  init(app: App): void {
    this.poster = new Poster(app.renderer, 1.6, 1.1, 2048, new THREE.Vector3(0, 1.4, -1.5));
    app.scene.add(this.poster.group);
    app.log.log('Canvas', this.poster.painter.width, 'x', this.poster.painter.height, 'px; GPU-Timer:', this.poster.painter.hasGpuTimer ? 'ja' : 'nein');
  }

  update(app: App, dt: number): void {
    const h = app.input.right;
    const p = this.poster.painter;
    const cap = CAPS[this.cap];
    p.setBrush(cap.soft, cap.grain);

    if (h.pressed('b')) { this.cap = (this.cap + 1) % CAPS.length; this.endStroke(); }
    if (h.pressed('a')) { this.endStroke(); p.clear(); }
    if (app.input.left.pressed('trigger')) this.toggleStress(app);
    if (Math.abs(h.stickY) > 0.7) {
      if (!this.stickLatch) { this.segPerFrame = Math.max(100, Math.min(3000, this.segPerFrame - Math.sign(h.stickY) * 100)); this.stickLatch = true; }
    } else this.stickLatch = false;

    // --- echtes Malen ---
    const hit = h.valid && h.trigger > 0.05 ? this.poster.intersect(h.origin, h.dir) : null;
    if (hit) {
      const dist = app.renderer.xr.isPresenting ? hit.t : DESKTOP_DIST;
      const sp = computeSpray(dist, cap, h.trigger, dt);
      const r = Math.max(0.6, sp.radiusM * this.poster.pxPerM);
      this.stroke ??= new Stroke(p, this.color, app.renderer.xr.isPresenting ? 0 : DESKTOP_DWELL_FRAMES);
      this.stroke.extend(hit.px.x, hit.px.y, r, sp.flow);
      app.input.pulse(h, 0.15 + 0.35 * h.trigger, 30);
    } else this.endStroke();

    // --- Stresstest ---
    if (this.stress) this.runStress(dt);
    p.flush();

    (this.stress ? this.stressSamples : this.idleSamples).push(app.perf.ms);
    if (this.stressSamples.length > 600) this.stressSamples.shift();
    if (this.idleSamples.length > 600) this.idleSamples.shift();

    const now = performance.now();
    if (now - this.lastReport > 500) {
      this.lastReport = now;
      app.log.setStatus('fps', `${app.perf.fps.toFixed(0)} (${app.perf.ms.toFixed(1)} ms) · Refresh ${(app.session as any)?.frameRate ?? '-'} Hz`);
      app.log.setStatus('Cap', `${cap.name} · Stress ${this.stress ? 'AN' : 'aus'} · ${this.segPerFrame} Seg/Frame`);
      app.log.setStatus('GPU', p.hasGpuTimer ? `${p.gpuMs.toFixed(2)} ms/Flush (${p.segmentsLastFlush} Seg)` : `kein Timer (${p.segmentsLastFlush} Seg)`);
    }
  }

  private endStroke(): void {
    this.stroke?.end();
    this.stroke = null;
  }

  private toggleStress(app: App): void {
    this.stress = !this.stress;
    if (this.stress) { this.stressSamples = []; return; }
    const stat = (a: number[]) => {
      if (!a.length) return 'n/a';
      const s = [...a].sort((x, y) => x - y);
      return `avg ${(a.reduce((x, y) => x + y, 0) / a.length).toFixed(1)} ms, p95 ${s[Math.floor(s.length * 0.95)].toFixed(1)} ms, max ${s[s.length - 1].toFixed(1)} ms`;
    };
    app.log.log(`ERGEBNIS S2 @${this.segPerFrame} Seg/Frame: Stress ${stat(this.stressSamples)} | ohne Stress ${stat(this.idleSamples)}`);
  }

  private runStress(dt: number): void {
    const p = this.poster.painter;
    const per = Math.ceil(this.segPerFrame / this.pens.length);
    const W = p.width, H = p.height;
    const ds = Math.max(dt, 0.005) / per * 6; // schnelle Striche: viele Teilschritte pro Frame
    for (const pen of this.pens) {
      for (let i = 0; i < per; i++) {
        pen.s += ds;
        const nx = (0.5 + 0.45 * Math.sin(pen.a * pen.s)) * W;
        const ny = (0.5 + 0.45 * Math.sin(pen.b * pen.s + 1.3)) * H;
        const r = 1.5 + 4 * (0.5 + 0.5 * Math.sin(pen.s * 0.7));
        pen.stroke ??= new Stroke(p, this.color);
        pen.stroke.extend(nx, ny, r, 0.12);
      }
    }
  }
}
