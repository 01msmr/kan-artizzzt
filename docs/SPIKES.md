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

## M1 – Poster-Platzierung (`#m1`)
**Frage:** Lässt sich ein Poster mit zwei Punkten sauber an eine (echte) Wand hängen?
**Ablauf:** AR starten. Mit dem rechten Controller auf eine Wand zielen, **Trigger** setzt Punkt A (links oben), dann Punkt B (rechts unten).
Die grüne Vorschau zeigt das Rechteck, rot heißt ungültig (zu klein, andere Wand, Fenster/Bild). **B** wechselt das Seitenverhältnis,
**Grip** bricht ab. Nach dem Aufhängen ziehen **Grip an einer Ecke** die Größe (nur solange nicht bemalt), **Trigger** sprüht, **A** leert das Poster,
**Grip** daneben entfernt es.
**Prüfen (echte Quest):** Sitzt das Poster plan an der echten Wand (kein sichtbarer Versatz/Schweben)? Werden Fenster und Bilder abgelehnt, echte Wände angenommen?
Stimmt die Größe mit einem Maßband (Poster 1 m breit = 1 m)? Wie verhält sich die Wandebene bei Kopfbewegung (Drift)?
**Ohne Raum-Setup/ohne `plane-detection`** läuft derselbe Spike im virtuellen Raum (Ziegelwände, ein Fenster und ein Bild zum Ablehnen).
**Automatisch getestet** (`tests/e2e/m1.test.ts`, `src/walls/planes.test.ts`, `src/core/*`): Lage/Größe exakt, abgelehnte Flächen, Eck-Griffe,
Sprühen auf gedrehter Wand (UV nicht gespiegelt), MR mit erkannten Ebenen des simulierten Wohnzimmers (Ecken in der Wandebene ±2 mm).

## M4–M6 – Wandregal, Dosen und Köpfe (`#m4`)
**Frage:** Fühlt sich Dosen-Greifen, -Wechseln und -Leersprühen am Wandregal richtig an?
**Ablauf:** AR starten, Poster wie in M1 aufhängen, dann erscheint rechts daneben das Wandregal (12 Dosen, Eimer darunter).
- **Grip halten** an einer Dose = nehmen und halten. Die Farbe ist die der Dose, es gibt keine andere Farbwahl.
- **Grip loslassen:** am Regal einrasten (angebrochene Dose in ihren Slot), im Eimer entsorgen, sonst fällt die Dose und kommt nach 3 s zurück (leer: weg).
- **Trigger** sprüht, der Füllstand sinkt (Fenster an der Dose und Anzeige im Panel). Die Dose **schütteln** (Controller schnell auf und ab), sonst spuckt sie und deckt schwächer.
- **Beide Hände** können je eine Dose halten, Sprühen geht pro Hand.
- **Menü am linken Handgelenk** (siehe unten): Verbrauch (realistisch 1x / Spaß 0,5x / **Test 25x**: Dose in ca. 30 s leer) und Knappheit (begrenzter Vorrat statt Nachschub). Die frühere Belegung linkes X/Y entfällt.
- **Köpfe (M6):** Auf dem untersten Brett liegen fünf Köpfe (Skinny, Standard, Fat, Fan, Soft). Dose in der einen Hand halten, mit der anderen Hand **Grip an einem Kopf**,
  den Kopf **an die Düse der Dose halten** (unter 3,5 cm, kurz verharren) = aufgesteckt, Haptik in beiden Händen. Woanders losgelassen verschwindet der Kopf zurück aufs Tablett.
  **Schnellwechsel:** Thumbstick links/rechts an der Hand mit der Dose schaltet durch die Köpfe (Desktop: Q/E).
  **Fan:** malt einen länglichen Fleck (3:1), dessen Richtung dem **Controller-Roll** folgt (Controller um die Strahlachse drehen).
- **Dose neigen (Kegel-Pinsel):** Hältst du die Dose schräg zur Wand, wird der Fleck zur schrägen Schnittebene des Sprühkegels: Der Rand auf der Seite, die der Düse näher ist, wird **scharf**, die abgewandte Seite weich, breit und dünner. Senkrecht ist der Fleck rund. Gilt für Skinny, Standard, Fat, Soft; der Fan-Kopf (Controller-Roll) folgt als Sonderfall. Am Desktop immer senkrecht.
- **Rechts B:** Poster samt Regal entfernen.
- **Undo/Redo (M7a, Ebenen, D27):** **A** = rückgängig (Strich samt seinen Drips), **Stick-Klick rechts** = wiederholen. Es wird nichts neu gezeichnet, nur Ebenen aufgelegt: sofort auch nach langem Sprühen. „Poster leeren" gibt es nicht mehr (D24): Poster abziehen und zerknüllen.
  Während des Sprühens ist Undo gesperrt. Desktop: A, R (wiederholen).
