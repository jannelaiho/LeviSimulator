export const KEEP_MS = 30_000;
/** how long the player with the lowest number has the turn to dial, before the next one tries */
export const TURN_MS = 5_000;
export const RETRY_MS = 2_500;

interface Friend {
  nick: string;
  until: number;
  tries: number;
}

const NOBODY: readonly number[] = [];

/** Remembers who dropped out of a call when a connection broke, so that the call can go on when they are back. */
export class CallKeep {
  private readonly lost = new Map<number, Friend>();
  /** friends who may still try to bring this player back into a call they hung up */
  private readonly refused = new Map<number, Friend>();
  private since = 0;
  private nextT = 0;

  get waiting(): boolean {
    return this.lost.size > 0;
  }

  lose(id: number, nick: string, now: number): void {
    this.lost.set(id, { nick, until: now + KEEP_MS, tries: 0 });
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
    this.refused.delete(id);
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

  /** The player ended the call: a friend's attempt to go on with it is turned down. */
  quit(): void {
    for (const [id, f] of this.lost) this.refused.set(id, f);
    this.lost.clear();
    this.since = this.nextT = 0;
  }

  /** True once for each friend: a second ring is a new call. */
  refuses(id: number, nick: string, now: number): boolean {
    const f = this.refused.get(id);
    if (!f) return false;
    this.refused.delete(id);
    return f.nick === nick && now < f.until;
  }

  /** Whom to ask into the call now, 0 for nobody. `members`: who is in the call with this player already. */
  pick(self: number, members: ReadonlySet<number>, reachable: (id: number) => boolean, now: number): number {
    const here = this.lost.size ? [...this.lost.keys()].filter(reachable) : NOBODY;
    if (!here.length) {
      this.since = 0;
      return 0;
    }
    this.since ||= now;
    let before = 0;
    for (const id of members.size ? members : here) if (id < self) before++;
    if (now < this.nextT || now - this.since < before * TURN_MS) return 0;
    this.nextT = now + RETRY_MS;
    // a lower number let its turn pass, so it may not know of the call any more: those who still wait come first
    const rank = (id: number) => this.lost.get(id)!.tries * 1e6 + (id < self ? 1e4 : 0) + id;
    const next = here.reduce((a, b) => (rank(b) < rank(a) ? b : a));
    this.lost.get(next)!.tries++;
    return next;
  }
}
