// Sun-lit cumulus built from depth-sorted impostor puffs (golden tops, violet bellies, silver linings).
import * as THREE from 'three';
import { ATMO, ATMO_GLSL } from './atmosphere.js';
import { mulberry32 } from './noise.js';

function puffTexture() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  const rnd = mulberry32(99);
  const blobs = [];
  for (let i = 0; i < 34; i++) {
    const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 0.24;
    blobs.push([0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r * 0.85, 0.07 + rnd() * 0.09, 0.6 + rnd() * 0.6]);
  }
  // value-noise for wispy breakup
  const N = 32, grid = new Float32Array(N * N).map(() => rnd());
  const vn = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const at = (i, j) => grid[((j % N + N) % N) * N + ((i % N + N) % N)];
    const sx = xf * xf * (3 - 2 * xf), sy = yf * yf * (3 - 2 * yf);
    return (at(xi, yi) * (1 - sx) + at(xi + 1, yi) * sx) * (1 - sy) + (at(xi, yi + 1) * (1 - sx) + at(xi + 1, yi + 1) * sx) * sy;
  };
  const img = g.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    let d = 0;
    for (const [bx, by, br, bw] of blobs) { const dx = u - bx, dy = v - by; d += bw * Math.exp(-(dx * dx + dy * dy) / (2 * br * br)); }
    const n = 0.55 * vn(u * 8, v * 8) + 0.3 * vn(u * 17 + 5, v * 17) + 0.15 * vn(u * 37, v * 37 + 9);
    const rad = Math.hypot(u - 0.5, v - 0.5) * 2;
    let a = (1 - Math.exp(-d * 1.4)) * (0.45 + 0.75 * n) * Math.max(0, 1 - rad * rad);
    a = Math.min(1, Math.max(0, (a - 0.08) * 1.25));
    const shade = Math.round(180 + 75 * n);
    const o = (y * S + x) * 4;
    img.data[o] = shade; img.data[o + 1] = shade; img.data[o + 2] = shade; img.data[o + 3] = Math.round(a * 255);
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

export class Clouds {
  constructor(count = 70, seed = 3) {
    const rnd = mulberry32(seed);
    const puffs = [];
    for (let i = 0; i < count; i++) {
      const low = rnd() < 0.22;
      const R = low ? 220 + rnd() * 220 : 450 + rnd() * 650;
      const cx = (rnd() - 0.5) * 38000, cz = (rnd() - 0.5) * 38000;
      const cy = low ? 520 + rnd() * 380 : 1250 + rnd() * 900;
      const n = Math.floor((low ? 16 : 30) + rnd() * (low ? 14 : 26));
      for (let k = 0; k < n; k++) {
        const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * R * 0.95;
        const y = (rnd() * 0.9 - 0.12) * R * 0.55;
        const x = Math.cos(a) * r, z = Math.sin(a) * r * 0.8;
        const top = Math.max(0, y) / (R * 0.55);
        const size = R * (0.42 + rnd() * 0.38) * (1 - top * 0.3) * (1 - (r / R) * 0.3);
        puffs.push({ x: cx + x, y: cy + Math.max(y, -0.12 * R), z: cz + z, size, cl: [cx, cy, cz, R], rand: rnd() });
      }
    }
    this.puffs = puffs;
    const n = puffs.length;
    const base = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.attributes.position);
    geo.setAttribute('uv', base.attributes.uv);
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.aSize = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
    this.aCl = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
    this.aRand = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
    for (const a of [this.aPos, this.aSize, this.aCl, this.aRand]) a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', this.aPos); geo.setAttribute('iSize', this.aSize);
    geo.setAttribute('iCluster', this.aCl); geo.setAttribute('iRand', this.aRand);
    geo.instanceCount = n;
    this.order = new Uint32Array(n).map((_, i) => i);
    this.dist = new Float32Array(n);

