import * as THREE from 'three';

const VERT = /* glsl */ `
attribute vec4 aSeg;   // Start(x,y), Ende(x,y) in Canvas-Pixeln
attribute vec4 aRad;   // r0, r1, flow, seed
attribute vec3 aCol;
attribute vec2 aShape; // Drehwinkel (rad) und Seitenverhältnis des Flecks (1 = rund, Fan > 1)
attribute vec4 aPrev;  // Anschluss: Richtung (x,y) und Länge (z) des vorherigen Segments im selben Strich, z = 0: kein Anschluss
uniform vec2 uSize;
flat varying vec4 vSeg;
flat varying vec4 vRad;
flat varying vec3 vCol;
flat varying vec4 vPrev;
flat varying vec2 vShape;
void main() {
  float rmax = (max(aRad.x, aRad.y) + 1.5) * max(aShape.y, 1.0);
  vec2 mn = min(aSeg.xy, aSeg.zw) - rmax;
  vec2 mx = max(aSeg.xy, aSeg.zw) + rmax;
  vec2 px = mix(mn, mx, position.xy * 0.5 + 0.5);
  vSeg = aSeg; vRad = aRad; vCol = aCol; vPrev = aPrev; vShape = aShape;
  gl_Position = vec4(px / uSize * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG = /* glsl */ `
