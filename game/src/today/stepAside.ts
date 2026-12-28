/** Metres per second: over a walk (3), under a run. */
const FAST = 4;
const STILL = 0.3;
const STILL_S = 1;
/** Nobody moves this fast: it was a jump to another place. */
const JUMP = 90;
const SMOOTH_S = 0.25;

/**
 * A card that opened by itself is out of the way of a player who moves off fast or types, and may come back once.
 * A lift ride is the time to read one, whatever the lift's speed.
 */
export class StepAside {
  private x = Number.NaN;
  private z = 0;
  private speed = 0;
  private stillS = 0;
  private byItself = false;
  private returned = false;
  private riding = false;
  private typing = false;

  get busy(): boolean {
    return this.typing || (!this.riding && this.speed > FAST);
  }

  get still(): boolean {
    return !this.typing && (this.riding || this.stillS >= STILL_S);
  }

  moved(x: number, z: number, dt: number, riding = false, typing = false): void {
    this.typing = typing;
    if (this.riding && !riding) this.speed = 0;
    this.riding = riding;
    if (dt <= 0) return;
    const now = Number.isNaN(this.x) ? 0 : Math.hypot(x - this.x, z - this.z) / dt;
    this.x = x;
    this.z = z;
    this.speed += ((now > JUMP ? 0 : now) - this.speed) * Math.min(1, dt / SMOOTH_S);
    this.stillS = this.speed < STILL ? this.stillS + dt : 0;
  }

  opened(byItself: boolean): void {
    this.byItself = byItself;
  }

  another(): void {
    this.returned = false;
  }

  gives(): boolean {
    return this.byItself && this.busy;
  }

  mayReturn(): boolean {
    if (this.returned) return false;
    return (this.returned = true);
  }
}
