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
    let aSlow = 0, aFast = 0;                                                                  // Fläche über mehrere Stellen mitteln (ortsfestes Rauschen macht einzelne Stellen dichter oder dünner)
    for (let i = 0; i < 12; i++) { aSlow += run(base({ flow: 0.3, ax: 500 + 37 * i, bx: 500 + 37 * i })).st.area; aFast += run(base({ flow: 0.3, ax: 500 + 37 * i, bx: 560 + 37 * i })).st.area; }
    expect(aFast / aSlow).toBeGreaterThan(0.9); expect(aFast / aSlow).toBeLessThan(1.1);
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

import { STENCILS, type StencilMask } from '../core/stencils';

describe('Tröpfchen mit Schablone', () => {
  const sten = (id: string) => STENCILS.find((s) => s.id === id)!;
  const pts = (b: DropletBuffer) => Array.from({ length: b.count }, (_, k) => [b.data[k * 3], b.data[k * 3 + 1]] as [number, number]);
  const mkMask = (id: string, zs: number, o: Partial<StencilMask> = {}): StencilMask => ({ def: sten(id), cx: 500, cy: 500, angle: 0, zs, pxPerM: PX, ...o });
  const seg = (masks: StencilMask[], o: Partial<ConeSegmentIn> = {}) => base({ flow: 0.6, masks, ...o });

  it('Außenradius dicht an der Wand: innerhalb der Scheibe kein Tröpfchen, außerhalb weiter welche', () => {
    const mask = mkMask('outer-s', 0.5, { def: { ...sten('outer-s'), radiusM: 0.003 } });   // Radius 3 mm = 3,8 px (Kegelradius ≈ 9 px)
    const free = run(base({ flow: 0.6 })), masked = run(seg([mask]));
    const rpx = 0.003 * PX;
    const inside = pts(masked.b).filter(([x, y]) => Math.hypot(x - 500, y - 500) < rpx - 1.5).length;
    expect(inside).toBe(0);
    expect(masked.b.count).toBeLessThan(free.b.count);
    expect(masked.b.count).toBeGreaterThan(free.b.count * 0.3);
  });

  it('Innenradius: Tröpfchen nur im Loch (und außerhalb der Platte), nicht in der Platte', () => {
    const rM = 0.004;                                              // Loch 4 mm Radius = 5 px, Platte reicht 12 cm weiter
    const mask = mkMask('inner-s', 0.5, { def: { ...sten('inner-s'), radiusM: rM } });
    const { b } = run(seg([mask]));
    const rpx = rM * PX;
    const bad = pts(b).filter(([x, y]) => { const d = Math.hypot(x - 500, y - 500); return d > rpx + 1.5 && d < (rM + 0.12) * PX - 2; }).length;
    expect(bad).toBe(0);
    expect(b.count).toBeGreaterThan(5);
  });

  it('Gerade Kante: nichts unterhalb der Kante, oberhalb unverändert dicht', () => {
    const mask = mkMask('edge', 0.5);
    const free = run(base({ flow: 0.6 })), { b } = run(seg([mask]));
    const below = pts(b).filter(([, y]) => y < 500 - 2).length;
    expect(below).toBe(0);
    const above = (buf: DropletBuffer) => pts(buf).filter(([, y]) => y > 500 + 2).length;
    expect(above(b)).toBeGreaterThan(above(free.b) * 0.85);       // gleiche Menge oberhalb
    expect(above(b)).toBeLessThan(above(free.b) * 1.15);
  });

  it('Abstand zur Wand: dicht an der Wand scharfe Kante, weiter weg breiter weicher Overspray unter die Kante', () => {
    const under = (zs: number) => { // Tröpfchen unter der Kante; die Düse liegt 3 px über der Kante auf der Farbseite
      let n = 0, total = 0;
      for (let seed = 0; seed < 40; seed++) { const { b } = run(seg([mkMask('edge', zs)], { seed, ay: 503, by: 503 })); n += pts(b).filter(([, y]) => y < 500 - 0.5).length; total += b.count; }
      return n / Math.max(total, 1);
    };
    const near = under(1), far = under(40);                        // 0,8 mm vs. 3 cm (Düse 10 cm hoch)
    expect(near).toBeLessThan(0.002);                              // praktisch scharf
    expect(far).toBeGreaterThan(near * 5 + 0.01);                  // deutlich weicher
  });

  it('Kante mit Abstand (ideale Punktquelle): Dichte steigt von unter der Schablone zu daneben allmählich an, an der Wand scharf', () => {
    // Profil quer zur Kante in 1-mm-Schritten relativ zum Spray ohne Schablone (Düse 20 cm hoch, 1 px ≈ 0,78 mm)
    const bins = (masks: StencilMask[]) => {
      const out = new Array(30).fill(0);                               // −15 … +15 mm um die Kante (y = 500)
      for (let seed = 0; seed < 300; seed++) {
        const { b } = run(seg(masks, { seed, poseA: [0, 0, 256], poseB: [0, 0, 256], ay: 506, by: 506, reach: 900 }));
        for (const [, y] of pts(b)) { const i = Math.floor((y - 500) / (PX / 1000) + 15); if (i >= 0 && i < 30) out[i]++; }
      }
      return out;
    };
    const free = bins([]);
    const ratio = (zsMm: number) => bins([mkMask('edge', zsMm * PX / 1000)]).map((v, i) => v / Math.max(free[i], 1));
    const wall = ratio(0), gap = ratio(30);
    expect(wall.slice(0, 13).every((v) => v < 0.03)).toBe(true);        // direkt an der Wand: scharf, nichts unter der Kante
    expect(wall.slice(17).every((v) => v > 0.93)).toBe(true);           // und daneben volle Dichte
    expect(gap[8]).toBeGreaterThan(0.01); expect(gap[8]).toBeLessThan(0.3);   // mit Abstand: Tröpfchen auch unter der Kante (7 mm)
    for (let i = 6; i < 24; i += 3) expect(gap[i + 3]).toBeGreaterThanOrEqual(gap[i] - 0.1);   // steigt allmählich an
    expect(gap[26]).toBeGreaterThan(0.9);                                 // daneben volle Dichte
    expect(gap.slice(6, 22).filter((v) => v > 0.1 && v < 0.9).length).toBeGreaterThanOrEqual(5);   // breiter Übergang (kein Sprung)
  });

  it('Eine entfernte lose Schablone verschmiert die Kante einer fixierten nicht (Streuung nur an der eigenen Kante)', () => {
    const rowsBelow = (masks: StencilMask[]) => {
      let below = 0, all = 0;
      for (let seed = 0; seed < 40; seed++) {
        const { b } = run(seg(masks, { seed, poseA: [0, 0, 256], poseB: [0, 0, 256], ay: 506, by: 506, reach: 900 }));
        for (const [, y] of pts(b)) { all++; if (y < 500 - 2) below++; }
      }
      return below / Math.max(all, 1);
    };
    const pinned = mkMask('edge', 5);                                                       // fixiert: 4 mm über der Wand
    const farLoose = mkMask('edge', 150, { cx: 2000, cy: 2000 });                           // lose in der Luft, weit weg vom Spray
    expect(rowsBelow([pinned, farLoose])).toBeLessThan(rowsBelow([pinned]) * 1.5 + 0.002);   // Kante der fixierten bleibt scharf
  });

  it('Schablone hinter der Düse (höher als die Düse) wirkt nicht; keine Schablone = unverändert', () => {
    const free = run(base({ flow: 0.6 }));
    const behind = run(seg([mkMask('edge', 200)]));               // Düse auf 128 px
    expect(behind.b.count).toBe(free.b.count);
    expect(run(seg([])).b.count).toBe(free.b.count);
  });

  it('Mehrere Schablonen wirken zusammen', () => {
    const a = mkMask('edge', 0.5), b2 = mkMask('edge', 0.5, { angle: Math.PI });   // um 180° gedreht: Platte oberhalb, Spalt dazwischen
    const { b } = run(seg([a, b2]));
    expect(pts(b).filter(([, y]) => Math.abs(y - 500) > 2).length).toBe(0);
  });

  it('Technik v2 (grain ≥ 10) unterscheidet sich von v1: andere Tröpfchen, Fläche bleibt gleich; Sprenkel folgen dem grain', () => {
    const v1 = run(base({ flow: 0.5, grain: 0.6 })), v2 = run(base({ flow: 0.5, grain: 10.6 }));
    expect(Array.from(v1.b.data.slice(0, 30))).not.toEqual(Array.from(v2.b.data.slice(0, 30)));
    let a2 = 0, e2 = 0;                                                                        // gegen die erwartete Fläche, über viele Stellen gemittelt (ortsfestes Rauschen)
    for (let i = 0; i < 80; i++) { const r = run(base({ flow: 0.5, grain: 10.6, ax: 500 + 31 * i, bx: 500 + 31 * i, ay: 500 + 17 * i, by: 500 + 17 * i, seed: i })); a2 += r.st.area; e2 += r.st.expectedArea; }
    expect(a2 / e2).toBeGreaterThan(0.9); expect(a2 / e2).toBeLessThan(1.1);
    const coarse = (grain: number) => { let n = 0; for (let seed = 0; seed < 80; seed++) { const { b } = run(base({ flow: 0.1, grain, seed })); for (let k = 0; k < b.count; k++) if (b.data[k * 3 + 2] > 0.8) n++; } return n; };   // niedriger Fluss: keine vergrößerten Feinteilchen
    const lo = coarse(10 + 0.3), hi = coarse(10 + 2.4); expect(hi).toBeGreaterThan(lo * 3);
    // v3 (grain ≥ 20): eigene Technik, Fläche bleibt gleich, aber feinere Partikel als v2 (mehr Teilchen bei gleicher Fläche)
    const cnt = (grain: number) => { let n = 0; for (let seed = 0; seed < 20; seed++) n += run(base({ flow: 0.1, grain, seed })).b.count; return n; };
    expect(cnt(20.6)).toBeGreaterThan(cnt(10.6) * 1.3);
    // v4 (grain ≥ 30): noch feinere Partikel (mehr Teilchen), gleiche Farbmenge
    const area = (grain: number) => { let a = 0, e = 0; for (let seed = 0; seed < 40; seed++) { const r = run(base({ flow: 0.5, grain, ax: 500 + 31 * seed, bx: 500 + 31 * seed, ay: 500 + 17 * seed, by: 500 + 17 * seed, seed })); a += r.st.area; e += r.st.expectedArea; } return a / e; };
    expect(cnt(30.6)).toBeGreaterThan(cnt(20.6) * 1.3);
    expect(Math.abs(area(30.6) - area(20.6))).toBeLessThan(0.08);                          // Fläche (Farbmenge) bleibt
  });
});
