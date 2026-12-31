// Presence buffer: a low-resolution feedback texture that remembers where
// people (or the autopilot) have moved. Each frame it diffuses, decays and
// receives new splats. RG = displacement, B = energy.
export default /* glsl */ `#version 300 es
precision highp float;

uniform sampler2D u_prev;
uniform vec2  u_texel;
uniform float u_aspect;
uniform float u_decay;
uniform float u_radius;
uniform float u_encoded;   // 1.0 when the buffer is RGBA8 and needs packing
uniform int   u_count;
uniform vec4  u_ptr[4];    // xy = position (0..1), zw = velocity

in vec2 v_uv;
out vec4 outColor;

vec4 decode(vec4 c) { return u_encoded > 0.5 ? c * 2.0 - 1.0 : c; }
vec4 encode(vec4 c) { return u_encoded > 0.5 ? c * 0.5 + 0.5 : c; }
vec4 at(vec2 o) { return decode(texture(u_prev, v_uv + o * u_texel)); }

void main() {
  vec4 c = at(vec2(0.0));
  vec4 blur = (at(vec2(1.0, 0.0)) + at(vec2(-1.0, 0.0)) + at(vec2(0.0, 1.0)) + at(vec2(0.0, -1.0))) * 0.25;
  c = mix(c, blur, 0.4) * u_decay;

  for (int i = 0; i < 4; i++) {
    if (i >= u_count) break;
    vec4 p = u_ptr[i];
    vec2 d = v_uv - p.xy;
    d.x *= u_aspect;
    float f = exp(-dot(d, d) / (u_radius * u_radius));
    c.xy += p.zw * f;
    c.z  += min(length(p.zw) * 4.0, 0.6) * f;
  }

  outColor = encode(clamp(c, -1.0, 1.0));
}
`;
