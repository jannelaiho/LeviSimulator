const STEP_M = 8;

/** Which of the thousands of things that never move are within `reach` metres on both axes, and a few beyond. Looks through all again only every few metres. */
export class NearList<T extends { x: number; z: number }> {
  private readonly near: T[] = [];
  private from: readonly T[] | null = null;
  private x = 0;
  private z = 0;
  private readonly reach: number;

  constructor(reach: number) {
    this.reach = reach;
  }

  about(all: readonly T[], x: number, z: number): readonly T[] {
    if (all === this.from && Math.abs(x - this.x) <= STEP_M && Math.abs(z - this.z) <= STEP_M) return this.near;
    this.from = all;
    this.x = x;
    this.z = z;
    const within = this.reach + STEP_M;
    let n = 0;
    for (const it of all) if (Math.abs(it.x - x) <= within && Math.abs(it.z - z) <= within) this.near[n++] = it;
    this.near.length = n;
    return this.near;
  }
}
