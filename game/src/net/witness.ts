export const FAR_M = 60;
const EVERY_SECS = 1;
const GAP_SECS = 2.5;
const JUMP_M = 25;
const SLACK_SECS = 5;

export type Players = ReadonlyMap<number, { cur: { x: number; z: number } | null }>;

interface Sighting {
  since: number;
  last: number;
  x: number;
  z: number;
}

/**
 * Remembers since when each other player has been far from a happening, in real seconds. Only a player seen
 * far away without a break is doubted: a jump or a gap may hide a real catch made during a lost connection.
 */
export class Witness {
  private readonly seen = new Map<number, Sighting>();
  private nextAt = -1e9;
  private from = -Infinity;

  constructor(private readonly far = FAR_M) {}

  reset(): void {
    this.seen.clear();
    this.nextAt = -1e9;
  }

  /** Watch a new happening. Only someone who saw it begin can tell that a player was never there. */
  start(t: number, sawItBegin: boolean): void {
    this.reset();
    this.from = sawItBegin ? t : -Infinity;
  }

  missedSome(): void {
    this.from = -Infinity;
  }

  watch(players: Players, t: number, x: number, z: number): void {
    if (!this.due(t)) return;
    for (const [id, p] of players) if (p.cur) this.sample(id, t, p.cur.x, p.cur.z, x, z);
  }

  neverNear(id: number, t: number): boolean {
    const s = this.seen.get(id);
    return !!s && s.since <= this.from + GAP_SECS && t <= s.last + GAP_SECS;
  }

  due(t: number): boolean {
    if (t < this.nextAt) return false;
    this.nextAt = t + EVERY_SECS;
    return true;
  }

  sample(id: number, t: number, x: number, z: number, atX: number, atZ: number): void {
    const s = this.seen.get(id);
    if (Math.hypot(x - atX, z - atZ) < this.far) {
      if (s) this.seen.delete(id);
      return;
    }
    if (!s) {
      this.seen.set(id, { since: t, last: t, x, z });
      return;
    }
    if (t - s.last > GAP_SECS || Math.hypot(x - s.x, z - s.z) > JUMP_M) s.since = t;
    s.last = t;
    s.x = x;
    s.z = z;
  }

  doubts(id: number, at: number): boolean {
    const s = this.seen.get(id);
    return !!s && s.since <= at - SLACK_SECS && at <= s.last + GAP_SECS;
  }
}
