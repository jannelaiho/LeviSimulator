import { dist2 } from "../sim/dist";
import type { Pt } from "../types";

export interface WayRound {
  pts: Pt[];
  /** the skiers go on along the piste this way ends on */
  rejoins: boolean;
}

/** Ground that ordinary skiers leave alone while it is closed, with the ways that lead past it on its left and right. */
export class SkiCourse {
  closed = false;
  /** Set by `near`: metres to the middle line, the way out from it, and which side of it (-1 left, 1 right). */
  d = Infinity;
  ox = 0;
  oz = 0;
  side = 1;
  private readonly cx: number;
  private readonly cz: number;
  private readonly rad: number;

  constructor(
    private readonly line: readonly Pt[],
    readonly half: number,
    readonly left: WayRound,
    readonly right: WayRound | null,
  ) {
    let x0 = Infinity,
      x1 = -Infinity,
      z0 = Infinity,
      z1 = -Infinity;
    for (const [x, z] of line) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    this.cx = (x0 + x1) / 2;
    this.cz = (z0 + z1) / 2;
    this.rad = dist2(x1 - x0, z1 - z0) / 2 + half;
  }

  inside(x: number, z: number, room = 0): boolean {
    if (dist2(x - this.cx, z - this.cz) > this.rad + room) return false;
    this.near(x, z);
    return this.d < this.half + room;
  }

  near(x: number, z: number): void {
    this.d = Infinity;
    for (let i = 1; i < this.line.length; i++) {
      const a = this.line[i - 1],
        b = this.line[i];
      const dx = b[0] - a[0],
        dz = b[1] - a[1];
      const l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
      const px = x - a[0] - dx * t,
        pz = z - a[1] - dz * t;
      const d = dist2(px, pz);
      if (d >= this.d) continue;
      const across = pz * dx - px * dz;
      const l = Math.sqrt(l2);
      this.d = d;
      this.side = across < 0 ? -1 : 1;
      this.ox = d > 1e-3 ? px / d : -dz / l;
      this.oz = d > 1e-3 ? pz / d : dx / l;
    }
  }

  crosses(ax: number, az: number, bx: number, bz: number): boolean {
    const n = Math.ceil(dist2(bx - ax, bz - az) / 2) || 1;
    for (let i = 1; i <= n; i++) if (this.inside(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n)) return true;
    return false;
  }
}
