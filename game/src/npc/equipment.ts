import type { Pose } from "./rig";
import { clamp01, smooth } from "../math.ts";

export const CARRY_FIST = 0.7;

export function skisOnShoulder(p: Pose): void {
  p.skis = 2;
  p.stand = 0;
  p.poles = false;
  p.board = false;
  p.boardCarry = false;
  p.shR = 0.55;
  p.elbowR = 2.35;
  p.armOutR = 0.15;
  p.twistR = 0.2;
  p.fistR = CARRY_FIST;
}

export function boardOnShoulder(p: Pose): void {
  p.skis = 0;
  p.poles = false;
  p.board = false;
  p.boardCarry = true;
  p.stand = 0;
  p.shR = 0.55;
  p.elbowR = 2.2;
  p.armOutR = 0.28;
  p.twistR = 0.45;
  p.fistR = CARRY_FIST;
}

export function equipmentPose(p: Pose, board: boolean, puttingOn: boolean, u: number): void {
  const phase = clamp01(u);
  const carried = puttingOn ? phase < 0.38 : phase > 0.52;
  const bend = Math.sin(phase * Math.PI);
  p.crouch += (board ? 0.18 : 0.24) * bend;
  p.torsoPitch += 0.42 * bend;
  p.headPitch += 0.12 * bend;
  p.shL += 0.16 * bend;
  p.kneeL += 0.18 * bend;
  p.kneeR += 0.18 * bend;
  if (carried) {
    if (board) boardOnShoulder(p);
    else skisOnShoulder(p);
  } else if (board) {
    p.skis = 0;
    p.poles = false;
    p.board = true;
    p.boardCarry = false;
  } else {
    p.skis = 1;
    p.poles = true;
    p.board = false;
    p.boardCarry = false;
  }
}

export const BOARD_STANCE_YAW = -Math.PI / 2;

export const BOARD_SKID_YAW = 0.9;
export const BOARD_SKID_EDGE = -0.6;

export function equipmentBoardYaw(puttingOn: boolean, u: number): number {
  const phase = smooth(clamp01(u));
  return (puttingOn ? phase : 1 - phase) * BOARD_STANCE_YAW;
}
