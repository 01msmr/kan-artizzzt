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

## Offene Fragen
1. WebXR-Funktionsumfang auf Quest 3 (Plane Detection, Anchor-Persistenz): per Spike prüfen (M0).
2. Distribution: nur Link/PWA oder Store? Falls Store → APK/PWA-Wrapper prüfen.
3. Look: realistisch oder leicht stilisiert? (Default: leicht stilisiert)
4. Knappheits-Modus: Standard aus oder an?
5. Hand-Tracking: vorerst nein (Analog-Trigger ist beim Sprühen entscheidend).
6. GitHub-Repo: `01msmr/kan-artizzzt` (Langname: Kan Artizzzt).
