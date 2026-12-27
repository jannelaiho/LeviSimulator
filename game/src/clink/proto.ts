import { isInt } from "../net/checks.ts";

export const CLINK_QID = "clink";
export const CLINK_OP = "open";
export const CLINK_RANGE_M = 1.35;

const WALK = 0;
const INSIDE = 3;
const PLAYER_MAX = 2 ** 31 - 1;

type St = readonly unknown[] | null;

/** A raised glass names the one player it is held out to. */
export function validClink(op: string, d: readonly unknown[], sender: number, s: St): boolean {
  if (op !== CLINK_OP || d.length !== 1 || !s || (s[4] !== WALK && s[4] !== INSIDE)) return false;
  return isInt(d[0], 1, PLAYER_MAX) && d[0] !== sender;
}

export function clinkPeer(op: string, d: readonly unknown[], sender: number): number {
  const peer = d[0];
  return op === CLINK_OP && isInt(peer, 1, PLAYER_MAX) && peer !== sender ? peer : 0;
}