- **Drips (M7a):** Zu viel Farbe an einer Stelle (zu nah, zu langsam, zu lange; dicke Köpfe eher als dünne) läuft als Tropfen nach unten.
  Fat/Fan laufen leicht, Standard/Soft seltener, Skinny kaum. Werte: `dripFactor` je Kopf in `src/data/caps.json`, Schwelle/Trocknung in `src/common/drips.ts`.
- **Speichern, Galerie, Export (M7b):** **Stick nach oben** (rechts) speichert das Poster in die Galerie (Desktop: K). Das Entfernen eines **bemalten** Posters speichert automatisch.
  Die Seite **`/#gallery`** zeigt alle gespeicherten Poster mit Vorschau, **PNG herunterladen** (mit Papierhintergrund, fertig zum Teilen), **Löschen** (mit Rückfrage)
  und **Fortsetzen** (öffnet `#m4?restore=<id>` und hängt das Poster an derselben Stelle wieder auf, Undo-Verlauf beginnt neu).
  **Poster im echten Raum (MR)** lassen sich nur als PNG laden: Ihre Koordinaten gelten nur in der Sitzung, in der sie entstanden. Fortsetzen im echten Raum folgt mit den Raum-Ankern (S4).
- **Ton:** Alles synthetisiert und räumlich (HRTF) an der Quelle: **Zischen** an der Düse (Lautstärke folgt dem Trigger-Druck, dicke Köpfe tief und laut, dünne hell und leise, **leere Dose** nur Treibgas, **ungeschüttelt oder wenig Druck** spuckt),
  **Rasseln** beim Schütteln (leere Dose heller und klingend), **Klick** beim Aufstecken, **Tick** beim Kopfwechsel/Undo, **Klonk** beim Greifen und Einrasten, **Blech** im Eimer, **Aufprall** am Boden, **Pin-Tock** und vier versetzte **Klatscher** beim Aufhängen,
  **Brummen** bei abgelehnter Fläche, **Ding** beim Speichern. Lautstärke 0,7 (gespeichert), Desktop: **M** schaltet stumm. Der Ton startet nach „Enter AR/VR“ (Browser-Regel: erst nach einer Geste).
