import { F, MODES, type WireState } from "./protocol";

const RIDE = MODES.indexOf("ride");
const SELF = 0;
/** two who still share a seat this long after a lost connection do not agree on who was first */
const AGREED_MS = 5000;

/** `since` and `heard`: server times of the first and the latest position heard in this seat; `back`: of our own return after a lost connection */
interface SeatRun {
  code: number;
  since: number;
  heard: number;
  byTime: boolean;
  back: number;
}

/**
 * Who sat in a passenger seat first. The server stamps and sends everybody's positions to everybody, the sender too, in one
 * order, so all who listen find the same friend first, however late each of them hears it.
 */
export class SeatRuns {
  private readonly runs = new Map<number, SeatRun>();

  /** `greeted`: from the welcome, where `t` is only the latest that they can have sat down */
  hear(id: number, selfId: number, t: number, s: WireState, greeted = false): void {
    const key = id === selfId ? SELF : id;
    if (s[4] !== RIDE) {
      this.runs.delete(key);
      return;
    }
    const byTime = (s[7] & F.seatByTime) !== 0;
    const run = this.runs.get(key);
    if (run?.code !== s[10]) {
      this.runs.set(key, { code: s[10], since: t, heard: greeted ? -Infinity : t, byTime, back: Infinity });
      return;
    }
    run.since = Math.min(run.since, t);
    if (!greeted) run.heard = t;
    run.byTime = byTime;
  }

  forget(id: number): void {
    this.runs.delete(id);
  }

  /** Our own connection is back; `resumed`: in the place in the room that we had before. */
  back(t: number, resumed: boolean): void {
    const mine = this.runs.get(SELF);
    if (mine && resumed) mine.back = t;
    else this.runs.delete(SELF);
  }

  /** Whether this friend sits in the seat we are in, and it is theirs. Until the server has sent our own seat back to us, they were first. */
  lostTo(id: number, selfId: number, code: number): boolean {
    const theirs = this.runs.get(id);
    if (theirs?.code !== code) return false;
    if (!theirs.byTime) return id < selfId;
    const mine = this.runs.get(SELF);
    if (mine?.code !== code || theirs.since < mine.since) return true;
    if (theirs.since === mine.since) return id < selfId;
    // a restarted server had lost our seat, so whoever joined meanwhile saw it empty
    return theirs.heard > Math.max(theirs.since, mine.back) + AGREED_MS;
  }
}
