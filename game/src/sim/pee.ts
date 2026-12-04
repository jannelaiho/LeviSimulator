/**
 * Bladder + going for a pee. Plain TS over SimState, deterministic (rand(s) only).
 *
 * Stats.bladder 0..100 (absent on old saves = 0): +15 per alcoholic drink (detected from s.record.drinks)
 * and a slow rise over time. At HINT a one-time hint; at 100, outdoors on foot, you go where you stand.
 * Command { type: "pee" }: outdoors, walking, standing still-ish -> PlayerState.pee (render hint: pose,
 * steam, yellow snow in src/player/pee.ts) for PEE_DUR seconds, emptying the bladder as it goes. Moving
 * cancels (unless it was the involuntary one). Witnesses / the poliisi are render-side, so the command
 * carries them (seen = people within ~10 m, police = an officer saw it). Indoors (WC): empties silently.
 */
import { brawlState } from "./brawl";
import { clamp, pick, quip, rand, toast } from "./state";
import { addHeat } from "./wanted";
import type { SimInput, SimState } from "./types";

export const PEE_DUR = 5;
/** the "Pee" action shows from here */
export const PEE_SHOW = 35;
const HINT = 70;
const PER_DRINK = 15;

export interface PeeCommand {
  type: "pee";
  /** people within ~10 m (render side) */
  seen?: number;
  /** an officer could see it */
  police?: boolean;
  /** the WC indoors: just empties the bladder */
  indoors?: boolean;
}

/** Active pee on PlayerState.pee (render hint + sim). */
export interface PeeAct {
  t: number;
  dur: number;
  /** couldn't hold it: can't be cancelled */
  auto: boolean;
  /** bladder at the start (empties linearly) */
  from: number;
}

/** Bookkeeping on SimState.pee (absent on old saves). */
export interface PeeState {
  /** s.record.drinks already counted */
  drinks: number;
  hinted: boolean;
}

function peeState(s: SimState): PeeState {
  return (s.pee ??= { drinks: s.record.drinks, hinted: false });
}

export const bladderOf = (s: SimState): number => s.stats.bladder ?? 0;

/** Can you go here right now (outdoors, on foot, standing)? */
export function canPee(s: SimState): boolean {
  const p = s.player;
  return p.mode === "walk" && !s.interior && !s.blackout && p.grounded && !p.trip && !p.fall && !s.ice?.swim && !p.pee;
}

function start(s: SimState, auto: boolean): void {
  const p = s.player;
  p.pee = { t: 0, dur: PEE_DUR, auto, from: bladderOf(s) };
  p.vx *= 0.3;
  p.vz *= 0.3;
}

export function applyPeeCommand(s: SimState, cmd: PeeCommand): void {
  const st = s.stats;
  if (cmd.indoors) {
    if (!s.interior) return;
    st.bladder = 0;
    peeState(s).hinted = false;
    return;
  }
  if (!canPee(s)) return;
  start(s, false);
  st.warmth = clamp(st.warmth - 3, 0, 100);
  const b = brawlState(s);
  if (cmd.police) {
    addHeat(s, 6, "public urination");
    b.dignity = clamp(b.dignity - 5, 0, 100);
    toast(s, pick(s, ["The poliisi saw that. One of them gets out a notebook.", "Right in front of the poliisi. Bold."]), "bad");
  } else if ((cmd.seen ?? 0) > 0) {
    b.dignity = clamp(b.dignity - 3, 0, 100);
    toast(s, pick(s, ["Public urination. Someone films it for the group chat.", "Witnesses. Finnish ones, so nobody will ever mention it.", "A family walks past. Nobody makes eye contact."]), "bad");
  } else if (st.intox > 40 && rand(s) < 0.3) {
    toast(s, pick(s, ["Steam rises into the polar night. Majestic, in a way.", "A reindeer watches without judgement.", "You lose a staring contest with a pine tree."]), "drunk");
  }
}

/**
 * Per sim tick (before the movement step). True while peeing: the caller zeroes the movement input.
 */
export function stepPee(s: SimState, inp: SimInput, dt: number): boolean {
  const p = s.player;
  const st = s.stats;
  const ps = peeState(s);
  let bl = st.bladder ?? 0;

  // drinks since last tick (bars, take-away sips, happenings…)
  if (s.record.drinks > ps.drinks) bl += (s.record.drinks - ps.drinks) * PER_DRINK;
  ps.drinks = s.record.drinks;
  // slow rise (dt real s = dt game min), a bit faster when drunk
  bl += dt * (0.08 + 0.1 * (st.intox / 100));
  bl = clamp(bl, 0, 100);

  const a = p.pee;
  if (a) {
    const moving = Math.abs(inp.forward) + Math.abs(inp.right) > 0.1 || inp.jump;
    if (p.mode !== "walk" || s.interior || s.blackout || p.fall || (moving && !a.auto && a.t > 0.3)) {
      p.pee = null; // interrupted: whatever is left stays in
    } else {
      a.t += dt;
      bl = Math.min(bl, a.from * Math.max(0, 1 - a.t / a.dur));
      if (a.t >= a.dur) {
        bl = 0;
        p.pee = null;
      }
    }
  }
  st.bladder = bl;
  if (bl < 50) ps.hinted = false;

  if (!p.pee && !ps.hinted && bl >= HINT && !s.blackout) {
    const n = s.events.length;
    quip(s, "You need to pee. E somewhere discreet, or a WC.", "info", 20);
    if (s.events.length > n) ps.hinted = true;
  }
  if (!p.pee && bl >= 100 && canPee(s)) {
    // couldn't hold it
    start(s, true);
    brawlState(s).dignity = clamp(brawlState(s).dignity - 6, 0, 100);
    st.fun = Math.max(0, st.fun - 2);
    toast(s, "Couldn't hold it. Right here, then.", "bad");
  }
  return !!p.pee;
}
