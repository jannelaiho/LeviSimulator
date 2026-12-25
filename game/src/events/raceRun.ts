import { RACE_BETS, RACE_END } from "./rules";

const LANE_M = 3.4;
/** Metres short of the field's far end where a sleigh has halted. */
export const RACE_HALT_M = 8;
/** From where a sleigh is counted to its reindeer ahead and its runners behind, in metres. */
export const RACE_DEER_M = 2.2;
export const RACE_SLEIGH_M = -0.8;

/** Metres to the side of the field's middle where reindeer `i` runs. */
export const raceLane = (i: number): number => (i - 2.5) * LANE_M;

/** Metres along a field of `length`, `t` minutes into the race, for reindeer `i` that comes in as number `rank` from 0. */
export function raceWay(i: number, rank: number, t: number, length: number): number {
  const all = length - RACE_HALT_M;
  if (t < RACE_BETS) return 0;
  if (t >= RACE_END) return all;
  const k = (t - RACE_BETS) / (10 + rank * 1.4 + (i % 2) * 0.3);
  return Math.max(0, Math.min(1, k * k * (1.6 - 0.6 * k) + Math.sin(k * 9 + i) * 0.015 * (1 - k))) * all;
}
