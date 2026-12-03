import type * as THREE from 'three';
import { PlacedPoster } from './placedPoster';
import { canvasToPng, canvasToThumb, loadPngInto } from './pngIO';
import { PosterStore, type PosterMeta, type PosterRecord } from './store';
import { cloud } from './cloud';

/** Poster in die Galerie speichern (neu oder aktualisieren). Liest die Pixel sofort, das Poster darf danach entfernt werden. */
export async function savePoster(renderer: THREE.WebGLRenderer, poster: PlacedPoster, wall: 'virtual' | 'mr'): Promise<PosterMeta> {
  const png = canvasToPng(renderer, poster.painter, false);       // liest die Pixel synchron, bevor das erste await läuft
  const sketch = poster.hasSketch ? canvasToPng(renderer, poster.sketchPainter, false) : null;
  const thumb = canvasToThumb(renderer, poster.painter);
  const rect = JSON.parse(JSON.stringify(poster.rect));
  const { pxW, pxH } = { pxW: poster.painter.width, pxH: poster.painter.height };
  const [pngBlob, thumbBlob, sketchBlob] = await Promise.all([png, thumb, sketch]);
  const rec: PosterRecord = {
    id: poster.id, name: poster.name, createdAt: poster.createdAt, updatedAt: Date.now(),
    widthM: rect.width, heightM: rect.height, pxW, pxH, wall, rect, png: pngBlob, thumb: thumbBlob,
    ...(sketchBlob ? { sketchPng: sketchBlob } : {}),
  };
  const store = await PosterStore.open();
  try { await store.put(rec); } finally { store.close(); }
  void cloud.afterSave(rec);                                     // Galerie auf dem Server: hochladen oder auf den fehlenden Namen hinweisen (blockiert nicht)
  const { png: _p, thumb: _t, sketchPng: _s, ...meta } = rec;
  void _p; void _t; void _s;
  return meta;
}

export async function loadRecord(id: string): Promise<PosterRecord | undefined> {
  const store = await PosterStore.open();
  try { return await store.get(id); } finally { store.close(); }
}

/** Gespeichertes Poster wieder aufhängen (gleiche Lage, gleicher Inhalt, gesperrt, ohne Undo-Verlauf). */
export async function restorePoster(renderer: THREE.WebGLRenderer, rec: PosterRecord): Promise<PlacedPoster> {
  const poster = new PlacedPoster(renderer, rec.rect);
  poster.id = rec.id; poster.name = rec.name; poster.createdAt = rec.createdAt;
  await loadPngInto(poster.painter, rec.png);
  if (rec.sketchPng) { await loadPngInto(poster.sketchPainter, rec.sketchPng); poster.hasSketch = true; }
  poster.lock();
  return poster;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const posterFilename = (name: string) => `${name.replace(/[^\w.-]+/g, '_')}.png`;
