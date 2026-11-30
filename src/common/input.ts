import * as THREE from 'three';

export type Btn = 'trigger' | 'squeeze' | 'a' | 'b' | 'stick';

export class Hand {
  valid = false;
  origin = new THREE.Vector3();             // Ursprung des Zielstrahls (targetRay)
  dir = new THREE.Vector3(0, 0, -1);        // Richtung des Zielstrahls
  gripPos = new THREE.Vector3();
  gripQuat = new THREE.Quaternion();
  rayQuat = new THREE.Quaternion();         // Orientierung des Zielstrahls (Roll um die Strahlachse)
  trigger = 0;                              // analog 0..1 (nach Erfassung durch die UI, siehe resolveCapture)
  rawTrigger = 0;                           // unverändert vom Gerät, für die UI selbst
  /** Von der UI pro Frame gesetzt, solange der Strahl auf einem Menü liegt: der Trigger gehört dann dem Menü. */
  captured = false;
  private hold = false;
  squeeze = 0;
  a = false;                                // A (rechts) bzw. X (links)
  b = false;                                // B (rechts) bzw. Y (links)
  stick = false;                            // Thumbstick gedrückt
  stickX = 0;
  stickY = 0;
  private prev: Record<Btn, boolean> = { trigger: false, squeeze: false, a: false, b: false, stick: false };

  /**
   * Trigger an die UI abgeben: Solange `captured` gilt, sieht der Rest der App Trigger 0. Wird der Strahl vom Menü weggeführt, während
   * der Trigger noch gedrückt ist, bleibt er gesperrt bis zum Loslassen (sonst würde dort sofort gesprüht oder ein Punkt gesetzt).
   */
  resolveCapture(): void {
    if (this.captured && this.rawTrigger > 0.5) this.hold = true;
    if (this.rawTrigger < 0.2) this.hold = false;
    this.trigger = this.captured || this.hold ? 0 : this.rawTrigger;
  }

  held(k: Btn): boolean { return this.cur(k); }
  pressed(k: Btn): boolean { return this.cur(k) && !this.prev[k]; }
  released(k: Btn): boolean { return !this.cur(k) && this.prev[k]; }
  endFrame(): void {
    for (const k of ['trigger', 'squeeze', 'a', 'b', 'stick'] as Btn[]) this.prev[k] = this.cur(k);
  }
  private cur(k: Btn): boolean {
    if (!this.valid) return false;
    switch (k) {
      case 'trigger': return this.trigger > 0.5;
      case 'squeeze': return this.squeeze > 0.5;
      case 'a': return this.a;
      case 'b': return this.b;
      case 'stick': return this.stick;
    }
  }
}

/**
 * Einheitliche Eingabe: In XR kommen beide Controller (6DoF-Pose, analoger Trigger, Buttons),
 * am Desktop simulieren Maus + Tasten (A, B, T) die rechte bzw. linke Hand.
 */
export class Input {
  readonly left = new Hand();
  readonly right = new Hand();
  private controllers: THREE.Group[] = [];
  private grips: THREE.Group[] = [];
  private sources: (XRInputSource | null)[] = [null, null];
  private mouse = new THREE.Vector2();
  private mouseDown = false;
  private keys = new Set<string>();
  private ray = new THREE.Raycaster();
  private tmpDir = new THREE.Vector3();
  private tmpScale = new THREE.Vector3();
  private tmpPos = new THREE.Vector3();

