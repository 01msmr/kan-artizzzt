import { compositeOnPaper } from './poster/pngIO';
import { downloadBlob, posterFilename } from './poster/posterIO';
import { PosterStore, type PosterRecord } from './poster/store';

const CSS = `
#gallery h2 { margin: 0 0 4px; }
#gallery .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 14px; margin-top: 14px; max-width: 1100px; }
#gallery .card { background: #1c232b; border-radius: 8px; padding: 10px; display: flex; flex-direction: column; gap: 6px; }
#gallery img { width: 100%; border-radius: 4px; background: #f4f1ea; aspect-ratio: 4 / 3; object-fit: contain; }
#gallery .meta { font-size: 12px; opacity: .75; }
#gallery .row { display: flex; gap: 6px; flex-wrap: wrap; }
#gallery button, #gallery a.btn { font: inherit; font-size: 13px; padding: 6px 10px; border-radius: 6px; border: 0; background: #2a7; color: #fff; cursor: pointer; text-decoration: none; }
#gallery button.danger { background: #b3402f; }
#gallery .empty { opacity: .7; margin-top: 18px; }
`;

const fmt = (t: number) => new Date(t).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });

/** Galerie der gespeicherten Poster: ansehen, als PNG herunterladen, löschen, im virtuellen Raum weitermalen. */
export async function showGallery(root: HTMLElement): Promise<void> {
  root.style.maxWidth = 'none';
  root.style.pointerEvents = 'auto';
  root.style.position = 'static';
  root.style.overflow = 'auto';
  document.body.style.overflow = 'auto';
  root.innerHTML = `<style>${CSS}</style><div id="gallery" style="padding:24px"><h2>Galerie</h2><div><a href="#" style="color:#7cf">← Menü</a></div><div class="grid" id="grid"></div></div>`;
  const grid = root.querySelector('#grid') as HTMLElement;
  const urls: string[] = [];

  const render = async () => {
    for (const u of urls.splice(0)) URL.revokeObjectURL(u);
    const store = await PosterStore.open();
    let list: PosterRecord[] = [];
    try { list = await store.list(); } finally { store.close(); }
    grid.innerHTML = '';
    if (list.length === 0) { grid.innerHTML = '<div class="empty">Noch keine Poster gespeichert. In der App: Stick nach oben speichert das aktuelle Poster, beim Entfernen eines bemalten Posters passiert es automatisch.</div>'; return; }
    for (const rec of list) {
      const card = document.createElement('div');
      card.className = 'card';
      card.dataset.id = rec.id;
      const url = URL.createObjectURL(rec.thumb); urls.push(url);
      const virtual = rec.wall === 'virtual';
      card.innerHTML = `<img alt="${rec.name}" src="${url}"><div><b></b></div>
        <div class="meta">${fmt(rec.updatedAt)} · ${rec.widthM.toFixed(2)} × ${rec.heightM.toFixed(2)} m · ${virtual ? 'virtueller Raum' : 'echter Raum (MR)'}</div>
        <div class="row"><button data-act="dl">PNG herunterladen</button>${virtual
          ? `<a class="btn" data-act="resume" href="#m4?restore=${encodeURIComponent(rec.id)}">Fortsetzen</a>`
          : '<span class="meta">Fortsetzen im echten Raum folgt mit den Raum-Ankern</span>'}
        <button class="danger" data-act="del">Löschen</button></div>`;
      (card.querySelector('b') as HTMLElement).textContent = rec.name;
      (card.querySelector('[data-act=dl]') as HTMLElement).onclick = async () => {
        downloadBlob(await compositeOnPaper(rec.png), posterFilename(rec.name));
      };
      (card.querySelector('[data-act=del]') as HTMLElement).onclick = async () => {
        if (!confirm(`„${rec.name}“ löschen?`)) return;
        const s = await PosterStore.open();
        try { await s.delete(rec.id); } finally { s.close(); }
        await render();
      };
      grid.appendChild(card);
    }
  };
  await render();
}
