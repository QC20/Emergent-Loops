/***********************
Emergent Loops
Created by Jonas Kjeldmand Jensen, February 2026.

Simplex noise read through polar and cartesian space at once, folded into
striations that pulse and evolve through time. This file wires together the
renderer, the parameter store, input, sound, capture and interface.
***********************/

import { Renderer } from './engine/renderer.js';
import { Store } from './state/store.js';
import {
  CONTINUOUS, PALETTES, PRESETS, SCHEMA, defaults, fromHash, toHash, presetParams, reroll, mutate, seedOffsets,
} from './state/params.js';
import { Input } from './interaction/input.js';
import { CameraPresence } from './interaction/camera.js';
import { Midi } from './interaction/midi.js';
import { Link, parseWall, loopDiff } from './sync/link.js';
import { Sonifier } from './sound/sonifier.js';
import { Interface } from './ui/interface.js';
import { LoopRecorder, canvasToBlob, download, stamp, thumbnail } from './capture/capture.js';
import { decodeChannel, traceContours, prepare, toSVG } from './capture/plot.js';

const BASE_RATE = 0.05;        // time units per second at tempo 1 (as in the original)
const IDLE_GHOST = 12;         // seconds before the autopilot ghost appears
const IDLE_DRIFT = 40;         // seconds before the composition starts drifting
const DRIFT_EVERY = 45;

const query = new URLSearchParams(location.search);
const flags = {
  kiosk: query.has('kiosk'),
  embed: query.has('embed'),
  quality: query.has('q') ? Number(query.get('q')) : null,
  paused: query.has('paused'),
  camera: query.has('camera'),
};
// Several windows can tile one field: ?wall=3x1&tile=0, ?wall=3x1&tile=1, ...
const wall = parseWall(query.get('wall'), query.get('tile'));
const syncName = query.get('sync') || (query.has('wall') ? 'wall' : null);
const TAU = Math.PI * 2;
// A shared link can pin an exact moment in time with #...&t=
const startTime = Number(new URLSearchParams(location.hash.slice(1)).get('t')) || 0;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const canvas = document.getElementById('stage');

let renderer;
try {
  renderer = new Renderer(canvas);
} catch (err) {
  console.error(err);
  document.documentElement.classList.add('no-webgl');
  document.getElementById('fallback').hidden = false;
  throw err;
}

// ------------------------------------------------------------------ state

const initial = { ...defaults(), ...(reducedMotion ? { speed: 0.35, autopilot: 0 } : {}), ...fromHash(location.hash) };
if (flags.kiosk) initial.autopilot = 1;
const store = new Store(initial);

// "display" holds the values actually rendered; it eases toward the store.
const display = { ...store.p };
const pal = { from: PALETTES[store.p.palette], mix: 1, cur: clonePal(PALETTES[store.p.palette]) };
let morphRate = 12;
let seedState = { current: store.p.seed, pending: null, veil: 0 };

function clonePal(p) {
  return { a: [...p.a], b: [...p.b], c: [...p.c], d: [...p.d] };
}

const clock = { t: startTime, playing: !flags.paused && !(reducedMotion && flags.embed), frame: 0 };
const rings = [];
const tilt = { x: 0, y: 0 };
let level = 0;
let lastDrift = 0;
let recording = null;
let midiBend = 0;
let midiLearning = false;
let perf = { avg: 16, scale: flags.quality ?? 1, lastChange: 0 };

store.on((p, { source, changed }) => {
  morphRate = { ui: 14, midi: 16, undo: 6, hash: 6, sync: 6, preset: 2.2, reroll: 1.6, mutate: 2.2, drift: 0.12, restore: 3 }[source] ?? 6;
  if (link && source !== 'sync') link.params(toHash(p));
  if (midiLearning && source === 'ui' && changed.length === 1 && CONTINUOUS.includes(changed[0]) && midi.learnKey !== changed[0]) {
    midi.learnKey = changed[0];
    ui.toast(`Now move a MIDI control for ${SCHEMA[changed[0]].label}`);
  }
  if (changed.includes('seed')) seedState.pending = p.seed;
  if (changed.includes('seed') || changed.includes('invert')) sound.configure(p);
  if (changed.includes('loop')) clock.t = wrapLoop(clock.t);
  if (source !== 'drift') lastDrift = performance.now();
});

