import qrcode from 'qrcode-generator';
import { compositeOnPaper } from './poster/pngIO';
import { cloud, CloudError, MAX_POSTERS, type CloudMeta } from './poster/cloud';
import { BASE_MIN, cleanBase, missing, parseName } from './poster/cloudName';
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
#gallery .panel { background: #1c232b; border-radius: 8px; padding: 12px 14px; margin-top: 14px; max-width: 1100px; display: flex; flex-direction: column; gap: 10px; }
#gallery .panel h3 { margin: 0; font-size: 15px; }
#gallery .line { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
#gallery input { font: inherit; padding: 6px 8px; border-radius: 6px; border: 1px solid #455a64; background: #11171c; color: #eee; }
#gallery .name { font: 600 20px ui-monospace, monospace; letter-spacing: .5px; }
#gallery .note { font-size: 12px; opacity: .75; }
#gallery .qr { background: #fff; padding: 6px; border-radius: 6px; width: 140px; }
#gallery button:disabled { background: #555; cursor: default; }
#gallery h3.sec { margin: 22px 0 0; }
`;

const fmt = (t: number) => new Date(t).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/**
 * Galerie: oben die Galerie auf dem Server (Name `name-1234`, öffentlich: jeder mit dem Namen sieht, lädt und löscht, bis zu 50 Poster, ZIP für alle),
 * darunter die lokal im Browser gespeicherten Poster (ansehen, als PNG laden, löschen, hochladen, im virtuellen Raum weitermalen).
 * `#gallery/name-1234` öffnet die Galerie dieses Namens.
 */
