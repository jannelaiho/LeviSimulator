import type { Pose } from "./rig";
import { clamp01, smooth } from "../math.ts";

export const CARRY_FIST = 0.7;

/** Boots without skis: `standOnSlope` tilts them, so the pose must not carry the slope as well. */
export function bootsOnly(p: Pose): void {
  p.stand = 0;
  p.footPitch = 0;
  p.footRoll = 0;
}

const onSnow = (p: Pose): boolean => p.skis === 1 || p.board;

/** What tilts the feet changes at once when skis go on or come off, so the tilt cannot be blended. */
export function swapFooting(from: Pose, to: Pose): void {
  if (onSnow(from) === onSnow(to)) return;
  from.footPitch = to.footPitch;
  from.footRoll = to.footRoll;
}

export function skisOnShoulder(p: Pose): void {
  p.skis = 2;
  p.poles = false;
  p.board = false;
  p.boardCarry = false;
  p.shR = 0.55;
  p.elbowR = 2.35;
  p.armOutR = 0.15;
  p.twistR = 0.2;
  p.fistR = CARRY_FIST;
  p.shL = Math.min(p.shL, 0.6);
  p.elbowL = Math.min(p.elbowL, 0.6);
  p.armOutL = Math.min(p.armOutL, 0.22);
  p.twistL = Math.min(p.twistL, 0.15);
}

const BUSY_FIST = 0.1;
export const freeHandBusy = (p: Pose): void => {
  if (p.skis === 2) p.fistL = Math.max(p.fistL, BUSY_FIST);
};

export function boardUnderArm(p: Pose): void {
  p.skis = 0;
  p.poles = false;
  p.board = false;
  p.boardCarry = true;
  p.boardLeft = false;
  p.shR = -0.04;
  p.elbowR = 0.16;
  p.armOutR = 0.2;
  p.twistR = 0;
  p.fistR = CARRY_FIST;
}

/** For a pose that needs the right arm and leaves the left one free. */
export function boardUnderLeftArm(p: Pose): void {
  if (!p.boardCarry) return;
  p.boardLeft = true;
  p.shL = -0.04;
  p.elbowL = 0.16;
  p.armOutL = 0.2;
  p.twistL = 0;
  p.fistL = CARRY_FIST;
}

/** Keeps a carried board under an arm that is not busy, and out of sight while both are. */
export function holdBoard(p: Pose, rightBusy: boolean, leftBusy: boolean): void {
  if (!p.boardCarry) return;
  if (!rightBusy && !p.boardLeft) boardUnderArm(p);
  else if (leftBusy) p.boardCarry = false;
  else boardUnderLeftArm(p);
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
    bootsOnly(p);
    p.xc = false;
    if (board) boardUnderArm(p);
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