// ------------------------------------------------------------------ sound

const sound = new Sonifier({
  onNote: ({ pan }) => {
    // Loop voices strike from the polar centre, nudged towards their pan.
    addRing(tilt.x * display.zoom + pan * 0.05, tilt.y * display.zoom, 0.9);
  },
});

function addRing(x, y, strength = 1, share = true) {
  if (recording) return;
  if (share && link) link.ring(x, y, strength);
  rings.push({ x, y, radius: 0, strength: strength * (reducedMotion ? 0.5 : 1) });
  while (rings.length > 4) rings.shift();
}

// ------------------------------------------------------------------ input

const input = new Input(canvas, {
  onTap: (x, y) => {
    const c = toCentred(x, y);
    if (sound.on) {
      sound.touch(c.x, c.y, 1);
      addRing(c.x, c.y, 1);
    }
  },
});

// Normalised screen position (y up) to the field's centred coordinates,
// taken across the whole wall when several screens are tiled.
function toCentred(x, y) {
  const w = canvas.clientWidth * wall.cols;
  const h = canvas.clientHeight * wall.rows;
  const gx = (wall.col + x) / wall.cols;
  const gy = (wall.row + y) / wall.rows;
  const m = Math.min(w, h);
  return { x: ((gx - 0.5) * w) / m, y: ((gy - 0.5) * h) / m };
}

// ------------------------------------------------------------------ camera, MIDI, sync

const camera = new CameraPresence();

const midi = new Midi((e) => {
  if (e.type === 'cc' && e.key) {
    const s = SCHEMA[e.key];
    store.set({ [e.key]: s.min + (s.max - s.min) * e.value }, { source: 'midi', coalesce: true });
  } else if (e.type === 'cc' && e.cc === 7) {
    sound.setVolume(e.value);
  } else if (e.type === 'note') {
    // Pitch class picks the angle, register the distance from the centre.
    const angle = ((e.note % 12) / 12) * TAU;
    const radius = 0.1 + (Math.min(Math.max(e.note - 36, 0), 48) / 48) * 0.4;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (sound.on) sound.touch(x, y, e.velocity);
    addRing(x, y, 0.4 + e.velocity * 0.8);
  } else if (e.type === 'bend') {
    midiBend = Math.abs(e.value) > 0.02 ? e.value : 0;
  } else if (e.type === 'program') {
    actions.preset(e.program % PRESETS.length);
  } else if (e.type === 'learned') {
    midiLearning = false;
    ui.toast(`CC ${e.cc} → ${SCHEMA[e.key].label}`);
  }
});

const link = syncName ? new Link(syncName, {
  onHello: () => {
    link.params(toHash(store.p));
    link.time(clock.t, clock.playing);
  },
  onParams: (hash) => store.set({ ...defaults(), ...fromHash(hash) }, { source: 'sync', record: false }),
  onRing: (m) => addRing(m.x, m.y, m.strength, false),
  onTime: (m) => {
    clock.t = wrapLoop(m.t);
    if (clock.playing !== m.playing) {
      clock.playing = m.playing;
      ui.syncToggles();
    }
  },
  // Followers ease towards the leader's clock and snap when far off.
  onClock: (m) => {
    if (link.isLeader || recording) return;
    const d = loopDiff(m.t, clock.t, loopUnits());
    clock.t = wrapLoop(Math.abs(d) > 0.02 ? m.t : clock.t + d * 0.25);
    if (clock.playing !== m.playing) {
      clock.playing = m.playing;
      ui.syncToggles();
    }
  },
}) : null;

