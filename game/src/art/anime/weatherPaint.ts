import * as THREE from "three";
import type { ArtSkyFrame } from "../hooks";
import { edit } from "./edit";

type C = THREE.Color;

interface Paint {
  /** The cloud lid overhead, the streaks on its underside, and the strip of sky left open under its edge. */
  lid: C;
  streak: C;
  strip: C;
  haze: C;
  shade: C;
  sun: C;
  sunI: number;
}

const paint = (lid: string, streak: string, strip: string, haze: string, shade: string, sun: string, sunI: number): Paint => ({
  lid: new THREE.Color(lid),
  streak: new THREE.Color(streak),
  strip: new THREE.Color(strip),
  haze: new THREE.Color(haze),
  shade: new THREE.Color(shade),
  sun: new THREE.Color(sun),
  sunI,
});

const DAY = {
  overcast: paint("#56686b", "#6d8082", "#e6d594", "#a9ada0", "#71878d", "#e9efe6", 1.9),
  snow: paint("#93a19f", "#a3b0ac", "#b9c1b6", "#b4beb7", "#8299a0", "#e6eeea", 1.25),
  storm: paint("#bcc7c5", "#c9d2ce", "#c4cecb", "#c3cdca", "#9fb1b5", "#eef3ef", 0.8),
};
// A ski village lights its own clouds: at night the lid is lit from below by the street lamps and piste floodlights.
const NIGHT = {
  overcast: paint("#10191a", "#1c2624", "#5e4226", "#2b2a22", "#2f4c51", "#a9c8bd", 0.32),
  snow: paint("#2a2f2b", "#353a33", "#4d4433", "#3f3e35", "#3a5558", "#b4c9be", 0.3),
  storm: paint("#465052", "#505a5a", "#4c5655", "#4a5454", "#48616a", "#bccac4", 0.25),
};

interface Edge {
  band: THREE.Color;
  mid: THREE.Color;
  zenith: THREE.Color;
  lit: THREE.Color;
  dark: THREE.Color;
  shade: THREE.Color;
  sun: THREE.Color;
}
const edge = (band: string, mid: string, zenith: string, lit: string, dark: string, shade: string, sun: string): Edge => ({
  band: new THREE.Color(band),
  mid: new THREE.Color(mid),
  zenith: new THREE.Color(zenith),
  lit: new THREE.Color(lit),
  dark: new THREE.Color(dark),
  shade: new THREE.Color(shade),
  sun: new THREE.Color(sun),
});
// The sun below the horizon: a cold lemon morning, and an evening that is one deep blue over a rust-red band.
const DAWN = edge("#ead98f", "#8ba79f", "#37606a", "#efe0a6", "#3d5d65", "#5b7c84", "#f4edc8");
const DUSK = edge("#b4502e", "#33506a", "#12243a", "#a9573c", "#14263a", "#2f5069", "#9db9d6");

/** What loose snow in the air is painted with: flakes, spray, breath and smoke all share these two paints. */
export const FLECK = { uFleckLit: { value: new THREE.Color(1, 1, 1) }, uFleckShade: { value: new THREE.Color(0.3, 0.4, 0.45) } };

/** Falling snow is paler than that at night, where it catches the lamps. */
export const FLAKE = { uFleckLit: { value: new THREE.Color() }, uFleckShade: { value: new THREE.Color() } };

export interface AirMix {
  lid: number;
  snow: number;
  storm: number;
}

const smooth = THREE.MathUtils.smoothstep;
const lerp = THREE.MathUtils.lerp;

/** How much of each kind of weather is in the air. They stack: snow covers the overcast, a storm covers both. */
export function airMix(cloud: number, snow: number, storm: number, out: AirMix): AirMix {
  out.lid = Math.max(smooth(cloud, 0.18, 0.46), storm);
  out.snow = Math.max(smooth(snow, 0.02, 0.62) * out.lid, storm);
  out.storm = storm;
  return out;
}

const air: AirMix = { lid: 0, snow: 0, storm: 0 };

/** Shared by every material that has to know the weather, so one write a frame reaches them all. */
export const AIR = { uLid: { value: 0 }, uVeil: { value: 0 }, uStorm: { value: 0 }, uBand: { value: 0 }, uNoAurora: { value: 0 } };

const LAMPLIT = new THREE.Color("#d6d9c8");
const _day = new THREE.Color();
const _night = new THREE.Color();
const _high = new THREE.Vector3();

function over(to: C, key: "lid" | "streak" | "strip" | "haze" | "shade" | "sun", day: number, a: AirMix): C {
  _night.copy(NIGHT.overcast[key]).lerp(NIGHT.snow[key], a.snow).lerp(NIGHT.storm[key], a.storm);
  _day.copy(DAY.overcast[key]).lerp(DAY.snow[key], a.snow).lerp(DAY.storm[key], a.storm);
  return to.lerp(_night.lerp(_day, day), a.lid);
}

/** 0 is morning and 1 is evening. Around midnight and noon one turns into the other, as midwinter has twilight at noon and spring has it all night. */
export function evening(hours: number): number {
  return smooth(hours, 10.5, 14) - smooth(hours, 22.5, 24) * 0.5 + (1 - smooth(hours, 0, 1.5)) * 0.5;
}

/** 1 around midday. In midwinter the sun stays below the horizon then, yet the day should still read as day. */
export function midday(hours: number): number {
  return 1 - smooth(Math.abs(hours - 12), 1, 3);
}

function toEdge(to: C, key: keyof Edge, late: number, band: number): void {
  to.lerp(_day.copy(DAWN[key]).lerp(DUSK[key], late), band);
}

