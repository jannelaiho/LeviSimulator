import type { QuestData, WireState } from "../net/protocol";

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

export const isNearCm = (state: WireState | null, x: number, z: number): boolean => !!state && !state[11] && Math.hypot(state[0] - x, state[2] - z) < NEAR_CM;

export function validRoof(op: string, data: QuestData, state: WireState | null): boolean {
  const mark = op === "mark";
  if ((!mark && op !== "done") || data.length !== (mark ? 5 : 3) || !data.every((v) => Number.isInteger(v))) return false;
  const [roof, part, cm] = data as number[];
  if (roof < 0 || roof >= MAX_ROOFS || (mark && (part < 0 || part >= MAX_PARTS || cm < 1 || cm > MAX_CM))) return false;
  const [x, z] = data.slice(-2) as number[];
  return isNearCm(state, x, z);
}
