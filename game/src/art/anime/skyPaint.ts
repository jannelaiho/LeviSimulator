export const ANIME_SKY_MAIN = `
uniform float uDay, uLid, uVeil, uBand;
float fell(float a, float s) {
  float h = 0.5 * sin(a * 3.0 + s) + 0.3 * sin(a * 7.0 + s * 2.3) + 0.17 * sin(a * 13.0 + s * 4.1) + 0.08 * sin(a * 29.0 + s * 1.7);
  return h * 0.5 + 0.5;
}
// overcast is one flat lid drawn over the sky: it slides down from overhead and leaves a strip open along the fells
vec3 lid(vec3 col, vec3 d, float az, float drift) {
  // noise sampled on a circle, so the edge meets itself behind the player
  vec2 around = normalize(d.xz + vec2(1e-4));
  float tilt = 0.06 * sin(az + 0.8) + 0.05 * sin(az * 2.0 - drift * 0.6) + 0.02 * sin(az * 5.0 + drift);
  float torn = (vnoise(around * 9.0 + 40.0) - 0.5) * 0.035 + (vnoise(around * 34.0 + 110.0) - 0.5) * 0.012;
  float edge = mix(1.3, 0.17, uLid) + tilt * uLid + torn - 0.4 * uVeil;
  float over = d.y - edge;
  float w = max(fwidth(d.y), 0.0008);
  vec2 p = d.xz / (max(d.y, 0.0) + 0.16) + vec2(drift * 1.6, drift * 0.5) + 60.0;
  float k = vnoise(p * vec2(0.9, 3.1)) * 0.62 + vnoise(p * vec2(2.3, 8.7) + 5.0) * 0.38;
  float kw = max(fwidth(k), 0.004);
  vec3 c = mix(uCloudDark, uCloudLit, smoothstep(0.56 - kw, 0.56 + kw, k));
  float lip = 0.018 + 0.03 * vnoise(around * 15.0 + 70.0);
  c = mix(mix(uCloudLit, uHorizon, 0.38), c, smoothstep(lip - w, lip + w, over));
  // the far end of the lid sinks into the falling snow in one cut
  c = mix(c, uHorizon, uVeil * smoothstep(0.16 + w, 0.16 - w, d.y + torn));
  return mix(col, c, smoothstep(-w, w, over));
}
// a stencilled cloud bar: a long lens cut hard along its top, with ragged strokes trailing under it
vec3 bars(vec3 col, float az, float el, float drift) {
  for (int i = 0; i < 9; i++) {
    float fi = float(i);
    vec2 id = vec2(fi, 3.7);
    float y = 0.05 + 0.075 * fi + 0.03 * hash(id);
    float x = mod(az - drift * (1.0 + 0.2 * fi) - hash(id + 1.3) * 6.2831853 + 3.14159265, 6.2831853) - 3.14159265;
    float len = 0.9 + 1.1 * hash(id + 2.9);
    float t = x / len;
    if (abs(t) >= 1.0) continue;
    float lens = pow(1.0 - t * t, 0.7);
    float h = (0.012 + 0.028 * hash(id + 4.1)) * (0.7 + 0.12 * fi) * lens;
    float ly = el - y - 0.05 * x * (hash(id + 6.0) - 0.3);
    float torn = vnoise(vec2(x * 7.0 + fi * 9.0, ly * 160.0)) * 0.7 + vnoise(vec2(x * 23.0, ly * 420.0 + fi)) * 0.3;
    float top = smoothstep(h + 0.0008, h - 0.0008, ly + (vnoise(vec2(x * 16.0, fi)) - 0.5) * h * 0.9);
    float under = smoothstep(-0.1, 0.1, ly / max(h, 1e-4) + 1.3 - torn * 1.9);
    float m = top * under;
    float rim = smoothstep(h * 0.35, h * 0.5, ly + (torn - 0.5) * h);
    col = mix(col, mix(uCloudDark, uCloudLit, rim), m);
  }
  return col;
}
void main() {
  vec3 d = normalize(vDir);
  float el = max(d.y, 0.0);
  float az = atan(d.x, -d.z);
  float e2 = pow(el, 0.55);
  vec3 col = e2 < 0.42 ? mix(uHorizon, uMid, smoothstep(0.02, 0.42, e2)) : mix(uMid, uZenith, smoothstep(0.42, 0.95, e2));
  float night = 1.0 - uDay;
  vec3 flat_ = normalize(vec3(d.x, 0.0, d.z) + vec3(0.0, 0.0, 1e-4));
  if (uBand > 0.0) {
    // before sunrise and after sunset the sky is three flat washes, the lowest one tallest where the sun is
    float wash = (vnoise(flat_.xz * 6.0 + 50.0) - 0.5) * 0.03 + (vnoise(flat_.xz * 27.0 + 90.0) - 0.5) * 0.008;
    float side = 0.5 + 0.5 * cos(az - 3.14159265);
    float w = max(fwidth(d.y), 0.0008);
    float low = 0.05 + 0.16 * side * side + wash;
    vec3 flatSky = mix(uHorizon, uMid, smoothstep(low - w, low + w, d.y));
    float high = low + 0.24 + wash * 2.0;
    flatSky = mix(flatSky, uZenith, smoothstep(high - w, high + w, d.y));
    col = mix(col, flatSky, uBand);
  }
  float south = max(flat_.z, 0.0);
  col += uGlow * uGlowAmt * 0.32 * pow(south, 3.0) * exp(-el * 6.0);
  float drift = uCloudOff.x * 0.06;
  // the sun and moon sit behind the clouds
  float sm = dot(d, uSunDir);
  float up = step(0.0, d.y);
  col += up * uSunAmt * (vec3(1.0, 0.97, 0.86) * smoothstep(0.99955, 0.99965, sm) * 5.0 + vec3(1.0, 0.86, 0.62) * (0.7 * pow(max(sm, 0.0), 700.0)));
  float m = dot(d, uMoonDir);
  float disc = smoothstep(0.99855, 0.99862, m);
  float sea = smoothstep(0.52, 0.58, vnoise(d.xz * 38.0 + 4.0));
  col = mix(col, mix(vec3(1.0, 0.98, 0.88), vec3(0.82, 0.84, 0.92), sea) * 1.5, disc * uMoonAmt * night);
  if (d.y > 0.0 && uLid < 0.98) col = mix(bars(col, az, el, drift), col, uLid);
  if (uLid > 0.0) {
    col = mix(col, uHorizon, uLid * smoothstep(0.5, 0.25, d.y));
    col = lid(col, d, az, drift);
  }
  // flat paper-cut fells, each with one lit snow plane
  if (uRidge > 0.0 && d.y < 0.18) {
    float a2 = atan(d.z, d.x);
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float fh = fell(a2, 1.7 + fi * 3.9);
      float top = mix(0.17, 0.06, fi / 2.0) * (0.35 + 0.65 * mix(fh, smoothstep(0.3, 0.8, fh), 0.35));
      float cover = 1.0 - smoothstep(top - 0.0012, top + 0.0008, d.y);
      float side = fell(a2 + 0.05, 1.7 + fi * 3.9) - fh + (abs(fract(a2 * 19.0 + d.y * 24.0 + fi * 0.37) - 0.5) - 0.25) * 0.09 + (vnoise(vec2(a2 * 60.0, d.y * 90.0)) - 0.5) * 0.03;
      vec3 shadeC = mix(uCloudDark, uMid, 0.5 - 0.22 * fi);
      vec3 litC = mix(uMid, uCloudLit, 0.9);
      vec3 rc = mix(shadeC, litC, smoothstep(-0.005, 0.005, side));
      rc = mix(uHorizon, rc, 0.45 + 0.5 * smoothstep(0.0, 0.6, d.y / top));
      col = mix(col, rc, cover * uRidge);
    }
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export const ANIME_AURORA_MAIN = `
uniform float uNoAurora, uEvent;
void main() {
  float u = vUv.x, v = vUv.y;
  float t = uTime + vIdx * 17.0;
  float x = u * 12.0;
  float h = v - 0.04 - 0.05 * n1(x * 0.9 + t * 0.06);
  // blades of one green paint, lit from behind: hard at the foot, airbrushed out at the tip
  float cell = floor(x * 7.0);
  float tall = 0.2 + (0.7 + 0.1 * uEvent) * pow(n1(cell * 0.37 + floor(t * 0.7) * 0.05), mix(2.0, 1.1, uEvent));
  float body = smoothstep(0.0, 0.006, h) * (1.0 - smoothstep(tall * 0.2, tall, h));
  float hot = smoothstep(0.03, 0.026, h);
  float only = step(vIdx, 0.5) * smoothstep(0.02, 0.2, u) * smoothstep(0.98, 0.8, u);
  vec3 col = mix(vec3(0.3, 0.85, 0.3), vec3(0.95, 1.0, 0.7) * 1.5, hot);
  gl_FragColor = vec4(col * body * only * uStrength * (0.8 + 0.8 * uEvent) * (1.0 - uNoAurora), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export const ANIME_STAR_FRAGMENT = `
  uniform float uAlpha;
  varying float vB;
  void main() {
    vec2 c = abs(gl_PointCoord - 0.5) * 2.0;
    float dot_ = smoothstep(0.34, 0.2, length(c));
    float cross_ = smoothstep(0.05, 0.0, c.x * c.y) * smoothstep(1.0, 0.1, max(c.x, c.y));
    gl_FragColor = vec4(mix(vec3(0.75, 0.86, 1.0), vec3(1.0, 0.95, 0.85), fract(vB * 9.0)) * vB * (dot_ + 0.7 * cross_) * uAlpha * 1.3, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
