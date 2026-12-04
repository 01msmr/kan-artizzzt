/**
 * Namens-Tastatur an der Marker-Wand: Jede Taste ist ein kleines Marker-Feld (ausfüllen = tippen).
 * Reine Logik und Layout, ohne Engine. Der Name besteht aus 4–8 Zeichen (a–z, 0–9), den Rest vergibt der Server.
 */
import type { FieldDef } from './markerWall';
import { BASE_MAX, BASE_MIN, KEY_CHARS } from '../poster/cloudName';

export const KEY_PREFIX = 'k:';
export const KEY_PITCH = 0.05;
export const KEY_SIZE = 0.045;
/** Mitte der obersten Tastenreihe (Wandkoordinaten). */
export const KEY_TOP_Y = 0.3;
/** Anteil der Füllung, ab dem eine Taste auslöst (Marker ist 1 cm breit, Taste 4,5 cm: ein Wisch löst nicht aus). */
export const KEY_THRESHOLD = 0.45;
/** Normale deutsche Tastatur (QWERTZ): Zahlenreihe, drei Buchstabenreihen; ⌫ und OK (Enter) rechts unten. */
export const KEY_ROWS: string[][] = [
  '1234567890'.split(''),
  'qwertzuiop'.split(''),
  'asdfghjkl'.split(''),
  [...'yxcvbnm'.split(''), 'bs', 'ok'],
];
/** Versatz der Reihen nach rechts in Tastenbreiten, wie auf einer echten Tastatur. */
export const ROW_SHIFT = [0, 0.25, 0.5, 0.75];
/** Mitte und Maße der Anzeige über den Tasten. */
export const NAME_DISPLAY = { x: 0, y: 0.375, w: 10.5 * KEY_PITCH, h: 0.05 };

export const KEY_LABELS: Record<string, string> = { bs: '⌫', ok: 'OK' };

/** Alle Tasten in Reihenfolge der Reihen. */
export const KEY_IDS: string[] = KEY_ROWS.flat();

export function nameKeyFields(): FieldDef[] {
  return KEY_ROWS.flatMap((row, r) => row.map((k, c) => ({
    id: KEY_PREFIX + k, label: KEY_LABELS[k] ?? k,
    x: (c + ROW_SHIFT[r] - 4.5 + 0.125) * KEY_PITCH, y: KEY_TOP_Y - r * KEY_PITCH,
    size: KEY_SIZE, threshold: k === 'ok' ? 0.7 : KEY_THRESHOLD,
  })));
}

export const isKeyId = (id: string): boolean => id.startsWith(KEY_PREFIX);

export interface KeyResult {
  base: string;
  /** OK gedrückt und der Name hat genug Zeichen: jetzt anlegen. */
  submit: boolean;
}

/** Eine Taste auf den bisherigen Namensanfang anwenden. */
export function applyKey(base: string, id: string): KeyResult {
  const k = id.startsWith(KEY_PREFIX) ? id.slice(KEY_PREFIX.length) : id;
  if (k === 'bs') return { base: base.slice(0, -1), submit: false };
  if (k === 'ok') return { base, submit: base.length >= BASE_MIN };
  if (KEY_CHARS.includes(k) && base.length < BASE_MAX) return { base: base + k, submit: false };
  return { base, submit: false };
}
