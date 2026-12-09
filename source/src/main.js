// Boot: settings, world generation (worker), asset loading, title screen, main loop.
import * as THREE from 'three';
import { TIMES, sunDirection } from './atmosphere.js';
import { AIRFRAMES, loadAirframe } from './plane.js';
import { Game } from './game.js';
import { Input } from './input.js';
import { Audio } from './audio.js';
import { HUD } from './hud.js';

const DPR = window.devicePixelRatio || 1;
const QUALITY = {
  low: { label: 'Low', N: 769, dpr: 1, refl: 0.33, trees: 0.45, treeDist: 3200, clouds: 45, smaa: false },
  medium: { label: 'Medium', N: 1025, dpr: 1, refl: 0.45, trees: 0.7, treeDist: 4200, clouds: 60, smaa: true },
  high: { label: 'High', N: 1537, dpr: Math.min(DPR, 1.5), refl: 0.5, trees: 1.0, treeDist: 5200, clouds: 75, smaa: true },
  ultra: { label: 'Ultra', N: 2049, dpr: Math.min(DPR, 2), refl: 0.6, trees: 1.35, treeDist: 6500, clouds: 95, smaa: true },
};

const url = new URLSearchParams(location.search);
const pick = (k, def, set) => { const v = url.get(k) || localStorage.getItem('ag_' + k) || def; return set[v] ? v : def; };
const settings = {
  q: pick('q', 'high', QUALITY),
  t: pick('t', 'golden', TIMES),
  jet: pick('jet', 'f22', AIRFRAMES),
  seed: Number(url.get('seed')) || 7,
};

const $ = (id) => document.getElementById(id);
const setLoad = (p, txt) => { $('loadbar').style.width = `${Math.round(p * 100)}%`; if (txt) $('loadtext').textContent = txt; };

function relaunch(extra = {}) {
  const u = new URLSearchParams();
  u.set('q', settings.q); u.set('t', settings.t); u.set('jet', settings.jet);
  for (const [k, v] of Object.entries(extra)) u.set(k, v);
  location.search = u.toString();
}

function buildChips(id, set, key, onPick) {
  const el = $(id);
  el.innerHTML = '';
  for (const [k, v] of Object.entries(set)) {
    const c = document.createElement('div');
    c.className = 'chip' + (settings[key] === k ? ' on' : '');
    c.textContent = v.label || v.name;
    c.onclick = () => { if (settings[key] === k) return; settings[key] = k; localStorage.setItem('ag_' + key, k); onPick(k); };
    el.appendChild(c);
  }
}

async function main() {
  const canvas = $('gl');
  const q = { ...QUALITY[settings.q] };
  if (url.get('smaa') !== null) q.smaa = url.get('smaa') === '1';
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
  renderer.setPixelRatio(q.dpr);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setSize(innerWidth, innerHeight, false);

  // world generation in a worker
  const sun = sunDirection(TIMES[settings.t]);
  const worldP = new Promise((resolve, reject) => {
    const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    w.onmessage = (e) => {
      if (e.data.type === 'progress') setLoad(e.data.p * 0.8, e.data.p < 0.6 ? 'Raising mountains…' : e.data.p < 0.86 ? 'Painting the light…' : 'Growing forests…');
      else { resolve(e.data.world); w.terminate(); }
    };
    w.onerror = reject;
    w.postMessage({ N: q.N, seed: settings.seed, sun: [sun.x, sun.y, sun.z], treeDensity: q.trees });
  });

  const tl = new THREE.TextureLoader();
  const aniso = renderer.capabilities.getMaxAnisotropy();
  const loadTex = (f, srgb) => tl.loadAsync(f).then((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    return t;
  });
  const [world, rock, rockN, grass, water, model] = await Promise.all([
    worldP,
    loadTex('assets/tex/rock_color.jpg', true), loadTex('assets/tex/rock_normal.jpg', false),
    loadTex('assets/tex/grass_color.jpg', true), loadTex('assets/tex/waternormals.jpg', false),
    loadAirframe(settings.jet, renderer),
  ]);
  setLoad(0.85, 'Fuelling the jet…');
  await new Promise((r) => setTimeout(r, 30));

  const input = new Input(canvas);
  const audio = new Audio();
  const hud = new HUD();
  const game = new Game({ renderer, quality: q, timeKey: settings.t, input, audio, hud });
  game.build(world, { rock, rockN, grass, water }, model, settings.jet);
  window.__game = game;
  setLoad(0.95, 'Warming up shaders…');
  await new Promise((r) => setTimeout(r, 30));
  try { renderer.compile(game.scene, game.camera); } catch (e) { console.warn(e); }

  game.onTimeCycle = () => {
    const keys = Object.keys(TIMES);
    settings.t = keys[(keys.indexOf(settings.t) + 1) % keys.length];
    localStorage.setItem('ag_t', settings.t);
    relaunch({ play: 1 });
  };

  addEventListener('resize', () => game.resize());

  // title UI
  buildChips('opt-time', TIMES, 't', () => relaunch());
  buildChips('opt-jet', AIRFRAMES, 'jet', () => relaunch());
  buildChips('opt-q', QUALITY, 'q', () => relaunch());
  const start = () => {
    if (game.state !== 'title') return;
    audio.start();
    $('title').classList.add('hidden');
    game.startPlay();
    if (url.get('auto') === '1') game.autopilot = true;
    if (url.get('cam')) game.rig.setMode(url.get('cam'));
    if (url.get('hud') === '0') { game.showHud = false; hud.show(false); }
  };
  $('btn-fly').onclick = start;
  addEventListener('keydown', (e) => { if (e.code === 'Enter' && game.state === 'title') start(); });
  canvas.addEventListener('click', () => { audio.start(); if (game.state === 'play') input.lockPointer(); });

  // pause UI
  $('btn-resume').onclick = () => game.togglePause();
  $('btn-restart').onclick = () => { game.togglePause(); game.newRun(0); };
  $('btn-menu').onclick = () => relaunch();
  const inv = $('chk-invert'); inv.checked = input.invert;
  inv.onchange = () => { input.invert = inv.checked; localStorage.setItem('ag_invert', inv.checked ? '1' : '0'); };
  const vol = $('vol'); vol.value = audio.vol;
  vol.oninput = () => { audio.vol = Number(vol.value); audio.setMuted(audio.muted); };

  $('loading').classList.add('hidden');
  if (url.get('play') === '1') { $('title').classList.add('hidden'); start(); }
  else $('title').classList.remove('hidden');

  // loop
  let last = performance.now(), fpsAcc = 0, fpsN = 0;
  const fpsEl = $('fps');
  const loop = (now) => {
    const dt = (now - last) / 1000; last = now;
    game.tick(dt);
    fpsAcc += dt; fpsN++;
    if (fpsAcc > 0.5) { fpsEl.textContent = `${Math.round(fpsN / fpsAcc)} fps`; fpsAcc = 0; fpsN = 0; }
    requestAnimationFrame(loop);
  };
  if (url.get('manual') !== '1') requestAnimationFrame(loop);
}

main().catch((e) => {
  console.error(e);
  $('loadtext').textContent = 'Error: ' + e.message;
});
