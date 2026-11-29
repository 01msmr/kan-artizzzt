import * as THREE from 'three';
import type { App, Spike } from '../common/app';
import { Poster } from '../common/poster';
import { Stroke } from '../common/painter';
import { CAPS, computeSpray } from '../common/spray';
import { OneEuroVec3 } from '../common/oneEuro';

/** Referenzfiguren in Poster-Metern (Ursprung = Postermitte). */
type Guide = { kind: 'seg'; a: THREE.Vector2; b: THREE.Vector2 } | { kind: 'circle'; c: THREE.Vector2; r: number };
const S = 0.22; // halbe Quadratseite
const GUIDES: Guide[] = [
  ...[[-S, -S, S, -S], [S, -S, S, S], [S, S, -S, S], [-S, S, -S, -S], [-S, -S, S, S], [-S, S, S, -S]]
    .map(([ax, ay, bx, by]): Guide => ({ kind: 'seg', a: new THREE.Vector2(ax, ay), b: new THREE.Vector2(bx, by) })),
  { kind: 'circle', c: new THREE.Vector2(0, 0), r: 0.3 },
];

function distToGuide(p: THREE.Vector2, g: Guide): number {
  if (g.kind === 'circle') return Math.abs(p.distanceTo(g.c) - g.r);
  const ab = g.b.clone().sub(g.a);
  const t = Math.min(1, Math.max(0, p.clone().sub(g.a).dot(ab) / ab.lengthSq()));
  return p.distanceTo(g.a.clone().addScaledVector(ab, t));
}
const nearest = (p: THREE.Vector2) => GUIDES.reduce((m, g) => Math.min(m, distToGuide(p, g)), Infinity);

// Startwerte aus der Lag-Simulation (src/common/oneEuro.test.ts): bei β=5 beträgt der Nachlauf schon bei 0,1 m/s 8–14 mm,
// für scharfe Kanten brauchen wir β im Bereich 20–50 (Geschwindigkeit in m/s). Mit echten Quest-Daten nachtunen.
/** Desktop/iPad: fester Sprühabstand statt Kameraabstand (siehe S2). */
const DESKTOP_DIST = 0.08;
const DESKTOP_DWELL_FRAMES = 3;

const PRESETS = [
  { name: 'Filter AUS', minCutoff: 0, beta: 0 },
  { name: 'mild (1.5 Hz, β20)', minCutoff: 1.5, beta: 20 },
  { name: 'fein (1.0 Hz, β50)', minCutoff: 1.0, beta: 50 },
  { name: 'stark (0.6 Hz, β20)', minCutoff: 0.6, beta: 20 },
];

class Stats {
  v: number[] = [];
  add(x: number) { this.v.push(x); if (this.v.length > 30000) this.v.shift(); }
  reset() { this.v = []; }
  text(): string {
    if (!this.v.length) return 'n=0';
    const s = [...this.v].sort((a, b) => a - b);
    const mean = s.reduce((a, b) => a + b, 0) / s.length;
    const rms = Math.sqrt(s.reduce((a, b) => a + b * b, 0) / s.length);
    return `n=${s.length} Ø${(mean * 1000).toFixed(1)} rms${(rms * 1000).toFixed(1)} p95 ${(s[Math.floor(s.length * 0.95)] * 1000).toFixed(1)} max ${(s[s.length - 1] * 1000).toFixed(1)} mm`;
  }
}

/**
 * S3: Controller-Präzision. Der Nutzer fährt Quadrat, Diagonalen und Kreis nach (Skinny-Cap, 5–10 cm Abstand).
 * Roh- und gefilterte Abweichung werden parallel gemessen. Grip halten + stillhalten misst den Jitter.
 */
export class S3Precision implements Spike {
  title = 'S3 · Präzision';
  help = [
    'Trigger: sprühen/nachfahren · A: Statistik zurücksetzen · B: Filter-Preset wechseln',
    'Grip halten + Controller ruhig auf ein Ziel richten: misst Jitter (roh vs. gefiltert), beim Loslassen Ergebnis im Log',
    'Skinny-Cap, 5–10 cm Abstand, auch schräg/diagonal testen',
  ];
  private poster!: Poster;
  private cap = CAPS[0];
  private preset = 1; // mild
  private fo = new OneEuroVec3();
  private fd = new OneEuroVec3();
  private raw = new Stats();
  private fil = new Stats();
  private stroke: Stroke | null = null;
  private jitRaw: THREE.Vector2[] = [];
  private jitFil: THREE.Vector2[] = [];
  private jitPos: THREE.Vector3[] = [];
  private lastReport = 0;
  private color = new THREE.Color(0x1e88e5);
  private fOrigin = new THREE.Vector3();
  private fDir = new THREE.Vector3();

