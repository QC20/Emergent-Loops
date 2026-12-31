#!/usr/bin/env node
// Render every preset at the maximum tempo in headless Chrome and check the
// output against the WCAG 2.3.1 flash thresholds (see tools/flash.js).
//
//   npm run check:flash            (set CHROME_PATH if Chrome is not found)
//
// No dependencies: a tiny static server, Chrome over the DevTools pipe, and
// the page's own renderer read back cell by cell.

import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { analyse } from './flash.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const W = 1024;
const H = 768;
const CELL = 32;                       // 32×24 cells
const FPS = 30;
const SECONDS = Number(process.env.FLASH_SECONDS || 3);
const BASE_RATE = 0.05;

// ------------------------------------------------------------ static server

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.gif': 'image/gif', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json' };
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  const file = join(ROOT, path.endsWith('/') ? `${path}index.html` : path);
  if (!file.startsWith(ROOT) || !existsSync(file)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;

// ------------------------------------------------------------ chrome

const candidates = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].filter(Boolean);
const chromePath = candidates.find((p) => existsSync(p));
if (!chromePath) {
  console.error('Chrome not found. Set CHROME_PATH.');
  process.exit(2);
}
const profile = mkdtempSync(join(tmpdir(), 'el-flash-'));
const chrome = spawn(chromePath, [
  '--headless=new', '--remote-debugging-pipe', '--no-first-run', '--no-sandbox',
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required',
  `--user-data-dir=${profile}`, `--window-size=${W},${H}`, 'about:blank',
], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });

let nextId = 0;
let buffer = '';
const pending = new Map();
chrome.stdio[4].on('data', (d) => {
  buffer += d.toString();
  let i;
  while ((i = buffer.indexOf('\0')) >= 0) {
    const msg = JSON.parse(buffer.slice(0, i));
    buffer = buffer.slice(i + 1);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  }
});
const send = (method, params = {}, sessionId) => new Promise((resolve) => {
  const msg = { id: ++nextId, method, params, ...(sessionId ? { sessionId } : {}) };
  pending.set(msg.id, resolve);
  chrome.stdio[3].write(`${JSON.stringify(msg)}\0`);
});

// Virtual time: requestAnimationFrame only fires when the checker advances
// the clock, so every frame is exactly 1/30 s however slow the machine is.
const VIRTUAL_CLOCK = `(() => {
  const base = performance.now();
  let vt = 0;
  const queue = [];
  performance.now = () => base + vt;
  window.requestAnimationFrame = (cb) => queue.push(cb);
  window.__advance = (ms) => {
    vt += ms;
    for (const cb of queue.splice(0)) cb(base + vt);
  };
})();`;

async function openPage(url) {
  const { result: { targetId } } = await send('Target.createTarget', { url: 'about:blank' });
  const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Page.enable', {}, sessionId);
  await send('Page.addScriptToEvaluateOnNewDocument', { source: VIRTUAL_CLOCK }, sessionId);
  await send('Runtime.enable', {}, sessionId);
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false }, sessionId);
  await send('Page.navigate', { url }, sessionId);
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'evaluation failed');
    return r.result.result.value;
  };
  for (let i = 0; i < 100; i++) {
    if (await evaluate('!!window.emergentLoops').catch(() => false)) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  return { evaluate, close: () => send('Target.closeTarget', { targetId }) };
}

// ------------------------------------------------------------ sampling (runs in the page)

