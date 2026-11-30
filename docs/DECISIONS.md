# Entscheidungslog

| # | Datum | Entscheidung | Begründung |
|---|---|---|---|
| D1 | 2026-11-29 | Mixed Reality ist der primäre Modus, virtuelle Wand als Fallback | Wunsch des Nutzers |
| D2 | 2026-11-29 | **WebXR zuerst** (TypeScript + Three.js, PWA), nativ nur bei Bedarf | Schnelle Iteration, kein APK nötig; durch Spikes S1–S4 abzusichern |
| D3 | 2026-11-29 | Farbwahl **ausschließlich über Dosenwechsel**, kein Menü | Wunsch des Nutzers |
| D4 | 2026-11-29 | Regal ist ein **Wandregal** an der Posterwand | Wunsch des Nutzers |
| D5 | 2026-11-29 | Strokes als **Kapsel-Segmente** statt Stempel im 25-%-Abstand | Unabhängig von Geschwindigkeit/Canvasgröße, scharfe Kanten |
| D6 | 2026-11-29 | Dosen haben **400 ml** Standardinhalt und gehen leer | Wunsch des Nutzers |
| D7 | 2026-11-29 | Ersatzdosen rücken im Regal nach (Standard), Knappheits-Modus optional | Vorschlag, noch zu bestätigen |
| D8 | 2026-11-29 | Dual-Wield (je eine Dose pro Hand) | Schneller Farbwechsel ohne Regalweg |
| D9 | 2026-11-29 | Caps primär physisch tauschen, Thumbstick-Schnellwechsel optional | Immersion, später ggf. Komfort |
| D10 | 2026-11-29 | Hosting bei netcup (Plesk) unter `artizzzt.msmr.co`. **GitHub baut**, eine Action hängt `dist/` als Commit an den Branch `deploy`, Plesk zieht `deploy` nach `httpdocs` (siehe `docs/DEPLOY.md`) | Die Git-Bereitstellungsaktion erreicht kein Node (`/opt/plesk/node` nicht sichtbar). Der Build in der Plesk-Node.js-Oberfläche funktioniert, ist aber nicht automatisierbar. Keine Force-Pushes, damit Plesks Pull nicht an umgeschriebener Historie scheitert |
| D11 | 2026-11-29 | One-Euro-Presets mit β = 20–50 statt 5 (Geschwindigkeit in m/s) | Simulation zeigt bei β=5 schon 8–14 mm Nachlauf bei 0,1 m/s. Mit echten Quest-Daten nachtunen |
| D12 | 2026-11-29 | Kernlogik (Poster-Mathe, Platzierung, Dosen, Regal) engineunabhängig in `src/core` mit Unit-Tests | Portierbarkeit nach Unity bleibt offen |
| D13 | 2026-11-29 | Strokes: runde Verbindungen ohne Doppelmalen (`Stroke`, Auslassen der Vorgänger-Fläche, Kappe nur jenseits der Endebene), Pixelposition per `gl_FragCoord` | iPad-Test zeigte Nähte und Keile in Kurven. Pixeltests belegen jetzt gleichmäßige Deckkraft auch bei Segmenten kürzer als der Radius |
| D14 | 2026-11-29 | Wände über `WallProvider` (`src/walls`): erkannte Ebenen (MR) und virtueller Raum teilen sich einen Strahl-Ebenen-Code. Nur das Label `wall` ist platzierbar; `window`, `wall art` u. a. werden abgelehnt | Erkenntnis aus S1: die Quest liefert semantische Labels. Ein Poster auf ein Fenster oder Bild ist nie gewollt |
| D15 | 2026-11-29 | Dosen halten solange der Grip gedrückt ist (kein Umschalten), Farbwechsel nur über das Wandregal. Schütteln aus der Controllerposition (`ShakeDetector`, 8-Frame-Fenster, Schwelle 4 m/s²). Test-Verbrauchsmodus 25x für die Quest | Entscheidung D3/D6. Der Testmodus macht „Dose wird leer“ ohne 12 Minuten Sprühen prüfbar |
| D16 | 2026-11-29 | Köpfe: physisch aufstecken (Kopf in einer Hand an die Düse der Dose in der anderen) **und** Thumbstick-Schnellwechsel, beides aktiv. Fan: elliptischer Fleck 3:1, Richtung folgt dem Controller-Roll. Elliptische Pinsel im Painter über eine affine Abbildung (Ellipse → Kreis), dadurch gelten alle Verbindungsregeln unverändert | D9: Schnellwechsel war als optional gedacht, ist für die Tests auf der Quest nützlich. Nach den Tests entscheiden, ob er bleibt oder abschaltbar wird |
| D17 | 2026-11-30 | Undo per **Strichprotokoll mit Wiederholung** (72 Byte je Segment, Seeds gespeichert → pixelgleich) statt Bild-Snapshots (16 MB). Tiefe 24 Gruppen, ältere werden in einen Checkpoint eingebrannt. Leeren ist ein rückgängig zu machender Eintrag. Drips gehören zur Gruppe ihres Strichs | Speicher im Browser auf der Quest. Bei zwei Händen gleichzeitig wird beim Wiederholen strichweise gezeichnet (nicht verschachtelt): bei überlappenden Strichen verschiedener Farben kann die Reihenfolge minimal abweichen |
| D18 | 2026-11-30 | Drips: Nässe-Karte (Zellen ≈ 1 cm), Schwelle 12, Trocknung 6/s, Tropfen laufen ca. 2 cm/s, höchstens ca. 10 cm. Startwerte, auf der Quest nachstellen | Plan Abschnitt 7 |
| D19 | 2026-11-30 | Galerie in **IndexedDB** (PNG transparent + Vorschau + Lage). Wiederherstellen nur im virtuellen Raum, MR-Poster nur als PNG, bis die Raum-Anker (S4) belegt sind. Speichern: Stick nach oben und automatisch beim Entfernen eines bemalten Posters. Export: PNG mit Papierfarbe, Download über die Galerie-Seite (in der XR-Session lässt sich nicht zuverlässig herunterladen) | Quest-Browser kann in einer Immersive-Session keinen Download auslösen, und die Koordinaten der echten Wand ändern sich je Sitzung |
| D20 | 2026-11-30 | **Kegel-Pinsel** für runde Köpfe: Der Fleck ist die schräge Schnittebene des Sprühkegels, berechnet pro Wandpunkt (Profil(θ) · cos φ / d²) aus der echten Düsenpose. Nicht-runde Köpfe (Fan) bleiben vorerst beim elliptischen Fleck und werden danach als Sonderfall des Kegelmodells behandelt. Die Reichweite ist auf 60 cm begrenzt | Rückmeldung zur Neigung: Kante auf der Düsen-nahen Seite wird scharf. Ein verformter Kreis reicht nicht, der Fleck ist asymmetrisch und seine Mitte liegt jenseits des Achsen-Treffpunkts |
| D21 | 2026-11-30 | Flache Winkel (30°, 20°, 10° zur Wand) sind gegen die Formel getestet: nahe Kante h·tan(α−β) ±2 px, Farbe an der Achse = flow·cos α, dichteste Stelle auf der nahen Seite, Spur wird mit flacherem Winkel länger (bei 10° und Fat durch die 60-cm-Grenze gekappt). **Bekannte Grenze:** Bei sehr flachem Winkel (≈10°) und gekrümmten Strichen (Radius ≲ 20 cm) moduliert die Verbindungslogik (Senkrechte an den Gelenken) den dünnen fernen Auslauf um bis zu ±40 % des dortigen Werts (≈ 6 von 255 Stufen, in ca. 9 cm Abstand zur Spur). Gerade Striche und 30° sind unauffällig. Mögliche Verbesserung: Winkelhalbierende an den Gelenken (setzt einen Frame Verzögerung voraus) | Messung mit sinusförmigem Strich, siehe docs/SPIKES.md. Erst auf der Quest beurteilen, ob es sichtbar stört |
| D22 | 2026-11-30 | Ton **synthetisiert** (Web Audio, keine Audiodateien), räumlich (HRTF) an der Quelle. Die Klangerzeugung läuft auf einer beliebigen `BaseAudioContext` und wird offline gerendert und gemessen. Spikes melden nur Ereignisse (`Sfx`-Schnittstelle, `RecordingSfx` für Tests). Master = reiner Spitzenbegrenzer (Schwelle −2 dB), kein Kompressor mit Standardwerten. Zischen je Kopf über `sound` in `caps.json` | Keine Dateien zu pflegen, volle Kontrolle über Druck/Füllstand/Kopf, und der Klang ist ohne Hörprobe prüfbar. Der Browser startet Ton erst nach einer Geste, deshalb `resume()` beim Klick auf „Enter AR/VR“ |
| D23 | 2026-11-30 | **Handgelenk-Menü** statt Spezialtasten: Panel am linken Controller, nur bei Blick sichtbar, Bedienung mit rechtem Strahl + Trigger (Trigger wird dem Menü „erfasst“), Menü/Log per linkem X; gleiche Einträge (`MenuItem`-Modell) als DOM-Buttons am Desktop/iPad | Tastenbelegung wurde eng; ein Datenmodell für beide Oberflächen hält die iPad-Arbeit klein und macht Menüaktionen testbar. M4 linkes X/Y entfallen; übrige Kürzel bleiben bis zum Quest-Test |

