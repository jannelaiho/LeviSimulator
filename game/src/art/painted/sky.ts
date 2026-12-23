import * as THREE from "three";
import type { ArtSkyFrame } from "../hooks";
import { MOON_GLSL } from "../moonDisc";
import { eventStrength, NORTHERN_LIGHTS_GLSL, NorthernLights } from "../northernLights";

interface Mood {
  zenith: THREE.Color;
  mid: THREE.Color;
  horizon: THREE.Color;
  cloudLit: THREE.Color;
  cloudDark: THREE.Color;
  air: THREE.Color;
  bounce: THREE.Color;
  sun: THREE.Color;
  /** Low light along the horizon on the sun's side, as light added to the sky. */
  glow: THREE.Color;
  airI: number;
  sunI: number;
}

const COLORS = ["zenith", "mid", "horizon", "cloudLit", "cloudDark", "air", "bounce", "sun", "glow"] as const;

const mood = (hex: Record<(typeof COLORS)[number], string>, airI: number, sunI: number): Mood => {
  const m = { airI, sunI } as Mood;
  for (const k of COLORS) m[k] = new THREE.Color(hex[k]);
  return m;
};

/** Clear air, by the height of the sun. */
const NIGHT = mood(
  {
    zenith: "#0b1a26",
    mid: "#17303d",
    horizon: "#34535c",
    cloudLit: "#4b5b5f",
    cloudDark: "#304049",
    air: "#4a7083",
    bounce: "#3a5866",
    sun: "#a9c6cc",
    glow: "#000000",
  },
  1.7,
  1.35,
);
const BLUE_HOUR = mood(
  {
    zenith: "#1d3f50",
    mid: "#456f7d",
    horizon: "#aebca8",
    cloudLit: "#7d9395",
    cloudDark: "#456170",
    air: "#6d93a1",
    bounce: "#4f6f7a",
    sun: "#c3cfc4",
    glow: "#3c3a1e",
  },
  1.75,
  0.75,
);
const SUNRISE = mood(
  {
    zenith: "#3b6879",
    mid: "#86a5a8",
    horizon: "#dedab8",
    cloudLit: "#d8d6c2",
    cloudDark: "#6f8895",
    air: "#7fa3b0",
    bounce: "#7b8a88",
    sun: "#ffe5b4",
    glow: "#a08a48",
  },
  1.5,
  1.9,
);
const FORENOON = mood(
  {
    zenith: "#327189",
    mid: "#79aab8",
    horizon: "#dddec7",
    cloudLit: "#e1decd",
    cloudDark: "#90a8b3",
    air: "#96bbcb",
    bounce: "#9d9e96",
    sun: "#ffeecd",
    glow: "#75683b",
  },
  1.7,
  5.2,
);

/** The same hours under a closed lid of cloud. */
const NIGHT_LID = mood(
  {
    zenith: "#18232b",
    mid: "#22303a",
    horizon: "#33434d",
    cloudLit: "#3a4a54",
    cloudDark: "#1f2b34",
    air: "#567080",
    bounce: "#465a66",
    sun: "#9fb0ae",
    glow: "#000000",
  },
  2.7,
  0.55,
);
const DUSK_LID = mood(
  {
    zenith: "#3c4f57",
    mid: "#53676c",
    horizon: "#7d8a83",
    cloudLit: "#74837f",
    cloudDark: "#46585e",
    air: "#7e959a",
    bounce: "#5f6e70",
    sun: "#bcc4bb",
    glow: "#000000",
  },
  1.8,
  0.35,
);
const DAY_LID = mood(
  {
    zenith: "#7d8f95",
    mid: "#97a5a7",
    horizon: "#d0d0bd",
    cloudLit: "#b4bdb9",
    cloudDark: "#71848b",
    air: "#cdd4d2",
    bounce: "#a9aca4",
    sun: "#eceade",
    glow: "#000000",
  },
  2.3,
  0.7,
);

/** After noon the same low sun paints everything browner and deeper than in the morning. */
const EVENING = {
  zenith: new THREE.Color("#1b3040"),
  mid: new THREE.Color("#4c6169"),
  horizon: new THREE.Color("#bf9f74"),
  cloudLit: new THREE.Color("#ab957a"),
  glow: new THREE.Color("#94643a"),
};
const FALLING = { night: new THREE.Color("#404b50"), dusk: new THREE.Color("#8d9a96"), day: new THREE.Color("#c4c8c0") };
const DRIVEN = { night: new THREE.Color("#28353a"), dusk: new THREE.Color("#53646a"), day: new THREE.Color("#8d9a9a") };
const WHITE = { night: new THREE.Color("#4d5a5e"), dusk: new THREE.Color("#a3afad"), day: new THREE.Color("#d2d6d1") };
const HAZE = new THREE.Color("#f4d1a7").multiplyScalar(0.84);
const HEAVY_M = 170;
const STORM_M = 56;
const WHITEOUT_M = 40;

