# Kan Artizzzt – Gesamtplan (v2)

Stand: 2026-11-30 · Status: umgesetzt (außer wenigen offenen Punkten), Test auf der echten Quest steht aus. Dieser Plan ist die ursprüngliche Planung; was später entschieden oder anders gebaut wurde, steht in `docs/DECISIONS.md`, die Bedienung in `docs/BEDIENUNG.md`, der Aufbau in `docs/ARCHITEKTUR.md`.

## Stand der Umsetzung

| # | Stand | Anmerkung |
|---|---|---|
| M0 | ✔ Code, **Quest-Messung offen** | S1–S4 als Spikes (`#s1`…`#s4`) |
| M1 | ✔ | Poster-Platzierung, Wände in AR und VR (D33/D34) |
| M2–M3 | ✔ | Segmente, dann **Tröpfchen-Spray** (D26), Dose in der Hand (D32), Ton (D22) |
| M4 | ✔ | Regal, Dosenwechsel; **eine Dose zur Zeit** statt Dual-Wield (D29) |
| M5 | ✔ | Füllmenge, Leerlaufen, Nachschub/Knappheit, Schütteln |
| M6 | ✔ | Köpfe Skinny/Standard/Fat/Fan/Soft |
| M7 | ✔ | Drips, Undo mit Ebenen (D27), Export, Galerie, Persistenz (MR-Poster brauchen Anker/S4) |
| M8 | ✔ teilweise | **Schablonen** (D29), Vorzeichnung (D28); Lineal/Malerkrepp gehen in den Schablonen auf |
| neu | ✔ | Marker-Wand mit Mappe und Skalen (D24/D25), Ecken-Regeln (D31), Handgelenk-Menü (D23), Performance-Messung (D35) |

Offen: Quest-Tests, Kachelung > 2 m, Zeit-Mindmap der Historie, Fan als Sonderfall des Tröpfchenmodells, Schablonen-Extras (Lochformen, Buchstaben, Wellenkante), GPU-Erzeugung der Tröpfchen. Liste: Abschnitt „Offene Fragen“ in `docs/DECISIONS.md`.

## 1. Vision

Eine Mixed-Reality-App für Meta Quest 3/3S. Der Nutzer ist Sprayer:
1. Er markiert an einer (echten) Wand zwei Punkte (links oben, rechts unten). Dazwischen entsteht ein Poster-Rechteck, befestigt mit vier Klebestreifen.
2. Neben dem Poster hängt ein **Wandregal** mit Farbdosen und Sprühköpfen.
3. Mit dem Controller sprüht er wie mit einer echten Dose. **Die Farbe wählt er ausschließlich, indem er eine andere Dose greift.**
4. Dosen haben eine reale Füllmenge und gehen leer.

## 2. Plattform: WebXR zuerst, nativ nur bei Bedarf

**Entscheidung (vorläufig, durch Spikes abzusichern): WebXR (Quest Browser) mit TypeScript + Three.js, gehostet per HTTPS, als PWA installierbar.**

Warum kein APK als Default:
- Kein Build-/Sideload-Zyklus: URL öffnen, Hot Reload, schnelle Iteration. Teilen per Link.
- Die App ist rendertechnisch einfach (ein Poster, ein Regal, GPU-Strokes in eine Textur). WebGL2 reicht.
- WebXR bietet, was wir brauchen: `immersive-ar` (Passthrough), volle 6DoF-Controllerposen, Analog-Trigger (Gamepad), Haptik, Hit-Test, Plane Detection, Anchors.

Warum ein APK (Unity/Native) trotzdem später sinnvoll sein kann:
- MRUK mit semantischen Raumdaten und stabilere Scene-/Anchor-Persistenz über Sessions.
- Mehr Performance-Spielraum und Kontrolle (Foveation, Audio-Latenz, Haptik-Feinsteuerung).
- Quest-Store-Distribution (hier prüfen, ob PWA/TWA-Wrapper reicht).

**Spike-Gate (Meilenstein M0):** Wenn S1–S4 (siehe Abschnitt 10) bestehen, bleiben wir bei WebXR. Bestehen S1 oder S4 nicht (Wand-Erkennung/Persistenz), wechseln wir für diese Teile auf Unity/Meta-SDK. Die Poster-/Mal-/Dosen-Logik ist so geschnitten, dass sie portierbar bleibt (siehe Abschnitt 8).

Zielgeräte: Quest 3 / 3S (MR). Quest 2/Pro nur mit virtueller Wand (Fallback).

## 3. Wand-Modi (Interface `WallProvider`)

