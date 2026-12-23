import { F, MODES, type WireState } from "./protocol";

const RIDE = MODES.indexOf("ride");
const SELF = 0;
/** by this long after a lost connection, two who still share a seat do not agree on who was first */
const AGREED_MS = 5000;

/** `since`: the server time of the first position in this seat */
interface SeatRun {
  code: number;
  since: number;
  byTime: boolean;
}

/**
 * Who sat in a passenger seat first. The server stamps and sends everybody's positions to everybody, the sender too, in one
 * order, so all who listen find the same friend first, however late each of them hears it. Only a lost connection leaves gaps.
 */
export class SeatRuns {
  private readonly runs = new Map<number, SeatRun>();
  private backAt = -Infinity;
  /** when the server first heard us after we came back */
  private heardAgainAt = -Infinity;

  hear(id: number, selfId: number, t: number, s: WireState): void {
    const key = id === selfId ? SELF : id;
    if (key === SELF && this.heardAgainAt === Infinity) this.heardAgainAt = t;
    if (s[4] !== RIDE) {
      this.runs.delete(key);
      return;
    }
    const run = this.runs.get(key);
    const since = run?.code === s[10] ? Math.min(run.since, t) : t;
    this.runs.set(key, { code: s[10], since, byTime: (s[7] & F.seatByTime) !== 0 });
  }

  forget(id: number): void {
    this.runs.delete(id);
  }

  /** Our own connection is there; `resumed`: in the place in the room that we had before. */
  welcomed(t: number, resumed: boolean): void {
    if (!resumed) this.runs.delete(SELF);
    this.backAt = resumed ? t : -Infinity;
    this.heardAgainAt = resumed ? Infinity : -Infinity;
  }

  /** Whether this friend sits in the seat we are in, and it is theirs. Until the server has sent our own seat back to us, they were first. */
  lostTo(id: number, selfId: number, code: number, now: number): boolean {
    const theirs = this.runs.get(id);
    if (theirs?.code !== code) return false;
    if (!theirs.byTime) return id < selfId;
    const mine = this.runs.get(SELF);
    const first = mine?.code === code && (mine.since < theirs.since || (mine.since === theirs.since && selfId < id));
    // we may have missed that we were first; whoever knows it leaves meanwhile
    if (!first) return now > this.backAt + AGREED_MS;
    // a restarted server forgot our seat, and they saw it empty; the lower id waits longer, so that two who were both away do not both leave
    return theirs.since < this.heardAgainAt && now > this.heardAgainAt + AGREED_MS * (id < selfId ? 1 : 2);
  }
}