const blank = (): Mood => {
  const m = { airI: 0, sunI: 0 } as Mood;
  for (const k of COLORS) m[k] = new THREE.Color();
  return m;
};
const open = blank();
const lid = blank();
const veil = new THREE.Color();

function towards(m: Mood, to: Mood, k: number): void {
  for (let i = 0; i < COLORS.length; i++) m[COLORS[i]].lerp(to[COLORS[i]], k);
  m.airI += (to.airI - m.airI) * k;
  m.sunI += (to.sunI - m.sunI) * k;
}

function through(from: { night: THREE.Color; dusk: THREE.Color; day: THREE.Color }, dusk: number, day: number): THREE.Color {
  return veil.copy(from.night).lerp(from.dusk, dusk).lerp(from.day, day);
}

/** What a white thing in the air looks like: turned to the light, turned away from it, and a flake against the ground and against the sky, and the air of a storm. */
export const airLight = {
  uAirLit: { value: new THREE.Color() },
  uAirShade: { value: new THREE.Color() },
  uFlake: { value: new THREE.Color() },
  uFlakeHigh: { value: new THREE.Color() },
  uVeil: { value: new THREE.Color() },
};
const NIGHT_FLAKE = new THREE.Color("#a3a698");

const step = THREE.MathUtils.smoothstep;

export const lights = new NorthernLights();
let eventLights: THREE.IUniform = { value: 0 };
const tonight = { weather: 0, event: 0 };

export function lightsFromEvent(amount: THREE.IUniform): void {
  eventLights = amount;
}

export const moveLights = (dt: number, outdoor: boolean): void => lights.update(dt, tonight.weather, tonight.event, outdoor);