## Erkenntnisse aus den automatischen Tests (Emulator, noch nicht Quest)
- Plane-Detection liefert **semantische Labels** (`wall`, `window`, `wall art`, `ceiling`, `table`, …). Für die Poster-Platzierung sollten
  nur `wall` (bzw. unlabeled vertikale) Ebenen gültig sein; Fenster und Bilder mit Warnung oder gar nicht. In M1 berücksichtigen.
- hit-test gegen Meshes trifft Objekte vor der Wand (z. B. 20 cm); für die Platzierung deshalb den Strahl gegen die gewählte Wandebene schneiden, nicht gegen den hit-test.
- Interpolierte Pixelpositionen (`varying`) sind auf der GPU nur ~0,004 px genau: Zwei Segmente entscheiden an ihrer gemeinsamen Grenze dann unterschiedlich (Lücken/Doppelpixel). `gl_FragCoord` ist exakt.
- Ein Web-Audio-`DynamicsCompressor` mit Standardwerten (Schwelle −24 dB, weiches Knie) drückt schon normale Pegel zusammen: Das Zischen wurde dadurch fast unabhängig vom Trigger-Druck. Für Pegelunterschiede nur als Begrenzer nahe Vollaussteuerung einsetzen.
- Software-GL rendert nur ~10 fps. Zeitbasierte Verfahren (Schütteln, Filter) sind dort nicht aussagekräftig. Sie haben Unit-Tests bei 72 Hz, und die E2E-Tests nutzen feste Frame-Zeit.
- Offscreen-Malen in eine RenderTarget-Textur während einer `XRSession` funktioniert (xr.enabled kurz abschalten).

## Offene Fragen
0. Plesk umstellen: Branch `deploy`, Bereitstellungspfad `httpdocs`, zusätzliche Aktion entfernen (siehe docs/DEPLOY.md).
1. WebXR-Funktionsumfang auf Quest 3 (Plane Detection, Anchor-Persistenz): per Spike prüfen (M0).
2. Distribution: nur Link/PWA oder Store? Falls Store → APK/PWA-Wrapper prüfen.
3. Look: realistisch oder leicht stilisiert? (Default: leicht stilisiert)
4. Knappheits-Modus: Standard aus oder an?
5. Hand-Tracking: vorerst nein (Analog-Trigger ist beim Sprühen entscheidend).
6. GitHub-Repo: `01msmr/kan-artizzzt` (Langname: Kan Artizzzt).
