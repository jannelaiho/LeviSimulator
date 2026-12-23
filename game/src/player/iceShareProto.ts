import { VEHICLE_SPECS } from "../sim/vehicleBase";

/**
 * Holes in the lake ice and the vehicles that sank in them, on the quest relay:
 *   join  []                                       I have just come in: tell me what is open
 *   open  [xCm, zCm, rCm, ageS, 0|1]               a hole (1: a vehicle made it), told again when it grows
 *   mark  [xCm, zCm, yaw, ageS, "kind:colour"]     a vehicle that went through
 *   prog  [ageS, n, x1, z1, x2, z2, x3, z3]        n patches a skier opened, from the first over the middle to the last (cm);
 *                                                  told only by that skier. An older server drops it
 * Whoever knows them answers, so a hole outlives the player who made it. Older clients ignore the id.
 */
export const ICEHOLE_QID = "icehole";
const MAX_CM = 1_000_000;
export const MAX_AGE_S = 600;
const MIN_R = 1;
export const MAX_R = 6;
export const TRAIL_AGE_S = 180;
export const TRAIL_MAX = 8;
const TRAIL_HALF_CM = 2500;

const intIn = (n: unknown, lo: number, hi: number): n is number => Number.isInteger(n) && (n as number) >= lo && (n as number) <= hi;
export const WHAT = /^([a-z]+):([0-9a-f]{6})$/;

function validTrail(d: readonly unknown[]): boolean {
  if (d.length !== 8 || !intIn(d[0], 0, TRAIL_AGE_S) || !intIn(d[1], 1, TRAIL_MAX) || !d.slice(2).every((v) => intIn(v, -MAX_CM, MAX_CM))) return false;
  const [, , x1, z1, x2, z2, x3, z3] = d as number[];
  return Math.hypot(x2 - x1, z2 - z1) <= TRAIL_HALF_CM && Math.hypot(x3 - x2, z3 - z2) <= TRAIL_HALF_CM;
}

export function validIceHole(op: string, d: readonly unknown[]): boolean {
  if (op === "join") return d.length === 0;
  if (op === "prog") return validTrail(d);
  if (d.length !== 5 || !intIn(d[0], -MAX_CM, MAX_CM) || !intIn(d[1], -MAX_CM, MAX_CM) || !intIn(d[3], 0, MAX_AGE_S)) return false;
  if (op === "open") return intIn(d[2], MIN_R * 100, MAX_R * 100) && intIn(d[4], 0, 1);
  if (op !== "mark" || !intIn(d[2], -315, 315) || typeof d[4] !== "string") return false;
  const what = WHAT.exec(d[4]);
  return !!what && Object.hasOwn(VEHICLE_SPECS, what[1]);
}
