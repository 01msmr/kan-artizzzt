import { describe, expect, it } from 'vitest';
import { cleanBase, isBase, KEY_CHARS, missing, parseName, typing } from './cloudName';

describe('Galerie-Namen', () => {
  it('Basis: 4–8 Zeichen, a–z und 0–9, alles klein', () => {
    expect(isBase('otto')).toBe(true); expect(isBase('abcdefgh')).toBe(true); expect(isBase('abc')).toBe(false); expect(isBase('abcdefghi')).toBe(false); expect(isBase('Otto')).toBe(false); expect(isBase('ot-to')).toBe(false);
  });
  it('säubern: klein, ohne Sonderzeichen, Umlaute ausgeschrieben, höchstens 8', () => {
    expect(cleanBase(' Otto! ')).toBe('otto'); expect(cleanBase('Müller-Ö')).toBe('muellero'); expect(cleanBase('ABCdef12345')).toBe('abcdef12'); expect(cleanBase('Straße')).toBe('strasse');
  });
  it('vollständiger Name: name-ziffern, sonst null', () => {
    expect(parseName('Otto-4821')).toBe('otto-4821'); expect(parseName(' abcd1234-0007 ')).toBe('abcd1234-0007');
    for (const bad of ['otto', 'otto-482', 'otto-48210', 'ott-4821', 'ottoottoo-4821', 'otto_4821', 'otto-48a1', '../x-4821']) expect(parseName(bad), bad).toBeNull();
  });
  it('Anzeige und fehlende Zeichen', () => {
    expect(typing('ot')).toBe('ot_-????'); expect(typing('abcdefgh')).toBe('abcdefgh-????'); expect(missing('ot')).toBe(2); expect(missing('otto')).toBe(0);
  });
  it('Tastatur: 26 Buchstaben und 10 Ziffern ohne Doppelte', () => {
    expect(KEY_CHARS.length).toBe(36); expect(new Set(KEY_CHARS).size).toBe(36);
  });
});
