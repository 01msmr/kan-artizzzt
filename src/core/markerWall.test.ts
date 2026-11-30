import { describe, expect, it } from 'vitest';
import { clipSegment, DONE_HOLD_S, MarkerWall, type FieldDef } from './markerWall';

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
