import { parseName } from './cloudName';
import { PosterStore, type PosterMeta, type PosterRecord } from './store';

/**
 * Galerie auf dem Server (public/api/index.php): Der Name `name-1234` ist der Zugang, jeder mit dem Namen darf ansehen, herunterladen, hinzufügen und löschen.
 * Pro Name höchstens 50 Poster (das älteste wird automatisch gelöscht), ein Poster höchstens 12 MB.
 */
export const MAX_POSTERS = 50;
export const MAX_POSTER_BYTES = 12 * 1024 * 1024;

const NAME_KEY = 'kan.cloud.name';
const UP_KEY = 'kan.cloud.up';                       // { posterId: updatedAt } der schon hochgeladenen Stände

export class CloudError extends Error { constructor(msg: string, readonly status = 0) { super(msg); } }

const apiUrl = (): string => new URL('api/index.php', document.baseURI).toString();
const qs = (o: Record<string, string>): string => '?' + new URLSearchParams(o).toString();

async function request<T>(a: string, params: Record<string, string>, init?: RequestInit): Promise<T> {
  let res: Response;
  try { res = await fetch(apiUrl() + qs({ a, ...params }), init); }
  catch { throw new CloudError('Galerie-Server nicht erreichbar'); }
  let body: { error?: string } | null = null;
  try { body = await res.json(); } catch { /* keine JSON-Antwort */ }
  if (!res.ok) throw new CloudError(body?.error ?? `Fehler ${res.status}`, res.status);
  return body as T;
}

export interface CloudMeta extends PosterMeta { hasSketch?: boolean; hasFinal?: boolean; bytes?: number }
export interface CloudList { name: string; posters: CloudMeta[]; count: number; max: number }

/** Ereignisse der Galerie und ihre Nutzdaten. */
export interface CloudEvents {
  /** Poster lokal gespeichert, aber das Gerät hat noch keinen Namen. */
  needName: PosterRecord;
  /** Poster liegt jetzt auf dem Server; `count` = Poster in dieser Galerie. */
  uploaded: { name: string; rec: PosterRecord; count: number };
  error: unknown;
  /** Name dieses Geräts gesetzt. */
  named: string;
  /** Fortschritt beim Nachladen lokaler Poster. */
  progress: { done: number; total: number };
}
type Handler<E extends keyof CloudEvents> = (detail: CloudEvents[E]) => void;
const handlers = new Map<keyof CloudEvents, Set<Handler<never>>>();
function emit<E extends keyof CloudEvents>(ev: E, detail: CloudEvents[E]): void {
  for (const h of handlers.get(ev) ?? []) try { (h as Handler<E>)(detail); } catch { /* Zuhörer dürfen nichts kaputt machen */ }
}

const read = <T>(k: string, fallback: T): T => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') ?? fallback; } catch { return fallback; } };
const write = (k: string, v: unknown): void => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ohne Speicher weiter */ } };

