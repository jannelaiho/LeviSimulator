/**
 * Players in the same sauna taking the avanto dare together, over the quest relay (old clients ignore unknown quest
 * ids, and an old server relays them unchecked). Pure bookkeeping, no three.js, so a unit test can run it.
 *
 * Quest id "avanto", data[0] the player who went in first (the host) and data[1] that dare's run number:
 *   open [host, run, seed, age]  the host is in the ice hole, went in age tenths of a second ago; seed fixes the
 *                              sauna-goers' limits. Resent while the dare can be joined, for players who walk in late
 *   join [host, run]           a player went in too, within JOIN_S of the open
 *   done [host, run, tenths]   a player climbed out after this many tenths of a second on the host's clock
 *
 * Everyone runs the dare on the host's clock, so the three sauna-goers climb out at the same moment on every screen.
 * A player's own win is settled on their own screen once every friend in the dare is out: the last one in wins.
 */
import { AVANTO_DONE_MAX } from "../net/protocol";

export { AVANTO_QID } from "../net/protocol";

/** a friend's dare can be joined this long after they went in (seconds) */
export const JOIN_S = 10;
/** a seed travels as a whole number below this, which the relay keeps exact */
export const SEED_MOD = 9_999_991;
/** a player out of the ice hole waits at most this long to hear the others climb out (seconds) */
export const SETTLE_S = 90;
/** the host resends its open this often while the dare can be joined (seconds) */
export const OPEN_EVERY = 2;

export function wireSeed(rng: number): number {
  return Math.abs(Math.floor(rng)) % SEED_MOD;
}

export function tenths(t: number): number {
  return Math.max(0, Math.min(AVANTO_DONE_MAX, Math.round(t * 10)));
}

/** One dare as a player hears it: who is in it, and when each climbed out (seconds on the host's clock, -1 still in). */
export interface Party {
  host: number;
  run: number;
  seed: number;
  /** the room the dare is in */
  room: string;
  /** when the open was heard or sent (seconds, the caller's clock) */
  at: number;
  /** every player in the dare but the one keeping this record */
  friends: Map<number, number>;
}

export function newParty(host: number, run: number, seed: number, room: string, at: number): Party {
  return { host, run, seed, room, at, friends: new Map() };
}

export function matches(p: Party | null, data: readonly unknown[]): p is Party {
  return !!p && data[0] === p.host && data[1] === p.run;
}

/** Whether a friend's open can still be joined at `now` from `room`: in time, and with someone still in the water. */
export function joinable(p: Party | null, room: string | undefined, now: number): p is Party {
  return !!p && !!room && p.room === room && now - p.at >= 0 && now - p.at <= JOIN_S && friendsIn(p) > 0;
}

/**
 * A join or done heard for this dare. The host counts as in from the open. A climb-out counts only from a player in
 * the dare and in range (an old server relays it unchecked).
 */
export function hear(p: Party, self: number, id: number, op: string, data: readonly unknown[]): void {
  if (id === self) return;
  if (op === "join" && !p.friends.has(id)) p.friends.set(id, -1);
  else if (op === "done" && p.friends.has(id) && typeof data[2] === "number" && data[2] >= 0 && data[2] <= AVANTO_DONE_MAX) p.friends.set(id, data[2] / 10);
}

/** A friend left the room or the game while in: they count as out now. */
export function gone(p: Party, id: number, t: number): void {
  if (p.friends.get(id) === -1) p.friends.set(id, t);
}

export function friendsIn(p: Party | null): number {
  if (!p) return 0;
  let n = 0;
  for (const t of p.friends.values()) if (t < 0) n++;
  return n;
}

/**
 * Whether staying `t` seconds outlasted every friend; null while a friend is still in. Both sides are compared in
 * the tenths that travel, so every screen agrees on who won.
 */
export function outlasted(p: Party | null, t: number): boolean | null {
  if (!p) return true;
  t = tenths(t) / 10;
  for (const ft of p.friends.values()) {
    if (ft < 0) return null;
    if (ft >= t) return false;
  }
  return true;
}
