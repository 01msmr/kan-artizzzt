import type { PosterRect } from '../core/posterMath';

export interface PosterMeta {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  widthM: number;
  heightM: number;
  pxW: number;
  pxH: number;
  /** Wo hing das Poster? Nur im virtuellen Raum sind die Koordinaten beim nächsten Start wieder gültig. */
  wall: 'virtual' | 'mr';
  rect: PosterRect;
}

export interface PosterRecord extends PosterMeta {
  /** Transparentes PNG des Canvas (zum Wiederherstellen). */
  png: Blob;
  /** Vorzeichnung (transparentes PNG), nur wenn es eine gibt. Sie gehört nicht zum fertigen Poster und kommt nicht in den Download. */
  sketchPng?: Blob;
  thumb: Blob;
}

const DB = 'kan-artizzzt';
const STORE = 'posters';

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}

/** Galerie der gespeicherten Poster (IndexedDB). */
export class PosterStore {
  private constructor(private db: IDBDatabase) {}

  static open(name = DB): Promise<PosterStore> {
    return new Promise((res, rej) => {
      const r = indexedDB.open(name, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: 'id' }); };
      r.onsuccess = () => res(new PosterStore(r.result));
      r.onerror = () => rej(r.error);
    });
  }

  private tx(mode: IDBTransactionMode): IDBObjectStore { return this.db.transaction(STORE, mode).objectStore(STORE); }

  /** Alle Poster, neueste zuerst. */
  async list(): Promise<PosterRecord[]> {
    const all = (await req(this.tx('readonly').getAll())) as PosterRecord[];
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  get(id: string): Promise<PosterRecord | undefined> { return req(this.tx('readonly').get(id)) as Promise<PosterRecord | undefined>; }
  async put(rec: PosterRecord): Promise<void> { await req(this.tx('readwrite').put(rec)); }
  async delete(id: string): Promise<void> { await req(this.tx('readwrite').delete(id)); }
  async count(): Promise<number> { return req(this.tx('readonly').count()); }
  close(): void { this.db.close(); }
}
