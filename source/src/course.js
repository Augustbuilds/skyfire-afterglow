// The Serpent River circuit: glowing rings along the carved canyon, pass detection, autopilot path.
import * as THREE from 'three';

export const RING_R = 21;

export class Course {
  constructor(world, terrain) {
    const c = world.course;
    this.M = c.length / 4;
    this.x = new Float32Array(this.M); this.z = new Float32Array(this.M); this.gorge = new Float32Array(this.M);
    for (let k = 0; k < this.M; k++) { this.x[k] = c[k * 4]; this.z[k] = c[k * 4 + 1]; this.gorge[k] = c[k * 4 + 2]; }
    this.L = world.courseLength;
    this.step = this.L / this.M;
    this.terrain = terrain;

    // ring layout
    const spacing = 330;
    const n = Math.floor(this.L / spacing);
    this.rings = [];
    for (let i = 0; i < n; i++) {
      const k = Math.floor((i / n) * this.M);
      const p = this.point(k);
      const t = this.tangent(k);
      const g = this.gorge[k];
      let y = 20 + 30 * (0.5 + 0.5 * Math.sin(i * 0.9)) * (1 - 0.55 * g) + (i % 9 === 4 ? 35 : 0);
      // keep clear of terrain under and around the ring
      let ground = -1e9;
      for (let a = 0; a < 8; a++) {
        const ang = (a / 8) * Math.PI * 2;
        const sx = p.x + Math.cos(ang) * RING_R * 1.8, sz = p.z + Math.sin(ang) * RING_R * 1.8;
        ground = Math.max(ground, terrain.surface(sx, sz));
      }
      ground = Math.max(ground, terrain.surface(p.x, p.z));
      y = Math.max(y, ground + RING_R + 8);
      this.rings.push({ i, k, pos: new THREE.Vector3(p.x, y, p.z), dir: new THREE.Vector3(t.x, 0, t.z).normalize(), passed: false });
    }
    // smooth vertical path (for autopilot): heights interpolated between rings
    this.pathY = new Float32Array(this.M);
    for (let r = 0; r < n; r++) {
      const a = this.rings[r], b = this.rings[(r + 1) % n];
      const ka = a.k, kb = r + 1 < n ? b.k : b.k + this.M;
      for (let k = ka; k < kb; k++) {
        const t = (k - ka) / (kb - ka);
        const s = t * t * (3 - 2 * t);
        this.pathY[k % this.M] = a.pos.y + (b.pos.y - a.pos.y) * s;
      }
    }
    for (let k = 0; k < this.M; k++) {
      const g = terrain.surface(this.x[k], this.z[k]);
      this.pathY[k] = Math.max(this.pathY[k], g + 14);
    }

    this.buildMeshes();
    this.next = 0;
  }

  point(k) { k = ((k % this.M) + this.M) % this.M; return { x: this.x[k], z: this.z[k] }; }
  tangent(k) {
    const a = this.point(k - 2), b = this.point(k + 2);
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { x: (b.x - a.x) / l, z: (b.z - a.z) / l };
  }
  // nearest course sample index (searches near a hint for speed)
  nearest(p, hint = -1) {
    let best = 1e18, bk = 0;
    if (hint >= 0) {
      for (let o = -200; o <= 200; o++) {
        const k = (hint + o + this.M) % this.M;
        const d = (this.x[k] - p.x) ** 2 + (this.z[k] - p.z) ** 2;
        if (d < best) { best = d; bk = k; }
      }
      if (best < 600 * 600) return bk;
    }
    for (let k = 0; k < this.M; k += 3) {
      const d = (this.x[k] - p.x) ** 2 + (this.z[k] - p.z) ** 2;
      if (d < best) { best = d; bk = k; }
    }
    return bk;
  }
  pathPoint(k, out) {
    k = ((Math.round(k) % this.M) + this.M) % this.M;
    return out.set(this.x[k], this.pathY[k], this.z[k]);
  }

