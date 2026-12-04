import { describe, expect, it } from 'vitest';
import palette from '../data/palette.json';
import { WallShelf } from './shelf';
import { CanState } from './cans';

const colorIds = palette.map((p) => p.id);

describe('WallShelf', () => {
  it('hat 18 Dosen-Slots (je Farbe) und einen Slot pro Cap, alle Dosen voll', () => {
    const s = new WallShelf({ colorIds });
    expect(s.canSlots).toHaveLength(18);
    expect(s.capSlots).toHaveLength(5);
    expect(s.canSlots.every((x) => x.can && x.can.fraction === 1)).toBe(true);
  });
  it('Slots stehen in drei Reihen zu je sechs ohne Überlappung, die unterste Reihe bleibt über den Köpfen', () => {
    const s = new WallShelf({ colorIds });
    const ys = new Set(s.canSlots.map((x) => x.pos[1]));
    expect(ys.size).toBe(3);
    expect(Math.min(...ys)).toBeCloseTo(0.34, 9);
    expect(Math.max(...ys)).toBeCloseTo(0.9, 9);
    expect(Math.max(...new WallShelf({ colorIds: colorIds.slice(0, 12) }).canSlots.map((x) => x.pos[1]))).toBeCloseTo(0.62, 9);     // 12 Farben: wie bisher zwei Reihen
    for (const a of s.canSlots) for (const b of s.canSlots) if (a !== b) {
      expect(Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1])).toBeGreaterThan(0.08);
    }
  });
  it('Nehmen leert den Slot, Nachschub kommt nach respawnSec (Standard-Modus)', () => {
    const s = new WallShelf({ colorIds, respawnSec: 2 });
    const can = s.takeCan('can-red')!;
    expect(can.colorId).toBe('red');
    expect(s.slot('can-red').can).toBeNull();
    expect(s.takeCan('can-red')).toBeNull();
    can.volumeMl = 0;                                              // Nachschub erst, wenn die genommene Dose leer ist
    s.tick(1); expect(s.slot('can-red').can).toBeNull();
    s.tick(1.1); expect(s.slot('can-red').can).not.toBeNull();
    expect(s.slot('can-red').can).not.toBe(can);
  });
  it('Zurückstellen in den freien Slot (vor dem Nachschub) nimmt die angebrochene Dose auf', () => {
    const s = new WallShelf({ colorIds });
    const can = s.takeCan('can-blue')!;
    can.spray(1, 30);
    const pos = s.slot('can-blue').pos;
    expect(s.returnCan(can, [pos[0] + 0.02, pos[1], pos[2]])).toEqual({ kind: 'slot', slotId: 'can-blue' });
    s.tick(10);
    expect(s.slot('can-blue').can).toBe(can); // kein zweiter Respawn
  });
  it('Zurückstellen nur in Slot der eigenen Farbe und in Reichweite', () => {
    const s = new WallShelf({ colorIds });
    const can = s.takeCan('can-blue')!;
    expect(s.returnCan(can, [5, 5, 5])).toEqual({ kind: 'rejected' });
    const red = s.slot('can-red').pos;
    expect(s.returnCan(can, red)).toEqual({ kind: 'rejected' });
  });
  it('Keine neue Dose, solange die genommene noch nicht leer ist; zurückgestellt: derselbe Platz, kein Doppel', () => {
    const s = new WallShelf({ colorIds, respawnSec: 1 });
    const can = s.takeCan('can-green')!;
    s.tick(10);
    expect(s.slot('can-green').can).toBeNull();                   // Dose ist unterwegs, nicht leer: Platz bleibt frei
    expect(s.returnCan(can, s.slot('can-green').pos)).toEqual({ kind: 'slot', slotId: 'can-green' });
    expect(s.slot('can-green').can).toBe(can);
    s.tick(10);
    expect(s.slot('can-green').can).toBe(can);
  });
  it('Neue Dose erscheint, sobald die genommene leer ist (nach respawnSec)', () => {
    const s = new WallShelf({ colorIds, respawnSec: 1 });
    const can = s.takeCan('can-green')!;
    s.tick(5);
    expect(s.slot('can-green').can).toBeNull();
    can.volumeMl = 0;
    s.tick(0.5); expect(s.slot('can-green').can).toBeNull();
    s.tick(1);   expect(s.slot('can-green').can).not.toBeNull();
  });
  it('Im Eimer entsorgt (auch nicht leer): der Platz füllt sich wieder', () => {
    const s = new WallShelf({ colorIds, respawnSec: 1 });
    const can = s.takeCan('can-green')!;
    expect(s.returnCan(can, s.binPos)).toEqual({ kind: 'bin' });
    s.tick(2);
    expect(s.slot('can-green').can).not.toBeNull();
  });
  it('Eimer: im Eimer-Bereich landet jede Dose dort, leere Dosen sonst nirgends', () => {
    const s = new WallShelf({ colorIds });
    expect(s.returnCan(new CanState('red', 'fat', 0), s.binPos)).toEqual({ kind: 'bin' });
    expect(s.returnCan(new CanState('red'), [s.binPos[0] + 0.1, s.binPos[1], s.binPos[2]])).toEqual({ kind: 'bin' });
    const empty = new CanState('red', 'fat', 0);
    expect(s.returnCan(empty, s.slot('can-red').pos)).toEqual({ kind: 'rejected' }); // leere Dose nicht ins Regal
    expect(s.returnCan(empty, [3, 3, 3])).toEqual({ kind: 'rejected' });
  });
  it('Knappheits-Modus: begrenzter Vorrat, danach bleibt der Slot leer', () => {
    const s = new WallShelf({ colorIds, replenish: false, stockPerColor: 2, respawnSec: 0.5 });
    expect(s.remainingStock('red')).toBe(2);
    const c1 = s.takeCan('can-red')!; c1.volumeMl = 0; s.tick(1);
    expect(s.slot('can-red').can).not.toBeNull();
    expect(s.remainingStock('red')).toBe(1);
    const c2 = s.takeCan('can-red')!; c2.volumeMl = 0; s.tick(5);
    expect(s.slot('can-red').can).toBeNull();
    expect(s.remainingStock('red')).toBe(0);
  });

  it('Schutzkappe: nur vor der ersten Verwendung; eine genommene Dose bleibt geöffnet, auch zurückgestellt; Nachschub ist wieder zu', () => {
    const shelf = new WallShelf({ colorIds: palette.map((p) => p.id), replenish: true, respawnSec: 1 });
    const slot = shelf.canSlots[0];
    expect(slot.can!.opened).toBe(false);
    const can = shelf.takeCan(slot.id)!;
    expect(can.opened).toBe(true);
    can.volumeMl = 0;                                              // leer: neue Dose erscheint
    shelf.tick(1.1);
    expect(slot.can).not.toBeNull();
    expect(slot.can!.opened).toBe(false);                          // neue Dose: Kappe drauf
    expect(slot.can).not.toBe(can);
    const fresh = slot.can!;
    expect(shelf.takeCan(slot.id)).toBe(fresh);
    fresh.opened = true;
    shelf.returnCan(fresh, slot.pos);                              // eine geöffnete Dose zurückstellen
    expect(shelf.slot(slot.id).can).toBe(fresh);
    expect(shelf.slot(slot.id).can!.opened).toBe(true);
  });
});
