// Particle systems (spray, dust, fire, smoke, sparkles), ribbon trails and shockwave rings.
import * as THREE from 'three';
import { ATMO, ATMO_GLSL } from './atmosphere.js';

export class Particles {
  constructor(max, additive) {
    this.max = max; this.n = 0;
    this.pos = new Float32Array(max * 3); this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4); this.size = new Float32Array(max);
    this.p = new Float32Array(max * 8); // age, life, s0, s1, drag, grav, a0, soft
    this.base = new Float32Array(max * 3);
    const geo = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.aPos); geo.setAttribute('aCol', this.aCol); geo.setAttribute('aSize', this.aSize);
    geo.setDrawRange(0, 0);
    this.uniforms = { ...ATMO, uScale: { value: 800 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */`
        attribute vec4 aCol; attribute float aSize; uniform float uScale;
        varying vec4 vCol; varying vec3 vW;
        void main() {
          vCol = aCol; vW = position;
          vec4 mv = viewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * uScale / max(-mv.z, 0.1), 0.0, 1024.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        ${ATMO_GLSL}
        varying vec4 vCol; varying vec3 vW;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float r = length(c) * 2.0;
          float a = exp(-r * r * 3.5) * smoothstep(1.0, 0.85, r);
          ${additive ? 'vec3 col = vCol.rgb; float f = 1.0 - clamp(length(vW - cameraPosition) / 9000.0, 0.0, 1.0); gl_FragColor = vec4(col * a * vCol.a * f, 1.0);'
                     : 'vec3 col = applyAtmo(vCol.rgb, vW); gl_FragColor = vec4(col, a * vCol.a);'}
          if (a * vCol.a < 0.003) discard;
        }`,
      transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 30 : 20;
  }
  spawn(x, y, z, vx, vy, vz, r, g, b, a, s0, s1, life, drag = 0, grav = 0) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.base[i * 3] = r; this.base[i * 3 + 1] = g; this.base[i * 3 + 2] = b;
    const P = this.p, o = i * 8;
    P[o] = 0; P[o + 1] = life; P[o + 2] = s0; P[o + 3] = s1; P[o + 4] = drag; P[o + 5] = grav; P[o + 6] = a;
  }
  update(dt) {
    const P = this.p;
    for (let i = 0; i < this.n; i++) {
      const o = i * 8;
      P[o] += dt;
      if (P[o] >= P[o + 1]) { this._kill(i); i--; continue; }
      const t = P[o] / P[o + 1];
      const dr = Math.exp(-P[o + 4] * dt);
      this.vel[i * 3] *= dr; this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * dr - P[o + 5] * dt; this.vel[i * 3 + 2] *= dr;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.size[i] = P[o + 2] + (P[o + 3] - P[o + 2]) * Math.sqrt(t);
      const fin = Math.min(1, P[o] * 12);
      this.col[i * 4] = this.base[i * 3]; this.col[i * 4 + 1] = this.base[i * 3 + 1]; this.col[i * 4 + 2] = this.base[i * 3 + 2];
      this.col[i * 4 + 3] = P[o + 6] * Math.pow(1 - t, 1.4) * fin;
    }
    this.points.geometry.setDrawRange(0, this.n);
    this.aPos.needsUpdate = this.aCol.needsUpdate = this.aSize.needsUpdate = true;
  }
  _kill(i) {
    const j = --this.n;
    if (i === j) return;
    this.pos.copyWithin(i * 3, j * 3, j * 3 + 3); this.vel.copyWithin(i * 3, j * 3, j * 3 + 3);
    this.base.copyWithin(i * 3, j * 3, j * 3 + 3); this.p.copyWithin(i * 8, j * 8, j * 8 + 8);
    this.size[i] = this.size[j];
  }
  clear() { this.n = 0; this.points.geometry.setDrawRange(0, 0); }
}