export const cloud = {
  /** Auf ein Ereignis (siehe CloudEvents) hören; gibt die Abmelde-Funktion zurück. */
  on<E extends keyof CloudEvents>(ev: E, h: Handler<E>): () => void {
    if (!handlers.has(ev)) handlers.set(ev, new Set());
    handlers.get(ev)!.add(h as Handler<never>);
    return () => handlers.get(ev)!.delete(h as Handler<never>);
  },

  /** Der Name dieses Geräts (oder null). */
  get name(): string | null { const n = read<string | null>(NAME_KEY, null); return n && parseName(n) ? n : null; },
  setName(name: string | null): void {
    if (name === null) { try { localStorage.removeItem(NAME_KEY); } catch { /* egal */ } return; }
    const n = parseName(name);
    if (!n) throw new CloudError('Ungültiger Name');
    write(NAME_KEY, n);
    emit('named', n);
  },

  /** Neuen Namen anlegen: `base` (4–8 Zeichen) → `base-1234`. Setzt ihn für dieses Gerät und lädt vorhandene lokale Poster hoch. */
  async claim(base: string): Promise<string> {
    const r = await request<{ name: string }>('claim', {}, { method: 'POST', body: new URLSearchParams({ base }) });
    cloud.setName(r.name);
    void cloud.syncLocal();
    return r.name;
  },

  exists: (name: string) => request<{ exists: boolean; count: number; max: number }>('exists', { name }),
  list: (name: string) => request<CloudList>('list', { name }),
  remove: (name: string, id: string) => request<{ ok: true }>('delete', {}, { method: 'POST', body: new URLSearchParams({ name, id }) }),

  urlFinal: (name: string, id: string, download = false): string => apiUrl() + qs({ a: 'get', name, id, file: 'final', ...(download ? { download: '1' } : {}) }),
  urlThumb: (name: string, id: string): string => apiUrl() + qs({ a: 'get', name, id, file: 'thumb' }),
  urlZip: (name: string): string => apiUrl() + qs({ a: 'zip', name }),
  /** Link zum Teilen: öffnet die Galerie. */
  shareUrl: (name: string): string => new URL(`#gallery/${name}`, document.baseURI).toString(),

  /** Poster hochladen (legt an oder überschreibt). */
  async put(name: string, rec: PosterRecord): Promise<{ new: boolean; count: number }> {
    const size = rec.png.size + rec.thumb.size + (rec.sketchPng?.size ?? 0);
    if (size > MAX_POSTER_BYTES) throw new CloudError(`Poster ist zu groß (${(size / 1048576).toFixed(1)} MB, höchstens 12 MB)`, 413);
    const { png, thumb, sketchPng, ...meta } = rec;
    const fd = new FormData();
    fd.set('name', name); fd.set('id', rec.id); fd.set('meta', JSON.stringify(meta));
    fd.set('png', png, 'poster.png'); fd.set('thumb', thumb, 'thumb.png');
    if (sketchPng) fd.set('sketch', sketchPng, 'sketch.png');
    const r = await request<{ new: boolean; count: number }>('put', {}, { method: 'POST', body: fd });
    const up = read<Record<string, number>>(UP_KEY, {}); up[rec.id] = rec.updatedAt; write(UP_KEY, up);
    return r;
  },

  /** Ganzes Poster vom Server holen (zum Fortsetzen). */
  async fetchRecord(name: string, id: string): Promise<PosterRecord> {
    const meta = await request<CloudMeta>('get', { name, id, file: 'meta' });
    const blob = async (file: string): Promise<Blob> => {
      const res = await fetch(apiUrl() + qs({ a: 'get', name, id, file }));
      if (!res.ok) throw new CloudError('Poster konnte nicht geladen werden', res.status);
      return res.blob();
    };
    const [png, thumb, sketchPng] = await Promise.all([blob('png'), blob('thumb'), meta.hasSketch ? blob('sketch') : Promise.resolve(undefined)]);
    const { hasSketch: _s, hasFinal: _f, bytes: _b, ...m } = meta; void _s; void _f; void _b;
    return { ...(m as PosterMeta), png, thumb, ...(sketchPng ? { sketchPng } : {}) };
  },

  /** Nach dem lokalen Speichern: hochladen, wenn ein Name gesetzt ist, sonst auf den fehlenden Namen hinweisen. */
  async afterSave(rec: PosterRecord): Promise<'uploaded' | 'needName' | 'error'> {
    const name = cloud.name;
    if (!name) { emit('needName', rec); return 'needName'; }
    try { const r = await cloud.put(name, rec); emit('uploaded', { name, rec, count: r.count }); return 'uploaded'; }
    catch (e) { emit('error', e); return 'error'; }
  },

  /** Lokale Poster, die noch nicht (oder in älterem Stand) auf dem Server liegen, hochladen: neueste zuerst, höchstens 50. */
  async syncLocal(): Promise<{ uploaded: number; failed: number }> {
    const name = cloud.name;
    if (!name) return { uploaded: 0, failed: 0 };
    const up = read<Record<string, number>>(UP_KEY, {});
    const store = await PosterStore.open();
    let list: PosterRecord[] = [];
    try { list = await store.list(); } finally { store.close(); }
    const todo = list.slice(0, MAX_POSTERS).filter((r) => (up[r.id] ?? 0) < r.updatedAt).reverse();     // ältere zuerst hochladen: die neuesten bleiben bei der 50er-Grenze erhalten
    let uploaded = 0, failed = 0;
    for (const [i, rec] of todo.entries()) {
      emit('progress', { done: i, total: todo.length });
      try { await cloud.put(name, rec); uploaded++; } catch (e) { failed++; emit('error', e); }
    }
    if (todo.length) emit('progress', { done: todo.length, total: todo.length });
    return { uploaded, failed };
  },
};
