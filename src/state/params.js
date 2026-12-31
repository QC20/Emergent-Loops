// Everything that defines a "moment" of the piece: parameter schema,
// palettes, presets, seeded randomness and URL serialisation.

// Cosine palettes in Inigo Quilez's form: a + b * cos(2π(c·t + d)).
export const PALETTES = [
  { id: 'mono',      name: 'Mono',      a: [0.5, 0.5, 0.5],    b: [0.5, 0.5, 0.5],    c: [1, 1, 1],       d: [0, 0, 0] },
  { id: 'heartwood', name: 'Heartwood', a: [0.55, 0.38, 0.24], b: [0.35, 0.24, 0.15], c: [1, 1, 1],       d: [0.0, 0.04, 0.08] },
  { id: 'tide',      name: 'Tide',      a: [0.32, 0.5, 0.6],   b: [0.28, 0.32, 0.32], c: [1, 1, 1],       d: [0.55, 0.6, 0.65] },
  { id: 'lichen',    name: 'Lichen',    a: [0.5, 0.56, 0.4],   b: [0.3, 0.3, 0.22],   c: [1, 1, 1],       d: [0.1, 0.2, 0.35] },
  { id: 'spectral',  name: 'Spectral',  a: [0.5, 0.5, 0.5],    b: [0.5, 0.5, 0.5],    c: [1, 1, 1],       d: [0.0, 0.33, 0.67] },
  { id: 'solar',     name: 'Solar',     a: [0.5, 0.5, 0.5],    b: [0.5, 0.5, 0.5],    c: [1, 0.7, 0.4],   d: [0.0, 0.15, 0.2] },
  { id: 'aurora',    name: 'Aurora',    a: [0.5, 0.5, 0.5],    b: [0.5, 0.5, 0.5],    c: [1, 1, 0.5],     d: [0.8, 0.9, 0.3] },
  { id: 'membrane',  name: 'Membrane',  a: [0.62, 0.42, 0.52], b: [0.36, 0.3, 0.34],  c: [1, 1, 1],       d: [0.0, 0.12, 0.28] },
  { id: 'ember',     name: 'Ember',     a: [0.55, 0.3, 0.2],   b: [0.45, 0.3, 0.2],   c: [1, 1, 1],       d: [0.0, 0.1, 0.2] },
];

export const LOOP_OPTIONS = [0, 10, 20, 30, 60];

// Original piece values are the defaults.
export const SCHEMA = {
  seed:       { def: 0,    min: 0,    max: 99999, step: 1,     label: 'Seed', int: true },
  cells:      { def: 6,    min: 1,    max: 16,    step: 0.01,  label: 'Rings' },
  stripes:    { def: 50,   min: 8,    max: 120,   step: 0.1,   label: 'Striations' },
  chroma:     { def: 0.1,  min: 0,    max: 1.2,   step: 0.001, label: 'Chroma' },
  warp:       { def: 0,    min: 0,    max: 1,     step: 0.001, label: 'Warp' },
  zoom:       { def: 1,    min: 0.35, max: 3,     step: 0.001, label: 'Zoom' },
  speed:      { def: 1,    min: 0,    max: 4,     step: 0.01,  label: 'Tempo' },
  loop:       { def: 0,    options: LOOP_OPTIONS,              label: 'Loop' },
  palette:    { def: 0,    min: 0,    max: PALETTES.length - 1, step: 1, label: 'Palette', int: true },
  tint:       { def: 0,    min: 0,    max: 1,     step: 0.001, label: 'Tint' },
  invert:     { def: 0,    min: 0,    max: 1,     step: 1,     label: 'Invert', int: true },
  grain:      { def: 0,    min: 0,    max: 1,     step: 0.001, label: 'Grain' },
  vignette:   { def: 0,    min: 0,    max: 1,     step: 0.001, label: 'Vignette' },
  presence:   { def: 0.6,  min: 0,    max: 1,     step: 0.001, label: 'Presence' },
  autopilot:  { def: 1,    min: 0,    max: 1,     step: 1,     label: 'Autopilot', int: true },
};

export const KEYS = Object.keys(SCHEMA);

// Parameters that morph smoothly between states.
export const CONTINUOUS = ['cells', 'stripes', 'chroma', 'warp', 'zoom', 'speed', 'tint', 'invert', 'grain', 'vignette', 'presence'];

export function defaults() {
  const p = {};
  for (const k of KEYS) p[k] = SCHEMA[k].def;
  return p;
}

export function clampParam(key, value) {
  const s = SCHEMA[key];
  if (!s) return undefined;
  let v = Number(value);
  if (!Number.isFinite(v)) return s.def;
  if (s.options) return s.options.reduce((best, o) => (Math.abs(o - v) < Math.abs(best - v) ? o : best), s.options[0]);
  v = Math.min(s.max, Math.max(s.min, v));
  return s.int ? Math.round(v) : v;
}

