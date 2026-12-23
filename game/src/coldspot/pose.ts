import { idlePose } from "../npc/anim";
import { boardUnderArm, boardUnderLeftArm } from "../npc/equipment";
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

export function lookPose(t: Pose, mode: string, time: number): number {
  const { boardCarry } = t;
  if (mode === "walk") idlePose(t, time, 5, 0);
  if (boardCarry) boardUnderArm(t);
  return thermometerPose(t);
}
