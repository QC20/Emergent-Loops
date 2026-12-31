// Photosensitivity analysis after WCAG 2.3.1 (three flashes or below).
//
// A flash is a pair of opposing changes in relative luminance of at least
// 10% of maximum where the darker state is below 0.80, or a pair of opposing
// transitions of saturated red. Content fails when more than three flashes
// (six transitions) fall inside any one-second window over an area of at
// least a quarter of a 10° visual field: 341×256 px on a 1024×768 screen.
//
// The browser samples a grid of cells per frame (mean linear luminance and
// mean "red flash" value per cell). Here cells are pooled into sliding
// regions the size of the critical area, and each region's signal is
// checked for transitions. Pure functions so they can be unit tested.

export const GENERAL = { delta: 0.1, darkMax: 0.8 };
export const RED = { delta: 20, darkMax: Infinity };

// Indices where a qualifying transition completes, using hysteresis so each
// swing between extremes counts once.
export function transitions(signal, { delta, darkMax }) {
  const out = [];
  if (!signal.length) return out;
  let lo = signal[0];
  let hi = signal[0];
  let dir = 0; // +1 rising (tracking a maximum), -1 falling (tracking a minimum)
  for (let i = 1; i < signal.length; i++) {
    const v = signal[i];
    if (dir === 0) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
      if (hi - lo >= delta) {
        const rising = v === hi;
        if (lo < darkMax) out.push(i);
        dir = rising ? 1 : -1;
        lo = hi = v;
      }
    } else if (dir > 0) {
      if (v > hi) hi = v;
      else if (hi - v >= delta) {
        if (v < darkMax) out.push(i);
        dir = -1;
        lo = v;
      }
    } else {
      if (v < lo) lo = v;
      else if (v - lo >= delta) {
        if (lo < darkMax) out.push(i);
        dir = 1;
        hi = v;
      }
    }
  }
  return out;
}

// Most transitions inside any window of `span` seconds.
export function peakRate(indices, times, span = 1) {
  let best = 0;
  let start = 0;
  for (let end = 0; end < indices.length; end++) {
    while (times[indices[end]] - times[indices[start]] >= span) start++;
    best = Math.max(best, end - start + 1);
  }
  return best;
}

// frames: [{ lum: Float32Array(cols*rows), red: Float32Array(cols*rows) }]
// Region size in cells covers the critical area for the sampled resolution.
export function analyse(frames, times, { cols, rows, regionCols, regionRows, stride = 2 }) {
  let worst = { general: 0, red: 0, at: null };
  for (let ry = 0; ry + regionRows <= rows; ry += stride) {
    for (let rx = 0; rx + regionCols <= cols; rx += stride) {
      const lum = new Float64Array(frames.length);
      const red = new Float64Array(frames.length);
      frames.forEach((f, k) => {
        let l = 0;
        let r = 0;
        for (let y = ry; y < ry + regionRows; y++) {
          for (let x = rx; x < rx + regionCols; x++) {
            l += f.lum[y * cols + x];
            r += f.red[y * cols + x];
          }
        }
        const n = regionCols * regionRows;
        lum[k] = l / n;
        red[k] = r / n;
      });
      const g = peakRate(transitions(lum, GENERAL), times);
      const rr = peakRate(transitions(red, RED), times);
      if (g > worst.general || rr > worst.red) {
        worst = { general: Math.max(g, worst.general), red: Math.max(rr, worst.red), at: [rx, ry] };
      }
    }
  }
  // More than three flashes means more than six transitions per second.
  return { ...worst, pass: worst.general <= 6 && worst.red <= 6 };
}
