// Vector export for pen plotters and large-format print.
//
// The shader writes each striation channel's signed value (sin of the
// folded noise) at 16-bit precision. Here the zero crossings of that value,
// which are exactly the edges of the black and white bands, are traced with
// marching squares, joined into polylines, simplified and written as SVG.
// Pure functions, so they run (and are tested) outside the browser too.

// Pixels from readPixels (bottom-up RGBA, value in R + G/255) to a top-down
// grid of values in [-1, 1].
export function decodeChannel(pixels, w, h) {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const src = (h - 1 - y) * w * 4;
    const dst = y * w;
    for (let x = 0; x < w; x++) {
      const i = src + x * 4;
      out[dst + x] = ((pixels[i] + pixels[i + 1] / 255) / 255) * 2 - 1;
    }
  }
  return out;
}

// Segment table: for each corner case (tl=8, tr=4, br=2, bl=1 above the
// iso level) the cell edges to connect. Edges: 0 top, 1 right, 2 bottom,
// 3 left. Saddles (5 and 10) are resolved by the cell centre.
const CASES = [
  [], [[3, 2]], [[2, 1]], [[3, 1]],
  [[0, 1]], null, [[0, 2]], [[0, 3]],
  [[0, 3]], [[0, 2]], null, [[0, 1]],
  [[3, 1]], [[2, 1]], [[3, 2]], [],
];

// Trace the iso-contours of a w×h grid. Returns polylines as flat arrays
// [x0, y0, x1, y1, ...] in grid coordinates; closed loops repeat their start.
export function traceContours(v, w, h, iso = 0) {
  // Edge ids: horizontal edge from (x, y) to (x+1, y) is 2(yw + x),
  // vertical edge from (x, y) to (x, y+1) is 2(yw + x) + 1.
  const H = (x, y) => (y * w + x) * 2;
  const V = (x, y) => (y * w + x) * 2 + 1;
  const segA = [];
  const segB = [];
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const tl = v[y * w + x];
      const tr = v[y * w + x + 1];
      const br = v[(y + 1) * w + x + 1];
      const bl = v[(y + 1) * w + x];
      const c = (tl > iso ? 8 : 0) | (tr > iso ? 4 : 0) | (br > iso ? 2 : 0) | (bl > iso ? 1 : 0);
      if (c === 0 || c === 15) continue;
      const edges = [H(x, y), V(x + 1, y), H(x, y + 1), V(x, y)];
      let pairs = CASES[c];
      if (!pairs) {
        const centre = (tl + tr + br + bl) / 4 > iso;
        if (c === 5) pairs = centre ? [[0, 3], [2, 1]] : [[0, 1], [3, 2]];
        else pairs = centre ? [[0, 1], [3, 2]] : [[0, 3], [2, 1]];
      }
      for (const [a, b] of pairs) {
        segA.push(edges[a]);
        segB.push(edges[b]);
      }
    }
  }

  // Each edge touches at most two segments (one per neighbouring cell).
  const n = segA.length;
  const link1 = new Int32Array(w * h * 2).fill(-1);
  const link2 = new Int32Array(w * h * 2).fill(-1);
  const attach = (e, s) => { if (link1[e] < 0) link1[e] = s; else link2[e] = s; };
  for (let s = 0; s < n; s++) {
    attach(segA[s], s);
    attach(segB[s], s);
  }

  const point = (e, out) => {
    const cell = e >> 1;
    const x = cell % w;
    const y = (cell - x) / w;
    const a = v[cell];
    if (e & 1) {
      const b = v[cell + w];
      const t = a === b ? 0.5 : (iso - a) / (b - a);
      out.push(x, y + t);
    } else {
      const b = v[cell + 1];
      const t = a === b ? 0.5 : (iso - a) / (b - a);
      out.push(x + t, y);
    }
  };

  const used = new Uint8Array(n);
  const walk = (start, edge) => {
    const chain = [];
    let e = edge;
    let s = start;
    for (;;) {
      const next = link1[e] === s ? link2[e] : link1[e];
      if (next < 0 || used[next]) break;
      used[next] = 1;
      e = segA[next] === e ? segB[next] : segA[next];
      s = next;
      chain.push(e);
    }
    return chain;
  };

  const lines = [];
  for (let s = 0; s < n; s++) {
    if (used[s]) continue;
    used[s] = 1;
    const forward = walk(s, segB[s]);
    const backward = walk(s, segA[s]);
    const ids = [...backward.reverse(), segA[s], segB[s], ...forward];
    const pts = [];
    for (const e of ids) point(e, pts);
    lines.push(pts);
  }
  return lines;
}

