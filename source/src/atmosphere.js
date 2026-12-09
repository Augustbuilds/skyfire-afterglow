// Time-of-day presets, shared atmosphere uniforms, aerial-perspective fog GLSL, and the sky dome.
import * as THREE from 'three';

export const TIMES = {
  golden: {
    label: 'Golden Hour', elev: 11, az: 215, exposure: 1.0,
    sun: [1.0, 0.66, 0.36], sunI: 4.6,
    zenith: [0.07, 0.17, 0.42], fog: [0.60, 0.52, 0.50], fogSun: [1.25, 0.66, 0.30],
    sky: [0.42, 0.52, 0.78], ground: [0.30, 0.21, 0.14], fogD: 0.000105, cirrus: [1.0, 0.58, 0.42],
  },
  dawn: {
    label: 'Pink Dawn', elev: 4.5, az: 110, exposure: 1.1,
    sun: [1.0, 0.56, 0.50], sunI: 4.0,
    zenith: [0.09, 0.12, 0.33], fog: [0.56, 0.48, 0.60], fogSun: [1.2, 0.58, 0.52],
    sky: [0.42, 0.42, 0.66], ground: [0.26, 0.18, 0.18], fogD: 0.00013, cirrus: [1.0, 0.5, 0.6],
  },
  noon: {
    label: 'Clear Noon', elev: 48, az: 170, exposure: 0.85,
    sun: [1.0, 0.95, 0.88], sunI: 4.0,
    zenith: [0.05, 0.20, 0.62], fog: [0.52, 0.64, 0.82], fogSun: [0.95, 0.92, 0.85],
    sky: [0.38, 0.52, 0.80], ground: [0.22, 0.20, 0.16], fogD: 0.00008, cirrus: [1.0, 1.0, 1.0],
  },
  dusk: {
    label: 'Fire Dusk', elev: 4.2, az: 245, exposure: 1.35,
    sun: [1.0, 0.40, 0.14], sunI: 4.2,
    zenith: [0.035, 0.05, 0.19], fog: [0.40, 0.29, 0.36], fogSun: [1.3, 0.42, 0.16],
    sky: [0.34, 0.30, 0.52], ground: [0.22, 0.13, 0.10], fogD: 0.00012, cirrus: [1.0, 0.38, 0.3],
  },
};

export function sunDirection(t) {
  const e = THREE.MathUtils.degToRad(t.elev), a = THREE.MathUtils.degToRad(t.az);
  return new THREE.Vector3(Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)).normalize();
}

// Shared uniform objects (referenced, not copied, by every material)
export const ATMO = {
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunColor: { value: new THREE.Color() },
  uFogColor: { value: new THREE.Color() },
  uFogSun: { value: new THREE.Color() },
  uFogDensity: { value: 0.0001 },
  uFogFalloff: { value: 1 / 700 },
  uSkyAmb: { value: new THREE.Color() },
  uGroundAmb: { value: new THREE.Color() },
  uZenith: { value: new THREE.Color() },
  uCirrus: { value: new THREE.Color() },
  uTime: { value: 0 },
};

export function applyTime(t) {
  ATMO.uSunDir.value.copy(sunDirection(t));
  ATMO.uSunColor.value.setRGB(...t.sun).multiplyScalar(t.sunI);
  ATMO.uFogColor.value.setRGB(...t.fog);
  ATMO.uFogSun.value.setRGB(...t.fogSun);
  ATMO.uFogDensity.value = t.fogD;
  ATMO.uSkyAmb.value.setRGB(...t.sky);
  ATMO.uGroundAmb.value.setRGB(...t.ground);
  ATMO.uZenith.value.setRGB(...t.zenith);
  ATMO.uCirrus.value.setRGB(...t.cirrus);
}

