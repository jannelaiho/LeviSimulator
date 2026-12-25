import { angDiff } from "./rng";
import { dist2 } from "../sim/dist";

const STEP_M = 0.5;
const POINTS = 28;
/** Further than a car drives in one frame: it has been put there. */
const JUMP_M = 6;

interface Spot {
  x: number;
  z: number;
  yaw: number;
}

/** Where a car has just been, so that it can back off the way it came. */
export class Trail {
  private readonly pts = new Float64Array(POINTS * 3);
  private n = 0;
  private last = 0;
  private readonly now: Spot = { x: 0, z: 0, yaw: 0 };

  get long(): number {
    return this.n > 1 ? (this.n - 1) * STEP_M : 0;
  }

  clear(): void {
    this.n = 0;
  }

  add({ x, z, yaw }: Spot): void {
    const { now, pts } = this;
    now.x = x;
    now.z = z;
    now.yaw = yaw;
    const { last } = this;
    const fromX = pts[last * 3],
      fromZ = pts[last * 3 + 1],
      fromYaw = pts[last * 3 + 2];
    const gone = dist2(x - fromX, z - fromZ);
    if (!this.n || gone > JUMP_M) {
      this.n = 0;
      this.mark(x, z, yaw);
      return;
    }
    for (let m = STEP_M; m <= gone; m += STEP_M) {
      const u = m / gone;
      this.mark(fromX + (x - fromX) * u, fromZ + (z - fromZ) * u, fromYaw + angDiff(fromYaw, yaw) * u);
    }
  }

  private mark(x: number, z: number, yaw: number): void {
    this.last = (this.last + 1) % POINTS;
    this.pts[this.last * 3] = x;
    this.pts[this.last * 3 + 1] = z;
    this.pts[this.last * 3 + 2] = yaw;
    this.n = Math.min(POINTS, this.n + 1);
  }

  /** Puts `out` where the car was `m` metres ago. */
  at(m: number, out: Spot): void {
    const { pts, now } = this;
    const f = Math.min(m, this.long) / STEP_M,
      i = Math.floor(f),
      u = f - i;
    const a = this.point(i - 1),
      b = this.point(Math.min(i, this.n - 1));
    const x = a < 0 ? now.x : pts[a],
      z = a < 0 ? now.z : pts[a + 1],
      yaw = a < 0 ? now.yaw : pts[a + 2];
    out.x = x + (pts[b] - x) * u;
    out.z = z + (pts[b + 1] - z) * u;
    out.yaw = yaw + angDiff(yaw, pts[b + 2]) * u;
  }

  private point(back: number): number {
    return back < 0 ? -1 : ((this.last - back + POINTS) % POINTS) * 3;
  }
}