- **MR (primär):** Echte Wand per WebXR Plane Detection (Fallback: Hit-Test auf vertikale Fläche). Ergebnis: Ebene (Punkt + Normale).
- **Virtuell (Fallback/Test/Desktop-Emulator):** Gerenderte Studiowand.

Beide liefern nur eine Ebene. Der Rest der App ist davon unabhängig. Poster und Regal werden per Anchor an der Wand verankert (soweit Plattform erlaubt).

## 4. Nutzerfluss

```
Start → Wand erkennen/wählen → Poster aufziehen (2 Punkte) → Regal anbringen → Sprühen
                                      ↑                                         │
                                      └──── "Neues Poster" / Export ────────────┘
```

### 4.1 Poster (Zwei-Punkt-Tool)
1. Ray + Reticle auf die Wand. **Trigger:** Punkt A (links oben), Pin erscheint. Live-Preview-Rechteck folgt dem Ray.
2. **Trigger:** Punkt B (rechts unten). Rechteck wird bestätigt.
3. **Grip** bricht ab. Thumbstick schaltet Seitenverhältnis-Presets (frei / A-Format / 16:9 / 1:1).
4. Vier Klebestreifen „klatschen“ auf die Ecken (Sound + Animation). Danach per Eck-Handles nachziehbar.

Mathe (Wand-Koordinaten):
```ts
const up = projectOnPlane(WORLD_UP, n).normalize();   // Wand-"oben"
const right = cross(up, n).normalize();               // Vorzeichen so, dass dot(B-A,right) > 0
const d = B.clone().sub(A);                           // B vorher auf Ebene von A projizieren
const w = Math.abs(d.dot(right)), h = Math.abs(d.dot(up));
const center = A.clone().addScaledVector(right, d.dot(right)/2).addScaledVector(up, d.dot(up)/2);
// Poster: Position = center + n*0.003 (gegen Z-Fighting), Rotation = lookRotation(-n, up)
```
Das Rechteck ist immer gravitationsausgerichtet. Min. 20 cm, Max. ca. 2 m pro Seite (einstellbar).

### 4.2 Wandregal
- Ein **Wandregal**, an derselben Wandebene befestigt wie das Poster (Anchor). Automatischer Vorschlag neben dem Poster (Seite nach Händigkeit, ~20–40 cm Abstand, Brusthöhe), Nutzer bestätigt oder verschiebt per Grab.
- Obere Böden: 12 Farbdosen (stehend, mit Rückschiene). Unterer Boden/Leiste: Sprühköpfe (Caps).
- Dosen sind ein **verbrauchbares Gut**: Nimmt man eine Dose, rückt eine neue volle gleicher Farbe nach (Standard) – optionaler „Knappheits-Modus“ mit begrenztem Vorrat.
- Leere Dosen kommen in einen Eimer/Mülleimer unter dem Regal (oder fallen auf den Boden und verschwinden).

### 4.3 Bedienung (Touch Plus, Rechtshänder-Default, spiegelbar)

| Eingabe | Aktion |
|---|---|
| **Trigger (analog)** | Sprühen. Druck → Durchfluss, Haptik und Zischen skalieren mit. |
| **Grip** | Dose / Cap greifen, halten, zurückstellen |
| **Schütteln** | Controller-Beschleunigung → Rassel-Sound; ungeschüttelt spuckt die Dose anfangs |
| **A / X** | Undo (halten = Redo) |
| **Handgelenk-Menü (links, Blick + rechter Strahl)** | Poster-Optionen: Neues Poster, Speichern, Größe, Einstellungen (umgesetzt, D23) |
| **Thumbstick** | Frei für Cap-Schnellwechsel (optionale Einstellung) |

**Farbwahl nur über Dosenwechsel.** Es gibt kein Farbmenü und keine Thumbstick-Farbauswahl.
**Dual-Wield:** Der Nutzer kann in jeder Hand eine Dose halten und so schnell zwischen zwei Farben wechseln, ohne zum Regal zu gehen. Sprühen geht mit jeder Hand (jeweiliger Trigger).

**Caps wechseln:** Primär physisch (Cap vom Regal in der einen Hand, Dose in der anderen, aufstecken, Snap + Klick). Optional später Schnellwechsel per Thumbstick.

## 5. Dosen-Mechanik

Jede Dose ist ein Objekt mit Zustand (`CanState`):
- `color`, `volumeMl` (Start: **400 ml**, Standard-Spraydosengröße), `pressure` (0..1), `shaken` (0..1), `cap`.

