# M0 – Spikes (WebXR-Machbarkeit auf Quest 3)

Ziel: Vier Fragen beantworten, bevor M1 startet (Entscheidungsgate in `docs/PLAN.md`, Abschnitt 2).
Der Code liegt in `src/spikes/`, gemeinsame Bausteine in `src/common/`.

## Starten

Am einfachsten über die bereitgestellte Seite (nach Einrichtung siehe `docs/DEPLOY.md`): `https://artizzzt.msmr.co/#s1` auf der Quest öffnen.
Lokal:

```bash
npm install
npm run dev        # https://<LAN-IP>:5173  (self-signed, Warnung im Quest Browser bestätigen)
```
Alternative ohne Zertifikatswarnung: Quest per USB mit dem Rechner verbinden, `adb reverse tcp:5173 tcp:5173`
und im Quest Browser `https://localhost:5173` öffnen.

Startseite → Spike wählen (`#s1` … `#s4`) → **Enter AR**. In AR zeigt das linke Handgelenk (linker Controller)
ein Log-/Statuspanel; alle mit `ERGEBNIS` beginnenden Zeilen sind die Messwerte für die Tabelle unten.
Beim Session-Start schreibt die App außerdem die tatsächlich verfügbaren WebXR-Klassenmitglieder ins Log
(`API XRSession: …`). Das ist die Quelle der Wahrheit dafür, was dieser Browser kann.

Remote-Debugging am Rechner: Quest per USB, in Chrome `chrome://inspect/#devices` → Konsole des Quest Browsers.
Desktop-Test (ohne Headset): Seite normal öffnen; Maus = rechter Controller, Tasten `A`, `B`, `G` (Grip), `T` (linker Trigger).

## Eingaben (Quest Touch)

| Eingabe | Aktion |
|---|---|
| Rechter Trigger | sprühen / Auswahl / Anchor setzen (je Spike) |
| A / B (rechts) | siehe Hilfetext im jeweiligen Spike |
| Rechter Grip | S3: Jitter messen |
| Linker Trigger | S2: Stresstest an/aus |

## S1 – Wand-Erkennung
**Frage:** Liefert der Quest Browser brauchbare Wandebenen (`plane-detection`, Fallback `hit-test`)?
**Vorbereitung:** Auf der Quest Raum-Setup (Space Setup) durchführen, Raumdaten-Berechtigung erlauben.
**Ablauf:** AR starten, Wand ansehen, Trigger auf Wandebene, 60 s ruhig bleiben, dann den Raum durchlaufen.
**Messwerte:** Anzahl/Label der Ebenen, Wandgröße, Neigung gegen das Lot, `Offset max` und `Normale max` (Drift der
gewählten Ebene), Update-Häufigkeit, Abweichung `hit-test Δ` zum eigenen Strahl-Ebenen-Schnitt.
**Bestanden, wenn:** Wand wird als vertikale Ebene erkannt, Offset-Drift < 5 mm, Normalendrift < 0,5°, Neigung < 2°.
**Fällt durch → Fallback:** nur `hit-test` oder manuelle Wandkalibrierung (3 Punkte per Controller), sonst nativer Pfad für die Wanderkennung.

## S2 – Segment-Rendering
**Frage:** Hält die Quest mit Kapsel-Segmenten 72 Hz auf einem 2048-px-Poster?
**Ablauf:** In AR sprühen (Cap mit B wechseln), dann linker Trigger = Stresstest. Segmente/Frame mit dem rechten Stick
von 400 aus hochfahren, bis Frames > 13,8 ms; linken Trigger erneut drücken → `ERGEBNIS S2`.
**Messwerte:** fps, Frame-ms (avg/p95/max) mit und ohne Stress, ggf. GPU-ms (wenn `EXT_disjoint_timer_query_webgl2` da ist).
**Bestanden, wenn:** ≥ 400 Segmente/Frame bei 72 Hz stabil (p95 < 13,8 ms). Schnelle Striche bleiben lückenlos.
**Qualität prüfen:** Perlenketten/Nähte an Segmentübergängen bei schnellen Kurven, Kantenschärfe der Skinny-Linie.
Die Verbindungen sind pixelgenau getestet (`tests/e2e/painter.test.ts`: gerade, Kurve, 90°-Ecke, Kappen, langsame Bewegung, Verweilen).
Jeder Pixel eines Strichs wird genau einmal gemalt: Ein Segment lässt die Fläche des vorherigen aus und bekommt eine runde Startkappe,
die nur jenseits der Endebene des Vorgängers malt (`Stroke` in `src/common/painter.ts`). Verweilen sammelt Farbe (`1-(1-f)^n`).