export const ATMO_GLSL = /* glsl */`
uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uFogColor; uniform vec3 uFogSun;
uniform float uFogDensity; uniform float uFogFalloff; uniform vec3 uSkyAmb; uniform vec3 uGroundAmb; uniform float uTime;
vec3 atmoColor(vec3 dir) {
  float sunA = max(dot(dir, uSunDir), 0.0);
  return mix(uFogColor, uFogSun, pow(sunA, 5.0)) + uFogSun * pow(sunA, 48.0) * 0.5;
}
vec3 applyAtmo(vec3 col, vec3 wpos) {
  vec3 V = wpos - cameraPosition;
  float dist = length(V);
  vec3 dir = V / max(dist, 1e-3);
  float b = uFogFalloff;
  float fy = dir.y * b * dist;
  float k = abs(fy) > 1e-4 ? (1.0 - exp(-fy)) / fy : 1.0;
  float fogI = uFogDensity * exp(-b * max(cameraPosition.y, 0.0)) * dist * k;
  float f = 1.0 - exp(-fogI);
  return mix(col, atmoColor(dir), f);
}
`;

// Patch a built-in material (Standard/Physical/Basic) so it receives the aerial-perspective fog.
export function withAtmosphere(material) {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    Object.assign(sh.uniforms, ATMO);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAgWorld;')
      .replace('#include <fog_vertex>', `
        vec4 agW = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          agW = instanceMatrix * agW;
        #endif
        vAgWorld = (modelMatrix * agW).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAgWorld;\n' + ATMO_GLSL)
      .replace('#include <fog_fragment>', 'gl_FragColor.rgb = min(applyAtmo(gl_FragColor.rgb, vAgWorld), vec3(9.0));');
  };
  material.customProgramCacheKey = () => 'atmo' + (material.type);
  return material;
}

// ---------------------------------------------------------------- sky dome
const SKY_FRAG = /* glsl */`
${ATMO_GLSL}
uniform vec3 uZenith; uniform vec3 uCirrus; uniform float uEnvMode;
varying vec3 vDir;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.07 + 13.1; a *= 0.5; } return s; }
void main() {
  vec3 d = normalize(vDir);
  float sunA = max(dot(d, uSunDir), 0.0);
  float y = d.y;
  vec3 hor = atmoColor(d);
  // gradient: horizon haze -> deep zenith; the sun side stays warm higher up
  float t = pow(clamp(y, 0.0, 1.0), 0.42 + 0.35 * pow(sunA, 3.0));
  vec3 col = mix(hor, uZenith, t);
  // soft magenta/violet band opposite-ish the sun (belt-of-venus-ish) at low sun
  float low = 1.0 - smoothstep(0.02, 0.5, uSunDir.y);
  col += vec3(0.25, 0.10, 0.22) * low * (1.0 - sunA) * exp(-abs(y - 0.06) * 14.0) * 0.6;
  // mie glow + sun disc
  col += uSunColor * (pow(sunA, 10.0) * 0.05 + pow(sunA, 160.0) * 0.16 + pow(sunA, 1600.0) * 0.6);
  col += uSunColor * smoothstep(0.99975, 0.99988, sunA) * 9.0 * smoothstep(-0.02, 0.01, y);
  // high cirrus streaks lit by the low sun
  if (y > 0.0) {
    vec2 p = d.xz / (y + 0.12);
    p *= vec2(1.0, 2.8);
    float c = fbm(p * 1.3 + vec2(uTime * 0.004, 0.0));
    c = smoothstep(0.52, 0.85, c) * (0.4 + 0.6 * fbm(p * 5.0));
    c *= smoothstep(0.0, 0.18, y) * (1.0 - smoothstep(0.55, 0.95, y));
    vec3 cc = mix(uCirrus * 0.9, uCirrus * 2.2 + uSunColor * 0.25, pow(sunA, 3.0));
    col = mix(col, cc * (0.55 + 0.45 * low), c * 0.7);
  }
  // below horizon: matches distant fog; env mode darkens toward ground bounce colour
  float below = smoothstep(0.0, -0.08, y);
  col = mix(col, hor, below);
  if (uEnvMode > 0.5) col = mix(col, uGroundAmb * 0.8, smoothstep(0.0, -0.25, y));
  gl_FragColor = vec4(col, 1.0);
}`;

export function createSky(radius = 48000, envMode = false) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...ATMO, uEnvMode: { value: envMode ? 1 : 0 } },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide, depthWrite: false, depthTest: true,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 64, 32), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  mesh.onBeforeRender = (r, s, cam) => { mesh.position.copy(cam.position); mesh.updateMatrixWorld(); };
  return mesh;
}
