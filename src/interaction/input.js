// Pointer, touch, wheel and device-tilt input, plus the autopilot "ghost"
// that wanders through the field when nobody is around.

const TAP_MS = 260;
const TAP_DIST = 0.012;

export class Input {
  constructor(canvas, { onTap, onActivity } = {}) {
    this.canvas = canvas;
    this.onTap = onTap || (() => {});
    this.onActivity = onActivity || (() => {});
    this.pointers = new Map();
    this.splats = [];
    this.scrub = 0;
    this.zoomDelta = 0;
    this.lastActivity = performance.now();
    this.tilt = { enabled: false, x: 0, y: 0 };
    this.ghostT = Math.random() * 100;
    this.ghostPrev = null;

    const opts = { passive: false };
    canvas.addEventListener('pointerdown', (e) => this.down(e), opts);
    window.addEventListener('pointermove', (e) => this.move(e), { passive: true });
    window.addEventListener('pointerup', (e) => this.up(e));
    window.addEventListener('pointercancel', (e) => this.up(e, true));
    canvas.addEventListener('wheel', (e) => this.wheel(e), opts);
  }

  get idleSeconds() {
    return (performance.now() - this.lastActivity) / 1000;
  }

  activity() {
    this.lastActivity = performance.now();
    this.onActivity();
  }

  norm(e) {
    const r = this.canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: 1 - (e.clientY - r.top) / r.height };
  }

  down(e) {
    e.preventDefault();
    this.canvas.setPointerCapture?.(e.pointerId);
    const p = this.norm(e);
    this.pointers.set(e.pointerId, { ...p, t: performance.now(), startX: p.x, startY: p.y, startT: performance.now(), pressed: true });
    this.activity();
  }

  move(e) {
    const p = this.norm(e);
    if (p.x < -0.1 || p.x > 1.1 || p.y < -0.1 || p.y > 1.1) return;
    const now = performance.now();
    const prev = this.pointers.get(e.pointerId);
    if (prev) {
      const dx = p.x - prev.x;
      const dy = p.y - prev.y;
      if (dx || dy) this.splats.push([p.x, p.y, dx * 3, dy * 3]);
      Object.assign(prev, p, { t: now });
    } else if (e.pointerType === 'mouse') {
      // Hovering mice count as presence too.
      this.pointers.set(e.pointerId, { ...p, t: now, pressed: false });
    }
    this.activity();
  }

  up(e, cancelled = false) {
    const prev = this.pointers.get(e.pointerId);
    if (!prev) return;
    if (prev.pressed && !cancelled) {
      const dist = Math.hypot(prev.x - prev.startX, prev.y - prev.startY);
      if (performance.now() - prev.startT < TAP_MS && dist < TAP_DIST) this.onTap(prev.x, prev.y);
    }
    if (e.pointerType === 'mouse') prev.pressed = false;
    else this.pointers.delete(e.pointerId);
  }

  wheel(e) {
    e.preventDefault();
    const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    // Pinch on trackpads arrives as ctrl+wheel. Shift+wheel zooms too.
    if (e.ctrlKey || e.shiftKey) this.zoomDelta += -d * 0.0025;
    else this.scrub += d * 0.0004;
    this.activity();
  }

  // Collect this frame's splats (at most 4, merged when there are more).
  takeSplats() {
    const s = this.splats;
    this.splats = [];
    if (s.length <= 4) return s;
    const out = [];
    const per = Math.ceil(s.length / 4);
    for (let i = 0; i < s.length; i += per) {
      const chunk = s.slice(i, i + per);
      const last = chunk[chunk.length - 1];
      out.push([last[0], last[1], chunk.reduce((a, c) => a + c[2], 0), chunk.reduce((a, c) => a + c[3], 0)]);
    }
    return out;
  }

  takeScrub() {
    const v = this.scrub;
    this.scrub = 0;
    return v;
  }

  takeZoom() {
    const v = this.zoomDelta;
    this.zoomDelta = 0;
    return v;
  }

  // A slow wandering point that leaves faint traces while the room is empty.
  // Pass `at` to drive it from a shared clock instead of its own.
  ghost(dt, strength, at = null) {
    if (at != null) this.ghostT = at;
    else this.ghostT += dt * 0.11;
    const t = this.ghostT;
    const x = 0.5 + 0.32 * Math.sin(t * 1.3 + Math.sin(t * 0.37) * 1.7);
    const y = 0.5 + 0.3 * Math.sin(t * 0.9 + 1.1 + Math.cos(t * 0.23) * 1.3);
    const prev = this.ghostPrev || { x, y };
    this.ghostPrev = { x, y };
    return [x, y, (x - prev.x) * 3 * strength, (y - prev.y) * 3 * strength];
  }

  // Device tilt moves the polar centre. iOS needs a permission prompt that
  // must come from a user gesture, so this is called from a button.
  async enableTilt() {
    const DOE = window.DeviceOrientationEvent;
    if (!DOE) throw new Error('Tilt is not available on this device.');
    if (typeof DOE.requestPermission === 'function') {
      const res = await DOE.requestPermission();
      if (res !== 'granted') throw new Error('Tilt permission was declined.');
    }
    if (!this.onOrient) {
      this.onOrient = (e) => {
        if (e.gamma == null) return;
        this.tilt.x = Math.max(-1, Math.min(1, e.gamma / 45));
        this.tilt.y = Math.max(-1, Math.min(1, (e.beta - 45) / 45));
      };
    }
    window.addEventListener('deviceorientation', this.onOrient);
    this.tilt.enabled = true;
  }

  disableTilt() {
    if (this.onOrient) window.removeEventListener('deviceorientation', this.onOrient);
    this.tilt = { enabled: false, x: 0, y: 0 };
  }
}
