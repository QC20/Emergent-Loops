import { test } from 'node:test';
import assert from 'node:assert/strict';
import { transitions, peakRate, analyse, GENERAL } from '../tools/flash.js';

const FPS = 30;
const square = (hz, lo, hi, seconds = 2) =>
  Array.from({ length: seconds * FPS }, (_, k) => (Math.floor((k / FPS) * hz * 2) % 2 ? hi : lo));
const times = (n) => Array.from({ length: n }, (_, k) => k / FPS);

test('a square wave makes two transitions per cycle', () => {
  const s = square(2, 0.1, 0.6);
  const t = transitions(s, GENERAL);
  assert.equal(t.length, 7); // 2 Hz over 2 s: 8 edges, the first starts the count
  // Four or five per one-second window depending on where the window falls: under the limit of six.
  assert.ok(peakRate(t, times(s.length)) <= 5);
});

test('five flashes a second fail, two pass', () => {
  const frames = (s) => s.map((v) => ({ lum: new Float32Array(4).fill(v), red: new Float32Array(4) }));
  const opts = { cols: 2, rows: 2, regionCols: 2, regionRows: 2 };
  const fast = square(5, 0.05, 0.7);
  const slow = square(2, 0.05, 0.7);
  assert.equal(analyse(frames(fast), times(fast.length), opts).pass, false);
  assert.equal(analyse(frames(slow), times(slow.length), opts).pass, true);
});

test('small or bright-only changes are not flashes', () => {
  assert.equal(transitions(square(8, 0.4, 0.45), GENERAL).length, 0);
  assert.equal(transitions(square(8, 0.85, 1.0), GENERAL).length, 0);
});

test('slow drifts never count twice', () => {
  const ramp = Array.from({ length: 60 }, (_, k) => 0.1 + (k / 59) * 0.8);
  assert.equal(transitions(ramp, GENERAL).length, 1);
});