// Camera-facing ribbon (wingtip vortices, smoke trails)
export class Ribbon {
  constructor(maxPts = 120, life = 1.6, color = new THREE.Color(1, 1, 1)) {
    this.max = maxPts; this.life = life;
    this.pts = []; // {x,y,z,a,w,age}
    const geo = new THREE.BufferGeometry();
    this.posA = new THREE.BufferAttribute(new Float32Array(maxPts * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.alA = new THREE.BufferAttribute(new Float32Array(maxPts * 2 * 2), 2).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.posA); geo.setAttribute('aA', this.alA);
    const idx = [];
    for (let i = 0; i < maxPts - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    geo.setIndex(idx);
    geo.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: { ...ATMO, uColor: { value: color } },
      vertexShader: /* glsl */`attribute vec2 aA; varying vec2 vA; varying vec3 vW;
        void main(){ vA = aA; vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position,1.0); }`,
      fragmentShader: /* glsl */`${ATMO_GLSL} uniform vec3 uColor; varying vec2 vA; varying vec3 vW;
        void main(){ float e = 1.0 - abs(vA.y * 2.0 - 1.0); e = smoothstep(0.0, 0.8, e);
          vec3 c = uColor * (uSkyAmb * 1.1 + uSunColor * 0.22); c = applyAtmo(c, vW);
          float near = smoothstep(8.0, 45.0, length(vW - cameraPosition));
          gl_FragColor = vec4(c, vA.x * e * near); }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 25;
  }
  add(p, a, w) {
    this.pts.push({ x: p.x, y: p.y, z: p.z, a, w, age: 0 });
    if (this.pts.length > this.max) this.pts.shift();
  }
  update(dt, camPos) {
    const pts = this.pts;
    for (const p of pts) p.age += dt;
    while (pts.length && pts[0].age > this.life) pts.shift();
    const P = this.posA.array, A = this.alA.array;
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const p = pts[i], q = pts[Math.min(n - 1, i + 1)], r = pts[Math.max(0, i - 1)];
      _t.set(q.x - r.x, q.y - r.y, q.z - r.z);
      _c.set(camPos.x - p.x, camPos.y - p.y, camPos.z - p.z);
      _s.crossVectors(_t, _c).normalize();
      const w = p.w * (1 + p.age * 1.4);
      P[i * 6] = p.x + _s.x * w; P[i * 6 + 1] = p.y + _s.y * w; P[i * 6 + 2] = p.z + _s.z * w;
      P[i * 6 + 3] = p.x - _s.x * w; P[i * 6 + 4] = p.y - _s.y * w; P[i * 6 + 5] = p.z - _s.z * w;
      const fade = p.a * (1 - p.age / this.life) * Math.min(1, (n - 1 - i) * 0.25 + 0.0) * Math.min(1, i * 0.08);
      A[i * 4] = fade; A[i * 4 + 1] = 0; A[i * 4 + 2] = fade; A[i * 4 + 3] = 1;
    }
    this.mesh.geometry.setDrawRange(0, Math.max(0, (n - 1) * 6));
    this.posA.needsUpdate = this.alA.needsUpdate = true;
  }
  clear() { this.pts.length = 0; this.mesh.geometry.setDrawRange(0, 0); }
}
const _t = new THREE.Vector3(), _c = new THREE.Vector3(), _s = new THREE.Vector3();

// Expanding shockwave rings (ring passes, sonic boom, explosions)
export class Shockwaves {
  constructor() {
    this.group = new THREE.Group();
    this.items = [];
    this.geo = new THREE.RingGeometry(0.86, 1, 96, 1);
  }
  spawn(pos, quat, color, r0, r1, life, intensity = 1) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const m = new THREE.Mesh(this.geo, mat);
    m.position.copy(pos); m.quaternion.copy(quat);
    m.renderOrder = 31;
    this.group.add(m);
    this.items.push({ m, r0, r1, life, age: 0, intensity, color: color.clone() });
  }
  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.age += dt;
      const t = it.age / it.life;
      if (t >= 1) { this.group.remove(it.m); it.m.material.dispose(); this.items.splice(i, 1); continue; }
      const e = 1 - Math.pow(1 - t, 3);
      const r = it.r0 + (it.r1 - it.r0) * e;
      it.m.scale.setScalar(r);
      it.m.material.color.copy(it.color).multiplyScalar(it.intensity * (1 - t) * (1 - t));
    }
  }
}