// Ramer–Douglas–Peucker on a flat [x, y, ...] polyline.
export function simplify(pts, tolerance = 0.35) {
  const count = pts.length / 2;
  if (count < 3) return pts;
  const keep = new Uint8Array(count);
  keep[0] = keep[count - 1] = 1;
  const stack = [[0, count - 1]];
  const tol2 = tolerance * tolerance;
  while (stack.length) {
    const [a, b] = stack.pop();
    const ax = pts[a * 2], ay = pts[a * 2 + 1];
    const dx = pts[b * 2] - ax, dy = pts[b * 2 + 1] - ay;
    const len2 = dx * dx + dy * dy;
    let worst = -1;
    let worstD = tol2;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i * 2] - ax, py = pts[i * 2 + 1] - ay;
      let d;
      if (len2 === 0) d = px * px + py * py;
      else {
        const cross = px * dy - py * dx;
        d = (cross * cross) / len2;
      }
      if (d > worstD) { worstD = d; worst = i; }
    }
    if (worst > 0) {
      keep[worst] = 1;
      stack.push([a, worst], [worst, b]);
    }
  }
  const out = [];
  for (let i = 0; i < count; i++) if (keep[i]) out.push(pts[i * 2], pts[i * 2 + 1]);
  return out;
}

export function polylineLength(pts) {
  let len = 0;
  for (let i = 2; i < pts.length; i += 2) len += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
  return len;
}

// Tidy traced lines: simplify, and drop specks shorter than minLength.
export function prepare(lines, { tolerance = 0.35, minLength = 3 } = {}) {
  return lines.map((l) => simplify(l, tolerance)).filter((l) => polylineLength(l) >= minLength);
}

const PENS = [
  { label: 'Pen 1', stroke: '#111111' },
  { label: 'Pen 2', stroke: '#c2185b' },
  { label: 'Pen 3', stroke: '#0277bd' },
];

// layers: arrays of polylines in pixel units of a w×h image.
export function toSVG(layers, w, h, { widthMm = 300, penMm = 0.3, title = 'Emergent Loops', description = '' } = {}) {
  const heightMm = (widthMm * h) / w;
  const stroke = ((penMm * w) / widthMm).toFixed(3);
  const r = (n) => Math.round(n * 10) / 10;
  const groups = layers.map((lines, i) => {
    const pen = PENS[i % PENS.length];
    const paths = [];
    // Several subpaths per element keeps files compact; chunks keep editors responsive.
    for (let k = 0; k < lines.length; k += 400) {
      const d = lines.slice(k, k + 400).map((l) => {
        let s = `M${r(l[0])} ${r(l[1])}`;
        for (let j = 2; j < l.length; j += 2) s += `L${r(l[j])} ${r(l[j + 1])}`;
        return s;
      }).join('');
      paths.push(`    <path d="${d}"/>`);
    }
    return `  <g id="layer${i + 1}" inkscape:groupmode="layer" inkscape:label="${i + 1} ${pen.label}" stroke="${pen.stroke}">\n${paths.join('\n')}\n  </g>`;
  });
  const esc = (s) => s.replace(/[<&>]/g, (c) => ({ '<': '&lt;', '&': '&amp;', '>': '&gt;' }[c]));
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"
  width="${widthMm}mm" height="${heightMm.toFixed(2)}mm" viewBox="0 0 ${w} ${h}"
  fill="none" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">
  <title>${esc(title)}</title>
  <desc>${esc(description)}</desc>
${groups.join('\n')}
</svg>
`;
}
