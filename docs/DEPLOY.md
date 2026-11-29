# Deployment: https://artizzzt.msmr.co

Die App wird per GitHub Pages ausgeliefert (HTTPS ist für WebXR Pflicht). Auf der Quest einfach die URL im Browser öffnen.
Die Spikes sind unter `https://artizzzt.msmr.co/#s1` … `#s4` erreichbar.

## Einmalige Einrichtung (nicht automatisierbar, nur du als Repo-/Domain-Inhaber)

1. **GitHub → Repo `01msmr/kan-artizzzt` → Settings → Pages → Source: "GitHub Actions".**
2. **DNS bei der Domain `msmr.co`:** `CNAME`-Eintrag `artizzzt` → `01msmr.github.io`
   (Subdomain, kein A-Record nötig). Die Datei `public/CNAME` im Repo enthält die Domain bereits.
3. Nach der Propagation in Settings → Pages **"Enforce HTTPS"** aktivieren (das Zertifikat stellt GitHub aus).

## Ablauf
- Push auf `main` → Workflow `Deploy (GitHub Pages)` baut (`npm run build`) und veröffentlicht `dist/`.
- `CI`-Workflow läuft bei jedem Push/PR: Typecheck, Unit-Tests, Build, E2E (simulierte Quest 3).
- Branch-Vorschauen gibt es nicht. Zum Testen eines Branches lokal `npm run dev` (siehe `docs/SPIKES.md`).

## Hinweise
- Der Build nutzt relative Pfade (`base: './'`), funktioniert also unter der Domain und unter `/<repo>/`.
- Ohne gesetzte DNS-Einträge ist die Seite vorübergehend unter `https://01msmr.github.io/kan-artizzzt/` erreichbar, sobald Pages aktiv ist.
