// Player jet: GLB airframe, arcade-but-weighty flight model, afterburners, vapor cone, wingtip vortices.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { withAtmosphere } from './atmosphere.js';
import { Ribbon } from './fx.js';

// Model space: +Z nose, +Y up, -X right wing (measured offsets for the CC-BY models)
export const AIRFRAMES = {
  f22: { name: 'F-22 Raptor', file: 'assets/models/f22.glb', nozzles: [[0.7, -1.15, -6.9], [-0.7, -1.15, -6.9]], nozzleR: 0.5, cockpit: [0, 1.25, 5.2] },
  f14: { name: 'F-14 Tomcat', file: 'assets/models/f14.glb', nozzles: [[1.5, -0.72, -8.75], [-1.5, -0.72, -8.75]], nozzleR: 0.6, cockpit: [0, 2.0, 5.4] },
  mig29: { name: 'MiG-29 Fulcrum', file: 'assets/models/mig29.glb', nozzles: [[0.85, -1.0, -7.9], [-0.85, -1.0, -7.9]], nozzleR: 0.46, cockpit: [0, 1.15, 3.9] },
};

export async function loadAirframe(key, renderer) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(AIRFRAMES[key].file);
  const root = gltf.scene;
  const aniso = renderer.capabilities.getMaxAnisotropy();
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  root.traverse((o) => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const out = mats.map((m) => {
      const glass = m.transparent || m.opacity < 0.99 || /glass|canopy|cabin_glass|kabina-faces_0|fuzel-faces_0|ils/i.test(m.name || '');
      let nm;
      if (glass) {
        nm = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color(0.12, 0.1, 0.06), metalness: 0.2, roughness: 0.14, transparent: true, opacity: 0.6,
          envMapIntensity: 2.0, clearcoat: 1, clearcoatRoughness: 0.12, depthWrite: false,
        });
      } else {
        nm = new THREE.MeshPhysicalMaterial({
          color: (m.color ? m.color.clone() : new THREE.Color(1, 1, 1)).multiplyScalar(0.62), map: m.map || null,
          roughness: 0.44, metalness: 0.5, envMapIntensity: 1.1, clearcoat: 0.15, clearcoatRoughness: 0.35,
          side: m.side,
        });
      }
      if (nm.map) { nm.map.anisotropy = aniso; }
      return withAtmosphere(nm);
    });
    o.material = Array.isArray(o.material) ? out : out[0];
    o.layers.enable(4);
  });
  root.userData.box = box;
  return root;
}

const FLAME_V = /* glsl */`
  varying float vA; varying vec3 vN; varying vec3 vV;
  void main() {
    vA = clamp(-position.z, 0.0, 1.0);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }`;
const FLAME_F = /* glsl */`
  uniform float uPower, uBoost, uTime; uniform float uSeed;
  varying float vA; varying vec3 vN; varying vec3 vV;
  void main() {
    float a = vA;
    float facing = abs(dot(normalize(vN), normalize(vV)));
    float core = pow(facing, 1.6);
    float flick = 0.85 + 0.15 * sin(uTime * 63.0 + uSeed) * sin(uTime * 41.0 + a * 9.0);
    float diamonds = mix(1.0, 0.55 + 0.45 * pow(0.5 + 0.5 * cos(a * 34.0 - uTime * 4.0), 3.0), uBoost * (1.0 - a));
    vec3 blue = vec3(0.45, 0.6, 1.4);
    vec3 hot = vec3(1.4, 1.0, 0.75);
    vec3 orange = vec3(1.3, 0.42, 0.08);
    vec3 col = mix(blue, hot, smoothstep(0.02, 0.18, a));
    col = mix(col, orange, smoothstep(0.25, 0.85, a));
    float alpha = pow(1.0 - a, 1.6) * core * diamonds * flick;
    gl_FragColor = vec4(col * alpha * uPower * (2.5 + 5.0 * uBoost), 1.0);
  }`;

