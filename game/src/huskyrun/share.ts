export const REPEAT_SECS = 8;
export const RETRY_SECS = 1;

/** The catcher keeps telling the room until the happening is over, so players who join late do not find the team loose. */
export class CatchNews {
  private data: [number, number] | null = null;
  private until = 0;
  private sendIn = 0;

  tell(start: number, at: number, until: number): void {
    this.data = [start, at];
    this.until = until;
    this.sendIn = 0;
  }

  outgoing(dt: number, now: number): [number, number] | null {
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