// Advance one frame and read the result back as a grid of cells.
const SAMPLER = `
window.__sample = (ms) => {
  const r = emergentLoops.renderer, gl = r.gl, orig = r.drawField;
  let result = null;
  r.drawField = function (...args) {
    orig.apply(this, args);
    r.drawField = orig;
    const w = r.width, h = r.height, px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const C = ${CELL}, cols = Math.floor(w / C), rows = Math.floor(h / C);
    const lum = new Array(cols * rows).fill(0), red = new Array(cols * rows).fill(0);
    const lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    const LUT = new Float64Array(256).map((_, i) => lin(i / 255));
    for (let y = 0; y < rows * C; y++) {
      const cy = Math.floor(y / C);
      for (let x = 0; x < cols * C; x++) {
        const i = (y * w + x) * 4, R = LUT[px[i]], G = LUT[px[i + 1]], B = LUT[px[i + 2]];
        const cell = cy * cols + Math.floor(x / C);
        lum[cell] += 0.2126 * R + 0.7152 * G + 0.0722 * B;
        const sum = px[i] + px[i + 1] + px[i + 2];
        if (sum > 0 && px[i] / sum >= 0.8) red[cell] += Math.max(0, (R - G - B) * 320);
      }
    }
    const n = C * C;
    result = { cols, rows, lum: lum.map((v) => v / n), red: red.map((v) => v / n) };
  };
  __advance(ms);
  return result;
};
`;

async function sample(page, { frames, during = 'null' }) {
  await page.evaluate(`window.__during = ${during};`);
  const out = [];
  for (let k = 0; k < frames; k++) {
    out.push(await page.evaluate(`(() => { if (__during) __during(${k / FPS}); return __sample(${1000 / FPS}); })()`));
  }
  return { frames: out, times: out.map((_, k) => k / FPS) };
}

// ------------------------------------------------------------ scenarios

const PRESET_NAMES = ['Original', 'Heartwood', 'Tide', 'Lichen', 'Spectral', 'Ink', 'Solar', 'Membrane', 'Loop study'];
const scenarios = [
  ...PRESET_NAMES.map((name, i) => ({ name: `${i + 1} ${name} at 4×`, preset: i, speed: 4 })),
  {
    name: 'Reroll pressed four times a second',
    preset: 0,
    // A new seed every 250 ms: each change fades through black.
    during: '(() => { let last = -1; return (t) => { if (t - last >= 0.25) { last = t; emergentLoops.actions.reroll(); } }; })()',
  },
  {
    name: 'Sound rings at the fastest rate',
    preset: 0,
    during: '(() => { let last = -1; return (t) => { if (t - last >= 0.45) { last = t; emergentLoops.sound.onNote({ pan: 0 }); } }; })()',
  },
  {
    // Control: a deliberate 5 Hz strobe (vignette slammed on and off). If
    // this ever passes, the checker itself is broken.
    name: 'Control: 5 Hz strobe (must fail)',
    preset: 0,
    expectFail: true,
    during: '(() => { let on = false, last = -1; return (t) => { if (t - last >= 0.1) { last = t; on = !on; emergentLoops.store.set({ vignette: on ? 1 : 0 }, { source: \'ui\', record: false }); } }; })()',
  },
];

let failed = 0;
try {
  for (const sc of scenarios) {
    const page = await openPage(`${BASE}?kiosk&q=1`);
    await page.evaluate(`(async () => {
      ${SAMPLER}
      const { presetParams } = await import('${BASE}src/state/params.js');
      const el = emergentLoops;
      el.store.set({ ...presetParams(${sc.preset}, el.store.p), autopilot: 0, ${sc.speed ? `speed: ${sc.speed}` : ''} }, { source: 'ui' });
      for (let i = 0; i < 30; i++) __advance(100);   // 3 s of virtual time: morphs settle
    })()`);
    const data = await sample(page, { frames: SECONDS * FPS, during: sc.during });
    await page.close();
    const { cols, rows } = data.frames[0];
    const res = analyse(data.frames, data.times, {
      cols, rows,
      regionCols: Math.ceil((341 / W) * cols),
      regionRows: Math.ceil((256 / H) * rows),
    });
    const ok = sc.expectFail ? !res.pass : res.pass;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  ${sc.name.padEnd(36)} peak transitions per second: ${res.general} (luminance), ${res.red} (red)`);
    if (!ok) failed++;
  }
} finally {
  chrome.kill();
  server.close();
  await new Promise((r) => (chrome.exitCode != null ? r() : chrome.once('exit', r)));
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* Chrome may still hold files */ }
}

console.log(failed ? `\n${failed} scenario(s) failed.` : '\nAll scenarios stay within three flashes per second, and the control strobe is caught.');
process.exit(failed ? 1 : 0);
