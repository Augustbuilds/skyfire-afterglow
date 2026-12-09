// Chase / cockpit / wing cameras and an automatic cinematic director for recording.
import * as THREE from 'three';
import { makeNoise } from './noise.js';

const nz = makeNoise(42);
const SHOTS = ['flyby', 'side', 'front', 'low', 'orbit', 'high', 'wing', 'flyby'];

export class CameraRig {
  constructor(camera, terrain) {
    this.cam = camera; this.terrain = terrain;
    this.mode = 'chase'; // chase | cockpit | wing | cinema
    this.sq = new THREE.Quaternion();
    this.look = new THREE.Vector3();
    this.shake = 0; this.kick = 0;
    this.fov = 68;
    this.shot = null; this.shotT = 0; this.shotIdx = 0;
    this.t = 0;
    this.upS = new THREE.Vector3(0, 1, 0);
  }
  setMode(m) { this.mode = m; this.shot = null; this.snap = true; }
  cycle() { const order = ['chase', 'cockpit', 'wing', 'cinema']; this.setMode(order[(order.indexOf(this.mode) + 1) % order.length]); }
  nextShot() { this.shot = null; }

  update(dt, jet, realDt) {
    this.t += realDt;
    const cam = this.cam;
    const k = (r) => 1 - Math.exp(-dt * r);
    if (this.snap) { this.sq.copy(jet.quat); this.snap = false; }
    this.sq.slerp(jet.quat, k(5.5));
    const speedN = THREE.MathUtils.clamp((jet.speed - 172) / 160, -0.5, 1);
    let fov = 68 + speedN * 14 + this.kick * 10;
    cam.near = 0.6;

    if (this.mode === 'chase') {
      const back = 21 + speedN * 6, up = 5.2;
      _o.set(0, up, -back).applyQuaternion(this.sq);
      _p.copy(jet.pos).add(_o);
      cam.position.copy(_p);
      _l.set(0, 3.2, 40).applyQuaternion(this.sq).add(jet.pos);
      cam.up.set(0, 1, 0).lerp(_u.set(0, 1, 0).applyQuaternion(this.sq), 0.55).normalize();
      cam.lookAt(_l);
    } else if (this.mode === 'cockpit') {
      const c = jet.cfg.cockpit;
      cam.position.set(c[0], c[1], c[2]).applyMatrix4(jet.root.matrixWorld);
      cam.near = 0.2;
      _l.set(0, 0, 100).applyQuaternion(jet.quat).add(cam.position);
      cam.up.set(0, 1, 0).applyQuaternion(jet.quat);
      cam.lookAt(_l);
      fov = 74 + speedN * 8;
    } else if (this.mode === 'wing') {
      cam.position.set(jet.span * 0.8, 0.7, -2.2).applyMatrix4(jet.root.matrixWorld);
      _l.set(jet.span * 0.25, 0.4, 60).applyMatrix4(jet.root.matrixWorld);
      cam.up.set(0, 1, 0).applyQuaternion(jet.quat);
      cam.lookAt(_l);
      fov = 80;
    } else {
      fov = this.cinema(dt, jet, realDt);
    }

    // keep the camera above ground/water
    const g = this.terrain.surface(cam.position.x, cam.position.z) + 1.8;
    if (cam.position.y < g) cam.position.y = g;

    // shake
    const s = this.shake + jet.boostAmt * 0.06;
    if (s > 0.001 && this.mode !== 'cinema') {
      const tt = this.t * 22;
      cam.position.x += nz.n2(tt, 1.3) * s; cam.position.y += nz.n2(tt, 7.1) * s; cam.position.z += nz.n2(tt, 3.7) * s;
      cam.rotateZ(nz.n2(tt * 0.7, 9.9) * s * 0.012);
    }
    this.shake *= Math.exp(-realDt * 3.5);
    this.kick *= Math.exp(-realDt * 2.2);

    this.fov += (fov - this.fov) * k(4);
    cam.fov = this.fov;
    cam.updateProjectionMatrix();
  }

