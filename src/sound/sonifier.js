import { rng } from '../state/params.js';

// Generative sound for the field, synthesised with the Web Audio API
// (no samples, no libraries).
//
// - A slow drone whose brightness follows the striation density.
// - Tape-loop voices: each repeats one note on its own period. The periods
//   are incommensurate, so the combined pattern keeps shifting without
//   ever quite repeating, the same idea as Eno's Music for Airports.
// - Touch notes: the angle of a tap around the polar centre picks the
//   scale degree, the distance picks the register.
//
// Every note calls onNote so the image can answer with a ring.

const MAJOR_PENTA = [0, 2, 4, 7, 9];
const MINOR_PENTA = [0, 3, 5, 7, 10];
const ROOTS = [55.0, 49.0, 65.41, 73.42, 43.65, 61.74]; // A1 G1 C2 D2 F1 B1
const BASE_PERIODS = [17.3, 21.1, 25.7, 29.3, 31.9, 37.1];

function impulse(ctx, seconds, decay) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

export class Sonifier {
  constructor({ onNote } = {}) {
    this.onNote = onNote || (() => {});
    this.ctx = null;
    this.on = false;
    this.volume = 0.7;
    this.scale = MAJOR_PENTA;
    this.root = ROOTS[0];
    this.fmRatio = 2;
    this.tempo = 1;
    this.voiceCount = 4;
    this.loops = [];
    this.lastTouch = 0;
    this.mic = null;
    this.level = 0;
    this.low = 0;
    this.lowAvg = 0;
    this.lastOnset = 0;
  }

  get supported() {
    return !!(window.AudioContext || window.webkitAudioContext);
  }

  build() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx({ latencyHint: 'playback' });
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 3;
    this.master.connect(comp).connect(ctx.destination);

    this.dry = ctx.createGain();
    this.dry.gain.value = 0.55;
    this.dry.connect(this.master);

    const reverb = ctx.createConvolver();
    reverb.buffer = impulse(ctx, 6, 2.4);
    this.send = ctx.createGain();
    this.send.gain.value = 0.75;
    this.send.connect(reverb).connect(this.master);

    // Drone: root, fifth, octave and a slightly sharp twelfth, each breathing
    // on its own slow LFO.
    this.droneFilter = ctx.createBiquadFilter();
    this.droneFilter.type = 'lowpass';
    this.droneFilter.frequency.value = 600;
    this.droneFilter.Q.value = 0.6;
    const droneOut = ctx.createGain();
    droneOut.gain.value = 0.16;
    this.droneFilter.connect(droneOut);
    droneOut.connect(this.dry);
    droneOut.connect(this.send);