function glowTexture() {
  const s = 64, c = document.createElement('canvas'); c.width = c.height = s;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grd.addColorStop(0, 'rgba(255,240,220,1)'); grd.addColorStop(0.25, 'rgba(255,170,90,0.55)'); grd.addColorStop(1, 'rgba(255,90,20,0)');
  g.fillStyle = grd; g.fillRect(0, 0, s, s);
  return new THREE.CanvasTexture(c);
}

export class Jet {
  constructor(model, key) {
    this.cfg = AIRFRAMES[key];
    this.root = new THREE.Group();
    this.model = model;
    this.root.add(model);
    const box = model.userData.box;
    this.span = Math.max(Math.abs(box.min.x), Math.abs(box.max.x));
    this.length = box.max.z - box.min.z;

    // afterburner flames
    this.flames = [];
    const glowTex = glowTexture();
    this.cfg.nozzles.forEach((n, i) => {
      const g = new THREE.CylinderGeometry(this.cfg.nozzleR * 0.95, this.cfg.nozzleR * 0.25, 1, 20, 12, true);
      g.rotateX(Math.PI / 2); g.translate(0, 0, -0.5);
      const mat = new THREE.ShaderMaterial({
        uniforms: { uPower: { value: 0 }, uBoost: { value: 0 }, uTime: { value: 0 }, uSeed: { value: i * 3.7 } },
        vertexShader: FLAME_V, fragmentShader: FLAME_F,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      });
      const m = new THREE.Mesh(g, mat);
      m.position.set(n[0], n[1], n[2]);
      m.renderOrder = 40;
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, color: new THREE.Color(2.2, 1.3, 0.8) }));
      glow.position.set(n[0], n[1], n[2] - 0.2);
      glow.renderOrder = 41;
      model.add(m); model.add(glow);
      this.flames.push({ mesh: m, glow, mat });
    });

    // vapor cone (sonic boom)
    const vg = new THREE.CylinderGeometry(this.span * 0.32, this.span * 0.95, this.length * 0.42, 48, 8, true);
    vg.rotateX(-Math.PI / 2);
    this.vaporMat = new THREE.ShaderMaterial({
      uniforms: { uAmt: { value: 0 }, uTime: { value: 0 } },
      vertexShader: /* glsl */`varying vec3 vP; varying vec3 vN; varying vec3 vV;
        void main(){ vP = position; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: /* glsl */`uniform float uAmt, uTime; varying vec3 vP; varying vec3 vN; varying vec3 vV;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
        void main(){
          float ang = atan(vP.x, vP.y);
          float n = h(floor(vec2(ang * 18.0, vP.z * 3.0 + uTime * 20.0)));
          float rim = 1.0 - abs(dot(normalize(vN), normalize(vV)));
          float z = vP.z / 8.0;
          float along = smoothstep(-0.55, -0.1, z) * (1.0 - smoothstep(0.15, 0.5, z));
          float streaks = pow(h(vec2(floor(ang * 40.0), 3.0)), 3.0);
          float a = uAmt * rim * rim * (0.3 + 0.7 * n * streaks) * along;
          gl_FragColor = vec4(vec3(1.0, 0.98, 0.95) * 1.3, a * 0.38);
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    this.vapor = new THREE.Mesh(vg, this.vaporMat);
    this.vapor.position.set(0, 0.2, -0.5);
    this.vapor.visible = false;
    this.vapor.renderOrder = 42;
    model.add(this.vapor);

    // wingtip vortex ribbons (added to scene by owner)
    this.ribbons = [new Ribbon(110, 1.3), new Ribbon(110, 1.3)];
    this.tipL = new THREE.Vector3(this.span * 0.97, 0, box.min.z * 0.35);
    this.tipR = new THREE.Vector3(-this.span * 0.97, 0, box.min.z * 0.35);

    // state
    this.pos = new THREE.Vector3();
    this.quat = new THREE.Quaternion();
    this.vel = new THREE.Vector3();
    this.speed = 175;
    this.g = 1;
    this.boostAmt = 0;   // smoothed 0..1
    this.vaporT = 0;
    this.rates = new THREE.Vector3(); // pitchUp, rollRight, yawRight (smoothed)
    this.alive = true;
    this.fwd = new THREE.Vector3(); this.up = new THREE.Vector3(); this.right = new THREE.Vector3();
    this.baseSpeed = 172; this.boostSpeed = 330; this.brakeSpeed = 105;
  }

  reset(pos, dir) {
    this.pos.copy(pos);
    const m = new THREE.Matrix4().lookAt(new THREE.Vector3(), dir.clone().negate(), new THREE.Vector3(0, 1, 0));
    this.quat.setFromRotationMatrix(m);
    this.speed = this.baseSpeed;
    this.vel.copy(dir).multiplyScalar(this.speed);
    this.rates.set(0, 0, 0);
    this.alive = true;
    this.boostAmt = 0;
    this.root.visible = true;
    for (const r of this.ribbons) r.clear();
    this._axes();
    this.sync();
  }

  _axes() {
    this.fwd.set(0, 0, 1).applyQuaternion(this.quat);
    this.up.set(0, 1, 0).applyQuaternion(this.quat);
    this.right.set(-1, 0, 0).applyQuaternion(this.quat);
  }

  bankRight() { return Math.atan2(-this.right.y, this.up.y); }

  // ctrl: {pitch, roll, turn, yaw, boost, brake, aim (Vector3 dir) | null}
  update(dt, ctrl) {
    this._axes();
    const PMAX = 1.75, RMAX = 3.6, YMAX = 0.55;
    let pitchUp = 0, rollRight = 0, yawRight = 0;
    const bank = this.bankRight();

    if (ctrl.aim) {
      _t.copy(ctrl.aim).applyQuaternion(_qi.copy(this.quat).invert()); // local: x left, y up, z fwd
      const ang = Math.acos(THREE.MathUtils.clamp(_t.z, -1, 1));
      const ep = Math.atan2(_t.y, Math.max(_t.z, 0.05));
      pitchUp = THREE.MathUtils.clamp(ep * 3.2, -1, 1) * PMAX;
      if (_t.z < 0) pitchUp = PMAX * (_t.y >= -0.2 ? 1 : -1);
      const aggr = THREE.MathUtils.smoothstep(ang, 0.03, 0.35);
      const rollToward = Math.atan2(-_t.x, Math.max(_t.y, -0.4 + Math.abs(_t.x) * 0));
      const err = THREE.MathUtils.lerp(-bank, rollToward, aggr);
      rollRight = THREE.MathUtils.clamp(err * 3.2, -1, 1) * RMAX;
      yawRight = THREE.MathUtils.clamp(-_t.x * 3, -1, 1) * YMAX;
      // manual roll override (barrel rolls) still works in aim mode
      if (ctrl.roll) rollRight = ctrl.roll * RMAX;
    } else {
      const turn = ctrl.turn || 0;
      if (ctrl.roll) rollRight = ctrl.roll * RMAX;
      else {
        const targetBank = turn * 1.2;
        let e = targetBank - bank;
        if (Math.abs(bank) > 2.2 && !turn) e = (bank > 0 ? Math.PI : -Math.PI) - bank; // finish a roll to upright
        rollRight = THREE.MathUtils.clamp(e * 3.0, -1, 1) * RMAX * (turn ? 1 : 0.55);
      }
      pitchUp = (ctrl.pitch || 0) * PMAX;
      // coordinated turn: pull while banked
      if (turn) pitchUp += Math.abs(turn) * PMAX * 0.62 * Math.min(1, Math.abs(Math.sin(bank)) * 1.6);
      yawRight = turn * YMAX * 0.6 + (ctrl.yaw || 0) * YMAX;
    }
    // response smoothing gives the airframe weight
    const k = 1 - Math.exp(-dt * 7);
    this.rates.x += (pitchUp - this.rates.x) * k;
    this.rates.y += (rollRight - this.rates.y) * (1 - Math.exp(-dt * 10));
    this.rates.z += (yawRight - this.rates.z) * k;

    _q.setFromAxisAngle(_ax.set(1, 0, 0), -this.rates.x * dt); this.quat.multiply(_q);
    _q.setFromAxisAngle(_ax.set(0, 0, 1), this.rates.y * dt); this.quat.multiply(_q);
    _q.setFromAxisAngle(_ax.set(0, 1, 0), -this.rates.z * dt); this.quat.multiply(_q);
    this.quat.normalize();
    this._axes();

    // speed
    let target = this.baseSpeed;
    if (ctrl.boost) target = this.boostSpeed;
    else if (ctrl.brake) target = this.brakeSpeed;
    const accel = ctrl.boost ? 0.9 : ctrl.brake ? 1.4 : 0.45;
    this.speed += (target - this.speed) * (1 - Math.exp(-dt * accel));
    this.speed -= 9.81 * this.fwd.y * dt * 1.1;
    this.speed = THREE.MathUtils.clamp(this.speed, 85, 420);
    this.boostAmt += ((ctrl.boost ? 1 : 0) - this.boostAmt) * (1 - Math.exp(-dt * 4));

    // velocity bleeds toward the nose (slight drift in hard turns)
    _v.copy(this.fwd).multiplyScalar(this.speed);
    this.vel.lerp(_v, 1 - Math.exp(-dt * 5.5));
    this.pos.addScaledVector(this.vel, dt);
    this.g = 1 + Math.abs(this.rates.x) * this.speed / 9.81 * 0.55;
    this.sync();
  }

  sync() {
    this.root.position.copy(this.pos);
    this.root.quaternion.copy(this.quat);
    this.root.updateMatrixWorld(true);
  }

  worldTip(left, out) { return out.copy(left ? this.tipL : this.tipR).applyMatrix4(this.root.matrixWorld); }

  updateFx(dt, time, camPos, humid) {
    const power = 0.55 + 0.45 * this.boostAmt;
    for (const f of this.flames) {
      f.mat.uniforms.uPower.value = power;
      f.mat.uniforms.uBoost.value = this.boostAmt;
      f.mat.uniforms.uTime.value = time;
      const len = (2.2 + 7.5 * this.boostAmt) * (0.95 + 0.05 * Math.sin(time * 50));
      f.mesh.scale.set(1, 1, len);
      const gs = this.cfg.nozzleR * (3.2 + 4.5 * this.boostAmt);
      f.glow.scale.set(gs, gs, 1);
      f.glow.material.opacity = 0.55 + 0.45 * this.boostAmt;
    }
    // vapor cone pulse
    if (this.vaporT > 0) {
      this.vaporT -= dt;
      const t = 1 - this.vaporT / 0.9;
      this.vapor.visible = true;
      this.vaporMat.uniforms.uAmt.value = Math.sin(Math.min(1, t) * Math.PI) * 1.0;
      this.vaporMat.uniforms.uTime.value = time;
      const s = 0.85 + t * 0.35;
      this.vapor.scale.set(s, s, 1 + t * 0.2);
    } else this.vapor.visible = false;

    // wingtip vortices: G-load, humidity (low over water/canyon), boost
    const a = THREE.MathUtils.clamp((this.g - 2.5) / 4, 0, 1) * 0.4 + humid * 0.1 + this.boostAmt * 0.08;
    for (let i = 0; i < 2; i++) {
      this.worldTip(i === 0, _v);
      if (this.alive) this.ribbons[i].add(_v, a, 0.12 + 0.08 * a);
      this.ribbons[i].update(dt, camPos);
    }
  }
  triggerVapor() { this.vaporT = 0.9; }
}
const _t = new THREE.Vector3(), _v = new THREE.Vector3(), _ax = new THREE.Vector3();
const _q = new THREE.Quaternion(), _qi = new THREE.Quaternion();
