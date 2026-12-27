const SETTLE_S = 0.6;
const OLDER_VERSION_S = 4;

/**
 * Two friends who sat down on one seat in the same moment, each seeing it free. The higher id gets up once the
 * friend's seat has settled; the lower id gets up only when the friend stays, as a version without this rule does.
 */
export class SharedSeat {
  private since = -1;
  private friend = -1;

  /** `friendId`: the lowest id of the friends in our seat, -1 for none. */
  givesWay(now: number, selfId: number, friendId: number): boolean {
    if (friendId < 0) {
      this.since = -1;
      return false;
    }
    if (this.since < 0 || this.friend !== friendId) {
      this.since = now;
      this.friend = friendId;
    }
    return now - this.since >= (selfId > friendId ? SETTLE_S : OLDER_VERSION_S);
  }
}