**Verbrauch:**
- Verbrauch pro Sekunde = `flowRate(cap) * triggerPressure`. Startwerte (konfigurierbar): Skinny ≈ 0,3 ml/s, Standard ≈ 0,55 ml/s, Fat ≈ 1,2 ml/s. Damit hält eine Dose mit Standard-Cap etwa 12 Minuten Dauersprühen.
- Zwei Modi: **Realistisch** (echte Verbrauchswerte) und **Spaß** (z. B. halber Verbrauch).
- Druckabfall bei < ~10 % Restinhalt: Fluss sinkt, Stottern/Spucken. Bei 0 ml: nur noch Zischen, keine Farbe.

**Feedback:**
- Füllstand sichtbar (Fensterstreifen oder Anzeige an der Dose).
- Rassel-Sound ändert sich mit dem Füllstand (hohl bei wenig Inhalt).
- Schütteln: ungeschüttelt → kurzer Spuckstart und blassere Farbe. Optional abschaltbar.

**Zustand/Persistenz:** `CanState` wird pro Session gespeichert (Füllstände, Regalbestand).

## 6. Sprühköpfe (Caps, Daten statt Code)

| Cap | Winkel | Form | Besonderheit |
|---|---|---|---|
| Skinny | ~3° | rund, scharf | Linien, Details |
| Standard | ~8° | rund, weich | Allrounder |
| Fat | ~18° | rund, gesprenkelt | Flächen, hoher Verbrauch |
| Fan | ~15° | oval | Ausrichtung folgt dem Controller-Roll |
| Soft/Dither | ~10° | Rauschmaske | Verläufe, Textur |

Parameter pro Cap: `coneAngle`, `flowRate`, `brushMask`, `ovalAspect`, `noiseScale`, `dripFactor`. Neue Köpfe = Datenfile.

## 7. Mal-Technik

**Canvas:** Eine Textur pro Poster (RGBA8), Dichte ca. 8–10 px/cm. Bis 2048×2048 eine Textur; größere Poster in Kacheln (z. B. 2×2 oder sparse Tiles).

**Treffer:** Schnitt Düsenstrahl ↔ Posterebene **analytisch** (kein MeshCollider):
`uv = (dot(hit−center, right)/w + .5, dot(hit−center, up)/h + .5)`.

**Strokes als Segmente, nicht als Stempel.** Statt Stempel im festen Abstand (bei Geschwindigkeit/großem Canvas Lücken und Scalloping) wird pro Frame **ein Segment vom letzten zum aktuellen Treffer** gerendert:
- Ein Quad pro Segment, im Fragment-Shader Abstand Punkt↔Segment (Kapsel-SDF) mit linear interpoliertem Radius (r0→r1, weil sich die Distanz ändert).
- Kein Abstandsproblem, Kosten unabhängig von der Geschwindigkeit, scharfe Kanten sauber.
- Bei Kurven: Catmull-Rom über die letzten 3–4 Samples (und Posen-Prädiktion), damit 72-Hz-Polylinien keine Ecken schneiden.
- Farbmenge pro Segment ∝ `flow * dt` (schnelle Bewegung = dünner, wie in echt).
- Sprüh-Körnung über texelfestes Hash-Rauschen × Frame-Seed (kein Doppelzählen an Segmentübergängen).

**Geneigte Dose (Kegelschnitt):** Der Sprühstrahl ist ein Kegel (Spitze = Düse, halber Öffnungswinkel β). Trifft die Achse die Wand unter dem Winkel α zur Normale,
ist der Fleck die schräge Schnittebene des Kegels bei Düsenhöhe h: nahe Kante h·tan(α−β), ferne Kante h·tan(α+β) (vom Fußpunkt der Düse aus), offen ab α+β ≥ 90°.
Der Treffpunkt der Achse liegt nicht in der Mitte des Flecks. Pro Wandpunkt wird der Strahl von der Düse dorthin gerechnet: Farbmenge ∝ Profil(θ/β) · cos φ / d²
(θ Winkel zur Achse, φ Auftreffwinkel, d Abstand). Daraus folgen von selbst: die **nahe Kante ist scharf** (dichter an der Düse, derselbe Winkel ist eine kürzere Strecke),
die **ferne weich und dünn**, die Mitte verschoben. Pose = Düsenposition aus dem Controllerstrahl (`src/common/cone.ts`), Pinsel im Shader (`src/common/painter.ts`).
Runde Köpfe nutzen diesen Pinsel, nicht-runde (Fan) folgen als Sonderfall.

