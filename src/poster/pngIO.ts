import * as THREE from 'three';
import type { SegmentPainter } from '../common/painter';

export const PAPER = { r: 0xf4, g: 0xf1, b: 0xea };

/** Canvas-Pixel auslesen (premultiplied RGBA, Zeile 0 = unten wie in der Textur). */
export function readPixels(renderer: THREE.WebGLRenderer, painter: SegmentPainter): Uint8Array {
  const buf = new Uint8Array(painter.width * painter.height * 4);
  painter.flush();
  renderer.readRenderTargetPixels(painter.rt, 0, 0, painter.width, painter.height, buf);
  return buf;
}

function toBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('PNG-Kodierung fehlgeschlagen'))), 'image/png'));
}

/** Premultiplied, unten beginnend → ImageData (oben beginnend). Mit `paper`: auf Papierfarbe gelegt (deckend), sonst transparent. */
export function pixelsToImageData(px: Uint8Array, w: number, h: number, paper: boolean): ImageData {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const src = y * w * 4, dst = (h - 1 - y) * w * 4;
    for (let x = 0; x < w; x++) {
      const i = src + x * 4, o = dst + x * 4;
      const a = px[i + 3];
      if (paper) {
        const k = 255 - a;
        out[o] = px[i] + Math.round((PAPER.r * k) / 255);
        out[o + 1] = px[i + 1] + Math.round((PAPER.g * k) / 255);
        out[o + 2] = px[i + 2] + Math.round((PAPER.b * k) / 255);
        out[o + 3] = 255;
      } else if (a > 0) {
        out[o] = Math.min(255, Math.round((px[i] * 255) / a));
        out[o + 1] = Math.min(255, Math.round((px[i + 1] * 255) / a));
        out[o + 2] = Math.min(255, Math.round((px[i + 2] * 255) / a));
        out[o + 3] = a;
      }
    }
  }
  return new ImageData(out, w, h);
}

function canvasOf(img: ImageData): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  c.getContext('2d')!.putImageData(img, 0, 0);
  return c;
}

/** PNG des bemalten Canvas. `paper: true` = fertiges Poster (Papierfarbe, deckend), sonst transparent (verlustarm wiederherstellbar). */
export async function canvasToPng(renderer: THREE.WebGLRenderer, painter: SegmentPainter, paper: boolean): Promise<Blob> {
  const img = pixelsToImageData(readPixels(renderer, painter), painter.width, painter.height, paper);
  return toBlob(canvasOf(img));
}

/** Vorschaubild (Papierfarbe), Breite `maxW` px. */
export async function canvasToThumb(renderer: THREE.WebGLRenderer, painter: SegmentPainter, maxW = 320): Promise<Blob> {
  const full = canvasOf(pixelsToImageData(readPixels(renderer, painter), painter.width, painter.height, true));
  const k = Math.min(1, maxW / full.width);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(full.width * k)); c.height = Math.max(1, Math.round(full.height * k));
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(full, 0, 0, c.width, c.height);
  return toBlob(c);
}

/** Transparentes PNG (aus dem Speicher) auf Papier legen: fertiges Poster zum Herunterladen. Braucht keine GPU. */
export async function compositeOnPaper(png: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(png);
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d')!;
  g.fillStyle = `rgb(${PAPER.r},${PAPER.g},${PAPER.b})`;
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0);
  return toBlob(c);
}

/** PNG in den Canvas des Painters laden (ersetzt dessen Inhalt). */
export async function loadPngInto(painter: SegmentPainter, png: Blob): Promise<void> {
  const bmp = await createImageBitmap(png);
  const c = document.createElement('canvas');
  c.width = painter.width; c.height = painter.height;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(bmp, 0, 0, c.width, c.height);
  const img = g.getImageData(0, 0, c.width, c.height);
  const w = c.width, h = c.height;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const src = (h - 1 - y) * w * 4, dst = y * w * 4;
    for (let x = 0; x < w; x++) {
      const i = src + x * 4, o = dst + x * 4;
      const a = img.data[i + 3];
      data[o] = Math.round((img.data[i] * a) / 255);
      data[o + 1] = Math.round((img.data[i + 1] * a) / 255);
      data[o + 2] = Math.round((img.data[i + 2] * a) / 255);
      data[o + 3] = a;
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  painter.copyFrom(tex);
  tex.dispose();
}
