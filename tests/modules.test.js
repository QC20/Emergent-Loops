import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeChannel, traceContours, simplify, prepare, toSVG, polylineLength } from '../src/capture/plot.js';
import { parseMessage, DEFAULT_MAP } from '../src/interaction/midi.js';
import { parseWall, loopDiff } from '../src/sync/link.js';
import { blockFlow } from '../src/interaction/camera.js';
import { SCHEMA } from '../src/state/params.js';

// A w×h grid holding a signed distance to a circle: one closed contour.
function circleGrid(w, h, r) {
  const v = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) v[y * w + x] = r - Math.hypot(x - w / 2, y - h / 2);
  return v;
}

test('contours of a circle form one closed loop of the right length', () => {
  const lines = traceContours(circleGrid(64, 64, 20), 64, 64);
  assert.equal(lines.length, 1);
  const l = lines[0];
  assert.deepEqual([l[0], l[1]], [l[l.length - 2], l[l.length - 1]], 'loop should close');
  const len = polylineLength(l);
  assert.ok(Math.abs(len - 2 * Math.PI * 20) < 2, `length ${len}`);
});

test('every traced point lies on the iso line', () => {
  const r = 17.3;
  const [l] = traceContours(circleGrid(48, 48, r), 48, 48);
  for (let i = 0; i < l.length; i += 2) {
    const d = Math.hypot(l[i] - 24, l[i + 1] - 24);
    assert.ok(Math.abs(d - r) < 0.1, `point at distance ${d}`);
  }
});

test('stripes give one open line per band edge', () => {
  const w = 40;
  const h = 20;
  const v = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) v[y * w + x] = Math.sin(x * 0.5 + 0.3);
  const lines = traceContours(v, w, h);
  // sin(0.5x + 0.3) crosses zero at x = (kπ - 0.3) / 0.5 within (0, 39): 6 crossings.
  assert.equal(lines.length, 6);
  for (const l of lines) assert.equal(simplify(l).length, 4, 'a straight line simplifies to two points');
});

test('decodeChannel reverses the shader encoding and flips rows', () => {
  const enc = (s) => {
    const v = (s * 0.5 + 0.5) * 255;
    return [Math.floor(v), Math.round((v - Math.floor(v)) * 255)];
  };
  // 1×2 image: bottom row (first in memory) is -0.5, top row is 0.25.
  const px = new Uint8Array([...enc(-0.5), 0, 255, ...enc(0.25), 0, 255]);
  const out = decodeChannel(px, 1, 2);
  assert.ok(Math.abs(out[0] - 0.25) < 1e-4);
  assert.ok(Math.abs(out[1] + 0.5) < 1e-4);
});

test('SVG output is sized in millimetres with one layer per pen', () => {
  const layer = prepare(traceContours(circleGrid(32, 32, 10), 32, 32));
  const svg = toSVG([layer, layer], 32, 16, { widthMm: 200, title: 'A <test>' });
  assert.match(svg, /width="200mm" height="100.00mm"/);
  assert.equal((svg.match(/inkscape:groupmode="layer"/g) || []).length, 2);
  assert.match(svg, /<title>A &lt;test&gt;<\/title>/);
  assert.match(svg, /<path d="M/);
});

test('MIDI messages parse on any channel', () => {
  assert.deepEqual(parseMessage([0xb3, 74, 127]), { type: 'cc', cc: 74, value: 1 });
  assert.deepEqual(parseMessage([0x90, 60, 64]), { type: 'note', note: 60, velocity: 64 / 127 });
  assert.deepEqual(parseMessage([0x90, 60, 0]), { type: 'noteoff', note: 60 });
  assert.equal(parseMessage([0xe0, 0, 64]).value, 0);
  assert.deepEqual(parseMessage([0xc5, 3]), { type: 'program', program: 3 });
  assert.equal(parseMessage([0xf8]), null);
  for (const key of Object.values(DEFAULT_MAP)) assert.ok(SCHEMA[key], `${key} is a parameter`);
});

test('wall tiles are placed row-major from the top left', () => {
  assert.deepEqual(parseWall(null, null), { cols: 1, rows: 1, col: 0, row: 0, index: 0 });
  assert.deepEqual(parseWall('3x2', '0'), { cols: 3, rows: 2, col: 0, row: 1, index: 0 });
  assert.deepEqual(parseWall('3x2', '4'), { cols: 3, rows: 2, col: 1, row: 0, index: 4 });
  assert.equal(parseWall('3x2', '99').index, 5);
  assert.equal(parseWall('nonsense', '1').cols, 1);
});

test('loop clock differences take the short way round', () => {
  assert.equal(loopDiff(0.9, 0.1, 0), 0.8);
  assert.ok(Math.abs(loopDiff(0.05, 0.95, 1) - 0.1) < 1e-9);
  assert.ok(Math.abs(loopDiff(0.95, 0.05, 1) + 0.1) < 1e-9);
});

test('optical flow finds the direction of a moving pattern', () => {
  const w = 64;
  const h = 48;
  const frame = (shift) => {
    const f = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      f[y * w + x] = 128 + 60 * Math.sin((x - shift) * 0.4) * Math.cos(y * 0.3);
    }
    return f;
  };
  // Pattern moves one pixel right in the image, which is left in the mirror.
  const blocks = blockFlow(frame(0), frame(1));
  const top = blocks[0];
  assert.ok(top.energy > 0);
  assert.ok(top.u < 0, `mirrored flow should point left, got ${top.u}`);
  assert.ok(Math.abs(top.u * w + 1) < 0.35, `about one pixel, got ${top.u * w}`);
});
