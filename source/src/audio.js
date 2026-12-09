// Procedural WebAudio: jet engine, wind, afterburner roar, sonic boom, ring chimes (rising with combo),
// skim rumble, crash. No sample files.
export class Audio {
  constructor() { this.ctx = null; this.muted = false; this.vol = 0.8; }
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const C = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = C.createGain(); this.master.gain.value = this.vol;
    const comp = C.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp).connect(C.destination);

    // reverb for chimes
    this.verb = C.createConvolver();
    const len = C.sampleRate * 2.4, ir = C.createBuffer(2, len, C.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
    this.verb.buffer = ir;
    this.verbGain = C.createGain(); this.verbGain.gain.value = 0.35;
    this.verb.connect(this.verbGain).connect(this.master);

    const noise = C.createBuffer(1, C.sampleRate * 2, C.sampleRate);
    const nd = noise.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < nd.length; i++) { // pinkish noise
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; b2 = 0.57 * b2 + w * 1.0526;
      nd[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
    }
    this.noiseBuf = noise;
    const loopNoise = () => { const s = C.createBufferSource(); s.buffer = noise; s.loop = true; s.start(); return s; };

    // engine roar: filtered noise + low saw hum
    this.engNoise = loopNoise();
    this.engF = C.createBiquadFilter(); this.engF.type = 'lowpass'; this.engF.frequency.value = 600; this.engF.Q.value = 0.8;
    this.engG = C.createGain(); this.engG.gain.value = 0;
    this.engNoise.connect(this.engF).connect(this.engG).connect(this.master);
    this.hum = C.createOscillator(); this.hum.type = 'sawtooth'; this.hum.frequency.value = 70;
    this.hum2 = C.createOscillator(); this.hum2.type = 'sawtooth'; this.hum2.frequency.value = 70.7;
    this.humF = C.createBiquadFilter(); this.humF.type = 'lowpass'; this.humF.frequency.value = 260;
    this.humG = C.createGain(); this.humG.gain.value = 0;
    this.hum.connect(this.humF); this.hum2.connect(this.humF); this.humF.connect(this.humG).connect(this.master);
    this.hum.start(); this.hum2.start();
    // turbine whine
    this.whine = C.createOscillator(); this.whine.type = 'sine'; this.whine.frequency.value = 2400;
    this.whineG = C.createGain(); this.whineG.gain.value = 0;
    this.whine.connect(this.whineG).connect(this.master); this.whine.start();
    // wind
    this.wind = loopNoise();
    this.windF = C.createBiquadFilter(); this.windF.type = 'bandpass'; this.windF.frequency.value = 900; this.windF.Q.value = 0.6;
    this.windG = C.createGain(); this.windG.gain.value = 0;
    this.wind.connect(this.windF).connect(this.windG).connect(this.master);
    // skim rumble
    this.rum = loopNoise();
    this.rumF = C.createBiquadFilter(); this.rumF.type = 'lowpass'; this.rumF.frequency.value = 140;
    this.rumG = C.createGain(); this.rumG.gain.value = 0;
    this.rum.connect(this.rumF).connect(this.rumG).connect(this.master);
    // afterburner crackle
    this.ab = loopNoise();
    this.abF = C.createBiquadFilter(); this.abF.type = 'highpass'; this.abF.frequency.value = 300;
    this.abG = C.createGain(); this.abG.gain.value = 0;
    this.ab.connect(this.abF).connect(this.abG).connect(this.master);
  }
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.setTargetAtTime(m ? 0 : this.vol, this.ctx.currentTime, 0.05); }

  update(speed, boost, skim, active, slowmo) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, a = active ? 1 : 0.0;
    const s = Math.min(1.4, speed / 300);
    const pitch = slowmo ? 0.6 : 1;
    this.engF.frequency.setTargetAtTime((380 + 900 * s + 1600 * boost) * pitch, t, 0.1);
    this.engG.gain.setTargetAtTime((0.22 + 0.25 * boost) * a, t, 0.1);
    this.hum.frequency.setTargetAtTime((52 + 40 * s + 25 * boost) * pitch, t, 0.15);
    this.hum2.frequency.setTargetAtTime((52.6 + 40 * s + 25 * boost) * pitch, t, 0.15);
    this.humG.gain.setTargetAtTime((0.05 + 0.05 * boost) * a, t, 0.1);
    this.whine.frequency.setTargetAtTime((1900 + 900 * s + 500 * boost) * pitch, t, 0.2);
    this.whineG.gain.setTargetAtTime(0.012 * a, t, 0.2);
    this.windF.frequency.setTargetAtTime(500 + 1400 * s, t, 0.1);
    this.windG.gain.setTargetAtTime((0.05 + 0.25 * s * s) * a, t, 0.1);
    this.rumG.gain.setTargetAtTime(0.5 * skim * a, t, 0.08);
    this.abG.gain.setTargetAtTime(0.10 * boost * a, t, 0.08);
  }

  _env(node, gain, t0, a, d, peak) {
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + a);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + a + d);
  }

  // pentatonic chime; climbs with combo
  chime(combo, perfect) {
    if (!this.ctx) return;
    const C = this.ctx, t = C.currentTime;
    const scale = [0, 2, 4, 7, 9];
    const step = Math.min(combo, 24);
    const semi = scale[step % 5] + 12 * Math.floor(step / 5);
    const f = 523.25 * Math.pow(2, semi / 12);
    const notes = perfect ? [f, f * 1.5, f * 2] : [f, f * 2];
    notes.forEach((fr, i) => {
      const o = C.createOscillator(); o.type = i === 0 ? 'triangle' : 'sine'; o.frequency.value = fr;
      const g = C.createGain();
      this._env(o, g, t + i * 0.045, 0.006, 0.9 - i * 0.2, (i === 0 ? 0.22 : 0.1));
      o.connect(g); g.connect(this.master); g.connect(this.verb);
      o.start(t + i * 0.045); o.stop(t + 1.3);
    });
  }
  whoosh(strength = 1) {
    if (!this.ctx) return;
    const C = this.ctx, t = C.currentTime;
    const s = C.createBufferSource(); s.buffer = this.noiseBuf;
    const f = C.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.2;
    f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(2600, t + 0.25); f.frequency.exponentialRampToValueAtTime(300, t + 0.7);
    const g = C.createGain(); this._env(s, g, t, 0.05, 0.7, 0.55 * strength);
    s.connect(f).connect(g).connect(this.master); s.start(t); s.stop(t + 0.9);
  }
  boom() {
    if (!this.ctx) return;
    const C = this.ctx, t = C.currentTime;
    const o = C.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(32, t + 0.6);
    const g = C.createGain(); this._env(o, g, t, 0.01, 0.9, 0.9);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 1.1);
    const s = C.createBufferSource(); s.buffer = this.noiseBuf;
    const f = C.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
    const g2 = C.createGain(); this._env(s, g2, t, 0.005, 0.5, 0.8);
    s.connect(f).connect(g2).connect(this.master); s.connect(this.verb); s.start(t); s.stop(t + 0.7);
    this.whoosh(0.8);
  }
  crash() {
    if (!this.ctx) return;
    const C = this.ctx, t = C.currentTime;
    const s = C.createBufferSource(); s.buffer = this.noiseBuf;
    const f = C.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(2500, t); f.frequency.exponentialRampToValueAtTime(120, t + 2.2);
    const g = C.createGain(); this._env(s, g, t, 0.01, 2.6, 1.4);
    s.connect(f).connect(g).connect(this.master); s.connect(this.verb); s.start(t); s.stop(t + 3);
    const o = C.createOscillator(); o.frequency.setValueAtTime(60, t); o.frequency.exponentialRampToValueAtTime(25, t + 1.5);
    const g2 = C.createGain(); this._env(o, g2, t, 0.01, 1.6, 1.0);
    o.connect(g2).connect(this.master); o.start(t); o.stop(t + 2);
  }
  _noiseHit(type, freq, dur, peak) {
    const C = this.ctx, t = C.currentTime;
    const s = C.createBufferSource(); s.buffer = this.noiseBuf;
    s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = C.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = C.createGain(); this._env(s, g, t, 0.005, dur, peak);
    s.connect(f).connect(g).connect(this.master); s.start(t); s.stop(t + dur + 0.1);
  }
  scrape(k = 1) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (t - (this._scr || 0) < 0.09) return; this._scr = t;
    this._noiseHit('bandpass', 1800 + Math.random() * 1500, 0.12, 0.35 * k);
    this._noiseHit('lowpass', 160, 0.2, 0.5 * k);
  }
  splash() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (t - (this._spl || 0) < 0.15) return; this._spl = t;
    this._noiseHit('bandpass', 700 + Math.random() * 600, 0.5, 0.3);
  }
  warn() {
    if (!this.ctx) return;
    const C = this.ctx, t = C.currentTime;
    const o = C.createOscillator(); o.type = 'square'; o.frequency.value = 880;
    const g = C.createGain(); this._env(o, g, t, 0.005, 0.12, 0.07);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.2);
  }
  miss() {
    if (!this.ctx) return;
    const C = this.ctx, t = C.currentTime;
    const o = C.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(330, t); o.frequency.exponentialRampToValueAtTime(160, t + 0.35);
    const g = C.createGain(); this._env(o, g, t, 0.01, 0.4, 0.12);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.5);
  }
}
