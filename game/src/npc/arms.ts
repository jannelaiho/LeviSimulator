import type { Pose } from "./rig";

/** One number for where both arms are; it blends as linearly as the pose does. */
export const armsAt = (p: Pose): number => p.shL + 2 * p.shR + 3 * p.elbowL + 5 * p.elbowR + 7 * p.armOutL + 11 * p.armOutR + 13 * p.twistL + 17 * p.twistR;

/** Shoulder swing, elbow, spread and twist of an arm. */
export type Arm = readonly [number, number, number, number];
/** Left arm, right arm; null leaves one as it is. */
export type Arms = readonly [Arm | null, Arm | null];
/** One forearm over the other, each hand by the other arm's elbow. */
export const CROSSED: Arms = [
  [0.59, 1.46, 0.06, 1.18],
  [0.87, 1.88, -0.04, 1.3],
];
/** The fist is on the hip bone: an open hand would reach into the coat. */
export const ON_HIP: Arm = [-0.28, 1.49, 0.7, 0.94];
export const HIP_FIST = 0.8;

const LEFT_ON_HIP: Arms = [ON_HIP, null];
const RIGHT_ON_HIP: Arms = [null, ON_HIP];

export function handOnHip(p: Pose, left: boolean): void {
  setArms(p, left ? LEFT_ON_HIP : RIGHT_ON_HIP, 1);
  if (left) p.fistL = HIP_FIST;
  else p.fistR = HIP_FIST;
}

export function setArms(p: Pose, [l, r]: Arms, k: number): void {
  if (l) {
    p.shL += (l[0] - p.shL) * k;
    p.elbowL += (l[1] - p.elbowL) * k;
    p.armOutL += (l[2] - p.armOutL) * k;
    p.twistL += (l[3] - p.twistL) * k;
  }
  if (r) {
    p.shR += (r[0] - p.shR) * k;
    p.elbowR += (r[1] - p.elbowR) * k;
    p.armOutR += (r[2] - p.armOutR) * k;
    p.twistR += (r[3] - p.twistR) * k;
  }
}
