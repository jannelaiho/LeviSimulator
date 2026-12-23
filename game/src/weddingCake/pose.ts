import { freeHandBusy } from "../npc/equipment";
import type { Pose } from "../npc/rig";

/** Arms straight down round the poles, leaning towards the load; `ahead` is 1 when the cake is in front and -1 when it follows. */
export function polePose(p: Pose, ahead: number): void {
  p.shL = p.shR = 0.06 + ahead * 0.2;
  p.elbowL = p.elbowR = 0.12;
  p.armOutL = p.armOutR = 0.14;
  p.twistL = p.twistR = 0;
  p.torsoPitch = Math.max(p.torsoPitch, 0.02) + 0.05;
  freeHandBusy(p);
  p.boardCarry = false;
}

export function piecePose(p: Pose): void {
  p.shL = p.shR = 0.72;
  p.elbowL = p.elbowR = 0.95;
  p.armOutL = p.armOutR = 0.04;
  p.twistL = p.twistR = 0.1;
  p.torsoPitch = -0.04;
  freeHandBusy(p);
  p.boardCarry = false;
}