/** Every sky is mixed from the seven moods above; nothing of the game's own sky colours is left. */
export function paintSky(sky: ArtSkyFrame, storm: number, whiteout: number): void {
  const u = sky.uniforms;
  const dusk = sky.twilight;
  const rise = step(sky.sunDeg, -5, 1);
  const day = Math.max(step(sky.sunDeg, 1, 10), step(sky.sun, 0.7, 1));
  const falling = step(sky.snow, 0, 0.65);
  tonight.weather = sky.aurora;
  tonight.event = eventStrength(eventLights.value);
  const parted = step(Math.max(tonight.weather, tonight.event), 0.05, 0.35) * (1 - falling);
  const closed = step(sky.cloud, 0.2, 0.46) * (1 - 0.92 * parted);

  towards(open, NIGHT, 1);
  towards(open, BLUE_HOUR, dusk);
  towards(open, SUNRISE, rise);
  const evening = step(sky.hours, 12, 14) * (1 - step(sky.hours, 22, 24)) * dusk;
  open.zenith.lerp(EVENING.zenith, evening * 0.7);
  open.mid.lerp(EVENING.mid, evening * 0.6);
  open.horizon.lerp(EVENING.horizon, evening * 0.75);
  open.cloudLit.lerp(EVENING.cloudLit, evening * 0.7);
  open.glow.lerp(EVENING.glow, evening * 0.8);
  towards(open, FORENOON, day);
  towards(lid, NIGHT_LID, 1);
  towards(lid, DUSK_LID, dusk);
  towards(lid, DAY_LID, Math.max(step(sky.sunDeg, -4, 5), day));
  towards(open, lid, closed);

  const light = Math.max(rise, day);
  through(FALLING, dusk, light);
  open.zenith.lerp(veil, falling * 0.8);
  open.mid.lerp(veil, falling * 0.85);
  open.horizon.lerp(veil, falling * 0.9);
  open.cloudLit.lerp(veil, falling * 0.7);
  open.cloudDark.lerp(veil, falling * 0.7);
  through(DRIVEN, dusk, light);
  open.zenith.lerp(veil, storm * 0.8);
  open.mid.lerp(veil, storm);
  open.horizon.lerp(veil, storm);
  open.cloudLit.lerp(veil, storm * 0.75);
  open.cloudDark.lerp(veil, storm * 0.55);

  through(WHITE, dusk, light);
  open.zenith.lerp(veil, whiteout);
  open.mid.lerp(veil, whiteout);
  open.horizon.lerp(veil, whiteout);
  open.cloudLit.lerp(veil, whiteout);
  open.cloudDark.lerp(veil, whiteout);

  u.uZenith.value.copy(open.zenith);
  u.uMid.value.copy(open.mid);
  u.uHorizon.value.copy(open.horizon);
  u.uCloudLit.value.copy(open.cloudLit);
  u.uCloudDark.value.copy(open.cloudDark);
  u.uGlow.value.copy(open.glow);
  u.uCover.value = 0.3 + 0.7 * sky.cloud;
  u.uDay.value = 0.75 * dusk;
  u.uLid.value = closed;
  u.uSunUp.value = day;
  u.uDrive.value = storm;
  u.uRidge.value *= 1 - storm;
  u.uMoonAmt.value *= 1 - closed;
  sky.stars.uAlpha.value *= 1 - closed;

  sky.hemi.color.copy(open.air);
  sky.hemi.groundColor.copy(open.bounce);
  sky.hemi.intensity = open.airI * (1 - 0.22 * storm * (1 - whiteout) * light) * (1 + 0.5 * whiteout);
  sky.light.color.copy(open.sun);
  sky.light.intensity = open.sunI * (1 - 0.5 * Math.max(falling, storm) * closed);

  airLight.uVeil.value.copy(open.horizon);
  sky.fog.color.copy(open.horizon);
  sky.fog.far = Math.min(sky.fog.far, THREE.MathUtils.lerp(sky.fog.far, HEAVY_M, step(sky.snow, 0.15, 0.85)));
  sky.fog.far = Math.min(sky.fog.far, THREE.MathUtils.lerp(sky.fog.far, STORM_M, storm));
  sky.fog.far = Math.min(sky.fog.far, THREE.MathUtils.lerp(sky.fog.far, WHITEOUT_M, whiteout));
  sky.fog.near = sky.fog.far * 0.06;
  const haze = Math.max(rise * 0.5, day) * (1 - closed);
  sky.haze[0] = HAZE.r * haze;
  sky.haze[1] = HAZE.g * haze;
  sky.haze[2] = HAZE.b * haze;

  const shade = airLight.uAirShade.value.copy(sky.hemi.color).lerp(sky.hemi.groundColor, 0.4);
  shade.multiplyScalar(sky.hemi.intensity / Math.PI);
  const lit = airLight.uAirLit.value.copy(sky.light.color).multiplyScalar((sky.light.intensity * 0.5) / Math.PI);
  lit.add(shade);
  airLight.uFlake.value.copy(NIGHT_FLAKE).lerp(lit, dusk);
  airLight.uFlakeHigh.value.copy(NIGHT_FLAKE).lerp(shade, dusk);
}