    this.material = new THREE.ShaderMaterial({
      uniforms: { ...ATMO, tPuff: { value: puffTexture() }, uOpacity: { value: 0.92 } },
      vertexShader: /* glsl */`
        attribute vec3 iPos; attribute float iSize; attribute vec4 iCluster; attribute float iRand;
        varying vec2 vUv; varying vec3 vW; varying vec3 vNrm; varying float vH; varying float vFade;
        void main() {
          vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          float a = iRand * 6.2831;
          vec2 c = mat2(cos(a), -sin(a), sin(a), cos(a)) * position.xy;
          vec3 w = iPos + (right * c.x + up * c.y) * iSize;
          vW = w; vUv = uv;
          vec3 toCam = normalize(cameraPosition - iPos);
          vNrm = normalize((right * c.x + up * c.y) * 1.5 + toCam * 0.45 + normalize(iPos - iCluster.xyz + vec3(0.0, iCluster.w * 0.2, 0.0)) * 0.9);
          vH = clamp((w.y - (iCluster.y - iCluster.w * 0.15)) / (iCluster.w * 0.75), 0.0, 1.0);
          float d = length(cameraPosition - iPos);
          vFade = smoothstep(iSize * 0.15, iSize * 0.9, d);
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: /* glsl */`
        ${ATMO_GLSL}
        uniform sampler2D tPuff; uniform float uOpacity;
        varying vec2 vUv; varying vec3 vW; varying vec3 vNrm; varying float vH; varying float vFade;
        void main() {
          vec4 t = texture2D(tPuff, vUv);
          float alpha = t.a * vFade * uOpacity;
          if (alpha < 0.004) discard;
          vec3 N = normalize(vNrm);
          float ndl = dot(N, uSunDir) * 0.5 + 0.5;
          vec3 V = normalize(vW - cameraPosition);
          float fwd = pow(max(dot(V, uSunDir), 0.0), 7.0);
          vec3 shade = mix(uGroundAmb * 1.3 + uSkyAmb * 0.3, uSkyAmb * 0.85, vH);
          vec3 lit = uSunColor * 0.26 + uFogSun * 0.22;
          float facing = 1.0 - fwd;
          vec3 col = mix(shade, lit, smoothstep(0.25, 1.0, ndl) * (0.25 + 0.75 * vH) * (0.45 + 0.55 * facing));
          col += uSunColor * fwd * pow(1.0 - t.a, 2.0) * 0.7;
          col *= 0.86 + 0.2 * t.r;
          col = applyAtmo(col, vW);
          gl_FragColor = vec4(col, alpha);
        }`,
      transparent: true, depthWrite: false,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    this.frame = 0;
  }
  update(camPos) {
    if ((this.frame++ % 2) !== 0) return;
    const P = this.puffs, n = P.length, d = this.dist, o = this.order;
    for (let i = 0; i < n; i++) { const p = P[i]; d[i] = (p.x - camPos.x) ** 2 + (p.y - camPos.y) ** 2 + (p.z - camPos.z) ** 2; }
    o.sort((a, b) => d[b] - d[a]);
    const ap = this.aPos.array, as = this.aSize.array, ac = this.aCl.array, ar = this.aRand.array;
    for (let k = 0; k < n; k++) {
      const p = P[o[k]];
      ap[k * 3] = p.x; ap[k * 3 + 1] = p.y; ap[k * 3 + 2] = p.z;
      as[k] = p.size; ar[k] = p.rand;
      ac[k * 4] = p.cl[0]; ac[k * 4 + 1] = p.cl[1]; ac[k * 4 + 2] = p.cl[2]; ac[k * 4 + 3] = p.cl[3];
    }
    for (const a of [this.aPos, this.aSize, this.aCl, this.aRand]) a.needsUpdate = true;
  }
  // how deep the camera is inside a cloud (0..1) for the white-out effect
  density(p) {
    let best = 0;
    for (const q of this.puffs) {
      const dx = p.x - q.x, dy = p.y - q.y, dz = p.z - q.z;
      const r = q.size * 0.45;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < r * r) best = Math.max(best, 1 - Math.sqrt(d2) / r);
    }
    return best;
  }
}
