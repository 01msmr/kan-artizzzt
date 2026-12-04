import { cloud } from './poster/cloud';
import { App, type Spike } from './common/app';
import * as painter from './common/painter';
import * as paintSession from './poster/paintSession';
import { hashRoute } from './common/params';
import { PosterStore } from './poster/store';
import * as pngIO from './poster/pngIO';
import * as cone from './common/cone';
import * as sprayMod from './common/spray';
import * as capsMod from './core/cans';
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

if (id === 'gallery' || id.startsWith('gallery/')) {
  import('./gallery').then((m) => m.showGallery(ui));
} else if (SPIKES[id]) {
  SPIKES[id].load().then((spike) => {
    const app = new App(spike);
    (window as any).__kan = { app, spike, painter, paintSession, pngIO, posterIO, cone, sfx, spray: sprayMod, caps: capsMod, store: { PosterStore } }; // Debug-Hook (Konsole)
    // Bisher gemalte Poster mit in die Galerie nehmen (nur wenn schon ein Name da ist), und nach jedem Speichern ohne Namen darauf hinweisen
    cloud.on('needName', () => {
      app.log.log('Poster nur lokal gespeichert. Name anlegen: Tastatur an der Marker-Wand (Tasten antippen, dann OK), dann lädt es hoch.');
      app.sfx.once('tick');
    });
    cloud.on('uploaded', (d: any) => app.log.log(`In der Galerie ${d.name}: ${d.count} Poster`));
    void cloud.syncLocal().then((r) => { if (r.uploaded || r.failed) app.log.log(`Galerie-Abgleich: ${r.uploaded} hochgeladen, ${r.failed} fehlgeschlagen`); });
    return app.start();
  });
} else {
  const MAIN = 'm4';
  const old = Object.entries(SPIKES).filter(([k]) => k !== MAIN);
  ui.innerHTML = `<div id="menu" style="text-align:center;margin:0 auto">
    <h1 style="margin:.2em 0">Kan Artizzzt</h1>
    <p style="opacity:.8;margin:0 0 1em">Graffiti-Poster in VR sprühen</p>
    <button id="enter" disabled style="font-size:2em;padding:.6em 1.6em;border-radius:.6em;margin:.3em 0">Enter VR</button>
    <button id="enterAr" disabled style="font-size:1.2em;padding:.5em 1.2em;border-radius:.6em;margin:.3em 0;display:block;margin-left:auto;margin-right:auto">Mixed Reality (Passthrough, echte Wand)</button>
    <div id="entermsg" style="opacity:.7;min-height:1.4em;margin:.4em 0">${navigator.xr ? 'VR-Unterstützung wird geprüft …' : 'WebXR nicht verfügbar (kein Secure Context oder Browser ohne VR).'}</div>
    <p><a href="#${MAIN}" style="color:#7cf">Ohne VR öffnen (Desktop/iPad)</a> · <a href="#gallery" style="color:#7cf"><b>Galerie</b></a> <span id="gcount" style="opacity:.7"></span></p>
    <div style="text-align:left;max-width:34em;margin:1em auto;opacity:.9;line-height:1.5">
      <b>So geht's</b><br>
      • Poster aufhängen: Trigger auf zwei Eckpunkte, dann erscheinen Regal und Marker-Wand<br>
      • Dose: Grip am Regal drücken = nehmen (bleibt in der Hand), Grip erneut drücken = ablegen; Dose schütteln, Trigger sprüht<br>
      • Köpfe: Dose in einer Hand, Kopf mit der anderen greifen und an die Düse halten; Thumbstick links/rechts wechselt den Kopf<br>
      • Rückgängig/Wiederholen: mit der freien Hand in der Luft nach links/rechts wischen (oder A / Stick-Klick rechts) · Stick nach oben: speichern<br>
      • Dose mindestens 8 s kräftig schütteln für volle Qualität; weniger Schütteln = mehr Spucken<br>
      • Schablone: freie Hand, Thumbstick links/rechts wechselt (letzte Stellung = Marker)<br>
      • Poster an der Ecke abziehen: in die Mappe = speichern, sonst zerknüllen
    </div>
    <p style="opacity:.7;font-size:.9em">${buildInfo()}</p>
    <details style="opacity:.8;text-align:left;max-width:34em;margin:1em auto"><summary>Mess-Spikes und ältere Tests (Entwicklung)</summary>
      <ul>${old.map(([k, s]) => `<li><a href="#${k}"><b>${s.title}</b></a><br>${s.desc}</li>`).join('')}</ul></details>
  </div>`;
  ui.style.cssText = 'left:0;top:0;right:0;bottom:0;max-width:none;overflow:auto;pointer-events:auto;padding:12px;box-sizing:border-box';
  // Modul schon vorladen: Der Klick startet dann ohne Wartezeit die VR-Session (Nutzergeste bleibt gültig).
  const mod = SPIKES[MAIN].load();
  const btn = document.getElementById('enter') as HTMLButtonElement, msg = document.getElementById('entermsg')!;
  navigator.xr?.isSessionSupported('immersive-vr').then((ok) => {
    btn.disabled = !ok;
    msg.textContent = ok ? '' : 'Dieses Gerät unterstützt keine VR-Session. Auf der Quest im Quest Browser öffnen.';
  }).catch(() => { msg.textContent = 'VR-Unterstützung konnte nicht geprüft werden.'; });
  const btnAr = document.getElementById('enterAr') as HTMLButtonElement;
  navigator.xr?.isSessionSupported('immersive-ar').then((ok) => { btnAr.disabled = !ok; if (!ok) btnAr.title = 'Mixed Reality wird von diesem Gerät/Browser nicht unterstützt'; }).catch(() => { /* bleibt aus */ });
  const start = (mode: 'vr' | 'ar') => async () => {
    btn.disabled = true; btnAr.disabled = true; msg.textContent = 'Starte …';
    try {
      const spike = await mod;
      const app = new App(spike);
      (window as any).__kan = { app, spike, painter, paintSession, pngIO, posterIO, cone, sfx, store: { PosterStore } };
      history.replaceState(null, '', `#${MAIN}`);        // ohne hashchange, die Seite bleibt
      await app.start();
      await (mode === 'ar' ? app.enterAr() : app.enterVr());
    } catch (e) { msg.textContent = `Start fehlgeschlagen: ${String(e)}`; btn.disabled = false; btnAr.disabled = false; }
  };
  btn.onclick = start('vr'); btnAr.onclick = start('ar');
}

if (!id) {
  PosterStore.open().then(async (st) => { const n = await st.count(); st.close(); const el = document.getElementById('gcount'); if (el) el.textContent = `(${n} gespeichert)`; }).catch(() => {});
}
