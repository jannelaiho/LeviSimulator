import type * as THREE from "three";
import type { SkyPalette } from "../../world/sky";

type C = THREE.Color;

/** A cold February forenoon after two days of snow, and a moonless-looking blue night. Nothing here leans to violet. */
export function winterAir(p: SkyPalette): void {
  const { NIGHT, TWILIGHT, SUNNY, LOW_SUN, MID_NIGHT, AURORA_LIGHT } = p;
  MID_NIGHT.set("#17303d");
  AURORA_LIGHT.amount = 0;
  NIGHT.zenith.set("#0b1a26");
  NIGHT.horizon.set("#34535c");
  NIGHT.hemiSky.set("#3f6472");
  NIGHT.hemiGround.set("#2f4a54");
  NIGHT.hemiI = 1.15;
  NIGHT.dir.set("#a9c6cc");
  NIGHT.dirI = 0.9;
  TWILIGHT.zenith.set("#2d5670");
  TWILIGHT.horizon.set("#b9c2b2");
  TWILIGHT.hemiSky.set("#87a7b4");
  TWILIGHT.hemiGround.set("#64808c");
  TWILIGHT.dir.set("#ffe3b8");
  SUNNY.zenith.set("#327a92");
  SUNNY.mid.set("#7bb3ba");
  SUNNY.horizon.set("#ecebd2");
  SUNNY.hemiSky.set("#8fb9c6");
  SUNNY.hemiGround.set("#a39f8c");
  SUNNY.hemiI = 1.38;
  SUNNY.dir.set("#fff0cf");
  SUNNY.dirI = 7.2;
  SUNNY.fogFar = 8000;
  LOW_SUN.horizon.set("#f2ebc4");
  LOW_SUN.mid.set("#94bcbd");
  LOW_SUN.zenith.set("#327a90");
  LOW_SUN.hemiSky.set("#84b0c0");
  LOW_SUN.hemiGround.set("#a39c86");
  LOW_SUN.dir.set("#ffe9b8");
  LOW_SUN.glow.set("#fff0c0");
}

