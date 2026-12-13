/**
 * The sawing job of one fallen tree on one client: the room's total so far, this player's own presses and whether the
 * thanks has been paid. Messages from the others only ever raise the total (rules.merge), so a lost or late one
 * costs nothing. No three.js.
 */
import { CLEAR_REPEAT, HELPED, PRESS_GAP, SEND_GAP, WORK, merge } from "./rules";

export class TreeJob {
  work = 0;
  mine = 0;
  paid = false;
  private lastPress = -1e9;
  private sendIn = 0;
  private dirty = false;
  private repeatIn = 0;

  /** @param id the happening's start (game minutes): messages for another tree are ignored */
  constructor(readonly id: number) {}

  get cleared(): boolean {
    return this.work >= WORK;
  }

  get progress(): number {
    return Math.min(1, this.work / WORK);
  }

  /** One press of E at clock `t` (seconds); false when it came too soon after the last or the tree is down. */
  press(t: number): boolean {
    if (this.cleared || t - this.lastPress < PRESS_GAP) return false;
    this.lastPress = t;
    this.work++;
    this.mine++;
    this.dirty = true;
    return true;
  }

  /** A progress message from another player. True when it moved our total. */
  receive(id: number, work: number): boolean {
    if (id !== this.id || !Number.isFinite(work)) return false;
    const w = merge(this.work, work);
    if (w === this.work) return false;
    this.work = w;
    return true;
  }

  /** The total to tell the room now, or -1. A cleared tree is repeated now and then for whoever arrives late. */
  outgoing(dt: number): number {
    this.sendIn -= dt;
    this.repeatIn -= dt;
    if (this.sendIn > 0) return -1;
    if (this.dirty || (this.cleared && this.mine >= HELPED && this.repeatIn <= 0)) {
      this.sendIn = SEND_GAP;
      this.repeatIn = CLEAR_REPEAT;
      this.dirty = false;
      return this.work;
    }
    return -1;
  }

  /** Whether this player earned the thanks and has not had it yet. */
  due(): boolean {
    return this.cleared && !this.paid && this.mine >= HELPED;
  }
}
