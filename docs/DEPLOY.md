# Deployment: https://artizzzt.msmr.co (netcup)

Der Webspace bei netcup führt kein Node aus. Deshalb baut GitHub die App, und der Webspace zieht nur fertige Dateien.

```
Push auf main ──► GitHub Action "Build deploy branch" ──► Branch `deploy` (nur dist/, 1 Commit)
                                                              │  git pull (Webhook)
                                                              ▼
                                                   netcup-Webspace = Branch `deploy`
```

- `.github/workflows/deploy.yml`: baut bei jedem Push auf `main` (Typecheck, Unit-Tests, Build) und schreibt `dist/` als einzigen Commit
  in den Branch `deploy` (Force-Push, die History wächst nicht).
- `public/.htaccess` (landet in `dist/`): HTTPS-Weiterleitung, HTML ohne Cache, gehashte Assets lange gecacht.
- `.github/workflows/ci.yml`: Typecheck, Unit-Tests, Build und E2E (simulierte Quest 3) bei jedem Push/PR.

## Einrichtung auf deiner Seite (Hosting noch nicht aktiv)

1. **netcup:** Domain `artizzzt.msmr.co` als Subdomain auf den Webspace legen (DNS-Eintrag bzw. Domain im Kundenkontrollpanel zuordnen) und **SSL/Let's Encrypt aktivieren** (WebXR läuft nur mit HTTPS).
2. **Webspace:** Das Document-Root der Subdomain aus dem Branch **`deploy`** klonen/ziehen, z. B. per SSH: `git clone -b deploy --single-branch https://github.com/01msmr/kan-artizzzt.git <docroot>`. Ist das Repo privat, einen Deploy-Key oder Token verwenden.
3. **Webhook:** Bei jedem Push auf den Branch `deploy` im Document-Root `git pull origin deploy` ausführen (nicht `main`, denn dort liegt der Quellcode ohne Build).
   Da `deploy` per Force-Push überschrieben wird, im Skript `git fetch origin deploy && git reset --hard origin/deploy` nehmen statt `git pull`.
4. Prüfen: `https://artizzzt.msmr.co/#s2` auf der Quest öffnen.

## Wichtig
- Der Branch `deploy` entsteht erst, wenn der Workflow auf `main` gelaufen ist. Dazu müssen `m0-spikes` und `m0-tooling` nach `main` gemergt sein.
- Der Workflow kann den Branch `deploy` selbst anlegen. Du musst ihn nicht vorher erzeugen.

## Lokal
`npm run dev` (siehe `docs/SPIKES.md`). Build lokal: `npm run build` → `dist/`.
