/**
 * Namen der Galerie: `name-1234`. Du tippst oder sprühst 4–8 Zeichen (a–z, 0–9), den Rest (`-` und vier Ziffern) vergibt der Server zufällig.
 * Reine Regeln ohne Browser-Bezug (public/api/index.php prüft dasselbe).
 */
export const BASE_MIN = 4;
export const BASE_MAX = 8;
export const BASE_RE = /^[a-z0-9]{4,8}$/;
export const NAME_RE = /^[a-z0-9]{4,8}-[0-9]{4}$/;

/** Zeichen, die in der Tastatur vorkommen: a–z, dann 0–9. */
export const KEY_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789'.split('');

/** Eingabe säubern: Kleinbuchstaben, nur a–z und 0–9, höchstens 8 Zeichen (Umlaute und ß werden zu ae, oe, ue, ss). */
export function cleanBase(s: string): string {
  const t = s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
  return t.replace(/[^a-z0-9]/g, '').slice(0, BASE_MAX);
}

export const isBase = (s: string): boolean => BASE_RE.test(s);

/** Vollständigen Namen prüfen und normalisieren (`Otto-4821` → `otto-4821`), sonst null. */
export function parseName(s: string): string | null {
  const t = s.trim().toLowerCase();
  return NAME_RE.test(t) ? t : null;
}

/** Anzeige beim Eingeben: `otto` → `otto_ - ????` (noch nötig: Zeichen bis 4 ergänzen). */
export function typing(base: string): string {
  const pad = base.length < BASE_MAX ? '_' : '';
  return `${base}${pad}-????`;
}

/** Wie viele Zeichen fehlen noch bis zum gültigen Namen. */
export const missing = (base: string): number => Math.max(0, BASE_MIN - base.length);
