/**
 * The sawing job of one fallen tree on one client. Each player counts only their own presses and tells the room that
 * number; everybody's total is their own presses plus the latest number heard from each other player, so the sawing of
 * players at the same moment adds up. A number only ever rises, so a lost or late message costs nothing. No three.js.
 */
import { CLEAR_REPEAT, HELPED, PRESS_GAP, RETRY_GAP, SEND_GAP, WORK } from "./rules";

export class TreeJob {
  mine = 0;
  paid = false;
  private others = new Map<number, number>();
  private theirs = 0;
  private lastPress = -1e9;
  private sendIn = 0;
  private dirty = false;
  private repeatIn = 0;

  /** @param id the happening's start (game minutes): messages for another tree are ignored */
  constructor(readonly id: number) {}

  /** the room's sawing so far */
  get work(): number {
    return Math.min(WORK, this.mine + this.theirs);
  }

  get cleared(): boolean {
    return this.work >= WORK;
  }

  get progress(): number {
    return this.work / WORK;
  }

  /** One press of E at clock `t` (seconds); false when it came too soon after the last or the tree is down. */
  press(t: number): boolean {
    if (this.cleared || t - this.lastPress < PRESS_GAP) return false;
    this.lastPress = t;
    this.mine++;
    this.dirty = true;
    return true;
  }

  /** How many presses player `from` says they have made. True when that moved the total. */
  receive(from: number, id: number, theirMine: number): boolean {
    if (id !== this.id || !Number.isFinite(theirMine)) return false;
    const n = Math.max(0, Math.min(WORK, Math.round(theirMine)));
    const had = this.others.get(from) ?? 0;
    if (n <= had) return false;
    this.others.set(from, n);
    this.theirs += n - had;
    return true;
  }

  /** My press count to tell the room now, or -1. It is repeated now and then for whoever arrives late. */
  outgoing(dt: number): number {
    this.sendIn -= dt;
    this.repeatIn -= dt;
    if (this.sendIn > 0 || this.mine === 0) return -1;
    if (this.dirty || this.repeatIn <= 0) {
      this.sendIn = SEND_GAP;
      this.repeatIn = CLEAR_REPEAT;
      this.dirty = false;
      return this.mine;
    }
    return -1;
  }

  /** The relay refused the last number (offline, out of budget): say it again at the next chance. */
  unsent(): void {
    this.dirty = true;
    this.sendIn = RETRY_GAP;
  }

  /** Whether this player earned the thanks and has not had it yet. */
  due(): boolean {
    return this.cleared && !this.paid && this.mine >= HELPED;
  }
}
