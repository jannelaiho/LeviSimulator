import { AXE_HEAD } from "../npc/loads";
import { raised } from "../npc/body/motion";
import type { HandPose, Pose } from "../npc/rig";
import { HIP_H, RAISE_UP, RAISE_WIDE, raiseOut } from "../npc/skeleton";
import { rideArmIK, rideLegIK } from "../player/ridePose";
import { smooth } from "../math.ts";

const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

export const CHOP_EMOTE = 18;
export const CHOP_S = 1.05;
export const HIT_AT = 0.56;

/** 0 with the axe down on the block, 1 with it over the head, `at` seconds into a swing. */
export function lifted(at: number): number {
  const k = (((at % CHOP_S) + CHOP_S) % CHOP_S) / CHOP_S;
  if (k < 0.4) return smooth(k / 0.4);
  if (k < HIT_AT) return 1 - ((k - 0.4) / (HIT_AT - 0.4)) ** 2;
  return 0;
}

/** metres from the middle of the block to the feet of whoever chops */
export const CHOP_STAND = 0.95;
/** metres up the handle from the left hand to the right one */
const APART = 0.22;
/** metres up from the ground: the axe's head in the log */
const LOG_UP = 0.76;
/** The right hand over the head of an average body, metres up from and ahead of the feet, and how far its way there bends outwards. */
const HIGH = { up: 1.84, ahead: 0.27 };
const ROUND = 0.16;
/** radians up from level ahead: the handle as the axe lands and over the head */
const LAND_TILT = -0.2;
const HIGH_TILT = 2.1;
const FLARE = 0.3;

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Puts a hand on the middle line at `y` from the hips, also over the head, where the collarbone lifts the shoulder and the arm swings clear of it. */
function grip(p: Pose, left: boolean, y: number, z: number, bulk: number): void {
  const side = left ? -1 : 1;
  let raise = 0;
  let swing = 0;
  let out = 0;
  let twist = 0;
  for (let n = 0; n < 6; n++) {
    rideArmIK(p, side, -side * raise * RAISE_WIDE, y - raise * RAISE_UP, z, bulk, FLARE);
    swing = left ? p.shL : p.shR;
    out = left ? p.armOutL : p.armOutR;
    twist = left ? p.twistL : p.twistR;
    // past level the same arm is told as a longer swing, or easing from one to the other would whirl it round
    if (Math.abs(out) > Math.PI / 2) {
      swing = Math.PI - swing;
      out = wrap(out + Math.PI);
      twist = wrap(twist + Math.PI);
    }
    raise = raised(swing);
  }
  out += raiseOut(swing, raise);
  if (left) {
    p.shL = swing;
    p.armOutL = out;
    p.twistL = twist;
  } else {
    p.shR = swing;
    p.armOutR = out;
    p.twistR = twist;
  }
}

/** Both hands on the handle: over the head and down on the log in the middle of the block. */
export function chopPose(p: Pose, at: number, scale: number, bulk: number): number {
  const s = scale > 0.2 ? scale : 1;
  const up = lifted(at);
  p.torsoPitch = mix(0.62, -0.08, up);
  p.torsoYaw = p.torsoRoll = p.pelvisYaw = 0;
  p.headPitch = mix(0.1, 0.05, up);
  p.headYaw = 0;
  p.crouch = 0.14 * (1 - up);
  const hip = HIP_H - p.crouch;
  rideLegIK(p, -1, -0.17, 0.085 - hip, -0.12);
  rideLegIK(p, 1, 0.17, 0.085 - hip, 0.12);
  const tilt = mix(LAND_TILT, HIGH_TILT, up);
  const y = mix(LOG_UP / s - AXE_HEAD * Math.sin(LAND_TILT), HIGH.up, up);
  const z = -mix(CHOP_STAND / s - AXE_HEAD * Math.cos(LAND_TILT), HIGH.ahead, up) - ROUND * Math.sin(Math.PI * up);
  grip(p, false, y - hip, z, bulk);
  grip(p, true, y - APART * Math.sin(tilt) - hip, z + APART * Math.cos(tilt), bulk);
  p.fistL = p.fistR = 0.9;
  p.skis = 0;
  p.poles = p.boardCarry = false;
  (p as HandPose).steady = 1;
  return 60;
}
