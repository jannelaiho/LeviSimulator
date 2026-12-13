/**
 * The night's UFO: a pure function of the game day, so every client agrees on whether one is out, when and roughly
 * where, without any network traffic. Times are absolute game minutes (Day 1 00:00 = 0); a game minute is a real second, so a sighting lasts 2.5 to 4.5 real minutes.
 */
import { hash01 } from "../npc/rng";

export interface Sighting {
  day: number;
  start: number;
  end: number;
  /** where it hovers, as metres from the village square */
  dx: number;
  dz: number;
}

const SEED = 0x0f0;
/** Share of nights with a sighting. */
export const UFO_ODDS = 0.3;
const r = (day: number, salt: number) => hash01(day * 6007 + SEED, salt, SEED);

/** The sighting that starts on the evening of `day`, or null. It may run past midnight. */
export function ufoOfDay(day: number): Sighting | null {
  let s = CACHE.get(day);
  if (s === undefined) {
    s = compute(day);
    CACHE.set(day, s);
  }
  return s;
}

/** One entry per day looked at, so the per-frame lookup in ufoAt allocates nothing. */
const CACHE = new Map<number, Sighting | null>();

function compute(day: number): Sighting | null {
  if (day < 2 || r(day, 1) >= UFO_ODDS) return null;
  const start = (day - 1) * 1440 + 21 * 60 + Math.floor(r(day, 2) * 6) * 30;
  const end = start + 150 + Math.floor(r(day, 3) * 5) * 30;
  const a = r(day, 4) * Math.PI * 2;
  const d = 450 + r(day, 5) * 650;
  return { day, start, end, dx: Math.cos(a) * d, dz: Math.sin(a) * d };
}

/** The sighting running at game minute `t`, if any (checks last evening's too, for after midnight). */
export function ufoAt(t: number): Sighting | null {
  const day = Math.floor(t / 1440) + 1;
  for (let d = day; d >= day - 1; d--) {
    const s = ufoOfDay(d);
    if (s && t >= s.start && t < s.end) return s;
  }
  return null;
}

/** Drift of the craft around its hover point at `clock` seconds: a slow figure of eight, metres, written into `out`. */
export function ufoDrift(clock: number, out: [number, number]): [number, number] {
  out[0] = Math.sin(clock * 0.11) * 70;
  out[1] = Math.sin(clock * 0.22) * 35;
  return out;
}

/** Furthest the camera can be from the craft and still frame it: it hovers up to 1.1 km from the square and shows from afar. */
export const PHOTO_RANGE = 1500;
/** cos of the largest angle off screen centre that counts as having it in frame (about 30 degrees) */
export const PHOTO_VIEW = 0.86;

/** Whether a craft `ground` (the craft must also be inside 80% of the fog distance, or it is not actually visible)
 *  metres away, `facing` (cosine) off the view direction, is clearly enough in sight to photograph. */
export function canFrame(ground: number, facing: number, fogFar = Infinity): boolean {
  return ground <= Math.min(PHOTO_RANGE, fogFar * 0.8) && facing > PHOTO_VIEW;
}
