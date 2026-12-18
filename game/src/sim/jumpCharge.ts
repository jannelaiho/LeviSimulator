import type { JumpCharge } from "./jumpChargeTypes";
export type { JumpCharge } from "./jumpChargeTypes";
export const JUMP_TAP_S = 0.12;
export const JUMP_FULL_S = 0.9;
export const JUMP_CAP_WALK = 1.78;
export const JUMP_CAP_SKI = 1.7;

export function jumpLevel(heldS: number): number {
  if (!(heldS > JUMP_TAP_S)) return 0;
  return Math.min(1, (heldS - JUMP_TAP_S) / (JUMP_FULL_S - JUMP_TAP_S));
}

export function jumpSpeedMul(level: number, capHeight: number): number {
  const l = level > 0 ? Math.min(1, level) : 0;
  return Math.sqrt(1 + (capHeight - 1) * l);
}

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
