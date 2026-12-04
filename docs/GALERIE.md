# Galerie im Netz

- Name `name-1234`: 4–8 Zeichen (a–z, 0–9) tippt man auf `#gallery`, `-` und vier Ziffern vergibt der Server. Der Name allein ist der Zugang; jeder, der ihn kennt, kann ansehen, laden, hinzufügen und löschen.
- Höchstens 50 Poster pro Name (das älteste wird automatisch ersetzt), 12 MB pro Poster. Download einzeln (PNG) oder alle (ZIP).
- In VR tippt man den Namen an der Marker-Wand: Tasten (QWERTZ, ⌫, OK) mit der Markerspitze antippen. Nach dem ersten Speichern ohne Namen weist die Anzeige darauf hin.
- Jedes gespeicherte Poster wird automatisch hochgeladen, sobald das Gerät einen Namen hat. Ohne Namen erscheint nach dem Speichern ein Hinweis im Log.
- Beim Anlegen des Namens und bei jedem Start werden bisherige lokale Poster nachgeladen (neueste bleiben bei der 50er-Grenze).
- Teilen: Link `#gallery/name-1234` oder QR-Code auf der Galerie-Seite.
- Server: `public/api/index.php` (PHP, Dateien statt Datenbank). Datenordner: `ARTIZZZT_DATA`, sonst `artizzzt-data` neben `httpdocs`, sonst `api/data` (geschützt). Braucht PHP mit GD und zip. Test: `scripts/api-selftest.sh`.
