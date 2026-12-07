/** Pure pose helpers for carrying snow equipment and animating it between shoulders and feet. */
import type { Pose } from "./rig";

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v: number) => v * v * (3 - 2 * v);

/** Skis carried on the right shoulder: the right hand comes up and holds them. */
export function skisOnShoulder(p: Pose): void {
  p.skis = 2;
  p.poles = false;
  p.board = false;
  p.boardCarry = false;
  p.shR = 0.55;
  p.elbowR = 2.35;
  p.armOutR = 0.15;
  p.twistR = 0.2;
}

/** A snowboard carried upright from the right shoulder. */
export function boardOnShoulder(p: Pose): void {
  p.skis = 0;
  p.poles = false;
  p.board = false;
  p.boardCarry = true;
  p.shR = 0.55;
  p.elbowR = 2.2;
  p.armOutR = 0.28;
  p.twistR = 0.45;
}

/** One short body bend while skis / a board move between shoulder and feet. */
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

/** Body yaw offset for riding a board; it eases sideways during equip / unequip. */
export function equipmentBoardYaw(puttingOn: boolean, u: number): number {
  const phase = smooth(clamp01(u));
  return (puttingOn ? phase : 1 - phase) * (Math.PI / 2);
}