    this.drone = [1, 1.5, 2, 3.01].map((ratio, i) => {
      const osc = ctx.createOscillator();
      osc.type = i % 2 ? 'triangle' : 'sine';
      osc.detune.value = (i - 1.5) * 4;
      const g = ctx.createGain();
      g.gain.value = 0.25 / (1 + i * 0.6);
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.021 + i * 0.013;
      const depth = ctx.createGain();
      depth.gain.value = g.gain.value * 0.8;
      lfo.connect(depth).connect(g.gain);
      osc.connect(g).connect(this.droneFilter);
      osc.start();
      lfo.start();
      return { osc, ratio };
    });
  }

  configure({ seed = 0, invert = 0 } = {}) {
    const r = rng(seed || 1);
    this.root = ROOTS[seed % ROOTS.length];
    this.scale = invert > 0.5 ? MINOR_PENTA : MAJOR_PENTA;
    this.loops = BASE_PERIODS.map((period, i) => ({
      period: period * (0.85 + r() * 0.3),
      degree: Math.floor(r() * this.scale.length),
      octave: 2 + Math.floor(r() * 2) + (i > 3 ? 1 : 0),
      pan: (r() * 2 - 1) * 0.7,
      next: 0,
      phase: r(),
    }));
    if (this.ctx) {
      const now = this.ctx.currentTime;
      for (const d of this.drone) d.osc.frequency.setTargetAtTime(this.root * d.ratio, now, 1.5);
      this.loops.forEach((l) => { l.next = now + 2 + l.phase * l.period * 0.5; });
    }
  }

  // Map visual parameters to sound. Called a few times per second.
  update(p, { energy = 0 } = {}) {
    this.tempo = Math.min(2, Math.max(0.4, p.speed || 0.4));
    this.fmRatio = 2 + p.chroma * 2.2;
    this.voiceCount = Math.max(3, Math.min(6, Math.round(p.cells / 2) + 2));
    const wantScale = p.invert > 0.5 ? MINOR_PENTA : MAJOR_PENTA;
    if (wantScale !== this.scale) this.scale = wantScale;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.droneFilter.frequency.setTargetAtTime(220 + p.stripes * 14 + energy * 900, now, 0.4);
    for (const d of this.drone) d.osc.detune.setTargetAtTime((d.ratio - 1.5) * (3 + p.warp * 14), now, 1);
  }

  async enable(params) {
    if (!this.supported) return false;
    if (!this.ctx) {
      this.build();
      this.configure(params);
    }
    await this.ctx.resume();
    this.on = true;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(this.master.gain.value, now);
    this.master.gain.linearRampToValueAtTime(this.volume, now + 3);
    clearInterval(this.timer);
    this.timer = setInterval(() => this.schedule(), 200);
    return true;
  }

  disable() {
    this.on = false;
    clearInterval(this.timer);
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(this.master.gain.value, now);
    this.master.gain.linearRampToValueAtTime(0, now + 1.2);
    setTimeout(() => { if (!this.on && !this.mic) this.ctx.suspend(); }, 1500);
  }

  setVolume(v) {
    this.volume = v;
    if (this.ctx && this.on) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.2);
  }

  freq(degreeIndex, octave) {
    const n = this.scale.length;
    const d = ((degreeIndex % n) + n) % n;
    const o = octave + Math.floor(degreeIndex / n);
    return this.root * Math.pow(2, o) * Math.pow(2, this.scale[d] / 12);
  }

  schedule() {
    if (!this.on || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.loops.slice(0, this.voiceCount).forEach((l, i) => {
      if (l.next < now) l.next = now + 0.1;
      while (l.next < now + 0.4) {
        const f = this.freq(l.degree, l.octave);
        this.bell(f, l.next, 0.11, l.pan);
        const delay = Math.max(0, (l.next - now) * 1000);
        setTimeout(() => this.onNote({ kind: 'loop', voice: i, pan: l.pan }), delay);
        l.next += l.period / this.tempo;
      }
    });
  }

  bell(freq, when, vel = 0.12, pan = 0) {
    const ctx = this.ctx;
    const dur = 4.5 + Math.random() * 2;
    const carrier = ctx.createOscillator();
    carrier.frequency.value = freq;
    const mod = ctx.createOscillator();
    mod.frequency.value = freq * this.fmRatio;
    const modGain = ctx.createGain();
    modGain.gain.setValueAtTime(freq * 1.4, when);
    modGain.gain.exponentialRampToValueAtTime(1, when + 2.2);
    mod.connect(modGain).connect(carrier.frequency);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, when);
    env.gain.exponentialRampToValueAtTime(vel, when + 0.02);
    env.gain.exponentialRampToValueAtTime(0.0001, when + dur);

    let out = env;
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      env.connect(p);
      out = p;
    }
    carrier.connect(env);
    out.connect(this.dry);
    out.connect(this.send);
    carrier.start(when);
    mod.start(when);
    carrier.stop(when + dur + 0.1);
    mod.stop(when + dur + 0.1);
  }

  // x, y in centred screen space (same space as the shader's polar centre).
  touch(x, y, strength = 1) {
    if (!this.on || !this.ctx) return false;
    const nowMs = performance.now();
    if (nowMs - this.lastTouch < 160) return false;
    this.lastTouch = nowMs;
    const angle = (Math.atan2(y, x) / (Math.PI * 2) + 1) % 1;
    const radius = Math.min(1, Math.hypot(x, y) * 1.6);
    const degree = Math.floor(angle * this.scale.length * 2);
    const octave = 3 - Math.round(radius);
    this.bell(this.freq(degree, octave), this.ctx.currentTime + 0.01, 0.08 + 0.1 * strength, x * 0.8);
    return true;
  }

  // ---- microphone -------------------------------------------------------

  async listen() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone input is not available.');
    if (!this.ctx) {
      this.build();
      this.configure({});
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    await this.ctx.resume();
    const src = this.ctx.createMediaStreamSource(stream);
    const analyser = this.ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.6;
    src.connect(analyser);
    this.mic = { stream, src, analyser, time: new Float32Array(analyser.fftSize), freq: new Uint8Array(analyser.frequencyBinCount) };
  }

  unlisten() {
    if (!this.mic) return;
    this.mic.stream.getTracks().forEach((t) => t.stop());
    this.mic.src.disconnect();
    this.mic = null;
    this.level = 0;
  }

  // Returns a smoothed level (0..1) and whether a low-frequency onset happened.
  analyse(dt) {
    if (!this.mic) {
      this.level += (0 - this.level) * Math.min(1, dt * 3);
      return { level: this.level, onset: false };
    }
    const { analyser, time, freq } = this.mic;
    analyser.getFloatTimeDomainData(time);
    let sum = 0;
    for (let i = 0; i < time.length; i++) sum += time[i] * time[i];
    const rms = Math.min(1, Math.sqrt(sum / time.length) * 4);
    const rate = rms > this.level ? 6 : 1.6; // fast attack, slow release
    this.level += (rms - this.level) * Math.min(1, dt * rate);

    analyser.getByteFrequencyData(freq);
    const binHz = this.ctx.sampleRate / analyser.fftSize;
    const top = Math.max(2, Math.floor(160 / binHz));
    let low = 0;
    for (let i = 1; i < top; i++) low += freq[i];
    low /= (top - 1) * 255;
    this.lowAvg += (low - this.lowAvg) * Math.min(1, dt * 1.5);
    const now = performance.now();
    // A 450 ms cooldown keeps visual pulses well under 3 per second.
    const onset = low > 0.25 && low > this.lowAvg * 1.45 && now - this.lastOnset > 450;
    if (onset) this.lastOnset = now;
    return { level: this.level, onset };
  }
}
