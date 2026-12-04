# Sprühtechniken (versioniert)

Der Sprühstrahl ist in aufsteigend nummerierte Techniken getrennt. Die Liste steht in `src/common/spray.ts` (`SPRAY_TECHNIQUES`), `SPRAY_LATEST` zeigt auf die neueste.

| Version | Name | Verhalten |
|---|---|---|
| v1 | Dichtemodell | Stand bis PR 40: glatter Kegel, Profil nach Rand, gleichmäßige Körnung, fester Anteil grober Spritzer |
| v2 | Aerosol-Kegel | ab PR 41: nah eng, deckend und sehr scharf (Randweichheit ×0,25 statt ×0,5, mit Abstand bis ×1,4), nah feinste Partikel (Median ×0,8, weit weg ×0,55); mit Abstand breiter, weicher, feinkörniger; Sprenkel nach Abstand und Durchmischung (nah ungeschüttelt viel, weit weg weniger als in v1); Mitte voller als der Rand (bis 1,5×); leicht unregelmäßige Abdeckung (ortsfestes Rauschen und flache Keulen); Intensität −10 % gegenüber v1 |

**Auswählen:** Handgelenk-Menü → „Sprühtechnik“ (− / +), oder per URL `?spray=v1`. Neue Striche nutzen die gewählte Technik. Schon Gemaltes, Rückgängig und Wiederholen bleiben unverändert, denn jeder Strich merkt sich seine Technik: v2 steckt im Pinsel-`grain` des Segments (`grain ≥ 10`, Sprenkelwert = `grain − 10`, `SPRAY_V2_GRAIN_OFFSET`).

**Neue Technik anlegen (v3 …):** 1. Eintrag mit der nächsten Nummer in `SPRAY_TECHNIQUES` (Name, Kurzbeschreibung). 2. Verzweigung in `computeSpray` und `sprayBrush` (Fluss und Pinsel je Technik). 3. Wenn sie das Tröpfchenmodell ändert: Erkennung in `generateDroplets` (`src/common/droplets.ts`) und eine eigene Markierung im Pinsel (nächster Offset) ergänzen. 4. Diese Tabelle fortschreiben. `SPRAY_LATEST` ist dann automatisch der Standard.

**Quellen zum Modell:** Overspray-Tropfen sind fein (einige µm, [Booth-Studie](https://www.osti.gov/biblio/5018040)), höherer Druck erzeugt feinere Tropfen, kleine Tropfen werden eher zu Overspray. Spucken entsteht durch zu geringen Druck, entmischte Farbe oder eine verschmutzte Düse ([Hinweise zu Spitting](https://help.scratcheshappen.com/doc/how-to-properly-spray-aerosol-paint-to-avoid-spitting-and-splatter)). Zum Verhalten über den Abstand bei Sprühdosen fanden sich keine belastbaren Messwerte; die Abstandskurven von v2 folgen daher deiner Beschreibung und sind auf der Quest abzustimmen.