  constructor(private renderer: THREE.WebGLRenderer, private camera: THREE.Camera, scene: THREE.Scene) {
    for (let i = 0; i < 2; i++) {
      const c = renderer.xr.getController(i);
      const g = renderer.xr.getControllerGrip(i);
      c.addEventListener('connected', (e: any) => { this.sources[i] = e.data as XRInputSource; });
      c.addEventListener('disconnected', () => { this.sources[i] = null; });
      scene.add(c, g);
      this.controllers.push(c);
      this.grips.push(g);
    }
    const el = renderer.domElement;
    const setMouse = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      this.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    };
    el.addEventListener('pointermove', setMouse);
    // Touch kennt kein Hovern: Die Position gilt erst mit dem ersten Event. Ohne das hier würde ein neuer Strich
    // am LETZTEN Ort beginnen und dann zum Berührungspunkt springen (gerade Verbindungslinie).
    el.addEventListener('pointerdown', (e) => { setMouse(e); this.mouseDown = true; });
    window.addEventListener('pointerup', () => { this.mouseDown = false; });
    window.addEventListener('pointercancel', () => { this.mouseDown = false; });
    window.addEventListener('keydown', (e) => this.keys.add(e.key.toLowerCase()));
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
  }

  grip(i: number): THREE.Group { return this.grips[i]; }
  controller(i: number): THREE.Group { return this.controllers[i]; }

  update(): void {
    this.left.captured = false; this.right.captured = false;
    if (this.renderer.xr.isPresenting) this.updateXR(); else this.updateDesktop();
    this.left.rawTrigger = this.left.trigger; this.right.rawTrigger = this.right.trigger;
  }

  /** Nach der UI-Aktualisierung aufrufen, vor der Spike-Logik. */
  resolveCapture(): void { this.left.resolveCapture(); this.right.resolveCapture(); }

  endFrame(): void { this.left.endFrame(); this.right.endFrame(); }

  private updateDesktop(): void {
    this.left.valid = true;
    this.left.trigger = this.keys.has('t') ? 1 : 0;
    this.left.stick = this.keys.has('c');      // C = linker Stick-Klick (Poster leeren)
    const h = this.right;
    this.ray.setFromCamera(this.mouse, this.camera);
    h.valid = true;
    h.origin.copy(this.ray.ray.origin);
    h.dir.copy(this.ray.ray.direction);
    h.gripPos.copy(h.origin);
    h.trigger = this.mouseDown ? 1 : 0;
    h.a = this.keys.has('a');
    h.b = this.keys.has('b');
    h.stick = this.keys.has('r');             // R = Stick-Klick (Wiederholen)
    h.stickY = this.keys.has('k') ? -1 : 0;   // K = Stick nach oben (Poster speichern)
    h.squeeze = this.keys.has('g') ? 1 : 0;
    h.stickX = this.keys.has('e') ? 1 : this.keys.has('q') ? -1 : 0; // Q/E = Thumbstick links/rechts (Kopfwechsel)
  }

  private updateXR(): void {
    this.left.valid = false;
    this.right.valid = false;
    for (let i = 0; i < 2; i++) {
      const src = this.sources[i];
      if (!src) continue;
      const h = src.handedness === 'left' ? this.left : this.right;
      const c = this.controllers[i];
      const g = this.grips[i];
      c.updateMatrixWorld(true);
      g.updateMatrixWorld(true);
      h.valid = c.visible;
      h.origin.setFromMatrixPosition(c.matrixWorld);
      h.dir.set(0, 0, -1).transformDirection(c.matrixWorld);
      g.matrixWorld.decompose(h.gripPos, h.gripQuat, this.tmpScale);
      c.matrixWorld.decompose(this.tmpPos, h.rayQuat, this.tmpScale);
      const gp = src.gamepad;
      if (gp) {
        h.trigger = gp.buttons[0]?.value ?? 0;
        h.squeeze = gp.buttons[1]?.value ?? 0;
        h.a = !!gp.buttons[4]?.pressed;
        h.b = !!gp.buttons[5]?.pressed;
        h.stick = !!gp.buttons[3]?.pressed;
        h.stickX = gp.axes[2] ?? 0;
        h.stickY = gp.axes[3] ?? 0;
      }
    }
  }

  /** Haptik (Intensität 0..1, Dauer ms). Gibt es nur in XR. */
  pulse(h: Hand, intensity: number, ms: number): void {
    const idx = this.sources.findIndex((s) => s && (s.handedness === 'left') === (h === this.left));
    const act: any = idx >= 0 ? (this.sources[idx]!.gamepad as any)?.hapticActuators?.[0] : null;
    act?.pulse?.(intensity, ms);
  }

  /** Hilfsfunktion: normierte Richtung (Kopie). */
  dirOf(h: Hand): THREE.Vector3 { return this.tmpDir.copy(h.dir); }
}
