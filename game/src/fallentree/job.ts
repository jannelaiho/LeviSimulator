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

  constructor(readonly id: number) {}

  get work(): number {
    return Math.min(WORK, this.mine + this.theirs);
  }

  get cleared(): boolean {
    return this.work >= WORK;
  }

  get progress(): number {
    return this.work / WORK;
  }

  press(t: number): boolean {
    if (this.cleared || t - this.lastPress < PRESS_GAP) return false;
    this.lastPress = t;
    this.mine++;
    this.dirty = true;
    return true;
  }

  receive(from: number, id: number, theirMine: number): boolean {
    if (id !== this.id || !Number.isFinite(theirMine)) return false;
    const n = Math.max(0, Math.min(WORK, Math.round(theirMine)));
    const had = this.others.get(from) ?? 0;
    if (n <= had) return false;
    this.others.set(from, n);
    this.theirs += n - had;
    return true;
  }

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

  unsent(): void {
    this.dirty = true;
    this.sendIn = RETRY_GAP;
  }

  due(): boolean {
    return this.cleared && !this.paid && this.mine >= HELPED;
  }
}