**Prüfen (echte Quest, Ton):** Startet der Ton nach „Enter AR“? Passt die Lautstärke, wirkt die Richtung (Zischen an der Düse, Klatscher an den Ecken)? Fühlt sich das Zischen druckabhängig natürlich an? Erkennt man am Rasseln, ob die Dose voll oder fast leer ist? Gibt es Knackser oder Verzögerung?
**Prüfen (echte Quest, Neigung):** Lässt sich mit geneigter Dose eine scharfe Kante ziehen (nahe Seite entlang der Linie führen)? Wirkt die Wirkung der Neigung natürlich, nicht zu stark oder zu schwach (Neigung 30–60°)? Wird die ferne Seite bei sehr flachem Winkel (10° zur Wand) zu lang (Obergrenze 60 cm), und stört der dünne Auslauf bei gekrümmten Strichen (siehe D21)?
**Prüfen (echte Quest):** Läuft Farbe bei zu langem Verweilen sichtbar nach unten, aber nicht bei normalem Sprühen? Ist die Undo-Taste (A) gut erreichbar, ohne aus Versehen auszulösen? Greift man auf Anhieb (Greifradius 10 cm)? Stimmt die Höhe des Regals (obere Reihe ca. 1,45 m)? Wird Schütteln zuverlässig erkannt und nicht
beim normalen Bewegen ausgelöst? Ist die Ausrichtung der Dose in der Hand natürlich (Düse an der Strahlspitze)? Leert sich die Dose spürbar (400 ml, Standard-Kopf ca. 12 min)? Lassen sich Köpfe angenehm aufstecken (3,5 cm Radius) und ist der Fan-Fächer beim Drehen gut lesbar?
**Automatisch getestet** (`tests/e2e/m4.test.ts`, `m6.test.ts`, `painter.test.ts`, `src/core/{cans,shelf,shaking}.test.ts`): Köpfe aufstecken, Schnellwechsel, Fan-Ellipse 3:1 mit Roll, Fan-Verbindungen im Painter, Regalgeometrie, Greifen/Einrasten, Farbe und Verbrauch beim Sprühen,
leere Dose malt nicht und geht in den Eimer, Fallen und Rückkehr, beide Hände, Schütteln im Frame-Loop, Knappheit.
Speichern/Galerie/Export (`tests/e2e/m7b.test.ts`): PNG-Rundlauf (±3 Rundung), Ausrichtung, Papier-PNG, Speicher (IndexedDB), Wiederherstellen nach Neustart (Lage, Inhalt, gesperrt, Regal), Autosave beim Entfernen, MR-Poster im virtuellen Raum, Speichern per Stick in der simulierten Quest, Galerie-Seite (Sortierung, Download, Löschen).
Ton (`tests/e2e/sfx.test.ts`): Klangerzeugung offline gerendert und gemessen (Pegel, Spektrum, Abklingen, Druckabhängigkeit, Kopf-Klangfarbe, leer/spuckend, Rasseln nach Füllstand, Lautstärke und Stumm) sowie die Ereignisse der Spikes aufgezeichnet (Pin, Klatscher mit Versatz, Reject, Greifen, Einrasten, Eimer, Aufprall, Aufstecken, Zischen mit Kopf- und Dosenzustand, Rasseln, Hörerposition, M-Taste).
Kegel-Pinsel (`tests/e2e/cone.test.ts`, `src/common/cone.test.ts`, `tests/e2e/m1.test.ts`), **auch flache Winkel 30°, 20°, 10° zur Wand** für Skinny, Standard und Fat (Pixel) sowie mit dem Controller (simulierte Quest): Fleckkanten gegen die Formeln h·tan(α∓β), nahe Kante schärfer und dichter, offener Kegelschnitt, gleichmäßige Striche ohne Nähte trotz großem asymmetrischem Fleck, Undo pixelgleich, Controller-Neigung in der simulierten Quest.
Undo/Redo/Leeren/Drips (`tests/e2e/undo.test.ts`, `src/common/drips.test.ts`): pixelgleiche Wiederherstellung (Körnung, Fan, mehrere Hände), Tiefenbegrenzung mit Checkpoint, Leeren rückgängig, Drips laufen nur nach unten und werden mit ihrem Strich entfernt.

## Sprühen als Tröpfchen (M4–M6)
- Runde Köpfe sprühen jetzt echte Tröpfchen (D26): Der Rand franst zu Sprenkeln aus, vereinzelte grobe Spritzer, langsame Striche werden dichter, schnelle dünner, aus der Ferne wird es zu Nebel.
  Fan-Köpfe nutzen vorerst noch das alte Dichtemodell.
