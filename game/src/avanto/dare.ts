import { hash01 } from "../npc/rng";

export const STRAY = 2.2;
export const RIVALS = ["Veikko", "Pirjo", "Matti"] as const;
export const RIVAL_MIN = 10;
export const RIVAL_SPAN = 50;

export const BREATH_SLOW = 4.2;
export const BREATH_QUICKEN = 1.7;
export const WINDOW = 0.38;
export const COLD_PANIC = 20;
export const COLD_CALM = 72;
export const CALM_START = 0.6;
export const CALM_GOOD = 0.16;
export const CALM_PANIC = 0.14;
export const CALM_MISS = 0.22;
const FIRST_BEAT = 2.6;

export type Breath = "good" | "panic";

export interface Dare {
  t: number;
  cold: number;
  calm: number;
  beat: number;
  prev: number;
  tapped: boolean;
  /** seconds before and after the beat that still count */
  window: number;
  misses: number;
  limits: number[];
  x: number;
  z: number;
}

export function startDare(seed: number, x: number, z: number, t0 = 0, ease = 1): Dare {
  return {
    t: t0,
    cold: clamp01(t0 * coldRate(CALM_START)),
    calm: CALM_START,
    beat: t0 + FIRST_BEAT,
    prev: t0,
    tapped: false,
    window: WINDOW * ease,
    misses: 0,
    limits: RIVALS.map((_, i) => RIVAL_MIN + hash01(seed, i + 1, 77) * RIVAL_SPAN),
    x,
    z,
  };
}

export function breathPeriod(cold: number): number {
  return BREATH_SLOW - BREATH_QUICKEN * cold;
}

export function coldRate(calm: number): number {
  return 1 / (COLD_PANIC + (COLD_CALM - COLD_PANIC) * calm);
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

export function stepDare(d: Dare, dt: number): boolean {
  d.t += dt;
  d.cold = clamp01(d.cold + dt * coldRate(d.calm));
  if (d.t > d.beat + d.window) {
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

export function breathe(d: Dare): Breath {
  if (!d.tapped && Math.abs(d.t - d.beat) <= d.window) {
    d.tapped = true;
    d.calm = clamp01(d.calm + CALM_GOOD);
    return "good";
  }
  d.calm = clamp01(d.calm - CALM_PANIC);
  return "panic";
}

export function cueFill(d: Dare): number {
  return clamp01((d.t - d.prev - d.window) / Math.max(0.1, d.beat - d.prev - 2 * d.window));
}

export function inWindow(d: Dare): boolean {
  return !d.tapped && Math.abs(d.t - d.beat) <= d.window;
}

export function rivalsIn(d: Dare): number {
  let n = 0;
  for (const l of d.limits) if (d.t < l) n++;
  return n;
}

export function lastRival(d: Dare): { name: string; at: number } {
  let k = 0;
  for (let i = 1; i < d.limits.length; i++) if (d.limits[i] > d.limits[k]) k = i;
  return { name: RIVALS[k], at: d.limits[k] };
}

export function wins(d: Dare, t: number): boolean {
  return t > lastRival(d).at;
}

export function shiver(d: Dare): number {
  const c = clamp01((d.cold - 0.3) / 0.7);
  return clamp01(c * c * (0.75 + 0.25 * (1 - d.calm)));
}

export const CUE_STEPS = 6;

export function darePrompt(d: Dare, step: number, touch = false, friends = 0): string {
  const who = stillIn(rivalsIn(d), friends);
  const dots = `<span style="font-family:monospace">${"●".repeat(step)}${"○".repeat(CUE_STEPS - step)}</span>`;
  const cue = step >= CUE_STEPS ? (touch ? "<strong>Breathe out!</strong>" : "<b>Space</b> Breathe out") : `Breathe in ${dots}`;
  return `🧊 ${Math.floor(d.t)} s · ${who} · ${cue}${touch ? "" : " · <b>E</b>: Climb out"}`;
}

export function stillIn(rivals: number, friends: number): string {
  if (rivals + friends === 0) return "You are the last one in";
  const finns = rivals === 1 ? "one Finn" : `${rivals} Finns`;
  const pals = friends === 1 ? "one friend" : `${friends} friends`;
  const who = friends === 0 ? finns : rivals === 0 ? pals : `${finns} and ${pals}`;
  return `${who[0].toUpperCase()}${who.slice(1)} still in`;
}

export function cueStep(d: Dare): number {
  return inWindow(d) ? CUE_STEPS : Math.min(CUE_STEPS - 1, Math.floor(cueFill(d) * CUE_STEPS));
}