  buildMeshes() {
    this.group = new THREE.Group();
    const torus = new THREE.TorusGeometry(RING_R, 1.05, 14, 96);
    const disc = new THREE.CircleGeometry(RING_R * 0.97, 64);
    this.ringMat = (i) => new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uState: { value: 0 }, uIdx: { value: i } },
      vertexShader: /* glsl */`varying vec3 vP; varying vec3 vN; varying vec3 vV;
        void main(){ vP = position; vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: /* glsl */`uniform float uTime, uState, uIdx; varying vec3 vP; varying vec3 vN; varying vec3 vV;
        void main(){
          float ang = atan(vP.y, vP.x);
          float band = 0.55 + 0.45 * sin(ang * 6.0 - uTime * 5.0 + uIdx);
          float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);
          vec3 gold = vec3(1.0, 0.62, 0.18);
          vec3 hot = vec3(1.0, 0.92, 0.7);
          float lvl = uState; // 1 = next ring, 0.35 = upcoming, 0 = far
          float pulse = 1.0 + 0.35 * sin(uTime * 7.0) * step(0.9, lvl);
          vec3 col = mix(gold, hot, rim * 0.7 + band * 0.25) * (0.8 + 5.5 * lvl * band) * pulse;
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.discMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uA: { value: 0.3 } },
      vertexShader: /* glsl */`varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: /* glsl */`uniform float uTime, uA; varying vec2 vP;
        void main(){ float r = length(vP) / ${RING_R.toFixed(1)};
          float a = smoothstep(0.55, 1.0, r) * 0.6 + 0.08 * (0.5 + 0.5 * sin(r * 30.0 - uTime * 6.0));
          gl_FragColor = vec4(vec3(1.0, 0.7, 0.3) * a * uA, 1.0); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.disc = new THREE.Mesh(disc, this.discMat);
    this.disc.renderOrder = 35;
    this.group.add(this.disc);
    for (const r of this.rings) {
      const m = new THREE.Mesh(torus, this.ringMat(r.i));
      m.position.copy(r.pos);
      m.lookAt(_v.copy(r.pos).add(r.dir));
      r.mesh = m;
      this.group.add(m);
    }
  }

  setNext(i) {
    this.next = ((i % this.rings.length) + this.rings.length) % this.rings.length;
  }

  update(time, visible) {
    this.group.visible = visible;
    const n = this.rings.length;
    for (const r of this.rings) {
      const ahead = (r.i - this.next + n) % n;
      const st = ahead === 0 ? 1 : ahead <= 3 ? 0.35 - ahead * 0.06 : 0.0;
      r.mesh.material.uniforms.uState.value = st;
      r.mesh.material.uniforms.uTime.value = time;
      r.mesh.visible = ahead <= 10;
    }
    const nr = this.rings[this.next];
    this.disc.position.copy(nr.pos);
    this.disc.quaternion.copy(nr.mesh.quaternion);
    this.discMat.uniforms.uTime.value = time;
  }

  // returns 'pass' | 'perfect' | 'miss' | null for the next ring given the segment prev->cur
  check(prev, cur) {
    const r = this.rings[this.next];
    const a = _a.subVectors(prev, r.pos).dot(r.dir);
    const b = _b.subVectors(cur, r.pos).dot(r.dir);
    if (a < 0 && b >= 0) {
      const t = a / (a - b);
      _h.lerpVectors(prev, cur, t);
      const off = _h.distanceTo(r.pos);
      if (off < RING_R - 1) return { kind: off < RING_R * 0.35 ? 'perfect' : 'pass', off, ring: r };
      if (off < RING_R * 4) return { kind: 'miss', off, ring: r };
    }
    // flew far past it along the course
    if (b > 250 && cur.distanceTo(r.pos) < 1500) return { kind: 'miss', off: 999, ring: r };
    return null;
  }
}
const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _h = new THREE.Vector3();
