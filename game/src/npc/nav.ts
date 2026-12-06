/**
 * Cheap on-foot navigation around building footprints: a lazily sampled 2 m occupancy grid (World.collide
 * probes, cached forever: buildings don't move) + bounded A*, plus a straight-line "clear?" test for
 * string pulling. Used by the poliisi officers (src/npc/police.ts) so they stop getting stuck in the
 * pocket behind their van.
 */
import * as THREE from "three";
import type { World } from "../types";

const CELL = 2;
const OFF = 32768;
const key = (ix: number, iz: number) => (ix + OFF) * 65536 + (iz + OFF);

export class GridNav {
  private blocked = new Map<number, boolean>();
  private probe = new THREE.Vector3();
  /** A* runs this frame (budget) */
  private runs = 0;
  private frame = -1;

  constructor(
    private world: World,
    private radius = 0.5,
  ) {}

  private isBlocked(ix: number, iz: number): boolean {
    const k = key(ix, iz);
    let b = this.blocked.get(k);
    if (b === undefined) {
      this.probe.set((ix + 0.5) * CELL, 0, (iz + 0.5) * CELL);
      b = this.world.collide(this.probe, this.radius);
      if (this.blocked.size > 200_000) this.blocked.clear();
      this.blocked.set(k, b);
    }
    return b;
  }

  /** Is the straight line a -> b free of buildings (sampled every ~0.8 m)? */
  clear(ax: number, az: number, bx: number, bz: number, r = 0.3): boolean {
    const d = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(d / 0.8));
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      this.probe.set(ax + (bx - ax) * t, 0, az + (bz - az) * t);
      if (this.world.collide(this.probe, r)) return false;
    }
    return true;
  }

  /**
   * A* from (ax, az) to (bx, bz) over free 2 m cells (8-connected, no corner cutting). Returns waypoints
   * [x0, z0, x1, z1, …] ending at the goal, or null (no path within maxNodes / budget spent this frame).
   */
  path(ax: number, az: number, bx: number, bz: number, frameNo: number, maxNodes = 2500): number[] | null {
    if (frameNo !== this.frame) {
      this.frame = frameNo;
      this.runs = 0;
    }
    if (this.runs >= 3) return null; // spread the cost over frames
    this.runs++;
    const sx = Math.floor(ax / CELL),
      sz = Math.floor(az / CELL);
    let gx = Math.floor(bx / CELL),
      gz = Math.floor(bz / CELL);
    // goal inside a footprint (player at a door): use the nearest free cell
    if (this.isBlocked(gx, gz)) {
      let found = false;
      for (let r = 1; r <= 3 && !found; r++)
        for (let dx = -r; dx <= r && !found; dx++)
          for (let dz = -r; dz <= r && !found; dz++) {
            if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
            if (!this.isBlocked(gx + dx, gz + dz)) {
              gx += dx;
              gz += dz;
              found = true;
            }
          }
      if (!found) return null;
    }
    const gk = key(gx, gz);
    const open: [number, number][] = []; // [f, key]
    const g = new Map<number, number>();
    const from = new Map<number, number>();
    const h = (ix: number, iz: number) => {
      const dx = Math.abs(ix - gx),
        dz = Math.abs(iz - gz);
      return Math.max(dx, dz) + 0.414 * Math.min(dx, dz);
    };
    const push = (f: number, k: number) => {
      open.push([f, k]);
      let i = open.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (open[p][0] <= open[i][0]) break;
        [open[p], open[i]] = [open[i], open[p]];
        i = p;
      }
    };
    const pop = (): [number, number] => {
      const top = open[0];
      const last = open.pop()!;
      if (open.length) {
        open[0] = last;
        let i = 0;
        for (;;) {
          const l = i * 2 + 1,
            r = l + 1;
          let m = i;
          if (l < open.length && open[l][0] < open[m][0]) m = l;
          if (r < open.length && open[r][0] < open[m][0]) m = r;
          if (m === i) break;
          [open[m], open[i]] = [open[i], open[m]];
          i = m;
        }
      }
      return top;
    };
    const sk = key(sx, sz);
    g.set(sk, 0);
    push(h(sx, sz), sk);
    let n = 0;
    let best = sk,
      bestH = h(sx, sz);
    while (open.length && n++ < maxNodes) {
      const [, k] = pop();
      if (k === gk) {
        best = k;
        bestH = 0;
        break;
      }
      const ix = Math.floor(k / 65536) - OFF,
        iz = (k % 65536) - OFF;
      const gc = g.get(k)!;
      const hh = h(ix, iz);
      if (hh < bestH) {
        bestH = hh;
        best = k;
      }
      for (let dx = -1; dx <= 1; dx++)
        for (let dz = -1; dz <= 1; dz++) {
          if (!dx && !dz) continue;
          const nx = ix + dx,
            nz = iz + dz;
          if (this.isBlocked(nx, nz)) continue;
          if (dx && dz && (this.isBlocked(ix + dx, iz) || this.isBlocked(ix, iz + dz))) continue;
          const nk = key(nx, nz);
          // biome-ignore lint/suspicious/noApproximativeNumericConstant: the grid diagonal cost; Math.SQRT2 would shift path costs and tie-breaks
          const ng = gc + (dx && dz ? 1.414 : 1);
          const old = g.get(nk);
          if (old !== undefined && old <= ng) continue;
          g.set(nk, ng);
          from.set(nk, k);
          push(ng + h(nx, nz), nk);
        }
    }
    // no full path: head for the closest cell we found (better than standing still)
    if (best === sk) return null;
    const cells: number[] = [];
    let k: number | undefined = best;
    let guard = 0;
    while (k !== undefined && k !== sk && guard++ < 5000) {
      cells.push(k);
      k = from.get(k);
    }
    cells.reverse();
    const out: number[] = [];
    for (const c of cells) out.push((Math.floor(c / 65536) - OFF + 0.5) * CELL, ((c % 65536) - OFF + 0.5) * CELL);
    if (best === gk) out.push(bx, bz);
    return out;
  }
}
