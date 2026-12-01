import { describe, expect, it } from 'vitest';
import palette from '../data/palette.json';
import { WallShelf } from './shelf';
import { CanState } from './cans';

const colorIds = palette.map((p) => p.id);

describe('WallShelf', () => {
  it('hat 12 Dosen-Slots (je Farbe) und einen Slot pro Cap, alle Dosen voll', () => {
    const s = new WallShelf({ colorIds });
    expect(s.canSlots).toHaveLength(12);
    expect(s.capSlots).toHaveLength(5);
    expect(s.canSlots.every((x) => x.can && x.can.fraction === 1)).toBe(true);
  });
  it('Slots stehen in zwei Reihen ohne Überlappung', () => {
    const s = new WallShelf({ colorIds });
    const ys = new Set(s.canSlots.map((x) => x.pos[1]));
    expect(ys.size).toBe(2);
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
  it('Zurückstellen in einen bereits mit frischer Dose aufgefüllten Slot: die angebrochene Dose ersetzt die frische', () => {
    const s = new WallShelf({ colorIds, respawnSec: 1 });
    const can = s.takeCan('can-green')!;
    s.tick(2);
    expect(s.slot('can-green').can).not.toBe(can);
    expect(s.returnCan(can, s.slot('can-green').pos)).toEqual({ kind: 'slot', slotId: 'can-green' });
    expect(s.slot('can-green').can).toBe(can);
  });
  it('Slot mit angebrochener Dose ist belegt: zweite Rückgabe wird abgelehnt', () => {
    const s = new WallShelf({ colorIds, respawnSec: 1 });
    const a = s.takeCan('can-green')!;
    s.tick(2);
    const b = s.takeCan('can-green')!;                          // die frische Dose, jetzt auch angebrochen
    expect(s.returnCan(a, s.slot('can-green').pos).kind).toBe('slot');
    expect(s.returnCan(b, s.slot('can-green').pos)).toEqual({ kind: 'rejected' });
  });
  it('Knappheit: Ersatz durch eine zurückgestellte Dose gibt die frische in den Vorrat zurück', () => {
    const s = new WallShelf({ colorIds, replenish: false, stockPerColor: 2, respawnSec: 1 });
    const can = s.takeCan('can-green')!;
    s.tick(2);
    expect(s.remainingStock('green')).toBe(1);               // frische im Slot, Vorrat leer
    s.returnCan(can, s.slot('can-green').pos);
    expect(s.remainingStock('green')).toBe(2);               // zurückgestellte im Slot, frische im Vorrat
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
    s.takeCan('can-red'); s.tick(1);
    expect(s.slot('can-red').can).not.toBeNull();
    expect(s.remainingStock('red')).toBe(1);
    s.takeCan('can-red'); s.tick(5);
    expect(s.slot('can-red').can).toBeNull();
    expect(s.remainingStock('red')).toBe(0);
  });

  it('Schutzkappe: nur vor der ersten Verwendung; eine genommene Dose bleibt geöffnet, auch zurückgestellt; Nachschub ist wieder zu', () => {
    const shelf = new WallShelf({ colorIds: palette.map((p) => p.id), replenish: true, respawnSec: 1 });
    const slot = shelf.canSlots[0];
    expect(slot.can!.opened).toBe(false);
    const can = shelf.takeCan(slot.id)!;
    expect(can.opened).toBe(true);
    shelf.tick(1.1);
    expect(slot.can).not.toBeNull();
    expect(slot.can!.opened).toBe(false);                          // neue Dose: Kappe drauf
    expect(slot.can).not.toBe(can);
    const other = shelf.takeCan(slot.id)!; void other;
    shelf.returnCan(can, slot.pos);                                // die alte (geöffnete) Dose zurückstellen
    expect(shelf.slot(slot.id).can).toBe(can);
    expect(shelf.slot(slot.id).can!.opened).toBe(true);
  });
});
