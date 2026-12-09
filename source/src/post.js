// HDR post chain: god rays -> bloom -> ACES output -> grade (vignette, speed blur, fringe, grain, flashes).
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';

const GodRays = {
  uniforms: { tDiffuse: { value: null }, uSun: { value: new THREE.Vector2(0.5, 0.5) }, uVis: { value: 0 }, uStrength: { value: 0.45 }, uAspect: { value: 1 }, uSeed: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform vec2 uSun; uniform float uVis, uStrength, uAspect, uSeed; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p + uSeed, vec2(12.9898,78.233)))*43758.5453); }
    void main(){
      vec4 base = texture2D(tDiffuse, vUv);
      if (any(isnan(base.rgb)) || any(isinf(base.rgb))) base.rgb = vec3(0.0);
      base.rgb = clamp(base.rgb, 0.0, 3000.0);
      if (uVis < 0.001) { gl_FragColor = base; return; }
      const int N = 36;
      vec2 delta = (vUv - uSun) * 0.92 / float(N);
      vec2 uv = vUv - delta * hash(vUv * 731.0);
      float illum = 1.0; vec3 acc = vec3(0.0);
      for (int i = 0; i < N; i++) {
        uv -= delta;
        vec3 s = texture2D(tDiffuse, clamp(uv, 0.001, 0.999)).rgb;
        if (any(isnan(s)) || any(isinf(s))) s = vec3(0.0);
        float l = max(dot(s, vec3(0.3, 0.5, 0.2)) - 2.2, 0.0);
        acc += min(s, vec3(12.0)) * min(l, 4.0) * illum;
        illum *= 0.955;
      }
      acc /= float(N);
      vec2 d = (vUv - uSun) * vec2(uAspect, 1.0);
      float fall = exp(-dot(d, d) * 1.2);
      gl_FragColor = vec4(base.rgb + acc * uStrength * uVis * (0.35 + 0.65 * fall), base.a);
    }`,
};

const Grade = {
  uniforms: {
    tDiffuse: { value: null }, uTime: { value: 0 }, uSpeed: { value: 0 }, uWhite: { value: 0 }, uFlash: { value: 0 },
    uVignette: { value: 0.32 }, uSat: { value: 1.12 }, uRes: { value: new THREE.Vector2(1, 1) }, uGrain: { value: 0.035 }, uDanger: { value: 0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uTime, uSpeed, uWhite, uFlash, uVignette, uSat, uGrain, uDanger; uniform vec2 uRes;
    varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)) + uTime) * 43758.5453); }
    void main(){
      vec2 c = vUv - 0.5;
      float r = length(c);
      vec3 col;
      if (uSpeed > 0.01) {
        // radial speed blur + chromatic fringe, strongest at the edges
        float amt = uSpeed * smoothstep(0.15, 0.7, r) * 0.045;
        vec3 acc = vec3(0.0);
        for (int i = 0; i < 8; i++) {
          float t = float(i) / 7.0;
          vec2 uv = vUv - c * amt * t;
          acc.r += texture2D(tDiffuse, uv - c * amt * 0.35).r;
          acc.g += texture2D(tDiffuse, uv).g;
          acc.b += texture2D(tDiffuse, uv + c * amt * 0.35).b;
        }
        col = acc / 8.0;
      } else col = texture2D(tDiffuse, vUv).rgb;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, uSat);
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.18); // gentle S-curve
      col *= 1.0 - uVignette * smoothstep(0.35, 0.95, r * 1.25);
      col = mix(col, vec3(0.95, 0.93, 0.9), uWhite);
      col += vec3(1.0, 0.8, 0.6) * uFlash;
      float pulse = 0.6 + 0.4 * sin(uTime * 14.0);
      col = mix(col, vec3(0.9, 0.05, 0.03), uDanger * pulse * smoothstep(0.3, 0.85, r) * 0.65);
      col += (hash(vUv * uRes) - 0.5) * uGrain;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export class Post {
  constructor(renderer, scene, camera, q) {
    this.renderer = renderer;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType });
    this.composer = new EffectComposer(renderer, rt);
    this.composer.addPass(new RenderPass(scene, camera));
    this.god = new ShaderPass(GodRays);
    this.composer.addPass(this.god);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.42, 0.6, 0.95);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.grade = new ShaderPass(Grade);
    this.composer.addPass(this.grade);
    if (q.smaa) { this.smaa = new SMAAPass(); this.composer.addPass(this.smaa); }
    this.camera = camera;
    this._v = new THREE.Vector3();
  }
  setSize(w, h) {
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    const s = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.grade.uniforms.uRes.value.copy(s);
    this.god.uniforms.uAspect.value = w / h;
  }
  update(time, sunDir, fx) {
    const cam = this.camera;
    const sp = this._v.copy(cam.position).addScaledVector(sunDir, 10000).project(cam);
    const facing = _f.set(0, 0, -1).applyQuaternion(cam.quaternion).dot(sunDir);
    const onScreen = 1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(sp.x), Math.abs(sp.y)), 1.0, 1.9);
    this.god.uniforms.uSun.value.set(sp.x * 0.5 + 0.5, sp.y * 0.5 + 0.5);
    this.god.uniforms.uVis.value = facing > 0 ? onScreen * THREE.MathUtils.smoothstep(facing, 0.0, 0.3) : 0;
    this.god.uniforms.uSeed.value = (time * 13.37) % 100;
    const g = this.grade.uniforms;
    g.uTime.value = time % 100;
    g.uSpeed.value = fx.speed; g.uWhite.value = fx.white; g.uFlash.value = fx.flash;
  }
  render() { this.composer.render(); }
}
const _f = new THREE.Vector3();
