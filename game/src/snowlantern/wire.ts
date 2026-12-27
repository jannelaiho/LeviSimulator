import { isInt } from "../net/checks.ts";
import type { WireState } from "../net/protocol";
import { BUILT, LIT_BIT } from "./rules.ts";

/**
 * Snow lanterns ride on the quest relay ("q" / "Q") with questId "snowlantern"; old clients ignore it and old servers relay it.
 *   mark [sid, x cm, z cm, state]   my lantern `sid` stands there; state is its rings, plus 8 with the candle lit
 *   leave [sid]                     it is no more
 *   join []                         I just came: tell me yours
 * A server that keeps lanterns says the same words of those whose builder left, as player `LANTERN_ROOM_ID`,
 * which pages from before that do not listen to.
 */
export const LANTERN_QID = "snowlantern";

export const PUT = "mark";
export const GONE = "leave";
export const ASK = "join";
export const LANTERN_ROOM_ID = -1;

export const SID_MAX = 9_999_999;
const CM_MAX = 2_000_000;

export interface Put {
  sid: number;
  x: number;
  z: number;
  stage: number;
  lit: boolean;
}

export function validLantern(op: string, data: readonly unknown[]): boolean {
  if (op === ASK) return data.length === 0;
  if (!isInt(data[0], 1, SID_MAX)) return false;
  if (op === GONE) return data.length === 1;
  if (op !== PUT || data.length !== 4 || !isInt(data[1], -CM_MAX, CM_MAX) || !isInt(data[2], -CM_MAX, CM_MAX)) return false;
  const state = data[3];
  return isInt(state, 1, BUILT) || state === BUILT + LIT_BIT;
}

export const mayLantern = (op: string, data: readonly unknown[], sender: WireState | null): boolean => validLantern(op, data) && (op === ASK || !!sender);

export const encodePut = (sid: number, x: number, z: number, state: number): number[] => [sid, Math.round(x * 100), Math.round(z * 100), state];

/** Only for data that `validLantern` passed as a `PUT`. */
export function decodePut(data: readonly unknown[], out: Put): Put {
  const [sid, x, z, state] = data as number[];
  out.sid = sid;
  out.x = x / 100;
  out.z = z / 100;
  out.lit = state >= LIT_BIT;
  out.stage = state % LIT_BIT;
  return out;
}
