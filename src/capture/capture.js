// Still and video capture.

export function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function stamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

// Copy the canvas bitmap now. Must be called in the same task as the draw,
// because the WebGL drawing buffer is not preserved.
export function canvasToBlob(canvas, type = 'image/png', quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode the image.'))), type, quality);
  });
}

export function thumbnail(canvas, width = 192) {
  const h = Math.round((width * canvas.height) / canvas.width);
  const c = document.createElement('canvas');
  c.width = width;
  c.height = h;
  c.getContext('2d').drawImage(canvas, 0, 0, width, h);
  return c.toDataURL('image/jpeg', 0.72);
}

const MIME_CANDIDATES = [
  'video/mp4;codecs=avc1.640033',
  'video/mp4;codecs=avc1',
  'video/mp4',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
];

export class LoopRecorder {
  static supported(canvas) {
    return typeof window.MediaRecorder === 'function' && typeof canvas.captureStream === 'function';
  }

  constructor(canvas) {
    this.canvas = canvas;
    this.rec = null;
  }

  start(fps = 60) {
    const mimeType = MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported?.(m)) || '';
    this.mimeType = mimeType || 'video/webm';
    this.chunks = [];
    this.stream = this.canvas.captureStream(fps);
    const pixels = this.canvas.width * this.canvas.height;
    this.rec = new MediaRecorder(this.stream, {
      mimeType: mimeType || undefined,
      videoBitsPerSecond: Math.min(40e6, Math.max(8e6, pixels * 6)),
    });
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.rec.start(250);
  }

  get extension() {
    return this.mimeType.includes('mp4') ? 'mp4' : 'webm';
  }

  stop() {
    return new Promise((resolve) => {
      if (!this.rec) return resolve(null);
      this.rec.onstop = () => {
        this.stream.getTracks().forEach((t) => t.stop());
        resolve(new Blob(this.chunks, { type: this.mimeType.split(';')[0] }));
        this.rec = null;
      };
      this.rec.stop();
    });
  }
}
