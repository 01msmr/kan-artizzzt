import * as THREE from 'three';

/** Log + Status-Zeilen: als DOM-Overlay (Desktop) und als 3D-Panel (in XR gibt es auf der Quest kein DOM-Overlay). */
export class LogPanel {
  readonly mesh: THREE.Mesh;
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d')!;
  private tex: THREE.CanvasTexture;
  private lines: string[] = [];
  private status = new Map<string, string>();
  private dirty = true;
  private lastDraw = 0;
  private dom: HTMLElement | null = null;
  title = '';

  constructor() {
    this.canvas.width = 1024;
    this.canvas.height = 1024;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.4, 0.4),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: false }),
    );
    this.mesh.renderOrder = 999;
    this.dom = document.getElementById('hudlog');
  }

  log(...parts: unknown[]): void {
    const s = parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join(' ');
    console.log('[kan]', s);
    this.lines.push(s);
    if (this.lines.length > 400) this.lines.splice(0, this.lines.length - 400);
    this.dirty = true;
  }

  setStatus(key: string, text: string): void {
    if (this.status.get(key) !== text) { this.status.set(key, text); this.dirty = true; }
  }

  /** Einmal pro Frame aufrufen. Zeichnet höchstens 5x pro Sekunde neu. */
  tick(nowMs: number): void {
    if (!this.dirty || nowMs - this.lastDraw < 200) return;
    this.dirty = false;
    this.lastDraw = nowMs;
    const c = this.ctx;
    c.fillStyle = 'rgba(8,12,16,0.88)';
    c.fillRect(0, 0, 1024, 1024);
    c.font = 'bold 30px monospace';
    c.fillStyle = '#7fd0ff';
    c.fillText(this.title, 16, 38);
    c.font = '26px monospace';
    let y = 74;
    c.fillStyle = '#ffe28a';
    for (const [k, v] of this.status) {
      for (let i = 0; i < Math.max(1, Math.ceil(v.length / 52)); i++) {
        c.fillText((i === 0 ? k + ': ' : '   ') + v.slice(i * 52, (i + 1) * 52), 16, y);
        y += 31;
      }
    }
    y += 6;
    c.fillStyle = '#cfd8dc';
    const rows = Math.max(0, Math.floor((1010 - y) / 28));
    const wrapped: string[] = [];
    for (const l of this.lines.slice(-60)) for (let i = 0; i < Math.max(1, l.length); i += 58) wrapped.push(l.slice(i, i + 58));
    for (const l of wrapped.slice(-rows)) { c.fillText(l, 16, y); y += 28; }
    this.tex.needsUpdate = true;

    if (this.dom) {
      const st = [...this.status].map(([k, v]) => `${k}: ${v}`).join('\n');
      this.dom.textContent = `${this.title}\n${st}\n\n${this.lines.slice(-40).join('\n')}`;
    }
  }
}
