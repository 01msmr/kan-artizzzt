import { rayPlane } from '../core/posterMath';
import { dot, length, normalize, scale, sub, type Vec3 } from '../core/vec';
import type { MenuItem, MenuPart } from './menuModel';

/** Reine Geometrie für das Handgelenk-Menü: Raster, Treffertest, Strahl ↔ Panel, Blickregel. Keine Engine, deshalb direkt testbar. */

export interface Rect { x: number; y: number; w: number; h: number }
export interface Cell { id: string; item: MenuItem; rect: Rect; minus?: Rect; plus?: Rect }

export interface LayoutOpts { cols?: number; pad?: number; header?: number; maxRowH?: number }

/** Einträge in ein Raster (Standard: 2 Spalten) legen. Der Kopf oben bleibt frei für Titel und Hinweis. */
export function layoutMenu(items: readonly MenuItem[], width: number, height: number, o: LayoutOpts = {}): Cell[] {
  const cols = o.cols ?? 2, pad = o.pad ?? 16, header = o.header ?? 84, maxRowH = o.maxRowH ?? 120;
  const rows = Math.max(1, Math.ceil(items.length / cols));
  const rowH = Math.min(maxRowH, (height - header - pad * (rows + 1)) / rows);
  const cellW = (width - pad * (cols + 1)) / cols;
  return items.map((item, i) => {
    const r = Math.floor(i / cols), c = i % cols;
    const rect: Rect = { x: pad + c * (cellW + pad), y: header + pad + r * (rowH + pad), w: cellW, h: rowH };
    const cell: Cell = { id: item.id, item, rect };
    if (item.kind === 'stepper') {
      const bw = rect.w * 0.26;
      cell.minus = { x: rect.x, y: rect.y + rect.h * 0.4, w: bw, h: rect.h * 0.6 };
      cell.plus = { x: rect.x + rect.w - bw, y: rect.y + rect.h * 0.4, w: bw, h: rect.h * 0.6 };
    }
    return cell;
  });
}

const inside = (r: Rect, x: number, y: number) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

/** Welcher Eintrag (und Teil) liegt unter dem Punkt (x, y) in Panel-Pixeln? */
export function hitTest(cells: readonly Cell[], x: number, y: number): { id: string; part: MenuPart } | null {
  for (const c of cells) {
    if (!inside(c.rect, x, y)) continue;
    if (c.minus && inside(c.minus, x, y)) return { id: c.id, part: 'minus' };
    if (c.plus && inside(c.plus, x, y)) return { id: c.id, part: 'plus' };
    return { id: c.id, part: 'main' };
  }
  return null;
}

/** Lage eines rechteckigen Panels im Raum. `right`/`up`/`normal` sind Einheitsvektoren, die Normale zeigt zum Betrachter. */
export interface PanelPose { center: Vec3; right: Vec3; up: Vec3; normal: Vec3; w: number; h: number }

/** Strahl ↔ Panel: (u, v) in 0..1 mit v = 0 oben. Nur von vorn (der Strahl muss gegen die Normale laufen). */
export function panelHit(origin: Vec3, dir: Vec3, p: PanelPose): { u: number; v: number; t: number } | null {
  if (dot(dir, p.normal) >= 0) return null;
  const r = rayPlane(origin, dir, p.center, p.normal);
  if (!r) return null;
  const d = sub(r.point, p.center);
  const u = dot(d, p.right) / p.w + 0.5, v = 0.5 - dot(d, p.up) / p.h;
  if (u < 0 || u > 1 || v < 0 || v > 1) return null;
  return { u, v, t: r.t };
}

/**
 * Soll das Panel am Handgelenk sichtbar sein? Ja, wenn der Nutzer hinschaut (Blickrichtung nahe der Richtung zum Panel),
 * es nah genug ist und mit der Vorderseite zum Kopf zeigt. Mit Hysterese: Schon sichtbar → größerer Winkel erlaubt.
 */
export function gazeAt(head: { pos: Vec3; forward: Vec3 }, p: PanelPose, wasVisible: boolean, o: { maxAngleDeg?: number; holdAngleDeg?: number; maxDist?: number; minFacing?: number } = {}): boolean {
  const max = (wasVisible ? (o.holdAngleDeg ?? 42) : (o.maxAngleDeg ?? 28)) * Math.PI / 180;
  const to = sub(p.center, head.pos);
  const dist = length(to);
  if (dist > (o.maxDist ?? 0.7) || dist < 0.05) return false;
  const dir = normalize(to);
  if (Math.acos(Math.min(1, Math.max(-1, dot(normalize(head.forward), dir)))) > max) return false;
  return dot(p.normal, scale(dir, -1)) >= (o.minFacing ?? 0.2);                 // Panel zeigt zum Kopf
}

