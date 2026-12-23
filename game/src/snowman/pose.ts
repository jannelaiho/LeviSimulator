import { HIP_H, type Pose } from "../npc/rig";
import { rideArmIK } from "../player/ridePose";

const RATE = 14;
const ARM_M = 0.62;

/** Hands on the snowball while the legs keep walking. `up` is the middle of the ball above the feet, `r` its radius and `away` its distance ahead. */
export function rollPose(p: Pose, time: number, up: number, r: number, away: number, scale: number, bulk: number): number {
  const s = scale > 0.2 ? scale : 1;
  const low = Math.min(1, Math.max(0, (1.15 - up) / 0.9));
  const pat = 0.03 * Math.sin(time * 6);
  p.crouch = Math.max(p.crouch, 0.04 + 0.14 * low);
  p.hipL += 0.35 * low;
  p.hipR += 0.35 * low;
  p.kneeL += 0.5 * low;
  p.kneeR += 0.5 * low;
  p.torsoPitch = 0.1 + 0.62 * low;
  p.headPitch = 0.05 + 0.1 * low;
  const y = (up + r * 0.55) / s - (HIP_H - p.crouch);
  const z = -Math.min(away - r * 0.62, ARM_M + 0.3 * low) / s;
  const x = Math.max(0.09, r * 0.5) / s;
  rideArmIK(p, -1, -x, y + pat, z, bulk);
  rideArmIK(p, 1, x, y - pat, z, bulk);
  p.fistL = p.fistR = 0.1;
  p.skis = 0;
  p.poles = p.boardCarry = false;
  return RATE;
}
