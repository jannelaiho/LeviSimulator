type Spot = { x: number; z: number; interior?: string };
type HeardPlayer = { cur: Spot | null; samples?: readonly Spot[] };
export type HeardPlayers = ReadonlyMap<number, HeardPlayer>;

const within = (c: Spot | null | undefined, x: number, z: number, room: string, m: number): boolean =>
  !!c && (c.interior ?? "") === room && Math.hypot(c.x - x, c.z - z) <= m;

function heardWithin(players: HeardPlayers, id: number, x: number, z: number, room: string, m: number): boolean {
  const p = players.get(id);
  // a hidden tab still hears messages, but moves nobody along
  return !!p && (within(p.cur, x, z, room, m) || within(p.samples?.at(-1), x, z, room, m));
}

const numbersWithin = (c: Spot | null | undefined, x: number, z: number, m: number): boolean => !!c && Math.hypot(c.x - x, c.z - z) <= m;

/** Whether a player's numbers, as drawn or as last heard, are within m of (x, z), whatever room they are in: the server goes by these alone when it passes villagers on, and indoors they count from the room's own corner. */
export const numbersNear = (p: HeardPlayer, x: number, z: number, m: number): boolean =>
  numbersWithin(p.cur, x, z, m) || numbersWithin(p.samples?.at(-1), x, z, m);

/** Whether a player who sent a message is about there, in the same room or both outdoors. A player whose place is not known yet is not. */
export const senderBeside = (players: HeardPlayers, id: number, here: Spot, m: number): boolean =>
  heardWithin(players, id, here.x, here.z, here.interior ?? "", m);

export const senderNear = (players: HeardPlayers, id: number, x: number, z: number, m: number): boolean => heardWithin(players, id, x, z, "", m);

const isIn = (c: Spot | null | undefined, room: string): boolean => !!c && (c.interior ?? "") === room;

/** Whether a player is drawn in this room or was last heard there. The room "" is outdoors. */
export const heardIn = (p: HeardPlayer, room: string): boolean => isIn(p.cur, room) || isIn(p.samples?.at(-1), room);

/** Whether a player was in this room by the newest word of them, wherever they are drawn. One whose place is not known yet is outdoors. */
export const lastHeardIn = (p: HeardPlayer | undefined, room: string): boolean => ((p?.samples?.at(-1) ?? p?.cur)?.interior ?? "") === room;

/** Whether a player who sent a message is anywhere in this room. Nobody is in no room. */
export function senderInRoom(players: HeardPlayers, id: number, room: string | undefined): boolean {
  const p = players.get(id);
  return !!p && !!room && heardIn(p, room);
}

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
