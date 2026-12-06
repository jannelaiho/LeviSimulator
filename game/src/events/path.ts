/** A polyline walked by distance (happening routes, courses, loops). */
import type { Pt } from "../types";

export class Path {
  readonly cum: number[] = [0];
  readonly total: number;
  constructor(readonly pts: Pt[]) {
    for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    this.total = this.cum[this.cum.length - 1] || 1;
  }
  /** Point at distance s (clamped); writes [x, z, dirX, dirZ]. */
  at(s: number, out: number[] = [0, 0, 0, 0]): number[] {
    s = Math.max(0, Math.min(this.total, s));
    let i = 1;
    while (i < this.pts.length - 1 && this.cum[i] < s) i++;
    const a = this.pts[i - 1],
      b = this.pts[Math.min(i, this.pts.length - 1)];
    const L = this.cum[i] - this.cum[i - 1] || 1;
    const t = (s - this.cum[i - 1]) / L;
    out[0] = a[0] + (b[0] - a[0]) * t;
    out[1] = a[1] + (b[1] - a[1]) * t;
    const dx = b[0] - a[0],
      dz = b[1] - a[1],
      dl = Math.hypot(dx, dz) || 1;
    out[2] = dx / dl;
    out[3] = dz / dl;
    return out;
  }
}
