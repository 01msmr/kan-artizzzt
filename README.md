# Kan Artizzzt

Mixed-Reality-Sprayer-App für Meta Quest (Quest 3 / 3S): Der Nutzer markiert mit zwei Punkten ein Poster-Rechteck an einer (echten) Wand und sprüht mit dem Controller wie mit einer Spraydose. Farben und Sprühköpfe wählt man ausschließlich über ein Wandregal neben dem Poster, indem man Dosen bzw. Köpfe greift und wechselt.

**Status:** Planung abgeschlossen, M0 (WebXR-Spikes) im Aufbau.

## Dokumente

| Datei | Inhalt |
|---|---|
| [docs/PLAN.md](docs/PLAN.md) | Gesamtplan: Plattform, UX/Bedienung, Mal-Technik, Architektur, Meilensteine, Risiken |
| [docs/SPIKES.md](docs/SPIKES.md) | M0-Spikes: Ablauf, Messwerte, Bestehenskriterien, Ergebnistabelle |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Entscheidungslog und offene Fragen (hier pflegen, wenn sich etwas ändert) |

## Kernidee in Kürze

1. Wand erkennen (MR) → zwei Punkte setzen (links oben, rechts unten) → Poster mit vier Klebestreifen.
2. Wandregal neben dem Poster mit Farbdosen (oben) und Sprühköpfen (unten).
3. Dose greifen, schütteln, sprühen. Dosen haben echte Füllmenge und gehen leer.
4. Poster als PNG exportieren.

## Entwickeln

```bash
npm install
npm run dev      # https-Dev-Server, auf der Quest öffnen (siehe docs/SPIKES.md)
npm run build    # Typecheck + Produktions-Build
```