function shareTime() {
  if (link) link.time(clock.t, clock.playing);
}

// ------------------------------------------------------------------ actions

const actions = {
  set: (patch, opts) => store.set(patch, opts),
  isPlaying: () => clock.playing,
  togglePlay() {
    clock.playing = !clock.playing;
    shareTime();
    ui.syncToggles();
    ui.toast(clock.playing ? 'Playing' : 'Paused · scroll to move through time');
  },
  scrub(d) {
    clock.t = wrapLoop(clock.t + d);
    shareTime();
  },
  soundOn: () => sound.on,
  async toggleSound() {
    if (sound.on) {
      sound.disable();
      ui.toast('Sound off');
    } else if (await sound.enable(store.p)) {
      sound.update(display);
      ui.toast('Sound on · click the field to strike a ring');
    } else {
      ui.toast('Web Audio is not available here');
    }
    ui.syncToggles();
  },
  setVolume: (v) => sound.setVolume(v),
  listening: () => !!sound.mic,
  async toggleListen() {
    try {
      if (sound.mic) {
        sound.unlisten();
        ui.toast('Microphone off');
      } else {
        await sound.listen();
        ui.toast('Listening · the field follows the room');
      }
    } catch (err) {
      ui.toast(err.message || 'Microphone unavailable');
    }
    ui.syncToggles();
  },
  tiltOn: () => input.tilt.enabled,
  async toggleTilt() {
    try {
      if (input.tilt.enabled) input.disableTilt();
      else await input.enableTilt();
    } catch (err) {
      ui.toast(err.message);
    }
    ui.syncToggles();
  },
  cameraOn: () => camera.on,
  async toggleCamera() {
    try {
      if (camera.on) {
        camera.disable();
        ui.toast('Camera off');
      } else {
        await camera.enable();
        ui.toast('Camera on · only motion is used, nothing is stored or sent');
      }
    } catch (err) {
      ui.toast(err.name === 'NotAllowedError' ? 'Camera permission was declined' : (err.message || 'Camera unavailable'));
    }
    ui.syncToggles();
  },
  midiSupported: () => Midi.supported(),
  midiOn: () => midi.on,
  async toggleMidi() {
    try {
      if (midi.on) {
        midi.disable();
        midiLearning = false;
        ui.toast('MIDI off');
      } else {
        await midi.enable();
        const names = midi.devices;
        ui.toast(names.length ? `MIDI · ${names.join(', ')}` : 'MIDI on · no devices connected yet');
      }
    } catch (err) {
      ui.toast(err.message || 'MIDI unavailable');
    }
    ui.syncToggles();
  },
  async midiLearn() {
    if (!midi.on) await actions.toggleMidi();
    if (!midi.on) return;
    midiLearning = true;
    midi.learnKey = null;
    ui.toast('MIDI learn · move a slider, then a knob or fader');
  },
  midiReset() {
    midi.resetMap();
    ui.toast('MIDI mapping reset');
  },
  syncInfo() {
    if (!link) return null;
    const where = wall.cols * wall.rows > 1 ? `Wall ${wall.cols}×${wall.rows} · tile ${wall.index + 1}` : 'Linked';
    return `${where} · ${link.peerCount} other window${link.peerCount === 1 ? '' : 's'}${link.isLeader ? ' · leading' : ''}`;
  },
  savePlot() { pendingPlot = true; },
  reroll() {
    store.set(reroll(store.p), { source: 'reroll' });
    ui.toast(`Seed ${store.p.seed}`);
  },
  mutate() { store.set(mutate(store.p), { source: 'mutate' }); },
  undo() { if (!store.undo()) ui.toast('Nothing to undo'); },
  preset(i) {
    const p = presetParams(i, store.p);
    if (!p) return;
    store.set(p, { source: 'preset' });
    ui.toast(`${i + 1} · ${PRESETS[i].name}`);
  },
  restore(hash) { store.set({ ...defaults(), ...fromHash(hash), autopilot: store.p.autopilot }, { source: 'restore' }); },
  canRecord: () => LoopRecorder.supported(canvas),
  savePNG(mult) { pendingShot = { mult }; },
  keep() { pendingThumb = true; },
  async share() {
    // When paused, the link also pins the exact moment.
    const url = store.shareURL(clock.playing ? null : clock.t);
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ title: 'Emergent Loops', url });
      } else {
        await navigator.clipboard.writeText(url);
        ui.toast('Link copied');
      }
    } catch {
      ui.toast('Could not copy the link');
    }
  },
  record() { recording ? stopRecording(true) : startRecording(); },
  fullscreen() {
    const d = document;
    if (d.fullscreenElement || d.webkitFullscreenElement) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
    else (d.documentElement.requestFullscreen || d.documentElement.webkitRequestFullscreen)?.call(d.documentElement);
  },
};

