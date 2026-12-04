# Architektur

Stand: 2026-11-30. Gegenstück zur Bedienung ([BEDIENUNG.md](BEDIENUNG.md)); Begründungen stehen im Entscheidungslog ([DECISIONS.md](DECISIONS.md), D-Nummern in Klammern).

## Überblick

```
index.html ─ main.ts (Hash-Router: #m4, #m1, #s1…#s4, #gallery)
   └─ App (common/app.ts): Renderer, WebXR-Session, Eingabe, Handgelenk-Menü, Ton, Frame-Schleife
        └─ Spike (spikes/*.ts): M1 Poster/Wände → M4 Regal/Dosen/Marker/Schablonen (erbt von M1)
             ├─ core/      reine Logik ohne Engine (testbar)
             ├─ walls/     Wandquellen (AR/VR), Geometrie aus Begrenzung/Berührung
             ├─ poster/    PlacedPoster, PaintSession, Speichern (PNG, IndexedDB)
             ├─ common/    Painter (GPU), Tröpfchen, Kegel, Drips, Historie, Eingabe, Ton
             ├─ shelf/ ui/ Ansichten (Regal, Dose, Marker-Wand, Schablonen), Menü
             └─ data/      caps.json (Sprühköpfe), palette.json (Farben)
```

Frame-Schleife (`App.frame`): Eingabe lesen → Menü (kann den Trigger „erfassen") → Spike-Update (Wände, Poster, Hände, Malen) → Ton → Render.
Debug-Hook: `window.__kan` (App, Spike, Painter-Module) für die Konsole.

## core/ (ohne Engine)

| Modul | Inhalt |
|---|---|
| `vec`, `posterMath` | Vektoren, Poster-Rechteck, Schnitt Strahl–Ebene, UV (0..1 links unten) |
| `placement` | Zwei-Punkt-Werkzeug (Zustände, Seitenverhältnisse, Ablehnung von Nicht-Wänden) |
| `cans`, `shelf` | `CanState` (400 ml, Schütteln, Druck, Reste, „geöffnet"), `WallShelf` (Slots, Nachschub, Eimer) |
| `shaking` | Schüttel-Erkennung aus Controller-Beschleunigung |
| `markerWall` | Felder (Füllschwelle) und Skalen (Stufen) der Marker-Wand |
| `stencils` | 7 Kantenschablonen als Formeln, `maskBlocks` |

## Mal-Pipeline

1. **Eingabe → Segmente.** `PaintSession.extend()` füttert einen `Stroke` (common/painter.ts) mit Punkten pro Frame. Ein Segment ist ein Wegstück mit Pose.
2. **Zwei Zeichenarten.** Runde/Fan-Pinsel: **Kapsel-Segmente** (SDF im Fragment-Shader). Kegel-Pinsel (runde Köpfe): **Tröpfchen**.
3. **Tröpfchen (D26).** `common/droplets.ts` erzeugt je Segment deterministisch aus dem Seed Tröpfchen: Strahlen aus dem Kegel (Düsenpose aus `cone.ts`), Treffpunkt = Schnitt mit der Wand,
   Menge ∝ Profil·cosφ/d², Düse wandert im Frame entlang des Segments (schnell = dünner). Sub-Pixel-Tröpfchen verteilen ihre Fläche bilinear auf Nachbarpixel, 4 % der Fläche sind grobe Spritzer.
   Schablonen maskieren je Strahl (Schnitt mit der Schablonenebene, `stencils.ts`). Der GPU-Pass zeichnet die Tröpfchen als Instanzen in Blöcken.
4. **Painter (`SegmentPainter`).** Sammelt Segmente/Tröpfchen, `flush()` zeichnet in die Poster-Textur (RenderTarget, premultiplied). Mipmaps und Anisotropie für die Anzeige, gedrosselt (D35).
5. **Ebenen und Undo (D27).** Jeder Hand-Strich wird parallel in eine Zwischenebene gezeichnet, beim Abschluss ausgeschnitten (nur sein Rahmen) und in `PaintHistory` abgelegt.
   Drips werden beim Abschluss aus ihren Segmenten in eine kompakte Ebene gezeichnet. Undo legt die übrigen Ebenen **in zeitlicher Reihenfolge** über den Checkpoint, Redo legt die Ebene wieder auf, nichts wird neu berechnet.
   Grenzen: 24 Gruppen, 96 MB; Älteres wird eingebrannt. Zwei Flächen (Farbe, Skizze) teilen sich eine Zeitleiste.
6. **Skizze (D28).** Eigene Fläche unter der Farbe (`PlacedPoster.sketchPainter`), Marker-Striche; nicht im Export, in der Galerie getrennt gespeichert.
7. **Drips (D17).** `drips.ts`: Nässeraster, Schwelle, Läufer wandern nach unten und gehören zur Gruppe ihres Strichs.

## Poster, Wandregal, Werkzeuge (spikes/m1, m4)

- `PlacedPoster`: Papier, Skizzenfläche, Farbfläche, Klebestreifen, Ecken-Griffe; Lage aus `PosterRect`.
- M1: Wandquelle (`WallProvider`), Platzieren, Ecken ziehen (jede Hand, eine gleichzeitig), Speichern/Wiederherstellen.
- M4 baut darauf: Regal (`ShelfView`, Dose `makeCanMesh`), Dosen greifen/halten (Düse als Strahlursprung), Köpfe, Marker-Wand (`MarkerWallView`) mit Mappe, Schablonen (anheften/abnehmen),
  Poster abziehen/zerknüllen/Mappe, Bogen-Layout bei Stationary. Zustände: `held`, `heldCap`, `penMode`, `pinned`, `torn`, `leaving`.

## Wände (walls/)

`WallProvider.raycast(origin, dir)` liefert den nächsten platzierbaren Treffer. Quellen: `MrWallProvider` (erkannte Ebenen), `StaticWallProvider` (virtueller Raum, Begrenzungswände, Berührungswand, Luftwand).
M1 wählt die Quelle (D33/D34): Ebenen > Roomscale-Begrenzung (`boundsTracker`, `boundsWalls`) > Berührung > virtuell; kleine Begrenzung → Luftwand; Menü „Wand" erzwingt.
Reine Geometrie in `boundsWalls.ts` (Wände aus Polygon, Abgleich, Luftwand, Bogenrahmen) mit Unit-Tests.

## Persistenz

- **Galerie:** `PosterStore` (IndexedDB `kan-artizzzt`, Objektspeicher `posters`): transparentes PNG der Farbfläche, optional `sketchPng`, Vorschau, Metadaten, Lage. Wiederherstellen ohne Undo-Verlauf, gesperrt.
- **Export:** PNG auf Papierfarbe (ohne Vorzeichnung).
- **Wandabgleich:** `localStorage` je Begrenzung. **Ton:** `localStorage` (Lautstärke/Stumm).
- MR-Poster nach Neustart brauchen Anker (S4); bis zum Quest-Test nur als Bild.

## Eingabe, Menü, Ton

- `common/input.ts`: Hände (Trigger, Grip, A/B, Stick), Desktop-Emulation, „Erfassung" des Triggers durch UI.
- `ui/`: `MenuItem`-Modell (Button, Schalter, Zyklus, Stepper), Layout und Treffer (rein), Handgelenk-Panel (Canvas) und DOM-Buttons (Desktop) aus demselben Modell.
- `common/sfx.ts`: Ton **synthetisiert** (Web Audio, keine Dateien), räumlich (HRTF), offline testbar.

## Performance und Speicher (D35)

| Stellschraube | Wert |
|---|---|
| Poster-Textur | höchstens 2048 px je Kante, 1280 px/m |
| Tröpfchen je Segment | ≤ 2.500 (darüber größer, Fläche bleibt) |
| Mipmaps | + 33 % Speicher, nicht bei jedem Flush |
| Undo | 24 Gruppen, 96 MB, zwei Zwischenebenen in Posteröße |
| Messung | M4-Log: Frame (Update/Render-JS), Tröpfchen, Speicher; S2-Stresstest |

Noch nicht gebaut: Kachelung für Poster über 2 m, GPU-Erzeugung der Tröpfchen (beides nur bei Messwerten, die es verlangen).

## Tests und Betrieb

- `npm test`: Unit-Tests (Kernlogik, Geometrie, Tröpfchen, Menülayout). Die XR-Funktion wird in der echten VR-Umgebung (Quest) getestet; die früheren e2e-Tests mit simulierter Quest wurden abgeschafft (langsam, keine Aussagekraft für Handhaltung und Tracking).
- Die Funktion wird auf der echten Quest geprüft (Listen in [SPIKES.md](SPIKES.md)).
- Deployment: [DEPLOY.md](DEPLOY.md).

## Farbpalette

`src/data/palette.json` ist die einzige Quelle der Dosenfarben (18, je Farbe eine Dose im Regal: drei Reihen zu sechs). Grundfarben tragen nur `hex`, Mischfarben zusätzlich ein Rezept
`mix: [[id, Gewicht], …]` (Beispiel: Hellblau = 2 × Blau + 1 × Weiß). `node scripts/palette-mix.mjs --write` rechnet die Mischung im OKLab-Raum und schreibt `hex`;
ohne `--write` prüft das Skript (läuft in der CI: `npm run check:palette`), ob `hex` zum Rezept passt und ob alle Farben mindestens ΔE 0,07 auseinander liegen.
Neue Farbe: Eintrag in die Datei, Skript mit `--write`, Test `shelf.test.ts` (Zahl der Slots) anpassen. Das Regal baut die Reihen aus der Länge der Liste.
