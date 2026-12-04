import * as THREE from 'three';
import { LogPanel } from './logpanel';
import { Input } from './input';
import { WebAudioSfx, type Sfx } from './sfx';
import { WristMenu } from '../ui/wristMenu';
import { DomMenu } from '../ui/domMenu';
import { gazeAt } from '../ui/menuLayout';
import type { MenuItem, MenuPart } from '../ui/menuModel';
import { activate } from '../ui/menuModel';

export interface Spike {
  title: string;
  help: string[];
  init(app: App): void | Promise<void>;
  update(app: App, dt: number, frame?: XRFrame): void;
  onSessionStart?(app: App, session: XRSession): void;
  onSessionEnd?(app: App): void;
  /** Einträge des Handgelenk-Menüs (XR) bzw. der Buttonleiste (Desktop/iPad). Wird jeden Frame abgefragt. */
  menu?(app: App): MenuItem[];
}

const OPTIONAL_FEATURES = [
  'hit-test', 'plane-detection', 'anchors', 'mesh-detection', 'hand-tracking', 'layers', 'bounded-floor',
];

export class App {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.01, 50);
  readonly log = new LogPanel();
  readonly input: Input;
  /** Ton: Spikes melden Ereignisse, die Wiedergabe ist räumlich. Tests können eine `RecordingSfx` einsetzen. */
  sfx: Sfx = new WebAudioSfx();
  session: XRSession | null = null;
  /** Frame-Zeiten: gesamt (gleitend), Spike-Update (JS) und Render-Aufruf (JS-Seite), jeweils in ms. */
  perf = { fps: 0, ms: 0, updateMs: 0, renderMs: 0 };
  private lastT = 0;
  private ms: number[] = [];
  private panelAttached = false;
  readonly wrist = new WristMenu();
  private dom: DomMenu | null = null;
  /** Welcher Tab am Handgelenk gezeigt wird (linkes X wechselt). */
  tab: 'menu' | 'log' = 'menu';
  wristVisible = false;
  /** Spikes verbergen den Zielstrahl (z. B. wenn die Hand eine Dose hält); am Menü bleibt er sichtbar. */
  rayHidden = false;
  private rayObjs: THREE.Object3D[] = [];
  private logVisible = false;
  private menuTrigPrev = false;

  constructor(private spike: Spike) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.xr.enabled = true;
    this.renderer.xr.setReferenceSpaceType('local-floor');
    document.body.prepend(this.renderer.domElement);
    this.scene.background = new THREE.Color(0x222831);
    this.camera.position.set(0, 1.4, 0.7);
    this.camera.lookAt(0, 1.4, -1.5);
    this.input = new Input(this.renderer, this.camera, this.scene);
    this.log.title = spike.title;
    // Browser starten Ton erst nach einer Nutzergeste: erste Berührung am Desktop, "Enter AR/VR" in enter()
    addEventListener('pointerdown', () => this.sfx.resume(), { once: true });
    addEventListener('keydown', (e) => { if (e.key.toLowerCase() === 'm') { this.sfx.muted = !this.sfx.muted; this.log.log(this.sfx.muted ? 'Ton aus (M)' : 'Ton an (M)'); } });
    addEventListener('resize', () => {
      this.camera.aspect = innerWidth / innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(innerWidth, innerHeight);
    });
    // Panel: am linken Controller (Handgelenk-Ansicht), sonst schwebend im Raum.
    this.scene.add(this.log.mesh);
    this.log.mesh.position.set(-0.9, 1.4, -1.0);
    this.log.mesh.rotation.y = 0.5;
    for (let i = 0; i < 2; i++) {
      (this.input.controller(i) as any).addEventListener('connected', (e: any) => {
        const src = e.data as XRInputSource;
        if (src.handedness === 'left') this.attachPanelToLeft(i);
        if (src.handedness !== 'left') this.addRayVisual(i);
      });
    }
  }

  private attachPanelToLeft(i: number): void {
    if (this.panelAttached) return;
    this.panelAttached = true;
    const g = this.input.grip(i);
    g.add(this.log.mesh);
    this.log.mesh.position.set(0, 0.12, -0.02);
    this.log.mesh.rotation.set(-Math.PI / 2.4, 0, 0);
    this.log.mesh.scale.setScalar(0.9);
    g.add(this.wrist.mesh);
    this.wrist.mesh.position.copy(this.log.mesh.position);
    this.wrist.mesh.rotation.copy(this.log.mesh.rotation);
    this.wrist.mesh.scale.setScalar(0.9);
  }

  /** Einträge: die des Spikes plus Ton (überall). */
  menuItems(): MenuItem[] {
    const sfx = this.sfx;
    const common: MenuItem[] = [
      { id: 'sound', kind: 'toggle', label: 'Ton', value: !sfx.muted, onPress: () => { sfx.muted = !sfx.muted; } },
      { id: 'volume', kind: 'stepper', label: 'Lautstärke', value: `${Math.round(sfx.volume * 100)} %`,
        onMinus: () => { sfx.volume = Math.max(0, Math.round(sfx.volume * 10 - 1) / 10); },
        onPlus: () => { sfx.volume = Math.min(1, Math.round(sfx.volume * 10 + 1) / 10); } },
    ];
    return [...(this.spike.menu?.(this) ?? []), ...common];
  }

  /** Menü pro Frame: Sichtbarkeit, Strahl-Treffer, Trigger-Erfassung. Läuft vor `input.resolveCapture()`. */
  private updateMenu(): void {
    const items = this.menuItems();
    const xr = this.renderer.xr.isPresenting;
    if (!this.dom) this.dom = new DomMenu(document.getElementById('menu-host')!);
    this.dom.visible = !xr;
    if (!xr) { this.dom.update(items); this.wristVisible = false; this.wrist.mesh.visible = false; this.menuTrigPrev = false; return; }
    const left = this.input.left, right = this.input.right;
    if (left.pressed('a')) this.tab = this.tab === 'menu' ? 'log' : 'menu';
    if (this.panelAttached) {
      const cam = this.renderer.xr.getCamera();
      cam.updateMatrixWorld();
      const head = { pos: new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld).toArray() as [number, number, number], forward: new THREE.Vector3(0, 0, -1).transformDirection(cam.matrixWorld).toArray() as [number, number, number] };
      const mesh = this.tab === 'menu' ? this.wrist.mesh : this.log.mesh;
      mesh.visible = true; mesh.updateWorldMatrix(true, false);
      const pose = this.wrist.pose();
      const seen = gazeAt(head, pose, this.tab === 'menu' ? this.wristVisible : this.logVisible);
      if (this.tab === 'menu') { this.wristVisible = seen; this.logVisible = false; } else { this.logVisible = seen; this.wristVisible = false; }
      this.wrist.mesh.visible = this.wristVisible;
      this.log.mesh.visible = this.logVisible;
    }
    let hover: { id: string; part: MenuPart } | null = null;
    if (this.wristVisible && right.valid) {
      hover = this.wrist.pick(right.origin.toArray() as [number, number, number], right.dir.toArray() as [number, number, number]);
      const item = hover ? items.find((i) => i.id === hover!.id) : undefined;
      if (hover) right.captured = true;
      const down = right.rawTrigger > 0.5;
      if (hover && item && down && !this.menuTrigPrev && activate(item, hover.part)) {
        this.input.pulse(right, 0.4, 30);
        this.sfx.once('tick', right.origin.toArray() as [number, number, number]);
      }
      this.menuTrigPrev = down;
    } else this.menuTrigPrev = right.rawTrigger > 0.5;
    this.wrist.update(this.menuItems(), hover);
  }

  private addRayVisual(i: number): void {
    const c = this.input.controller(i);
    const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]);
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 }));
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.004), new THREE.MeshBasicMaterial({ color: 0xff3366 }));
    c.add(line); c.add(dot);
    this.rayObjs.push(line, dot);
  }

  async start(): Promise<void> {
    await this.spike.init(this);
    this.buildUi();
    this.renderer.setAnimationLoop((time, frame) => this.frame(time, frame as XRFrame | undefined));
  }

  private frame(time: number, frame?: XRFrame): void {
    const dt = this.lastT ? Math.min((time - this.lastT) / 1000, 0.1) : 0.016;
    this.lastT = time;
    this.ms.push(dt * 1000);
    if (this.ms.length > 90) this.ms.shift();
    const avg = this.ms.reduce((a, b) => a + b, 0) / this.ms.length;
    this.perf.fps = 1000 / avg; this.perf.ms = avg;
    this.input.update();
    this.updateMenu();
    this.input.resolveCapture();
    for (const o of this.rayObjs) o.visible = !this.rayHidden || this.wristVisible;
    const cam = this.renderer.xr.isPresenting ? this.renderer.xr.getCamera() : this.camera;
    cam.updateMatrixWorld();
    this.sfx.setListener(cam.matrixWorld.elements);
    const t0 = performance.now();
    this.spike.update(this, dt, frame);
    this.sfx.update(dt);
    this.log.tick(time);
    const t1 = performance.now();
    this.renderer.render(this.scene, this.camera);
    const t2 = performance.now();
    this.perf.updateMs = this.perf.updateMs * 0.9 + (t1 - t0) * 0.1;
    this.perf.renderMs = this.perf.renderMs * 0.9 + (t2 - t1) * 0.1;
    this.input.endFrame();
  }

  /** Für die Startseite: VR-Session direkt starten (muss aus einer Nutzergeste kommen). */
  enterVr(): Promise<void> { return this.enter('immersive-vr'); }
  /** Mixed Reality: Passthrough, echte Wände aus der Raumerkennung der Quest (plane-detection). */
  enterAr(): Promise<void> { return this.enter('immersive-ar'); }

  private async enter(mode: 'immersive-ar' | 'immersive-vr'): Promise<void> {
    this.sfx.resume();               // Klick = Nutzergeste
    try {
      const session = await navigator.xr!.requestSession(mode, {
        requiredFeatures: ['local-floor'],
        optionalFeatures: OPTIONAL_FEATURES,
      });
      this.session = session;
      this.scene.background = mode === 'immersive-ar' ? null : new THREE.Color(0x222831);
      await this.renderer.xr.setSession(session);
      session.addEventListener('end', () => {
        this.session = null;
        this.scene.background = new THREE.Color(0x222831);
        this.spike.onSessionEnd?.(this);
      });
      this.log.log(`Session ${mode}`, 'features:', (session as any).enabledFeatures ?? 'n/a');
      this.log.log('refresh', (session as any).frameRate ?? 'n/a', 'Hz');
      this.apiReport();
      this.spike.onSessionStart?.(this, session);
    } catch (err) {
      this.log.log('Session-Start fehlgeschlagen:', String(err));
    }
  }

  /** Listet alle WebXR-Klassenmitglieder, die dieser Browser tatsächlich kennt (API-Discovery für M0). */
  private apiReport(): void {
    for (const n of ['XRSession', 'XRFrame', 'XRAnchor', 'XRPlane', 'XRMesh', 'XRHitTestResult']) {
      const C = (window as any)[n];
      const members = C ? Object.getOwnPropertyNames(C.prototype).filter((k) => k !== 'constructor') : null;
      this.log.log(`API ${n}:`, members ? members.join(',') : 'FEHLT');
    }
  }

  private buildUi(): void {
    const ui = document.getElementById('ui')!;
    ui.innerHTML = `<div><a href="#">← Menü</a> · <b>${this.spike.title}</b></div>
      <div id="btns" style="margin:8px 0"></div>
      <div id="menu-host"></div>
      <div style="opacity:.8">${this.spike.help.map((h) => `• ${h}`).join('<br>')}</div>
      <div id="hudlog"></div>`;
    (this.log as any).dom = document.getElementById('hudlog');
    const btns = document.getElementById('btns')!;
    const add = (label: string, mode: 'immersive-ar' | 'immersive-vr') => {
      const b = document.createElement('button');
      b.textContent = label;
      b.disabled = true;
      b.onclick = () => this.enter(mode);
      btns.appendChild(b);
      navigator.xr?.isSessionSupported(mode).then((ok) => { b.disabled = !ok; this.log.log(mode, ok ? 'unterstützt' : 'NICHT unterstützt'); });
    };
    if (!navigator.xr) { btns.textContent = 'navigator.xr fehlt (kein Secure Context/WebXR).'; return; }
    add('Enter AR (Passthrough)', 'immersive-ar');
    add('Enter VR', 'immersive-vr');
  }
}
