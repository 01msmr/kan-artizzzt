import { describe, expect, it } from 'vitest';
import { isPlaceable } from './mrWall';

describe('isPlaceable', () => {
  it('lässt Wände und ungenau beschriftete senkrechte Ebenen zu', () => {
    for (const l of ['wall', 'wall art', 'other', 'unknown', '']) expect(isPlaceable(l, 0.02)).toBe(true);
  });
  it('sperrt Möbel, Öffnungen, Boden und Decke', () => {
    for (const l of ['floor', 'ceiling', 'table', 'couch', 'door frame', 'window frame', 'screen', 'horizontal']) expect(isPlaceable(l, 0.02)).toBe(false);
  });
  it('sperrt waagerechte Ebenen auch mit Label "wall"', () => {
    expect(isPlaceable('wall', 1)).toBe(false);
    expect(isPlaceable('wall', -1)).toBe(false);
  });
});
