import * as THREE from 'three';

/**
 * Sichtbarer Sprühnebel: ein offener Kegel von der Düse bis zur Wand, mit Farbnebel gefüllt. Die Dichte folgt der Stärke des Strahls
 * (Tastendruck mal Mischung der Dose), zur Wand hin wird er lichter, am Rand weicher, und ein langsam wanderndes Rauschen lässt ihn
 * leicht flirren. Nur Anzeige, ohne Einfluss auf die Farbe auf dem Poster.
 */
const VERT = /* glsl */ `
varying vec3 vP;
void main() {
  vP = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const FRAG = /* glsl */ `
precision highp float;
varying vec3 vP;
uniform vec3 uColor;
uniform float uDensity;
uniform float uTime;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  float along = clamp(-vP.z, 0.0, 1.0);                       // 0 an der Düse, 1 an der Wand
  float ang = atan(vP.y, vP.x);
  float n = vnoise(vec2(ang * 3.0 + uTime * 0.7, along * 9.0 - uTime * 4.0)) * 0.6 + vnoise(vec2(ang * 7.0 - uTime, along * 21.0 - uTime * 6.0)) * 0.4;
  float fade = pow(1.0 - along, 1.2) * smoothstep(0.0, 0.06, along);   // dichter an der Düse, lichter zur Wand
  float a = uDensity * fade * (0.45 + 0.9 * n);
  gl_FragColor = vec4(uColor * a, a);                         // vormultipliziert
}`;

export class SprayPlume {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  private t = 0;

  constructor() {
    const geo = new THREE.ConeGeometry(1, 1, 32, 1, true);   // Spitze oben (+y), Höhe 1
    geo.translate(0, -0.5, 0);                                // Spitze im Ursprung, Fuß bei y = −1
    geo.rotateX(Math.PI / 2);                                 // Achse entlang −z (Fuß bei z = −1)
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uColor: { value: new THREE.Color(1, 1, 1) }, uDensity: { value: 0 }, uTime: { value: 0 } },
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.renderOrder = 25;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /**
   * @param origin Düsenöffnung, @param dir Sprührichtung (normiert), @param length Länge bis zur Wand (m), @param halfAngle halber Öffnungswinkel (rad),
   * @param strength Strahlstärke 0..1 (Tastendruck · Mischung)
   */
  update(dt: number, origin: THREE.Vector3, dir: THREE.Vector3, length: number, halfAngle: number, strength: number, color: THREE.ColorRepresentation): void {
    if (strength <= 0.01 || length <= 0.005) { this.mesh.visible = false; return; }
    this.t += dt;
    const m = this.mesh;
    m.visible = true;
    m.position.copy(origin);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), dir);
    const L = Math.min(length, 1.0), r = Math.tan(halfAngle) * L;
    m.scale.set(r, r, L);
    this.mat.uniforms.uColor.value.set(color);
    this.mat.uniforms.uDensity.value = 0.55 * Math.min(1, strength);
    this.mat.uniforms.uTime.value = this.t;
  }

  hide(): void { this.mesh.visible = false; }

  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mat.dispose(); }
}
