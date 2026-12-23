import type { Fog, Scene, Vector2 } from "three";
import { HILL_GLSL } from "../slopeMap";

export function fogReach(out: Vector2, scene: Scene): void {
  const fog = scene.fog as Fog | null;
  if (fog) out.set(fog.near, fog.far);
  else out.set(1e6, 2e6);
}

/** The outline strength that keeps the brush but leaves out the drawn lines, when the player has turned outlines off. */
export const UNLINED = 0.01;

/** Stands in for the outline pass, so painting costs no pass of its own. Writes finished screen colours. */
export const BRUSH_FS = `
precision highp float;
uniform sampler2D tColor, tDepth, tDab;
uniform vec2 uTexel;
uniform vec4 uProj;
uniform vec2 uFog;
uniform mat4 uCamWorld, uViewProj;
uniform float uLight, uLine, uRoom;
varying vec2 vUv;
const float REACH = 0.125;
${HILL_GLSL}
// paint, not film: straight tones and a short shoulder, no bloom and no vignette
vec3 tone(vec3 c) {
  if (any(isnan(c))) return vec3(0.0);
  c = clamp(c * uLight, 0.0, 16.0);
  c = mix(c, 1.0 - 0.3 * exp(-(c - 0.7) / 0.3), step(0.7, c));
  return sRGBTransferOETF(vec4(c, 1.0)).rgb;
}
float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float viewZ(float d) { return (uProj.z * uProj.w) / ((uProj.w - uProj.z) * d - uProj.w); }
float zAt(vec2 uv) { return -viewZ(texture2D(tDepth, uv).r); }
vec3 world(vec2 uv, float z) { return uCamWorld[3].xyz + mat3(uCamWorld) * (vec3((uv * 2.0 - 1.0) * uProj.xy, -1.0) * z); }
float alive(float a) { return step(0.38, a) * step(a, 0.62); }
// smoke, breath and falling snow are painted by hand already
float air(float a) { return step(1.6, a); }
float veil(float z) { return smoothstep(uFog.x, uFog.y, z); }
bool open_(float d) { return d >= 0.99999 || -viewZ(d) >= uFog.y; }

vec3 dab(vec3 raw, vec3 P, vec3 T, vec3 B, vec2 q, vec2 size, float z0, float a0, float loose, out vec4 st) {
  st = texture2D(tDab, q / size);
  vec2 off = (st.rg * 2.0 - 1.0) * REACH * size;
  vec4 cp = uViewProj * vec4(P + T * off.x + B * off.y, 1.0);
  vec2 cuv = cp.xy / cp.w * 0.5 + 0.5;
  if (cuv != clamp(cuv, 0.0, 1.0) || abs(zAt(cuv) - cp.w) > loose * cp.w + 0.06) return raw;
  vec4 c = texture2D(tColor, cuv);
  return abs(c.a - a0) > 0.1 ? raw : tone(c.rgb);
}

vec3 sky(vec2 uv, vec3 raw) {
  vec3 d = normalize(mat3(uCamWorld) * vec3((uv * 2.0 - 1.0) * uProj.xy, -1.0));
  vec2 q = vec2(atan(d.x, -d.z), asin(d.y));
  vec3 best = raw;
  for (int i = 0; i < 2; i++) {
    float size = i == 0 ? 0.62 : 0.27;
    vec4 st = texture2D(tDab, mat2(0.985, 0.174, -0.174, 0.985) * q / size + float(i) * 0.37);
    vec2 off = mat2(0.985, -0.174, 0.174, 0.985) * ((st.rg * 2.0 - 1.0) * REACH * size);
    vec2 c = q + off;
    vec4 cp = uViewProj * vec4(uCamWorld[3].xyz + vec3(sin(c.x) * cos(c.y), sin(c.y), -cos(c.x) * cos(c.y)) * 1000.0, 1.0);
    vec2 cuv = cp.xy / cp.w * 0.5 + 0.5;
    if (cuv != clamp(cuv, 0.0, 1.0) || !open_(texture2D(tDepth, cuv).r)) continue;
    vec4 c0 = texture2D(tColor, cuv);
    if (abs(c0.a - 1.0) > 0.005) continue;
    vec3 k = tone(c0.rgb) * (1.0 + (st.a - 0.5) * 0.035 + (st.b - 0.5) * 0.02);
    best = i == 0 ? k : mix(best, k, smoothstep(0.03, 0.09, abs(lum(best) - lum(raw))));
  }
  return mix(best, raw, smoothstep(0.16, 0.3, abs(lum(best) - lum(raw))));
}

vec3 drawn(vec2 uv, vec3 c0, vec3 raw, float z0) {
  vec2 uRes = 1.0 / uTexel;
  vec2 t = max(1.0, 1.15 * uRes.y / 900.0) / uRes;
  float outside = 0.0, step_ = 0.0, hue = 0.0;
  float w0 = 1.0 / z0;
  vec2 o[4];
  o[0] = vec2(t.x, 0.0); o[1] = vec2(-t.x, 0.0); o[2] = vec2(0.0, t.y); o[3] = vec2(0.0, -t.y);
  float w[4];
  for (int i = 0; i < 4; i++) {
    vec4 s = texture2D(tColor, uv + o[i]);
    w[i] = 1.0 / zAt(uv + o[i]);
    if (air(s.a) > 0.5) { w[i] = w0; continue; }
    outside = max(outside, 1.0 - alive(s.a));
    vec3 dc = abs(s.rgb - c0) / (max(max(s.r, c0.r), max(max(s.g, c0.g), max(s.b, c0.b))) + 0.02);
    hue = max(hue, max(dc.r, max(dc.g, dc.b)));
  }
  float lap = (abs(w[0] + w[1] - 2.0 * w0) + abs(w[2] + w[3] - 2.0 * w0)) / w0;
  step_ = smoothstep(0.018, 0.045, lap);
  float ink = max(max(outside, step_), smoothstep(0.42, 0.62, hue) * 0.8);
  ink *= step(0.05, uLine);
  ink *= (1.0 - 0.75 * smoothstep(14.0, 70.0, z0)) * (1.0 - veil(z0));
  vec3 pen = mix(raw * 0.32, vec3(0.17, 0.13, 0.12), 0.45);
  return mix(raw, pen, ink * 0.88);
}

void main() {
  vec2 uv = vUv, uRes = 1.0 / uTexel;
  vec4 here = texture2D(tColor, uv);
  vec3 raw = tone(here.rgb);
  float a0 = here.a;
  if (air(a0) > 0.5) { gl_FragColor = vec4(raw, 1.0); return; }
  float d0 = texture2D(tDepth, uv).r;
  // what the fog has closed over is part of the sky, or its strokes would still show where it stands
  if (open_(d0)) { gl_FragColor = vec4(sky(uv, raw), 1.0); return; }
  float z0 = -viewZ(d0);
  if (alive(a0) > 0.5) { gl_FragColor = vec4(drawn(uv, here.rgb, raw, z0), 1.0); return; }
  bool tree = a0 > 0.15 && a0 < 0.35;

  vec2 px = max(1.0, 1.5 * uRes.y / 900.0) / uRes;
  float zl = zAt(uv - vec2(px.x, 0.0)), zr = zAt(uv + vec2(px.x, 0.0)), zd = zAt(uv - vec2(0.0, px.y)), zu = zAt(uv + vec2(0.0, px.y));
  vec3 P = world(uv, z0);
  vec3 dx = abs(zr - z0) < abs(z0 - zl) ? world(uv + vec2(px.x, 0.0), zr) - P : P - world(uv - vec2(px.x, 0.0), zl);
  vec3 dy = abs(zu - z0) < abs(z0 - zd) ? world(uv + vec2(0.0, px.y), zu) - P : P - world(uv - vec2(0.0, px.y), zd);
  vec3 N = normalize(cross(dx, dy) + vec3(0.0, 1e-7, 0.0));
  bool ground = abs(N.y) > 0.6;
  vec3 T, B;
  vec2 q;
  float pull = 1.0;
  if (ground && !tree) {
    // indoors the strokes follow the floorboards and the logs
    T = uRoom > 0.5 ? vec3(0.0, 0.0, 1.0) : vec3(0.94, 0.0, 0.34);
    B = uRoom > 0.5 ? vec3(1.0, 0.0, 0.0) : vec3(-0.34, 0.0, 0.94);
    q = vec2(dot(P, T), dot(P, B));
    if (uRoom < 0.5) {
      // on a slope the brush is drawn down the fall line, one dab at a time, so no seam shows where the slope turns
      vec4 lot = texture2D(tDab, P.xz / 5.3);
      vec2 climb = hillAt(P.xz).xy;
      float steep = length(climb);
      if (steep > 0.045 + 0.07 * lot.a) {
        float turn = floor(atan(climb.y, climb.x) / 0.19635 + fract(lot.a * 5.7)) * 0.19635;
        vec2 way = vec2(cos(turn), sin(turn));
        T = vec3(way.x, dot(climb, way), way.y);
        B = vec3(-way.y, dot(climb, vec2(-way.y, way.x)), way.x);
        q = vec2(dot(P.xz, way), dot(P.xz, B.xz));
        pull = 1.7;
      }
    }
  } else {
    // a tree is painted facing the painter: seen from where they stand, so turning the head moves no stroke
    vec3 to = uCamWorld[3].xyz - P;
    float turn = (tree ? atan(to.x, to.z) : atan(N.x, N.z)) / 0.3927;
    turn = floor(turn + (tree ? texture2D(tDab, vec2((P.x + P.z) * 0.7, P.y) / 1.7).a : 0.5)) * 0.3927;
    vec3 across = vec3(cos(turn), 0.0, -sin(turn));
    T = tree ? normalize(across * 0.6 + vec3(0.0, -0.8, 0.0)) : uRoom > 0.5 ? across : vec3(0.0, 1.0, 0.0);
    B = tree ? normalize(across * 0.8 + vec3(0.0, 0.6, 0.0)) : uRoom > 0.5 ? vec3(0.0, 1.0, 0.0) : across;
    q = vec2(dot(P, T), dot(P, B));
  }
  float base = ground ? mix(4.4, 2.4, uRoom) : tree ? 1.1 : 1.5;
  // distant paint needs a bigger brush: dabs change over one at a time, or a seam would travel with the player
  float small_ = clamp(720.0 * uTexel.y, 1.0, 2.0); // a phone picture has half the lines: broader, quieter dabs, or the snow turns to noise
  float far = log2(max(z0, 0.5) * small_ / 5.0), step_ = floor(far + 0.5);
  float size = base * exp2(far > step_ + texture2D(tDab, q / (base * exp2(step_))).a - 0.5 ? step_ : step_ - 1.0);
  vec4 s1, s2;
  float loose = tree ? 0.12 : 0.05;
  vec3 big = dab(raw, P, T, B, q, vec2(size * pull, size), z0, a0, loose, s1);
  float l0 = lum(raw);
  // broad paint first, then a smaller brush where it missed, and the raw drawing only where even that would lose it
  float miss1 = max(abs(lum(big) - l0), 0.6 * max(abs(big.r - raw.r), abs(big.b - raw.b)));
  float first = smoothstep(0.025, 0.07, miss1), miss = miss1;
  vec3 c = big;
  vec4 st = s1;
  if (first > 0.0) {
    vec3 small = dab(raw, P, T, B, q + size * 0.31, vec2(size * pull, size) * 0.42, z0, a0, loose, s2);
    miss = mix(miss1, max(abs(lum(small) - l0), 0.6 * max(abs(small.r - raw.r), abs(small.b - raw.b))), first);
    c = mix(big, small, first);
    if (first > 0.5) st = s2;
  }
  c = mix(c, raw, smoothstep(tree ? 0.2 : 0.07, tree ? 0.5 : 0.2, miss) * (tree ? 0.6 : 0.92));
  float mid = 1.0 - abs(lum(c) * 2.0 - 1.0);
  // a white field shows every accident of the brush: there the paint underneath does the talking
  float calm = ground && uRoom < 0.5 ? mix(1.0, 0.45, smoothstep(0.1, 0.3, lum(raw)) * (1.0 - smoothstep(0.1, 0.25, max(raw.r, max(raw.g, raw.b)) - min(raw.r, min(raw.g, raw.b))))) : 1.0;
  float far_ = 1.0 - smoothstep(150.0, 900.0, z0), seen = 1.0 - veil(z0);
  c *= 1.0 + seen * ((st.a - 0.5) * mix(0.035, 0.17, mid) + (st.b - 0.5) * mix(0.02, 0.05, mid)) * mix(0.35, 1.0, far_) * calm / small_;
  float warm = fract(st.a * 7.31) - 0.5;
  c += vec3(0.022, 0.004, -0.024) * warm * mix(0.35, 1.5, mid) * far_ * seen * calm;
  gl_FragColor = vec4(c, 1.0);
}`;

