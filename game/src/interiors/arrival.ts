import { hash01 } from "../npc/rng";

/** game hours (one world minute a second, so 0.3 is 18 s of real time) over which a crowd change is spread */
const ARRIVE_SPREAD = 0.3;

export function lateHour(seed: number, index: number, hour: number): number {
  return hour - hash01(seed, index) * ARRIVE_SPREAD;
}
