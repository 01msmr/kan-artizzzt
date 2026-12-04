/**
 * Namens-Tastatur an der Marker-Wand: Jede Taste ist ein kleines Marker-Feld (ausfüllen = tippen).
 * Reine Logik und Layout, ohne Engine. Der Name besteht aus 4–8 Zeichen (a–z, 0–9), den Rest vergibt der Server.
 */
import type { FieldDef } from './markerWall';
import { BASE_MAX, BASE_MIN, KEY_CHARS } from '../poster/cloudName';

export const KEY_PREFIX = 'k:';
export const KEY_COLS = 10;
export const KEY_PITCH = 0.05;
export const KEY_SIZE = 0.045;
/** Mitte der obersten Tastenreihe (Wandkoordinaten). */
export const KEY_TOP_Y = 0.3;
/** Anteil der Füllung, ab dem eine Taste auslöst (Marker ist 1 cm breit, Taste 4,5 cm: ein Wisch löst nicht aus). */
export const KEY_THRESHOLD = 0.45;
/** Mitte und Maße der Anzeige über den Tasten. */
export const NAME_DISPLAY = { x: 0, y: 0.375, w: KEY_COLS * KEY_PITCH, h: 0.05 };

export const KEY_LABELS: Record<string, string> = { bs: '⌫', ok: 'OK' };

/** Tasten in Reihenfolge: a–z, 0–9, Löschen, OK. */
export const KEY_IDS: string[] = [...KEY_CHARS, 'bs', 'ok'];

export function nameKeyFields(): FieldDef[] {
  return KEY_IDS.map((k, i) => {
    const col = i % KEY_COLS, row = Math.floor(i / KEY_COLS);
    return {
      id: KEY_PREFIX + k, label: KEY_LABELS[k] ?? k,
      x: (col - (KEY_COLS - 1) / 2) * KEY_PITCH, y: KEY_TOP_Y - row * KEY_PITCH,
      size: KEY_SIZE, threshold: k === 'ok' ? 0.7 : KEY_THRESHOLD,
    };
  });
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
