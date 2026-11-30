import { describe, expect, it } from 'vitest';
import { clipSegment, DONE_HOLD_S, MarkerWall, type FieldDef, type ScaleDef } from './markerWall';

const def = (id: string, x: number, th: number): FieldDef => ({ id, label: id, x, y: 0, size: 0.07, threshold: th });
const R = 0.005;   // 10-mm-Marker

/** Zickzack-Füllung eines Feldes (Mitte x,0) mit Strichabstand ~ Markerbreite. */
function fill(w: MarkerWall, x: number, rows = 8, step = 0.008): string[] {
  const fired: string[] = [];
  const h = 0.035;
  for (let r = 0; r < rows; r++) {
    const y = -h + R + r * step, from = r % 2 ? h : -h, to = -from;
    fired.push(...w.stroke([x + from, y], [x + to, y], R));
  }
  return fired;
}

describe('MarkerWall', () => {
  it('Füllung erreicht die Schwelle erst nach genug Fläche, Auslösen genau einmal', () => {
    const w = new MarkerWall([def('save', 0, 0.8)]);
    expect(w.stroke([-0.03, 0], [0.03, 0], R)).toEqual([]);
    const f = w.field('save')!;
    expect(f.coverage).toBeGreaterThan(0.05);
    expect(f.coverage).toBeLessThan(0.3);
    const fired = fill(w, 0);
    expect(fired).toEqual(['save']);
    expect(f.done).toBe(true);
    expect(f.coverage).toBeGreaterThanOrEqual(0.8);
  });

  it('niedrige Schwelle löst früher aus als hohe', () => {
    const w = new MarkerWall([def('undo', -0.2, 0.4), def('save', 0.2, 0.8)]);
    const used = (x: number) => { let n = 0; const h = 0.035; for (let r = 0; r < 8; r++) { n++; const y = -h + R + r * 0.008; if (w.stroke(r % 2 ? [x + h, y] : [x - h, y], r % 2 ? [x - h, y] : [x + h, y], R).length) return n; } return n; };
    expect(used(-0.2)).toBeLessThan(used(0.2));
  });

  it('Striche außerhalb von Feldern machen nichts, Strich über zwei Felder zählt je Teilstück', () => {
    const w = new MarkerWall([def('a', 0, 0.8), def('b', 0.1, 0.8)]);
    expect(w.stroke([0.5, 0.5], [0.6, 0.5], R)).toEqual([]);
    w.stroke([-0.05, 0], [0.15, 0], R);
    expect(w.field('a')!.coverage).toBeGreaterThan(0.05);
    expect(w.field('b')!.coverage).toBeGreaterThan(0.05);
    expect(w.field('a')!.ink[0].b[0]).toBeCloseTo(0.035, 6);        // am Feldrand abgeschnitten
  });

  it('nach dem Auslösen bleibt das Feld kurz stehen, dann verblasst es und ist wieder frei', () => {
    const w = new MarkerWall([def('x', 0, 0.4)]);
    fill(w, 0);
    const f = w.field('x')!;
    expect(f.done).toBe(true);
    expect(w.stroke([-0.03, 0], [0.03, 0], R)).toEqual([]);           // erledigt: keine Doppelauslösung
    w.tick(DONE_HOLD_S - 0.1); expect(f.done).toBe(true);
    w.tick(0.2);
    expect(f.done).toBe(false); expect(f.coverage).toBe(0); expect(f.ink).toHaveLength(0);
    expect(fill(w, 0)).toEqual(['x']);                                // wieder auslösbar
  });

  it('Strich ohne Länge und Wiederholen derselben Stelle ändern nichts mehr', () => {
    const w = new MarkerWall([def('a', 0, 0.8)]);
    w.stroke([0, 0], [0, 0], R);
    const c = w.field('a')!.coverage, n = w.field('a')!.ink.length;
    w.stroke([0, 0], [0, 0], R);
    expect(w.field('a')!.coverage).toBe(c); expect(w.field('a')!.ink.length).toBe(n);
  });

  it('clipSegment', () => {
    expect(clipSegment([-1, 0], [1, 0], 0.5)).toEqual([[-0.5, 0], [0.5, 0]]);
    expect(clipSegment([-1, 2], [1, 2], 0.5)).toBeNull();
    expect(clipSegment([0.1, 0.1], [0.2, 0.2], 0.5)).toEqual([[0.1, 0.1], [0.2, 0.2]]);
  });
});

describe('Skalen', () => {
  const vol: ScaleDef = { id: 'volume', label: 'Ton', x: 0, y: -0.2, w: 0.3, h: 0.06, labels: Array.from({ length: 11 }, (_, i) => `${i * 10} %`) };
  const sc3: ScaleDef = { id: 'mode', label: 'Verbrauch', x: 0, y: -0.3, w: 0.3, h: 0.06, labels: ['Spaß', 'Real', 'Test'] };

  it('Stufe folgt der x-Position, begrenzt an den Enden', () => {
    const w = new MarkerWall([], [vol, sc3]);
    const s = w.scale('volume')!;
    expect(s.stepAt(-0.15)).toBe(0); expect(s.stepAt(0.15)).toBe(10); expect(s.stepAt(0)).toBe(5);
    expect(s.stepAt(-1)).toBe(0); expect(s.stepAt(1)).toBe(10);
    expect(w.scale('mode')!.stepAt(0.01)).toBe(1);
  });

  it('Ziehen setzt den Wert erst beim Absetzen fest; Änderungen werden einmal gemeldet', () => {
    const w = new MarkerWall([], [vol]);
    expect(w.touch([-0.14, -0.2])).toEqual({ id: 'volume', value: 0 });
    expect(w.touch([-0.145, -0.2])).toBeNull();                     // gleiche Stufe
    expect(w.touch([0.15, -0.2])).toEqual({ id: 'volume', value: 10 });
    expect(w.scale('volume')!.value).toBe(0);                        // noch nicht übernommen
    expect(w.scale('volume')!.shown).toBe(10);
    expect(w.release()).toEqual({ id: 'volume', value: 10 });
    expect(w.scale('volume')!.value).toBe(10);
    expect(w.scale('volume')!.pending).toBeNull();
    expect(w.release()).toBeNull();
  });

  it('Strich bleibt an der Skala, auch wenn er etwas danebenliegt; weit weg wird ignoriert', () => {
    const w = new MarkerWall([], [vol]);
    w.touch([-0.1, -0.2]);
    expect(w.touch([0.1, -0.2 + 0.05])).not.toBeNull();              // 5 cm daneben, innerhalb der Toleranz
    expect(w.touch([-0.1, -0.2 + 0.2])).toBeNull();                  // 20 cm weg: ignorieren
    expect(w.scale('volume')!.shown).toBe(8);
  });

  it('Strich, der außerhalb beginnt, erfasst keine Skala; zurück auf den alten Wert gezogen meldet nichts', () => {
    const w = new MarkerWall([], [vol]);
    expect(w.touch([0, 0.5])).toBeNull();
    expect(w.activeScale).toBeNull();
    w.setValue('volume', 7);
    w.touch([0.09, -0.2]);                                           // Stufe 8
    w.touch([0.06, -0.2]);                                           // Stufe 7 = alter Wert
    expect(w.release()).toBeNull();
  });

  it('setValue überschreibt nicht während des Ziehens', () => {
    const w = new MarkerWall([], [vol]);
    w.touch([0.15, -0.2]);
    w.setValue('volume', 2);
    expect(w.scale('volume')!.value).toBe(0);
    w.release();
    w.setValue('volume', 2);
    expect(w.scale('volume')!.value).toBe(2);
  });
});
