import type { Pt } from "../types";

const CELL = 16;
const FAR = -2;
export const TUCK = 0.6;

export interface Carriageway {
  points: readonly Pt[];
  hw: number;
  rank: number;
  lift: number;
}

interface End {
  x: number;
  z: number;
  dx: number;
  dz: number;
}

interface Seg {
  owner: number;
  ax: number;
  az: number;
  dx: number;
  dz: number;
  len: number;
  ends: End[];
}

const NONE: readonly Seg[] = [];

export class RoadOverlap {
  private cells = new Map<number, Seg[]>();
  private yields = new Set<number>();

  constructor(private roads: (Carriageway | null)[]) {
    roads.forEach((r, i) => {
      if (r) this.insert(r, i);
    });
    roads.forEach((r, i) => {
      if (!r || closed(r.points)) return;
      for (const [x, z] of [r.points[0], r.points[r.points.length - 1]])
        for (const s of this.near(x, z)) {
          const o = this.roads[s.owner]!;
          if (s.owner !== i && o.rank === r.rank && depthIn(s, o.hw, x, z) > o.hw / 2) this.yields.add(this.pair(i, s.owner));
        }
    });
  }

  touches(self: number, points: readonly Pt[], hw: number): boolean {
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1],
        [bx, bz] = points[i];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
      for (let k = 0; k <= n; k++) {
        const x = ax + ((bx - ax) * k) / n,
          z = az + ((bz - az) * k) / n;
        for (const s of this.near(x, z)) if (s.owner !== self && depthIn(s, this.roads[s.owner]!.hw, x, z) > -hw - 1) return true;
      }
    }
    return false;
  }

  // How far inside any other road the point is, and inside any road drawn on top of this one.
  probe(self: number, x: number, z: number): { any: number; over: number } {
    let any = FAR,
      over = FAR;
    for (const s of this.near(x, z)) {
      if (s.owner === self) continue;
      const d = depthIn(s, this.roads[s.owner]!.hw, x, z);
      if (d > any) any = d;
      if (d > over && this.above(s.owner, self)) over = d;
    }
    return { any, over };
  }

  above(a: number, b: number): boolean {
    const ab = this.yields.has(this.pair(a, b)),
      ba = this.yields.has(this.pair(b, a));
    if (ab !== ba) return ba;
    const p = this.roads[a]!,
      q = this.roads[b]!;
    if (p.rank !== q.rank) return p.rank < q.rank;
    return p.lift === q.lift ? a < b : p.lift > q.lift;
  }

  private pair(a: number, b: number): number {
    return a * this.roads.length + b;
  }

  private insert(r: Carriageway, owner: number): void {
    const n = r.points.length,
      ring = closed(r.points),
      reach = r.hw - FAR;
    const at = [0];
    for (let i = 1; i < n; i++) at.push(at[i - 1] + Math.hypot(r.points[i][0] - r.points[i - 1][0], r.points[i][1] - r.points[i - 1][1]));
    const start = ring ? null : endOf(r.points, 0, 1),
      stop = ring ? null : endOf(r.points, n - 1, -1);
    for (let i = 1; i < n; i++) {
      const [ax, az] = r.points[i - 1],
        [bx, bz] = r.points[i];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-6) continue;
      const ends: End[] = [];
      if (start && at[i - 1] < r.hw) ends.push(start);
      if (stop && at[n - 1] - at[i] < r.hw) ends.push(stop);
      const s: Seg = { owner, ax, az, dx: (bx - ax) / len, dz: (bz - az) / len, len, ends };
      for (let cz = Math.floor((Math.min(az, bz) - reach) / CELL); cz <= Math.floor((Math.max(az, bz) + reach) / CELL); cz++)
        for (let cx = Math.floor((Math.min(ax, bx) - reach) / CELL); cx <= Math.floor((Math.max(ax, bx) + reach) / CELL); cx++) {
          const k = cellKey(cx, cz);
          const l = this.cells.get(k);
          if (l) l.push(s);
          else this.cells.set(k, [s]);
        }
    }
  }

  private near(x: number, z: number): readonly Seg[] {
    return this.cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL))) ?? NONE;
  }
}

const cellKey = (cx: number, cz: number) => (cz + 4096) * 8192 + cx + 4096;

const closed = (p: readonly Pt[]) => p.length > 3 && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < 0.5;

function endOf(p: readonly Pt[], from: number, step: 1 | -1): End {
  const [x, z] = p[from];
  let k = from + step;
  while (k + step >= 0 && k + step < p.length && Math.hypot(p[k][0] - x, p[k][1] - z) < 0.05) k += step;
  const l = Math.hypot(p[k][0] - x, p[k][1] - z) || 1;
  return { x, z, dx: (p[k][0] - x) / l, dz: (p[k][1] - z) / l };
}

// How far inside the road a point lies: negative outside. A road stops square at its ends, and so do the segments
// near an end, whose round reach would otherwise stick out behind it.
function depthIn(s: Seg, hw: number, x: number, z: number): number {
  const rx = x - s.ax,
    rz = z - s.az;
  const t = rx * s.dx + rz * s.dz;
  let d = hw - Math.hypot(rx * s.dz - rz * s.dx, Math.max(0, -t, t - s.len));
  for (const e of s.ends) d = Math.min(d, (x - e.x) * e.dx + (z - e.z) * e.dz);
  return d;
}