**Genauigkeit für scharfe Kanten (nah + diagonal):**
- **One-Euro-Filter** auf der Düsenpose: bei langsamer Bewegung stark glätten, bei schneller kaum.
- **Aim-Hilfe:** feiner Zielpunkt/Ring auf dem Poster, der den Sprühradius zeigt (abschaltbar).
- **Idealabstand** 5–10 cm für Linien, Skinny-Cap → ~2–5 mm Linienbreite.
- **Masking-Tape-Tool (Phase 2):** Der Nutzer klebt per Zwei-Punkt-Tool Tape-Streifen. Farbe bleibt hinter dem Tape aus (Stencil-Maske). So entstehen perfekte Kanten, auch diagonal. Dazu ein Lineal mit Snap.
- Ehrlich: Sub-Millimeter freihändig ist wegen Tracking-Jitter (~1–3 mm) und Handzittern unrealistisch. Wir testen das in Spike S3 mit Quadrat-/Diagonal-Testszene und messen die Abweichung.

**Drips (Phase 2):** Wetness-Map (R8). Bei Überschreiten eines Schwellwerts rinnt Farbe nach unten.

**Undo:** Ring-Buffer kleiner Snapshots (5–8) oder Stroke-Replay mit deterministischem Seed. Auf Quest vermutlich Replay.

**Export:** PNG (Download/Share). Galerie vergangener Poster in der App (IndexedDB).

## 8. Architektur (portabel gehalten)

```
core/        AppState, Settings, Events, SaveSystem (IndexedDB)
xr/          Session, InputRouter (Aktionen), HapticsService, PoseFilter (One-Euro)
walls/       WallProvider → MRWall (Plane Detection/Hit-Test), VirtualWall
placement/   PosterPlacementTool (Idle→PickA→PickB→Adjust→Done), PosterFactory
poster/      PosterCanvas (Textur, Mesh, Tape), PosterHandles
spray/       SprayCan, SprayEmitter (Kegel/Distanz/Druck), PaintRenderer (Segmente)
data/        CanColor, NozzleCap, Palette (JSON)
shelf/       WallShelf, Slot, Snap/Hover, CapTray, TrashBin
ui/          HUD (Füllstand), WristMenu, Poster-Optionen
audio/       Hiss, Rattle (füllstandsabhängig), Cap-Klick, Tape-Slap
```
Kommunikation über Events. `SprayEmitter` kennt nur Farbe + Cap + Pressure. Logik (placement, spray, can-state) ist engineunabhängig, damit ein Wechsel nach Unity möglich bleibt.

## 9. Performance-Budget (Quest 3)
- 72 Hz stabil (13,8 ms/Frame), ≤ ~150 Draw Calls, keine GC-Allokationen im Frame-Loop.
- Malen: 1 Segment-Draw pro aktivem Strich/Frame, Mips nur bei Änderung.
- Texturspeicher: 2048² RGBA8 ≈ 16 MB (+ Mips ≈ 21 MB), Undo einrechnen.
- Fixed Foveation und Framebuffer-Scale per WebXR Layer setzen.

## 10. Meilensteine

**M0 – Spikes (Entscheidung WebXR vs. nativ)**
- S1: Wandebene per Plane Detection/Hit-Test auf Quest 3, Genauigkeit und Stabilität.
- S2: Segment-Shader in WebGL2: 72 Hz bei schnellem Malen, großes Poster.
- S3: Controller-Präzision: Quadrat-/Diagonal-Testszene, Jitter messen, One-Euro abstimmen.
- S4: Anchor-Persistenz über Sessions in WebXR.

| # | Ergebnis | Fertig, wenn … |
|---|---|---|
| M1 | Poster-Platzierung (2 Punkte, Tape, Handles) | Rechteck sitzt exakt auf der Wand |
| M2 | Mal-Kern: Segment-Rendering, Interpolation | Linien sauber, 72 Hz |
| M3 | Dose in der Hand, Distanz-Look, Sound/Haptik | Fühlt sich wie Sprühen an |
| M4 | Wandregal, Dosenwechsel, Dual-Wield | Farbwechsel < 1 s |
| M5 | Füllmenge, Leerlaufen, Ersatzdosen, Schütteln | Dose leert sich nach Standard-Inhalt |
| M6 | Caps (Skinny/Standard/Fat/Fan/Soft) | 5 Caps unterscheidbar |
| M7 | Drips, Undo, Export, Galerie, Persistenz | Poster überleben Neustart |
| M8 | Masking-Tape/Lineal | Diagonale scharfe Kanten möglich |

## 11. Risiken
- **Plane-Detection-Qualität/Verfügbarkeit** im Quest Browser: Raumeinrichtung nötig; Fallback virtuelle Wand.
- **Controller-Tracking** an der Wand (Selbstverdeckung, Jitter): Filter, Distanz-Clamping.
- **Anchor-Persistenz in WebXR** begrenzt: ggf. nativer Pfad.
- **Z-Fighting/Aliasing:** 3 mm Offset, Mipmaps, Anisotropie.
- **Speicher im Browser:** Texturgrößen und Undo konservativ halten.
- **Quest 2/Pro:** nur virtueller Modus.
