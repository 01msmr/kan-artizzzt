# Sprühtechniken (versioniert)

Der Sprühstrahl ist in aufsteigend nummerierte Techniken getrennt. Die Liste steht in `src/common/spray.ts` (`SPRAY_TECHNIQUES`), `SPRAY_LATEST` zeigt auf die neueste.

| Version | Name | Verhalten |
|---|---|---|
| v1 | Dichtemodell | Stand bis PR 40: glatter Kegel, Profil nach Rand, gleichmäßige Körnung, fester Anteil grober Spritzer |
| v2 | Aerosol-Kegel | ab PR 41: nah eng, deckend und fast scharf; mit Abstand breiter, weicher, feinkörniger; Sprenkel nach Abstand und Durchmischung (nah ungeschüttelt viel, weit weg weniger als in v1); Mitte voller als der Rand (bis 1,5×); leicht unregelmäßige Abdeckung (ortsfestes Rauschen und flache Keulen); Intensität −10 % gegenüber v1 |
| v3 | Aerosol schärfer | ab PR 45: wie v2, aber nah sehr scharf (Randweichheit ×0,25 statt ×0,5; weit weg wie v2) und feinere Partikel (Median nah ×0,8 statt ×1,2, weit weg ×0,55 statt ×0,7). Im Strich als grain ≥ 20 gemerkt (v2: ≥ 10), alte Striche bleiben unverändert |

**Auswählen:** Handgelenk-Menü → „Sprühtechnik“ (− / +), oder per URL `?spray=v1`. Neue Striche nutzen die gewählte Technik. Schon Gemaltes, Rückgängig und Wiederholen bleiben unverändert, denn jeder Strich merkt sich seine Technik: v2 und v3 stecken im Pinsel-`grain` des Segments (v2: `grain ≥ 10`, Sprenkelwert = `grain − 10`; v3: `grain ≥ 20`, Sprenkelwert = `grain − 20`).

**Neue Technik anlegen (v3 …):** 1. Eintrag mit der nächsten Nummer in `SPRAY_TECHNIQUES` (Name, Kurzbeschreibung). 2. Verzweigung in `computeSpray` und `sprayBrush` (Fluss und Pinsel je Technik). 3. Wenn sie das Tröpfchenmodell ändert: Erkennung in `generateDroplets` (`src/common/droplets.ts`) und eine eigene Markierung im Pinsel (nächster Offset) ergänzen. 4. Diese Tabelle fortschreiben. `SPRAY_LATEST` ist dann automatisch der Standard.

**Quellen zum Modell:** Overspray-Tropfen sind fein (einige µm, [Booth-Studie](https://www.osti.gov/biblio/5018040)), höherer Druck erzeugt feinere Tropfen, kleine Tropfen werden eher zu Overspray. Spucken entsteht durch zu geringen Druck, entmischte Farbe oder eine verschmutzte Düse ([Hinweise zu Spitting](https://help.scratcheshappen.com/doc/how-to-properly-spray-aerosol-paint-to-avoid-spitting-and-splatter)). Zum Verhalten über den Abstand bei Sprühdosen fanden sich keine belastbaren Messwerte; die Abstandskurven von v2 folgen daher deiner Beschreibung und sind auf der Quest abzustimmen.
