import type { Pose } from "./rig";

/** Standing under a double bass: bent at the waist, one hand on the strap, the accordion pulling the other shoulder down. */
export function haulGear(p: Pose, t: number): void {
  const b = Math.sin(t * 1.25);
  p.rootRoll = 0;
  p.pelvisYaw = 0.14;
  p.torsoRoll = 0.1;
  p.torsoPitch = 0.16 + b * 0.012;
  p.torsoYaw = -0.12;
  p.headPitch = 0.16;
  p.headYaw = -0.6 + 0.12 * Math.sin(t * 0.23);
  p.hipL = 0.3;
  p.kneeL = 0.24;
  p.legOutL = 0.05;
  p.hipR = -0.12;
  p.kneeR = 0.16;
  p.legOutR = 0.16;
  p.footR = 0;
  p.shR = 0.1;
  p.elbowR = 1.95;
  p.armOutR = 0.3;
  p.twistR = 0.35;
  p.shL = 0.34;
  p.elbowL = 0.4;
  p.armOutL = 0.34;
  p.poleL = -0.45;
}