export const PAINTED_SKY_MAIN = `
uniform float uDay, uAur;
vec2 cellAt(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float a = 9.0, b = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    vec2 o = vec2(hash(i + g), hash(i + g + 17.3)) * 0.8 + 0.1;
    float d = length(g + o - f);
    if (d < a) { b = a; a = d; } else b = min(b, d);
  }
  return vec2(a, b);
}
// a sheet of altocumulus: small rolls in ranks, torn open in places
float sheet(vec2 p) {
  vec2 w = p + (vec2(vnoise(p * 1.7), vnoise(p * 1.7 + 9.0)) - 0.5) * 0.9;
  vec2 q = mat2(0.94, 0.34, -0.34, 0.94) * w * vec2(1.7, 3.4);
  vec2 c = cellAt(q);
  float roll = 1.0 - smoothstep(0.05, 0.75, c.x);
  float tear = vnoise(p * 0.55 + 3.0) * 0.6 + vnoise(p * 1.3 + 7.0) * 0.4;
  return roll * 0.62 + (vnoise(q * 3.1) - 0.5) * 0.26 + (tear - 0.5) * 1.9;
}
void main() {
  vec3 d = normalize(vDir);
  float el = max(d.y, 0.0), night = 1.0 - uDay;
  float e2 = pow(el, 0.55);
  vec3 col = e2 < 0.38 ? mix(uHorizon, uMid, smoothstep(0.0, 0.38, e2)) : mix(uMid, uZenith, smoothstep(0.38, 0.95, e2));
  vec3 flat_ = normalize(vec3(d.x, 0.0, d.z) + vec3(0.0, 0.0, 1e-4));
  float toSun = max(dot(flat_.xz, normalize(uSunDir.xz + vec2(1e-4))), 0.0);
  col += vec3(0.24, 0.19, 0.06) * uDay * pow(toSun, 2.0) * exp(-el * 7.0);
  float sm = dot(d, uSunDir);
  col = mix(col, vec3(1.35, 1.28, 1.0), uSunAmt * smoothstep(0.9994, 0.9996, sm));
  if (d.y > 0.015) {
    vec2 cp = d.xz / (d.y + 0.10) * 0.92 + uCloudOff * 0.6;
    float cd = sheet(cp);
    float th = mix(0.44, -0.2, uCover);
    float low = smoothstep(0.02, 0.12, d.y);
    float body = smoothstep(th, th + 0.08, cd) * low * mix(uDay, 1.0, uCover);
    if (body > 0.0) {
      vec2 away = normalize(uSunDir.xz + vec2(1e-4));
      float lee = cd - sheet(cp + away * 0.16);
      float lit = smoothstep(-0.05, 0.03, lee);
      float bright = smoothstep(0.09, 0.15, lee);
      vec3 under = mix(uCloudDark, uMid, 0.25);
      vec3 cc = mix(under, uCloudLit, lit * 0.8 + 0.2 * smoothstep(th + 0.4, th + 0.1, cd));
      cc = mix(cc, uCloudLit * 1.06, bright);
      col = mix(col, cc, body * 0.93);
    }
  }
  // the quiet kind of northern light: one still arc, hard along its foot
  if (uAur > 0.01 && d.y > 0.0) {
    float az = atan(d.x, -d.z);
    for (int i = 0; i < 2; i++) {
      float k = float(i);
      float foot = 0.33 + 0.13 * k - 0.15 * pow(az - 0.25, 2.0) + 0.012 * sin(az * 7.0 + k * 2.0 + uCloudOff.x) + 0.02 * vnoise(vec2(az * 9.0, k));
      float up = d.y - foot;
      float ray = 0.6 + 0.4 * vnoise(vec2(az * 46.0 + k * 13.0, uCloudOff.x * 3.0));
      float a = smoothstep(-0.012, 0.008, up) * exp(-max(up, 0.0) * mix(17.0, 9.0, ray)) * (0.55 + 0.45 * ray);
      a *= smoothstep(1.35, 0.7, abs(az - 0.25)) * (1.0 - 0.55 * k);
      col = mix(col, mix(vec3(0.36, 0.60, 0.42), vec3(0.62, 0.80, 0.56), exp(-max(up, 0.0) * 40.0)), a * uAur * 0.72);
    }
  }
  // round old fells: bare white crowns above a dark tree line
  if (uRidge > 0.0 && d.y < 0.13) {
    float az = atan(d.z, d.x);
    vec2 sunFlat = normalize(uSunDir.xz + vec2(1e-4));
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float fh = smoothstep(0.15, 0.85, fell(az, 1.7 + fi * 3.9));
      float top = mix(0.105, 0.042, fi / 2.0) * (0.25 + 0.75 * fh);
      float cover = 1.0 - smoothstep(top - 0.0012, top + 0.001, d.y);
      float rel = d.y / top;
      float slope = fell(az + 0.04, 1.7 + fi * 3.9) - fell(az - 0.04, 1.7 + fi * 3.9);
      float facing = smoothstep(-0.05, 0.05, slope * (flat_.x * sunFlat.y - flat_.z * sunFlat.x) + (vnoise(vec2(az * 60.0, d.y * 160.0)) - 0.5) * 0.06);
      vec3 crown = mix(uCloudDark, uCloudLit * 0.98, facing);
      float line = 0.036 + 0.012 * vnoise(vec2(az * 40.0, fi)) + 0.012 * vnoise(vec2(az * 210.0, fi + 4.0));
      vec3 wood = mix(uMid * 0.62, uCloudDark * vec3(0.62, 0.74, 0.74), 0.6);
      wood = mix(wood, crown, 0.35 * step(0.62, vnoise(vec2(az * 300.0, d.y * 500.0))));
      vec3 rc = mix(wood, crown, smoothstep(line - 0.002, line + 0.002, d.y));
      rc = mix(rc, uHorizon, (0.62 - 0.17 * fi) + 0.25 * smoothstep(0.35, 0.0, rel));
      col = mix(col, rc, cover * uRidge);
    }
  }
  float m = dot(d, uMoonDir);
  col = mix(col, vec3(1.0, 0.98, 0.86), smoothstep(0.99972, 0.99982, m) * uMoonAmt * night);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** How much of the sky the altocumulus sheet fills. */
export const cloudCover = (cloud: number): number => 0.3 + 0.7 * cloud;

export function cloudPaints(lit: C, dark: C, day: number, overcast: number): void {
  lit.setRGB(0.07 + 0.95 * day, 0.105 + 0.87 * day, 0.115 + 0.69 * day);
  dark.setRGB(0.03 + 0.34 * day, 0.052 + 0.46 * day, 0.066 + 0.52 * day);
  lit.multiplyScalar(1 - 0.35 * overcast);
  dark.multiplyScalar(1 - 0.15 * overcast);
}
