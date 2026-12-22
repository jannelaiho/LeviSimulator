import { RETRO_OUT } from "./retro";

export const RETRO_SKY_FS = `
uniform vec3 uFogCol, uMoonDir;
uniform vec4 uFell;
uniform float uDay, uMoonAmt, uCover;
varying vec3 vDir;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void main() {
  vec3 d = normalize(vDir);
  float el = asin(clamp(d.y, -1.0, 1.0));
  vec3 col = mix(vec3(0.03, 0.035, 0.06), vec3(0.09, 0.13, 0.20), uDay);
  vec3 low = mix(vec3(0.055, 0.08, 0.125), vec3(0.34, 0.41, 0.44), uDay);
  col = mix(low, col, clamp(floor(el / 0.075) * 0.2, 0.0, 1.0));
  vec3 lamp = vec3(0.23, 0.115, 0.05);
  if (el < 0.055) col = mix(col, lamp, 0.4 * (1.0 - uDay));
  if (uMoonAmt > 0.5 && uCover < 0.5 && dot(d, uMoonDir) > 0.9988) col = vec3(0.66, 0.70, 0.67);
  float off = atan(uFell.x * d.z - uFell.y * d.x, uFell.x * d.x + uFell.y * d.z);
  float hump = uFell.z * (1.0 / (1.0 + pow(abs(off + 0.04 * sin(off * 5.0)) / 0.62, 3.2))) + 0.022 + 0.012 * sin(off * 9.0);
  float az = atan(d.z, d.x);
  float ring = 0.0;
  for (int i = 0; i < 4; i++) {
    float o = abs(mod(az - 1.1 - float(i) * 1.62 + 0.4 * sin(float(i) * 2.4) + 3.14159, 6.28318) - 3.14159);
    ring = max(ring, (0.10 - 0.016 * float(i)) / (1.0 + pow(o / (0.42 + 0.07 * float(i)), 3.4)));
  }
  if (el < ring) col = mix(mix(vec3(0.055, 0.08, 0.125), vec3(0.15, 0.205, 0.28), uDay), mix(vec3(0.15, 0.205, 0.28), vec3(0.34, 0.41, 0.44), uDay), step(0.72 + 0.06 * sin(az * 37.0), el / ring));
  if (el < hump) {
    float rel = el / hump;
    col = mix(vec3(0.055, 0.08, 0.125), vec3(0.15, 0.205, 0.28), step(0.125 + 0.012 * sin(off * 41.0) + 0.008 * sin(off * 17.0), el));
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float c = (fi - 1.0) * 0.21 + (rel - 0.9) * (0.10 - 0.13 * fi) + 0.03 * sin(rel * 7.0 + fi * 2.0);
      float w = mix(0.034, 0.010, rel) * uFell.w;
      float r = abs(off - c);
      if (rel < 0.93 - 0.12 * fi && r < w) col = mix(vec3(0.65, 0.70, 0.67), vec3(0.34, 0.41, 0.44), step(0.45, r / w));
      if (rel < 0.93 - 0.12 * fi && abs(r - w * 1.25) < 0.0035 && fract(rel * 13.0 + fi * 0.3) < 0.24) col = vec3(1.0, 0.94, 0.72);
    }
  }
  gl_FragColor = vec4(el < 0.004 ? uFogCol : col, 1.0);
  ${RETRO_OUT}
}`;
