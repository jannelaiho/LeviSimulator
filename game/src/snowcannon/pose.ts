import { idlePose } from "../npc/anim";
import type { Pose } from "../npc/rig";

/** Second-page emote id. */
export const KNOCK_EMOTE = 29;
export const SWING_S = 0.45;
/** Where somebody knocking stands, in the cannon's own frame: before the fan, to the left where the ice is heaviest, or beside a friend already there. */
export const KNOCK_STANDS = [
  { x: -0.45, z: 2.05 },
  { x: 0.5, z: 2.05 },
] as const;
const RATE = 30;

/** `at` is seconds since the press: the mallet goes back over the shoulder and comes down on the ice. */
export function knockPose(p: Pose, time: number, at: number): number {
  idlePose(p, time, 0, 0);
  const k = Math.min(1, at / SWING_S);
  const lift = k < 0.35 ? k / 0.35 : Math.max(0, 1 - (k - 0.35) / 0.2);
  p.shR = 1.45 + lift * 1.2;
  p.elbowR = 0.2 + lift * 1.05;
  p.armOutR = 0.04;
  p.torsoYaw = -0.3 * lift + 0.15;
  p.torsoPitch = 0.12 - 0.15 * lift;
  p.headPitch = -0.12;
  p.shL = 0.5;
  p.elbowL = 0.6;
  p.fistR = 0.9;
  p.skis = 0;
  p.poles = p.boardCarry = p.cup = false;
  return RATE;
}
