import { beatAt, CATCH_UP, CATCH_UP_GAP, CLEAR_REPEAT, HELPED, JAM, onBeat, RETRY_GAP, SEND_GAP, WORK } from "./rules";

export type Stroke = "hit" | "jam" | "none";

export class TreeJob {
  mine = 0;
  paid = false;
  private others = new Map<string, number>();
  private theirs = 0;
  private opened = false;
  private lastBeat = -1e9;
  private jamUntil = -1e9;
  private sendIn = 0;
  private dirty = false;
  private repeatIn = 0;
  private catchUp = 0;

  constructor(readonly day: number) {}

  get work(): number {
    return Math.min(WORK, this.mine + this.theirs);
  }

  get cleared(): boolean {
    return this.opened || this.work >= WORK;
  }

  get progress(): number {
    return this.cleared ? 1 : this.work / WORK;
  }

  jamLeft(t: number): number {
    return Math.max(0, this.jamUntil - t);
  }

  press(t: number, ease = 1): Stroke {
    if (this.cleared || t < this.jamUntil) return "none";
    const beat = beatAt(t);
    if (!onBeat(t, ease) || beat === this.lastBeat) {
      this.jamUntil = t + JAM;
      return "jam";
    }
    this.lastBeat = beat;
    this.mine++;
    this.dirty = true;
    return "hit";
  }

  restore(mine: number): void {
    if (this.mine > 0 || !Number.isFinite(mine) || mine <= 0) return;
    this.mine = Math.min(WORK, Math.floor(mine));
    this.reconnected(true);
  }

  reconnected(sameRoom: boolean): void {
    this.dirty = this.mine > 0;
    this.catchUp = CATCH_UP;
    if (sameRoom) return;
    this.others.clear();
    this.theirs = 0;
    this.opened = false;
  }

  renamed(from: string, to: string): void {
    const n = this.others.get(from);
    if (n === undefined) return;
    this.opened = this.cleared;
    this.others.delete(from);
    this.theirs -= n;
    this.receive(to, this.day, n);
  }

  open(day: number): boolean {
    if (day !== this.day || this.cleared) return false;
    this.opened = true;
    return true;
  }

  heardFrom(from: string): boolean {
    return this.others.has(from);
  }

  receive(from: string, day: number, theirMine: number): boolean {
    if (day !== this.day || !Number.isFinite(theirMine)) return false;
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
    this.catchUp -= dt;
    if (this.sendIn > 0 || this.mine === 0) return -1;
    if (this.dirty || this.repeatIn <= 0) {
      this.sendIn = SEND_GAP;
      this.repeatIn = this.catchUp > 0 ? CATCH_UP_GAP : CLEAR_REPEAT;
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
