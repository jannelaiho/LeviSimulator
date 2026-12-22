import type { WireState } from "../net/protocol";

/**
 * The long wedding cake two players carry rides on the quest relay with quest id "weddingcake". Whoever took it out of the shop
 * owns it and is the only one who says how it is. `day` is the world day of the wedding:
 *   prog  [day, condTenths, secsDs, xDm, zDm, yawCrad, front, back]  my cake: its condition, the time since both first lifted it, where it is,
 *                                      and who holds each end (0 = nobody). Condition 0 = it is a heap of cream
 *   join  [day, owner]                 may I take a free end of that player's cake
 *   leave [day, owner, how]            I let go of that player's cake: 0 = put it down, 1 = dropped it, 2 = fell; from the owner: my cake is gone,
 *                                      and 1 = because it is the same one as yours
 *   done  [day, mate, condTenths, secsDs, ruined]  my cake arrived, carried with that player
 * Old servers relay these unchecked, so a client runs validCake on what it hears too.
 */
export const CAKE_QID = "weddingcake";
export type CakeOp = "prog" | "join" | "leave" | "done";

const MAX_ID = 1e7 - 1;
const MAX_POS_DM = 1e6;
const MAX_SECS_DS = 72_000;
const MAX_RUINED = 99;
/** an owner further from their cake than ABANDON_M gives it up, so this leaves room for a late position */
const OWNER_RANGE_CM = 16_000;

export function validCake(op: string, d: readonly unknown[], s?: WireState | null, lastOut?: readonly [number, number] | null): boolean {
  const n = (i: number, lo: number, hi: number): boolean => Number.isInteger(d[i]) && (d[i] as number) >= lo && (d[i] as number) <= hi;
  if (!n(0, 0, MAX_ID)) return false;
  if (op === "join") return d.length === 2 && n(1, 1, MAX_ID);
  if (op === "leave") return d.length === 3 && n(1, 1, MAX_ID) && n(2, 0, 2);
  if (op === "done") return d.length === 5 && n(1, 1, MAX_ID) && n(2, 1, 1000) && n(3, 0, MAX_SECS_DS) && n(4, 0, MAX_RUINED);
  if (op !== "prog" || d.length !== 8) return false;
  if (!n(1, 0, 1000) || !n(2, 0, MAX_SECS_DS) || !n(3, -MAX_POS_DM, MAX_POS_DM) || !n(4, -MAX_POS_DM, MAX_POS_DM) || !n(5, -315, 315)) return false;
  if (!n(6, 0, MAX_ID) || !n(7, 0, MAX_ID) || (d[6] !== 0 && d[6] === d[7])) return false;
  if (s === undefined) return true;
  if (!s) return false;
  const at = s[11] ? lastOut : ([s[0], s[2]] as const);
  return !at || Math.hypot((d[3] as number) * 10 - at[0], (d[4] as number) * 10 - at[1]) <= OWNER_RANGE_CM;
}
