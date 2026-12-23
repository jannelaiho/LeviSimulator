import type { QuestData, WireState } from "../net/protocol";
import { place } from "../place";

export const MAX_PARTS = 24;
export const MAX_CM = 250;

/**
 * Snow that comes off a roof (questId "roofload"): mark [roof, part, depth in cm, xCm, zCm of that eave], and a doorway dug free
 * done [roof, xCm, zCm]. An older server relays both, an older client ignores them.
 * The room alone sends roster [roof, day, door free 0/1, parts 0-11, parts 12-23] (keep.ts) to a player who joins: what came
 * off that roof on that day of the last week, two base 36 digits of cm a part. An older server sends none or only today's,
 * an older client ignores the op, and days before yesterday.
 * prog is a roster with [xCm, zCm] of the roof behind it: a player who comes to a roof tells what they cleared there without this
 * room. An older server drops it, an older client ignores it.
 */
export const ROOF_QID = "roofload";
export const MAX_ROOFS = 32;
const NEAR_CM = 8000;
const AT_ROOF_M = 5;

export function isAtRoof(roof: number, xCm: number, zCm: number): boolean {
  const at = place.roofs?.[roof];
  return !!at && Math.hypot(at[0] - xCm / 100, at[1] - zCm / 100) < at[2] + AT_ROOF_M;
}

/** The place told belongs to that roof, and the player who tells is near. */
export const maySay = (state: WireState | null, roof: number, xCm: number, zCm: number): boolean =>
  !!state && !state[11] && isAtRoof(roof, xCm, zCm) && Math.hypot(state[0] - xCm, state[2] - zCm) < NEAR_CM;

export function validRoof(op: string, data: QuestData, state: WireState | null): boolean {
  const mark = op === "mark";
  if ((!mark && op !== "done") || data.length !== (mark ? 5 : 3) || !data.every((v) => Number.isInteger(v))) return false;
  const [roof, part, cm] = data as number[];
  if (roof < 0 || roof >= MAX_ROOFS || (mark && (part < 0 || part >= MAX_PARTS || cm < 1 || cm > MAX_CM))) return false;
  const [x, z] = data.slice(-2) as number[];
  return maySay(state, roof, x, z);
}
