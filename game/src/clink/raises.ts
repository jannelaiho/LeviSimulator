import { RAISE_MAX_S } from "../hands/timing";

/** An answer sent just before the glass came down is still on its way. */
const LATE_S = 2;

interface Raise {
  to: number;
  at: number;
}

/** Who holds a glass out to whom. A glass raised back to the one who raised theirs is the clink. */
export class Raises {
  private readonly up = new Map<number, Raise>();

  /** True when this raise answers the other's, and both come down. */
  heard(from: number, to: number, now: number): boolean {
    const theirs = this.up.get(to);
    if (theirs && theirs.to === from && now - theirs.at <= RAISE_MAX_S + LATE_S) {
      this.up.delete(to);
      this.up.delete(from);
      return true;
    }
    this.up.set(from, { to, at: now });
    return false;
  }

  /** Whom this player holds a glass out to now, or 0. */
  raisedTo(from: number, now: number): number {
    const r = this.up.get(from);
    return r && now - r.at < RAISE_MAX_S ? r.to : 0;
  }

  prune(now: number, alive: (id: number) => boolean): void {
    for (const [id, r] of this.up) if (now - r.at > RAISE_MAX_S + LATE_S || !alive(id)) this.up.delete(id);
  }
}