  cinema(dt, jet, realDt) {
    const cam = this.cam;
    if (!this.shot || this.shotT <= 0) this._newShot(jet);
    this.shotT -= realDt;
    const sh = this.shot;
    const k = (r) => 1 - Math.exp(-dt * r);
    switch (sh.type) {
      case 'flyby': {
        cam.position.copy(sh.p);
        this.look.lerp(jet.pos, k(9));
        cam.up.set(0, 1, 0);
        cam.lookAt(this.look);
        const d = cam.position.distanceTo(jet.pos);
        return THREE.MathUtils.clamp(10 + d * 0.06, 18, 55);
      }
      case 'side': case 'front': case 'low': case 'high': {
        _o.copy(sh.off).applyQuaternion(_yawQ(this.sq, sh.yawOnly));
        _p.copy(jet.pos).add(_o);
        cam.position.lerp(_p, sh.first ? 1 : k(6)); sh.first = false;
        _l.copy(sh.lookOff).applyQuaternion(this.sq).add(jet.pos);
        this.look.lerp(_l, k(10));
        cam.up.set(0, 1, 0);
        cam.lookAt(this.look);
        return sh.fov;
      }
      case 'orbit': {
        sh.a += realDt * 0.35;
        _o.set(Math.cos(sh.a) * sh.r, sh.h, Math.sin(sh.a) * sh.r);
        cam.position.copy(jet.pos).add(_o);
        cam.up.set(0, 1, 0);
        cam.lookAt(jet.pos);
        return 50;
      }
      case 'wing': {
        cam.position.set(-jet.span * 0.75, 1.2, -6).applyMatrix4(jet.root.matrixWorld);
        _l.set(-jet.span * 0.1, 0.0, 40).applyMatrix4(jet.root.matrixWorld);
        cam.up.set(0, 1, 0).applyQuaternion(jet.quat);
        cam.lookAt(_l);
        return 78;
      }
    }
    return 60;
  }

  _newShot(jet) {
    let type = SHOTS[this.shotIdx++ % SHOTS.length];
    const side = Math.random() < 0.5 ? -1 : 1;
    const sh = { type, first: true };
    if (type === 'flyby') {
      const lead = jet.speed * 2.6;
      sh.p = jet.pos.clone().addScaledVector(jet.fwd, lead).addScaledVector(jet.right, side * (22 + Math.random() * 25));
      const ground = this.terrain.surface(sh.p.x, sh.p.z);
      sh.p.y = Math.max(ground + 4, jet.pos.y - 6 + Math.random() * 14);
      this.shotT = 4.6;
      this.look.copy(jet.pos);
    } else if (type === 'side') { sh.off = new THREE.Vector3(side * 38, 4, 6); sh.lookOff = new THREE.Vector3(0, 0, 4); sh.fov = 34; sh.yawOnly = true; this.shotT = 5.5; }
    else if (type === 'front') { sh.off = new THREE.Vector3(side * 6, 3, 42); sh.lookOff = new THREE.Vector3(0, 0.5, 0); sh.fov = 46; sh.yawOnly = false; this.shotT = 5; }
    else if (type === 'low') { sh.off = new THREE.Vector3(side * 7, -2.5, -40); sh.lookOff = new THREE.Vector3(0, 1, 60); sh.fov = 88; sh.yawOnly = false; this.shotT = 5; }
    else if (type === 'high') { sh.off = new THREE.Vector3(side * 140, 70, -90); sh.lookOff = new THREE.Vector3(0, 0, 60); sh.fov = 42; sh.yawOnly = true; this.shotT = 6; }
    else if (type === 'orbit') { sh.a = Math.random() * 6.28; sh.r = 34; sh.h = 7; this.shotT = 6; }
    else if (type === 'wing') { this.shotT = 4.5; }
    if (sh.lookOff) this.look.copy(jet.pos);
    this.shot = sh;
  }
}
function _yawQ(q, yawOnly) {
  if (!yawOnly) return q;
  _f.set(0, 0, 1).applyQuaternion(q); _f.y = 0; _f.normalize();
  return _yq.setFromUnitVectors(_z.set(0, 0, 1), _f);
}
const _o = new THREE.Vector3(), _p = new THREE.Vector3(), _l = new THREE.Vector3(), _u = new THREE.Vector3(), _f = new THREE.Vector3(), _z = new THREE.Vector3();
const _yq = new THREE.Quaternion();
