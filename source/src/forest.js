// Instanced forest: conifers + broadleaf (incl. autumn colour), chunked for culling, with
// sun-translucent leaves, baked light, wind sway — plus a spatial hash for tree collisions.
import * as THREE from 'three';
import { ATMO, ATMO_GLSL } from './atmosphere.js';

function conifer() {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.35, 0.5, 4, 5, 1, true); trunk.translate(0, 2, 0);
  parts.push([trunk, 1]);
  const tiers = [[3.8, 7.5, 3.0], [3.0, 6.5, 7.0], [2.1, 5.5, 10.5], [1.2, 4.2, 13.6]];
  for (const [r, h, y] of tiers) { const c = new THREE.ConeGeometry(r, h, 8, 1, true); c.translate(0, y + h / 2, 0); parts.push([c, 0]); }
  return merge(parts, 17.5);
}
function broadleaf() {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.3, 0.45, 5, 5, 1, true); trunk.translate(0, 2.5, 0);
  parts.push([trunk, 1]);
  const blobs = [[0, 8.2, 0, 3.6], [2.2, 7.0, 1.1, 2.5], [-2.0, 7.3, -0.9, 2.6], [0.5, 10.4, -0.7, 2.6], [-0.9, 9.6, 1.8, 2.3], [1.6, 9.2, -1.7, 2.2], [0.0, 12.2, 0.3, 1.8]];
  for (const [x, y, z, r] of blobs) {
    const g = new THREE.IcosahedronGeometry(r, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
      const k = 1 + 0.22 * Math.sin(vx * 3.1 + vz * 2.3) * Math.cos(vy * 2.7) + 0.1 * Math.sin(vx * 7.0 - vy * 5.0);
      p.setXYZ(i, vx * k, vy * k * 0.85, vz * k);
    }
    g.computeVertexNormals();
    g.translate(x, y, z);
    parts.push([g, 0]);
  }
  return merge(parts, 13.5);
}
function merge(parts, height) {
  let count = 0, icount = 0;
  const geos = parts.map(([g, part]) => { const ng = g.index ? g.toNonIndexed() : g; count += ng.attributes.position.count; return [ng, part]; });
  const pos = new Float32Array(count * 3), nrm = new Float32Array(count * 3), info = new Float32Array(count * 2);
  let o = 0;
  for (const [g, part] of geos) {
    const p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++, o++) {
      pos[o * 3] = p.getX(i); pos[o * 3 + 1] = p.getY(i); pos[o * 3 + 2] = p.getZ(i);
      // foliage normals pushed outward from the trunk axis for soft, rounded crowns
      let nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
      if (part === 0) {
        const rx = p.getX(i), rz = p.getZ(i), ry = (p.getY(i) - height * 0.6) * 0.5;
        const l = Math.hypot(rx, ry, rz) || 1;
        nx = nx * 0.5 + rx / l * 0.5; ny = ny * 0.5 + ry / l * 0.5; nz = nz * 0.5 + rz / l * 0.5;
        const m = Math.hypot(nx, ny, nz); nx /= m; ny /= m; nz /= m;
      }
      nrm[o * 3] = nx; nrm[o * 3 + 1] = ny; nrm[o * 3 + 2] = nz;
      info[o * 2] = part; info[o * 2 + 1] = Math.min(1, p.getY(i) / height);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setAttribute('aInfo', new THREE.BufferAttribute(info, 2));
  geo.userData.height = height;
  return geo;
}

export class Forest {
  constructor(world, treesArr) {
    this.group = new THREE.Group();
    const S = world.S, half = S / 2;
    const geos = [conifer(), broadleaf()];
    this.heights = [geos[0].userData.height, geos[1].userData.height];
    const material = new THREE.ShaderMaterial({
      uniforms: { ...ATMO },
      vertexShader: /* glsl */`
        attribute vec2 aInfo; attribute vec3 iColor; attribute vec2 iLight;
        varying vec3 vN; varying vec3 vW; varying vec3 vCol; varying vec2 vLight; varying vec2 vInfo;
        uniform float uTime;
        void main() {
          vec3 p = position;
          vec4 base = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float sway = sin(uTime * 1.4 + base.x * 0.05 + base.z * 0.04) * 0.035 + sin(uTime * 2.7 + base.z * 0.11) * 0.012;
          p.x += sway * p.y * aInfo.y; p.z += sway * 0.6 * p.y * aInfo.y;
          vec4 w = modelMatrix * instanceMatrix * vec4(p, 1.0);
          vW = w.xyz;
          vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
          vCol = iColor; vLight = iLight; vInfo = aInfo;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */`
        ${ATMO_GLSL}
        varying vec3 vN; varying vec3 vW; varying vec3 vCol; varying vec2 vLight; varying vec2 vInfo;
        void main() {
          vec3 N = normalize(vN);
          bool trunk = vInfo.x > 0.5;
          float speck = fract(sin(dot(floor(vW * 0.9), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          vec3 albedo = trunk ? vec3(0.07, 0.045, 0.03) : vCol * (0.45 + 0.8 * vInfo.y) * (0.8 + 0.4 * speck);
          float sunVis = vLight.x;
          float wrap = max((dot(N, uSunDir) + 0.45) / 1.45, 0.0);
          vec3 V = normalize(cameraPosition - vW);
          float back = pow(max(dot(-V, uSunDir), 0.0), 3.0) * (trunk ? 0.0 : 0.9);
          vec3 col = albedo * (uSunColor * (wrap + back) * sunVis
                    + mix(uGroundAmb, uSkyAmb, N.y * 0.5 + 0.5) * vLight.y * (0.55 + 0.45 * vInfo.y));
          col = applyAtmo(col, vW);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.material = material;

    // chunking
    const C = 12, csz = S / C;
    const buckets = Array.from({ length: C * C * 2 }, () => []);
    const n = treesArr.length / 10;
    // collision hash (cells of 40 m)
    this.cellSize = 40; this.gridN = Math.ceil(S / this.cellSize); this.half = half;
    const cellCounts = new Uint32Array(this.gridN * this.gridN + 1);
    for (let i = 0; i < n; i++) {
      const x = treesArr[i * 10], z = treesArr[i * 10 + 2], type = treesArr[i * 10 + 7];
      const cx = Math.min(C - 1, Math.max(0, Math.floor((x + half) / csz))), cz = Math.min(C - 1, Math.max(0, Math.floor((z + half) / csz)));
      buckets[(cz * C + cx) * 2 + type].push(i);
      cellCounts[this.cellOf(x, z)]++;
    }
    // CSR layout for the hash
    this.cellStart = new Uint32Array(cellCounts.length + 1);
    for (let i = 0; i < cellCounts.length; i++) this.cellStart[i + 1] = this.cellStart[i] + cellCounts[i];
    this.cellItems = new Uint32Array(n);
    const fill = this.cellStart.slice();
    for (let i = 0; i < n; i++) this.cellItems[fill[this.cellOf(treesArr[i * 10], treesArr[i * 10 + 2])]++] = i;
    this.trees = treesArr;

    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(), pv = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    this.chunks = [];
    for (let b = 0; b < buckets.length; b++) {
      const list = buckets[b];
      if (!list.length) continue;
      const type = b % 2;
      const geo = new THREE.BufferGeometry();
      for (const k of ['position', 'normal', 'aInfo']) geo.setAttribute(k, geos[type].attributes[k]);
      const col = new Float32Array(list.length * 3), lit = new Float32Array(list.length * 2);
      const mesh = new THREE.InstancedMesh(geo, material, list.length);
      list.forEach((ti, k) => {
        const o = ti * 10;
        const s = treesArr[o + 3];
        q.setFromAxisAngle(up, (ti * 2.399) % (Math.PI * 2));
        sv.set(s * (0.9 + (ti % 7) * 0.03), s, s * (0.9 + (ti % 5) * 0.04));
        pv.set(treesArr[o], treesArr[o + 1], treesArr[o + 2]);
        m4.compose(pv, q, sv);
        mesh.setMatrixAt(k, m4);
        col[k * 3] = treesArr[o + 4]; col[k * 3 + 1] = treesArr[o + 5]; col[k * 3 + 2] = treesArr[o + 6];
        lit[k * 2] = treesArr[o + 8]; lit[k * 2 + 1] = treesArr[o + 9];
      });
      geo.setAttribute('iColor', new THREE.InstancedBufferAttribute(col, 3));
      geo.setAttribute('iLight', new THREE.InstancedBufferAttribute(lit, 2));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.layers.set(3);
      const ci = Math.floor(b / 2);
      mesh.userData.center = new THREE.Vector3(((ci % C) + 0.5) * csz - half, 0, (Math.floor(ci / C) + 0.5) * csz - half);
      this.group.add(mesh);
      this.chunks.push(mesh);
    }
    this.drawDist = 5200;
    this.count = n;
  }
  cellOf(x, z) {
    const g = this.gridN;
    const ix = Math.min(g - 1, Math.max(0, Math.floor((x + this.half) / this.cellSize)));
    const iz = Math.min(g - 1, Math.max(0, Math.floor((z + this.half) / this.cellSize)));
    return iz * g + ix;
  }
  update(camPos) {
    const d2 = (this.drawDist + 600) ** 2;
    for (const m of this.chunks) {
      const c = m.userData.center;
      m.visible = (c.x - camPos.x) ** 2 + (c.z - camPos.z) ** 2 < d2;
    }
  }
  // returns {hit, near}: hit if point is inside a crown, near = closest clearance (m)
  probe(p) {
    const g = this.gridN, cs = this.cellSize;
    const ix = Math.floor((p.x + this.half) / cs), iz = Math.floor((p.z + this.half) / cs);
    let near = 1e9, hit = false;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const x = ix + dx, z = iz + dz;
      if (x < 0 || z < 0 || x >= g || z >= g) continue;
      const c = z * g + x;
      for (let k = this.cellStart[c]; k < this.cellStart[c + 1]; k++) {
        const o = this.cellItems[k] * 10, T = this.trees;
        const s = T[o + 3], type = T[o + 7];
        const top = T[o + 1] + this.heights[type] * s;
        const r = (type === 0 ? 3.2 : 4.0) * s;
        const hd = Math.hypot(p.x - T[o], p.z - T[o + 2]);
        if (hd < r + 25) {
          const vy = p.y - top;
          if (hd < r && p.y < top - 1.5 && p.y > T[o + 1]) hit = true;
          const clear = Math.max(hd - r, vy);
          if (clear < near) near = clear;
        }
      }
    }
    return { hit, near };
  }
}