## S3 – Controller-Präzision
**Frage:** Wie genau kann man Kanten nah und diagonal nachfahren, und was bringt der One-Euro-Filter?
**Ablauf:** (a) Skinny-Cap, 5–10 cm Abstand, Quadrat, Diagonalen, Kreis nachfahren, je einmal mit Filter aus/mild/stark (B).
(b) Jitter: Grip halten, Controller auf ein Ziel richten und ruhig halten, loslassen → `ERGEBNIS Jitter`.
**Messwerte:** Abweichung roh vs. gefiltert (Ø, rms, p95, max in mm); Jitter-σ roh/gefiltert/Position.
**Bestanden, wenn:** gefilterte rms-Abweichung ≤ 3 mm bei 5–10 cm Abstand; Jitter-σ gefiltert < 1 mm im Stillhalten.
Die Presets (`PRESETS` in `s3-precision.ts`) sind Startwerte und müssen mit Messwerten getunt werden.
**Hinweis:** Die Abweichung ist die Distanz des Sprühmittelpunkts zur Referenzlinie. Mit Hand-Zittern und Tracking-Fehler zusammen.

## S4 – Anchors + Persistenz
**Frage:** Bleibt ein Poster an der echten Wand, auch nach App-Neustart?
**Ablauf:** Trigger an einer markanten Wandecke (Controllerspitze an die Ecke halten). Beenden, Seite neu laden, AR starten.
Orange Würfel = restaurierte Anchors. Abstand zur realen Ecke schätzen oder messen.
**Messwerte:** Welche Persistenz-API existiert (`requestPersistentHandle`, `restorePersistentAnchor`, `persistentAnchors`),
Versatz der Restaurierung in cm, Verhalten nach Geräte-Neustart, nach Verschieben der Raumdaten.
**Bestanden, wenn:** Persistenz-API vorhanden und Versatz < 2 cm.
**Fällt durch → Fallback:** Poster als Bilddatei im Browser speichern und nach Neustart über 2-Punkt-Platzierung neu aufhängen,
oder nativer Pfad (Spatial Anchors via Unity/Meta-SDK).

## Ergebnisse (bitte nach jedem Lauf ausfüllen)

| Spike | Datum | Gerät/Firmware/Browser | Ergebnis | Bestanden? |
|---|---|---|---|---|
| S1 | | | | |
| S2 | | | | |
| S3 | | | | |
| S4 | | | | |

## Bekannte Grenzen des Spike-Codes
- Nur am Desktop getestet (Headless-Chromium, Software-GL). Alle XR-spezifischen Pfade (Controllerpose, Plane Detection, Anchors,
  Offscreen-Rendern während `XRSession`) sind **noch nicht auf einer echten Quest gelaufen**.
- Painter nutzt keine Mipmaps und keine Kachelung (M2).
- Desktop/iPad: Der Strahl geht von der Kamera aus. Für Spotgröße und Deckkraft wird deshalb ein fester Sprühabstand angenommen (S2: 15 cm, S3: 8 cm). Verweilen zählt dort erst nach 3 Frames ohne Bewegung (Zeigerereignisse kommen seltener als Frames).
- Spraymodell und Spray-Parameter sind nur Platzhalter (`src/common/spray.ts`).

## Automatische Tests (ohne Quest)
- `npm test`: Unit-Tests der Kernlogik (`src/core`, Filter, Spraymodell).
- `npm run test:e2e`: simulierte Quest 3 (IWER + synthetischer Raum) in Headless-Chromium. Prüft die XR-Codepfade der Spikes
  (Offscreen-Malen in der Session, Plane Detection/hit-test, Filter im Frame-Loop, Anchor-Persistenz/-Restore).
  Das ist ein Emulator: Er belegt, dass **unser Code** korrekt mit der WebXR-API umgeht, nicht, was der echte Quest Browser liefert.
