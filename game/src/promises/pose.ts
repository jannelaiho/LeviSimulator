import { clamp, smooth } from "../math.ts";
import { boardUnderLeftArm } from "../npc/equipment";
import type { Pose } from "../npc/rig";

export const PIN_EMOTE = 34;
/** Seconds from the arm going up: the two taps on the pin, and when the arm is down again. */
export const TAPS = [0.6, 0.95] as const;
export const PIN_S = 1.6;
const UP_S = 0.4;
const DOWN_S = 1.2;
const TAP_S = 0.13;
const RATE = 18;

const near = (at: number, tap: number): number => Math.max(0, 1 - Math.abs(at - tap + TAP_S) / TAP_S);
const tapAt = (at: number): number => Math.max(near(at, TAPS[0]), near(at, TAPS[1]));

/** Holds a note up on the board and taps its pin in, with the arm that carries nothing. */
export function pinPose(p: Pose, at: number): number {
  const up = smooth(clamp(at / UP_S, 0, 1)) * (1 - smooth(clamp((at - DOWN_S) / (PIN_S - DOWN_S), 0, 1)));
  const back = tapAt(at);
  const left = p.skis === 2 || p.cup;
  if (!left) boardUnderLeftArm(p);
  const sh = 0.1 + 1.85 * up;
  const elbow = 0.2 + (0.25 + 0.75 * back) * up;
  const out = 0.1 - 0.06 * up;
  const fist = 0.8 * up;
  if (left) {
    p.shL = sh;
    p.elbowL = elbow;
    p.armOutL = out;
    p.twistL = 0;
    p.fistL = fist;
  } else {
    p.shR = sh;
    p.elbowR = elbow;
    p.armOutR = out;
    p.twistR = 0;
    p.fistR = fist;
  }
  p.torsoPitch = 0.08 * up;
  p.headPitch = -0.15 * up;
  return RATE;
}
