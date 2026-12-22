export const ANIME_SKY_MAIN = `
float cumulusTop(float az, float s) {
  float a = 0.5 + 0.5 * sin(az * 2.0 + s);
  float b = 0.5 + 0.5 * sin(az * 5.0 + s * 2.7);
  float c = 0.5 + 0.5 * sin(az * 11.0 + s * 4.3);
  return max(0.0, 0.62 * a * a + 0.42 * b * b * (0.35 + a) + 0.1 * c - 0.3);
}
// a bank of cumulus: overlapping discs shaded as spheres, piled up below a wavy top line. xy = lit amount, coverage; z = height in the cloud
vec3 cumulus(float az, float el, float cells, float s, float tall, vec2 light) {
  vec4 sum = vec4(0.0);
  float topAll = 0.01;
  float n = cells;
  for (int o = 0; o < 3; o++) {
    float size = 6.2831853 / n;
    vec2 q = vec2(az, el) / size;
    vec2 base = floor(q);
    for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
      vec2 c = base + vec2(float(i), float(j));
      vec2 id = vec2(mod(c.x, n), c.y) + s * 7.0 + float(o) * 31.0;
      vec2 ctr = c + 0.5 + 0.55 * (vec2(hash(id), hash(id + 5.3)) - 0.5);
      float rad = 0.62 + 0.33 * hash(id + 9.1);
      float top = tall * cumulusTop(ctr.x * size, s);
      if (ctr.y * size + rad * size * (1.0 - 0.65 * float(o)) > top) continue;
      vec2 rel = (q - ctr) / rad;
      float dd = dot(rel, rel);
      if (dd >= 1.0) continue;
      float z = sqrt(1.0 - dd);
      // neighbouring puffs melt into each other inside the cloud; only the outline stays crisp
      float w = exp((z * rad + hash(id + 2.2) * 0.7 - float(o) * 0.25) * 5.0);
      sum += vec4(vec3(rel, z), 1.0) * w;
      topAll = max(topAll, top);
    }
    n *= 2.0;
  }
  if (sum.w <= 0.0) return vec3(0.0);
  return vec3(dot(normalize(sum.xyz), normalize(vec3(light, 0.35))), 1.0, clamp(el / topAll, 0.0, 1.0));
}
vec3 paintCloud(vec3 col, vec3 k, vec2 wob, float haze) {
  float b = k.x * 0.8 + (vnoise(wob * vec2(26.0, 40.0)) - 0.5) * 0.3 + (vnoise(wob * 90.0) - 0.5) * 0.12 + (k.z - 0.62) * 1.1;
  vec3 mid = mix(uCloudDark, uCloudLit, 0.55);
  vec3 c = mix(uCloudDark, mid, smoothstep(-0.12, 0.0, b));
  c = mix(c, uCloudLit, smoothstep(0.32, 0.4, b));
  c = mix(uHorizon, c, smoothstep(0.0, 0.55, k.z + haze));
  return mix(col, c, k.y);
}
void main() {
  vec3 d = normalize(vDir);
  float el = max(d.y, 0.0);
  float az = atan(d.x, -d.z);
  float e2 = pow(el, 0.55);
  float brush = (vnoise(vec2(az * 9.0, el * 26.0)) - 0.5) * 0.07 + (vnoise(vec2(az * 31.0, el * 70.0)) - 0.5) * 0.025;
  e2 = clamp(e2 + brush * smoothstep(0.03, 0.3, el), 0.0, 1.0);
  vec3 col = e2 < 0.42 ? mix(uHorizon, uMid, smoothstep(0.02, 0.42, e2)) : mix(uMid, uZenith, smoothstep(0.42, 0.95, e2));
  float night = 1.0 - uDay;
  vec3 flat_ = normalize(vec3(d.x, 0.0, d.z) + vec3(0.0, 0.0, 1e-4));
  float south = max(flat_.z, 0.0);
  col += uGlow * uGlowAmt * 0.32 * pow(south, 3.0) * exp(-el * 6.0);
  // milky way: a tilted band of soft light with darker lanes, only on a clear night
  if (night > 0.01) {
    float band = dot(d, normalize(vec3(0.72, 0.42, 0.55)));
    float mw = exp(-band * band * 22.0) * smoothstep(0.05, 0.4, el);
    float lane = vnoise(d.xz * 5.0 + d.y * 3.0) * 0.6 + vnoise(d.xz * 13.0) * 0.4;
    col += mix(vec3(0.10, 0.16, 0.42), vec3(0.42, 0.20, 0.52), lane) * mw * smoothstep(0.25, 0.75, lane) * night * uMoonAmt * 0.55;
  }
  vec3 L = uSunAmt > 0.01 ? uSunDir : uMoonDir;
  vec2 lightP = vec2(atan(L.x, -L.z), asin(clamp(L.y, -1.0, 1.0)));
  vec2 to = lightP - vec2(az, el);
  to.x = mod(to.x + 3.14159265, 6.2831853) - 3.14159265;
  to = to / (length(to) + 0.25) + vec2(0.0, 0.55);
  float drift = uCloudOff.x * 0.06;
  // the sun and moon sit behind the clouds
  float sm = dot(d, uSunDir);
  float up = step(0.0, d.y);
  col += up * uSunAmt * (vec3(1.0, 0.97, 0.86) * smoothstep(0.99955, 0.99965, sm) * 5.0 + vec3(1.0, 0.86, 0.62) * (0.5 * pow(max(sm, 0.0), 220.0) + 0.26 * pow(max(sm, 0.0), 18.0)));
  float m = dot(d, uMoonDir);
  float disc = smoothstep(0.99855, 0.99862, m);
  float sea = smoothstep(0.52, 0.58, vnoise(d.xz * 38.0 + 4.0));
  col = mix(col, mix(vec3(1.0, 0.98, 0.88), vec3(0.82, 0.84, 0.92), sea) * 1.5, disc * uMoonAmt * night);
  col += vec3(0.62, 0.74, 1.0) * uMoonAmt * night * (0.32 * pow(max(m, 0.0), 260.0) + 0.14 * smoothstep(0.985, 0.9852, m) * (1.0 - disc) + 0.06 * smoothstep(0.965, 0.9652, m));
  // brushed cirrus: long dry-brush strokes high up
  if (uCirrus > 0.0 && d.y > 0.1) {
    vec2 hp = vec2(abs(az) * 1.5 + el * 2.0, el * 13.0 - abs(az) * 2.2) + uCloudOff * 0.6;
    float ci = vnoise(hp) * 0.65 + vnoise(hp * vec2(1.7, 3.1) + 3.7) * 0.35;
    float patch_ = smoothstep(0.45, 0.62, vnoise(vec2(abs(az) * 1.3, el * 2.6) + 8.0));
    col = mix(col, uCloudLit, smoothstep(0.54, 0.72, ci) * patch_ * smoothstep(0.1, 0.4, d.y) * uCirrus * 0.55);
  }
  if (d.y > -0.02 && d.y < 0.75) {
    float tall = mix(0.85, 1.6, uCover) * mix(0.55, 1.0, uDay);
    vec2 wob = vec2(az, el);
    if (el < 0.24) col = paintCloud(col, cumulus(az + drift * 0.4 + 1.3, el, 130.0, 5.1, 0.2 * tall, to), wob, 0.08);
    col = paintCloud(col, cumulus(az + drift, el - 0.015, 64.0, 2.4, 0.5 * tall, to), wob, 0.0);
  }
  // flat paper-cut fells, each with one lit snow plane
  if (uRidge > 0.0 && d.y < 0.107) {
    float a2 = atan(d.z, d.x);
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float fh = fell(a2, 1.7 + fi * 3.9);
      float top = mix(0.1, 0.045, fi / 2.0) * (0.35 + 0.65 * mix(fh, smoothstep(0.3, 0.68, fh), 0.7));
      float cover = 1.0 - smoothstep(top - 0.0012, top + 0.0008, d.y);
      float side = fell(a2 + 0.05, 1.7 + fi * 3.9) - fh + (vnoise(vec2(a2 * 40.0, d.y * 160.0 + fi * 9.0)) - 0.5) * 0.12;
      vec3 shadeC = mix(uHorizon, uMid, 0.55 + 0.15 * fi);
      vec3 litC = mix(uHorizon, uCloudLit, 0.8);
      vec3 rc = mix(shadeC, litC, smoothstep(-0.005, 0.005, side) * 0.85);
      rc = mix(uHorizon, rc, smoothstep(0.0, 0.7, d.y / top));
      col = mix(col, rc, cover * uRidge);
    }
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export const ANIME_AURORA_MAIN = `
void main() {
  float u = vUv.x, v = vUv.y;
  float t = uTime + vIdx * 17.0;
  float x = u * 12.0;
  float edge0 = 0.05 + 0.05 * n1(x * 1.1 + t * 0.08);
  float h = v - edge0;
  float streak = 0.55 * n1(x * 5.0 + t * 0.1) + 0.45 * n1(x * 14.0 - t * 0.16);
  float reach = 0.3 + 0.6 * streak * streak;
  float body = smoothstep(0.0, 0.012, h) * (1.0 - smoothstep(reach * 0.35, reach, h));
  float ends = smoothstep(0.0, 0.18, u) * smoothstep(1.0, 0.82, u);
  float band = smoothstep(0.2, 0.55, n1(u * 3.5 + t * 0.025 + vIdx * 5.0));
  float tone = 0.4 + 0.35 * smoothstep(0.42, 0.47, streak) + 0.35 * smoothstep(0.66, 0.7, streak);
  vec3 col = mix(vec3(0.16, 1.0, 0.62), vec3(0.1, 0.72, 1.0), smoothstep(0.1, 0.3, h));
  col = mix(col, vec3(0.78, 0.26, 1.0), smoothstep(0.26, 0.5, h));
  col = mix(vec3(0.85, 1.0, 0.86), col, smoothstep(0.004, 0.03, h));
  gl_FragColor = vec4(col * body * ends * band * tone * uStrength * 0.42, 1.0);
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
  }`;