/** The brush has already chosen every colour, so the last pass only blends away the steps along slanted edges. Level and upright edges stay sharp. */
export const EDGES_FS = `
uniform sampler2D tDiffuse;
varying vec2 vUv;
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
void main() {
  vec2 texel = 1.0 / vec2(textureSize(tDiffuse, 0));
  vec3 m = texture2D(tDiffuse, vUv).rgb;
  float a = lum(texture2D(tDiffuse, vUv + vec2(-0.5, 0.5) * texel).rgb), b = lum(texture2D(tDiffuse, vUv + 0.5 * texel).rgb);
  float c = lum(texture2D(tDiffuse, vUv - 0.5 * texel).rgb), d = lum(texture2D(tDiffuse, vUv + vec2(0.5, -0.5) * texel).rgb);
  float lo = min(lum(m), min(min(a, b), min(c, d))), hi = max(lum(m), max(max(a, b), max(c, d)));
  if (hi - lo > max(0.05, hi * 0.12)) {
#ifdef THIN
    // a twig thinner than a pixel is left as loose dark dots: a dot that no more than one neighbour shares fades into them
    float l0 = lum(m), like = 0.0;
    vec3 around = vec3(0.0);
    for (int i = 0; i < 9; i++) {
      if (i == 4) continue;
      vec3 n = texture2D(tDiffuse, vUv + vec2(float(i % 3 - 1), float(i / 3 - 1)) * texel).rgb;
      around += n / 8.0;
      like += step(lum(n) - l0, 0.4 * (hi - lo));
    }
    if (like < 1.5) {
      gl_FragColor = vec4(mix(m, around, 0.75), 1.0);
      return;
    }
#endif
    vec2 way = vec2((c + d) - (a + b), (a + c) - (b + d));
    way = clamp(way / (min(abs(way.x), abs(way.y)) + (a + b + c + d) * 0.03 + 0.004), -6.0, 6.0) * texel;
    vec3 near = 0.5 * (texture2D(tDiffuse, vUv - way / 6.0).rgb + texture2D(tDiffuse, vUv + way / 6.0).rgb);
    vec3 wide = 0.5 * near + 0.25 * (texture2D(tDiffuse, vUv - way * 0.5).rgb + texture2D(tDiffuse, vUv + way * 0.5).rgb);
    float l = lum(wide);
    m = l < lo || l > hi ? near : wide;
  }
  gl_FragColor = vec4(m, 1.0);
}`;
