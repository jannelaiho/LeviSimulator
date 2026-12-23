import { boardUnderLeftArm } from "../npc/equipment";
import type { Pose } from "../npc/rig";

export const COLD_EMOTE = 22;
const RATE = 12;

export function thermometerPose(p: Pose): number {
  p.shR = 0.7;
  p.elbowR = 1.15;
  p.armOutR = 0.05;
  p.headPitch = 0.16;
  boardUnderLeftArm(p);
  return RATE;
}
