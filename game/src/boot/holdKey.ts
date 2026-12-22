export class HoldKey {
  private t = -1;

  constructor(private readonly needSeconds: number) {}

  press(): void {
    this.t = 0;
  }

  /** True when the key was let go too early to act. */
  release(): boolean {
    const early = this.t >= 0;
    this.t = -1;
    return early;
  }

  tick(dt: number, stillHeld: boolean): boolean {
    if (!stillHeld) this.t = -1;
    if (this.t < 0 || (this.t += dt) < this.needSeconds) return false;
    this.t = -1;
    return true;
  }
}
