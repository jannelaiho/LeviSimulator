import type { QuestData, WireState } from "../net/protocol";

export const MAX_PARTS = 24;
export const MAX_CM = 250;

/**
 * Snow that comes off a roof (questId "roofload"): mark [roof, part, depth in cm, xCm, zCm of that eave], and a doorway dug free
 * done [roof, xCm, zCm]. An older server relays both, an older client ignores them.
 */
export const ROOF_QID = "roofload";
const MAX_ROOFS = 32;
const NEAR_CM = 8000;

export function validRoof(op: string, data: QuestData, state: WireState | null): boolean {
  const mark = op === "mark";
  if ((!mark && op !== "done") || data.length !== (mark ? 5 : 3) || !data.every((v) => Number.isInteger(v))) return false;
  const [roof, part, cm] = data as number[];
  if (roof < 0 || roof >= MAX_ROOFS || (mark && (part < 0 || part >= MAX_PARTS || cm < 1 || cm > MAX_CM))) return false;
  const [x, z] = data.slice(-2) as number[];
  return !!state && !state[11] && Math.hypot(state[0] - x, state[2] - z) < NEAR_CM;
}
