type Spot = { x: number; z: number; interior?: string };
export type HeardPlayers = ReadonlyMap<number, { cur: Spot | null; samples?: readonly Spot[] }>;

/** Whether a player who sent a message is about there, in the same room or both outdoors. A player whose place is not known yet is not. */
export function senderBeside(players: HeardPlayers, id: number, here: Spot, m: number): boolean {
  const p = players.get(id);
  const near = (c: Spot | null | undefined): boolean => !!c && (c.interior ?? "") === (here.interior ?? "") && Math.hypot(c.x - here.x, c.z - here.z) <= m;
  // a hidden tab still hears messages, but moves nobody along
  return !!p && (near(p.cur) || near(p.samples?.at(-1)));
}

export const senderNear = (players: HeardPlayers, id: number, x: number, z: number, m: number): boolean => senderBeside(players, id, { x, z }, m);

/** Whether a player is known to be outdoors somewhere that is not `here`. One indoors, or whose place is not known yet, may have been there. */
export function senderElsewhere(players: HeardPlayers, id: number, here: (x: number, z: number) => boolean): boolean {
  const p = players.get(id);
  const last = p?.samples?.at(-1);
  if (!p || (!p.cur && !last)) return false;
  const mayBe = (c: Spot | null | undefined): boolean => !!c && (!!c.interior || here(c.x, c.z));
  return !mayBe(p.cur) && !mayBe(last);
}

export const senderAway = (players: HeardPlayers, id: number, x: number, z: number, m: number): boolean =>
  senderElsewhere(players, id, (px, pz) => Math.hypot(px - x, pz - z) <= m);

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
