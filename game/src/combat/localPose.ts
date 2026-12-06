/**
 * (fight2) The local player's fight overlay from the sim's brawl state (src/sim/brawl.ts): the move in progress,
 * guard, dodge, the reaction to a hit by zone, groggy. Used outdoors (src/player/avatar.ts fightPose) and inside
 * bars (src/interiors/fight.ts swingPose). Returns the smoothing rate, or null when there is nothing to show.
 */
import type { Pose } from "../npc/rig";
import type { BrawlState } from "../sim/brawl";
import { DEFAULT_MOVE, DODGE_T } from "./moves";
import { dodgePose, groggyPose, guardArms, movePose, reactPose } from "./poses";

export function localFightPose(t: Pose, b: BrawlState, time: number): number | null {
  if (b.downT > 0) return null;
  let rate: number | null = null;
  const sw = b.swing;
  if (sw) {
    rate = movePose(t, sw.move ?? DEFAULT_MOVE[sw.kind], sw.t, sw.slow ?? 1, sw.hit === false);
  } else if (b.dodge) {
    const k = Math.sin(Math.min(1, b.dodge.t / DODGE_T) * Math.PI);
    dodgePose(t, Math.max(0.3, k), 0);
    rate = 26;
  } else if ((b.guard ?? 0) > 0.05) {
    guardArms(t, Math.min(1, b.guard ?? 0));
    rate = 24;
  } else if (b.calm < 2.5) {
    // fists up, bouncing on the toes
    t.shL = 1.15;
    t.elbowL = 2.1;
    t.armOutL = 0.25;
    t.shR = 0.95;
    t.elbowR = 2.2;
    t.armOutR = 0.25;
    t.crouch = Math.max(t.crouch, 0.1 + 0.05 * Math.sin(time * 9));
    t.torsoPitch += 0.1;
    rate = 16;
  }
  const r = b.react;
  if (r && r.t < 0.7) {
    // snaps in fast, eases out
    const k = r.k * Math.min(1, r.t / 0.05) * Math.max(0, 1 - r.t / 0.7) * (r.blocked ? 0.5 : 1);
    reactPose(t, r.zone, k, r.side);
    rate = Math.max(rate ?? 0, 22);
  }
  if ((b.groggy ?? 0) > 0.45) {
    groggyPose(t, Math.min(1, ((b.groggy ?? 0) - 0.45) * 2), time);
    rate ??= 10;
  }
  return rate;
}
