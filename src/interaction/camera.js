// Camera presence: people moving in front of the screen bend the field, as
// in Myron Krueger's Videoplace and teamLab's rooms, without touching it.
//
// The webcam is read at 64×48 in greyscale and never leaves the device.
// Motion is measured per 8×8 block with Lucas–Kanade optical flow, and the
// strongest moving blocks become presence splats with a real direction.

const W = 64;
const H = 48;
const B = 8;               // block size in pixels
const MAX_SPLATS = 4;

// Optical flow for one frame pair. Returns blocks sorted by motion energy:
// { x, y, u, v, energy } in normalised, mirrored, y-up coordinates.
export function blockFlow(prev, cur, w = W, h = H, b = B) {
  const blocks = [];
  for (let by = 0; by + b <= h; by += b) {
    for (let bx = 0; bx + b <= w; bx += b) {
      let sxx = 0, sxy = 0, syy = 0, sxt = 0, syt = 0, energy = 0;
      for (let y = Math.max(1, by); y < Math.min(h - 1, by + b); y++) {
        for (let x = Math.max(1, bx); x < Math.min(w - 1, bx + b); x++) {
          const i = y * w + x;
          const ix = (cur[i + 1] - cur[i - 1]) * 0.5;
          const iy = (cur[i + w] - cur[i - w]) * 0.5;
          const it = cur[i] - prev[i];
          sxx += ix * ix; sxy += ix * iy; syy += iy * iy;
          sxt += ix * it; syt += iy * it;
          energy += it * it;
        }
      }
      const det = sxx * syy - sxy * sxy;
      if (det < 1e-3) continue;
      // Solve [sxx sxy; sxy syy] [u v] = -[sxt syt], in pixels per frame.
      const u = (-syy * sxt + sxy * syt) / det;
      const v = (sxy * sxt - sxx * syt) / det;
      blocks.push({
        x: 1 - (bx + b / 2) / w,           // mirrored, like looking in a mirror
        y: 1 - (by + b / 2) / h,           // image rows run down, the field's y runs up
        u: -Math.max(-4, Math.min(4, u)) / w,
        v: -Math.max(-4, Math.min(4, v)) / h,
        energy: energy / (b * b),
      });
    }
  }
  return blocks.sort((p, q) => q.energy - p.energy);
}

export class CameraPresence {
  constructor() {
    this.on = false;
    this.prev = null;
    this.motion = 0;
  }

  async enable() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('No camera access in this browser.');
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: 'user' },
      audio: false,
    });
    this.video = Object.assign(document.createElement('video'), { muted: true, playsInline: true });
    this.video.srcObject = this.stream;
    await this.video.play();
    this.canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.prev = null;
    this.on = true;
  }

  disable() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video = null;
    this.prev = null;
    this.on = false;
    this.motion = 0;
  }

  // Splats [x, y, dx, dy] for this frame, in the same units as pointer input.
  sample(threshold = 40) {
    if (!this.on || this.video.readyState < 2) return [];
    // Cameras run slower than the display; only compare genuinely new frames.
    if (this.video.currentTime === this.lastTime) return [];
    this.lastTime = this.video.currentTime;
    this.ctx.drawImage(this.video, 0, 0, W, H);
    const rgba = this.ctx.getImageData(0, 0, W, H).data;
    const cur = new Float32Array(W * H);
    for (let i = 0; i < cur.length; i++) cur[i] = rgba[i * 4] * 0.299 + rgba[i * 4 + 1] * 0.587 + rgba[i * 4 + 2] * 0.114;
    const prev = this.prev;
    this.prev = cur;
    if (!prev) return [];
    const blocks = blockFlow(prev, cur);
    const moving = blocks.filter((b) => b.energy > threshold).slice(0, MAX_SPLATS);
    this.motion = Math.min(1, moving.length / MAX_SPLATS);
    return moving.map((b) => [b.x, b.y, b.u * 3, b.v * 3]);
  }
}