const ui = new Interface({ store, actions, flags });
if (query.has('panel')) ui.togglePanel(true);
if (query.has('help')) ui.toggleHelp(true);
// Installations with camera permission already granted can start sensing at once.
if (flags.camera) actions.toggleCamera();

// ------------------------------------------------------------------ capture

let pendingShot = null;
let pendingThumb = false;
let pendingPlot = false;
const recorder = new LoopRecorder(canvas);

function loopUnits() {
  return (store.p.loop || 0) * BASE_RATE;
}

function wrapLoop(t) {
  const L = loopUnits();
  return L > 0 ? ((t % L) + L) % L : t;
}

function startRecording() {
  if (!LoopRecorder.supported(canvas)) return ui.toast('Recording is not supported in this browser');
  const tempLoop = store.p.loop ? null : 20;
  if (tempLoop) store.set({ loop: tempLoop }, { source: 'record', record: false });
  // Settle every morph so the loop is exact from the first frame.
  Object.assign(display, store.p);
  pal.cur = clonePal(PALETTES[store.p.palette]);
  rings.length = 0;
  clock.t = 0;
  clock.playing = true;
  recording = { advanced: 0, need: loopUnits(), tempLoop };
  recorder.start(60);
  ui.syncToggles();
  const seconds = store.p.loop / Math.max(store.p.speed, 0.01);
  ui.toast(`Recording one loop · ${seconds.toFixed(1)} s`);
}

async function stopRecording(cancelled = false) {
  const rec = recording;
  recording = null;
  ui.setRecording(null);
  const blob = await recorder.stop();
  if (rec?.tempLoop) store.set({ loop: 0 }, { source: 'record', record: false });
  if (cancelled || !blob) return ui.toast('Recording stopped');
  download(blob, `emergent-loops-${store.p.seed}-${stamp()}.${recorder.extension}`);
  ui.toast('Loop saved');
}

// ------------------------------------------------------------------ sizing

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w * dpr * perf.scale, h * dpr * perf.scale);
  renderer.setPresenceSize(w, h);
}
window.addEventListener('resize', resize);
resize();

// Drop resolution when frames are slow, recover when there is headroom.
function adapt(dtMs) {
  if (flags.quality != null || recording) return;
  perf.avg += (dtMs - perf.avg) * 0.05;
  const now = performance.now();
  if (now - perf.lastChange < 2500) return;
  if (perf.avg > 24 && perf.scale > 0.5) {
    perf.scale = Math.max(0.5, perf.scale - 0.15);
  } else if (perf.avg < 17.5 && perf.scale < 1) {
    perf.scale = Math.min(1, perf.scale + 0.1);
  } else return;
  perf.lastChange = now;
  resize();
}

// ------------------------------------------------------------------ frame

function ease(dt, rate) {
  return 1 - Math.exp(-dt * rate);
}

