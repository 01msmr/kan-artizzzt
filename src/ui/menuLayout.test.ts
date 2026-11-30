import { describe, expect, it } from 'vitest';
import { gazeAt, hitTest, layoutMenu, panelHit, type PanelPose } from './menuLayout';
import { activate, type MenuItem } from './menuModel';

const btn = (id: string, enabled = true, log: string[] = []): MenuItem => ({ id, kind: 'button', label: id, enabled, onPress: () => log.push(id) });
const items: MenuItem[] = [
  btn('save'), btn('new'), btn('undo'), btn('redo'), btn('clear'),
  { id: 'aspect', kind: 'cycle', label: 'Verhältnis', value: 'frei', onPress: () => {} },
  { id: 'sound', kind: 'toggle', label: 'Ton', value: true, onPress: () => {} },
  { id: 'vol', kind: 'stepper', label: 'Lautstärke', value: '70 %', onMinus: () => {}, onPlus: () => {} },
];

describe('layoutMenu', () => {
  const W = 1024, H = 768;
  const cells = layoutMenu(items, W, H);
  const overlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  it('alle Einträge liegen im Panel, unter dem Kopfbereich und überlappen sich nicht', () => {
    expect(cells).toHaveLength(items.length);
    for (const c of cells) {
      expect(c.rect.x).toBeGreaterThanOrEqual(0); expect(c.rect.x + c.rect.w).toBeLessThanOrEqual(W);
      expect(c.rect.y).toBeGreaterThanOrEqual(84); expect(c.rect.y + c.rect.h).toBeLessThanOrEqual(H);
    }
    for (let i = 0; i < cells.length; i++) for (let j = i + 1; j < cells.length; j++) expect(overlap(cells[i].rect, cells[j].rect), `${cells[i].id} / ${cells[j].id}`).toBe(false);
  });
  it('Zeilenhöhe begrenzt, Bedienflächen groß genug für den Strahl (≥ 60 px ≈ 1,8 cm)', () => {
    for (const c of cells) { expect(c.rect.h).toBeLessThanOrEqual(120); expect(c.rect.h).toBeGreaterThanOrEqual(60); expect(c.rect.w).toBeGreaterThanOrEqual(200); }
  });
  it('Reihenfolge: zeilenweise, zwei Spalten', () => {
    expect(cells[0].rect.x).toBeLessThan(cells[1].rect.x);
    expect(cells[2].rect.y).toBeGreaterThan(cells[0].rect.y);
    expect(cells[2].rect.x).toBe(cells[0].rect.x);
  });
  it('Stepper hat − und + innerhalb seiner Zelle, getrennt durch die Mitte', () => {
    const s = cells.find((c) => c.id === 'vol')!;
    expect(s.minus && s.plus).toBeTruthy();
    expect(s.minus!.x).toBeGreaterThanOrEqual(s.rect.x); expect(s.plus!.x + s.plus!.w).toBeLessThanOrEqual(s.rect.x + s.rect.w + 1e-9);
    expect(s.minus!.x + s.minus!.w).toBeLessThan(s.plus!.x);
  });
  it('wenige Einträge: eine Spalte-Zeile, viele: Zeilen schrumpfen, bleiben im Panel', () => {
    const many = layoutMenu(Array.from({ length: 16 }, (_, i) => btn('b' + i)), W, H);
    for (const c of many) expect(c.rect.y + c.rect.h).toBeLessThanOrEqual(H);
    expect(layoutMenu([btn('only')], W, H)).toHaveLength(1);
  });
});

describe('hitTest / activate', () => {
  const cells = layoutMenu(items, 1024, 768);
  const center = (id: string) => { const r = cells.find((c) => c.id === id)!.rect; return [r.x + r.w / 2, r.y + r.h / 2] as const; };
  it('trifft den Eintrag unter dem Punkt, daneben nichts', () => {
    for (const it of items) expect(hitTest(cells, ...center(it.id))?.id).toBe(it.id);
    expect(hitTest(cells, 2, 2)).toBeNull();                 // Kopfbereich
    expect(hitTest(cells, 1020, 760)).toBeNull();
  });
  it('Stepper: − links, + rechts, Mitte = nur Anzeige', () => {
    const s = cells.find((c) => c.id === 'vol')!;
    expect(hitTest(cells, s.minus!.x + 5, s.minus!.y + 5)).toEqual({ id: 'vol', part: 'minus' });
    expect(hitTest(cells, s.plus!.x + 5, s.plus!.y + 5)).toEqual({ id: 'vol', part: 'plus' });
    expect(hitTest(cells, ...center('vol'))?.part).toBe('main');
  });
  it('activate: Button, deaktivierter Button, Stepper-Teile', () => {
    const log: string[] = [];
    expect(activate(btn('x', true, log))).toBe(true); expect(log).toEqual(['x']);
    expect(activate(btn('y', false, log))).toBe(false); expect(log).toEqual(['x']);
    const calls: string[] = [];
    const st: MenuItem = { id: 's', kind: 'stepper', label: 's', value: '1', onMinus: () => calls.push('-'), onPlus: () => calls.push('+') };
    expect(activate(st, 'minus')).toBe(true); expect(activate(st, 'plus')).toBe(true); expect(activate(st, 'main')).toBe(false);
    expect(calls).toEqual(['-', '+']);
    const t: MenuItem = { id: 't', kind: 'toggle', label: 't', value: false, onPress: () => calls.push('t') };
    expect(activate(t)).toBe(true); expect(calls.at(-1)).toBe('t');
  });
});

