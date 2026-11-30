import { describe, expect, it } from 'vitest';
import { DEFAULT_DROPLETS, DropletBuffer, generateDroplets, type ConeSegmentIn } from './droplets';

const PX = 1280;                                     // px/m (0,78 mm je Pixel)
const base = (o: Partial<ConeSegmentIn> = {}): ConeSegmentIn => ({
  ax: 500, ay: 500, bx: 500, by: 500, poseA: [0, 0, 128], poseB: [0, 0, 128],      // 10 cm Abstand, senkrecht
  beta: (8 * Math.PI) / 360, reach: 400, flow: 0.4, soft: 0.3, seed: 7, pxPerM: PX, ...o,
});
const run = (s: ConeSegmentIn, cfg = DEFAULT_DROPLETS) => { const b = new DropletBuffer(); const st = generateDroplets(s, cfg, b); return { b, st }; };

describe('Tröpfchen', () => {
  it('deterministisch: gleiche Eingabe, gleiche Tröpfchen; anderer Seed, andere', () => {
    const a = run(base()), b = run(base()), c = run(base({ seed: 8 }));
    expect(a.b.count).toBeGreaterThan(100);
    expect(Array.from(a.b.data.slice(0, a.b.count * 3))).toEqual(Array.from(b.b.data.slice(0, b.b.count * 3)));
    expect(Array.from(c.b.data.slice(0, 30))).not.toEqual(Array.from(a.b.data.slice(0, 30)));
  });

  it('Float32-Rundung der Eingaben ändert nichts (Protokoll speichert Float32)', () => {
    const s = base({ ax: 500.123456789, bx: 503.987654321, poseA: [0.1234567891, 0.0123456789, 128.123456], poseB: [0.12, 0.01, 128.2] });
    const t = { ...s, ax: Math.fround(s.ax), bx: Math.fround(s.bx), poseA: s.poseA.map(Math.fround) as [number, number, number] };
    expect(Array.from(run(s).b.data.slice(0, 60))).toEqual(Array.from(run(t).b.data.slice(0, 60)));
  });

  it('Gesamtfläche entspricht dem Modell (Raumwinkel · Abstand² · Deckung)', () => {
    const { st } = run(base());
    expect(st.area / st.expectedArea).toBeGreaterThan(0.93);
    expect(st.area / st.expectedArea).toBeLessThan(1.07);
  });

  it('Deckung in der Achse: Fläche der Tröpfchen im Kern / Kernfläche ≈ −ln(1 − flow), mit Mittel über viele Segmente', () => {
    const flow = 0.4, rho = -Math.log(1 - flow);
    let area = 0; const R = 3;                                     // Kern: 3 px um die Achse (Kegelradius ≈ 9 px)
    const N = 300;
    for (let i = 0; i < N; i++) {
      const { b } = run(base({ flow, seed: i }));
      for (let k = 0; k < b.count; k++) { const dx = b.data[k * 3] - 500, dy = b.data[k * 3 + 1] - 500; if (dx * dx + dy * dy <= R * R) area += Math.PI * b.data[k * 3 + 2] ** 2; }
    }
    expect(area / N / (Math.PI * R * R) / rho).toBeGreaterThan(0.85);
    expect(area / N / (Math.PI * R * R) / rho).toBeLessThan(1.15);
  });

  it('Der Fleck bleibt im Kegel: senkrecht höchstens h·tanβ, schräg zwischen naher und ferner Kante', () => {
    const beta = (8 * Math.PI) / 360;
    const v = run(base({ beta }));
    let rmax = 0; for (let k = 0; k < v.b.count; k++) rmax = Math.max(rmax, Math.hypot(v.b.data[k * 3] - 500, v.b.data[k * 3 + 1] - 500));
    expect(rmax).toBeLessThanOrEqual(128 * Math.tan(beta) * 1.01);
    expect(rmax).toBeGreaterThan(128 * Math.tan(beta) * 0.85);

    const alpha = (60 * Math.PI) / 180;                              // 30° zur Wand
    const h = 100, s = run(base({ poseA: [Math.sin(alpha), 0, h], poseB: [Math.sin(alpha), 0, h], beta, reach: 800 }));
    const near = h * Math.tan(alpha - beta), far = h * Math.tan(alpha + beta), hit = h * Math.tan(alpha);
    let lo = Infinity, hi = -Infinity;
    for (let k = 0; k < s.b.count; k++) { const x = s.b.data[k * 3] - 500 + hit; lo = Math.min(lo, x); hi = Math.max(hi, x); }
    expect(lo).toBeGreaterThanOrEqual(near - 0.5);
    expect(hi).toBeLessThanOrEqual(far + 0.5);
    expect(lo).toBeLessThan(near + 3); expect(hi).toBeGreaterThan(far - 12);
    // quer zur Neigung bleibt es schmaler als in Neigungsrichtung
    let ymax = 0; for (let k = 0; k < s.b.count; k++) ymax = Math.max(ymax, Math.abs(s.b.data[k * 3 + 1] - 500));
    expect(ymax).toBeLessThan(far - near);
  });

  it('Bewegung verteilt dieselbe Menge auf den Weg: schnell wird dünner (Fläche gleich, Dichte kleiner)', () => {
    const slow = run(base({ flow: 0.3 })), fast = run(base({ flow: 0.3, bx: 560 }));          // 60 px in einem Frame
    expect(fast.st.area / slow.st.area).toBeGreaterThan(0.9); expect(fast.st.area / slow.st.area).toBeLessThan(1.1);
    const inCore = (r: { b: DropletBuffer }, x: number, R = 8) => { let n = 0; for (let k = 0; k < r.b.count; k++) if (Math.hypot(r.b.data[k * 3] - x, r.b.data[k * 3 + 1] - 500) < R) n++; return n; };
    expect(inCore(fast, 530)).toBeLessThan(inCore(slow, 500) * 0.5);
    let xmax = 0; for (let k = 0; k < fast.b.count; k++) xmax = Math.max(xmax, fast.b.data[k * 3]);
    expect(xmax).toBeGreaterThan(560);
  });

  it('Größen: Hauptmenge sub-pixel (Median 0,16 mm = 0,2 px), dazu wenige grobe Spritzer', () => {
    const { b, st } = run(base({ flow: 0.5 }));
    const r = Array.from({ length: b.count }, (_, k) => b.data[k * 3 + 2]).sort((x, y) => x - y);
    expect(r[Math.floor(r.length / 2)]).toBeGreaterThan(0.12); expect(r[Math.floor(r.length / 2)]).toBeLessThan(0.3);
    const coarse = r.filter((x) => x > 0.6);
    expect(coarse.length).toBeGreaterThan(0); expect(coarse.length / r.length).toBeLessThan(0.05);
    const coarseArea = coarse.reduce((a, x) => a + Math.PI * x * x, 0);
    expect(coarseArea / st.area).toBeGreaterThan(0.01); expect(coarseArea / st.area).toBeLessThan(0.12);
  });

  it('Obergrenze: zu viele Tröpfchen → größere, Fläche bleibt erhalten', () => {
    const cfg = { ...DEFAULT_DROPLETS, maxPerSegment: 300 };
    const a = run(base(), cfg), b = run(base());
    expect(a.b.count).toBeLessThanOrEqual(300 + 60);
    expect(a.st.area / b.st.area).toBeGreaterThan(0.85); expect(a.st.area / b.st.area).toBeLessThan(1.15);
  });

  it('flow 0 oder β 0: nichts', () => {
    expect(run(base({ flow: 0 })).b.count).toBe(0);
    expect(run(base({ beta: 0 })).b.count).toBe(0);
  });

  it('Rechenzeit: ein typisches Segment in unter 5 ms (zwei Hände, 72 Hz)', () => {
    const t0 = performance.now();
    for (let i = 0; i < 200; i++) run(base({ seed: i }));
    expect((performance.now() - t0) / 200).toBeLessThan(5);
  });
});
