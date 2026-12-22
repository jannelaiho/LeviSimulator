import { rnd } from "./engine";

export class Repeat {
  private left = 0;

  constructor(
    private readonly min: number,
    private readonly max = min,
  ) {}

  tick(dt: number): boolean {
    if (dt <= 0) return false;
    this.left -= dt;
    if (this.left > 0) return false;
    this.left = rnd(this.min, this.max);
    return true;
  }
}
