// Pure maths behind the worn street layer (world/streets.ts): where the wear map sits, how busy a road is, the
// braking-zone polyline before a junction and the weather inputs of the shader. No three.js and no DOM, so a unit
// test can call it (tests/streets-unit.mjs); drawing the map and the shader live in streets.ts.
import type { Pt } from "../types";

/** Wear map texels per side on Medium / High. */
export const WEAR_RES = 1024;
/** Wear map texels per side on Low (a quarter of the memory; junction blobs are still ~5 texels wide). */
export const WEAR_RES_LOW = 512;
/** Side of the square the wear map covers (m), centred on the village. */
export const WEAR_SIZE = 1600;
export const WEAR_X0 = -1500 - WEAR_SIZE / 2;
export const WEAR_Z0 = -1900 - WEAR_SIZE / 2;
/** Village centre (m): traffic falls off away from it. */
export const VILLAGE_X = -1450;
export const VILLAGE_Z = -1800;
/** Braking zone drawn back along a road from a junction (m). */
export const BRAKE_LEN = 28;

/** Stable 0..1 value from a string (FNV-1a). */
export function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10007) / 10007;
}

export function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** World (x, z) -> wear map pixel at `res` texels per side. */
export function wearPixel(x: number, z: number, res: number): [number, number] {
  const s = res / WEAR_SIZE;
  return [(x - WEAR_X0) * s, (z - WEAR_Z0) * s];
}

/** Inside the wear map, with a margin `m` (m) around it. */
export function inWearBox(x: number, z: number, m = 0): boolean {
  return x > WEAR_X0 - m && x < WEAR_X0 + WEAR_SIZE + m && z > WEAR_Z0 - m && z < WEAR_Z0 + WEAR_SIZE + m;
}

/**
 * Traffic of a road 0.06..1: its class, how far it is from the village (m), how many junctions it has and a
 * stable per-road wobble. Outside the map the shader uses the class default (TRAFFIC_DEFAULT), which this
 * approaches far from the village.
 */
export function roadTraffic(kind: string, villageDist: number, degree: number, id: string): number {
  const base = kind === "main" ? 0.8 : kind === "street" ? 0.48 : 0.2;
  const t = base * (1 - 0.45 * smoothstep(250, 900, villageDist)) + 0.04 * Math.min(degree, 5) + (hash01(id) - 0.5) * 0.14;
  return Math.min(1, Math.max(0.06, t));
}

/** Class default traffic where the map has no data: a two-junction road 1 km out. Keep in step with streets.ts FRAG. */
export const TRAFFIC_DEFAULT = { main: 0.52, street: 0.34, service: 0.19 } as const;

/** The first `len` metres of a polyline from its start (end = 0) or from its end (end = 1). */
export function brakingLine(pts: readonly Pt[], end: 0 | 1, len = BRAKE_LEN): [number, number][] {
  const seq = end ? [...pts].reverse() : pts;
  let left = len,
    px = seq[0][0],
    pz = seq[0][1];
  const line: [number, number][] = [[px, pz]];
  for (let k = 1; k < seq.length && left > 0; k++) {
    const [qx, qz] = seq[k];
    const l = Math.hypot(qx - px, qz - pz);
    const u = Math.min(1, left / Math.max(l, 1e-6));
    line.push([px + (qx - px) * u, pz + (qz - pz) * u]);
    left -= l * u;
    px = qx;
    pz = qz;
    if (u < 1) break;
  }
  return line;
}

export interface StreetWeatherIn {
  /** season id (season/calendar.ts) or a forced look from ?streets= */
  season: string;
  /** true when ?streets= forces the look: the live weather is ignored */
  forced: boolean;
  slush: number;
  ice: number;
  powder: number;
  kind: string | null;
  k: number;
  tempC: number;
  /** falling snow 0..1 (render/weather.ts): a light fresh cover settles on the packed snow */
  snowfall: number;
}

/** Shader weather input: [melt (bare + slush), fresh snow, ice, wet], each 0..1. */
export function streetWeather(w: StreetWeatherIn, out: [number, number, number, number]): [number, number, number, number] {
  let melt = 0,
    fresh = 0,
    ice = 0.25;
  if (w.season === "spring") melt = 0.45;
  else if (w.season === "vappu") melt = 0.8;
  else if (w.season === "early") melt = 0.2;
  if (!w.forced) {
    melt += w.slush * 0.4;
    ice += w.ice * 0.5;
    fresh = Math.max(fresh, w.powder * 0.8, smoothstep(0.35, 1, w.snowfall) * 0.45);
    if (w.kind === "blizzard") fresh = Math.max(fresh, w.k * 0.9);
    if (w.kind === "cold") ice += w.k * 0.5;
    if (w.tempC < -25) ice += 0.15;
  } else if (w.season === "powder") fresh = 0.85;
  else if (w.season === "cold") ice = 0.9;
  melt = Math.min(1, melt) * (1 - fresh);
  out[0] = melt;
  out[1] = Math.min(1, fresh);
  out[2] = Math.min(1, ice);
  out[3] = Math.min(1, melt * 0.9 + (w.forced ? 0 : w.slush) * 0.2);
  return out;
}
