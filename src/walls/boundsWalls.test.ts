import { describe, expect, it } from 'vitest';
import { boundsKey, mergedEdges, pickWall, polygonArea, projectOnWall, refineOffset, wallFromTouches, wallsFromBounds, MIN_ROOM_AREA } from './boundsWalls';
import { raycastPlanes } from './planes';

const room = [[-2, -1.5], [2, -1.5], [2, 1.5], [-2, 1.5]] as [number, number][];            // 4 × 3 m, Nutzer in der Mitte
const dirTo = (a: [number, number, number], b: [number, number, number]): [number, number, number] => { const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; const l = Math.hypot(...d); return [d[0] / l, d[1] / l, d[2] / l]; };

describe('Wände aus der Begrenzung', () => {
  it('Rechteckraum: vier Wände, Normalen zeigen ins Innere, Strahl trifft die Wand im richtigen Abstand', () => {
    const w = wallsFromBounds(room);
    const walls = w.filter((p) => p.label === 'wall');
    expect(walls).toHaveLength(4);
    for (const p of walls) { const toCenter = [-p.origin[0], 0, -p.origin[2]]; expect(p.y[0] * toCenter[0] + p.y[2] * toCenter[2]).toBeGreaterThan(0); expect(p.placeable).toBe(true); }
    const user: [number, number, number] = [0, 1.5, 0];
    const front = raycastPlanes(w, user, [0, 0, -1])!;                                       // −z: Wand bei z = −1,5
    expect(front.t).toBeCloseTo(1.5, 6);
    expect(front.placeable).toBe(true);
    expect(front.normal[2]).toBeGreaterThan(0.99);                                          // zeigt zum Nutzer
    expect(raycastPlanes(w, user, [1, 0, 0])!.t).toBeCloseTo(2, 6);
    const up = raycastPlanes(w, user, [0, 1, 0])!;                                           // Decke: nicht platzierbar
    expect(up.label).toBe('ceiling'); expect(up.placeable).toBe(false);
    expect(raycastPlanes(w, user, [0, -1, 0])!.label).toBe('floor');
  });

  it('Orientierung des Polygons (links/rechtsherum) ist egal', () => {
    const cw = [...room].reverse();
    const ccw = wallsFromBounds(room).filter((p) => p.label === 'wall'), cwW = wallsFromBounds(cw).filter((p) => p.label === 'wall');
    expect(cwW).toHaveLength(4);
    const user: [number, number, number] = [0, 1.5, 0];
    expect(raycastPlanes(cwW, user, [0, 0, -1])!.t).toBeCloseTo(raycastPlanes(ccw, user, [0, 0, -1])!.t, 6);
  });

  it('fast gerade Folgekanten werden zu einer Wand, kurze Kanten fallen weg', () => {
    const p: [number, number][] = [[-2, -1.5], [0, -1.49], [2, -1.5], [2, 1.5], [-2, 1.5]];     // zusätzlicher Punkt fast auf der Kante
    expect(mergedEdges(p)).toHaveLength(4);
    const trimmed: [number, number][] = [[-2, -1.5], [2, -1.5], [2, 1.5], [1.7, 1.5], [1.7, 1.2], [-2, 1.2]];   // Ecke mit kurzen Kanten (30 cm)
    const walls = wallsFromBounds(trimmed).filter((q) => q.label === 'wall');
    expect(walls.length).toBeLessThan(6);
    expect(walls.every((q) => Math.max(...q.polygon.map((v) => Math.abs(v[0]))) * 2 >= 0.8)).toBe(true);
  });

  it('Abgleich: Berührung 20 cm hinter der Begrenzung verschiebt die Wand dorthin (und bleibt gespeichert über offsets)', () => {
    const w = wallsFromBounds(room);
    const touch: [number, number, number] = [0.3, 1.4, -1.7];
    const pick = pickWall(w, touch)!;
    expect(pick.wall.origin[2]).toBeCloseTo(-1.5, 6);
    const off = refineOffset(pick.wall, touch);
    expect(off).toBeCloseTo(-0.2, 6);                                                         // nach außen (Normale zeigt nach innen)
    const refined = wallsFromBounds(room, { [pick.wall.id]: off });
    const hit = raycastPlanes(refined, [0, 1.5, 0], [0, 0, -1])!;
    expect(hit.t).toBeCloseTo(1.7, 6);
    expect(raycastPlanes(refined, [0, 1.5, 0], [0, 0, 1])!.t).toBeCloseTo(1.5, 6);            // andere Wände unverändert
  });

  it('pickWall: wählt die nächste Wand, ignoriert zu weit entfernte Punkte und Boden/Decke', () => {
    const w = wallsFromBounds(room);
    expect(pickWall(w, [1.95, 1.2, 0.2])!.wall.origin[0]).toBeCloseTo(2, 6);                  // rechte Wand
    expect(pickWall(w, [0, 1.2, 0], 0.5)).toBeNull();                                         // Mitte: alle Wände > 0,5 m
    expect(pickWall(w, [0, 0.0, 0.0], 3)!.wall.placeable).toBe(true);
  });

  it('Fläche und Schlüssel: Stationary-Kreis ist kleiner als ein Raum, gleicher Raum = gleicher Schlüssel', () => {
    const circle = Array.from({ length: 16 }, (_, i) => [Math.cos((i / 16) * Math.PI * 2), Math.sin((i / 16) * Math.PI * 2)] as [number, number]);
    expect(polygonArea(circle)).toBeLessThan(MIN_ROOM_AREA);
    expect(polygonArea(room)).toBeCloseTo(12, 6);
    expect(boundsKey(room)).toBe(boundsKey(room.map((q) => [q[0], q[1]] as [number, number])));
    expect(boundsKey(room)).not.toBe(boundsKey(circle));
  });

  it('Berührungen: eine Berührung = Wand quer zur Blickrichtung, zwei = Wand durch beide Punkte, Normale zeigt zum Kopf', () => {
    const head: [number, number, number] = [0, 1.6, 0];
    const one = wallFromTouches([[0.2, 1.3, -1.4]], head)!;
    expect(one.origin[2]).toBeCloseTo(-1.4, 6);
    expect(Math.abs(one.y[2])).toBeGreaterThan(0.98);                                        // quer zur Blickrichtung (leicht seitlich)
    expect(one.y[2]).toBeGreaterThan(0);                                                        // zum Kopf (+z)
    const hit = raycastPlanes([one], head, dirTo(head, [0.2, 1.3, -1.4]))!;
    expect(hit.t).toBeGreaterThan(1.3);
    // zwei Punkte, Wand schräg (45°)
    const two = wallFromTouches([[-1, 1.3, -1], [0.5, 1.3, -2.5]], head)!;
    const d = projectOnWall(two, [0, 1.3, 0]);
    expect(two.y[0] * (head[0] - two.origin[0]) + two.y[2] * (head[2] - two.origin[2])).toBeGreaterThan(0);
    expect(Math.hypot(d[0] - 0, d[2] - 0)).toBeGreaterThan(0.5);                                // Projektion liegt auf der Ebene, nicht im Kopf
    expect(wallFromTouches([], head)).toBeNull();
    // zwei fast gleiche Punkte (< 30 cm) → wie eine Berührung
    const same = wallFromTouches([[0, 1.3, -1.4], [0.05, 1.3, -1.4]], head)!;
    expect(same.polygon[1][0]).toBeCloseTo(2, 6);
  });
});
