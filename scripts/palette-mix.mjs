#!/usr/bin/env node
/**
 * Farbpalette pflegen: `src/data/palette.json` enthält Grundfarben (nur `hex`) und Mischfarben (`mix` = [[id, Gewicht], ...]).
 * Die Mischung wird im OKLab-Raum gemittelt (wahrnehmungsnah, ergibt keine matschigen Zwischenfarben wie RGB-Mitteln).
 *
 *   node scripts/palette-mix.mjs           prüft: hex jeder Mischfarbe stimmt mit ihrem Rezept überein, alle Farben unterscheidbar
 *   node scripts/palette-mix.mjs --write   schreibt die berechneten hex-Werte der Mischfarben in die Datei
 */
import { readFileSync, writeFileSync } from 'node:fs';

const FILE = new URL('../src/data/palette.json', import.meta.url);
const MIN_DELTA_E = 0.07;           // kleinster erlaubter OKLab-Abstand zwischen zwei Farben

const toLin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const fromLin = (c) => Math.round(255 * Math.min(1, Math.max(0, c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)));
export function hexToOklab(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => toLin(parseInt(hex.slice(i, i + 2), 16)));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
export function oklabToHex([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return '#' + rgb.map((v) => fromLin(v).toString(16).padStart(2, '0')).join('');
}
export function mixHex(parts, byId) {
  const total = parts.reduce((n, [, w]) => n + w, 0);
  const lab = [0, 0, 0];
  for (const [id, w] of parts) { const c = hexToOklab(byId.get(id).hex); for (let i = 0; i < 3; i++) lab[i] += (c[i] * w) / total; }
  return oklabToHex(lab);
}
const dE = (a, b) => Math.hypot(...hexToOklab(a).map((v, i) => v - hexToOklab(b)[i]));

const palette = JSON.parse(readFileSync(FILE, 'utf8'));
const byId = new Map(palette.map((p) => [p.id, p]));
let bad = 0;
for (const p of palette) {
  if (!p.mix) continue;
  for (const [id] of p.mix) if (!byId.get(id) || byId.get(id).mix) { console.error(`${p.id}: Zutat "${id}" fehlt oder ist selbst gemischt`); bad++; }
  if (bad) continue;
  const hex = mixHex(p.mix, byId);
  if (process.argv.includes('--write')) p.hex = hex;
  else if (p.hex !== hex) { console.error(`${p.id}: hex ${p.hex} passt nicht zum Rezept (${hex})`); bad++; }
}
if (process.argv.includes('--write')) {
  writeFileSync(FILE, '[\n' + palette.map((p) => '  ' + JSON.stringify(p).replace(/,"/g, ', "').replace(/":/g, '": ')).join(',\n') + '\n]\n');
  console.log('palette.json geschrieben');
}
let minPair = [null, null, 9];
for (let i = 0; i < palette.length; i++) for (let j = i + 1; j < palette.length; j++) {
  const d = dE(palette[i].hex, palette[j].hex);
  if (d < minPair[2]) minPair = [palette[i].id, palette[j].id, d];
  if (d < MIN_DELTA_E) { console.error(`zu ähnlich: ${palette[i].id} ↔ ${palette[j].id} (ΔE ${d.toFixed(3)})`); bad++; }
}
console.log(`${palette.length} Farben, kleinster Abstand ${minPair[0]} ↔ ${minPair[1]} = ${minPair[2].toFixed(3)}`);
process.exit(bad ? 1 : 0);
