import { describe, expect, it } from 'vitest';
import { MarkerWall } from './markerWall';
import { applyKey, KEY_IDS, nameKeyFields, KEY_SIZE, KEY_PITCH } from './nameKeys';

describe('Namens-Tastatur', () => {
  it('hat 36 Zeichen plus Löschen und OK in QWERTZ-Reihen, alle Ids eindeutig', () => {
    expect(KEY_IDS.length).toBe(38);
    expect(new Set(KEY_IDS).size).toBe(38);
    expect(KEY_IDS.slice(10, 20).join('')).toBe('qwertzuiop');
  });
  it('Tasten überlappen sich nicht und liegen über den Feldern', () => {
    const f = nameKeyFields();
    for (const a of f) {
      expect(a.y - a.size / 2).toBeGreaterThan(0.06);
      for (const b of f) if (a !== b) expect(Math.abs(a.x - b.x) >= KEY_SIZE || Math.abs(a.y - b.y) >= KEY_SIZE).toBe(true);
    }
    expect(KEY_PITCH).toBeGreaterThan(KEY_SIZE);
  });
  it('tippt bis 8 Zeichen, löscht, und OK erst ab 4', () => {
    let b = '';
    for (const c of 'ott') b = applyKey(b, 'k:' + c).base;
    expect(applyKey(b, 'k:ok').submit).toBe(false);
    b = applyKey(b, 'k:o').base;
    expect(b).toBe('otto');
    expect(applyKey(b, 'k:ok')).toEqual({ base: 'otto', submit: true });
    for (const c of '12345') b = applyKey(b, 'k:' + c).base;
    expect(b).toBe('otto1234');
    expect(applyKey(b, 'k:bs').base).toBe('otto123');
    expect(applyKey('', 'k:bs').base).toBe('');
  });
  it('Taste löst durch Antippen aus, nicht durch Ausmalen, und leuchtet nur kurz', () => {
    const wall = new MarkerWall(nameKeyFields());
    const q = wall.field('k:q')!.def;
    expect(wall.stroke([q.x - 0.02, q.y], [q.x + 0.02, q.y], 0.005)).toEqual([]);
    expect(wall.field('k:q')!.coverage).toBe(0);
    expect(wall.press([q.x, q.y])?.def.id).toBe('k:q');
    expect(wall.press([q.x, q.y])).toBeNull();
    wall.tick(0.2);
    expect(wall.press([q.x, q.y])?.def.id).toBe('k:q');
    expect(wall.press([5, 5])).toBeNull();
  });
});
