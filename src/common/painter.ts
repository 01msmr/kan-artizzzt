import * as THREE from 'three';
import type { ConeSpec } from './cone';
import type { StencilMask } from '../core/stencils';
import { DEFAULT_DROPLETS, DropletBuffer, generateDroplets, type DropletConfig } from './droplets';

const VERT = /* glsl */ `
attribute vec4 aSeg;   // Start(x,y), Ende(x,y) in Canvas-Pixeln
attribute vec4 aRad;   // r0, r1, flow, seed
attribute vec3 aCol;
attribute vec2 aShape; // Drehwinkel (rad) und Seitenverhältnis des Flecks (1 = rund, Fan > 1)
attribute vec4 aPrev;  // Anschluss: Richtung (x,y) und Länge (z) des vorherigen Segments im selben Strich, z = 0: kein Anschluss
attribute vec3 aPoseA; // Kegel-Pinsel: Düsenpose am Anfang (Achsenkomponenten x, y und Höhe über der Wand in Pixeln)
attribute vec3 aPoseB; // ... am Ende
attribute vec2 aCone;  // halber Öffnungswinkel β (rad, 0 = kein Kegel-Pinsel) und Reichweite des Flecks (Pixel)
uniform vec2 uSize;
flat varying vec4 vSeg;
flat varying vec4 vRad;
flat varying vec3 vCol;
flat varying vec4 vPrev;
flat varying vec2 vShape;
flat varying vec3 vPoseA;
flat varying vec3 vPoseB;
flat varying vec2 vCone;
void main() {
  float rmax = aCone.x > 0.0 ? aCone.y : (max(aRad.x, aRad.y) + 1.5) * max(aShape.y, 1.0);
  vec2 mn = min(aSeg.xy, aSeg.zw) - rmax;
  vec2 mx = max(aSeg.xy, aSeg.zw) + rmax;
  vec2 px = mix(mn, mx, position.xy * 0.5 + 0.5);
  vSeg = aSeg; vRad = aRad; vCol = aCol; vPrev = aPrev; vShape = aShape; vPoseA = aPoseA; vPoseB = aPoseB; vCone = aCone;
  gl_Position = vec4(px / uSize * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG = /* glsl */ `