function updateDisplay(dt) {
  const k = ease(dt, morphRate);
  for (const key of CONTINUOUS) display[key] += (store.p[key] - display[key]) * k;
  display.loop = store.p.loop;
  display.palette = store.p.palette;
  const target = PALETTES[store.p.palette];
  for (const ch of ['a', 'b', 'c', 'd']) for (let i = 0; i < 3; i++) pal.cur[ch][i] += (target[ch][i] - pal.cur[ch][i]) * k;

  // Seed changes jump, so cover them with a short fade.
  if (seedState.pending != null) {
    seedState.veil = Math.min(1, seedState.veil + dt * 5);
    if (seedState.veil >= 1) {
      seedState.current = seedState.pending;
      seedState.pending = null;
    }
  } else {
    seedState.veil = Math.max(0, seedState.veil - dt * 3);
  }
}

function autopilot(dt, splats) {
  if (recording || store.p.autopilot < 0.5) return;
  const idle = input.idleSeconds;
  if (idle > IDLE_GHOST) {
    const fade = Math.min(1, (idle - IDLE_GHOST) / 6);
    if (wall.cols * wall.rows > 1) {
      // On a wall the ghost follows the shared wall clock, so it wanders
      // from screen to screen instead of haunting each one separately.
      const [gx, gy, dx, dy] = input.ghost(dt, 0.6 * fade, (Date.now() / 1000) * 0.11 % 10000);
      const x = gx * wall.cols - wall.col;
      const y = gy * wall.rows - wall.row;
      if (x > -0.1 && x < 1.1 && y > -0.1 && y < 1.1) splats.push([x, y, dx * wall.cols, dy * wall.rows]);
    } else {
      splats.push(input.ghost(dt, 0.6 * fade));
    }
  }
  // Only one window of a linked group drifts the composition.
  if (link && !link.isLeader) return;
  if (idle > IDLE_DRIFT && performance.now() - lastDrift > DRIFT_EVERY * 1000) {
    lastDrift = performance.now();
    store.set(mutate(store.p, 0.08), { source: 'drift', record: false });
  }
}

let last = performance.now();
let soundTick = 0;

function frame(now) {
  requestAnimationFrame(frame);
  if (renderer.lost) return;
  // rAF timestamps can precede the last performance.now() reading, and a
  // hidden tab can return after minutes, so clamp both ends.
  const dtMs = Math.max(0, now - last);
  last = now;
  const dt = Math.min(dtMs / 1000, 0.1);
  adapt(dtMs);
  updateDisplay(dt);

  // Time.
  const step = clock.playing ? dt * BASE_RATE * display.speed : 0;
  const scrubbed = input.takeScrub() + midiBend * dt * 0.08;
  clock.t = wrapLoop(clock.t + step + scrubbed);
  if (scrubbed) shareTime();
  if (link) link.beat(clock);
  const zoomDelta = input.takeZoom();
  if (zoomDelta) store.set({ zoom: store.p.zoom * Math.exp(zoomDelta) }, { source: 'ui', coalesce: true });

  // Microphone.
  const heard = sound.analyse(dt);
  level = heard.level;
  if (heard.onset) addRing(0, 0, 0.8);

  // Presence.
  const seen = camera.on ? camera.sample() : [];
  if (seen.length) input.activity();        // someone is in the room: no ghost
  const splats = [...input.takeSplats(), ...seen].slice(0, 4).map((s) => [s[0], s[1], s[2] * display.presence, s[3] * display.presence]);
  autopilot(dt, splats);
  renderer.stepPresence(recording ? [] : splats, { dt });

  // Rings travel outward and fade.
  for (const r of rings) {
    r.radius += dt * 0.16;
    r.strength *= Math.exp(-dt * 0.55);
  }
  while (rings.length && rings[0].strength < 0.02) rings.shift();

  // Tilt eases the polar centre around.
  const tk = ease(dt, 3);
  tilt.x += (input.tilt.x * 0.25 - tilt.x) * tk;
  tilt.y += (input.tilt.y * 0.25 - tilt.y) * tk;

  if (sound.on && (soundTick += dt) > 0.25) {
    soundTick = 0;
    sound.update(display, { energy: Math.min(1, splats.length * 0.15) });
  }

  const offsets = seedOffsets(seedState.current);
  const L = loopUnits();
  const uniforms = {
    u_time: clock.t,
    u_loop: L,
    u_seed: offsets.radial,
    u_seedZ: offsets.z,
    u_cells: display.cells,
    u_stripes: display.stripes,
    u_chroma: display.chroma,
    u_warp: Math.min(1.2, display.warp + level * 0.3),
    u_zoom: display.zoom * (1 + level * 0.04),
    u_center: [tilt.x, tilt.y],
    u_tint: display.tint,
    u_palA: pal.cur.a,
    u_palB: pal.cur.b,
    u_palC: pal.cur.c,
    u_palD: pal.cur.d,
    u_invert: display.invert,
    u_grain: display.grain,
    u_vignette: display.vignette,
    u_veil: seedState.veil,
    u_frame: clock.frame++,
    u_presenceAmt: recording ? 0 : display.presence,
    u_wall: [wall.cols, wall.rows, wall.col, wall.row],
  };

  if (pendingShot) {
    const { mult } = pendingShot;
    pendingShot = null;
    snapshot(uniforms, mult);
  }
  if (pendingPlot) {
    pendingPlot = false;
    plot(uniforms);
  }

  renderer.drawField(uniforms, rings);

  if (pendingThumb) {
    pendingThumb = false;
    if (store.keep(thumbnail(canvas))) {
      ui.renderKept();
      ui.toast('Moment kept');
    } else ui.toast('Could not keep (storage unavailable)');
  }

  if (recording) {
    recording.advanced += step;
    ui.setRecording(recording.advanced / recording.need);
    if (recording.advanced >= recording.need) stopRecording();
  }
}

