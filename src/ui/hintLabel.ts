import * as THREE from 'three';

/** Kurzer Hinweistext im Raum (Sprite), z. B. warum ein Poster abgelehnt wurde. Verschwindet nach `HINT_SHOW_S` von selbst. */
export const HINT_SHOW_S = 4;

export class HintLabel {
  readonly sprite: THREE.Sprite;
  private canvas = document.createElement('canvas');
  private tex: THREE.CanvasTexture;
  private left = 0;
  private text = '';

  constructor() {
    this.canvas.width = 768; this.canvas.height = 160;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, depthTest: false, transparent: true }));
    this.sprite.scale.set(0.48, 0.1, 1);
    this.sprite.renderOrder = 40;
    this.sprite.visible = false;
  }

  /** Text anzeigen, `pos` = Weltposition (z. B. über dem Fadenkreuz). */
  show(text: string, pos: readonly [number, number, number]): void {
    if (text !== this.text) {
      this.text = text;
      const g = this.canvas.getContext('2d')!;
      g.clearRect(0, 0, this.canvas.width, this.canvas.height);
      g.fillStyle = 'rgba(30,30,34,0.88)';
      g.beginPath(); g.roundRect(4, 4, this.canvas.width - 8, this.canvas.height - 8, 28); g.fill();
      g.fillStyle = '#ffb74d'; g.font = 'bold 44px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      const lines = text.split('\n');
      lines.forEach((l, i) => g.fillText(l, this.canvas.width / 2, this.canvas.height * (i + 1) / (lines.length + 1)));
      this.tex.needsUpdate = true;
    }
    this.sprite.position.set(pos[0], pos[1], pos[2]);
    this.sprite.visible = true;
    this.left = HINT_SHOW_S;
  }

  update(dt: number): void {
    if (this.left <= 0) return;
    this.left -= dt;
    if (this.left <= 0) this.sprite.visible = false;
  }
}
