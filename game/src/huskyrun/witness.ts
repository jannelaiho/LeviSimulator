export const FAR_M = 60;
const EVERY_SECS = 1;
const GAP_SECS = 2.5;
const JUMP_M = 25;
const SLACK_SECS = 5;

interface Sighting {
  since: number;
  last: number;
  x: number;
  z: number;
}

/**
 * Remembers since when each other player has been far from the team, in real seconds of the run. Only a player seen
 * far away without a break is doubted: a catch made during a lost connection cannot be told from a false one.
 */
export class Witness {
  private readonly seen = new Map<number, Sighting>();
  private nextAt = -1e9;

  reset(): void {
    this.seen.clear();
    this.nextAt = -1e9;
  }

  due(t: number): boolean {
    if (t < this.nextAt) return false;
    this.nextAt = t + EVERY_SECS;
    return true;
  }

  sample(id: number, t: number, x: number, z: number, teamX: number, teamZ: number): void {
    const s = this.seen.get(id);
    if (Math.hypot(x - teamX, z - teamZ) < FAR_M) {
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
