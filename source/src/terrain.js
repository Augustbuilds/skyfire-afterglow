// Terrain mesh + splat shader, low-res reflection proxy, and height queries for gameplay.
import * as THREE from 'three';
import { ATMO, ATMO_GLSL } from './atmosphere.js';
import { SHADOW_GLSL, SHADOW_UNIFORMS } from './shadow.js';

export class Terrain {
  constructor(world, tex) {
    this.world = world;
    const { N, S, H, NRM, B } = world;
    this.N = N; this.S = S; this.half = S / 2; this.cell = S / (N - 1);
    this.H = H;

    // ---- data textures
    this.biomeTex = new THREE.DataTexture(world.biome, B, B, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.biomeTex.magFilter = THREE.LinearFilter; this.biomeTex.minFilter = THREE.LinearFilter;
    this.biomeTex.wrapS = this.biomeTex.wrapT = THREE.ClampToEdgeWrapping;
    this.biomeTex.needsUpdate = true;
    const hh = new Uint16Array(B * B);
    for (let i = 0; i < B * B; i++) hh[i] = THREE.DataUtils.toHalfFloat(world.heightTex[i]);
    this.heightTex = new THREE.DataTexture(hh, B, B, THREE.RedFormat, THREE.HalfFloatType);
    this.heightTex.magFilter = THREE.LinearFilter; this.heightTex.minFilter = THREE.LinearFilter;
    this.heightTex.needsUpdate = true;

    // ---- full-res geometry
    const pos = new Float32Array(N * N * 3);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const id = j * N + i;
      pos[id * 3] = i * this.cell - this.half; pos[id * 3 + 1] = H[id]; pos[id * 3 + 2] = j * this.cell - this.half;
    }
    const idx = new Uint32Array((N - 1) * (N - 1) * 6);
    let p = 0;
    for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) {
      const a = j * N + i, b = a + 1, c = a + N, d = c + 1;
      idx[p++] = a; idx[p++] = c; idx[p++] = b; idx[p++] = b; idx[p++] = c; idx[p++] = d;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(NRM, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeBoundingSphere();

    this.material = makeTerrainMaterial(this, tex);
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.layers.set(1);
    this.mesh.frustumCulled = false;

    // ---- low-res copy for water reflections (layer 2)
    const step = Math.max(1, Math.round((B - 1) / 320));
    const R = Math.floor((B - 1) / step) + 1;
    const rp = new Float32Array(R * R * 3);
    const bcell = S / (B - 1);
    for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) {
      const id = j * R + i;
      rp[id * 3] = i * step * bcell - this.half; rp[id * 3 + 1] = world.heightTex[(j * step) * B + i * step]; rp[id * 3 + 2] = j * step * bcell - this.half;
    }
    const ridx = new Uint32Array((R - 1) * (R - 1) * 6);
    p = 0;
    for (let j = 0; j < R - 1; j++) for (let i = 0; i < R - 1; i++) {
      const a = j * R + i, b = a + 1, c = a + R, d = c + 1;
      ridx[p++] = a; ridx[p++] = c; ridx[p++] = b; ridx[p++] = b; ridx[p++] = c; ridx[p++] = d;
    }
    const rgeo = new THREE.BufferGeometry();
    rgeo.setAttribute('position', new THREE.BufferAttribute(rp, 3));
    rgeo.setIndex(new THREE.BufferAttribute(ridx, 1));
    rgeo.computeVertexNormals();
    this.reflMaterial = makeTerrainMaterial(this, tex, true);
    this.reflMesh = new THREE.Mesh(rgeo, this.reflMaterial);
    this.reflMesh.layers.set(2);
    this.reflMesh.frustumCulled = false;
  }