describe('panelHit (Strahl ↔ Panel)', () => {
  // Panel 0,30 x 0,225 m bei (0, 1, -0.5), zeigt zum Nutzer (+z)
  const p: PanelPose = { center: [0, 1, -0.5], right: [1, 0, 0], up: [0, 1, 0], normal: [0, 0, 1], w: 0.3, h: 0.225 };
  it('Mitte → (0,5; 0,5), links oben → (0, 0), rechts unten → (1, 1): v zählt von oben', () => {
    const c = panelHit([0, 1, 0], [0, 0, -1], p)!;
    expect(c.u).toBeCloseTo(0.5); expect(c.v).toBeCloseTo(0.5); expect(c.t).toBeCloseTo(0.5);
    const tl = panelHit([-0.149, 1.1124, 0], [0, 0, -1], p)!; expect(tl.u).toBeLessThan(0.01); expect(tl.v).toBeLessThan(0.01);
    const br = panelHit([0.149, 0.8876, 0], [0, 0, -1], p)!; expect(br.u).toBeGreaterThan(0.99); expect(br.v).toBeGreaterThan(0.99);
  });
  it('außerhalb, von hinten, parallel oder vom Panel weg: kein Treffer', () => {
    expect(panelHit([0.2, 1, 0], [0, 0, -1], p)).toBeNull();
    expect(panelHit([0, 1, -1], [0, 0, 1], p)).toBeNull();               // von hinten
    expect(panelHit([0, 1, 0], [1, 0, 0], p)).toBeNull();
    expect(panelHit([0, 1, 0], [0, 0, 1], p)).toBeNull();
  });
  it('schräger Strahl trifft die richtige Stelle', () => {
    const h = panelHit([0.5, 1, 0.5], [-0.5, 0, -1].map((x) => x / Math.hypot(0.5, 1)) as [number, number, number], p)!;
    expect(h.u).toBeCloseTo(0.5, 5);
  });
});

describe('gazeAt (Blickregel)', () => {
  const pose = (center: [number, number, number], normal: [number, number, number] = [0, 0, 1]): PanelPose => ({ center, right: [1, 0, 0], up: [0, 1, 0], normal, w: 0.3, h: 0.225 });
  const head = { pos: [0, 1.6, 0] as [number, number, number], forward: [0, 0, -1] as [number, number, number] };
  it('Blick geradeaus auf ein Panel in 40 cm, das zum Kopf zeigt: sichtbar', () => {
    expect(gazeAt(head, pose([0, 1.6, -0.4]), false)).toBe(true);
  });
  it('Panel seitlich außerhalb des Blickkegels: unsichtbar, wenn schon sichtbar mit Hysterese noch an', () => {
    const p = pose([-0.3, 1.6, -0.4]);                       // ca. 37° zur Seite
    expect(gazeAt(head, p, false)).toBe(false);
    expect(gazeAt(head, p, true)).toBe(true);
    expect(gazeAt(head, pose([-0.6, 1.6, -0.3]), true)).toBe(false);          // 64°: auch mit Hysterese weg
  });
  it('zu weit weg, Rückseite zum Kopf oder hinter dem Kopf: unsichtbar', () => {
    expect(gazeAt(head, pose([0, 1.6, -1.2]), false)).toBe(false);
    expect(gazeAt(head, pose([0, 1.6, -0.4], [0, 0, -1]), false)).toBe(false);
    expect(gazeAt(head, pose([0, 1.6, 0.4]), false)).toBe(false);
  });
  it('schräg gehaltenes Panel (Normale zum Kopf geneigt) ist sichtbar, fast kantenparallel nicht', () => {
    const tilted = Math.SQRT1_2;
    expect(gazeAt(head, pose([0, 1.5, -0.4], [0, tilted, tilted]), false)).toBe(true);
    expect(gazeAt(head, pose([0, 1.6, -0.4], [1, 0, 0.05]), false)).toBe(false);
  });
});
