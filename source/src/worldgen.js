// Procedural island world: heightfield, carved river-canyon race course, baked sun light/AO,
// biome masks and forest placement. Pure JS so it can run inside a Web Worker.
import { makeNoise, mulberry32, smoothstep, clamp, lerp } from './noise.js';

export const WORLD_SIZE = 14000; // metres, square map centred on origin

export function generateWorld({ N = 1025, seed = 7, sun = [0.6, 0.12, -0.78], treeDensity = 1, onProgress = () => {} }) {
  const S = WORLD_SIZE;
  const half = S / 2;
  const cell = S / (N - 1);
  const nz = makeNoise(seed);
  const nz2 = makeNoise(seed * 31 + 5);
  const rnd = mulberry32(seed * 977 + 13);

  // ---------------------------------------------------------------- course spline
  const K = 13;
  const ctrl = [];
  for (let i = 0; i < K; i++) {
    const a = (i / K) * Math.PI * 2 + (rnd() - 0.5) * 0.22;
    const r = 3050 + 650 * nz.n2(i * 0.61 + 3.3, 1.7) + (rnd() - 0.5) * 300;
    ctrl.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  const dense = [];
  const SUB = 240;
  for (let i = 0; i < K; i++) {
    const p0 = ctrl[(i - 1 + K) % K], p1 = ctrl[i], p2 = ctrl[(i + 1) % K], p3 = ctrl[(i + 2) % K];
    for (let j = 0; j < SUB; j++) {
      const t = j / SUB, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      dense.push(f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1]));
    }
  }
  // resample by arc length every STEP metres
  const STEP = 10;
  const dn = dense.length / 2;
  const cum = new Float64Array(dn + 1);
  for (let i = 1; i <= dn; i++) {
    const a = (i - 1) % dn, b = i % dn;
    cum[i] = cum[i - 1] + Math.hypot(dense[b * 2] - dense[a * 2], dense[b * 2 + 1] - dense[a * 2 + 1]);
  }
  const L = cum[dn];
  const M = Math.floor(L / STEP);
  const cx = new Float32Array(M), cz = new Float32Array(M);
  let seg = 0;
  for (let k = 0; k < M; k++) {
    const s = (k / M) * L;
    while (cum[seg + 1] < s) seg++;
    const t = (s - cum[seg]) / (cum[seg + 1] - cum[seg]);
    const a = seg % dn, b = (seg + 1) % dn;
    cx[k] = lerp(dense[a * 2], dense[b * 2], t);
    cz[k] = lerp(dense[a * 2 + 1], dense[b * 2 + 1], t);
  }

  // smooth out tight bends so the course flows at speed
  {
    const tx = new Float32Array(M), tz = new Float32Array(M);
    for (let it = 0; it < 1600; it++) {
      for (let k = 0; k < M; k++) {
        const a = (k - 1 + M) % M, b = (k + 1) % M;
        tx[k] = (cx[a] + 2 * cx[k] + cx[b]) * 0.25; tz[k] = (cz[a] + 2 * cz[k] + cz[b]) * 0.25;
      }
      cx.set(tx); cz.set(tz);
    }
  }
  let Ls = 0;
  for (let k = 0; k < M; k++) { const b = (k + 1) % M; Ls += Math.hypot(cx[b] - cx[k], cz[b] - cz[k]); }

  // along-course character: gorge (steep cliffs), desert (red-rock strata), river width
  const circ = (u, c) => { let d = Math.abs(u - c); return Math.min(d, 1 - d); };
  const gorge = new Float32Array(M), desert = new Float32Array(M), wid = new Float32Array(M), rimN = new Float32Array(M);
  for (let k = 0; k < M; k++) {
    const u = k / M;
    const g = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 3 + 0.4) + 0.25 * nz.n2(u * 9, 4.4);
    gorge[k] = smoothstep(0.25, 0.75, g);
    desert[k] = 1 - smoothstep(0.07, 0.15, circ(u, 0.21));
    wid[k] = 0.5 + 0.5 * nz.n2(u * 23, 8.8);
    rimN[k] = 0.5 + 0.5 * nz.n2(u * 15, 2.2);
  }

  // ---------------------------------------------------------------- distance field (coarse stamp)
  const G = 560; // coarse grid
  const gcell = S / (G - 1);
  const gD = new Float32Array(G * G).fill(1e9);
  const gI = new Int32Array(G * G).fill(0);
  const R = 2600;
  const rc = Math.ceil(R / gcell);
  for (let k = 0; k < M; k += 2) {
    const gx = (cx[k] + half) / gcell, gz = (cz[k] + half) / gcell;
    const x0 = Math.max(0, Math.floor(gx - rc)), x1 = Math.min(G - 1, Math.ceil(gx + rc));
    const z0 = Math.max(0, Math.floor(gz - rc)), z1 = Math.min(G - 1, Math.ceil(gz + rc));
    for (let z = z0; z <= z1; z++) {
      const wz = z * gcell - half - cz[k];
      for (let x = x0; x <= x1; x++) {
        const wx = x * gcell - half - cx[k];
        const d2 = wx * wx + wz * wz;
        const id = z * G + x;
        if (d2 < gD[id]) { gD[id] = d2; gI[id] = k; }
      }
    }
  }
  for (let i = 0; i < G * G; i++) gD[i] = Math.min(Math.sqrt(gD[i]), R);
  onProgress(0.08);

  // exact distance refine near the course: search neighbours of the coarse nearest sample
  function courseQuery(x, z) {
    const gx = clamp((x + half) / gcell, 0, G - 1.001), gz = clamp((z + half) / gcell, 0, G - 1.001);
    const ix = Math.floor(gx), iz = Math.floor(gz);
    const fx = gx - ix, fz = gz - iz;
    const i00 = iz * G + ix;
    let d = lerp(lerp(gD[i00], gD[i00 + 1], fx), lerp(gD[i00 + G], gD[i00 + G + 1], fx), fz);
    const nk = gI[fx < 0.5 ? (fz < 0.5 ? i00 : i00 + G) : (fz < 0.5 ? i00 + 1 : i00 + G + 1)];
    if (d < 700) {
      let best = 1e18;
      for (let o = -14; o <= 14; o++) {
        const k = (nk + o + M) % M;
        const dx = x - cx[k], dz = z - cz[k];
        const dd = dx * dx + dz * dz;
        if (dd < best) best = dd;
      }
      d = Math.sqrt(best);
    }
    return { d, k: nk };
  }

  // ---------------------------------------------------------------- natural terrain
  function natural(x, z) {
    const wx = x + 420 * nz.fbm(x * 0.0003, z * 0.0003, 3);
    const wz = z + 420 * nz.fbm(x * 0.0003 + 5.2, z * 0.0003 + 1.3, 3);
    const r = Math.hypot(x, z);
    const coast = 1 - smoothstep(5000, 6600, r + 650 * nz.fbm(x * 0.00035 + 3, z * 0.00035, 3));
    const hills = 34 + 75 * nz.fbm(wx * 0.00042, wz * 0.00042, 5);
    const range = smoothstep(-0.2, 0.42, nz.fbm(wx * 0.00016 + 7, wz * 0.00016 - 3, 3));
    const mtn = Math.pow(nz.ridged(wx * 0.00043, wz * 0.00043, 7), 1.45) * 1300 * range;
    const detail = 6 * nz2.fbm(x * 0.006, z * 0.006, 3);
    const land = hills + mtn + 28 + detail;
    return { h: land * coast + (1 - coast) * -90, coast, range };
  }

  const params = (k) => {
    const g = gorge[k];
    const w0 = lerp(62, 44, g) + 12 * wid[k];
    const bankW = lerp(240, 34, g) + 90 * wid[k] * (1 - g);
    const wallW = lerp(650, 95, g);
    const rim = g * (360 + 300 * rimN[k]);
    return { g, w0, bankW, wallW, rim, des: desert[k] };
  };

  function heightAt(x, z) {
    const { d, k } = courseQuery(x, z);
    const P = params(k);
    const nat = natural(x, z);
    const wb = P.w0 + P.bankW;
    const rimFall = 1 - smoothstep(wb + P.wallW * 0.5, wb + P.wallW + 1500, d);
    let hN = nat.h + P.rim * rimFall * nat.coast;
    // river bed and banks
    let floor;
    if (d < P.w0) floor = lerp(-7, -2.5, smoothstep(0, P.w0, d));
    else floor = lerp(-2.5, 3.5, smoothstep(P.w0, P.w0 + 16, d)) + 5 * smoothstep(P.w0 + 16, wb + 1, d);
    let t = smoothstep(wb, wb + P.wallW, d);
    t = Math.pow(t, lerp(1, 0.65, P.g));
    let h = d > wb + P.wallW ? hN : lerp(floor, Math.max(hN, floor), t);
    if (d < wb) h = floor;
    // red-rock strata terraces in the desert canyon section
    const desMask = P.des * (1 - smoothstep(900, 2200, d));
    if (desMask > 0.01 && h > 8) {
      const step = 34;
      const f = h / step, i = Math.floor(f), fr = f - i;
      const th = (i + smoothstep(0.55, 0.85, fr)) * step;
      h = lerp(h, th, smoothstep(0.45, 0.85, desMask) * 0.75 * t);
    }
    return { h, d, k, desMask, g: P.g };
  }

  // ---------------------------------------------------------------- full-res heightfield
  const H = new Float32Array(N * N);
  const desertF = new Float32Array(N * N);
  const distF = new Float32Array(N * N);
  for (let j = 0; j < N; j++) {
    const z = j * cell - half;
    for (let i = 0; i < N; i++) {
      const x = i * cell - half;
      const r = heightAt(x, z);
      const id = j * N + i;
      H[id] = r.h; desertF[id] = r.desMask; distF[id] = r.d;
    }
    if ((j & 63) === 0) onProgress(0.08 + 0.55 * (j / N));
  }

  // normals
  const NRM = new Float32Array(N * N * 3);
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const id = j * N + i;
      const hl = H[j * N + Math.max(0, i - 1)], hr = H[j * N + Math.min(N - 1, i + 1)];
      const hd = H[Math.max(0, j - 1) * N + i], hu = H[Math.min(N - 1, j + 1) * N + i];
      let x = hl - hr, y = 2 * cell, z = hd - hu;
      const l = Math.hypot(x, y, z);
      NRM[id * 3] = x / l; NRM[id * 3 + 1] = y / l; NRM[id * 3 + 2] = z / l;
    }
  }
  onProgress(0.68);

  // ---------------------------------------------------------------- light bake (half res)
  const B = (N - 1) / 2 + 1;
  const bcell = S / (B - 1);
  const HB = new Float32Array(B * B);
  for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) HB[j * B + i] = H[(j * 2) * N + i * 2];
  const sampleHB = (x, z) => {
    const gx = clamp((x + half) / bcell, 0, B - 1.001), gz = clamp((z + half) / bcell, 0, B - 1.001);
    const ix = gx | 0, iz = gz | 0, fx = gx - ix, fz = gz - iz, i0 = iz * B + ix;
    return lerp(lerp(HB[i0], HB[i0 + 1], fx), lerp(HB[i0 + B], HB[i0 + B + 1], fx), fz);
  };
  const sl = Math.hypot(sun[0], sun[2]) || 1;
  const sdx = sun[0] / sl, sdz = sun[2] / sl, tanE = sun[1] / sl;
  let maxH = -1e9; for (let i = 0; i < HB.length; i++) if (HB[i] > maxH) maxH = HB[i];
  const light = new Float32Array(B * B);
  for (let j = 0; j < B; j++) {
    const z = j * bcell - half;
    for (let i = 0; i < B; i++) {
      const x = i * bcell - half;
      const h0 = HB[j * B + i] + 1.5;
      let res = 1, t = bcell * 0.7, step = bcell * 0.7;
      while (t < 7000) {
        const rh = h0 + t * tanE;
        if (rh > maxH) break;
        const th = sampleHB(x + sdx * t, z + sdz * t);
        res = Math.min(res, (12 * (rh - th)) / t + 0.5);
        if (res <= 0) { res = 0; break; }
        t += step; step *= 1.045;
      }
      light[j * B + i] = smoothstep(0, 1, clamp(res, 0, 1));
    }
    if ((j & 31) === 0) onProgress(0.68 + 0.17 * (j / B));
  }
  // AO: height relative to a broad blur (summed-area table)
  const sat = new Float64Array((B + 1) * (B + 1));
  for (let j = 0; j < B; j++) {
    let row = 0;
    for (let i = 0; i < B; i++) { row += HB[j * B + i]; sat[(j + 1) * (B + 1) + i + 1] = sat[j * (B + 1) + i + 1] + row; }
  }
  const box = (i, j, r) => {
    const x0 = Math.max(0, i - r), x1 = Math.min(B - 1, i + r), z0 = Math.max(0, j - r), z1 = Math.min(B - 1, j + r);
    const W = B + 1;
    const s = sat[(z1 + 1) * W + x1 + 1] - sat[z0 * W + x1 + 1] - sat[(z1 + 1) * W + x0] + sat[z0 * W + x0];
    return s / ((x1 - x0 + 1) * (z1 - z0 + 1));
  };
  const rA = Math.max(2, Math.round(90 / bcell)), rB = Math.max(4, Math.round(320 / bcell));
  const biome = new Uint8Array(B * B * 4);
  const heightTex = new Float32Array(B * B);
  for (let j = 0; j < B; j++) {
    for (let i = 0; i < B; i++) {
      const id = j * B + i;
      const h = HB[id];
      const ao = clamp(1 + 0.22 * Math.tanh((h - box(i, j, rA)) / 70) + 0.2 * Math.tanh((h - box(i, j, rB)) / 260), 0.55, 1.08);
      const fid = (j * 2) * N + i * 2;
      biome[id * 4] = Math.round(light[id] * 255);
      biome[id * 4 + 1] = Math.round(clamp(ao / 1.08, 0, 1) * 255);
      biome[id * 4 + 2] = Math.round(desertF[fid] * 255);
      biome[id * 4 + 3] = Math.round(clamp(distF[fid] / 400, 0, 1) * 255);
      heightTex[id] = h;
    }
  }
  onProgress(0.88);

  // ---------------------------------------------------------------- forest
  const fnz = makeNoise(seed + 404);
  const spacing = 19 / Math.sqrt(Math.max(0.05, treeDensity));
  const cnt = Math.floor(S / spacing);
  const trees = [];
  const lightAt = (x, z) => {
    const gx = clamp(Math.round((x + half) / bcell), 0, B - 1), gz = clamp(Math.round((z + half) / bcell), 0, B - 1);
    return [light[gz * B + gx], biome[(gz * B + gx) * 4 + 1] / 255 * 1.08];
  };
  for (let gj = 0; gj < cnt; gj++) {
    for (let gi = 0; gi < cnt; gi++) {
      const x = (gi + rnd()) * spacing - half, z = (gj + rnd()) * spacing - half;
      const fi = clamp(Math.round((x + half) / cell), 0, N - 1), fj = clamp(Math.round((z + half) / cell), 0, N - 1);
      const id = fj * N + fi;
      const h = H[id];
      if (h < 3.5 || h > 980) continue;
      const ny = NRM[id * 3 + 1];
      if (ny < 0.8) continue;
      const des = desertF[id];
      const dist = distF[id];
      const forest = fnz.fbm(x * 0.0011, z * 0.0011, 4) + 0.35 * fnz.n2(x * 0.006, z * 0.006);
      const alt = smoothstep(650, 980, h + 120 * fnz.n2(x * 0.002, z * 0.002));
      let p = smoothstep(-0.18, 0.22, forest) * (1 - alt) * smoothstep(0.8, 0.9, ny);
      if (dist < 90) p *= smoothstep(55, 90, dist);
      if (des > 0.3) p = p * 0.06; // sparse shrubs in the red canyon
      if (rnd() > p) continue;
      const [lt, ao] = lightAt(x, z);
      const conifer = h > 260 ? rnd() < 0.85 : rnd() < 0.3;
      const autumn = smoothstep(0.05, 0.35, fnz.fbm(x * 0.00055 + 40, z * 0.00055 - 20, 3));
      let r, g, b, sc;
      if (des > 0.3) { r = 0.16; g = 0.17; b = 0.06; sc = 0.35 + rnd() * 0.3; }
      else if (conifer) {
        const v = rnd();
        r = 0.035 + 0.03 * v; g = 0.10 + 0.05 * v; b = 0.05 + 0.04 * rnd(); sc = 0.8 + rnd() * 0.7;
      } else {
        const v = rnd();
        if (rnd() < autumn) {
          const pick = rnd();
          if (pick < 0.4) { r = 0.62; g = 0.24 + 0.1 * v; b = 0.03; }
          else if (pick < 0.7) { r = 0.55; g = 0.08 + 0.05 * v; b = 0.03; }
          else { r = 0.62; g = 0.46; b = 0.06; }
        } else { r = 0.09 + 0.1 * v; g = 0.22 + 0.1 * v; b = 0.04 + 0.02 * v; }
        sc = 0.75 + rnd() * 0.6;
      }
      trees.push(x, h - 0.5, z, sc, r, g, b, conifer ? 0 : 1, lt, ao);
    }
  }
  onProgress(0.98);

  // course output (with valley floor info)
  const course = new Float32Array(M * 4);
  for (let k = 0; k < M; k++) {
    course[k * 4] = cx[k]; course[k * 4 + 1] = cz[k]; course[k * 4 + 2] = gorge[k]; course[k * 4 + 3] = desert[k];
  }
  return {
    N, S, B, H, NRM, biome, heightTex,
    trees: new Float32Array(trees), course, courseLength: Ls,
  };
}