  init(app: App): void {
    const W = 1.2, H = 0.8, PX = 2048;
    const c = document.createElement('canvas');
    c.width = PX; c.height = Math.round((PX * H) / W);
    const g = c.getContext('2d')!;
    g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = '#333'; g.lineWidth = 2;
    const m = (x: number, y: number) => [(x / W + 0.5) * c.width, (0.5 - y / H) * c.height];
    for (const gd of GUIDES) {
      g.beginPath();
      if (gd.kind === 'seg') { g.moveTo(...(m(gd.a.x, gd.a.y) as [number, number])); g.lineTo(...(m(gd.b.x, gd.b.y) as [number, number])); }
      else g.arc(...(m(gd.c.x, gd.c.y) as [number, number]), (gd.r / W) * c.width, 0, Math.PI * 2);
      g.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.poster = new Poster(app.renderer, W, H, PX, new THREE.Vector3(0, 1.4, -0.8), tex);
    app.scene.add(this.poster.group);
    this.applyPreset();
    this.poster.painter.setBrush(this.cap.soft * 0.6, this.cap.grain * 0.5);
  }

  private endStroke(): void {
    this.stroke?.end();
    this.stroke = null;
  }

  private applyPreset(): void {
    const p = PRESETS[this.preset];
    this.fo.set(Math.max(p.minCutoff, 1e-3), p.beta);
    this.fd.set(Math.max(p.minCutoff, 1e-3), p.beta);
  }

  update(app: App, dt: number): void {
    const h = app.input.right;
    const t = performance.now() / 1000;
    if (h.pressed('a')) { this.raw.reset(); this.fil.reset(); this.endStroke(); this.poster.painter.clear(); }
    if (h.pressed('b')) { this.preset = (this.preset + 1) % PRESETS.length; this.applyPreset(); app.log.log('Preset:', PRESETS[this.preset].name); }

    // gefilterte Pose (Position + Richtung), bei "AUS" identisch zur Rohpose
    this.fOrigin.copy(h.origin);
    this.fDir.copy(h.dir);
    if (this.preset > 0 && h.valid) {
      this.fOrigin.copy(this.fo.filter(h.origin, t));
      this.fDir.copy(this.fd.filter(h.dir, t)).normalize();
    }

    const hitRaw = h.valid ? this.poster.intersect(h.origin, h.dir) : null;
    const hitFil = h.valid ? this.poster.intersect(this.fOrigin, this.fDir) : null;

    // Malen mit der aktiven (gefilterten) Pose
    if (hitFil && h.trigger > 0.05) {
      const dist = app.renderer.xr.isPresenting ? hitFil.t : DESKTOP_DIST;
      const sp = computeSpray(dist, this.cap, h.trigger, dt);
      const r = Math.max(0.6, sp.radiusM * this.poster.pxPerM);
      this.stroke ??= new Stroke(this.poster.painter, this.color, app.renderer.xr.isPresenting ? 0 : DESKTOP_DWELL_FRAMES);
      this.stroke.extend(hitFil.px.x, hitFil.px.y, r, Math.min(1, sp.flow * 2));
      // Abweichungsstatistik nur, wenn man wirklich nachfährt (< 3 cm von einer Referenzlinie)
      if (hitRaw && hitFil) {
        const dRaw = nearest(hitRaw.local), dFil = nearest(hitFil.local);
        if (dFil < 0.03) { this.raw.add(dRaw); this.fil.add(dFil); }
      }
    } else this.endStroke();
    this.poster.painter.flush();

    // Jitter-Messung (Grip halten)
    if (h.held('squeeze') && hitRaw && hitFil) {
      this.jitRaw.push(hitRaw.local.clone()); this.jitFil.push(hitFil.local.clone()); this.jitPos.push(h.origin.clone());
    }
    if (h.released('squeeze') && this.jitRaw.length > 20) {
      const sd = (a: THREE.Vector2[]) => {
        const m = a.reduce((s, v) => s.add(v), new THREE.Vector2()).multiplyScalar(1 / a.length);
        return Math.sqrt(a.reduce((s, v) => s + v.distanceToSquared(m), 0) / a.length) * 1000;
      };
      const pm = this.jitPos.reduce((s, v) => s.add(v), new THREE.Vector3()).multiplyScalar(1 / this.jitPos.length);
      const psd = Math.sqrt(this.jitPos.reduce((s, v) => s + v.distanceToSquared(pm), 0) / this.jitPos.length) * 1000;
      app.log.log(`ERGEBNIS Jitter n=${this.jitRaw.length} @${hitRaw ? (hitRaw.t * 100).toFixed(0) : '?'}cm: Treffer roh σ=${sd(this.jitRaw).toFixed(2)} mm, gefiltert σ=${sd(this.jitFil).toFixed(2)} mm, Position σ=${psd.toFixed(2)} mm, ${PRESETS[this.preset].name}`);
    }
    if (!h.held('squeeze')) { this.jitRaw = []; this.jitFil = []; this.jitPos = []; }

    const now = performance.now();
    if (now - this.lastReport > 500) {
      this.lastReport = now;
      app.log.setStatus('fps', `${app.perf.fps.toFixed(0)}`);
      app.log.setStatus('Filter', PRESETS[this.preset].name);
      app.log.setStatus('Abstand', hitRaw ? `${(hitRaw.t * 100).toFixed(1)} cm` : '-');
      app.log.setStatus('Abw. roh', this.raw.text());
      app.log.setStatus('Abw. filt', this.fil.text());
    }
  }
}