export const PAINTED_SKY_MAIN = `
uniform float uDay, uLid, uDrive, uSunUp;
uniform vec3 uMoonSun;
${MOON_GLSL}// banks of cloud drawn out along the wind: a slow swell says where they lie, finer noise frays them
float bank(vec2 p) {
  vec2 q = mat2(0.94, 0.34, -0.34, 0.94) * p;
  q += (vec2(vnoise(q * 0.8 + 4.0), vnoise(q * 0.8 + 13.0)) - 0.5) * 0.7;
  float swell = vnoise(q * vec2(0.42, 1.15) + 2.0) * 0.55;
  return swell + vnoise(q * vec2(1.1, 3.0) + 7.0) * 0.27 + vnoise(q * vec2(3.0, 6.7)) * 0.12 + vnoise(q * vec2(7.3, 14.0) + 5.0) * 0.06;
}
// a closed deck seen from below: low heaps lying close together, torn along the wind in a storm
float deck(vec2 p) {
  vec2 q = mat2(0.94, 0.34, -0.34, 0.94) * p;
  q += (vec2(vnoise(q * 0.9), vnoise(q * 0.9 + 5.0)) - 0.5) * 0.8;
  vec2 torn = mix(vec2(1.0), vec2(0.6, 1.9), uDrive);
  float heaps = vnoise(q * vec2(0.8, 1.5) * torn) * 0.5 + vnoise(mat2(0.8, 0.6, -0.6, 0.8) * q * vec2(1.9, 2.9) * torn + 11.0) * 0.28;
  return heaps + vnoise(q * vec2(4.1, 7.0) * torn + 3.0) * 0.14 + vnoise(q * vec2(9.0, 15.0) * torn) * 0.08;
}
// the real fells: bare white crowns above a dark tree line, paler the further off they stand
vec3 fells(vec3 col, vec3 d, vec2 way) {
  float slope = d.y / max(length(d.xz), 1e-3);
  vec2 sunWay = normalize(uSunDir.xz + vec2(1e-4));
  float facing = -dot(way, sunWay), across = dot(vec2(-way.y, way.x), sunWay);
  vec3 plain = mix(uHorizon, uMid, 0.25);
  for (int i = FELL_RINGS - 1; i >= 0; i--) {
    Fell f = fellAt(i, way);
    float y = uEye.y + slope * f.range, w = f.range * 0.0009;
    float cover = 1.0 - smoothstep(f.top - w, f.top + w, y);
    if (cover <= 0.0) continue;
    float grain = 90.0 / f.radius;
    float torn = roundNoise(f.turn, 90.0, y * grain * 0.6 + float(i) * 9.0) - 0.5;
    float lit = smoothstep(-0.05, 0.05, 0.35 * facing - 1.8 * f.lean * across + torn * 0.4);
    vec3 crown = mix(uCloudDark, uCloudLit * 0.98, lit);
    vec3 wood = mix(uMid * 0.62, uCloudDark * vec3(0.62, 0.74, 0.74), 0.6);
    wood = mix(wood, crown, 0.35 * step(0.62, roundNoise(f.turn, 360.0, y * grain * 3.0)));
    float line = f.treeLine + torn * (f.treeLine - SKYLINE_PLAIN) * 0.5;
    vec3 land = mix(wood, crown, smoothstep(line - w, line + w, y));
    float away = farHaze(f.range);
    land = mix(land, uHorizon, min(0.9, 0.3 + away * 0.6 + 0.25 * exp(-max(y - SKYLINE_PLAIN, 0.0) / 90.0)));
    col = mix(col, mix(plain, land, smoothstep(SKYLINE_PLAIN - 20.0, SKYLINE_PLAIN + 20.0, y)), cover * uRidge);
  }
  return col;
}
${NORTHERN_LIGHTS_GLSL}
// long upward strokes from a wet foot, dry and parted further up; a second, broader brush lays the wash behind them
vec2 strokes(float up, float s, float spread, float tall) {
  if (tall < 0.004 || up < -0.02) return vec2(0.0);
  float fine = smoothstep(0.5, 0.12, spread * 0.02);
  float wash = lightNoise(s * 2.1 + uDrift * 0.012), ray = mix(0.5, lightNoise(s * 8.0), fine), hair = mix(0.5, lightNoise(s * 23.0 + up * 9.0), fine);
  float h = up / (tall * (0.35 + 0.4 * wash + 0.55 * ray * ray));
  float foot = smoothstep(-0.007, 0.005, up + (ray - 0.5) * 0.007);
  float dry = smoothstep(0.0, 0.55, h) * (hair * 0.55 + ray * 0.45);
  foot *= 1.0 - turning(spread) * mix(0.35, 0.95, smoothstep(0.0, 0.3, h));
  float body = exp(-2.3 * max(h, 0.0)) * (1.0 - 0.75 * dry);
  return vec2(foot * body, foot * exp(-max(up, 0.0) * 34.0)) * smoothstep(0.004, 0.05, tall);
}
vec3 revontulet(vec3 col, float el, float az, float open) {
  float out1 = uLights.x * open, out2 = uLights.y * open;
  vec2 light = vec2(0.0);
  float a = lightAz(az, uLights.w - 0.2);
  if (out1 > 0.01 && abs(a) < 1.7) {
    vec3 at = arc(a);
    float tall = 0.26 * (1.0 - 0.5 * out2) * smoothstep(1.7, 0.7, abs(a)) * (0.3 + 0.7 * lightNoise(at.y * 0.8 - uDrift * 0.02));
    light = strokes(el - at.x, at.y - uDrift * 0.008, at.z, tall) * out1 * vec2(0.72, 0.4);
  }
  a = lightAz(az, uLights.w + 0.35);
  if (out2 > 0.01 && abs(a) < 1.6) for (int i = 0; i < 3; i++) {
    vec3 at;
    if (!band(i, a, at)) break;
    float patch_ = lightNoise(at.y * 0.7 + uDrift * 0.03);
    float tall = 0.6 * out2 * (1.0 - 0.6 * turning(at.z)) * smoothstep(1.6, 0.6, abs(a)) * (0.15 + 0.85 * patch_);
    light = 1.0 - (1.0 - light) * (1.0 - strokes(el - at.x, at.y + uDrift * 0.012, at.z, tall) * smoothstep(0.0, 0.25, out2) * vec2(0.55 + 0.25 * patch_, 0.6));
  }
  vec3 tint = mix(vec3(0.16, 0.42, 0.40), vec3(0.42, 0.72, 0.50), smoothstep(0.12, 0.6, light.x));
  tint = mix(tint, vec3(0.80, 0.92, 0.66), light.y);
  return mix(col, tint, min(light.x * 1.15, 0.88));
}
void main() {
  vec3 d = normalize(vDir);
  float el = max(d.y, 0.0), night = 1.0 - uDay, moon = 0.0;
  float e2 = pow(el, 0.55);
  vec3 col = e2 < 0.38 ? mix(uHorizon, uMid, smoothstep(0.0, 0.38, e2)) : mix(uMid, uZenith, smoothstep(0.38, 0.95, e2));
  vec3 flat_ = normalize(vec3(d.x, 0.0, d.z) + vec3(0.0, 0.0, 1e-4));
  float toSun = max(dot(flat_.xz, normalize(uSunDir.xz + vec2(1e-4))), 0.0);
  col += uGlow * pow(toSun, 2.0) * exp(-el * 7.0);
  mat3 eye = mat3(viewMatrix);
  if (uSunAmt > 0.01) col = mix(col, vec3(1.35, 1.28, 1.0), uSunAmt * (1.0 - smoothstep(0.0285, 0.0325, offDisc(eye * d, eye * uSunDir))));
  if (uMoonAmt > 0.01) {
    vec4 disc = moonDisc(eye * d, eye * uMoonDir, eye * uMoonSun, 0.021);
    float rim = length(disc.xy), w = max(fwidth(rim), 1e-3);
    float seas = 1.0 - smoothstep(-0.05, 0.07, moonSeas(disc.xy) + (vnoise(disc.xy * 5.0 + 3.0) - 0.5) * 0.16);
    vec3 face = mix(vec3(1.0, 0.97, 0.84), vec3(0.72, 0.74, 0.69), seas * 0.75);
    float shown = (1.0 - smoothstep(1.0 - w, 1.0 + w, rim)) * smoothstep(-0.03, 0.09, disc.z);
    moon = shown * uMoonAmt * mix(0.5, 1.0, night);
    col = mix(col, max(face, col), moon);
  }
  if (d.y > 0.015) {
    vec2 cp = d.xz / (d.y + 0.2) * 1.7 + uCloudOff * 0.6;
    float th = mix(0.66, 0.3, uCover);
    float seen = max(min(uDay * 1.6, 1.0), smoothstep(0.32, 0.6, uCover));
    float cd = uLid < 0.999 && seen > 0.0 ? bank(cp) - th : -9.0;
    if (cd > 0.0) {
      vec2 away = normalize(uSunDir.xz + vec2(1e-4));
      float lee = cd + th - bank(cp + away * 0.3);
      float lit = smoothstep(-0.09, 0.08, lee) * (1.0 - 0.55 * smoothstep(0.08, 0.3, cd));
      vec3 cc = mix(mix(uCloudDark, uMid, 0.3), uCloudLit, lit);
      cc += uGlow * (0.3 + 0.5 * lit) * pow(toSun, 2.0) * exp(-el * 2.5) * (1.0 - 0.8 * uSunUp);
      float body = smoothstep(0.0, 0.07, cd) * smoothstep(0.015, 0.09, d.y);
      float cloud = body * 0.92 * seen;
      col = mix(col, cc, cloud);
      moon *= 1.0 - cloud;
    }
    if (uLid > 0.0) {
      vec2 lp = d.xz / (d.y + 0.26) * 1.5 + uCloudOff * 0.6;
      float k = deck(lp);
      vec3 under = mix(uCloudDark, col, 0.45);
      vec3 cc = mix(under, mix(uCloudDark, uCloudLit, 0.55), smoothstep(0.32, 0.5, k));
      cc = mix(cc, uCloudLit, smoothstep(0.5, 0.72, k) * 0.8);
      cc = mix(uHorizon, cc, smoothstep(mix(0.03, 0.2, uDrive), mix(0.22, 0.6, uDrive), d.y));
      float closed = smoothstep(-0.12, 0.12, uLid * 1.4 - 0.2 - mix(k, vnoise(lp * 0.7 + 2.0), 0.6));
      col = mix(col, cc, closed);
      moon *= 1.0 - closed;
    }
  }
  if (uLid < 0.99 && d.y > 0.0) col = mix(revontulet(col, asin(min(d.y, 1.0)), atan(d.x, -d.z), 1.0 - uLid), col, moon);
  if (uRidge > 0.0 && d.y < SKYLINE_TOP) col = fells(col, d, flat_.xz);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