precision highp float;
uniform float uSoft;
uniform float uGrain;
flat varying vec4 vSeg;
flat varying vec4 vRad;
flat varying vec3 vCol;
flat varying vec4 vPrev;
flat varying vec2 vShape;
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
    if (!inCap && along <= 0.0 && along >= -pl && lat <= vRad.x) discard;
  }
  float r = mix(vRad.x, vRad.y, t);
  float d = length(q - ab * t);
  float w = max(1.0, r * uSoft);
  float core = 1.0 - smoothstep(r - w, r, d);
  if (core <= 0.0) discard;
  float n = hash(floor(px) + vRad.w * 37.0);
  float grain = mix(1.0, smoothstep(0.15, 0.85, n), uGrain);
  float alpha = clamp(core * vRad.z * grain, 0.0, 1.0);
  gl_FragColor = vec4(vCol * alpha, alpha);   // premultiplied
}`;

export interface Segment {
  ax: number; ay: number; bx: number; by: number; // Canvas-Pixel
  r0: number; r1: number;                         // Radien in Pixeln
  flow: number;                                   // Deckkraft 0..1
  color: THREE.Color;
  /** Richtung (normiert) und Länge des vorherigen Segments im selben Strich. prevLen = 0: kein Anschluss. */
  prevDx?: number; prevDy?: number; prevLen?: number;
  /** Fan-Kopf: Drehwinkel der Hauptachse (rad, im Canvas) und Seitenverhältnis (Hauptachse/Nebenachse). Standard: rund. */
  angle?: number; aspect?: number;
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
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private geo = new THREE.InstancedBufferGeometry();
  private seg: Float32Array; private rad: Float32Array; private col: Float32Array; private prev: Float32Array; private shape: Float32Array;
  private attrs: THREE.InstancedBufferAttribute[] = [];
  private count = 0;
  private blit: { scene: THREE.Scene; mat: THREE.ShaderMaterial } | null = null;
  private seed = 0;
  /** Seed des zuletzt hinzugefügten Segments (für das Strichprotokoll). */
  lastSeed = 0;
  private timer: any = null;
  private queries: any[] = [];

  constructor(private renderer: THREE.WebGLRenderer, readonly width: number, readonly height: number, readonly maxSegments = 8192) {
    this.rt = new THREE.WebGLRenderTarget(width, height, {
      format: THREE.RGBAFormat, type: THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      depthBuffer: false, stencilBuffer: false, generateMipmaps: false,
    });
    this.seg = new Float32Array(maxSegments * 4);
    this.rad = new Float32Array(maxSegments * 4);
    this.col = new Float32Array(maxSegments * 3);
    this.prev = new Float32Array(maxSegments * 4);
    this.shape = new Float32Array(maxSegments * 2);

    const corner = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);
    this.geo.setAttribute('position', new THREE.BufferAttribute(corner, 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    const mk = (name: string, arr: Float32Array, n: number) => {
      const a = new THREE.InstancedBufferAttribute(arr, n);
      a.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(name, a);
      this.attrs.push(a);
    };
    mk('aSeg', this.seg, 4); mk('aRad', this.rad, 4); mk('aCol', this.col, 3); mk('aPrev', this.prev, 4); mk('aShape', this.shape, 2);

    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG,
      uniforms: { uSize: { value: new THREE.Vector2(width, height) }, uSoft: { value: 0.5 }, uGrain: { value: 0.5 } },
      transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    const mesh = new THREE.Mesh(this.geo, this.material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);

    const gl = renderer.getContext() as WebGL2RenderingContext;
    this.timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.clear();
  }

  dispose(): void {
    this.rt.dispose();
    this.geo.dispose();
    this.material.dispose();
  }

  get hasGpuTimer(): boolean { return !!this.timer; }
  get pending(): number { return this.count; }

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
    if (target === this.rt) this.count = 0;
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
  }

  add(s: Segment): boolean {
    if (this.count >= this.maxSegments) return false;
    const i = this.count++;
    this.seg.set([s.ax, s.ay, s.bx, s.by], i * 4);
    const seed = s.seed ?? this.seed++ % 1024;
    this.lastSeed = seed;
    this.rad.set([s.r0, s.r1, s.flow, seed * 0.618], i * 4);
    this.col.set([s.color.r, s.color.g, s.color.b], i * 3);
    this.prev.set([s.prevDx ?? 0, s.prevDy ?? 0, s.prevLen ?? 0, 0], i * 4);
    this.shape.set([s.angle ?? 0, Math.max(1, s.aspect ?? 1)], i * 2);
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
    if (this.count === 0) { this.segmentsLastFlush = 0; return; }
    for (const a of this.attrs) { a.clearUpdateRanges(); a.addUpdateRange(0, this.count * a.itemSize); a.needsUpdate = true; }
    this.geo.instanceCount = this.count;
    const r = this.renderer;
    const xrWas = r.xr.enabled;
    const autoClear = r.autoClear;
    const prevRT = r.getRenderTarget();
    r.xr.enabled = false;            // sonst würde three die XR-Kamera für den Offscreen-Pass einsetzen
    r.autoClear = false;
    r.setRenderTarget(target);
    let q: any = null;
    if (this.timer) {
      const gl = r.getContext() as WebGL2RenderingContext;
      q = gl.createQuery();
      gl.beginQuery(this.timer.TIME_ELAPSED_EXT, q);
    }
    r.render(this.scene, this.cam);
    if (q) {
      (r.getContext() as WebGL2RenderingContext).endQuery(this.timer.TIME_ELAPSED_EXT);
      this.queries.push(q);
    }
    r.setRenderTarget(prevRT);
    r.autoClear = autoClear;
    r.xr.enabled = xrWas;
    this.segmentsLastFlush = this.count;
    this.count = 0;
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
  private last: { x: number; y: number; r: number } | null = null;
  private dir = { dx: 0, dy: 0, len: 0 };
  private moved = false;
  private lastFlow = 0;
  private still = 0;
  private angle = 0;
  private aspect = 1;

  /**
   * dwellFrames: So viele Frames ohne Bewegung vergehen, bevor Verweilen Farbe sammelt. Bei Controllerpose 0 (jeder Frame
   * liefert eine neue Pose). Bei Maus/Touch ca. 3, denn Zeigerereignisse kommen seltener als Frames und würden sonst Perlen malen.
   */
  /** `emit`: eigener Empfänger für die Segmente (z. B. Strichprotokoll). Standard: direkt in den Painter. */
  constructor(readonly painter: SegmentPainter, public color: THREE.Color, private dwellFrames = 0, public emit?: (s: Segment) => void) {}

  private out(s: Segment): void { if (this.emit) this.emit(s); else this.painter.add(s); }

  get active(): boolean { return this.last !== null; }

  /** Neuen Punkt anhängen (Canvas-Pixel, Radius in Pixeln, Deckkraft dieses Frames, optional elliptische Form des Fans). */
  extend(x: number, y: number, r: number, flow: number, angle = 0, aspect = 1): void {
    this.angle = angle; this.aspect = aspect;
    const l = this.last;
    if (!l) { this.last = { x, y, r }; this.lastFlow = flow; return; } // erster Punkt: noch nichts malen
    const dx = x - l.x, dy = y - l.y, len = Math.hypot(dx, dy);
    this.lastFlow = flow;
    if (len < 0.25) { // Verweilen: Farbe sammelt sich als Scheibe
      this.still++;
      if (this.still <= this.dwellFrames) return;
      this.out({ ax: l.x, ay: l.y, bx: l.x, by: l.y, r0: r, r1: r, flow, color: this.color, angle, aspect });
      this.last = { x: l.x, y: l.y, r };
      return;
    }
    this.still = 0;
    this.out({
      ax: l.x, ay: l.y, bx: x, by: y, r0: l.r, r1: r, flow, color: this.color, angle, aspect,
      prevDx: this.dir.dx, prevDy: this.dir.dy, prevLen: this.dir.len,
    });
    this.dir = { dx: dx / len, dy: dy / len, len };
    this.last = { x, y, r };
    this.moved = true;
  }

  /** Strich beenden: runde Endkappe (bzw. ein Punkt, wenn sich der Stift nie bewegt hat). */
  end(): void {
    const l = this.last;
    if (!l) return;
    this.out({
      ax: l.x, ay: l.y, bx: l.x, by: l.y, r0: l.r, r1: l.r, flow: this.lastFlow, color: this.color, angle: this.angle, aspect: this.aspect,
      ...(this.moved ? { prevDx: this.dir.dx, prevDy: this.dir.dy, prevLen: this.dir.len } : {}),
    });
    this.last = null;
    this.moved = false;
    this.dir = { dx: 0, dy: 0, len: 0 };
  }
}
