// Web MIDI control for live performance, in the spirit of TouchDesigner and
// cables.gl: knobs and faders drive parameters, keys strike rings, the pitch
// wheel moves through time and program changes pick presets.
//
// Mapping is learnable: touch a slider in the panel, then move a control.
// Learned mappings are kept in this browser.

const MAP_KEY = 'emergent-loops:midi';

// Sensible defaults before anything is learned: CC 1 (mod wheel) and the
// General MIDI "sound controller" numbers, plus CC 16–23, the first bank of
// knobs on many compact controllers.
export const DEFAULT_MAP = {
  1: 'warp', 71: 'stripes', 74: 'chroma', 91: 'grain',
  16: 'cells', 17: 'stripes', 18: 'chroma', 19: 'warp',
  20: 'zoom', 21: 'speed', 22: 'tint', 23: 'presence',
};

// Parse one MIDI message into an event, or null for anything ignored.
export function parseMessage(data) {
  const [status, a = 0, b = 0] = data;
  const kind = status & 0xf0;
  if (kind === 0xb0) return { type: 'cc', cc: a, value: b / 127 };
  if (kind === 0x90 && b > 0) return { type: 'note', note: a, velocity: b / 127 };
  if (kind === 0x80 || (kind === 0x90 && b === 0)) return { type: 'noteoff', note: a };
  if (kind === 0xe0) return { type: 'bend', value: ((b << 7) | a) / 8192 - 1 };
  if (kind === 0xc0) return { type: 'program', program: a };
  return null;
}

export class Midi {
  constructor(onEvent) {
    this.onEvent = onEvent;
    this.access = null;
    this.learnKey = null;
    this.map = { ...DEFAULT_MAP, ...this.loadMap() };
  }

  static supported() {
    return typeof navigator.requestMIDIAccess === 'function';
  }

  get on() {
    return !!this.access;
  }

  get devices() {
    return this.access ? [...this.access.inputs.values()].map((i) => i.name) : [];
  }

  async enable() {
    if (!Midi.supported()) throw new Error('Web MIDI is not available in this browser.');
    this.access = await navigator.requestMIDIAccess();
    this.attach();
    this.access.onstatechange = () => this.attach();
  }

  disable() {
    if (!this.access) return;
    for (const input of this.access.inputs.values()) input.onmidimessage = null;
    this.access.onstatechange = null;
    this.access = null;
  }

  attach() {
    for (const input of this.access.inputs.values()) {
      input.onmidimessage = (e) => this.receive(e.data);
    }
  }

  receive(data) {
    const evt = parseMessage(data);
    if (!evt) return;
    if (evt.type === 'cc' && this.learnKey) {
      for (const cc of Object.keys(this.map)) if (this.map[cc] === this.learnKey) delete this.map[cc];
      this.map[evt.cc] = this.learnKey;
      this.saveMap();
      this.onEvent({ type: 'learned', cc: evt.cc, key: this.learnKey });
      this.learnKey = null;
      return;
    }
    if (evt.type === 'cc') evt.key = this.map[evt.cc] ?? null;
    this.onEvent(evt);
  }

  loadMap() {
    try {
      return JSON.parse(localStorage.getItem(MAP_KEY) || '{}');
    } catch {
      return {};
    }
  }

  saveMap() {
    try {
      const learned = {};
      for (const [cc, key] of Object.entries(this.map)) if (DEFAULT_MAP[cc] !== key) learned[cc] = key;
      localStorage.setItem(MAP_KEY, JSON.stringify(learned));
    } catch { /* storage unavailable */ }
  }

  resetMap() {
    this.map = { ...DEFAULT_MAP };
    try { localStorage.removeItem(MAP_KEY); } catch { /* storage unavailable */ }
  }
}
