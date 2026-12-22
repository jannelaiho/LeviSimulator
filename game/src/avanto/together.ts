import { AVANTO_DONE_MAX } from "../net/protocol";

export { AVANTO_QID } from "../net/protocol";

export const JOIN_S = 10;
export const SEED_MOD = 9_999_991;
export const SETTLE_S = 90;
const LATE_S = 5;
export const OPEN_EVERY = 2;

export function wireSeed(rng: number): number {
  return Math.abs(Math.floor(rng)) % SEED_MOD;
}

export function tenths(t: number): number {
  return Math.max(0, Math.min(AVANTO_DONE_MAX, Math.round(t * 10)));
}

export interface Party {
  host: number;
  run: number;
  seed: number;
  room: string;
  at: number;
  friends: Map<number, number>;
}

export function newParty(host: number, run: number, seed: number, room: string, at: number): Party {
  return { host, run, seed, room, at, friends: new Map() };
}

export function matches(p: Party | null, data: readonly unknown[]): p is Party {
  return !!p && data[0] === p.host && data[1] === p.run;
}

export function joinable(p: Party | null, room: string | undefined, now: number): p is Party {
  return !!p && !!room && p.room === room && now - p.at >= 0 && now - p.at <= JOIN_S && friendsIn(p) > 0;
}

export function hear(p: Party, self: number, id: number, op: string, data: readonly unknown[], now: number): void {
  if (id === self) return;
  const elapsed = now - p.at;
  if (op === "join" && !p.friends.has(id) && elapsed <= JOIN_S + LATE_S) p.friends.set(id, -1);
  else if (op === "done" && p.friends.has(id) && typeof data[2] === "number" && data[2] >= 0 && data[2] <= AVANTO_DONE_MAX && data[2] / 10 <= elapsed + LATE_S)
    p.friends.set(id, data[2] / 10);
}

export function gone(p: Party, id: number, t: number): void {
  if (p.friends.get(id) === -1) p.friends.set(id, t);
}

export function friendsIn(p: Party | null): number {
  if (!p) return 0;
  let n = 0;
  for (const t of p.friends.values()) if (t < 0) n++;
  return n;
}

export function outlasted(p: Party | null, t: number): boolean | null {
  if (!p) return true;
  t = tenths(t) / 10;
  for (const ft of p.friends.values()) {
    if (ft < 0) return null;
    if (ft >= t) return false;
  }
  return true;
}