function snapshot(uniforms, mult) {
  const w = canvas.width;
  const h = canvas.height;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const s = (mult * dpr * window.innerWidth) / w;
  renderer.setSize(w * s, h * s);
  renderer.drawField(uniforms, rings);
  const out = canvasToBlob(canvas);
  const size = `${renderer.width}×${renderer.height}`;
  renderer.setSize(w, h);
  out.then((blob) => {
    download(blob, `emergent-loops-${store.p.seed}-${stamp()}.png`);
    ui.toast(`Saved PNG · ${size}`);
  }).catch((e) => ui.toast(e.message));
}

// Trace the striation edges into an SVG for pen plotters. With a strong
// chroma offset each channel becomes its own layer (one pen per colour).
function plot(uniforms) {
  const w = canvas.width;
  const h = canvas.height;
  const s = 1600 / Math.max(w, h);
  renderer.setSize(w * s, h * s);
  const channels = display.chroma > 0.3 ? [1, 2, 3] : [1];
  const raw = channels.map((c) => renderer.readChannel(uniforms, rings, c));
  const pw = renderer.width;
  const ph = renderer.height;
  renderer.setSize(w, h);
  ui.toast('Tracing contours…');
  const url = store.shareURL(clock.t);
  setTimeout(() => {
    const layers = raw.map((px) => prepare(traceContours(decodeChannel(px, pw, ph), pw, ph)));
    const svg = toSVG(layers, pw, ph, { description: `Seed ${store.p.seed} · ${url}` });
    download(new Blob([svg], { type: 'image/svg+xml' }), `emergent-loops-${store.p.seed}-${stamp()}.svg`);
    const paths = layers.reduce((n, l) => n + l.length, 0);
    ui.toast(`Saved SVG · ${paths.toLocaleString()} paths${layers.length > 1 ? ` on ${layers.length} pens` : ''}`);
  }, 30);
}

document.addEventListener('visibilitychange', () => {
  last = performance.now();
});

requestAnimationFrame(frame);

// Exposed for tinkering from the console.
window.emergentLoops = { store, actions, renderer, sound, clock, camera, midi, link };
