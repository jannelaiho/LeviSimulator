import { idlePose } from "../npc/anim";
import { HIP_H, type Pose } from "../npc/rig";
import { rideArmIK, rideLegIK } from "../player/ridePose";

/** Second-page emote id: leaning on a car that will not start. */
export const PUSH_EMOTE = 23;
export const HEAVE_S = 0.7;
/** metres from the bodywork to the feet of whoever pushes */
export const PUSH_STAND = 0.62;
const HANDS_UP = 0.93;
const RATE = 18;

/** 0 leaning and waiting, 1 at the hardest of a shove, `at` seconds after the press. */
export function heave(at: number): number {
  if (at < 0 || at >= HEAVE_S) return 0;
  const u = at / HEAVE_S;
  return u < 0.35 ? Math.sin((u / 0.35) * (Math.PI / 2)) : Math.cos(((u - 0.35) / 0.65) * (Math.PI / 2));
}

export function pushPose(p: Pose, time: number, at: number, scale: number, bulk: number): number {
  const s = scale > 0.2 ? scale : 1;
  const k = heave(at);
  idlePose(p, time, 0, 0);
  p.crouch = 0.2 - 0.07 * k;
  p.torsoPitch = 0.62 + 0.24 * k;
  p.headPitch = -0.1 + 0.4 * k;
  p.torsoRoll = 0.03 * Math.sin(at * 34) * k;
  const hip = HIP_H - p.crouch;
  rideLegIK(p, -1, -0.12, 0.085 - hip, 0.02);
  rideLegIK(p, 1, 0.14, 0.1 - hip, 0.52 + 0.06 * k);
  p.footR = -0.35;
  rideArmIK(p, -1, -0.24, HANDS_UP / s - hip, -PUSH_STAND / s, bulk);
  rideArmIK(p, 1, 0.24, HANDS_UP / s - hip, -PUSH_STAND / s, bulk);
  p.fistL = p.fistR = 0;
  p.skis = 0;
  p.poles = p.boardCarry = false;
  p.expr = k > 0.3 ? 1 : 0;
  return RATE;
}

const CAR_HALF_WIDE = 0.92;
const CAR_HALF_LONG = 2.15;
const _spot = { x: 0, z: 0, yaw: 0 };

/** Where to stand to push: behind or in front of the car, whichever is nearer; `side` true gives the nearer side instead, for a car parked against something. */
export function pushSpot(car: { x: number; z: number; yaw?: number }, px: number, pz: number, side: boolean): typeof _spot {
  const yaw = car.yaw ?? 0;
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const along = (px - car.x) * fx + (pz - car.z) * fz;
  const across = -(px - car.x) * fz + (pz - car.z) * fx;
  let d: number;
  let nx: number;
  let nz: number;
  if (side) {
    const s = across < 0 ? -1 : 1;
    nx = -fz * s;
    nz = fx * s;
    d = CAR_HALF_WIDE + PUSH_STAND;
  } else {
    const s = along < 0 ? -1 : 1;
    nx = fx * s;
    nz = fz * s;
    d = CAR_HALF_LONG + PUSH_STAND;
  }
  _spot.x = car.x + nx * d;
  _spot.z = car.z + nz * d;
  _spot.yaw = Math.atan2(nx, nz);
  return _spot;
}