export function sanitize(patch) {
  const out = {};
  for (const k in patch) {
    const v = clampParam(k, patch[k]);
    if (v !== undefined) out[k] = v;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Presets. Number keys 1–9 select them.

export const PRESETS = [
  { name: 'Original',  p: {} },
  { name: 'Heartwood', p: { cells: 5, stripes: 38, chroma: 0.04, warp: 0.25, palette: 1, tint: 1, grain: 0.35, vignette: 0.55 } },
  { name: 'Tide',      p: { cells: 9, stripes: 70, chroma: 0.3, warp: 0.15, palette: 2, tint: 1, vignette: 0.4 } },
  { name: 'Lichen',    p: { cells: 3, stripes: 28, chroma: 0.12, warp: 0.55, palette: 3, tint: 1, grain: 0.25 } },
  { name: 'Spectral',  p: { stripes: 60, chroma: 0.6, palette: 4, tint: 1, vignette: 0.3 } },
  { name: 'Ink',       p: { stripes: 90, chroma: 0, invert: 1, grain: 0.5, vignette: 0.35 } },
  { name: 'Solar',     p: { cells: 7, stripes: 44, chroma: 0.2, warp: 0.1, palette: 5, tint: 1, vignette: 0.5 } },
  { name: 'Membrane',  p: { cells: 12, stripes: 22, chroma: 0.25, warp: 0.6, zoom: 0.6, palette: 7, tint: 1, grain: 0.2 } },
  { name: 'Loop study',p: { loop: 20, vignette: 0.45, grain: 0.15 } },
];

export function presetParams(index, current) {
  const preset = PRESETS[index];
  if (!preset) return null;
  // Presets define form and colour but keep the seed and personal settings.
  const base = defaults();
  return { ...base, seed: current.seed, speed: current.speed, presence: current.presence, autopilot: current.autopilot, ...preset.p };
}

// ---------------------------------------------------------------------------
// Seeded randomness (sfc32 seeded through a splitmix-style hash).

export function rng(seed) {
  let a = 0x9e3779b9 ^ seed, b = 0x243f6a88 + seed * 31, c = 0xb7e15162 ^ (seed << 7), d = 0xdeadbeef + seed;
  const next = () => {
    a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
    let t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    t = (t + d) | 0;
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  for (let i = 0; i < 12; i++) next();
  return next;
}

// Seed 0 is the original piece (radial offset 900).
export function seedOffsets(seed) {
  if (!seed) return { radial: 900, z: 0 };
  const r = rng(seed);
  return { radial: 900 + Math.floor(r() * 600), z: r() * 100 };
}

const lerp = (a, b, t) => a + (b - a) * t;

// A fresh composition within curated ranges.
export function reroll(current) {
  const seed = 1 + Math.floor(Math.random() * 99998);
  const r = rng(seed);
  const pick = (lo, hi) => lerp(lo, hi, r());
  const coloured = r() > 0.3;
  return sanitize({
    ...current,
    seed,
    cells: pick(2, 12),
    stripes: pick(20, 90),
    chroma: r() > 0.5 ? pick(0.02, 0.2) : pick(0.2, 0.7),
    warp: r() > 0.5 ? 0 : pick(0.05, 0.7),
    zoom: pick(0.7, 1.4),
    palette: coloured ? 1 + Math.floor(r() * (PALETTES.length - 1)) : 0,
    tint: coloured ? 1 : 0,
    invert: r() > 0.85 ? 1 : 0,
    grain: r() > 0.4 ? pick(0.1, 0.45) : 0,
    vignette: pick(0, 0.6),
  });
}

// A small variation of the current composition. Used by "Mutate" and drift.
export function mutate(current, amount = 0.12) {
  const next = { ...current };
  const jitter = (k, scale = 1) => {
    const s = SCHEMA[k];
    next[k] = current[k] + (Math.random() * 2 - 1) * (s.max - s.min) * amount * scale;
  };
  jitter('cells', 0.6);
  jitter('stripes', 0.6);
  jitter('chroma', 0.5);
  jitter('zoom', 0.3);
  if (current.warp > 0 || Math.random() > 0.7) jitter('warp', 0.8);
  if (Math.random() > 0.8 && current.tint > 0) next.palette = 1 + Math.floor(Math.random() * (PALETTES.length - 1));
  return sanitize(next);
}

// ---------------------------------------------------------------------------
// URL hash: only values that differ from the defaults are written.

const ROUND = { seed: 0, palette: 0, invert: 0, autopilot: 0, loop: 0, cells: 2, stripes: 1 };

export function toHash(p) {
  const params = new URLSearchParams();
  for (const k of KEYS) {
    if (p[k] === SCHEMA[k].def) continue;
    const digits = ROUND[k] ?? 3;
    params.set(k, String(+Number(p[k]).toFixed(digits)));
  }
  return params.toString();
}

export function fromHash(hash) {
  const params = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  const patch = {};
  for (const k of KEYS) if (params.has(k)) patch[k] = params.get(k);
  return sanitize(patch);
}

export function paletteSwatch(index, steps = 6) {
  const pal = PALETTES[index];
  const stops = [];
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    const c = [0, 1, 2].map((j) => {
      const v = pal.a[j] + pal.b[j] * Math.cos(2 * Math.PI * (pal.c[j] * t + pal.d[j]));
      return Math.round(Math.min(1, Math.max(0, v)) * 255);
    });
    stops.push(`rgb(${c.join(',')})`);
  }
  return `linear-gradient(90deg, ${stops.join(',')})`;
}
