export const KEEP_MS = 30_000;
/** how long the player with the lowest number has the turn to dial, before the next one tries */
export const TURN_MS = 5_000;
export const RETRY_MS = 2_500;
/** two pairs out of one larger call would never find each other: whoever comes back gives an invitation this long to arrive */
export const SETTLE_MS = 3_000;
const RING_MS = 25_000;
/** longer than KEEP_MS: a friend can notice a dead connection late */
const LEFT_MS = 60_000;

interface Friend {
  nick: string;
  until: number;
  tries: number;
  ringsUntil: number;
}

interface Left {
  nick: string;
  until: number;
}

type Which = (id: number, nick: string) => boolean;

/** Remembers who dropped out of a call when a connection broke, so that the call can go on when they are back. */
export class CallKeep {
  private readonly lost = new Map<number, Friend>();
  /** friends this player hung up on: their game may still try to go on with the call by itself */
  private readonly left = new Map<number, Left>();
  private since = 0;
  private nextT = 0;

  get waiting(): boolean {
    return this.lost.size > 0;
  }

  lose(id: number, nick: string, now: number): void {
    this.lost.set(id, { nick, until: now + KEEP_MS, tries: 0, ringsUntil: 0 });
  }

  /** `nick`: a number can be given to somebody else, so the name has to fit too */
  expects(id: number, nick: string | undefined, now: number): boolean {
    const f = this.lost.get(id);
    return !!f && f.nick === nick && now < f.until;
  }

  expire(now: number): void {
    for (const [id, f] of this.lost) if (now >= f.until) this.lost.delete(id);
  }

  rejoined(id: number): void {
    this.lost.delete(id);
    this.left.delete(id);
    this.since = 0;
  }

  /** the call goes on with its first friend: the others can be asked at once */
  resumed(id: number): void {
    this.rejoined(id);
    this.nextT = 0;
  }

  gone(id: number): void {
    this.lost.delete(id);
  }

  /** Stops waiting for these friends, as if the player had hung up on them; says who they were. */
  leaveAll(which: Which, now: number): number[] {
    const out: number[] = [];
    for (const [id, f] of this.lost) if (which(id, f.nick)) this.leave(id, f.nick, now), this.lost.delete(id), out.push(id);
    return out;
  }

  ringing(id: number, now: number): void {
    const f = this.lost.get(id);
    if (f) f.ringsUntil = now + RING_MS;
  }

  rings(id: number, now: number): boolean {
    return now < (this.lost.get(id)?.ringsUntil ?? 0);
  }

  /** the player invites somebody by hand, and the server takes one invitation at a time */
  hold(now: number): void {
    this.nextT = now + RETRY_MS;
  }

  /** The player hung up on a friend, whose connection may have been dead without anybody noticing. */
  leave(id: number, nick: string, now: number): void {
    this.left.set(id, { nick, until: now + LEFT_MS });
  }

  /** The player ended the call, also for the friends who are away. */
  quit(now: number): void {
    for (const [id, f] of this.lost) this.leave(id, f.nick, now);
    this.lost.clear();
    this.since = this.nextT = 0;
  }

  hasLeft(id: number, nick: string, now: number): boolean {
    const f = this.left.get(id);
    return !!f && f.nick === nick && now < f.until;
  }

  /** Whom to ask into the call now, 0 for nobody. `members`: who is in the call with this player already. */
  pick(self: number, members: ReadonlySet<number>, reachable: Which, now: number): number {
    const here: number[] = [];
    for (const [id, f] of this.lost) if (now >= f.ringsUntil && now < f.until && reachable(id, f.nick)) here.push(id);
    if (!here.length) {
      this.since = 0;
      return 0;
    }
    this.since ||= now;
    let before = 0;
    for (const id of members.size ? members : here) if (id < self) before++;
    const settle = !members.size && this.lost.size > 2 ? SETTLE_MS : 0;
    if (now < this.nextT || now - this.since < before * TURN_MS + settle) return 0;
    this.nextT = now + RETRY_MS;
    // a lower number let its turn pass, so it may not know of the call any more: those who still wait come first
    const rank = (id: number) => this.lost.get(id)!.tries * 1e6 + (id < self ? 1e4 : 0) + id;
    const next = here.reduce((a, b) => (rank(b) < rank(a) ? b : a));
    this.lost.get(next)!.tries++;
    return next;
  }
}
