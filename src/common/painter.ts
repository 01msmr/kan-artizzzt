import * as THREE from 'three';

const VERT = /* glsl */ `
attribute vec4 aSeg;   // Start(x,y), Ende(x,y) in Canvas-Pixeln
attribute vec4 aRad;   // r0, r1, flow, seed
attribute vec3 aCol;
attribute float aCap;  // 1 = runde Startkappe (Strichanfang), 0 = stumpf (nahtloser Anschluss)
uniform vec2 uSize;
varying vec2 vPx;
flat varying vec4 vSeg;
flat varying vec4 vRad;
flat varying vec3 vCol;
flat varying float vCap;
void main() {
  float rmax = max(aRad.x, aRad.y) + 1.5;
  vec2 mn = min(aSeg.xy, aSeg.zw) - rmax;
  vec2 mx = max(aSeg.xy, aSeg.zw) + rmax;
  vec2 px = mix(mn, mx, position.xy * 0.5 + 0.5);
  vPx = px; vSeg = aSeg; vRad = aRad; vCol = aCol; vCap = aCap;
  gl_Position = vec4(px / uSize * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG = /* glsl */ `
precision highp float;
uniform float uSoft;
uniform float uGrain;
varying vec2 vPx;
flat varying vec4 vSeg;
flat varying vec4 vRad;
flat varying vec3 vCol;
flat varying float vCap;
float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
void main() {
  vec2 a = vSeg.xy; vec2 ab = vSeg.zw - a;
  float l2 = dot(ab, ab);
  float t = 0.0;
  if (l2 > 1e-4) {
    t = dot(vPx - a, ab) / l2;
    if (t > 1.0) discard;                    // Ende stumpf: der nächste Abschnitt beginnt exakt hier
    if (t < 0.0 && vCap < 0.5) discard;      // Anfang nur beim ersten Abschnitt rund
    t = clamp(t, 0.0, 1.0);
  }
  float r = mix(vRad.x, vRad.y, t);
  float d = length(vPx - a - ab * t);
  float w = max(1.0, r * uSoft);
  float core = 1.0 - smoothstep(r - w, r, d);
  if (core <= 0.0) discard;
  float n = hash(floor(vPx) + vRad.w * 37.0);
  float grain = mix(1.0, smoothstep(0.15, 0.85, n), uGrain);
  float alpha = clamp(core * vRad.z * grain, 0.0, 1.0);
  gl_FragColor = vec4(vCol * alpha, alpha);   // premultiplied
}`;

export interface Segment {
  ax: number; ay: number; bx: number; by: number; // Canvas-Pixel
  r0: number; r1: number;                         // Radien in Pixeln
  flow: number;                                   // Deckkraft 0..1
  color: THREE.Color;
  startCap: boolean;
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
  private seg: Float32Array; private rad: Float32Array; private col: Float32Array; private cap: Float32Array;
  private attrs: THREE.InstancedBufferAttribute[] = [];
  private count = 0;
  private seed = 0;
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
    this.cap = new Float32Array(maxSegments);

    const corner = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);
    this.geo.setAttribute('position', new THREE.BufferAttribute(corner, 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    const mk = (name: string, arr: Float32Array, n: number) => {
      const a = new THREE.InstancedBufferAttribute(arr, n);
      a.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(name, a);
      this.attrs.push(a);
    };
    mk('aSeg', this.seg, 4); mk('aRad', this.rad, 4); mk('aCol', this.col, 3); mk('aCap', this.cap, 1);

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

  get hasGpuTimer(): boolean { return !!this.timer; }
  get pending(): number { return this.count; }

  clear(): void {
    const r = this.renderer;
    const prevRT = r.getRenderTarget();
    const prevColor = new THREE.Color(); r.getClearColor(prevColor);
    const prevAlpha = r.getClearAlpha();
    r.setRenderTarget(this.rt);
    r.setClearColor(0x000000, 0);
    r.clear(true, false, false);
    r.setRenderTarget(prevRT);
    r.setClearColor(prevColor, prevAlpha);
    this.count = 0;
  }

  add(s: Segment): boolean {
    if (this.count >= this.maxSegments) return false;
    const i = this.count++;
    this.seg.set([s.ax, s.ay, s.bx, s.by], i * 4);
    this.rad.set([s.r0, s.r1, s.flow, (this.seed++ % 1024) * 0.618], i * 4);
    this.col.set([s.color.r, s.color.g, s.color.b], i * 3);
    this.cap[i] = s.startCap ? 1 : 0;
    return true;
  }

  setBrush(soft: number, grain: number): void {
    this.material.uniforms.uSoft.value = soft;
    this.material.uniforms.uGrain.value = grain;
  }

  /** Zeichnet alle gesammelten Segmente. Vor dem Haupt-Render aufrufen (auch innerhalb einer XR-Session). */
  flush(): void {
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
    r.setRenderTarget(this.rt);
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
