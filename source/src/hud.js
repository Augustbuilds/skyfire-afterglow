// DOM HUD: score/multiplier, lap timer, gauges, boost, skim, ring marker, minimap, popups.
import * as THREE from 'three';

const $ = (id) => document.getElementById(id);
const fmtTime = (t) => { const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`; };

export class HUD {
  constructor() {
    this.el = $('hud');
    this.e = {};
    for (const id of ['score', 'mult', 'combo', 'lap', 'laptime', 'bestlap', 'ringc', 'hiscore', 'skim', 'spd', 'agl', 'boostfill', 'marker', 'mdist', 'arrow', 'reticle', 'popups', 'banner', 'tag', 'warn']) this.e[id] = $(id);
    this.last = {};
    this.mm = $('minimap'); this.mctx = this.mm.getContext('2d');
    this.bannerTimer = null;
  }
  show(v) { this.el.classList.toggle('hidden', !v); }
  set(id, v) { if (this.last[id] !== v) { this.last[id] = v; this.e[id].textContent = v; } }

  buildMinimap(world, course) {
    const B = world.B, H = world.heightTex, S = world.S;
    const c = document.createElement('canvas'); c.width = c.height = 360;
    const g = c.getContext('2d');
    const img = g.createImageData(360, 360);
    for (let y = 0; y < 360; y++) for (let x = 0; x < 360; x++) {
      const i = Math.floor((x / 360) * (B - 1)), j = Math.floor((y / 360) * (B - 1));
      const h = H[j * B + i];
      let r, gg, b, a = 255;
      if (h <= 0) { const d = Math.min(1, -h / 60); r = 20 - 10 * d; gg = 90 - 50 * d; b = 120 - 40 * d; a = 170; }
      else { const t = Math.min(1, h / 1200); r = 70 + 150 * t; gg = 110 + 100 * t; b = 60 + 150 * t; if (world.biome[(j * B + i) * 4 + 2] > 120) { r = 190; gg = 100; b = 60; } }
      const o = (y * 360 + x) * 4; img.data[o] = r; img.data[o + 1] = gg; img.data[o + 2] = b; img.data[o + 3] = a;
    }
    g.putImageData(img, 0, 0);
    g.strokeStyle = 'rgba(255,215,140,0.95)'; g.lineWidth = 3; g.beginPath();
    for (let k = 0; k <= course.M; k += 8) {
      const p = course.point(k);
      const x = (p.x / S + 0.5) * 360, y = (p.z / S + 0.5) * 360;
      k === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
    }
    g.closePath(); g.stroke();
    this.mmBg = c; this.S = S;
  }

  drawMinimap(jet, ring) {
    const g = this.mctx, S = this.S;
    g.clearRect(0, 0, 360, 360);
    g.save();
    g.beginPath(); g.arc(180, 180, 180, 0, Math.PI * 2); g.clip();
    // zoomed, plane-centred, heading-up
    const zoom = 2.2;
    const px = (jet.pos.x / S + 0.5) * 360, pz = (jet.pos.z / S + 0.5) * 360;
    const heading = Math.atan2(jet.fwd.x, jet.fwd.z);
    g.fillStyle = 'rgba(10,25,40,0.85)'; g.fillRect(0, 0, 360, 360);
    g.translate(180, 180); g.rotate(Math.PI + heading); g.scale(zoom, zoom); g.translate(-px, -pz);
    g.drawImage(this.mmBg, 0, 0);
    if (ring) {
      const rx = (ring.pos.x / S + 0.5) * 360, rz = (ring.pos.z / S + 0.5) * 360;
      g.fillStyle = '#fff3c8'; g.beginPath(); g.arc(rx, rz, 4 / zoom * 1.6, 0, Math.PI * 2); g.fill();
    }
    g.restore();
    // plane icon
    g.fillStyle = '#7fe7ff'; g.strokeStyle = '#003040'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(180, 162); g.lineTo(192, 194); g.lineTo(180, 187); g.lineTo(168, 194); g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 2; g.beginPath(); g.arc(180, 180, 178, 0, Math.PI * 2); g.stroke();
  }

  popup(text, cls = 'gold', size = 'med', dy = 0) {
    const d = document.createElement('div');
    d.className = `pop ${size} ${cls}`;
    d.textContent = text;
    d.style.top = `${dy}px`;
    this.e.popups.appendChild(d);
    setTimeout(() => d.remove(), 1300);
  }
  banner(html, ms = 1800) {
    const b = this.e.banner;
    b.innerHTML = html; b.classList.add('show');
    clearTimeout(this.bannerTimer);
    if (ms > 0) this.bannerTimer = setTimeout(() => b.classList.remove('show'), ms);
  }
  hideBanner() { this.e.banner.classList.remove('show'); }
  bumpScore() { const s = this.e.score; s.classList.remove('bump'); void s.offsetWidth; s.classList.add('bump'); }

  frame(st, jet, camera, ring, aimPoint) {
    this.set('score', Math.floor(st.score).toLocaleString());
    this.set('mult', `×${st.mult.toFixed(1)}`);
    this.set('combo', st.combo > 1 ? `${st.combo} COMBO` : '');
    this.set('lap', String(st.lap));
    this.set('laptime', fmtTime(st.lapTime));
    this.set('bestlap', st.bestLap ? fmtTime(st.bestLap) : '—');
    this.set('ringc', `${st.ringsLap} / ${st.ringTotal}`);
    this.set('hiscore', Math.floor(st.hiscore).toLocaleString());
    this.set('spd', String(Math.round(jet.speed * 3.6)));
    this.set('agl', String(Math.max(0, Math.round(st.agl))));
    this.set('tag', st.tag);
    if (st.inDanger) {
      const left = Math.max(0, 5 - st.dangerT);
      this.e.warn.classList.add('show');
      this.set('warn', `PULL UP!  ${left.toFixed(1)}`);
    } else this.e.warn.classList.remove('show');
    const bf = this.e.boostfill;
    bf.style.width = `${st.boost.toFixed(1)}%`;
    bf.classList.toggle('active', st.boosting);
    const sk = this.e.skim;
    if (st.skimLevel > 0) {
      sk.classList.remove('off');
      const t = st.danger ? `DANGER CLOSE ×${st.skimLevel + 1}` : `SKIMMING ×${st.skimLevel + 1}`;
      if (this.last.skimT !== t) { sk.innerHTML = t.replace(/×(\d)/, '<b>×$1</b>'); this.last.skimT = t; }
      sk.classList.toggle('danger', st.danger);
    } else sk.classList.add('off');

    // next-ring marker
    const W = innerWidth, Hh = innerHeight;
    if (ring && st.showRings) {
      _p.copy(ring.pos).project(camera);
      const behind = _p.z > 1;
      const onScreen = !behind && Math.abs(_p.x) < 0.95 && Math.abs(_p.y) < 0.9;
      const d = camera.position.distanceTo(ring.pos);
      if (onScreen) {
        this.e.marker.style.display = 'block'; this.e.arrow.style.display = 'none';
        this.e.marker.style.transform = `translate(${(_p.x * 0.5 + 0.5) * W}px, ${(-_p.y * 0.5 + 0.5) * Hh}px)`;
        this.set('mdist', d > 120 ? `${Math.round(d)} m` : '');
        this.e.marker.style.opacity = d < 60 ? '0' : '1';
      } else {
        this.e.marker.style.display = 'none'; this.e.arrow.style.display = 'block';
        let x = _p.x, y = _p.y;
        if (behind) { x = -x; y = -y; }
        const a = Math.atan2(-y, x);
        const r = Math.min(W, Hh) * 0.38;
        this.e.arrow.style.transform = `translate(${W / 2 + Math.cos(a) * r - 17}px, ${Hh / 2 + Math.sin(a) * r - 20}px) rotate(${a}rad)`;
      }
    } else { this.e.marker.style.display = 'none'; this.e.arrow.style.display = 'none'; }

    // mouse-aim reticle
    if (aimPoint) {
      _p.copy(aimPoint).project(camera);
      this.e.reticle.style.display = _p.z < 1 ? 'block' : 'none';
      this.e.reticle.style.left = `${(_p.x * 0.5 + 0.5) * W}px`; this.e.reticle.style.top = `${(-_p.y * 0.5 + 0.5) * Hh}px`;
    } else this.e.reticle.style.display = 'none';

    this.drawMinimap(jet, st.showRings ? ring : null);
  }
}
const _p = new THREE.Vector3();