precision highp float;
uniform float uSoft;
uniform float uGrain;
uniform vec2 uOrigin;   // Versatz der Zeichenfläche im Canvas (kompakte Ebenen): Körnung bleibt an der Canvas-Position
flat varying vec4 vSeg;
flat varying vec4 vRad;
flat varying vec3 vCol;
flat varying vec4 vPrev;
flat varying vec2 vShape;
flat varying vec3 vPoseA;
flat varying vec3 vPoseB;
flat varying vec2 vCone;
// Ellipse -> Kreis: drehen und entlang der Hauptachse stauchen. Affine Abbildungen erhalten Minkowski-Summen: ein über den
// Strich gezogener elliptischer Fleck ist im transformierten Raum ein gewöhnlicher Kapsel-Strich (alle Verbindungsregeln gelten dort).
vec2 T(vec2 v) {
  float c = cos(vShape.x), s = sin(vShape.x);
  return vec2((c * v.x + s * v.y) / vShape.y, -s * v.x + c * v.y);
}
float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
void main() {
  // gl_FragCoord statt interpolierter Position: exakte Pixelmitte. Sonst entscheiden zwei Segmente an ihrer gemeinsamen
  // Grenze wegen Interpolationsfehlern (~0,004 px) unterschiedlich (Lücken oder Doppelpixel).
  vec2 px = gl_FragCoord.xy;
  bool cone = vCone.x > 0.0;                 // Kegel-Pinsel (Düsenpose) statt rundem Kapsel-Fleck; dann ist T die Identität
  vec2 a = vSeg.xy; vec2 ab = T(vSeg.zw - a);
  float l2 = dot(ab, ab);
  vec2 q = T(px - a);
  float t = 0.0;
  bool inCap = false;
  if (l2 > 1e-4) {
    t = dot(q, ab) / l2;
    if (t > 1.0) discard;                    // Ende stumpf: der nächste Abschnitt (oder die Endkappe) schließt exakt an
    inCap = t < 0.0;                         // t < 0: runde Startkappe (= runde Verbindung zum vorherigen Segment)
    t = clamp(t, 0.0, 1.0);
  } else {
    inCap = true;                            // Länge 0 mit Anschluss = Endkappe, gilt wie eine Startkappe
  }
  // Anschluss an das vorherige Segment: dessen Fläche ist schon gemalt, hier auslassen (jeder Pixel nur einmal).
  if (vPrev.z > 0.0) {
    vec2 pv = T(vPrev.xy * vPrev.z);
    float pl = length(pv);
    vec2 pd = pv / max(pl, 1e-6);
    float along = dot(q, pd);                // Position relativ zur Endebene des vorherigen Segments
    float lat = abs(q.x * pd.y - q.y * pd.x);
    // Kappe: nur jenseits der Endebene malen (der Keil der Außenseite). Dahinter liegt schon Farbe, auch wenn das
    // vorherige Segment kürzer als der Radius ist.
    if (inCap && along <= 0.0) discard;
    // Rechteck: die Überlappung auf der Innenseite des Knicks auslassen
    if (!inCap && along <= 0.0 && along >= -pl && lat <= (cone ? vCone.y : vRad.x)) discard;
  }
  float alpha;
  if (cone) {
    // Pro Wandpunkt: Strahl von der Düse N zum Punkt P. Farbmenge ~ Profil(θ) · cos φ / d²  (θ: Winkel zur Achse, φ: Auftreffwinkel)
    vec2 H = a + (vSeg.zw - a) * t;                       // Treffpunkt der Achse an dieser Stelle des Segments
    vec3 pose = mix(vPoseA, vPoseB, t);
    float h = max(pose.z, 1e-3);                          // Höhe der Düse über der Wand
    float az = sqrt(max(1.0 - dot(pose.xy, pose.xy), 0.0025));   // Wandkomponente der Achse (Betrag), mindestens 0,05
    float dAxis = h / az;                                 // Abstand Düse → Treffpunkt entlang der Achse
    vec3 axis3 = vec3(pose.xy, -az);
    vec3 N = vec3(H - dAxis * pose.xy, h);                // Düsenposition (Fußpunkt = H − dAxis·axy)
    vec3 v = vec3(px, 0.0) - N;
    float dist = length(v);
    float theta = atan(length(cross(v, axis3)), dot(v, axis3));
    float beta = vCone.x;
    float we = min(max(beta * uSoft, 1.0 / dist), beta);  // Randbreite im Winkelraum: nah an der Düse ist derselbe Winkel eine kürzere Strecke, der Rand scharf
    float prof = 1.0 - smoothstep(beta - we, beta, theta);
    if (prof <= 0.0) discard;
    float dens = prof * (h / dist) * (dAxis / dist) * (dAxis / dist);
    float n = hash(floor(px + uOrigin) + vRad.w * 37.0);
    float grain = mix(1.0, smoothstep(0.15, 0.85, n), uGrain);
    alpha = clamp(dens * vRad.z * grain, 0.0, 1.0);
  } else {
    float r = mix(vRad.x, vRad.y, t);
    float d = length(q - ab * t);
    float w = max(1.0, r * uSoft);
    float core = 1.0 - smoothstep(r - w, r, d);
    if (core <= 0.0) discard;
    float n = hash(floor(px + uOrigin) + vRad.w * 37.0);
    float grain = mix(1.0, smoothstep(0.15, 0.85, n), uGrain);
    alpha = clamp(core * vRad.z * grain, 0.0, 1.0);
  }
  gl_FragColor = vec4(vCol * alpha, alpha);   // premultiplied
}`;

const VERT_DROP = /* glsl */ `
attribute vec3 aDrop;   // Mitte (x, y) und Radius in Canvas-Pixeln
attribute vec3 aDCol;
uniform vec2 uSize;
flat varying vec3 vD;
flat varying vec3 vC;
void main() {
  float half_ = max(1.0, aDrop.z + 1.0);
  vec2 px = aDrop.xy + position.xy * half_;
  vD = aDrop; vC = aDCol;
  gl_Position = vec4(px / uSize * 2.0 - 1.0, 0.0, 1.0);
}`;

// Tröpfchen kleiner als ein Pixel verteilen ihre Fläche bilinear auf die Nachbarpixel (Deckung bleibt erhalten, das Korn ist die
// echte Zufallsstatistik der Tröpfchen); größere sind Scheiben mit Kantenglättung. Dazwischen weicher Übergang.
const FRAG_DROP = /* glsl */ `
precision highp float;
flat varying vec3 vD;
flat varying vec3 vC;
void main() {
  vec2 d = gl_FragCoord.xy - vD.xy;
  float r = vD.z;
  float tent = max(0.0, 1.0 - abs(d.x)) * max(0.0, 1.0 - abs(d.y)) * 3.14159265 * r * r;
  float disc = clamp(r + 0.5 - length(d), 0.0, 1.0);
  float a = mix(tent, disc, smoothstep(0.35, 0.7, r));
  if (a <= 0.0) discard;
  gl_FragColor = vec4(vC * a, a);   // premultiplied
}`;

const DROP_CHUNK = 32768;

/**
 * Anzeige-Material für eine Farbschicht, deren Textur bereits premultiplied ist (rgb = Farbe · Alpha). three.js' `premultipliedAlpha: true` würde rgb im Shader
 * noch einmal mit Alpha multiplizieren (→ Farbe · Alpha², heller Farbton wirkt an weichen Rändern dunkel/grau). Darum reines "One, OneMinusSrcAlpha" ohne Shader-Multiplikation.
 */
export function premultipliedMaterial(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    transparent: true, depthWrite: false, premultipliedAlpha: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
}

export interface Segment {
  ax: number; ay: number; bx: number; by: number; // Canvas-Pixel
  r0: number; r1: number;                         // Radien in Pixeln
  flow: number;                                   // Deckkraft 0..1
  color: THREE.Color;
  /** Richtung (normiert) und Länge des vorherigen Segments im selben Strich. prevLen = 0: kein Anschluss. */
  prevDx?: number; prevDy?: number; prevLen?: number;
  /** Fan-Kopf: Drehwinkel der Hauptachse (rad, im Canvas) und Seitenverhältnis (Hauptachse/Nebenachse). Standard: rund. */
  angle?: number; aspect?: number;
  /** Kegel-Pinsel (statt rundem Fleck): Düsenpose am Anfang/Ende, halber Öffnungswinkel β (rad) und Reichweite (Pixel). Radien werden dann nicht verwendet. */
  poseA?: [number, number, number]; poseB?: [number, number, number]; beta?: number; reach?: number;
  /** Schablonen zwischen Düse und Wand (nur Kegel-Pinsel als Tröpfchen). Wird nicht protokolliert: Undo arbeitet mit Ebenen. */
  masks?: readonly StencilMask[];
  /** Rauschmuster-Seed (nur für Wiederholungen: gleiche Segmente ergeben exakt die gleichen Pixel). Standard: fortlaufend. */
  seed?: number;
}

/**
 * Rendert Striche als Kapsel-Segmente (SDF im Fragment-Shader) in eine RenderTarget-Textur.
 * Kosten hängen von Segmentzahl und Fläche ab, nicht von der Geschwindigkeit (docs/PLAN.md, Abschnitt 7).
 */
export class SegmentPainter {
  readonly rt: THREE.WebGLRenderTarget;
  readonly material: THREE.ShaderMaterial;
  gpuMs = 0;
  segmentsLastFlush = 0;
  /** Kegel-Striche als Tröpfchen ('droplets', Standard) oder als weiches Dichtefeld ('density', altes Modell). */
  sprayMode: 'droplets' | 'density' = 'droplets';
  /** Auflösung des Canvas (Pixel je Meter), für die Tröpfchengrößen. */
  pxPerM = 1280;
  droplets: DropletConfig = { ...DEFAULT_DROPLETS };
  dropletsLastFlush = 0;
  /** CPU-Zeit (ms), die das Erzeugen der Tröpfchen im letzten Flush gekostet hat (gleitend gemittelt). */
  dropGenMs = 0;
  private dropGenAcc = 0;
  /** Ziel für Zwischen-Flushes beim Wechsel der Zeichenart (Wiederholung zeichnet in ein anderes Ziel als `rt`). */
  autoTarget: THREE.WebGLRenderTarget | null = null;
  private dropBuf = new DropletBuffer();
  private dropRuns: { count: number; r: number; g: number; b: number }[] = [];
  private dropGeo = new THREE.InstancedBufferGeometry();
  private dropMat: THREE.ShaderMaterial;
  private dropScene = new THREE.Scene();
  private dropA: THREE.InstancedBufferAttribute; private dropC: THREE.InstancedBufferAttribute;
  private lastKind: 'seg' | 'drop' | null = null;
  /** Strich-Ebene: Alles, was hinzugefügt wird, wird zusätzlich in dieses Ziel gezeichnet (siehe PaintHistory). */
  layerTarget: THREE.WebGLRenderTarget | null = null;
  private pendingLayer: THREE.WebGLRenderTarget | null = null;
  private layerOps: { crop: THREE.ShaderMaterial; draw: THREE.ShaderMaterial; scene: THREE.Scene; cropScene: THREE.Scene } | null = null;
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private geo = new THREE.InstancedBufferGeometry();
  private seg: Float32Array; private rad: Float32Array; private col: Float32Array; private prev: Float32Array; private shape: Float32Array; private poseA: Float32Array; private poseB: Float32Array; private coneArr: Float32Array;
  private attrs: THREE.InstancedBufferAttribute[] = [];
  private count = 0;
  private blit: { scene: THREE.Scene; mat: THREE.ShaderMaterial } | null = null;
  private seed = 0;
  /** Seed des zuletzt hinzugefügten Segments (für das Strichprotokoll). */
  lastSeed = 0;
  private timer: any = null;
  private queries: any[] = [];
  /** Mipmaps der Anzeigetextur (siehe Konstruktor). */
  readonly mipEnabled: boolean;
  mipEvery = 4;
  /** Wie oft die Mipmaps neu berechnet wurden (Messung). */
  mipUpdates = 0;
  private mipDirty = false;
  private mipCounter = 0;
  private mipIdle = 0;
  private mipScene = new THREE.Scene();

  /**
   * `mipmaps`: Die Anzeigetextur bekommt Mipmaps und anisotrope Filterung (ruhiges Bild bei Abstand und flachem Blickwinkel). Sie werden nicht
   * bei jedem Flush neu berechnet (kostet), sondern höchstens jeden `mipEvery`-ten und einmal kurz nach dem letzten Malen (`tick`).
   */
  constructor(private renderer: THREE.WebGLRenderer, readonly width: number, readonly height: number, readonly maxSegments = 8192, opts: { mipmaps?: boolean } = {}) {
    this.mipEnabled = !!opts.mipmaps;
    this.rt = new THREE.WebGLRenderTarget(width, height, {
      format: THREE.RGBAFormat, type: THREE.UnsignedByteType,
      minFilter: this.mipEnabled ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter,
      depthBuffer: false, stencilBuffer: false, generateMipmaps: this.mipEnabled,           // true: Speicher für alle Stufen anlegen
    });
    if (this.mipEnabled) this.rt.texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    this.seg = new Float32Array(maxSegments * 4);
    this.rad = new Float32Array(maxSegments * 4);
    this.col = new Float32Array(maxSegments * 3);
    this.prev = new Float32Array(maxSegments * 4);
    this.shape = new Float32Array(maxSegments * 2);
    this.poseA = new Float32Array(maxSegments * 3);
    this.poseB = new Float32Array(maxSegments * 3);
    this.coneArr = new Float32Array(maxSegments * 2);

    const corner = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);
    this.geo.setAttribute('position', new THREE.BufferAttribute(corner, 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    const mk = (name: string, arr: Float32Array, n: number) => {
      const a = new THREE.InstancedBufferAttribute(arr, n);
      a.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(name, a);
      this.attrs.push(a);
    };
    mk('aSeg', this.seg, 4); mk('aRad', this.rad, 4); mk('aCol', this.col, 3); mk('aPrev', this.prev, 4); mk('aShape', this.shape, 2); mk('aPoseA', this.poseA, 3); mk('aPoseB', this.poseB, 3); mk('aCone', this.coneArr, 2);

    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG,
      uniforms: { uSize: { value: new THREE.Vector2(width, height) }, uSoft: { value: 0.5 }, uGrain: { value: 0.5 }, uOrigin: { value: new THREE.Vector2(0, 0) } },
      transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    const mesh = new THREE.Mesh(this.geo, this.material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);

    this.dropGeo.setAttribute('position', new THREE.BufferAttribute(corner, 3));
    this.dropGeo.setIndex([0, 1, 2, 0, 2, 3]);
    this.dropA = new THREE.InstancedBufferAttribute(new Float32Array(DROP_CHUNK * 3), 3); this.dropA.setUsage(THREE.DynamicDrawUsage);
    this.dropC = new THREE.InstancedBufferAttribute(new Float32Array(DROP_CHUNK * 3), 3); this.dropC.setUsage(THREE.DynamicDrawUsage);
    this.dropGeo.setAttribute('aDrop', this.dropA); this.dropGeo.setAttribute('aDCol', this.dropC);
    this.dropMat = new THREE.ShaderMaterial({
      vertexShader: VERT_DROP, fragmentShader: FRAG_DROP,
      uniforms: { uSize: { value: new THREE.Vector2(width, height) } },
      transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    const dmesh = new THREE.Mesh(this.dropGeo, this.dropMat);
    dmesh.frustumCulled = false;
    this.dropScene.add(dmesh);

    const gl = renderer.getContext() as WebGL2RenderingContext;
    this.timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.clear();
    if (this.mipEnabled) this.rt.texture.generateMipmaps = false;                     // ab jetzt nur gezielt (updateMips)
  }

  dispose(): void {
    this.rt.dispose();
    this.geo.dispose();
    this.material.dispose();
    this.dropGeo.dispose();
    this.dropMat.dispose();
    this.layerOps?.crop.dispose(); this.layerOps?.draw.dispose();
  }

  /** Mipmaps neu berechnen: ein leerer Render in die Textur löst die Berechnung aus. */
  private updateMips(): void {
    if (!this.mipEnabled) return;
    const t = this.rt.texture;
    t.generateMipmaps = true;
    this.withTarget(this.rt, () => this.renderer.render(this.mipScene, this.cam));
    t.generateMipmaps = false;
    this.mipDirty = false; this.mipUpdates++;
  }

  /** Die Textur hat sich geändert: Mipmaps beizeiten nachziehen (jeden `mipEvery`-ten Flush, sonst im Leerlauf). */
  private noteChanged(): void {
    if (!this.mipEnabled) return;
    this.mipDirty = true; this.mipIdle = 0;
    if (++this.mipCounter % this.mipEvery === 0) this.updateMips();
  }

  /** Einmal pro Frame: Kurz nach dem letzten Malen die Mipmaps abschließen. */
  tick(dt: number): void {
    if (!this.mipDirty) return;
    this.mipIdle += dt;
    if (this.mipIdle > 0.25) this.updateMips();
  }

  /** Geschätzter Speicher der Anzeigetextur (Bytes), mit Mipmaps ca. +33 %. */
  get textureBytes(): number { return Math.round(this.width * this.height * 4 * (this.mipEnabled ? 4 / 3 : 1)); }

  get hasGpuTimer(): boolean { return !!this.timer; }
  get pending(): number { return this.count; }
  /** Anhängige Tröpfchen (noch nicht gezeichnet). */
  get pendingDroplets(): number { return this.dropBuf.count; }

  /** Neues, leeres Ziel mit denselben Eigenschaften (z. B. Checkpoint für Undo). */
  createTarget(): THREE.WebGLRenderTarget {
    const t = new THREE.WebGLRenderTarget(this.width, this.height, {
      format: THREE.RGBAFormat, type: THREE.UnsignedByteType,
      minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
      depthBuffer: false, stencilBuffer: false, generateMipmaps: false,
    });
    this.clear(t);
    return t;
  }

  clear(target: THREE.WebGLRenderTarget = this.rt): void {
    const r = this.renderer;
    const prevRT = r.getRenderTarget();
    const prevColor = new THREE.Color(); r.getClearColor(prevColor);
    const prevAlpha = r.getClearAlpha();
    r.setRenderTarget(target);
    r.setClearColor(0x000000, 0);
    r.clear(true, false, false);
    r.setRenderTarget(prevRT);
    r.setClearColor(prevColor, prevAlpha);
    if (target === this.rt) { this.count = 0; this.dropBuf.clear(); this.dropRuns.length = 0; this.lastKind = null; this.noteChanged(); }
  }

  /** Pixel aus einem anderen Ziel gleicher Größe übernehmen (ohne Blending), z. B. Checkpoint → Canvas. */
  copyFrom(src: THREE.WebGLRenderTarget | THREE.Texture): void {
    if (!this.blit) {
      const mat = new THREE.ShaderMaterial({
        uniforms: { tDiffuse: { value: null } },
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main() { gl_FragColor = texture2D(tDiffuse, vUv); }',
        blending: THREE.NoBlending, depthTest: false, depthWrite: false,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
      mesh.frustumCulled = false;
      const scene = new THREE.Scene(); scene.add(mesh);
      this.blit = { scene, mat };
    }
    const r = this.renderer;
    const xrWas = r.xr.enabled, autoClear = r.autoClear, prevRT = r.getRenderTarget();
    r.xr.enabled = false; r.autoClear = false;
    this.blit.mat.uniforms.tDiffuse.value = 'texture' in src ? src.texture : src;
    r.setRenderTarget(this.rt);
    r.render(this.blit.scene, this.cam);
    r.setRenderTarget(prevRT); r.autoClear = autoClear; r.xr.enabled = xrWas;
    this.noteChanged();
  }

  add(s: Segment): boolean {
    if ((s.beta ?? 0) > 0 && this.sprayMode === 'droplets') return this.addDroplets(s);
    if (this.count >= this.maxSegments) return false;
    this.switchKind('seg');
    const i = this.count++;
    this.seg.set([s.ax, s.ay, s.bx, s.by], i * 4);
    const seed = s.seed ?? this.seed++ % 1024;
    this.lastSeed = seed;
    this.rad.set([s.r0, s.r1, s.flow, seed * 0.618], i * 4);
    this.col.set([s.color.r, s.color.g, s.color.b], i * 3);
    this.prev.set([s.prevDx ?? 0, s.prevDy ?? 0, s.prevLen ?? 0, 0], i * 4);
    this.shape.set([s.angle ?? 0, Math.max(1, s.aspect ?? 1)], i * 2);
    this.poseA.set(s.poseA ?? [0, 0, 0], i * 3);
    this.poseB.set(s.poseB ?? s.poseA ?? [0, 0, 0], i * 3);
    this.coneArr.set([s.beta ?? 0, s.reach ?? 0], i * 2);
    return true;
  }

  /** Einzelnes Tröpfchen (Canvas-Pixel) direkt zeichnen, z. B. auf einer Schablone aufgefangene Farbe. */
  addRaw(x: number, y: number, r: number, cr: number, cg: number, cb: number): void {
    this.switchKind('drop');
    this.dropBuf.push(x, y, r);
    const last = this.dropRuns[this.dropRuns.length - 1];
    if (last && last.r === cr && last.g === cg && last.b === cb) last.count++;
    else this.dropRuns.push({ count: 1, r: cr, g: cg, b: cb });
  }

  /** Zeichenart gewechselt: Anhängiges der anderen Art vorher zeichnen, damit die Reihenfolge der Striche stimmt. */
  private switchKind(kind: 'seg' | 'drop'): void {
    const pending = this.count > 0 || this.dropBuf.count > 0;
    if (pending && ((this.lastKind && this.lastKind !== kind) || this.pendingLayer !== this.layerTarget)) this.flush(this.autoTarget ?? this.rt);
    this.lastKind = kind;
    this.pendingLayer = this.layerTarget;
  }

  /** Kegel-Segment als Tröpfchen (CPU, deterministisch aus dem Seed). */
  private addDroplets(s: Segment): boolean {
    this.switchKind('drop');
    const seed = s.seed ?? this.seed++ % 1024;
    this.lastSeed = seed;
    const pa = s.poseA ?? [0, 0, 0], pb = s.poseB ?? pa;
    const before = this.dropBuf.count;
    const t0 = performance.now();
    generateDroplets({
      ax: s.ax, ay: s.ay, bx: s.bx, by: s.by, poseA: pa, poseB: pb, beta: s.beta ?? 0, reach: s.reach ?? 0, flow: s.flow,
      soft: this.material.uniforms.uSoft.value, grain: this.material.uniforms.uGrain.value, seed, pxPerM: this.pxPerM, masks: s.masks,
    }, this.droplets, this.dropBuf);
    this.dropGenAcc += performance.now() - t0;
    if (this.dropBuf.blockedMask.length) {                                      // auf Schablonen aufgefangen: dort lackieren
      const bm = this.dropBuf.blockedMask, b = this.dropBuf.blocked;
      for (let i = 0; i < bm.length; i++) bm[i].paint?.splat(b[i * 3], b[i * 3 + 1], b[i * 3 + 2], s.color.r, s.color.g, s.color.b);
      bm.length = 0; b.length = 0;
    }
    const n = this.dropBuf.count - before;
    if (n > 0) this.dropRuns.push({ count: n, r: s.color.r, g: s.color.g, b: s.color.b });
    if (this.dropBuf.count > 400000) this.flush(this.autoTarget ?? this.rt);      // Speicher bei langen Wiederholungen begrenzen
    return true;
  }

  get brush(): { soft: number; grain: number } {
    return { soft: this.material.uniforms.uSoft.value, grain: this.material.uniforms.uGrain.value };
  }

  setBrush(soft: number, grain: number): void {
    this.material.uniforms.uSoft.value = soft;
    this.material.uniforms.uGrain.value = grain;
  }

  /** Zeichnet alle gesammelten Segmente. Vor dem Haupt-Render aufrufen (auch innerhalb einer XR-Session). */
  flush(target: THREE.WebGLRenderTarget = this.rt): void {
    this.collectTimer();
    this.lastKind = null;
    const layer = this.pendingLayer;
    this.pendingLayer = null;
    const targets = layer && target === this.rt ? [target, layer] : [target];     // Strich-Ebene: derselbe Inhalt zusätzlich in die Ebene
    const hadDrops = this.dropBuf.count > 0;
    if (hadDrops) this.flushDroplets(targets);
    if (this.count === 0) { this.segmentsLastFlush = 0; if (hadDrops && target === this.rt) this.noteChanged(); return; }
    for (const a of this.attrs) { a.clearUpdateRanges(); a.addUpdateRange(0, this.count * a.itemSize); a.needsUpdate = true; }
    this.geo.instanceCount = this.count;
    const r = this.renderer;
    const xrWas = r.xr.enabled;
    const autoClear = r.autoClear;
    const prevRT = r.getRenderTarget();
    r.xr.enabled = false;            // sonst würde three die XR-Kamera für den Offscreen-Pass einsetzen
    r.autoClear = false;
    let q: any = null;
    if (this.timer) {
      const gl = r.getContext() as WebGL2RenderingContext;
      q = gl.createQuery();
      gl.beginQuery(this.timer.TIME_ELAPSED_EXT, q);
    }
    for (const t of targets) { r.setRenderTarget(t); r.render(this.scene, this.cam); }
    if (q) {
      (r.getContext() as WebGL2RenderingContext).endQuery(this.timer.TIME_ELAPSED_EXT);
      this.queries.push(q);
    }
    r.setRenderTarget(prevRT);
    r.autoClear = autoClear;
    r.xr.enabled = xrWas;
    this.segmentsLastFlush = this.count;
    this.count = 0;
    if (target === this.rt) this.noteChanged();
  }

  // ---------------- Ebenen (Undo) ----------------

  /** Leere Ebene (z. B. Strich-Ebene oder Checkpoint) beliebiger Größe. */
  createLayerTarget(w: number, h: number): THREE.WebGLRenderTarget {
    const t = new THREE.WebGLRenderTarget(w, h, {
      format: THREE.RGBAFormat, type: THREE.UnsignedByteType,
      minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
      depthBuffer: false, stencilBuffer: false, generateMipmaps: false,
    });
    this.clear(t);
    return t;
  }

  private ops() {
    if (this.layerOps) return this.layerOps;
    const quad = new THREE.PlaneGeometry(2, 2);
    const crop = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, uOffset: { value: new THREE.Vector2() }, uSrcSize: { value: new THREE.Vector2() } },
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform sampler2D tSrc; uniform vec2 uOffset; uniform vec2 uSrcSize; void main() { gl_FragColor = texture2D(tSrc, (gl_FragCoord.xy + uOffset) / uSrcSize); }',
      blending: THREE.NoBlending, depthTest: false, depthWrite: false,
    });
    const draw = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, uRect: { value: new THREE.Vector4() }, uSize: { value: new THREE.Vector2() } },
      vertexShader: 'uniform vec4 uRect; uniform vec2 uSize; varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; vec2 px = uRect.xy + vUv * uRect.zw; gl_Position = vec4(px / uSize * 2.0 - 1.0, 0.0, 1.0); }',
      fragmentShader: 'uniform sampler2D tSrc; varying vec2 vUv; void main() { gl_FragColor = texture2D(tSrc, vUv); }',
      transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    const mk = (m: THREE.ShaderMaterial) => { const mesh = new THREE.Mesh(quad, m); mesh.frustumCulled = false; const sc = new THREE.Scene(); sc.add(mesh); return sc; };
    this.layerOps = { crop, draw, scene: mk(draw), cropScene: mk(crop) };
    return this.layerOps;
  }

  private withTarget(target: THREE.WebGLRenderTarget, fn: () => void): void {
    const r = this.renderer;
    const xrWas = r.xr.enabled, autoClear = r.autoClear, prevRT = r.getRenderTarget();
    r.xr.enabled = false; r.autoClear = false;
    r.setRenderTarget(target);
    try { fn(); } finally { r.setRenderTarget(prevRT); r.autoClear = autoClear; r.xr.enabled = xrWas; }
  }

  /** Ausschnitt (x, y, w, h in Pixeln) eines Ziels als neue, kompakte Ebene. */
  crop(src: THREE.WebGLRenderTarget, x: number, y: number, w: number, h: number): THREE.WebGLRenderTarget {
    const out = this.createLayerTarget(w, h);
    const o = this.ops();
    o.crop.uniforms.tSrc.value = src.texture;
    o.crop.uniforms.uOffset.value.set(x, y);
    o.crop.uniforms.uSrcSize.value.set(src.width, src.height);
    this.withTarget(out, () => this.renderer.render(o.cropScene, this.cam));
    return out;
  }

  /** Ausschnitt eines Ziels leeren (transparent). */
  clearRegion(rt: THREE.WebGLRenderTarget, x: number, y: number, w: number, h: number): void {
    const r = this.renderer;
    const prevRT = r.getRenderTarget();
    const prevColor = new THREE.Color(); r.getClearColor(prevColor);
    const prevAlpha = r.getClearAlpha();
    r.setRenderTarget(rt);
    rt.scissor.set(x, y, w, h); rt.scissorTest = true;
    r.setClearColor(0x000000, 0);
    r.clear(true, false, false);
    rt.scissorTest = false;
    r.setRenderTarget(prevRT);
    r.setClearColor(prevColor, prevAlpha);
  }

  /** Ebene an Pixelposition (x, y) über das Ziel legen (Standard: Canvas). */
  drawLayer(layer: THREE.WebGLRenderTarget, x: number, y: number, target: THREE.WebGLRenderTarget = this.rt): void {
    const o = this.ops();
    o.draw.uniforms.tSrc.value = layer.texture;
    o.draw.uniforms.uRect.value.set(x, y, layer.width, layer.height);
    o.draw.uniforms.uSize.value.set(target.width, target.height);
    this.withTarget(target, () => this.renderer.render(o.scene, this.cam));
    if (target === this.rt) this.noteChanged();
  }

  /** Zeichenfläche für ein anderes Ziel umstellen (kompakte Ebene beim Nachzeichnen von Drips). */
  setViewSize(w: number, h: number, ox = 0, oy = 0): void {
    this.material.uniforms.uSize.value.set(w, h);
    this.material.uniforms.uOrigin.value.set(ox, oy);
    this.dropMat.uniforms.uSize.value.set(w, h);
  }

  /** Tröpfchen in Blöcken zeichnen (Reihenfolge wie erzeugt). */
  private flushDroplets(targets: THREE.WebGLRenderTarget[]): void {
    const buf = this.dropBuf, total = buf.count;
    const r = this.renderer;
    const xrWas = r.xr.enabled, autoClear = r.autoClear, prevRT = r.getRenderTarget();
    r.xr.enabled = false; r.autoClear = false;
    let q: any = null;
    if (this.timer) {
      const gl = r.getContext() as WebGL2RenderingContext;
      q = gl.createQuery();
      gl.beginQuery(this.timer.TIME_ELAPSED_EXT, q);
    }
    let run = 0, inRun = 0;
    const A = this.dropA.array as Float32Array, C = this.dropC.array as Float32Array;
    for (let start = 0; start < total; start += DROP_CHUNK) {
      const n = Math.min(DROP_CHUNK, total - start);
      A.set(buf.data.subarray(start * 3, (start + n) * 3), 0);
      for (let i = 0; i < n; i++) {
        while (inRun >= this.dropRuns[run].count) { run++; inRun = 0; }
        const c = this.dropRuns[run];
        C[i * 3] = c.r; C[i * 3 + 1] = c.g; C[i * 3 + 2] = c.b;
        inRun++;
      }
      for (const a of [this.dropA, this.dropC]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 3); a.needsUpdate = true; }
      this.dropGeo.instanceCount = n;
      for (const t of targets) { r.setRenderTarget(t); r.render(this.dropScene, this.cam); }
    }
    if (q) {
      (r.getContext() as WebGL2RenderingContext).endQuery(this.timer.TIME_ELAPSED_EXT);
      this.queries.push(q);
    }
    r.setRenderTarget(prevRT); r.autoClear = autoClear; r.xr.enabled = xrWas;
    this.dropletsLastFlush = total;
    this.dropGenMs = this.dropGenMs * 0.9 + this.dropGenAcc * 0.1; this.dropGenAcc = 0;
    buf.clear(); this.dropRuns.length = 0;
  }

  private collectTimer(): void {
    if (!this.timer || this.queries.length === 0) return;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const disjoint = gl.getParameter(this.timer.GPU_DISJOINT_EXT);
    while (this.queries.length) {
      const q = this.queries[0];
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
      this.queries.shift();
      if (!disjoint) {
        const ns = gl.getQueryParameter(q, gl.QUERY_RESULT) as number;
        this.gpuMs = this.gpuMs * 0.9 + (ns / 1e6) * 0.1;
      }
      gl.deleteQuery(q);
    }
    if (this.queries.length > 8) this.queries.splice(0, this.queries.length - 8).forEach((q) => gl.deleteQuery(q));
  }
}

/**
 * Ein zusammenhängender Strich aus Segmenten. Kümmert sich um Anschlüsse (kein Doppelmalen an Gelenken, runde Verbindungen),
 * Verweilen (Farbe sammelt sich an derselben Stelle) und die runde Endkappe.
 */
export class Stroke {
  private last: { x: number; y: number; r: number; cone?: ConeSpec } | null = null;
  private dir = { dx: 0, dy: 0, len: 0 };
  private moved = false;
  private lastFlow = 0;
  private still = 0;
  private angle = 0;
  private aspect = 1;
  private coneOut = false;
  /** Schablonen für die folgenden Segmente (Kegel-Pinsel als Tröpfchen). */
  masks: readonly StencilMask[] | undefined;

  /**
   * dwellFrames: So viele Frames ohne Bewegung vergehen, bevor Verweilen Farbe sammelt. Bei Controllerpose 0 (jeder Frame
   * liefert eine neue Pose). Bei Maus/Touch ca. 3, denn Zeigerereignisse kommen seltener als Frames und würden sonst Perlen malen.
   */
  /** `emit`: eigener Empfänger für die Segmente (z. B. Strichprotokoll). Standard: direkt in den Painter. */
  constructor(readonly painter: SegmentPainter, public color: THREE.Color, private dwellFrames = 0, public emit?: (s: Segment) => void) {}

  private out(s: Segment): void {
    if ((s.beta ?? 0) > 0) { this.coneOut = true; if (this.masks) s.masks = this.masks; }
    if (this.emit) this.emit(s); else this.painter.add(s);
  }

  get active(): boolean { return this.last !== null; }

  /** Kegel-Felder für ein Segment von `from` nach `to` (leer, wenn kein Kegel-Pinsel verwendet wird). */
  private coneFields(from: ConeSpec | undefined, to: ConeSpec | undefined): Partial<Segment> {
    if (!to) return {};
    const a = from ?? to;
    return {
      poseA: [a.pose.ax, a.pose.ay, a.pose.h], poseB: [to.pose.ax, to.pose.ay, to.pose.h],
      beta: to.beta, reach: Math.max(a.reach, to.reach), angle: 0, aspect: 1,
    };
  }

  /**
   * Neuen Punkt anhängen (Canvas-Pixel, Radius in Pixeln, Deckkraft dieses Frames, optional elliptische Form des Fans).
   * Mit `cone` wird statt des runden Flecks der Kegel-Pinsel verwendet (Düsenpose, schräge Schnittebene des Sprühkegels), `r` gilt dann nicht.
   */
  extend(x: number, y: number, r: number, flow: number, angle = 0, aspect = 1, cone?: ConeSpec): void {
    this.angle = angle; this.aspect = aspect;
    const l = this.last;
    if (!l) { this.last = { x, y, r, cone }; this.lastFlow = flow; return; } // erster Punkt: noch nichts malen
    const dx = x - l.x, dy = y - l.y, len = Math.hypot(dx, dy);
    this.lastFlow = flow;
    if (len < 0.25) { // Verweilen: Farbe sammelt sich als Scheibe
      this.still++;
      if (this.still <= this.dwellFrames) return;
      this.out({ ax: l.x, ay: l.y, bx: l.x, by: l.y, r0: r, r1: r, flow, color: this.color, angle, aspect, ...this.coneFields(cone, cone) });
      this.last = { x: l.x, y: l.y, r, cone };
      return;
    }
    this.still = 0;
    this.out({
      ax: l.x, ay: l.y, bx: x, by: y, r0: l.r, r1: r, flow, color: this.color, angle, aspect,
      prevDx: this.dir.dx, prevDy: this.dir.dy, prevLen: this.dir.len, ...this.coneFields(l.cone, cone),
    });
    this.dir = { dx: dx / len, dy: dy / len, len };
    this.last = { x, y, r, cone };
    this.moved = true;
  }

  /** Strich beenden: runde Endkappe (bzw. ein Punkt, wenn sich der Stift nie bewegt hat). */
  end(): void {
    const l = this.last;
    if (!l) return;
    // Tröpfchen brauchen keine Endkappe (kein Gelenk): nur ein einzelner Tupfer ohne vorheriges Segment wird noch gesprüht
    const droplets = !!l.cone && this.painter.sprayMode === 'droplets';
    if (droplets && this.coneOut) { this.last = null; this.moved = false; this.dir = { dx: 0, dy: 0, len: 0 }; this.coneOut = false; return; }
    this.out({
      ax: l.x, ay: l.y, bx: l.x, by: l.y, r0: l.r, r1: l.r, flow: this.lastFlow, color: this.color, angle: this.angle, aspect: this.aspect,
      ...this.coneFields(l.cone, l.cone),
      ...(this.moved ? { prevDx: this.dir.dx, prevDy: this.dir.dy, prevLen: this.dir.len } : {}),
    });
    this.last = null;
    this.moved = false;
    this.coneOut = false;
    this.dir = { dx: 0, dy: 0, len: 0 };
  }
}
