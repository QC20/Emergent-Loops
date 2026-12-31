// Minimal WebGL2 helpers: context, programs with typed uniform setters,
// and render targets for feedback buffers. No dependencies.

export function createContext(canvas) {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: false,
    powerPreference: 'high-performance',
  });
  if (!gl) return null;
  // Draw calls need a bound vertex array even when no attributes are used.
  gl.bindVertexArray(gl.createVertexArray());
  return gl;
}

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    const numbered = source.split('\n').map((l, i) => `${String(i + 1).padStart(4)} ${l}`).join('\n');
    gl.deleteShader(shader);
    throw new Error(`Shader compile failed:\n${log}\n${numbered}`);
  }
  return shader;
}

export class Program {
  constructor(gl, vertexSource, fragmentSource) {
    this.gl = gl;
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vertexSource));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragmentSource));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`Program link failed:\n${gl.getProgramInfoLog(program)}`);
    }
    this.program = program;
    this.uniforms = new Map();
    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(program, i);
      const name = info.name.replace(/\[0\]$/, '');
      this.uniforms.set(name, { loc: gl.getUniformLocation(program, info.name), type: info.type });
    }
  }

  use() {
    this.gl.useProgram(this.program);
    return this;
  }

  set(name, value) {
    const u = this.uniforms.get(name);
    if (!u) return this;
    const gl = this.gl;
    switch (u.type) {
      case gl.FLOAT: typeof value === 'number' ? gl.uniform1f(u.loc, value) : gl.uniform1fv(u.loc, value); break;
      case gl.FLOAT_VEC2: gl.uniform2fv(u.loc, value); break;
      case gl.FLOAT_VEC3: gl.uniform3fv(u.loc, value); break;
      case gl.FLOAT_VEC4: gl.uniform4fv(u.loc, value); break;
      case gl.INT:
      case gl.BOOL:
      case gl.SAMPLER_2D: gl.uniform1i(u.loc, value); break;
      default: break;
    }
    return this;
  }

  setAll(values) {
    for (const key in values) this.set(key, values[key]);
    return this;
  }
}

// Pick the best renderable format for a signed feedback buffer.
function candidateFormats(gl) {
  const list = [];
  if (gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')) {
    list.push({ internal: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT, encoded: false });
  }
  list.push({ internal: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, encoded: true });
  return list;
}

function makeTarget(gl, w, h, fmt) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, fmt.internal, w, h, 0, fmt.format, fmt.type, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  if (ok) {
    // Zero in the encoded format is mid-grey.
    const z = fmt.encoded ? 0.5 : 0;
    gl.viewport(0, 0, w, h);
    gl.clearColor(z, z, z, z);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (!ok) {
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(tex);
    return null;
  }
  return { tex, fbo, w, h };
}

function deleteTarget(gl, t) {
  if (!t) return;
  gl.deleteFramebuffer(t.fbo);
  gl.deleteTexture(t.tex);
}

// Two textures that swap roles each frame: read one, write the other.
export class PingPong {
  constructor(gl) {
    this.gl = gl;
    this.formats = candidateFormats(gl);
    this.format = null;
    this.read = null;
    this.write = null;
  }

  resize(w, h) {
    if (this.read && this.read.w === w && this.read.h === h) return;
    this.dispose();
    for (const fmt of this.formats) {
      const a = makeTarget(this.gl, w, h, fmt);
      const b = a && makeTarget(this.gl, w, h, fmt);
      if (a && b) {
        this.read = a;
        this.write = b;
        this.format = fmt;
        return;
      }
      deleteTarget(this.gl, a);
    }
    throw new Error('No renderable texture format for the presence buffer.');
  }

  swap() {
    [this.read, this.write] = [this.write, this.read];
  }

  dispose() {
    deleteTarget(this.gl, this.read);
    deleteTarget(this.gl, this.write);
    this.read = this.write = null;
  }
}