export async function showGallery(root: HTMLElement): Promise<void> {
  root.style.maxWidth = 'none';
  root.style.pointerEvents = 'auto';
  root.style.position = 'static';
  root.style.overflow = 'auto';
  document.body.style.overflow = 'auto';
  root.innerHTML = `<style>${CSS}</style><div id="gallery" style="padding:24px"><h2>Galerie</h2><div><a href="#" style="color:#7cf">← Menü</a></div>
    <div class="panel" id="cloudPanel"></div><div class="grid" id="cloudGrid"></div>
    <h3 class="sec">Auf diesem Gerät gespeichert</h3><div class="grid" id="grid"></div></div>`;
  const panel = root.querySelector('#cloudPanel') as HTMLElement;
  const cgrid = root.querySelector('#cloudGrid') as HTMLElement;
  const grid = root.querySelector('#grid') as HTMLElement;
  const urls: string[] = [];

  const routeName = parseName(location.hash.slice(1).split('?')[0].split('/')[1] ?? '');
  const own = cloud.name;
  const shown = routeName ?? own;                                   // welche Galerie angezeigt wird

  // ---------- Galerie auf dem Server ----------
  const renderPanel = (): void => {
    panel.innerHTML = `<h3>Galerie im Netz</h3>
      <div class="line" id="nameLine"></div>
      <div class="line"><span class="note">Anderen Namen öffnen:</span><input id="openName" placeholder="name-1234" size="14" autocomplete="off" spellcheck="false"><button id="open">Öffnen</button></div>
      <div class="line"><span class="note">Neuen Namen anlegen (${BASE_MIN}–8 Zeichen):</span><input id="newBase" placeholder="otto" size="10" maxlength="12" autocomplete="off" spellcheck="false"><button id="claim" disabled>Anlegen</button><span class="note" id="claimNote"></span></div>
      <div class="note">Der Name ist dein Zugang: <b>jeder, der ihn kennt, kann deine Poster sehen, herunterladen, hinzufügen und löschen.</b> Pro Name höchstens ${MAX_POSTERS} Poster, ein Poster höchstens 12 MB. Ist die Galerie voll, wird das älteste automatisch ersetzt.</div>
      <div id="status" class="note"></div>`;
    const nameLine = panel.querySelector('#nameLine') as HTMLElement;
    if (shown) {
      const mine = shown === own;
      nameLine.innerHTML = `<span class="name"></span><span class="note">${mine ? '(dein Name auf diesem Gerät)' : '(fremde Galerie)'}</span>
        <button id="share">Link kopieren</button><button id="qr">QR-Code</button><a class="btn" id="zip" href="${cloud.urlZip(shown)}">Alle als ZIP</a>${mine ? '' : '<button id="adopt">Als meinen Namen übernehmen</button>'}<div id="qrBox"></div>`;
      (nameLine.querySelector('.name') as HTMLElement).textContent = shown;
      (nameLine.querySelector('#share') as HTMLButtonElement).onclick = async () => {
        try { await navigator.clipboard.writeText(cloud.shareUrl(shown)); setStatus('Link kopiert.'); } catch { prompt('Link zum Teilen:', cloud.shareUrl(shown)); }
      };
      (nameLine.querySelector('#qr') as HTMLButtonElement).onclick = () => {
        const box = nameLine.querySelector('#qrBox') as HTMLElement;
        if (box.innerHTML) { box.innerHTML = ''; return; }
        const q = qrcode(0, 'M'); q.addData(cloud.shareUrl(shown)); q.make();
        box.innerHTML = `<div class="qr">${q.createSvgTag({ cellSize: 4, margin: 0, scalable: true })}</div>`;
      };
      const adopt = nameLine.querySelector('#adopt') as HTMLButtonElement | null;
      if (adopt) adopt.onclick = () => { cloud.setName(shown); void cloud.syncLocal(); location.hash = `#gallery`; };
    } else nameLine.innerHTML = '<span class="note">Du hast noch keinen Namen. Lege einen an, dann landen deine Poster automatisch in der Galerie.</span>';
    const open = panel.querySelector('#open') as HTMLButtonElement, openName = panel.querySelector('#openName') as HTMLInputElement;
    open.onclick = () => { const n = parseName(openName.value); if (!n) { setStatus('Ungültiger Name (Beispiel: otto-4821).'); return; } location.hash = `#gallery/${n}`; };
    openName.onkeydown = (e) => { if (e.key === 'Enter') open.click(); };
    const base = panel.querySelector('#newBase') as HTMLInputElement, claim = panel.querySelector('#claim') as HTMLButtonElement, note = panel.querySelector('#claimNote') as HTMLElement;
    base.oninput = () => { base.value = cleanBase(base.value); claim.disabled = missing(base.value) > 0; note.textContent = missing(base.value) > 0 ? `noch ${missing(base.value)} Zeichen` : `wird ${base.value}-xxxx (Ziffern vergibt der Server)`; };
    const doClaim = async () => {
      claim.disabled = true;
      try { const n = await cloud.claim(base.value); setStatus(`Dein Name: ${n}. Merk ihn dir! Vorhandene Poster von diesem Gerät werden hochgeladen.`); location.hash = '#gallery'; location.reload(); }
      catch (e) { setStatus(e instanceof CloudError ? e.message : String(e)); claim.disabled = false; }
    };
    claim.onclick = doClaim;
    base.onkeydown = (e) => { if (e.key === 'Enter' && !claim.disabled) void doClaim(); };
  };
  const setStatus = (t: string): void => { const el = panel.querySelector('#status') as HTMLElement | null; if (el) el.textContent = t; };

  const renderCloud = async (): Promise<void> => {
    cgrid.innerHTML = '';
    if (!shown) return;
    let list: CloudMeta[] = [];
    try {
      const r = await cloud.list(shown);
      list = r.posters; setStatus(`${r.count} von ${r.max} Postern.`);
    } catch (e) { setStatus(e instanceof CloudError ? (e.status === 404 ? 'Diese Galerie gibt es nicht.' : e.message) : String(e)); return; }
    if (list.length === 0) { cgrid.innerHTML = '<div class="empty">Noch keine Poster in dieser Galerie. Gespeicherte Poster aus der App landen hier automatisch.</div>'; return; }
    for (const m of list) {
      const card = document.createElement('div');
      card.className = 'card'; card.dataset.id = m.id;
      const virtual = m.wall === 'virtual';
      card.innerHTML = `<img alt="" src="${cloud.urlThumb(shown, m.id)}"><div><b></b></div>
        <div class="meta">${fmt(m.updatedAt)} · ${Number(m.widthM).toFixed(2)} × ${Number(m.heightM).toFixed(2)} m · ${(Number(m.bytes ?? 0) / 1048576).toFixed(1)} MB</div>
        <div class="row"><a class="btn" href="${cloud.urlFinal(shown, m.id, true)}">PNG herunterladen</a>${virtual
          ? `<a class="btn" href="#m4?restore=${encodeURIComponent(`cloud:${shown}:${m.id}`)}">Fortsetzen</a>`
          : '<span class="meta">Fortsetzen nur im virtuellen Raum</span>'}<button class="danger" data-act="del">Löschen</button></div>`;
      (card.querySelector('b') as HTMLElement).textContent = m.name;
      (card.querySelector('[data-act=del]') as HTMLElement).onclick = async () => {
        if (!confirm(`„${m.name}“ aus der Galerie ${shown} löschen? Jeder mit dem Namen kann das, und es lässt sich nicht rückgängig machen.`)) return;
        try { await cloud.remove(shown, m.id); await renderCloud(); } catch (e) { setStatus(e instanceof CloudError ? e.message : String(e)); }
      };
      cgrid.appendChild(card);
    }
  };

  // ---------- lokal gespeicherte Poster ----------
  const renderLocal = async () => {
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
      card.innerHTML = `<img alt="${esc(rec.name)}" src="${url}"><div><b></b></div>
        <div class="meta">${fmt(rec.updatedAt)} · ${rec.widthM.toFixed(2)} × ${rec.heightM.toFixed(2)} m · ${virtual ? 'virtueller Raum' : 'echter Raum (MR)'}</div>
        <div class="row"><button data-act="dl">PNG herunterladen</button>${virtual
          ? `<a class="btn" data-act="resume" href="#m4?restore=${encodeURIComponent(rec.id)}">Fortsetzen</a>`
          : '<span class="meta">Fortsetzen im echten Raum folgt mit den Raum-Ankern</span>'}
        ${own ? '<button data-act="up">In die Galerie hochladen</button>' : ''}
        <button class="danger" data-act="del">Löschen</button></div>`;
      (card.querySelector('b') as HTMLElement).textContent = rec.name;
      (card.querySelector('[data-act=dl]') as HTMLElement).onclick = async () => {
        downloadBlob(await compositeOnPaper(rec.png), posterFilename(rec.name));
      };
      const up = card.querySelector('[data-act=up]') as HTMLButtonElement | null;
      if (up && own) up.onclick = async () => { up.disabled = true; try { await cloud.put(own, rec); setStatus(`„${rec.name}“ hochgeladen.`); if (shown === own) await renderCloud(); } catch (e) { setStatus(e instanceof CloudError ? e.message : String(e)); } up.disabled = false; };
      (card.querySelector('[data-act=del]') as HTMLElement).onclick = async () => {
        if (!confirm(`„${rec.name}“ auf diesem Gerät löschen? (Eine Kopie in der Galerie im Netz bleibt.)`)) return;
        const s = await PosterStore.open();
        try { await s.delete(rec.id); } finally { s.close(); }
        await renderLocal();
      };
      grid.appendChild(card);
    }
  };

  renderPanel();
  cloud.on('progress', (p: { done: number; total: number }) => setStatus(`Lade Poster hoch … ${p.done} von ${p.total}`));
  await Promise.all([renderCloud(), renderLocal()]);
}
