export type NextTurn = { theirs: string } | { ours: "offer" | "restart" };

/** What waits until a link is free: the newest offer of the other player, then one of ours. */
export class LinkTurns {
  private theirs: string | null = null;
  private ours: "offer" | "restart" | null = null;

  hold(sdp: string): void {
    this.theirs = sdp;
  }

  /** The other player has moved on from the offer now being answered. */
  get outdated(): boolean {
    return this.theirs !== null;
  }

  /** A restart also carries whatever a plain offer would have. */
  want(what: "offer" | "restart"): void {
    if (this.ours !== "restart") this.ours = what;
  }

  next(): NextTurn | null {
    const { theirs, ours } = this;
    if (theirs !== null) {
      this.theirs = null;
      return { theirs };
    }
    this.ours = null;
    return ours && { ours };
  }
}
