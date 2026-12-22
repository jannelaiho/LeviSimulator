/** A key that acts only after it has been held for `need` real seconds. */
export class HoldKey {
  private t = -1;

  constructor(private readonly need: number) {}

  press(): void {
    this.t = 0;
  }

  cancel(): void {
    this.t = -1;
  }

  /** True when the key was let go too early to act. */
  release(): boolean {
    const early = this.t >= 0;
    this.t = -1;
    return early;
  }

  tick(dt: number): boolean {
    if (this.t < 0 || (this.t += dt) < this.need) return false;
    this.t = -1;
    return true;
  }
}
