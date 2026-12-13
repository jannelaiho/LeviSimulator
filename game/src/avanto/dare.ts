/**
 * The avanto dare: the sauna-goers dare the player into the ice hole and the last one still in wins. Pure rules,
 * no three.js. Staying in is a breathing game: a breath cue runs, breathing out (Space) in its window keeps the
 * player calm, and calm sets how fast the cold rises; a full cold forces them out. The rivals' limits are drawn
 * from the sim RNG state when the dare starts, so one state always gives the same dare; the win itself reaches the
 * sim as the "avantoWin" act.
 */
import { hash01 } from "../npc/rng";

/** the player counts as out when they stray this far from where they went in (metres) */
export const STRAY = 2.2;
export const RIVALS = ["Veikko", "Pirjo", "Matti"] as const;
/** rivals last RIVAL_MIN to RIVAL_MIN + RIVAL_SPAN seconds */
export const RIVAL_MIN = 10;
export const RIVAL_SPAN = 50;

/** seconds per breath when warm, and how much quicker the breaths come when frozen (the heart races) */
export const BREATH_SLOW = 4.2;
export const BREATH_QUICKEN = 1.7;
/** how early or late a breath out still counts (seconds either side of the cue) */
export const WINDOW = 0.38;
/** seconds the cold takes to fill when panicking (calm 0) and when perfectly calm (calm 1) */
export const COLD_PANIC = 20;
export const COLD_CALM = 72;
export const CALM_START = 0.6;
export const CALM_GOOD = 0.16;
export const CALM_PANIC = 0.14;
export const CALM_MISS = 0.22;
/** the first breath out is due this long after going in, so the splash settles first (seconds) */
const FIRST_BEAT = 2.6;

export type Breath = "good" | "panic";

export interface Dare {
  /** seconds in the water */
  t: number;
  /** 0 warm .. 1 forced out */
  cold: number;
  /** 0 panicking .. 1 calm */
  calm: number;
  /** when the next breath out is due (seconds since going in) */
  beat: number;
  /** the breath before `beat`, so the cue can fill from it */
  prev: number;
  /** the player already breathed out for this beat */
  tapped: boolean;
  /** breaths missed so far, for the screen's shiver jolt */
  misses: number;
  /** seconds each rival lasts */
  limits: number[];
  x: number;
  z: number;
}

/**
 * Rival limits: 10 to 60 s, so a calm breather (about 70 s) can beat them all and a panicking one (20 s) cannot.
 * A player joining a friend's dare `t0` seconds late runs on the friend's clock, already as cold as if they had sat
 * calmly in the water since the start, so going in late is no head start.
 */
export function startDare(seed: number, x: number, z: number, t0 = 0): Dare {
  return {
    t: t0,
    cold: clamp01(t0 * coldRate(CALM_START)),
    calm: CALM_START,
    beat: t0 + FIRST_BEAT,
    prev: t0,
    tapped: false,
    misses: 0,
    limits: RIVALS.map((_, i) => RIVAL_MIN + hash01(seed, i + 1, 77) * RIVAL_SPAN),
    x,
    z,
  };
}

export function breathPeriod(cold: number): number {
  return BREATH_SLOW - BREATH_QUICKEN * cold;
}

/** Seconds of cold per second in the water: calm stretches the stay from COLD_PANIC to COLD_CALM. */
export function coldRate(calm: number): number {
  return 1 / (COLD_PANIC + (COLD_CALM - COLD_PANIC) * calm);
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Advance the dare. Returns true once the cold has forced the player out. */
export function stepDare(d: Dare, dt: number): boolean {
  d.t += dt;
  d.cold = clamp01(d.cold + dt * coldRate(d.calm));
  // the window for this beat has closed: a breath not taken is a missed one
  if (d.t > d.beat + WINDOW) {
    if (!d.tapped) {
      d.calm = clamp01(d.calm - CALM_MISS);
      d.misses++;
    }
    d.prev = d.beat;
    d.beat += breathPeriod(d.cold);
    d.tapped = false;
  }
  return d.cold >= 1;
}

/** The player breathes out (Space). In the window it calms them; anywhere else, or twice, it is a panicked gasp. */
export function breathe(d: Dare): Breath {
  if (!d.tapped && Math.abs(d.t - d.beat) <= WINDOW) {
    d.tapped = true;
    d.calm = clamp01(d.calm + CALM_GOOD);
    return "good";
  }
  d.calm = clamp01(d.calm - CALM_PANIC);
  return "panic";
}

/** 0 just after a breath .. 1 when the next breath out is due; the cue on the prompt line fills with it. */
export function cueFill(d: Dare): number {
  return clamp01((d.t - d.prev - WINDOW) / Math.max(0.1, d.beat - d.prev - 2 * WINDOW));
}

/** Breath out now counts. */
export function inWindow(d: Dare): boolean {
  return !d.tapped && Math.abs(d.t - d.beat) <= WINDOW;
}

/** Rivals still in the water. */
export function rivalsIn(d: Dare): number {
  let n = 0;
  for (const l of d.limits) if (d.t < l) n++;
  return n;
}

/** The rival who climbed out last (the one the player has to beat). */
export function lastRival(d: Dare): { name: string; at: number } {
  let k = 0;
  for (let i = 1; i < d.limits.length; i++) if (d.limits[i] > d.limits[k]) k = i;
  return { name: RIVALS[k], at: d.limits[k] };
}

/** Whether staying `t` seconds beats every rival. */
export function wins(d: Dare, t: number): boolean {
  return t > lastRival(d).at;
}

/** How hard the player shivers: none while warm, growing over the second half of the cold, more when panicking. */
export function shiver(d: Dare): number {
  const c = clamp01((d.cold - 0.3) / 0.7);
  return clamp01(c * c * (0.75 + 0.25 * (1 - d.calm)));
}

/** steps of the breath cue on the prompt line: the prompt is rebuilt only when the step changes */
export const CUE_STEPS = 6;

/**
 * The prompt line while the dare runs; `step` is the cue (0..CUE_STEPS, CUE_STEPS = breathe out now). On touch the
 * pad's own Breathe and Climb out buttons carry the keys, so the line leaves them out.
 */
export function darePrompt(d: Dare, step: number, touch = false, friends = 0): string {
  const who = stillIn(rivalsIn(d), friends);
  const dots = `<span style="font-family:monospace">${"●".repeat(step)}${"○".repeat(CUE_STEPS - step)}</span>`;
  const cue = step >= CUE_STEPS ? (touch ? "<strong>Breathe out!</strong>" : "<b>Space</b> Breathe out") : `Breathe in ${dots}`;
  return `🧊 ${Math.floor(d.t)} s · ${who} · ${cue}${touch ? "" : " · <b>E</b>: Climb out"}`;
}

/** Who is still in the water besides the player: the sauna-goers and the friends who took the dare with them. */
export function stillIn(rivals: number, friends: number): string {
  if (rivals + friends === 0) return "You are the last one in";
  const finns = rivals === 1 ? "one Finn" : `${rivals} Finns`;
  const pals = friends === 1 ? "one friend" : `${friends} friends`;
  const who = friends === 0 ? finns : rivals === 0 ? pals : `${finns} and ${pals}`;
  return `${who[0].toUpperCase()}${who.slice(1)} still in`;
}

/** The prompt's cue step right now. */
export function cueStep(d: Dare): number {
  return inWindow(d) ? CUE_STEPS : Math.min(CUE_STEPS - 1, Math.floor(cueFill(d) * CUE_STEPS));
}
