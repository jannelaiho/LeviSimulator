import { idlePose } from "../npc/anim";
import { HIP_H, type Pose } from "../npc/rig";
import { rideArmIK, rideLegIK } from "../player/ridePose";
import { sawPhase } from "./rules";

/** Second-page emote ids: at the near and at the far end of the saw, where the same stroke is a push for one and a pull for the other. */
export const SAW_EMOTE = 20;
export const SAW_FAR_EMOTE = 21;

export const BLADE_LONG = 1.5;
const STROKE_M = 0.27;
const ARMS_M = 0.63;
/** metres from the middle of the trunk to somebody sawing */
export const SAW_STAND = BLADE_LONG / 2 + ARMS_M;
/** metres: the hands above the edge that cuts */
export const GRIP_UP = 0.2;
export const CUT_TOP = 0.86;
const CUT_SINK = 0.22;
const RATE = 45;

/** Where the saw is along its stroke: metres from the middle, still for a moment at each end, which is when a press counts. */
export const sawSlide = (t: number): number => STROKE_M * Math.cos(Math.PI * sawPhase(t));
export const cutAt = (progress: number): number => CUT_TOP - CUT_SINK * progress;

/** `far` is 1 at the near end of the saw and -1 at the far one; `up` is the height of the hands above the feet. */
export function sawPose(p: Pose, time: number, slide: number, far: number, up: number, scale: number, bulk: number): number {
  const s = scale > 0.2 ? scale : 1;
  const push = (-slide * far) / STROKE_M;
  idlePose(p, time, 0, 0);
  p.crouch = 0.1 + 0.04 * push;
  p.torsoPitch = 0.5 + 0.24 * push;
  p.torsoYaw = 0.1 * push;
  p.headPitch = 0.05 - 0.1 * push;
  const hip = HIP_H - p.crouch;
  rideLegIK(p, -1, -0.15, 0.085 - hip, -0.3);
  rideLegIK(p, 1, 0.17, 0.085 - hip, 0.36);
  const reach = -(ARMS_M - slide * far) / s;
  rideArmIK(p, -1, -0.02, (up + 0.07) / s - hip, reach, bulk);
  rideArmIK(p, 1, 0.02, (up - 0.05) / s - hip, reach, bulk);
  p.fistL = p.fistR = 0.9;
  p.skis = 0;
  p.poles = p.boardCarry = false;
  p.expr = 0;
  return RATE;
}
