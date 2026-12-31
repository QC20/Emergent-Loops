import NOISE from './noise.glsl.js';

// The Emergent Loops field.
//
// With default uniforms this reproduces the original 2026 piece exactly:
// simplex noise read through polar space (radius + angle wrapped onto a
// circle) layered with a cartesian reading, banded into rings and folded
// into striations with per-channel phase offsets.
//
// Additions are all opt-in through uniforms: true temporal looping,
// domain warping, cosine palettes, presence displacement, sound rings,
// grain and vignette.
export default /* glsl */ `#version 300 es
precision highp float;

uniform vec2  u_resolution;
uniform float u_time;        // time units, already wrapped to [0, u_loop) when looping
uniform float u_loop;        // loop period in time units, 0 = endless
uniform float u_seed;        // radial offset (900 = original)
uniform float u_seedZ;       // offset along the noise z axis
uniform float u_cells;       // ring bands (6)
uniform float u_stripes;     // striation frequency (50)
uniform float u_chroma;      // channel phase offset (0.1)
uniform float u_warp;        // domain warp amount
uniform float u_zoom;
uniform vec2  u_center;      // polar origin offset
uniform float u_tint;        // 0 = original monochrome, 1 = palette
uniform vec3  u_palA;
uniform vec3  u_palB;
uniform vec3  u_palC;
uniform vec3  u_palD;
uniform float u_invert;
uniform float u_grain;
uniform float u_vignette;
uniform float u_veil;        // fade to black, used for seed changes
uniform float u_frame;
uniform sampler2D u_presence;
uniform float u_presenceAmt;
uniform float u_encoded;
uniform vec4  u_rings[4];    // xy = centre (screen space), z = radius, w = strength
uniform vec4  u_wall;        // xy = grid (cols, rows), zw = this tile (col, row from the bottom)
uniform int   u_plot;        // 0 = image, 1..3 = one striation channel, encoded for contour tracing

in vec2 v_uv;
out vec4 colour;

${NOISE}

const float TAU = 6.28318530718;

// The original algorithm, as a function of time so it can be sampled twice.
float field(float r, float theta, float cartY, float t) {
  float x = r + u_seed - t * 0.5;

  // Ring bands. Scroll speed is expressed in original cell units so that
  // changing u_cells rescales the rings smoothly instead of reshuffling them.
  float xScaled = r * u_cells + (u_seed - t * 0.5) * 6.0;
  float id = floor(xScaled);
  float blend = smoothstep(0.80, 1.0, fract(xScaled));
  float smoothId = (id + blend) * 0.16;

  float noiseZ = t * 0.5 + smoothId + u_seedZ;

  // Angle mapped onto a circle so the wrap at 2π has no seam.
  vec2 loop1 = vec2(cos(theta), sin(theta)) * 0.5;
  float z1 = x * 2.0 + noiseZ;
  vec2 loop2 = vec2(cos(cartY), sin(cartY)) * 0.5;
  float z2 = x * 0.5 + 1.0 + noiseZ;

  return snoise(vec3(loop2, z2)) * 0.5 + snoise(vec3(loop1, z1));
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  // Coordinates are taken across the whole wall, so several screens can
  // show adjacent windows of one field. A 1×1 wall is a single screen.
  vec2 wallRes = u_resolution * u_wall.xy;
  vec2 frag = gl_FragCoord.xy + u_wall.zw * u_resolution;
  vec2 screen = (frag - 0.5 * wallRes) / min(wallRes.x, wallRes.y);
  vec2 suv = gl_FragCoord.xy / u_resolution;

  vec4 pres = texture(u_presence, suv);
  if (u_encoded > 0.5) pres = pres * 2.0 - 1.0;

  vec2 uv = screen / u_zoom - u_center;
  uv += pres.xy * u_presenceAmt * 0.4;

  // Domain warp. Its phase moves on a circle so it loops when the field loops.
  if (u_warp > 0.001) {
    float ph = u_loop > 0.0 ? TAU * u_time / u_loop : u_time * 2.0;
    vec2 o = 0.6 * vec2(cos(ph), sin(ph));
    vec2 w = vec2(
      snoise(vec3(uv * 1.3 + o, u_seedZ)),
      snoise(vec3(uv * 1.3 - o + 7.3, u_seedZ + 3.1))
    );
    uv += w * u_warp * 0.25;
  }

  float r = length(uv);
  float theta = atan(uv.y, uv.x);

  float n;
  if (u_loop > 0.0) {
    // Seamless loop: blend the field with itself one period earlier.
    // Dividing by the blend's standard deviation keeps the noise contrast,
    // so the striation density does not breathe across the cycle.
    float w = clamp(u_time / u_loop, 0.0, 1.0);
    float a = field(r, theta, uv.y, u_time);
    float b = field(r, theta, uv.y, u_time - u_loop);
    n = mix(a, b, w) / sqrt((1.0 - w) * (1.0 - w) + w * w);
  } else {
    n = field(r, theta, uv.y, u_time);
  }

  float ng = n * u_stripes;

  // Presence: where someone has passed, the grain bends.
  ng += pres.z * u_presenceAmt * 7.0;

  // Sound rings travelling outward from where they were struck.
  for (int i = 0; i < 4; i++) {
    vec4 ring = u_rings[i];
    if (ring.w <= 0.001) continue;
    float d = length(screen - ring.xy) - ring.z;
    ng += ring.w * 1.2 * exp(-d * d * 180.0);
  }

  float s0 = sin(ng);
  float s1 = sin(ng + u_chroma);
  float s2 = sin(ng + u_chroma * 2.0);

  // Plot mode: write one channel's signed striation value at 16-bit
  // precision so the CPU can trace its zero crossings into vector paths.
  if (u_plot > 0) {
    float s = u_plot == 1 ? s0 : (u_plot == 2 ? s1 : s2);
    float v = clamp(s * 0.5 + 0.5, 0.0, 1.0) * 255.0;
    colour = vec4(floor(v) / 255.0, fract(v), 0.0, 1.0);
    return;
  }

  float aa = max(fwidth(s0), 1e-4);
  vec3 mask = vec3(smoothstep(0.0, aa, s0), smoothstep(0.0, aa, s1), smoothstep(0.0, aa, s2));

  // Cosine palette (Inigo Quilez): a + b * cos(2π(c·t + d)).
  float pt = n * 0.35 + r * 0.25;
  vec3 light = clamp(u_palA + u_palB * cos(TAU * (u_palC * pt + u_palD)), 0.0, 1.0);
  vec3 dark  = clamp(u_palA + u_palB * cos(TAU * (u_palC * (pt + 0.5) + u_palD)), 0.0, 1.0) * 0.18;
  vec3 col = mix(mask, mix(dark, light, mask), u_tint);

  col = mix(col, 1.0 - col, u_invert);

  float vig = smoothstep(1.25, 0.25, length(screen * vec2(0.9, 1.0)));
  col *= mix(1.0, vig, u_vignette);

  // Triangular-distributed grain, plus a tiny dither that removes banding.
  vec2 seed = gl_FragCoord.xy + fract(u_frame * 0.618) * 113.0;
  float g = hash12(seed) + hash12(seed + 17.17) - 1.0;
  col += g * (u_grain * 0.09 + 1.0 / 255.0);

  col *= 1.0 - u_veil;
  colour = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;
