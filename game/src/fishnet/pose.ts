import { idlePose } from "../npc/anim";
import { HIP_H, type Pose } from "../npc/rig";
import { rideArmIK, rideLegIK } from "../player/ridePose";

export const NET_EMOTE = 17;
export const PULL_RATE = 4.8;
/** metres from the middle of the hole to somebody working the net */
export const NET_STAND = 0.84;

const HANDS_Y = 0.74;
const HAUL_M = 0.2;
const REACH = -0.62;
const RATE = 18;

/** Hand over hand: one hand hauls up while the other opens and goes down for more. */
export function netPose(p: Pose, at: number, rate: number, scale: number, bulk: number): number {
  const s = scale > 0.2 ? scale : 1;
  const w = at * rate;
  const swing = Math.sin(w);
  const rising = Math.cos(w);
  idlePose(p, at, 0, 0);
  p.crouch = 0.16;
  p.torsoPitch = 0.56;
  p.torsoYaw = 0.12 * swing;
  p.headPitch = 0.2;
  const hip = HIP_H - p.crouch;
  rideLegIK(p, -1, -0.17, 0.085 - hip, -0.16);
  rideLegIK(p, 1, 0.17, 0.085 - hip, 0.14);
  rideArmIK(p, -1, -0.07, (HANDS_Y + HAUL_M * swing) / s - hip, REACH / s, bulk);
  rideArmIK(p, 1, 0.07, (HANDS_Y - HAUL_M * swing) / s - hip, REACH / s, bulk);
  p.fistL = 0.6 + 0.35 * rising;
  p.fistR = 0.6 - 0.35 * rising;
  p.skis = 0;
  p.poles = p.boardCarry = false;
  return RATE;
}
