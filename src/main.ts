import { App, type Spike } from './common/app';
import * as painter from './common/painter';
import * as paintSession from './poster/paintSession';
import { hashRoute } from './common/params';
import { PosterStore } from './poster/store';
import * as pngIO from './poster/pngIO';
import * as cone from './common/cone';
import * as sfx from './common/sfx';
import * as posterIO from './poster/posterIO';

const SPIKES: Record<string, { title: string; desc: string; load: () => Promise<Spike> }> = {
  m1: { title: 'M1 · Poster-Platzierung', desc: 'Zwei-Punkt-Platzierung an virtueller oder echter Wand, Klebestreifen, Eck-Griffe, Sprühen.',
        load: async () => new (await import('./spikes/m1-placement')).M1Placement() },
  m4: { title: 'M4–M6 · Regal, Dosen & Köpfe', desc: 'Wandregal neben dem Poster, Dosen greifen und schütteln, Füllstand, leere Dosen, Eimer, Sprühköpfe aufstecken (Fan dreht mit dem Controller).',
        load: async () => new (await import('./spikes/m4-shelf')).M4Shelf() },
  s1: { title: 'S1 · Wand-Erkennung', desc: 'Plane Detection / hit-test auf der Quest 3: Stabilität der Wandebene.',
        load: async () => new (await import('./spikes/s1-planes')).S1Planes() },
  s2: { title: 'S2 · Segment-Rendering', desc: 'Kapsel-Segmente per Shader: Performance und Strichqualität.',
        load: async () => new (await import('./spikes/s2-paint')).S2Paint() },
  s3: { title: 'S3 · Präzision', desc: 'Controller-Jitter, One-Euro-Filter, Nachfahren von Kanten.',
        load: async () => new (await import('./spikes/s3-precision')).S3Precision() },
  s4: { title: 'S4 · Anchors', desc: 'Anchors + Persistenz über Sessions.',
        load: async () => new (await import('./spikes/s4-anchors')).S4Anchors() },
};

/** Letzter gemergter PR und Build-Zeit (nur im Vite-Build gesetzt). */
function buildInfo(): string {
  const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  const pr = typeof __LAST_PR__ === 'string' ? __LAST_PR__ : '', t = typeof __BUILD_TIME__ === 'string' ? __BUILD_TIME__ : '';
  const num = /^#(\d+)/.exec(pr)?.[1];
  const link = num ? `<a href="https://github.com/01msmr/kan-artizzzt/pull/${num}" style="color:#7cf">${esc(pr)}</a>` : esc(pr || 'unbekannt');
  return `Letzter PR: ${link}${t ? ` · Build ${new Date(t).toLocaleString('de-DE')}` : ''}`;
}

addEventListener('hashchange', () => location.reload());
const id = hashRoute();
const ui = document.getElementById('ui')!;

if (id === 'gallery') {
  import('./gallery').then((m) => m.showGallery(ui));
} else if (SPIKES[id]) {
  SPIKES[id].load().then((spike) => {
    const app = new App(spike);
    (window as any).__kan = { app, spike, painter, paintSession, pngIO, posterIO, cone, sfx, store: { PosterStore } }; // Test-Hook (tests/e2e)
    return app.start();
  });
} else {
  ui.innerHTML = `<div id="menu"><h2>Kan Artizzzt · M0 Spikes</h2>
    <p>WebXR-Machbarkeit auf der Quest (siehe docs/SPIKES.md).</p>
    <ul>${Object.entries(SPIKES).map(([k, s]) => `<li><a href="#${k}"><b>${s.title}</b></a><br>${s.desc}</li>`).join('')}</ul>
    <p><a href="#gallery" style="color:#7cf"><b>Galerie</b></a> <span id="gcount" style="opacity:.7"></span><br>Gespeicherte Poster ansehen, als PNG herunterladen, weitermalen.</p>
    <p style="opacity:.7">${buildInfo()}</p>
    <p style="opacity:.7">WebXR: ${navigator.xr ? 'verfügbar' : 'NICHT verfügbar (kein Secure Context?)'}</p></div>`;
  ui.style.maxWidth = 'none';
}

if (!id) {
  PosterStore.open().then(async (st) => { const n = await st.count(); st.close(); const el = document.getElementById('gcount'); if (el) el.textContent = `(${n} gespeichert)`; }).catch(() => {});
}
