// Ocean / river / lake surface with planar reflections, depth-tinted body colour, shore foam and sun glitter.
import * as THREE from 'three';
import { ATMO, ATMO_GLSL } from './atmosphere.js';
import { SHADOW_GLSL, SHADOW_UNIFORMS } from './shadow.js';

export class Water {
  constructor(terrain, normalTex, reflScale = 0.5) {
    this.reflScale = reflScale;
    this.rt = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType });
    this.virtualCam = new THREE.PerspectiveCamera();
    this.virtualCam.layers.disableAll();
    this.virtualCam.layers.enable(0); this.virtualCam.layers.enable(2); this.virtualCam.layers.enable(5);
    this.texMatrix = new THREE.Matrix4();
    normalTex.wrapS = normalTex.wrapT = THREE.RepeatWrapping;

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        ...ATMO, ...SHADOW_UNIFORMS,
        tReflect: { value: this.rt.texture }, tNormal: { value: normalTex },
        tHeight: { value: terrain.heightTex }, tBiome: { value: terrain.biomeTex },
        uTexMatrix: { value: this.texMatrix }, uMapSize: { value: terrain.S },
      },
      vertexShader: /* glsl */`
        varying vec3 vW;
        void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */`
        ${ATMO_GLSL}
        ${SHADOW_GLSL}
        uniform sampler2D tReflect, tNormal, tHeight, tBiome; uniform mat4 uTexMatrix; uniform float uMapSize;
        varying vec3 vW;
        vec3 nmap(vec2 uv) { return texture2D(tNormal, uv).xyz * 2.0 - 1.0; }
        void main() {
          float dist = length(vW - cameraPosition);
          vec2 p = vW.xz;
          float t = uTime;
          vec3 a = nmap(p / 61.0 + vec2(t * 0.011, t * 0.007));
          vec3 b = nmap(p / 19.0 + vec2(-t * 0.019, t * 0.013));
          vec3 c = nmap(p / 260.0 + vec2(-t * 0.003, -t * 0.005));
          vec3 d = nmap(p / 6.5 + vec2(t * 0.03, -t * 0.025));
          vec2 nxy = a.xy + b.xy * 0.7 + c.xy * 1.3 + d.xy * 0.35 * (1.0 - smoothstep(50.0, 400.0, dist));
          float flat_ = mix(3.2, 14.0, smoothstep(300.0, 9000.0, dist));
          vec3 n = normalize(vec3(nxy.x, flat_, nxy.y));

          vec3 V = normalize(cameraPosition - vW);
          float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
          fres = clamp(fres, 0.0, 1.0);

          vec4 rc = uTexMatrix * vec4(vW, 1.0);
          vec2 ruv = rc.xy / rc.w + n.xz * (0.045 / (1.0 + dist * 0.004));
          vec3 refl = texture2D(tReflect, ruv).rgb;

          vec2 huv = vW.xz / uMapSize + 0.5;
          bool inside = huv.x > 0.0 && huv.x < 1.0 && huv.y > 0.0 && huv.y < 1.0;
          float th = inside ? texture2D(tHeight, huv).r : -90.0;
          float depth = max(-th, 0.0);
          vec4 bio = inside ? texture2D(tBiome, huv) : vec4(1.0);
          float sh = bio.r * planeShadow(vW);

          vec3 shallow = vec3(0.05, 0.34, 0.30);
          vec3 deep = vec3(0.004, 0.035, 0.06);
          vec3 body = mix(shallow, deep, 1.0 - exp(-depth * 0.09));
          // river water picks up a little silt colour
          body = mix(body, vec3(0.06, 0.16, 0.10), (1.0 - bio.a) * 0.35);
          vec3 lit = body * (uSkyAmb * 0.7 + uSunColor * max(uSunDir.y, 0.05) * 0.6 * sh);
          // subsurface glow when looking toward the sun through wave crests
          lit += uFogSun * 0.04 * pow(max(dot(-V, uSunDir), 0.0), 4.0) * (1.0 - exp(-depth * 0.2));

          vec3 col = mix(lit, refl, fres);

          // sun glitter
          vec3 R = reflect(-V, n);
          float sd = max(dot(R, uSunDir), 0.0);
          col += uSunColor * (pow(sd, 900.0) * 55.0 + pow(sd, 90.0) * 1.2) * sh;

          // shore foam
          float fn = texture2D(tNormal, p / 9.0 + t * 0.02).r;
          float foamBand = smoothstep(1.4, 0.0, depth + (fn - 0.5) * 0.9);
          float lap = 0.5 + 0.5 * sin(depth * 5.0 - t * 1.6 + fn * 3.0);
          float foam = foamBand * (0.45 + 0.55 * lap) * (inside ? 1.0 : 0.0);
          col = mix(col, (uSkyAmb * 0.8 + uSunColor * 0.35 * sh) * 0.9, foam * 0.75);

          col = applyAtmo(col, vW);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(120000, 120000, 1, 1), this.material);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.frustumCulled = false;
  }

  setSize(w, h) { this.rt.setSize(Math.max(16, Math.round(w * this.reflScale)), Math.max(16, Math.round(h * this.reflScale))); }

  update(renderer, scene, camera) {
    const vc = this.virtualCam;
    const n = _n.set(0, 1, 0);
    const camPos = _c.setFromMatrixPosition(camera.matrixWorld);
    if (camPos.y <= 0.05) return;
    const view = _v.copy(camPos); view.y = -view.y;
    _rot.extractRotation(camera.matrixWorld);
    const look = _l.set(0, 0, -1).applyMatrix4(_rot).add(camPos);
    const target = _t.copy(look); target.y = -target.y;
    vc.position.copy(view);
    vc.up.set(0, 1, 0).applyMatrix4(_rot); vc.up.y = -vc.up.y;
    vc.lookAt(target);
    vc.far = camera.far; vc.near = camera.near;
    vc.updateMatrixWorld();
    vc.projectionMatrix.copy(camera.projectionMatrix);
    this.texMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.texMatrix.multiply(vc.projectionMatrix).multiply(vc.matrixWorldInverse);
    // oblique near-plane clipping at the water surface
    _plane.setFromNormalAndCoplanarPoint(n, _o.set(0, 0, 0)).applyMatrix4(vc.matrixWorldInverse);
    _clip.set(_plane.normal.x, _plane.normal.y, _plane.normal.z, _plane.constant);
    const pm = vc.projectionMatrix.elements;
    _q.x = (Math.sign(_clip.x) + pm[8]) / pm[0];
    _q.y = (Math.sign(_clip.y) + pm[9]) / pm[5];
    _q.z = -1.0; _q.w = (1.0 + pm[10]) / pm[14];
    _clip.multiplyScalar(2.0 / _clip.dot(_q));
    pm[2] = _clip.x; pm[6] = _clip.y; pm[10] = _clip.z + 1.0 - 0.003; pm[14] = _clip.w;

    this.mesh.visible = false;
    const prevRT = renderer.getRenderTarget();
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(scene, vc);
    renderer.setRenderTarget(prevRT);
    this.mesh.visible = true;
  }
}
const _n = new THREE.Vector3(), _c = new THREE.Vector3(), _v = new THREE.Vector3(), _l = new THREE.Vector3(), _t = new THREE.Vector3(), _o = new THREE.Vector3();
const _rot = new THREE.Matrix4(), _plane = new THREE.Plane(), _clip = new THREE.Vector4(), _q = new THREE.Vector4();
