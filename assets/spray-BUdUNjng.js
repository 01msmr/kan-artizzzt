import{W as S,g as y,U as b,R,h as A,i as M,O as w,j as C,A as T,k as P,b as v,M as c,l as E,m as F,I as z,C as _,n as q,o as G,P as d,a as m,G as U}from"./index-vwc-SrJu.js";const B=`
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
}`,D=`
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
}`;class L{constructor(t,e,a,r=8192){this.renderer=t,this.width=e,this.height=a,this.maxSegments=r,this.rt=new S(e,a,{format:R,type:b,minFilter:y,magFilter:y,depthBuffer:!1,stencilBuffer:!1,generateMipmaps:!1}),this.seg=new Float32Array(r*4),this.rad=new Float32Array(r*4),this.col=new Float32Array(r*3),this.cap=new Float32Array(r);const n=new Float32Array([-1,-1,0,1,-1,0,1,1,0,-1,1,0]);this.geo.setAttribute("position",new A(n,3)),this.geo.setIndex([0,1,2,0,2,3]);const s=(u,p,f)=>{const o=new q(p,f);o.setUsage(G),this.geo.setAttribute(u,o),this.attrs.push(o)};s("aSeg",this.seg,4),s("aRad",this.rad,4),s("aCol",this.col,3),s("aCap",this.cap,1),this.material=new M({vertexShader:B,fragmentShader:D,uniforms:{uSize:{value:new v(e,a)},uSoft:{value:.5},uGrain:{value:.5}},transparent:!0,depthTest:!1,depthWrite:!1,blending:P,blendEquation:T,blendSrc:C,blendDst:w,blendSrcAlpha:C,blendDstAlpha:w});const i=new c(this.geo,this.material);i.frustumCulled=!1,this.scene.add(i);const l=t.getContext();this.timer=l.getExtension("EXT_disjoint_timer_query_webgl2"),this.clear()}rt;material;gpuMs=0;segmentsLastFlush=0;scene=new E;cam=new F(-1,1,1,-1,0,1);geo=new z;seg;rad;col;cap;attrs=[];count=0;seed=0;timer=null;queries=[];get hasGpuTimer(){return!!this.timer}get pending(){return this.count}clear(){const t=this.renderer,e=t.getRenderTarget(),a=new _;t.getClearColor(a);const r=t.getClearAlpha();t.setRenderTarget(this.rt),t.setClearColor(0,0),t.clear(!0,!1,!1),t.setRenderTarget(e),t.setClearColor(a,r),this.count=0}add(t){if(this.count>=this.maxSegments)return!1;const e=this.count++;return this.seg.set([t.ax,t.ay,t.bx,t.by],e*4),this.rad.set([t.r0,t.r1,t.flow,this.seed++%1024*.618],e*4),this.col.set([t.color.r,t.color.g,t.color.b],e*3),this.cap[e]=t.startCap?1:0,!0}setBrush(t,e){this.material.uniforms.uSoft.value=t,this.material.uniforms.uGrain.value=e}flush(){if(this.collectTimer(),this.count===0){this.segmentsLastFlush=0;return}for(const s of this.attrs)s.clearUpdateRanges(),s.addUpdateRange(0,this.count*s.itemSize),s.needsUpdate=!0;this.geo.instanceCount=this.count;const t=this.renderer,e=t.xr.enabled,a=t.autoClear,r=t.getRenderTarget();t.xr.enabled=!1,t.autoClear=!1,t.setRenderTarget(this.rt);let n=null;if(this.timer){const s=t.getContext();n=s.createQuery(),s.beginQuery(this.timer.TIME_ELAPSED_EXT,n)}t.render(this.scene,this.cam),n&&(t.getContext().endQuery(this.timer.TIME_ELAPSED_EXT),this.queries.push(n)),t.setRenderTarget(r),t.autoClear=a,t.xr.enabled=e,this.segmentsLastFlush=this.count,this.count=0}collectTimer(){if(!this.timer||this.queries.length===0)return;const t=this.renderer.getContext(),e=t.getParameter(this.timer.GPU_DISJOINT_EXT);for(;this.queries.length;){const a=this.queries[0];if(!t.getQueryParameter(a,t.QUERY_RESULT_AVAILABLE))break;if(this.queries.shift(),!e){const r=t.getQueryParameter(a,t.QUERY_RESULT);this.gpuMs=this.gpuMs*.9+r/1e6*.1}t.deleteQuery(a)}this.queries.length>8&&this.queries.splice(0,this.queries.length-8).forEach(a=>t.deleteQuery(a))}}class Q{constructor(t,e,a,r,n,s){this.width=e,this.height=a;const i=Math.round(r*a/e);this.pxPerM=r/e,this.painter=new L(t,r,i),this.group.position.copy(n);const l=new c(new d(e,a),new m({color:16052714,map:s??null}));l.position.z=-5e-4;const u=new c(new d(e,a),new m({map:this.painter.rt.texture,transparent:!0,premultipliedAlpha:!0,depthWrite:!1}));this.group.add(l,u);const p=new d(.07,.025),f=new m({color:15260064,transparent:!0,opacity:.85});for(const[o,x]of[[-1,1],[1,1],[-1,-1],[1,-1]]){const g=new c(p,f);g.position.set(o*e/2,x*a/2,.002),g.rotation.z=o*x*.7,this.group.add(g)}}group=new U;painter;pxPerM;get center(){return this.group.position}intersect(t,e){const a=this.group.position;if(Math.abs(e.z)<1e-5)return null;const r=(a.z-t.z)/e.z;if(r<=0)return null;const n=t.x+e.x*r-a.x,s=t.y+e.y*r-a.y;return Math.abs(n)>this.width/2||Math.abs(s)>this.height/2?null:{t:r,local:new v(n,s),px:new v((n/this.width+.5)*this.painter.width,(s/this.height+.5)*this.painter.height)}}}const k=[{name:"Skinny",coneDeg:3,flow:20,soft:.25,grain:.35},{name:"Standard",coneDeg:8,flow:14,soft:.6,grain:.6},{name:"Fat",coneDeg:18,flow:9,soft:.8,grain:.8}];function O(h,t,e,a){const r=Math.min(Math.max(h,.02),1),n=Math.tan(t.coneDeg*Math.PI/360)*r,s=1/(1+Math.pow(r/.25,2)),i=Math.min(1,t.flow*e*a*s*2);return{radiusM:n,flow:i}}export{k as C,Q as P,O as c};
