# Deployment: https://artizzzt.msmr.co

Die Domain läuft auf einem eigenen Server. Ein GitHub-Webhook löst dort bei jedem Push einen `git pull` aus.
HTTPS ist für WebXR Pflicht. Auf der Quest einfach die URL öffnen; die Spikes sind unter `#s1` … `#s4` erreichbar.

## Offen (Server-Seite)
Der Browser braucht den **gebauten** Output (`dist/`), nicht den TypeScript-Quellcode. Damit hängt es davon ab, was der Webhook nach dem Pull tut:

- **Variante A (empfohlen): Server baut selbst.** Nach dem Pull `npm ci && npm run build`, Webroot = `dist/`.
- **Variante B: Build im Repo.** Eine GitHub Action baut bei Push auf `main` und schreibt `dist/` in einen Branch `deploy`.
  Der Server pullt nur diesen Branch und liefert ihn direkt aus (kein Node auf dem Server nötig).

Entscheidung steht aus (siehe docs/DECISIONS.md, offene Fragen).

## Hinweise
- Der Build nutzt relative Pfade (`base: './'`), funktioniert also unter jedem Pfad.
- `CI`-Workflow läuft bei jedem Push/PR: Typecheck, Unit-Tests, Build, E2E (simulierte Quest 3).
- Lokal testen: `npm run dev` (siehe `docs/SPIKES.md`).
