/**
 * The charged jump: Space (or the touch JUMP button) held crouches, letting go jumps once. A quick tap is the plain jump;
 * holding raises it up to a cap. Pure and tick-driven, so the sim measures the hold itself and a client cannot ask for
 * more than the cap. It does not move anyone: physics.ts turns the level into a take-off speed.
 */

/** a press released within this long (s) is a tap: the plain jump */
export const JUMP_TAP_S = 0.12;
/** held this long (s) the jump is at its cap; holding longer changes nothing */
export const JUMP_FULL_S = 0.9;
/** jump height at full charge over a tap's, on foot: the height a held Space reached before the charge existed */
export const JUMP_CAP_WALK = 1.78;
/** the same on skis (flat ground; a kicker lip adds its own lift) */
export const JUMP_CAP_SKI = 1.7;

/** What a hold is charging. The mode it began in; any other mode cancels it. Plain data (saved with the player). */
export interface JumpCharge {
  /** seconds held, measured in sim ticks, never above JUMP_FULL_S */
  t: number;
  mode: "walk" | "ski";
}

/** 0 for a tap, rising to 1 at JUMP_FULL_S, flat after that */
export function jumpLevel(heldS: number): number {
  if (!(heldS > JUMP_TAP_S)) return 0;
  return Math.min(1, (heldS - JUMP_TAP_S) / (JUMP_FULL_S - JUMP_TAP_S));
}

/** take-off speed multiplier for a level: height grows linearly from 1 (tap) to `capHeight` (full) */
export function jumpSpeedMul(level: number, capHeight: number): number {
  const l = level > 0 ? Math.min(1, level) : 0;
  return Math.sqrt(1 + (capHeight - 1) * l);
}

/**
 * One sim tick of the press / hold / release decision.
 * `press`: the jump key went down this tick and the game gave it to jumping. `held`: it is still down and still the
 * game's. `release`: it came up this tick, given back normally (a blur or a menu taking it is `held` going false
 * without a release, which cancels). `mode`: where a jump is possible right now, null where it is not.
 * Returns the level (0..1) to jump with this tick, or -1 for no jump.
 */
export function tickJumpCharge(
  p: { jumpCharge?: JumpCharge },
  press: boolean,
  held: boolean,
  release: boolean,
  mode: JumpCharge["mode"] | null,
  dt: number,
): number {
  if (press && mode) p.jumpCharge = { t: 0, mode };
  const c = p.jumpCharge;
  if (!c) return -1;
  if (c.mode !== mode) {
    p.jumpCharge = undefined;
    return -1;
  }
  if (release) {
    p.jumpCharge = undefined;
    return jumpLevel(c.t);
  }
  if (!held) {
    p.jumpCharge = undefined;
    return -1;
  }
  c.t = Math.min(JUMP_FULL_S, c.t + dt);
  return -1;
}
