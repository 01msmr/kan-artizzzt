# Kan Artizzzt

Mixed-Reality-Sprayer-App für Meta Quest (Quest 3 / 3S), die im Browser läuft (WebXR, kein APK). Man markiert an einer Wand zwei Punkte, es entsteht ein
Poster mit vier Klebestreifen, und man sprüht mit dem Controller wie mit einer echten Lackspraydose: Farbe nur durch Dosenwechsel am Wandregal,
Dosen mit 400 ml Inhalt (schütteln, leerlaufen, Drips), Sprühköpfe, Marker für Vorzeichnung und Bedienung, Schablonen, Rückgängig, Galerie und Export.

**Live:** https://artizzzt.msmr.co (Quest Browser; am Desktop und iPad läuft ein vereinfachter Modus)
**Stand:** Alle geplanten Funktionen sind umgesetzt und werden per Emulator und Unit-Tests abgesichert. Nächster Schritt: Test in der echten VR-Umgebung
(Prüflisten in [docs/SPIKES.md](docs/SPIKES.md)).

## Einstiegsseiten (Adresse + `#…`)

| Adresse | Inhalt |
|---|---|
| `#m4` | **Die App:** Poster, Wandregal, Dosen, Köpfe, Marker-Wand, Schablonen, Mappe, Galerie |
| `#m1` | Nur Poster-Platzierung mit festem Sprühen (Grundlage von M4) |
| `#gallery` | Gespeicherte Poster ansehen, herunterladen, löschen, wieder aufhängen (`#m4?restore=<id>`) |
| `#s1` … `#s4` | Messspikes: Wandebenen, Segment-/Tröpfchen-Performance, Präzision, Anchors |

## Kurzüberblick Bedienung (Quest)

- **Poster:** zwei Trigger-Punkte (links oben, rechts unten) auf der Wand. Mit dem Strahl an eine Ecke greifen und ziehen = Größe (solange unbemalt).
- **Dosen:** Grip an einer Dose im Regal halten = nehmen, **eine Dose zur Zeit**. Schütteln mischt die Farbe, Trigger sprüht (analog). Daumenstick wechselt den Kopf.
- **Freie Hand:** Marker (zeichnet Felder an der Marker-Wand und die Vorzeichnung auf dem Poster) oder, per Daumenstick gewählt, eine **Schablone**. Trigger an der Wand heftet sie an.
- **Poster abnehmen:** Ecke greifen und wegziehen: über die **Mappe** = speichern, **Doppeltipp** der Controller = zerknüllen.
- **A** rückgängig, **Stick-Klick rechts** wiederholen, Menü am linken Handgelenk (Blick darauf).

Vollständig in [docs/BEDIENUNG.md](docs/BEDIENUNG.md).

## Entwickeln

```bash
npm install
npm run dev          # https-Dev-Server, auf der Quest öffnen (siehe docs/SPIKES.md, Abschnitt „Starten")
npm run typecheck    # tsc
npm test             # Unit-Tests (vitest, ca. 150 Tests, wenige Sekunden)
npm run build        # Typcheck + Produktions-Build nach dist/
npm run test:e2e     # simulierte Quest 3 (IWER) in Headless-Chromium; langsam (viele Minuten), läuft nicht mehr automatisch in der CI
```

Stack: Vite 5, TypeScript, Three.js 0.170 (WebXR), Vitest. Am Desktop: Maus = rechter Controller, Tasten siehe [docs/BEDIENUNG.md](docs/BEDIENUNG.md).

## Deployment

Merge auf `main` → GitHub Action baut (Typecheck, Unit-Tests, Build) und schreibt `dist/` als Commit in den Branch `deploy` → Webhook → Plesk zieht `deploy` nach
`httpdocs`. Details: [docs/DEPLOY.md](docs/DEPLOY.md). Die CI bei Pull Requests prüft Typen, Unit-Tests und Build; die e2e-Tests lassen sich von Hand starten
(GitHub → Actions → CI → Run workflow).

## Dokumente

| Datei | Inhalt |
|---|---|
| [docs/BEDIENUNG.md](docs/BEDIENUNG.md) | Vollständige Bedienung: Quest-Tasten, Werkzeuge, Wände in VR/AR, Desktop/iPad |
| [docs/ARCHITEKTUR.md](docs/ARCHITEKTUR.md) | Aufbau: Module, Mal-Pipeline (Segmente, Tröpfchen, Ebenen, Undo), Wände, Persistenz, Performance, Tests |
| [docs/PLAN.md](docs/PLAN.md) | Ursprünglicher Gesamtplan (Vision, Nutzerfluss, Mal-Technik, Meilensteine) mit Stand der Umsetzung |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Entscheidungslog D1–D35 und offene Fragen (hier pflegen, wenn sich etwas ändert) |
| [docs/SPIKES.md](docs/SPIKES.md) | Spikes und Funktionen mit **Quest-Prüflisten**, Messwerte-Tabellen, bekannte Grenzen |
| [docs/DEPLOY.md](docs/DEPLOY.md) | Bereitstellung auf artizzzt.msmr.co (GitHub-Build, Plesk) |
