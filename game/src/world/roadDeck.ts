// Height of the drawn road / path / parking-pad deck above the bare terrain, for the ground-height query.
// The road ribbons (roads.ts) are drawn a few cm above the terrain (LIFT by kind: 12 cm main roads, 10 cm streets,
// 8.5 cm service roads, 5-6 cm paths / tracks, 7.5 cm parking pads) so they never z-fight or sink into it. The

const CELL = 16;
const EDGE = 0.15;

export class RoadDeck {
  private items: number[] = [];
  private cells = new Map<number, number[]>();
  private readonly dim: number;

  constructor(private half: number) {
    this.dim = Math.ceil((half * 2) / CELL);
  }

  private key(cx: number, cz: number): number {
    return cz * this.dim + cx;
  }
  private ci(v: number): number {
    const c = Math.floor((v + this.half) / CELL);
    return c < 0 ? 0 : c >= this.dim ? this.dim - 1 : c;
  }
  private add(id: number, cx: number, cz: number): void {
    const k = this.key(cx, cz);
    const l = this.cells.get(k);
    if (!l) this.cells.set(k, [id]);
    else if (l[l.length - 1] !== id) l.push(id);
  }

  segment(ax: number, az: number, bx: number, bz: number, hw: number, lift: number): void {
    const id = this.items.length / 8;
    this.items.push(0, ax, az, bx, bz, hw, 0, lift);
    const r = hw + EDGE;
    const reach = r + CELL * 0.7072;
    for (let cz = this.ci(Math.min(az, bz) - r); cz <= this.ci(Math.max(az, bz) + r); cz++)
      for (let cx = this.ci(Math.min(ax, bx) - r); cx <= this.ci(Math.max(ax, bx) + r); cx++) {
        const px = -this.half + (cx + 0.5) * CELL,
          pz = -this.half + (cz + 0.5) * CELL;
        if (segDist(px, pz, ax, az, bx, bz) <= reach) this.add(id, cx, cz);
      }
  }

  polyline(pts: readonly (readonly [number, number])[], hw: number, lift: number, endLen = 0, endDrop = 0): void {
    let total = 0;
    for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    const cuts = endLen > 0 && total > 0 ? [Math.min(endLen, total), Math.max(0, total - endLen)] : [];
    let s0 = 0;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1],
        [bx, bz] = pts[i];
      const l = Math.hypot(bx - ax, bz - az),
        s1 = s0 + l;
      const ts = [0, ...cuts.filter((c) => c > s0 && c < s1).map((c) => (c - s0) / l), 1].sort((p, q) => p - q);
      for (let k = 1; k < ts.length; k++) {
        const m = s0 + (l * (ts[k - 1] + ts[k])) / 2;
        const end = cuts.length > 0 && (m < cuts[0] || m > cuts[1]);
        this.segment(ax + (bx - ax) * ts[k - 1], az + (bz - az) * ts[k - 1], ax + (bx - ax) * ts[k], az + (bz - az) * ts[k], hw, end ? lift - endDrop : lift);
      }
      s0 = s1;
    }
  }

  rect(x: number, z: number, dx: number, dz: number, ha: number, hb: number, lift: number): void {
    const id = this.items.length / 8;
    this.items.push(1, x, z, dx, dz, ha, hb, lift);
    const r = Math.hypot(ha, hb) + 2 * EDGE;
    for (let cz = this.ci(z - r); cz <= this.ci(z + r); cz++) for (let cx = this.ci(x - r); cx <= this.ci(x + r); cx++) this.add(id, cx, cz);
  }

  /** Metres of road deck above the bare terrain at x, z (0 off the roads). */
  at(x: number, z: number): number {
    const l = this.cells.get(this.key(this.ci(x), this.ci(z)));
    if (!l) return 0;
    const it = this.items;
    let best = 0;
    for (let k = 0; k < l.length; k++) {
      const o = l[k] * 8;
      const lift = it[o + 7];
      if (lift <= best) continue;
      let e: number;
      if (it[o] === 0) e = segDist(x, z, it[o + 1], it[o + 2], it[o + 3], it[o + 4]) - it[o + 5];
      else {
        const rx = x - it[o + 1],
          rz = z - it[o + 2],
          dx = it[o + 3],
          dz = it[o + 4];
        e = Math.max(Math.abs(rx * dx + rz * dz) - it[o + 5], Math.abs(-rx * dz + rz * dx) - it[o + 6]);
      }
      if (it[o] === 1) e -= EDGE;
      if (e >= EDGE) continue;
      const h = e <= -EDGE ? lift : (lift * (EDGE - e)) / (2 * EDGE);
      if (h > best) best = h;
    }
    return best;
  }
}

function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const vx = bx - ax,
    vz = bz - az;
  const l2 = vx * vx + vz * vz;
  let t = l2 > 0 ? ((px - ax) * vx + (pz - az) * vz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = px - ax - vx * t,
    dz = pz - az - vz * t;
  return Math.sqrt(dx * dx + dz * dz);
}