- **Messen auf dem Quest (M4-Log, Zeile „Tröpfchen"):** Tröpfchen je Frame, CPU-Zeit fürs Erzeugen (ms) und GPU-Zeit. Erwartung laut Desktop-Messung: Standard 10 cm ≈ 250 Tröpfchen/0,08 ms, Fat aus 30 cm bis zur Grenze 2.500 Tröpfchen.
  Zielwerte: CPU < 3 ms pro Hand, GPU < 1 ms. Rückgängig/Wiederholen erzeugt keine Tröpfchen mehr (Ebenen, D27). Zu prüfen: Speicher (Ebenen) und ob Rückgängig nach langem Sprühen sofort reagiert.
- Aussehen prüfen: Körnung auf kurze Distanz, ob Sprühnebel realistisch wirkt, Spritzer zu viele/zu wenige (`DEFAULT_DROPLETS` in `src/common/droplets.ts`: Median, Streuung, Spritzer-Anteil).

## Performance-Messung auf dem Quest (D35)
- **M4-Log** (linker Handgelenk-Tab „Log", im Raum sprühen): Zeile **Frame** (Gesamt-ms/fps, Update-JS, Render-JS), **Tröpfchen** (je Frame, CPU-Erzeugung, GPU-ms), **Speicher** (Poster/Skizze/Zwischen/Ebenen/Checkpoint in MB, Mipmap-Berechnungen).
- **S2** (`#s2`): Linker Trigger = Stresstest, **linker Stick-Klick** wechselt Segmente ↔ **Tröpfchen** (Kegel wie beim Sprühen; Stick hoch/runter = 1–8 Hände, B = Abstand 10/20/30 cm). Beim Ausschalten steht das Ergebnis im Log (Ø/p95/max ms, Tröpfchen/Frame, CPU-Zeit).
- **Bitte notieren:** Frame-ms bei 1 Hand Standard 10 cm, 1 Hand Fat 30 cm (Tröpfchen-Obergrenze), 2 Hände Stress 8; Speicher nach 10 Strichen; Wirkung der Mipmaps (ruhiges Bild aus 2 m? kein Schwarz/Schimmern am Rand? Flackern beim Malen?).
- Ziele: Frame ≤ 13,9 ms (72 Hz), Tröpfchen-CPU < 3 ms pro Hand, Speicher für ein 2-m-Poster < 150 MB.

## Dose in der Hand (D32)
- Die Dose steht **aufrecht** in der Hand, die **Düse zeigt nach vorn**, der **Sprühkopf liegt dort, wo dein Zeigefinger auf dem Trigger ruht**. Der Sprühstrahl beginnt an der Düsenöffnung. Das Etikett mit dem Füllstandsfenster zeigt zu dir.
- **Auf dem Quest prüfen und ggf. abstimmen** (`CAN_NOZZLE_OFFSET` in `src/spikes/m4-shelf.ts`, Grip-Raum x/y/z in Metern, Standard 0 / 0 / 0, Düse im Ursprung der Grip-Achsen; Dose 30° von Grün Richtung Blau gedreht (`canAxisTiltDeg`), `?noz=x,y,z` in cm zum Abstimmen): Sitzt der Sprühkopf unter dem Zeigefinger? Passt die Neigung der Dose zur Handhaltung (Dosenachse = entgegen der mittleren Trigger-Zugrichtung, Düse sprüht seitlich in Zeigefingerrichtung; `canAxisTiltDeg`, Testanzeige „Controller anzeigen“ im Menü oder `?ctrl`)? Fühlt sich der Abstand der Düse zum Treffpunkt richtig an?
- **Schutzkappe:** sitzt nur auf noch nie benutzten Dosen im Regal; wer eine Dose genommen hat, stellt sie später ohne Kappe zurück. **Düse:** zeigt nach dem Sprühen Reste der Lackfarbe (ab ca. 8 ml deckend), das erkennt man an der Farbe, auch wenn die Dose im Regal steht.
- Der Zielstrahl ist nur noch sichtbar beim Platzieren/Größe ziehen (unbemaltes Poster) und am Menü.

## Schablonen (M8, M4, XR)
- Die **freie Hand** (ohne Dose/Kopf/Poster) hält die gewählte Schablone. **Daumenstick links/rechts** wechselt rotierend: gerade Kante → Außenradius eng/mittel/groß (5/15/40 cm) → Innenradius eng/mittel/groß → keine (= Marker). Desktop: Q/E. Auch im Menü („Schablone", „Schablonen abnehmen").
- Die Schablone hängt an der **Controller-Spitze**, parallel zur Wand; der Controller-Roll dreht sie. **Außenradius** = Scheibe (Farbe außen), **Innenradius** = Platte mit Loch (Farbe im Loch), **gerade Kante** = Platte unter der Kante.
- **Trigger an der Wand** (Spitze < 2 cm vor dem Poster, auf dem Poster, nicht beim schnellen Wischen > 10 cm/s) **heftet an** (grüner Rand als Hinweis, Klatsch-Ton, Haptik). **Trigger in der Luft** = Marker, solange gedrückt (Entscheidung gilt ab dem Drücken). **Grip** auf einer angehefteten Schablone nimmt sie ab (sie ist dann in der Hand); höchstens 6 angeheftet.
- Maskierung: jedes Tröpfchen ist ein Strahl; wo er die Schablonenebene schneidet, entscheidet die Maske. Dicht an der Wand scharfe Kante, mit Abstand weicher Overspray (Düsenöffnung 2 mm, Strahlgeometrie). **Fan-Kopf** und Skizze werden noch nicht maskiert.
- **Eine Dose zur Zeit** (ersetzt Dual-Wield): Greift die andere Hand eine Dose, geht die erste zurück ins Regal.
- **Auf dem Quest prüfen:** Fühlt sich „Spitze an die Wand" zum Anheften gut an (2-cm-Grenze, Tempo-Grenze)? Ist die Drehung per Roll nutzbar? Sind die Plattengrößen (60 cm Kante, 40-cm-Radien) angenehm? Doppeltipp: reicht 5 cm / 0,3 m/s, ohne zu oft auszulösen?

## Wand in VR (M1/M4, D33)
- Rangfolge: erkannte Ebenen → Roomscale-Begrenzung → Berühren → virtueller Raum. Das Log (`Wände (VR): …`) nennt die gewählte Quelle; im Spike steht sie in `wallSource`.
- **Abgleich (Begrenzung/ohne Ebenen):** Controller-Spitze an die **echte Wand** halten und **Stick drücken** (nur beim Platzieren, bevor ein Poster hängt). Mit Begrenzung wandert die nächste Begrenzungswand dorthin (gespeichert je Begrenzung); ohne Begrenzung entsteht die Wand aus der Berührung, eine zweite Berührung an derselben Wand gibt die Richtung.
- **Auf dem Quest prüfen:** Liefert der Browser in VR `detectedPlanes` (Quelle „planes")? Liefert er `bounded-floor` (Quelle „bounds") und ab welcher Fläche? Liegt die Begrenzung vor der Wand, und wie genau ist der Abgleich? Fühlt sich das Sprühen an der echten Wand richtig an (Haptik)?

## Stationary: Luftwand und Bogen-Layout (D34)
- Stationary-Begrenzung (< 4 m²) → **Luftwand** 70 cm vor dir (sichtbares Raster). Poster aufhängen wie sonst. **Regal** steht 55° rechts, **Marker-Wand und Mappe** 55° links, beide dir zugewandt: einfach drehen.
- **Stick-Klick** (beim Platzieren): Controller-Spitze dorthin halten, wo die Wand sein soll (40–90 cm). Menü „Wand": automatisch / Luftwand / virtueller Raum.
- **Auf dem Quest prüfen:** Meldet der Browser im Stationary-Modus eine kleine Begrenzung (Quelle „air" im Log) oder gar keine (dann im Menü „Luftwand" wählen)? Ist 70 cm bequem? Sind die 55° im Bogen gut zu erreichen, ohne dass der Guardian auslöst?

## Marker-Wand, Mappe und Poster abziehen (M4, XR)
- **Leere Hand = dicker Marker** (10 mm Strichbreite, Spitze 10 cm vor dem Controller). Er zeichnet nur, wenn die Spitze weniger als 3 cm von der Wand entfernt ist und nur innerhalb der Felder (nie auf das Poster). Desktop: Maus auf der Wandebene.
- **Marker-Wand links vom Poster** (Höhe 1,55 m): drei Felder à 8 cm. Die Füllung ist der Fortschritt (kein Ring), ausgelöst wird erst bei der Schwelle: **Rückgängig/Wiederholen bei 40 %, Speichern bei 80 %**. Danach wird das Feld grün, verblasst und ist wieder frei.
  Zum Füllen von 80 % reichen etwa 50 cm Strich.
- **Intensitäts-Skalen** unter den Feldern (M4): **Ton** (aus, 10–100 %), **Verbrauch** (Spaß 0,5× / echt 1× / Test 25×), **Vorrat** (unbegrenzt / knapp). Marker auf dem Balken ansetzen und waagerecht ziehen: der Wert folgt der Position, die Füllung zeigt ihn.
  Übernommen wird beim Absetzen (Lautstärke sofort, mit Tick zum Hören). Ein Strich, der außerhalb einer Skala beginnt, erfasst sie nicht; ein erfasster Strich darf bis 4 cm über oder unter den Balken geraten. Die Skalen zeigen auch Änderungen aus dem Handgelenk-Menü.
- **Vorzeichnung (D28):** Der Marker zeichnet auch auf dem Poster: blaue Kreide-Linie (10 mm) auf einer Fläche **unter** der Farbe. Sprühfarbe überdeckt sie, dünne Schichten lassen sie durchscheinen. Kein Export, Skala **„Skizze"** blendet sie aus/ein, Undo/Redo gemeinsam mit der Farbe. Gezeichnet wird nur, wenn die Spitze < 3 cm vor dem Papier ist.
- **Ecken (D31):** Unbemaltes Poster: Ecke mit dem Strahl greifen und ziehen = Größe. **Bemaltes** Poster: Ecke greifen (Controller-Spitze ≤ 12 cm) und wegziehen = **abziehen**. Jede Hand, aber nur eine gleichzeitig. Grip in der Mitte des Papiers tut nichts.
- **Poster abziehen:** Loslassen **über der Mappe** (darunter an der Marker-Wand): Poster wird gespeichert und in die Mappe geschoben. Loslassen woanders: **schnappt zurück an die Wand**. **Zerknüllen:** mit dem anderen Controller **zweimal gegen den haltenden Controller tippen** (0,5 s Animation, Autosave bei Bemalung). B zerknüllt ebenfalls, am Desktop auch das Loslassen (D30).
- **Eimer** steht groß (Radius 35 cm) am Boden unter dem Regal. „Poster leeren" gibt es nicht mehr.
- **Auf dem Quest prüfen:** Lässt sich die Lautstärke auf der 30-cm-Skala feinfühlig einstellen (11 Stufen)? Trifft man die 8-cm-Felder gut, ist 10 mm Strichbreite angenehm, fühlt sich die 3-cm-Zeichenschwelle richtig an? Ist die Mappe gut erreichbar, lässt sich das Poster greifen, ohne versehentlich Ecken zu ziehen? Erreicht man den Eimer am Boden bequem?

## Handgelenk-Menü (M1/M4, XR)
- Linke Hand mit dem Controller vors Gesicht heben und hinsehen: Das Menü erscheint (Blickwinkel 28° zum Einblenden, 42° zum Halten, max. 0,7 m). Wegsehen blendet es aus.
- Bedienen mit dem **rechten Strahl + Trigger**. Solange der Strahl auf dem Menü liegt, gehört der Trigger dem Menü (kein Sprühen, kein Punkt setzen). Wird der Strahl mit gedrücktem Trigger vom Menü weggeführt, bleibt der Trigger bis zum Loslassen gesperrt.
- **Linkes X** wechselt zwischen Menü und Log.
- Einträge: Speichern, Neues Poster, Rückgängig, Wiederholen, Seitenverhältnis; M4: Verbrauch, Knappheit; überall: Ton an/aus, Lautstärke ±10 %.
- Desktop/iPad: dieselben Einträge als Buttons unter der Hilfe.
- **Auf dem Quest prüfen:** Ist die Lage am Handgelenk gut lesbar? Blendet es zu früh/zu spät ein? Trifft der Strahl die kleinen ±-Felder zuverlässig? Stören sich Menü und Log-Tab? (Die alten Tastenkürzel bleiben bis zu diesem Test.)

## Ergebnisse (bitte nach jedem Lauf ausfüllen)

| Spike | Datum | Gerät/Firmware/Browser | Ergebnis | Bestanden? |
|---|---|---|---|---|
| S1 | | | | |
| S2 | | | | |
| S3 | | | | |
| S4 | | | | |
| M1 | | | | |
| M4–M6 | | | | |

## Bekannte Grenzen des Spike-Codes
- Nur am Desktop getestet (Headless-Chromium, Software-GL). Alle XR-spezifischen Pfade (Controllerpose, Plane Detection, Anchors,
  Offscreen-Rendern während `XRSession`) sind **noch nicht auf einer echten Quest gelaufen**.
- Der Painter hat seit D35 Mipmaps und Anisotropie (gedrosselt); eine Kachelung für Poster > 2 m gibt es nicht (zurückgestellt).
- Desktop/iPad: Der Strahl geht von der Kamera aus. Für Spotgröße und Deckkraft wird deshalb ein fester Sprühabstand angenommen (S2: 15 cm, S3: 8 cm). Verweilen zählt dort erst nach 3 Frames ohne Bewegung (Zeigerereignisse kommen seltener als Frames).
- Das Spraymodell (Menge, Abstand, Kegelwinkel in `src/common/spray.ts`, Tröpfchen in `src/common/droplets.ts`) ist plausibel, aber noch nicht auf der Quest abgestimmt.

## Automatische Tests (ohne Quest)
- `npm test`: Unit-Tests der Kernlogik (`src/core`, Filter, Spraymodell).
- **CI:** Bei Pull Requests laufen nur Typprüfung, Unit-Tests und Build (`check`). Die e2e-Tests laufen dort nicht mehr automatisch, sondern nur von Hand (GitHub → Actions → CI → Run workflow). Die Funktion wird in der echten VR-Umgebung getestet.
- `npm run test:e2e`: simulierte Quest 3 (IWER + synthetischer Raum) in Headless-Chromium. Prüft die XR-Codepfade der Spikes
  (Offscreen-Malen in der Session, Plane Detection/hit-test, Filter im Frame-Loop, Anchor-Persistenz/-Restore).
  Das ist ein Emulator: Er belegt, dass **unser Code** korrekt mit der WebXR-API umgeht, nicht, was der echte Quest Browser liefert.
