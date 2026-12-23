import type { Body } from "./common";

/** How far a body may have moved since the positions were read, once a frame. */
const MOVED_M = 3;

/**
 * Where every body stood when the frame's bodies were settled, in plain number arrays. A villager, a car and a moose are
 * different kinds of object, and reading `x` from such a mix makes a number object each time: read them once, here.
 */
export class BodyIndex {
  private x = new Float64Array(256);
  private z = new Float64Array(256);
  private r = new Float64Array(256);
  private n = -1;

  /** Call when the bodies have moved or changed. */
  stale(): void {
    this.n = -1;
  }

  /** The bodies that may touch the square `reach` metres round a point, in the order of the list, and a few just outside it. */
  near(bodies: readonly Body[], x: number, z: number, reach: number, out: Body[]): Body[] {
    if (this.n !== bodies.length) this.read(bodies);
    const within = reach + MOVED_M;
    let found = 0;
    for (let i = 0; i < this.n; i++) {
      const far = within + this.r[i];
      if (Math.abs(this.x[i] - x) <= far && Math.abs(this.z[i] - z) <= far) out[found++] = bodies[i];
    }
    // cut only at the end: a list emptied first gives its memory back, and needs new memory in every frame
    out.length = found;
    return out;
  }

  private read(bodies: readonly Body[]): void {
    this.n = bodies.length;
    if (this.n > this.x.length) {
      const room = this.n * 2;
      this.x = new Float64Array(room);
      this.z = new Float64Array(room);
      this.r = new Float64Array(room);
    }
    for (let i = 0; i < this.n; i++) {
      const b = bodies[i];
      this.x[i] = b.x;
      this.z[i] = b.z;
      this.r[i] = b.r;
    }
  }
}
