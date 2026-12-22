export const HARDBOARD_FS = `
precision highp float;
uniform sampler2D tColor, tDepth, tStroke, tScene;
uniform vec2 uRes;
uniform vec4 uProj;
uniform mat4 uCamWorld, uViewProj;
uniform vec3 uSun;
uniform float uNight, uTime;
varying vec2 vUv;

const vec3 BOARD = vec3(0.475, 0.535, 0.465);
const vec3 LIME = vec3(0.925, 0.93, 0.895);
const vec3 RED = vec3(0.565, 0.165, 0.115);
const vec3 OCHRE = vec3(0.835, 0.585, 0.125);
const vec3 TAR = vec3(0.085, 0.09, 0.085);
const float REACH = 0.125;

float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float viewZ(float d) { return (uProj.z * uProj.w) / ((uProj.w - uProj.z) * d - uProj.w); }
vec3 world(vec2 uv, float z) { return uCamWorld[3].xyz + mat3(uCamWorld) * (vec3((uv * 2.0 - 1.0) * uProj.xy, -1.0) * z); }
float h11(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n1(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h11(i), h11(i + 1.0), f); }
float n2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}

vec3 lay(vec3 under, vec3 paint, float load, vec4 st) {
  float cover = smoothstep(0.0, 0.16, load - (1.0 - st.b) * 0.85);
  return mix(under, paint * (0.93 + 0.14 * st.b), cover);
}

vec3 sky(vec2 uv, vec3 game) {
  vec3 d = normalize(mat3(uCamWorld) * vec3((uv * 2.0 - 1.0) * uProj.xy, -1.0));
  vec2 q = vec2(atan(d.x, -d.z), asin(d.y));
  float size = 1.7;
  vec2 along = uNight < 0.5 ? vec2(0.990, 0.139) : vec2(0.259, 0.966), across = vec2(-along.y, along.x);
  vec4 st = texture2D(tStroke, vec2(dot(q, along), dot(q, across)) / size);
  vec2 off = (st.rg * 2.0 - 1.0) * REACH * size;
  vec2 c = q + along * off.x + across * off.y;
  vec3 col = BOARD * (0.97 + 0.07 * st.b);
  if (uNight < 0.5) {
    float cloud = n2(vec2(c.x * 1.7, c.y * 7.0) + 3.0) * 0.65 + n2(vec2(c.x * 4.0, c.y * 15.0)) * 0.35;
    float load = smoothstep(0.50, 0.78, cloud) * 0.85 + smoothstep(0.30, 0.12, c.y) * 0.22;
    col = lay(col, mix(LIME, BOARD, 0.22), load, st);
    float s = acos(clamp(dot(normalize(vec3(sin(c.x) * cos(c.y), sin(c.y), -cos(c.x) * cos(c.y))), uSun), -1.0, 1.0));
    col = lay(col, OCHRE, step(s, 0.075) * step(0.0, uSun.y), st);
  } else {
    float glow = 0.0;
    for (int i = 0; i < 2; i++) {
      float k = float(i);
      float base = 0.24 + 0.21 * k + 0.085 * sin(c.x * (1.7 + k) + 0.6 + k * 2.4) + 0.03 * sin(c.x * 5.0 + k);
      float h = (c.y - base) / (0.13 + 0.17 * n1(c.x * 7.0 + k * 20.0));
      glow = max(glow, step(-0.12, h) * (1.0 - smoothstep(0.0, 1.0, h)) * smoothstep(0.22, 0.5, n1(c.x * 1.3 + k * 5.0 + 1.0)));
    }
    col = mix(col * 1.12, vec3(0.62, 0.71, 0.58), glow * 0.8);
    col = lay(col, TAR, 1.12 - smoothstep(0.1, 0.62, glow) * 1.1, st);
    vec2 sq = q * 13.0, sid = floor(sq), f = fract(sq) - 0.5 - (vec2(h21(sid + 3.7), h21(sid + 9.1)) - 0.5) * 0.6;
    float r = 0.035 + 0.045 * h21(sid + 2.0);
    float star = step(0.72, h21(sid)) * step(abs(f.x + f.y * 0.4), r) * step(abs(f.y), r * 0.7) * step(glow, 0.1);
    col = mix(col, LIME, star * step(0.16, q.y));
    col = lay(col, OCHRE, smoothstep(0.12, 0.4, game.r - game.b) * 0.9, st);
  }
  return col;
}

vec3 paint(vec2 uv) {
  float d0 = texture2D(tDepth, uv).r;
  if (d0 >= 0.99999) return sky(uv, texture2D(tColor, uv).rgb);
  vec2 px = 1.5 * uRes.y / 900.0 / uRes;
  float z0 = -viewZ(d0);
  float zl = -viewZ(texture2D(tDepth, uv - vec2(px.x, 0.0)).r), zr = -viewZ(texture2D(tDepth, uv + vec2(px.x, 0.0)).r);
  float zd = -viewZ(texture2D(tDepth, uv - vec2(0.0, px.y)).r), zu = -viewZ(texture2D(tDepth, uv + vec2(0.0, px.y)).r);
  vec3 P = world(uv, z0);
  vec3 dx = abs(zr - z0) < abs(z0 - zl) ? world(uv + vec2(px.x, 0.0), zr) - P : P - world(uv - vec2(px.x, 0.0), zl);
  vec3 dy = abs(zu - z0) < abs(z0 - zd) ? world(uv + vec2(0.0, px.y), zu) - P : P - world(uv - vec2(0.0, px.y), zd);
  vec3 N = normalize(cross(dx, dy) + vec3(0.0, 1e-7, 0.0));
  float lap = (abs(1.0 / zl + 1.0 / zr - 2.0 / z0) + abs(1.0 / zd + 1.0 / zu - 2.0 / z0)) * min(z0, min(min(zl, zr), min(zd, zu)));

  float tag0 = texture2D(tScene, uv).a;
  float person = step(0.4, tag0) * step(tag0, 0.6);
  float tree = step(0.15, tag0) * step(tag0, 0.35);
  bool ground = abs(N.y) > 0.6 && person < 0.5;
  vec3 T, B;
  if (ground) {
    T = normalize(vec3(0.94, 0.0, 0.34));
    B = vec3(-0.34, 0.0, 0.94);
  } else {
    T = vec3(0.0, 1.0, 0.0);
    float turn = person > 0.5 ? atan(uCamWorld[2].x, uCamWorld[2].z) : atan(N.x, N.z);
    turn = floor(turn / 0.3927 + 0.5) * 0.3927;
    B = vec3(cos(turn), 0.0, -sin(turn));
  }
  float lod = floor(log2(max(z0, 0.5) / 2.4));
  float size = exp2(lod) * (ground ? 2.6 : 1.7) * mix(1.0, 0.21, person);
  if (!ground && person < 0.5) size *= mix(1.0, 0.6, smoothstep(12.0, 40.0, z0));
  vec2 q = vec2(dot(P, T), dot(P, B));
  vec4 st = texture2D(tStroke, q / size);
  vec2 off = (st.rg * 2.0 - 1.0) * REACH * size;
  vec4 cp = uViewProj * vec4(P + T * off.x + B * off.y, 1.0);
  vec2 cuv = cp.xy / cp.w * 0.5 + 0.5;
  float zc = -viewZ(texture2D(tDepth, cuv).r);
  float tagC = texture2D(tScene, cuv).a;
  if (abs(zc - cp.w) > 0.05 * cp.w + 0.05 || abs(tagC - tag0) > 0.1 || cuv != clamp(cuv, 0.0, 1.0)) cuv = uv;
  vec3 c = texture2D(tColor, cuv).rgb;

  float l = lum(c);
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
  float sat = (mx - mn) / max(mx, 0.03);
  float warm = c.r - c.b;
  float far_ = 1.0 - exp(-max(z0 - 60.0, 0.0) / 900.0);
  float jit = (st.a - 0.5);
  vec3 under = BOARD * mix(1.0, 0.52, uNight) * (0.97 + 0.07 * st.b);

  bool yellow = c.g > c.r * 0.52;
  bool hot = warm > 0.10 && sat > 0.34;
  bool pale = !hot && l > mix(0.24, 0.10, uNight) && sat < 0.52;
  vec3 col;
  if (tree > 0.5) {
    pale = l + jit * 0.08 > mix(0.40, 0.21, uNight);
    col = pale ? lay(TAR, LIME * mix(1.0, 0.62, uNight), 0.95, st) : lay(under, TAR, 1.12 - far_ * 0.5, st);
  } else if (pale || (uNight > 0.5 && ground && l > 0.07)) {
    float light = mix(smoothstep(0.42, 0.66, l + jit * 0.16), smoothstep(0.20, 0.50, l + jit * 0.10), uNight);
    vec3 top = LIME;
    if (uNight > 0.5) top = warm > 0.035 ? OCHRE : LIME * 0.86;
    if (!ground && person < 0.5) light = max(light, 0.45);
    col = lay(under, top, light * 1.05 * (1.0 - far_ * 0.25), st);
    if (l < mix(0.34, 0.12, uNight)) col = lay(col, mix(TAR, BOARD, 0.55) * mix(1.0, 0.6, uNight), 0.62, st);
  } else if (hot) {
    vec3 tin = yellow ? OCHRE : RED;
    float lit = smoothstep(0.05, 0.22, l + jit * 0.06);
    col = lay(TAR, tin, mix(0.62, 1.1, lit), st);
    if (l > 0.62 && yellow) col = lay(col, LIME, 0.6, st);
  } else {
    col = lay(under, TAR, 1.12 - smoothstep(0.05, 0.4, l) * 0.35 - far_ * 0.3, st);
  }
  float gap = smoothstep(0.05, 0.12, lap) * (1.0 - smoothstep(30.0, 110.0, z0));
  return mix(col, BOARD * mix(1.0, 0.62, uNight), gap * 0.9);
}

void main() {
  vec2 o = 0.25 / uRes;
  vec3 c = paint(vUv + o * vec2(1.0, 1.6)) + paint(vUv + o * vec2(-1.6, 1.0)) + paint(vUv + o * vec2(-1.0, -1.6)) + paint(vUv + o * vec2(1.6, -1.0));
  gl_FragColor = vec4(c * 0.25, 1.0);
}`;
