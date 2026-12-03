import{b0 as p,b1 as m,b2 as u,b3 as y}from"./index-CF8YX73a.js";const g=`
#gallery h2 { margin: 0 0 4px; }
#gallery .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 14px; margin-top: 14px; max-width: 1100px; }
#gallery .card { background: #1c232b; border-radius: 8px; padding: 10px; display: flex; flex-direction: column; gap: 6px; }
#gallery img { width: 100%; border-radius: 4px; background: #f4f1ea; aspect-ratio: 4 / 3; object-fit: contain; }
#gallery .meta { font-size: 12px; opacity: .75; }
#gallery .row { display: flex; gap: 6px; flex-wrap: wrap; }
#gallery button, #gallery a.btn { font: inherit; font-size: 13px; padding: 6px 10px; border-radius: 6px; border: 0; background: #2a7; color: #fff; cursor: pointer; text-decoration: none; }
#gallery button.danger { background: #b3402f; }
#gallery .empty { opacity: .7; margin-top: 18px; }
`,f=t=>new Date(t).toLocaleString("de-DE",{dateStyle:"medium",timeStyle:"short"});async function x(t){t.style.maxWidth="none",t.style.pointerEvents="auto",t.style.position="static",t.style.overflow="auto",document.body.style.overflow="auto",t.innerHTML=`<style>${g}</style><div id="gallery" style="padding:24px"><h2>Galerie</h2><div><a href="#" style="color:#7cf">← Menü</a></div><div class="grid" id="grid"></div></div>`;const r=t.querySelector("#grid"),i=[],o=async()=>{for(const e of i.splice(0))URL.revokeObjectURL(e);const l=await p.open();let n=[];try{n=await l.list()}finally{l.close()}if(r.innerHTML="",n.length===0){r.innerHTML='<div class="empty">Noch keine Poster gespeichert. In der App: Stick nach oben speichert das aktuelle Poster, beim Entfernen eines bemalten Posters passiert es automatisch.</div>';return}for(const e of n){const a=document.createElement("div");a.className="card",a.dataset.id=e.id;const s=URL.createObjectURL(e.thumb);i.push(s);const d=e.wall==="virtual";a.innerHTML=`<img alt="${e.name}" src="${s}"><div><b></b></div>
        <div class="meta">${f(e.updatedAt)} · ${e.widthM.toFixed(2)} × ${e.heightM.toFixed(2)} m · ${d?"virtueller Raum":"echter Raum (MR)"}</div>
        <div class="row"><button data-act="dl">PNG herunterladen</button>${d?`<a class="btn" data-act="resume" href="#m4?restore=${encodeURIComponent(e.id)}">Fortsetzen</a>`:'<span class="meta">Fortsetzen im echten Raum folgt mit den Raum-Ankern</span>'}
        <button class="danger" data-act="del">Löschen</button></div>`,a.querySelector("b").textContent=e.name,a.querySelector("[data-act=dl]").onclick=async()=>{m(await y(e.png),u(e.name))},a.querySelector("[data-act=del]").onclick=async()=>{if(!confirm(`„${e.name}“ löschen?`))return;const c=await p.open();try{await c.delete(e.id)}finally{c.close()}await o()},r.appendChild(a)}};await o()}export{x as showGallery};
