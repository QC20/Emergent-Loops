import { createContext, Program, PingPong } from './gl.js';
import VERT from './shaders/fullscreen.vert.js';
import FIELD from './shaders/field.frag.js';
import PRESENCE from './shaders/presence.frag.js';

const MAX_POINTERS = 4;
const MAX_RINGS = 4;

export class Renderer {
  constructor(canvas) {
    const gl = createContext(canvas);
    if (!gl) throw new Error('WebGL 2 is not available in this browser.');
    this.gl = gl;
    this.canvas = canvas;
    this.field = new Program(gl, VERT, FIELD);
    this.presence = new Program(gl, VERT, PRESENCE);
    this.buffer = new PingPong(gl);
    this.width = 1;
    this.height = 1;
    this.maxDim = Math.min(
      gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),
      ...gl.getParameter(gl.MAX_VIEWPORT_DIMS),
      8192,
    );
    this.ptrData = new Float32Array(MAX_POINTERS * 4);
    this.ringData = new Float32Array(MAX_RINGS * 4);
    this.lost = false;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
  }

  // Set the drawing buffer size in device pixels.
  setSize(w, h) {
    w = Math.max(1, Math.min(Math.round(w), this.maxDim));
    h = Math.max(1, Math.min(Math.round(h), this.maxDim));
    if (w !== this.canvas.width) this.canvas.width = w;
    if (h !== this.canvas.height) this.canvas.height = h;
    this.width = w;
    this.height = h;
  }

  // The presence buffer lives at a fixed, low resolution relative to CSS size.
  setPresenceSize(cssW, cssH) {
    const s = 0.25;
    this.buffer.resize(Math.max(32, Math.round(cssW * s)), Math.max(32, Math.round(cssH * s)));
  }

  stepPresence(pointers, { dt, radius = 0.08 }) {
    const gl = this.gl;
    const buf = this.buffer;
    const n = Math.min(pointers.length, MAX_POINTERS);
    this.ptrData.fill(0);
    for (let i = 0; i < n; i++) this.ptrData.set(pointers[i], i * 4);

    gl.bindFramebuffer(gl.FRAMEBUFFER, buf.write.fbo);
    gl.viewport(0, 0, buf.write.w, buf.write.h);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, buf.read.tex);
    this.presence.use().setAll({
      u_prev: 0,
      u_texel: [1 / buf.read.w, 1 / buf.read.h],
      u_aspect: buf.read.w / buf.read.h,
      u_decay: Math.pow(0.955, dt * 60),
      u_radius: radius,
      u_encoded: buf.format.encoded ? 1 : 0,
      u_count: n,
      u_ptr: this.ptrData,
    });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    buf.swap();
  }

  drawField(uniforms, rings = []) {
    const gl = this.gl;
    this.ringData.fill(0);
    rings.slice(0, MAX_RINGS).forEach((r, i) => this.ringData.set([r.x, r.y, r.radius, r.strength], i * 4));

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.buffer.read.tex);
    this.field.use().setAll({ u_wall: [1, 1, 0, 0], u_plot: 0 }).setAll(uniforms).setAll({
      u_resolution: [this.width, this.height],
      u_presence: 0,
      u_encoded: this.buffer.format.encoded ? 1 : 0,
      u_rings: this.ringData,
    });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // Draw one striation channel in plot mode and read it back. Must run in
  // the same task as the draw, since the drawing buffer is not preserved.
  readChannel(uniforms, rings, channel) {
    const gl = this.gl;
    this.drawField({ ...uniforms, u_plot: channel }, rings);
    const pixels = new Uint8Array(this.width * this.height * 4);
    gl.readPixels(0, 0, this.width, this.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return pixels;
  }
}
