import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SCHEMA, KEYS, PRESETS, PALETTES, defaults, sanitize, toHash, fromHash,
  seedOffsets, presetParams, reroll, mutate, rng,
} from '../src/state/params.js';

test('defaults reproduce the original piece', () => {
  const p = defaults();
  assert.equal(p.cells, 6);
  assert.equal(p.stripes, 50);
  assert.equal(p.chroma, 0.1);
  assert.equal(p.warp, 0);
  assert.equal(p.tint, 0);
  assert.deepEqual(seedOffsets(0), { radial: 900, z: 0 });
});

test('defaults serialise to an empty hash', () => {
  assert.equal(toHash(defaults()), '');
});

test('hash round-trips every preset', () => {
  PRESETS.forEach((_, i) => {
    const p = presetParams(i, defaults());
    assert.deepEqual({ ...defaults(), ...fromHash(toHash(p)) }, p);
  });
});

test('sanitize clamps, rounds and drops unknown keys', () => {
  const s = sanitize({ cells: 999, palette: 2.6, loop: 22, bogus: 1, stripes: 'nope' });
  assert.equal(s.cells, SCHEMA.cells.max);
  assert.equal(s.palette, 3);
  assert.equal(s.loop, 20);
  assert.equal(s.stripes, SCHEMA.stripes.def);
  assert.ok(!('bogus' in s));
});

test('seeded random is deterministic', () => {
  const a = rng(42), b = rng(42);
  for (let i = 0; i < 5; i++) assert.equal(a(), b());
  assert.deepEqual(seedOffsets(7), seedOffsets(7));
});

test('reroll and mutate stay inside the schema', () => {
  for (let i = 0; i < 200; i++) {
    for (const p of [reroll(defaults()), mutate(reroll(defaults()), 0.5)]) {
      for (const k of KEYS) {
        const s = SCHEMA[k];
        if (s.options) assert.ok(s.options.includes(p[k]), k);
        else assert.ok(p[k] >= s.min && p[k] <= s.max, `${k}=${p[k]}`);
      }
      assert.ok(p.palette < PALETTES.length);
    }
  }
});