  height(x, z) {
    const N = this.N;
    const gx = (x + this.half) / this.cell, gz = (z + this.half) / this.cell;
    if (gx < 0 || gz < 0 || gx >= N - 1 || gz >= N - 1) return -90;
    const ix = gx | 0, iz = gz | 0, fx = gx - ix, fz = gz - iz;
    const i0 = iz * N + ix, H = this.H;
    // match the triangle split used by the mesh (a-c-b / b-c-d)
    if (fx + fz <= 1) return H[i0] + (H[i0 + 1] - H[i0]) * fx + (H[i0 + N] - H[i0]) * fz;
    return H[i0 + N + 1] + (H[i0 + N] - H[i0 + N + 1]) * (1 - fx) + (H[i0 + 1] - H[i0 + N + 1]) * (1 - fz);
  }
  normal(x, z, out) {
    const e = this.cell;
    const hx = (this.height(x + e, z) - this.height(x - e, z)) / (2 * e);
    const hz = (this.height(x, z + e) - this.height(x, z - e)) / (2 * e);
    return out.set(-hx, 1, -hz).normalize();
  }
  // ground or water surface
  surface(x, z) { return Math.max(this.height(x, z), 0); }
}

function makeTerrainMaterial(t, tex, lowQ = false) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...ATMO, ...SHADOW_UNIFORMS,
      tBiome: { value: t.biomeTex }, tRock: { value: tex.rock }, tRockN: { value: tex.rockN },
      tGrass: { value: tex.grass }, uMapSize: { value: t.S },
    },
    defines: lowQ ? { LOWQ: 1 } : {},
    vertexShader: /* glsl */`
      varying vec3 vW; varying vec3 vN;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz; vN = normal;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      ${ATMO_GLSL}
      ${SHADOW_GLSL}
      uniform sampler2D tBiome, tRock, tRockN, tGrass; uniform float uMapSize;
      varying vec3 vW; varying vec3 vN;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      float fbm3(vec2 p) { return vnoise(p) * 0.5 + vnoise(p * 2.1 + 7.3) * 0.3 + vnoise(p * 4.3 + 1.1) * 0.2; }
      void main() {
        vec2 uv = vW.xz / uMapSize + 0.5;
        vec4 bio = texture2D(tBiome, uv);
        float sunVis = bio.r, ao = bio.g * 1.08, des = bio.b, river = bio.a;
        vec3 N = normalize(vN);
        float h = vW.y;
        float dist = length(vW - cameraPosition);
        float macro = fbm3(vW.xz / 900.0);
        float meso = fbm3(vW.xz / 140.0);
        float slope = 1.0 - N.y;

        // triplanar rock (two scales to kill tiling)
        vec3 bw = pow(abs(N), vec3(4.0)); bw /= (bw.x + bw.y + bw.z);
        #ifdef LOWQ
          vec3 rockC = vec3(0.32, 0.3, 0.28); vec3 Nd = N; float gl = 1.0;
        #else
          float rs = 1.0 / 42.0;
          vec3 rockC = texture2D(tRock, vW.zy * rs).rgb * bw.x + texture2D(tRock, vW.xz * rs).rgb * bw.y + texture2D(tRock, vW.xy * rs).rgb * bw.z;
          vec3 rockC2 = texture2D(tRock, vW.zy * rs * 0.23).rgb * bw.x + texture2D(tRock, vW.xz * rs * 0.23).rgb * bw.y + texture2D(tRock, vW.xy * rs * 0.23).rgb * bw.z;
          vec3 rockC3 = texture2D(tRock, vW.zy * rs * 3.7).rgb * bw.x + texture2D(tRock, vW.xz * rs * 3.7).rgb * bw.y + texture2D(tRock, vW.xy * rs * 3.7).rgb * bw.z;
          rockC = mix(rockC, rockC2, 0.45);
          rockC *= mix(1.0, 0.55 + 0.9 * dot(rockC3, vec3(0.333)), 1.0 - smoothstep(60.0, 500.0, dist));
          vec3 nX = texture2D(tRockN, vW.zy * rs).xyz * 2.0 - 1.0;
          vec3 nY = texture2D(tRockN, vW.xz * rs).xyz * 2.0 - 1.0;
          vec3 nZ = texture2D(tRockN, vW.xy * rs).xyz * 2.0 - 1.0;
          float detailFade = 1.0 - smoothstep(600.0, 3500.0, dist);
          vec3 Nd = normalize(N + (vec3(0.0, nX.y, nX.x) * bw.x + vec3(nY.x, 0.0, nY.y) * bw.y + vec3(nZ.x, nZ.y, 0.0) * bw.z) * 0.55 * detailFade);
          vec3 g1 = texture2D(tGrass, vW.xz / 7.0).rgb;
          vec3 g2 = texture2D(tGrass, vW.xz / 31.0).rgb;
          float gl = dot(mix(g1, g2, 0.5 + 0.5 * smoothstep(80.0, 700.0, dist)), vec3(0.333)) * 2.6;
          gl = mix(gl, 1.0, smoothstep(400.0, 3000.0, dist));
        #endif

        // ---- palette (linear)
        vec3 grassLush = vec3(0.085, 0.19, 0.03);
        vec3 grassGold = vec3(0.27, 0.27, 0.06);
        vec3 grassDeep = vec3(0.045, 0.10, 0.025);
        vec3 grass = mix(grassLush, grassGold, smoothstep(0.35, 0.75, macro));
        grass = mix(grass, grassDeep, smoothstep(0.55, 0.85, meso) * 0.7);
        grass *= gl;
        // high alpine meadow -> grey-brown scree
        grass = mix(grass, vec3(0.22, 0.19, 0.15) * gl, smoothstep(600.0, 950.0, h + macro * 200.0));

        // red-rock strata for the desert canyon, grey granite elsewhere
        float band = sin(h * 0.19 + meso * 4.0) * 0.5 + 0.5;
        vec3 strata = mix(vec3(0.46, 0.13, 0.04), vec3(0.66, 0.32, 0.11), band);
        strata = mix(strata, vec3(0.70, 0.54, 0.34), smoothstep(0.82, 0.98, sin(h * 0.061 + macro * 3.0)));
        float rockL = dot(rockC, vec3(0.333));
        float streak = vnoise(vec2(dot(vW.xz, vec2(0.7, 0.7)) * 0.05, h * 0.004)) ;
        vec3 rockTint = mix(vec3(0.95, 0.9, 0.85), vec3(1.25, 1.12, 0.95), streak) * mix(vec3(1.0), vec3(0.75, 0.95, 0.6), smoothstep(0.6, 0.8, meso) * (1.0 - smoothstep(500.0, 900.0, h)));
        vec3 rock = mix(rockC * rockTint, strata * (0.55 + 0.9 * rockL), des);
        vec3 desertGround = mix(vec3(0.40, 0.15, 0.05), vec3(0.50, 0.27, 0.11), meso) * (0.75 + 0.25 * gl);

        vec3 albedo = mix(grass, desertGround, des);
        float rockAmt = smoothstep(0.20, 0.40, slope + (meso - 0.5) * 0.22);
        albedo = mix(albedo, rock, rockAmt);

        // banks / beaches
        vec3 sand = vec3(0.47, 0.38, 0.25) * (0.8 + 0.25 * gl);
        float beach = smoothstep(5.0, 1.8, h + (meso - 0.5) * 4.0) * (1.0 - rockAmt * 0.6);
        albedo = mix(albedo, mix(sand, desertGround * 1.1, des), beach);
        albedo *= mix(1.0, 0.5, smoothstep(1.0, -0.6, h));   // wet line
        albedo = mix(albedo, vec3(0.08, 0.09, 0.07), smoothstep(-0.5, -4.0, h)); // under water

        // snow caps
        float snow = smoothstep(1000.0, 1180.0, h + macro * 160.0) * smoothstep(0.42, 0.22, slope);
        albedo = mix(albedo, vec3(0.86, 0.89, 0.94), snow);

        // ---- lighting
        float NdL = max(dot(Nd, uSunDir), 0.0);
        float sh = sunVis * planeShadow(vW);
        vec3 sunL = uSunColor * NdL * sh;
        vec3 amb = mix(uGroundAmb, uSkyAmb, Nd.y * 0.5 + 0.5) * ao * (0.75 + 0.25 * sunVis);
        // warm bounce light from sunlit valley floors into shadowed cliffs
        amb += uSunColor * (0.05 + 0.07 * des) * (1.0 - sh) * (1.0 - Nd.y * 0.5);
        vec3 col = albedo * (sunL + amb);
        // glancing sheen on snow & wet sand
        vec3 V = normalize(cameraPosition - vW);
        vec3 Hh = normalize(V + uSunDir);
        col += uSunColor * pow(max(dot(Nd, Hh), 0.0), 60.0) * (snow * 0.25 + beach * 0.05) * sh;
        col = applyAtmo(col, vW);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}
