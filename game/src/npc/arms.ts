import type { Pose } from "./rig";

/** One number for where both arms are; it blends as linearly as the pose does. */
export const armsAt = (p: Pose): number => p.shL + 2 * p.shR + 3 * p.elbowL + 5 * p.elbowR + 7 * p.armOutL + 11 * p.armOutR + 13 * p.twistL + 17 * p.twistR;
