# Deployment: https://artizzzt.msmr.co (netcup, Plesk)

Die Git-Bereitstellungsaktion von Plesk erreicht auf diesem Webspace kein Node (sie läuft ohne Zugriff auf `/opt/plesk/node`).
Deshalb baut **GitHub** die App, und Plesk zieht nur den fertigen Build.

```
Push/Merge auf main ──► GitHub Action "Build deploy branch" (Typecheck, Tests, Build)
                              │  hängt dist/ als Commit an den Branch `deploy`
                              ▼
                  GitHub-Webhook ──► Plesk Git zieht `deploy` ──► Dateien nach httpdocs/
```

- `.github/workflows/deploy.yml` läuft bei jedem Push auf `main`. Nur bei grünem Typecheck und grünen Tests wird gebaut und veröffentlicht.
- `scripts/publish-dist.sh` schreibt `dist/` als **normalen Fast-Forward-Commit** in den Branch `deploy` (kein Force-Push, damit Plesks Pull nie auf umgeschriebener Historie scheitert).
  Ändert sich der Build nicht, entsteht kein Commit.
- `public/.htaccess` (liegt im Build): HTTPS-Weiterleitung, HTML ohne Cache, gehashte Assets lange gecacht.
- `.github/workflows/ci.yml` prüft zusätzlich bei jedem Push/PR Typen, Unit-Tests und Build (Job `check`). Die e2e-Tests (simulierte Quest 3) laufen nur noch von Hand: GitHub → Actions → CI → Run workflow.

## Einrichtung in Plesk (einmalig)

1. **Git → Repository `kan-artizzzt` → Repository-Einstellungen:**
   - **Branch: `deploy`** (statt `main`)
   - **Bereitstellungspfad:** `httpdocs` (also `/artizzzt.msmr.co/httpdocs/`)
   - **Zusätzliche Bereitstellungsaktionen:** deaktivieren/leeren
2. **Dokumentenstamm:** wieder `/artizzzt.msmr.co/httpdocs` (falls er zwischenzeitlich auf `dist` stand).
3. **SSL/TLS:** Let's-Encrypt-Zertifikat für `artizzzt.msmr.co` aktiv (WebXR läuft nur mit HTTPS).
4. **GitHub-Webhook** (Repo → Settings → Webhooks) bleibt wie er ist: Push-Event, Payload-URL aus Plesk.
5. Optionaler Aufräumschritt: Die früher bereitgestellten Quellcode-Dateien (`src/`, `docs/`, `tests/`, `node_modules/`, `dist/`, `package.json` … direkt in `/artizzzt.msmr.co/`)
   werden nicht mehr gebraucht und können im Dateimanager gelöscht werden. **Nicht löschen:** `httpdocs/`, `logs/` und andere Plesk-Ordner.
6. Alte Dateien in `httpdocs`, die nicht aus dem Build stammen, bei Bedarf einmal von Hand entfernen
   (`.well-known` und `cgi-bin` behalten). Plesk legt nur die Dateien aus `deploy` ab und räumt fremde nicht zwingend auf.

## Ablauf eines Updates
1. Änderung nach `main` mergen.
2. GitHub-Action läuft (ca. 1–2 Minuten) und aktualisiert `deploy`.
3. Der Webhook stößt Plesk an, die Seite ist aktuell. Kontrolle: Plesk → Git → „Neueste Commits“ zeigt `Build <kurze SHA>`.

## Probleme
- **Seite nicht aktuell:** GitHub → Actions → „Build deploy branch“ ansehen. Ist der Lauf grün, gibt es auf `deploy` einen neuen Commit `Build …`.
  Dann in Plesk **„Jetzt Pull ausführen“** und **„Jetzt bereitstellen“**.
- **Notlösung ohne GitHub:** Plesk → Node.js → „Node.js-Befehle ausführen“: `ci`, dann `run build` (erzeugt `/artizzzt.msmr.co/dist`).
  Das ist nur nutzbar, wenn der Dokumentenstamm auf `dist` steht.
- Lokal: `npm run dev` (siehe `docs/SPIKES.md`).
