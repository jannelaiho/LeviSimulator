type Spot = { x: number; z: number; interior?: string };
export type HeardPlayers = ReadonlyMap<number, { cur: Spot | null; samples?: readonly Spot[] }>;

/** Whether a player who sent a message is about there, outdoors. A player whose place is not known yet is not. */
export function senderNear(players: HeardPlayers, id: number, x: number, z: number, m: number): boolean {
  const p = players.get(id);
  const near = (c: Spot | null | undefined): boolean => !!c && !c.interior && Math.hypot(c.x - x, c.z - z) <= m;
  // a hidden tab still hears messages, but moves nobody along
  return !!p && (near(p.cur) || near(p.samples?.at(-1)));
}

/** Lets each sender through `max` times in `seconds`, so that one player cannot fill the chat or the toasts. */
export class HeardLimit<K = number> {
  private readonly at = new Map<K, number[]>();

  constructor(
    private readonly max: number,
    private readonly seconds: number,
  ) {}

  ok(who: K, now = performance.now() / 1000): boolean {
    const since = now - this.seconds;
    for (const [k, times] of this.at) if (times[times.length - 1] <= since) this.at.delete(k);
    const times = (this.at.get(who) ?? []).filter((t) => t > since);
    if (times.length >= this.max) return false;
    times.push(now);
    this.at.set(who, times);
    return true;
  }
}

/** Notes something heard under each of its names (a player may change one of them); true when none was known. */
export function firstTime(seen: Set<string>, ...names: string[]): boolean {
  const fresh = !names.some((n) => seen.has(n));
  for (const n of names) seen.add(n);
  return fresh;
}
