import * as THREE from 'three';
import { hitTest, layoutMenu, panelHit, type Cell, type PanelPose } from './menuLayout';
import type { MenuItem, MenuPart } from './menuModel';

const W = 1024, H = 768;
export const PANEL_W = 0.30, PANEL_H = 0.225;      // Meter

/** Handgelenk-Menü in XR: Canvas-Textur auf einem Panel, Bedienung mit dem rechten Strahl (siehe App). */
export class WristMenu {
  readonly mesh: THREE.Mesh;
  cells: Cell[] = [];
  hover: { id: string; part: MenuPart } | null = null;
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d')!;
  private tex: THREE.CanvasTexture;
  private lastKey = '';

  constructor() {
    this.canvas.width = W; this.canvas.height = H;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(PANEL_W, PANEL_H), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: false }));
    this.mesh.renderOrder = 999;
    this.mesh.visible = false;
  }

  /** Lage im Raum aus der Weltmatrix (Normale = +z des Meshes, zeigt zum Betrachter). */
  pose(): PanelPose {
    this.mesh.updateWorldMatrix(true, false);
    const m = this.mesh.matrixWorld;
    const c = new THREE.Vector3().setFromMatrixPosition(m);
    const x = new THREE.Vector3().setFromMatrixColumn(m, 0), y = new THREE.Vector3().setFromMatrixColumn(m, 1), z = new THREE.Vector3().setFromMatrixColumn(m, 2);
    const sx = x.length(), sy = y.length();
    return { center: [c.x, c.y, c.z], right: [x.x / sx, x.y / sx, x.z / sx], up: [y.x / sy, y.y / sy, y.z / sy], normal: z.normalize().toArray() as [number, number, number], w: PANEL_W * sx, h: PANEL_H * sy };
  }

  /** Treffer des Strahls auf einem Eintrag (oder null). */
  pick(origin: [number, number, number], dir: [number, number, number]): { id: string; part: MenuPart } | null {
    const hit = panelHit(origin, dir, this.pose());
    return hit ? hitTest(this.cells, hit.u * W, hit.v * H) : null;
  }

  /** Neu zeichnen, wenn sich etwas geändert hat. */
  update(items: readonly MenuItem[], hover: { id: string; part: MenuPart } | null): void {
    this.cells = layoutMenu(items, W, H);
    this.hover = hover;
    const key = JSON.stringify([items.map((i) => [i.id, i.kind, (i as { label: string }).label, (i as { value?: unknown }).value, (i as { enabled?: boolean }).enabled]), hover]);
    if (key === this.lastKey) return;
    this.lastKey = key;
    const g = this.ctx;
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(8,12,16,0.92)'; g.beginPath(); g.roundRect(0, 0, W, H, 28); g.fill();
    g.fillStyle = '#7fd0ff'; g.font = 'bold 44px system-ui, sans-serif'; g.textBaseline = 'middle';
    g.fillText('Menü', 28, 44);
    g.fillStyle = '#90a4ae'; g.font = '26px system-ui, sans-serif'; g.textAlign = 'right';
    g.fillText('Strahl + Trigger · linkes X: Log', W - 28, 44); g.textAlign = 'left';
    for (const c of this.cells) this.drawCell(g, c);
    this.tex.needsUpdate = true;
  }

  private drawCell(g: CanvasRenderingContext2D, c: Cell): void {
    const { rect: r, item } = c;
    const enabled = item.kind !== 'button' || item.enabled !== false;
    const hot = this.hover?.id === c.id;
    g.fillStyle = hot && enabled ? '#2f4350' : '#1d2832';
    g.beginPath(); g.roundRect(r.x, r.y, r.w, r.h, 18); g.fill();
    g.lineWidth = hot && enabled ? 5 : 2; g.strokeStyle = hot && enabled ? '#7fd0ff' : '#33414d'; g.stroke();
    g.textBaseline = 'middle';
    g.globalAlpha = enabled ? 1 : 0.4;
    g.fillStyle = '#eceff1'; g.font = 'bold 36px system-ui, sans-serif'; g.textAlign = 'center';
    g.fillText(item.label, r.x + r.w / 2, r.y + r.h * (item.kind === 'button' ? 0.5 : 0.28));
    if (item.kind === 'toggle') {
      g.fillStyle = item.value ? '#43a047' : '#546e7a'; g.beginPath(); g.roundRect(r.x + r.w / 2 - 54, r.y + r.h * 0.55, 108, 34, 17); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(r.x + r.w / 2 + (item.value ? 37 : -37), r.y + r.h * 0.55 + 17, 14, 0, Math.PI * 2); g.fill();
    } else if (item.kind === 'cycle') {
      g.fillStyle = '#ffe28a'; g.font = '34px system-ui, sans-serif'; g.fillText(item.value, r.x + r.w / 2, r.y + r.h * 0.7);
    } else if (item.kind === 'stepper') {
      g.fillStyle = '#ffe28a'; g.font = '34px system-ui, sans-serif'; g.fillText(item.value, r.x + r.w / 2, r.y + r.h * 0.7);
      for (const [part, rc, sym] of [['minus', c.minus!, '−'], ['plus', c.plus!, '+']] as const) {
        const on = this.hover?.id === c.id && this.hover.part === part;
        g.fillStyle = on ? '#4f7387' : '#2a3a46'; g.beginPath(); g.roundRect(rc.x + 6, rc.y + 2, rc.w - 12, rc.h - 4, 12); g.fill();
        g.fillStyle = '#eceff1'; g.font = 'bold 44px system-ui, sans-serif'; g.fillText(sym, rc.x + rc.w / 2, rc.y + rc.h / 2);
      }
    }
    g.globalAlpha = 1; g.textAlign = 'left';
  }
}
