import { beatAt, CLEAR_REPEAT, HELPED, JAM, onBeat, RETRY_GAP, SEND_GAP, WORK } from "./rules";

export type Stroke = "hit" | "jam" | "none";

export class TreeJob {
  mine = 0;
  credit = 0;
  paid = false;
  private others = new Map<number, number>();
  private theirs = 0;
  private lastBeat = -1e9;
  private jamUntil = -1e9;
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

  jamLeft(t: number): number {
    return Math.max(0, this.jamUntil - t);
  }

  press(t: number): Stroke {
    if (this.cleared || t < this.jamUntil) return "none";
    const beat = beatAt(t);
    if (!onBeat(t) || beat === this.lastBeat) {
      this.jamUntil = t + JAM;
      return "jam";
    }
    this.lastBeat = beat;
    this.mine++;
    this.dirty = true;
    return "hit";
  }

  restore(mine: number): void {
    if (this.credit > 0 || !Number.isFinite(mine) || mine <= 0) return;
    this.credit = Math.min(WORK, Math.floor(mine));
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
    return this.cleared && !this.paid && this.mine + this.credit >= HELPED;
  }
}