const sunOver = (p: typeof DAY, a: AirMix): number => lerp(lerp(p.overcast.sunI, p.snow.sunI, a.snow), p.storm.sunI, a.storm);

/** Repaints a clear sky's colours and light for the weather. `show` is how far an aurora event has begun, 0 to 1: the lid slides off for it. */
export function animeWeather(sky: ArtSkyFrame, day: number, show: number): void {
  const drifting = smooth(sky.snow, 0.6, 1) * smooth(sky.wind, 3.5, 11) * 0.86;
  const a = airMix(sky.cloud * (1 - show), sky.snow, Math.max(sky.blizzard, drifting), air);
  AIR.uLid.value = a.lid;
  AIR.uVeil.value = a.snow;
  AIR.uStorm.value = a.storm;
  const dome = sky.uniforms;
  const band = smooth(sky.twilight, 0.12, 0.55) * (1 - smooth(sky.sun, 0, 0.35));
  AIR.uBand.value = band;
  AIR.uNoAurora.value = Math.max(a.lid, smooth(band, 0, 0.4));
  if (band > 0) {
    const late = evening(sky.hours);
    toEdge(dome.uHorizon.value, "band", late, band);
    toEdge(dome.uMid.value, "mid", late, band);
    toEdge(dome.uZenith.value, "zenith", late, band);
    toEdge(dome.uCloudLit.value, "lit", late, band);
    toEdge(dome.uCloudDark.value, "dark", late, band);
    dome.uGlowAmt.value *= 1 - band;
    toEdge(sky.fog.color, "mid", late, band);
    toEdge(sky.hemi.color, "shade", late, band);
    toEdge(sky.light.color, "sun", late, band);
    const noon = midday(sky.hours);
    sky.light.color.lerp(DAWN.sun, band * noon);
    sky.light.intensity = lerp(sky.light.intensity, lerp(1.1, 3, noon), band);
    sky.stars.uAlpha.value *= 1 - band * (1 - late);
    for (let i = 0; i < 3; i++) sky.haze[i] *= 1 - band;
  }
  if (a.lid > 0) {
    over(dome.uHorizon.value, "strip", day, a);
    over(dome.uCloudDark.value, "lid", day, a);
    over(dome.uCloudLit.value, "streak", day, a);
    over(sky.fog.color, "haze", day, a);
    over(sky.hemi.color, "shade", day, a);
    over(sky.light.color, "sun", day, a);
    sky.hemi.intensity = lerp(sky.hemi.intensity, 1, a.lid);
    sky.light.intensity = lerp(sky.light.intensity, lerp(sunOver(NIGHT, a), sunOver(DAY, a), day), a.lid);
    // light through cloud comes from above, so shadows shrink to a patch under each thing
    _high.copy(sky.light.position).setY(0).normalize().multiplyScalar(450).setY(900);
    sky.light.position.lerp(_high, a.lid * 0.9);
    dome.uRidge.value = lerp(dome.uRidge.value, 1 - a.snow, a.lid);
    dome.uGlowAmt.value *= 1 - a.lid;
    dome.uSunAmt.value *= 1 - a.lid;
    dome.uMoonAmt.value *= 1 - a.lid;
    sky.stars.uAlpha.value *= 1 - a.lid;
    const far = lerp(lerp(5200, 480, a.snow), 75, a.storm);
    sky.fog.far = lerp(sky.fog.far, far, a.lid);
    sky.fog.near = sky.fog.far * lerp(0.08, 0.05, a.storm);
    for (let i = 0; i < 3; i++) sky.haze[i] *= 1 - a.lid;
  }
  const lit = FLECK.uFleckLit.value;
  FLECK.uFleckShade.value.copy(sky.hemi.color);
  lit.copy(sky.light.color).multiplyScalar(sky.light.intensity * (0.25 + 0.12 * a.lid));
  lit.add(sky.hemi.color);
  FLAKE.uFleckLit.value.copy(lit).lerp(LAMPLIT, 0.75 * (1 - day));
  FLAKE.uFleckShade.value.copy(sky.hemi.color).lerp(LAMPLIT, 0.35 * (1 - day));
}

export const FLECK_GLSL = `
uniform vec3 uFleckLit, uFleckShade;
// x: inside the shape, y: on its lit side. The shape is worn away from its edge instead of fading.
vec2 fleck( vec2 c, float seed, float worn ) {
  float a = atan( c.y, c.x + 1e-5 );
  float lobes = 0.13 * sin( a * 3.0 + seed * 17.0 ) + 0.08 * sin( a * 5.0 - seed * 29.0 );
  float tear = sin( c.x * 21.0 + seed * 40.0 ) * sin( c.y * 17.0 - seed * 31.0 );
  float body = 0.78 + lobes - length( c ) * 2.0 - worn * ( 0.95 + 0.6 * tear ) - 1.2 * smoothstep( 0.8, 1.0, worn );
  float w = max( fwidth( body ), 1e-4 );
  float side = 0.2 - c.y * 2.2 - c.x * 0.7 + 0.12 * sin( c.x * 15.0 + seed * 9.0 );
  float s = max( fwidth( side ), 1e-4 );
  return vec2( smoothstep( -w, w, body ), smoothstep( -s, s, side ) );
}
`;

/** Light from a window or lamp lands as one flat pool with a brighter core. */
export function hardVillageLight(today: string): string {
  const spill = "vec2 spill = texture2D(uVillageLight, uv).rg;";
  return edit(today, spill, `${spill}\n  spill = 0.42 * smoothstep(0.1, 0.125, spill) + 0.5 * smoothstep(0.42, 0.45, spill);`);
}
