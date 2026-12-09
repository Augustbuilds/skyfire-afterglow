// Orchestrates world, jet, scoring, effects, cameras, audio and rendering.
import * as THREE from 'three';
import { ATMO, applyTime, createSky, sunDirection, TIMES } from './atmosphere.js';
import { Terrain } from './terrain.js';
import { Water } from './water.js';
import { Forest } from './forest.js';
import { Clouds } from './clouds.js';
import { Course, RING_R } from './course.js';
import { Jet } from './plane.js';
import { CameraRig } from './camera.js';
import { Particles, Shockwaves } from './fx.js';
import { PlaneShadow } from './shadow.js';
import { Post } from './post.js';

const BOOST_DRAIN = 19, SKIM_AGL = 32, DANGER_AGL = 11;

export class Game {
  constructor({ renderer, quality, timeKey, input, audio, hud }) {
    this.renderer = renderer; this.q = quality; this.timeKey = timeKey;
    this.input = input; this.audio = audio; this.hud = hud;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.6, 60000);
    this.camera.layers.enableAll(); this.camera.layers.disable(2); this.camera.layers.disable(4);
    this.clock = 0;
    this.state = 'title';
    this.autopilot = false;
    this.showHud = true;
    this.slowmo = false;
    this.timeScale = 1;
    this.st = {
      score: 0, mult: 1, combo: 0, lap: 1, lapTime: 0, bestLap: Number(localStorage.getItem('ag_bestlap')) || 0,
      ringsLap: 0, ringTotal: 0, hiscore: Number(localStorage.getItem('ag_hiscore')) || 0, boost: 100, boosting: false,
      skimLevel: 0, danger: false, agl: 0, showRings: true, tag: '',
    };
    this.skimT = 0; this.skimOff = 0; this.lapRunning = false;
    this.prevPos = new THREE.Vector3();
    this.aimYaw = 0; this.aimPitch = 0; this.aimDir = new THREE.Vector3();
    this.courseHint = -1;
    this.crashT = 0;
    this.fx = { speed: 0, white: 0, flash: 0 };
    this.prevSpeed = 0;
    this.dangerT = 0; this.dangerOff = 9; this.dangerKind = 'terrain'; this.warnBeep = 0;
  }

  build(world, tex, model, planeKey) {
    const S = this.scene;
    applyTime(TIMES[this.timeKey]);
    this.renderer.toneMappingExposure = TIMES[this.timeKey].exposure;
    this.world = world;
    this.sky = createSky(); S.add(this.sky);
    this.terrain = new Terrain(world, tex);
    S.add(this.terrain.mesh); S.add(this.terrain.reflMesh);
    this.water = new Water(this.terrain, tex.water, this.q.refl);
    S.add(this.water.mesh);
    this.forest = new Forest(world, world.trees);
    this.forest.drawDist = this.q.treeDist;
    S.add(this.forest.group);
    this.clouds = new Clouds(this.q.clouds, 11);
    S.add(this.clouds.mesh);
    this.course = new Course(world, this.terrain);
    S.add(this.course.group);
    this.st.ringTotal = this.course.rings.length;

    // lights for the PBR jet
    this.sun = new THREE.DirectionalLight(0xffffff, 1.5);
    S.add(this.sun); S.add(this.sun.target);
    this.updateEnv();

    this.jet = new Jet(model, planeKey);
    S.add(this.jet.root);
    for (const r of this.jet.ribbons) S.add(r.mesh);

    this.pAlpha = new Particles(5000, false); S.add(this.pAlpha.points);
    this.pAdd = new Particles(3000, true); S.add(this.pAdd.points);
    this.shock = new Shockwaves(); S.add(this.shock.group);

    this.shadow = new PlaneShadow(1024);
    this.rig = new CameraRig(this.camera, this.terrain);
    this.post = new Post(this.renderer, S, this.camera, this.q);
    this.hud.buildMinimap(world, this.course);
    this.resize();
    this.spawnAt(0, 520);
    this.rig.setMode('cinema');
  }

  updateEnv() {
    const t = TIMES[this.timeKey];
    applyTime(t);
    this.sun.color.copy(ATMO.uSunColor.value);
    const pm = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    envScene.add(createSky(1000, true));
    if (this.envRT) this.envRT.dispose();
    this.envRT = pm.fromScene(envScene, 0, 1, 5000);
    this.scene.environment = this.envRT.texture;
    pm.dispose();
    this.renderer.toneMappingExposure = t.exposure;
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.post.setSize(w, h);
    const d = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.water.setSize(d.x, d.y);
    this.pAlpha.uniforms.uScale.value = this.pAdd.uniforms.uScale.value = d.y * 0.5 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
  }

  // place jet `back` metres before ring i, flying along the course
  spawnAt(i, back = 380) {
    const c = this.course;
    const ring = c.rings[((i % c.rings.length) + c.rings.length) % c.rings.length];
    const k = ring.k - Math.round(back / c.step);
    const p = c.pathPoint(k, new THREE.Vector3());
    const q = c.pathPoint(k + 6, new THREE.Vector3());
    const dir = q.sub(p).normalize();
    this.jet.reset(p, dir);
    this.prevPos.copy(p);
    c.setNext(ring.i);
    this.courseHint = ((k % c.M) + c.M) % c.M;
    this.aimReset();
    this.rig.snap = true;
    this.dangerT = 0; this.dangerOff = 9; this.sinceContact = 9;
    this.pAlpha.clear(); this.pAdd.clear();
  }

  newRun(fromRing = 0) {
    Object.assign(this.st, { score: 0, combo: 0, mult: 1, boost: 100, ringsLap: 0, lap: 1, lapTime: 0 });
    this.lapRunning = false;
    this.spawnAt(fromRing);
  }

  startPlay() {
    this.state = 'play';
    this.autopilot = false;
    this.rig.setMode('chase');
    this.newRun(0);
    this.hud.show(this.showHud);
    this.hud.banner('THE SERPENT RIVER<small>THREAD THE RINGS · FLY LOW FOR MULTIPLIERS</small>', 2600);
  }

  aimReset() {
    const f = this.jet.fwd;
    this.aimYaw = Math.atan2(f.x, f.z);
    this.aimPitch = Math.asin(THREE.MathUtils.clamp(f.y, -1, 1));
  }

  autopilotAim(out) {
    const c = this.course, jet = this.jet;
    this.courseHint = c.nearest(jet.pos, this.courseHint);
    const look = Math.round((jet.speed * 1.5) / c.step);
    const tgt = c.pathPoint(this.courseHint + look, _v1);
    // aim at the next ring when it is close and ahead
    const ring = c.rings[c.next];
    const toR = _v2.subVectors(ring.pos, jet.pos);
    if (toR.length() < jet.speed * 1.9 && toR.dot(ring.dir) < 0) tgt.copy(ring.pos);
    out.subVectors(tgt, jet.pos).normalize();
    // terrain look-ahead safety
    for (const s of [0.6, 1.2, 2.0]) {
      _v3.copy(jet.pos).addScaledVector(jet.fwd, jet.speed * s);
      const g = this.terrain.surface(_v3.x, _v3.z) + 22;
      if (_v3.y < g) out.y += (g - _v3.y) / (jet.speed * s) * 1.5;
    }
    return out.normalize();
  }

  // ------------------------------------------------------------------ frame
  tick(realDt) {
    realDt = Math.min(realDt, 1 / 20);
    const I = this.input;
    this.handleKeys();
    let target = this.slowmo ? 0.3 : 1;
    if (this.state === 'crashed' && this.crashT < 0.9) target = 0.3;
    this.timeScale += (target - this.timeScale) * (1 - Math.exp(-realDt * 6));
    const dt = this.state === 'paused' ? 0 : realDt * this.timeScale;
    this.clock += dt;
    ATMO.uTime.value = this.clock;

    const jet = this.jet;
    if (this.state === 'play' || this.state === 'title') {
      const raw = I.read();
      const ctrl = { pitch: raw.pitch, turn: raw.turn, roll: raw.roll, boost: false, brake: raw.brake, aim: null };
      const auto = this.state === 'title' || this.autopilot;
      if (auto) {
        ctrl.aim = this.autopilotAim(this.aimDir);
        ctrl.pitch = ctrl.turn = 0;
        if (this.state === 'title') ctrl.brake = false;
      } else if (I.mouseAim) {
        if (I.aimReset || raw.keysSteer) { this.aimReset(); I.aimReset = false; }
        this.aimYaw -= I.mdx * 0.0021; this.aimPitch = THREE.MathUtils.clamp(this.aimPitch - I.mdy * 0.0021, -1.35, 1.35);
        if (!raw.keysSteer) {
          ctrl.aim = this.aimDir.set(Math.sin(this.aimYaw) * Math.cos(this.aimPitch), Math.sin(this.aimPitch), Math.cos(this.aimYaw) * Math.cos(this.aimPitch));
        }
      }
      // boost
      if (auto) {
        if (this.st.boost > 75 && Math.random() < 0.01) this.autoBoost = true;
        if (this.st.boost < 22 || jet.fwd.y < -0.25) this.autoBoost = false;
      }
      const wantBoost = this.state === 'title' ? (Math.sin(this.clock * 0.35) > 0.55) : (raw.boost || (this.autopilot && this.autoBoost));
      const canBoost = this.st.boost > 0.5;
      this.st.boosting = wantBoost && canBoost;
      ctrl.boost = this.st.boosting;
      if (this.state === 'play') {
        if (this.st.boosting) this.st.boost = Math.max(0, this.st.boost - BOOST_DRAIN * dt);
        else this.st.boost = Math.min(100, this.st.boost + 2.5 * dt);
      }
      // flight
      this.prevPos.copy(jet.pos);
      if (dt > 0) jet.update(dt, ctrl);
      this.afterFlight(dt);
    } else if (this.state === 'crashed') {
      this.crashT += realDt;
      if (this.crashT > 2.8) this.respawn();
    }

    // cameras
    if (this.state === 'crashed') this.crashCam(realDt);
    else if (this.state !== 'paused') this.rig.update(dt, jet, realDt);

    // world updates
    const camPos = this.camera.position;
    this.forest.update(camPos);
    this.clouds.update(camPos);
    this.course.update(this.clock, this.st.showRings);
    const agl = jet.pos.y - this.terrain.surface(jet.pos.x, jet.pos.z);
    const humid = THREE.MathUtils.clamp(1 - agl / 60, 0, 1);
    jet.updateFx(dt, this.clock, camPos, humid);
    this.pAlpha.update(dt); this.pAdd.update(dt); this.shock.update(dt);

    // sun light follows the jet
    this.sun.position.copy(jet.pos).addScaledVector(ATMO.uSunDir.value, 500);
    this.sun.target.position.copy(jet.pos);

    // post fx
    const cd = this.clouds.density(camPos);
    this.fx.white += (cd * 0.85 - this.fx.white) * (1 - Math.exp(-realDt * 8));
    this.fx.speed += ((jet.boostAmt * 0.9 + Math.max(0, jet.speed - 250) / 200) * (this.state === 'play' ? 1 : 0.5) - this.fx.speed) * (1 - Math.exp(-realDt * 5));
    this.fx.flash *= Math.exp(-realDt * 5);
    this.post.grade.uniforms.uDanger.value = this.state === 'play' && this.st.inDanger ? Math.min(1, 0.35 + this.dangerT / 5) : 0;
    this.post.update(this.clock, ATMO.uSunDir.value, this.fx);

    // audio
    const skimA = this.state === 'play' && agl < SKIM_AGL ? (1 - agl / SKIM_AGL) : 0;
    this.audio.update(jet.speed, jet.boostAmt, skimA, this.state === 'play' || this.state === 'title', this.timeScale < 0.8);

    // hud
    if (this.state === 'play' || this.state === 'crashed') {
      if (this.lapRunning && this.state === 'play') this.st.lapTime += dt;
      this.st.agl = agl;
      this.st.tag = this.autopilot ? 'AUTOPILOT' : this.slowmo ? 'SLOW-MO' : '';
      const aimPoint = (this.input.mouseAim && !this.autopilot && this.state === 'play') ? _v4.copy(jet.pos).addScaledVector(this.aimDir, 600) : null;
      this.hud.frame(this.st, jet, this.camera, this.course.rings[this.course.next], aimPoint);
      if (this.st.inDanger && this.state === 'play') {
        this.warnBeep -= realDt;
        if (this.warnBeep <= 0) { this.audio.warn(); this.warnBeep = Math.max(0.18, 0.55 - this.dangerT * 0.08); }
      }
    }

    this.render();
    I.endFrame();
  }

  afterFlight(dt) {
    const jet = this.jet, st = this.st, play = this.state === 'play';
    const T = this.terrain;
    // sonic boom on breaking ~1000 km/h
    if (this.prevSpeed < 285 && jet.speed >= 285) this.sonicBoom();
    this.prevSpeed = jet.speed;

    // ----- contact physics: terrain & trees deflect the jet (5 s PULL UP countdown); water is rideable
    const L = jet.length * 0.42, W = jet.span * 0.85;
    const contactPts = () => [
      _c1.copy(jet.pos).addScaledVector(jet.fwd, L), _c2.copy(jet.pos).addScaledVector(jet.fwd, -L),
      _c3.copy(jet.pos).addScaledVector(jet.right, W), _c4.copy(jet.pos).addScaledVector(jet.right, -W),
      _c5.copy(jet.pos).addScaledVector(jet.up, -1.2),
    ];
    let landHit = false, waterHit = false;
    _n1.set(0, 0, 0);
    for (let it = 0; it < 4; it++) {
      let moved = false;
      for (const p of contactPts()) {
        const g = T.height(p.x, p.z);
        if (g >= -0.5) {
          const depth = g + 0.6 - p.y;
          if (depth > 0) { landHit = true; T.normal(p.x, p.z, _n2); _n1.add(_n2); jet.pos.addScaledVector(_n2, depth); moved = true; }
        } else {
          const depth = 0.9 - p.y;
          if (depth > 0) { waterHit = true; jet.pos.y += depth; moved = true; }
        }
      }
      if (!moved) break;
    }
    if (landHit || waterHit) {
      const n = landHit ? _n1.normalize() : _n2.set(0, 1, 0);
      const vn = jet.vel.dot(n);
      if (vn < 0) jet.vel.addScaledVector(n, -vn * (landHit ? 1.25 : 1.0));
      const fn = jet.fwd.dot(n);
      if (fn < 0) {
        _v1.copy(jet.fwd).addScaledVector(n, -fn * (landHit ? 1.3 : 1.05)).normalize();
        _q1.setFromUnitVectors(jet.fwd, _v1);
        jet.quat.premultiply(_q1).normalize();
      }
      jet.speed *= Math.exp(-dt * (landHit ? 0.9 : 0.25));
      jet.sync();
      if (dt > 0) this.contactFx(landHit, dt);
    }
    const probe = this.forest.probe(_c6.copy(jet.pos).addScaledVector(jet.up, -1.0));
    if (probe.hit) { jet.speed *= Math.exp(-dt * 0.6); if (dt > 0) this.leafFx(dt); }

    if (landHit || probe.hit) this.sinceContact = 0; else this.sinceContact = (this.sinceContact ?? 9) + dt;
    const inDanger = this.sinceContact < 0.6 && (play || this.state === 'title');
    if (inDanger) {
      this.dangerOff = 0;
      this.dangerT += dt;
      if (landHit || probe.hit) this.dangerKind = landHit ? 'terrain' : 'trees';
      this.rig.shake = Math.max(this.rig.shake, 0.45);
      if (this.state === 'title' && this.dangerT > 0.5) { this.spawnAt(this.course.next, 500); this.dangerT = 0; return; }
      if (this.dangerT > 5) { this.dangerT = 0; this.crash(this.dangerKind); return; }
    } else {
      this.dangerOff += dt;
      if (this.dangerOff > 1.0) this.dangerT = Math.max(0, this.dangerT - dt * 3);
    }
    if (waterHit && play) {
      this.st.score += jet.speed * dt * 0.25 * this.st.mult;
      this.st.boost = Math.min(100, this.st.boost + 10 * dt);
      if (!this._waterAnnounced) { this.hud.popup('WATER RUN!', 'cyan', 'med', 70); this._waterAnnounced = true; }
      this.waterT = 0.6;
    } else if ((this.waterT = Math.max(0, (this.waterT || 0) - dt)) === 0) this._waterAnnounced = false;
    this.st.dangerT = this.dangerT; this.st.inDanger = inDanger || (this.dangerT > 0 && this.dangerOff < 1.0);

    // map boundary: gentle nudge back toward the island
    const r = Math.hypot(jet.pos.x, jet.pos.z);
    if (r > 15000 || jet.pos.y > 4500) {
      if (play && !this._boundWarned) { this.hud.banner('TURN BACK<small>RETURN TO THE ISLAND</small>', 1600); this._boundWarned = true; }
      _v1.set(-jet.pos.x, 0, -jet.pos.z).normalize(); _v1.y = jet.pos.y > 4500 ? -0.4 : 0.05;
      const ctrl = { aim: _v1.normalize(), boost: false };
      jet.update(dt * 0.6, ctrl);
    } else this._boundWarned = false;

    const surf = T.surface(jet.pos.x, jet.pos.z);
    const agl = jet.pos.y - surf;
    const overWater = T.height(jet.pos.x, jet.pos.z) < 0;

    // ----- ground FX: rooster tail on water, dust over land
    if (agl < 26 && dt > 0) {
      const s = 1 - agl / 26;
      const n = Math.floor((overWater ? 9 : 4) * s + Math.random());
      for (let i = 0; i < n; i++) {
        const back = Math.random() * 14 + 4;
        const x = jet.pos.x - jet.fwd.x * back + (Math.random() - 0.5) * 6;
        const z = jet.pos.z - jet.fwd.z * back + (Math.random() - 0.5) * 6;
        const vx = jet.vel.x * 0.18 + (Math.random() - 0.5) * 10, vz = jet.vel.z * 0.18 + (Math.random() - 0.5) * 10;
        if (overWater) this.pAlpha.spawn(x, 0.4, z, vx, 9 + Math.random() * 16 * s, vz, 0.85, 0.9, 0.95, 0.55 * s, 2.2, 10 + 8 * s, 1.5 + Math.random() * 0.8, 1.4, 9.8);
        else this.pAlpha.spawn(x, surf + 0.5, z, vx * 0.6, 3 + Math.random() * 6, vz * 0.6, 0.52, 0.4, 0.28, 0.32 * s, 4, 22, 2.4, 0.9, 0.5);
      }
    }

    if (!play) return;

    // ----- rings
    const res = this.course.check(this.prevPos, jet.pos);
    if (res) {
      if (res.kind === 'miss') this.ringMiss(res.ring);
      else this.ringPass(res.ring, res.kind === 'perfect');
    }

    // ----- skim multiplier
    st.danger = false;
    if (agl < SKIM_AGL) {
      this.skimT += dt; this.skimOff = 0;
      st.skimLevel = Math.min(4, 1 + Math.floor(this.skimT / 1.6));
      st.danger = agl < DANGER_AGL;
      const lvl = st.skimLevel + (st.danger ? 1 : 0);
      st.score += jet.speed * dt * 0.12 * lvl * st.mult;
      st.boost = Math.min(100, st.boost + (st.danger ? 9 : 5) * dt);
      if (st.skimLevel >= 2 && !this._skimAnnounced) { this.hud.popup('SKIMMING!', 'cyan', 'sm', 40); this._skimAnnounced = true; }
    } else {
      this.skimOff += dt;
      if (this.skimOff > 0.7) { this.skimT = 0; st.skimLevel = 0; this._skimAnnounced = false; }
    }
    if (probe.near < 5 && probe.near > -1 && !this._treeCd) { st.score += 50 * st.mult; this.hud.popup('TREETOP! +' + Math.round(50 * st.mult), 'cyan', 'sm', 70); this._treeCd = 1.2; }
    if (this._treeCd) this._treeCd = Math.max(0, this._treeCd - dt);
    st.mult = Math.min(8, 1 + st.combo * 0.12);
    if (st.score > st.hiscore) { st.hiscore = st.score; }
  }

  contactFx(land, dt) {
    const jet = this.jet;
    const n = Math.floor((land ? 26 : 34) * dt * 60 * 0.25 + Math.random());
    for (let i = 0; i < n; i++) {
      const x = jet.pos.x + (Math.random() - 0.5) * jet.span, z = jet.pos.z + (Math.random() - 0.5) * jet.span;
      const y = land ? this.terrain.height(x, z) + 0.5 : 0.3;
      if (land) {
        this.pAdd.spawn(x, y, z, jet.vel.x * 0.5 + (Math.random() - 0.5) * 30, 6 + Math.random() * 20, jet.vel.z * 0.5 + (Math.random() - 0.5) * 30, 3, 1.8, 0.7, 1, 0.5, 0.15, 0.4 + Math.random() * 0.4, 1, 14);
        this.pAlpha.spawn(x, y, z, jet.vel.x * 0.15, 4 + Math.random() * 8, jet.vel.z * 0.15, 0.4, 0.32, 0.24, 0.6, 5, 26, 2.2, 1, 0.5);
      } else {
        this.pAlpha.spawn(x, y, z, jet.vel.x * 0.25 + (Math.random() - 0.5) * 18, 12 + Math.random() * 26, jet.vel.z * 0.25 + (Math.random() - 0.5) * 18, 0.88, 0.93, 0.98, 0.8, 3, 16, 1.6 + Math.random(), 1.2, 9.8);
      }
    }
    if (land) this.audio.scrape(); else this.audio.splash();
  }
  leafFx(dt) {
    const jet = this.jet;
    for (let i = 0; i < 3; i++) {
      const c = Math.random() < 0.5 ? [0.12, 0.25, 0.05] : [0.6, 0.3, 0.05];
      this.pAlpha.spawn(jet.pos.x + (Math.random() - 0.5) * 8, jet.pos.y - 1, jet.pos.z + (Math.random() - 0.5) * 8, jet.vel.x * 0.3 + (Math.random() - 0.5) * 12, Math.random() * 8, jet.vel.z * 0.3 + (Math.random() - 0.5) * 12, c[0], c[1], c[2], 0.9, 0.6, 0.9, 1.5, 1.5, 6);
    }
    this.audio.scrape(0.5);
  }

  ringPass(ring, perfect) {
    const st = this.st;
    st.combo++;
    st.mult = Math.min(8, 1 + st.combo * 0.12);
    const skim = 1 + (st.skimLevel ? st.skimLevel * 0.5 : 0);
    const pts = Math.round((perfect ? 250 : 100) * st.mult * skim);
    st.score += pts;
    st.boost = Math.min(100, st.boost + (perfect ? 26 : 16));
    this.hud.popup(`+${pts}`, 'gold', perfect ? 'big' : 'med');
    if (perfect) this.hud.popup('PERFECT', 'pink', 'sm', 46);
    if (st.combo > 0 && st.combo % 10 === 0) this.hud.popup(`${st.combo} RING STREAK!`, 'gold', 'med', -54);
    this.hud.bumpScore();
    this.audio.chime(st.combo, perfect);
    this.shock.spawn(ring.pos, ring.mesh.quaternion, new THREE.Color(1.0, 0.6, 0.2), RING_R, RING_R * 2.6, 0.7, perfect ? 3 : 1.8);
    for (let i = 0; i < 70; i++) {
      const a = Math.random() * Math.PI * 2;
      _v1.set(Math.cos(a) * RING_R, Math.sin(a) * RING_R, 0).applyQuaternion(ring.mesh.quaternion).add(ring.pos);
      _v2.set(Math.cos(a), Math.sin(a), 0).applyQuaternion(ring.mesh.quaternion).multiplyScalar(8 + Math.random() * 18);
      this.pAdd.spawn(_v1.x, _v1.y, _v1.z, _v2.x + this.jet.vel.x * 0.3, _v2.y + this.jet.vel.y * 0.3, _v2.z + this.jet.vel.z * 0.3, 3.0, 1.7, 0.6, 1, 1.2, 0.2, 0.9 + Math.random() * 0.6, 1.5, 6);
    }
    this.rig.kick = Math.max(this.rig.kick, perfect ? 0.5 : 0.25);
    this.advanceRing(ring);
  }
  ringMiss(ring) {
    const st = this.st;
    if (st.combo >= 3) this.hud.popup(`COMBO LOST (${st.combo})`, 'red', 'sm', 40);
    else this.hud.popup('MISSED', 'red', 'sm', 40);
    st.combo = 0; st.mult = 1;
    this.audio.miss();
    this.advanceRing(ring);
  }
  advanceRing(ring) {
    const st = this.st, n = this.course.rings.length;
    if (ring.i === 0) {
      if (this.lapRunning && st.ringsLap > n * 0.5) {
        const lt = st.lapTime;
        const best = !st.bestLap || lt < st.bestLap;
        if (best) { st.bestLap = lt; localStorage.setItem('ag_bestlap', String(lt)); }
        const m = Math.floor(lt / 60), s = (lt - m * 60).toFixed(2);
        this.hud.banner(`LAP ${st.lap} · ${m}:${s.padStart(5, '0')}<small>${best ? 'NEW BEST LAP!' : 'KEEP FLYING'}</small>`, 2600);
        st.lap++;
      }
      this.lapRunning = true; st.lapTime = 0; st.ringsLap = 0;
    }
    st.ringsLap++;
    this.course.setNext(ring.i + 1);
  }

  sonicBoom() {
    const jet = this.jet;
    jet.triggerVapor();
    this.audio.boom();
    this.rig.shake = Math.max(this.rig.shake, 0.6); this.rig.kick = 1;
    this.fx.flash = Math.max(this.fx.flash, 0.12);
    _q1.setFromUnitVectors(_v1.set(0, 0, 1), jet.fwd);
    this.shock.spawn(jet.pos, _q1, new THREE.Color(0.9, 0.95, 1.0), 6, 90, 0.9, 0.7);
    if (this.state === 'play') { this.hud.popup('SONIC BOOM', 'cyan', 'big', -40); this.st.score += 150 * this.st.mult; }
  }

  crash(kind) {
    const jet = this.jet, st = this.st;
    this.state = 'crashed'; this.crashT = 0;
    jet.alive = false; jet.root.visible = false;
    this.audio.crash();
    this.rig.shake = 2.2;
    this.fx.flash = 0.5;
    const p = jet.pos.clone();
    if (kind === 'water') p.y = 0.5;
    this.crashPos = p;
    this.crashCamPos = this.camera.position.clone();
    for (let i = 0; i < 110; i++) {
      const d = _v1.randomDirection(); d.y = Math.abs(d.y) * 0.8 + 0.1;
      const sp = 10 + Math.random() * 50;
      this.pAdd.spawn(p.x, p.y, p.z, d.x * sp + jet.vel.x * 0.25, d.y * sp, d.z * sp + jet.vel.z * 0.25, 3.5, 1.4, 0.35, 1, 6, 26 + Math.random() * 18, 0.7 + Math.random() * 0.9, 2.2, -2);
    }
    for (let i = 0; i < 90; i++) {
      const d = _v1.randomDirection(); d.y = Math.abs(d.y);
      const sp = 30 + Math.random() * 70;
      this.pAdd.spawn(p.x, p.y, p.z, d.x * sp, d.y * sp, d.z * sp, 3, 2, 0.8, 1, 0.9, 0.3, 1 + Math.random(), 0.8, 18);
    }
    for (let i = 0; i < 70; i++) {
      const d = _v1.randomDirection(); d.y = Math.abs(d.y) * 1.5;
      const sp = 6 + Math.random() * 22;
      const c = kind === 'water' ? 0.85 : 0.09 + Math.random() * 0.06;
      this.pAlpha.spawn(p.x, p.y, p.z, d.x * sp + jet.vel.x * 0.1, d.y * sp + 4, d.z * sp + jet.vel.z * 0.1, c, c, c * 1.02, kind === 'water' ? 0.7 : 0.8, 10, kind === 'water' ? 34 : 55, 3 + Math.random() * 2.5, 0.7, kind === 'water' ? 9.8 : -1.5);
    }
    _q1.setFromUnitVectors(_v1.set(0, 0, 1), _v2.set(0, 1, 0));
    this.shock.spawn(p.clone().setY(p.y + 1), _q1, new THREE.Color(1, 0.55, 0.2), 4, 120, 1.0, 1.5);
    const msg = kind === 'water' ? 'SPLASHED' : kind === 'trees' ? 'TREE STRIKE' : 'CRASHED';
    const best = st.score >= st.hiscore && st.score > 0;
    if (best) localStorage.setItem('ag_hiscore', String(Math.floor(st.hiscore)));
    this.hud.banner(`${msg}<small>${best ? 'NEW HIGH SCORE · ' : ''}RUN SCORE ${Math.floor(st.score).toLocaleString()}</small>`, 2600);
  }

  crashCam(dt) {
    const cam = this.camera;
    _v1.copy(this.crashCamPos).sub(this.crashPos).setY(0).normalize();
    _v2.copy(this.crashPos).addScaledVector(_v1, 70 + this.crashT * 20).setY(this.crashPos.y + 22 + this.crashT * 8);
    cam.position.lerp(_v2, 1 - Math.exp(-dt * 2));
    const g = this.terrain.surface(cam.position.x, cam.position.z) + 3;
    if (cam.position.y < g) cam.position.y = g;
    cam.up.set(0, 1, 0);
    cam.lookAt(this.crashPos);
  }

  respawn() {
    this.state = 'play';
    this.hud.hideBanner();
    this.newRun(this.course.next);
    this.st.score = 0;
    this.rig.setMode(this.rig.mode === 'cinema' ? 'cinema' : 'chase');
    this.hud.popup('GO!', 'gold', 'big');
  }

  handleKeys() {
    const I = this.input;
    if (this.state === 'title') return;
    if (I.hit('Escape') || I.hit('KeyP')) { this.togglePause(); return; }
    if (this.state === 'paused') return;
    if (I.hit('KeyC')) this.rig.cycle();
    if (I.hit('Digit1')) this.rig.setMode('chase');
    if (I.hit('Digit2')) this.rig.setMode('cockpit');
    if (I.hit('Digit3')) this.rig.setMode('wing');
    if (I.hit('Digit4') || I.hit('KeyV')) { if (this.rig.mode === 'cinema') this.rig.nextShot(); else this.rig.setMode('cinema'); }
    if (I.hit('KeyO')) { this.autopilot = !this.autopilot; this.hud.popup(this.autopilot ? 'AUTOPILOT ON' : 'AUTOPILOT OFF', 'cyan', 'sm', 60); }
    if (I.hit('KeyB')) this.slowmo = !this.slowmo;
    if (I.hit('KeyH')) { this.showHud = !this.showHud; this.hud.show(this.showHud); }
    if (I.hit('KeyM')) this.audio.setMuted(!this.audio.muted);
    if (I.hit('KeyG')) { this.st.showRings = !this.st.showRings; this.hud.popup(this.st.showRings ? 'RINGS ON' : 'FREE FLIGHT', 'cyan', 'sm', 60); }
    if (I.hit('KeyR') && this.state === 'play') this.newRun(0);
    if (I.hit('KeyI')) { I.invert = !I.invert; localStorage.setItem('ag_invert', I.invert ? '1' : '0'); this.hud.popup(I.invert ? 'PITCH INVERTED' : 'PITCH NORMAL', 'cyan', 'sm', 60); }
    if (I.hit('KeyF')) document.getElementById('fps').classList.toggle('hidden');
    if (I.hit('KeyT') && this.onTimeCycle) this.onTimeCycle();
  }

  togglePause() {
    if (this.state === 'paused') { this.state = this.pausedFrom; document.getElementById('pause').classList.add('hidden'); }
    else if (this.state === 'play' || this.state === 'crashed') {
      this.pausedFrom = this.state; this.state = 'paused';
      this.input.unlockPointer();
      document.getElementById('pause').classList.remove('hidden');
    }
  }

  render() {
    const jet = this.jet;
    this.shadow.update(this.renderer, this.scene, jet.pos, ATMO.uSunDir.value, jet.root.visible && this.state !== 'paused' || jet.root.visible);
    this.water.update(this.renderer, this.scene, this.camera);
    this.post.render();
  }
}
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
const _c1 = new THREE.Vector3(), _c2 = new THREE.Vector3(), _c3 = new THREE.Vector3(), _c4 = new THREE.Vector3(), _c5 = new THREE.Vector3(), _c6 = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _n1 = new THREE.Vector3(), _n2 = new THREE.Vector3();
