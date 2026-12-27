import type { MushOpts } from "../../../../../places/levi/content/tours/pose";
import { idlePose } from "../../../npc/anim";
import type { Pose } from "../../../npc/rig";

export const TOUR_MUSH_EMOTE = 13;
export const TOUR_SEAT_EMOTE = 14;
export const sitInRide = (): void => {};
export const tourEmotePose = (): number => 0;
export function mushPose(t: Pose, o: MushOpts): number {
  idlePose(t, o.time, 5, 0);
  return 0;
}
