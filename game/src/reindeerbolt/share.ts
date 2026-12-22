export const POSE_SECS = 1;
export const LISTEN_SECS = 2.5;
export const SILENT_SECS = 3;
export const REPEAT_SECS = 8;
export const RETRY_SECS = 0.4;

/**
 * Who in the room says where the loose deer is. Everybody works it out from the same people on the field; the keeper's
 * word, once a second, settles the differences. The lowest id of those who speak at once stays keeper.
 */
export class Keeper {
  /** The keeper's id, or 0 while there is none. */
  id = 0;
  private heard = 0;
  private since = 0;
  private last = Number.NEGATIVE_INFINITY;
  private sendAt = 0;

  /** `able`: the deer is loose and moving on this screen, and its player is out by the field. True when it is time to send. */
  tick(now: number, self: number, able: boolean): boolean {
    const slept = now - this.last > SILENT_SECS;
    this.last = now;
    if (this.id && this.id !== self && now - this.heard > SILENT_SECS) this.id = 0;
    if (!self || !able || slept) {
      if (this.id === self || !self) this.id = 0;
      this.since = now;
      return false;
    }
    if (!this.id && now - this.since >= LISTEN_SECS) {
      this.id = self;
      this.sendAt = now;
    }
    if (this.id !== self || now < this.sendAt) return false;
    this.sendAt = now + POSE_SECS;
    return true;
  }

  unsent(now: number): void {
    this.sendAt = now + RETRY_SECS;
  }

  /** Whether the word of `from` counts. */
  hear(now: number, self: number, from: number): boolean {
    if (this.id && from > this.id) {
      if (this.id === self) this.sendAt = now;
      return false;
    }
    this.id = from;
    this.heard = now;
    return true;
  }
}

/** Whoever saw the deer caught keeps telling the room until the happening is over, for those who join late. */
export class CatchNews {
  data: number[] | null = null;
  private until = 0;
  private sendIn = 0;

  tell(data: number[], until: number): void {
    this.data = data;
    this.until = until;
    this.sendIn = 0;
  }

  outgoing(dt: number, now: number): number[] | null {
    if (!this.data) return null;
    if (now >= this.until) {
      this.data = null;
      return null;
    }
    this.sendIn -= dt;
    if (this.sendIn > 0) return null;
    this.sendIn = REPEAT_SECS;
    return this.data;
  }

  unsent(): void {
    this.sendIn = RETRY_SECS;
  }
}
