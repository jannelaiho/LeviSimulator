import { RETRO_OUT } from "./retro";

export const RETRO_SKY_FS = `
uniform vec3 uFogCol, uSunDir, uMoonDir;
uniform float uDay, uSunAmt, uMoonAmt, uCover;
uniform vec2 uCloudOff;
varying vec3 vDir;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fell(float a, float s) {
  return 0.5 + 0.25 * sin(a * 3.0 + s) + 0.15 * sin(a * 7.0 + s * 2.3) + 0.085 * sin(a * 13.0 + s * 4.1) + 0.04 * sin(a * 29.0 + s * 1.7);
}
void main() {
  vec3 d = normalize(vDir);
  float az = atan(d.z, d.x);
  float el = asin(clamp(d.y, -1.0, 1.0));
  vec2 px = floor(vec2(az * 512.0 / 6.28318, el * 512.0 / 6.28318) * 1.6);
  float qa = px.x / 1.6 * 6.28318 / 512.0, qe = px.y / 1.6 * 6.28318 / 512.0;
  float e = clamp(qe / 1.1, 0.0, 1.0);
  vec3 top = mix(vec3(0.02, 0.02, 0.10), vec3(0.09, 0.27, 0.74), uDay);
  vec3 mid = mix(vec3(0.07, 0.07, 0.28), vec3(0.36, 0.62, 0.95), uDay);
  vec3 col = e < 0.35 ? mix(uFogCol, mid, e / 0.35) : mix(mid, top, (e - 0.35) / 0.65);
  if (qe > 0.05) {
    vec2 cp = vec2(cos(qa), sin(qa)) / (qe + 0.22) * 1.5 + uCloudOff;
    float n = vnoise(cp * 1.4) * 0.6 + vnoise(cp * 3.3) * 0.4;
    float th = mix(0.6, 0.34, uCover);
    vec3 lit = mix(vec3(0.20, 0.20, 0.42), vec3(1.0, 0.98, 0.94), uDay);
    vec3 shade = mix(vec3(0.12, 0.12, 0.32), vec3(0.70, 0.78, 0.95), uDay);
    if (n > th) col = mix(col, n > th + 0.1 ? lit : shade, 0.55 + 0.35 * uDay);
  }
  float sm = dot(d, uSunDir);
  if (uSunAmt > 0.05) {
    if (sm > 0.9975) col = vec3(1.0, 0.95, 0.62);
    else if (sm > 0.990) col = mix(col, vec3(1.0, 0.85, 0.5), 0.45);
    else if (sm > 0.975) col = mix(col, vec3(1.0, 0.85, 0.5), 0.2);
  }
  float mo = dot(d, uMoonDir);
  if (uMoonAmt > 0.5 && mo > 0.9982) col = hash(px * 0.5) > 0.75 ? vec3(0.75, 0.78, 0.85) : vec3(0.95, 0.96, 0.88);
  for (int i = 0; i < 2; i++) {
    float fi = float(i);
    float h = mix(0.20, 0.11, fi) * smoothstep(0.1, 0.95, fell(qa, 1.7 + fi * 3.9)) + 0.015;
    if (qe < h) {
      float rel = qe / h;
      vec3 rock = mix(mix(vec3(0.10, 0.11, 0.30), vec3(0.42, 0.56, 0.84), uDay), mix(vec3(0.07, 0.08, 0.22), vec3(0.28, 0.42, 0.70), uDay), fi);
      vec3 snow = mix(vec3(0.24, 0.26, 0.50), vec3(0.92, 0.95, 1.0), uDay);
      float side = sin(qa * 47.0 + fi * 3.0) * 0.16 + sin(qa * 131.0) * 0.08;
      float cap = step(0.55 + side + (hash(px) - 0.5) * 0.1, rel);
      vec3 rc = mix(rock, snow, cap * (1.0 - 0.35 * fi));
      rc *= 0.92 + 0.16 * step(0.5, hash(px + 9.0));
      col = mix(uFogCol, rc, clamp(rel * 1.6, 0.0, 1.0) * 0.8);
    }
  }
  gl_FragColor = vec4(qe < 0.012 ? uFogCol : col, 1.0);
  ${RETRO_OUT}
}`;
