import * as THREE from 'three';
import type { PlaneData } from './planes';

/** Nur Umrisse (kein Füllbild) der erkannten Ebenen über dem Passthrough: grün = platzierbar, grau = gesperrt. Zur Kontrolle, wo die App die Wände sieht. */
export function buildPlaneOutlines(planes: readonly PlaneData[]): THREE.Group {
  const group = new THREE.Group();
  for (const pl of planes) {
    const pts = pl.polygon.map(([x, z]) => new THREE.Vector3(
      pl.origin[0] + pl.x[0] * x + pl.z[0] * z, pl.origin[1] + pl.x[1] * x + pl.z[1] * z, pl.origin[2] + pl.x[2] * x + pl.z[2] * z));
    const line = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: pl.placeable ? 0x66bb6a : 0x90a4ae, depthTest: false }));
    line.renderOrder = 15;
    group.add(line);
  }
  return group;
}

/** Eine Zeile je Ebene für das Log: Label, Abstand zum Kopf, Lage relativ zum Kopf, Normale, Polygonmaße. */
export function describePlane(pl: PlaneData, head: readonly [number, number, number]): string {
  const xs = pl.polygon.map((p) => p[0]), zs = pl.polygon.map((p) => p[1]);
  const rel = pl.origin.map((v, i) => (v - head[i]).toFixed(2)).join(',');
  const f = (v: readonly number[]) => v.map((q) => q.toFixed(2)).join(',');
  return `${pl.id} "${pl.label}" Mitte rel. Kopf (${rel}) n=(${f(pl.y)}) x=(${f(pl.x)}) Polygon ${(Math.max(...xs) - Math.min(...xs)).toFixed(2)}×${(Math.max(...zs) - Math.min(...zs)).toFixed(2)} m, ${pl.polygon.length} Punkte, Zentrum (${((Math.max(...xs) + Math.min(...xs)) / 2).toFixed(2)},${((Math.max(...zs) + Math.min(...zs)) / 2).toFixed(2)})`;
}
