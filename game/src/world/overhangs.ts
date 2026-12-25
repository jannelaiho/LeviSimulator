import type * as THREE from "three";
import { Grid, NEAR_EDGE_M } from "./grid";

/** An edge of a roof that stands out over the wall below it. */
export interface Overhang {
  /** The two ends of its lower edge, x, y, z each. */
  edge: number[];
  /** From the edge back to the wall. */
  inX: number;
  inZ: number;
  thick: number;
  icicles: boolean;
}

interface Slab {
  x: number;
  z: number;
  ux: number;
  uz: number;
  outX: number;
  outZ: number;
  half: number;
  depth: number;
  lo: number;
  hi: number;
  slope: number;
  icicle: number;
}

/** The nearest a camera stands to a wall. */
const WALL_GAP_M = 0.35;
/** Between icicles and a wall nearer to each other than this there is no room for a camera. */
const BEHIND_ICICLES_M = 0.6;

const clamp = (v: number, most: number): number => Math.max(-most, Math.min(most, v));

/** The parts of roofs that a camera keeps the picture's near edge off. They do not pull it in: it may look out from under them. */
export class Overhangs {
  private readonly slabs: Slab[] = [];
  private readonly grid: Grid;

  constructor(half: number, cell: number) {
    this.grid = new Grid(half, cell);
  }

  add(o: Overhang, icicle: number): void {
    const [ax, ay, az, bx, by, bz] = o.edge;
    const len = Math.hypot(bx - ax, bz - az),
      depth = Math.hypot(o.inX, o.inZ);
    if (len < 1e-3 || depth < 1e-3) return;
    const tight = depth < BEHIND_ICICLES_M;
    const y = (ay + by) / 2,
      x = (ax + bx) / 2,
      z = (az + bz) / 2;
    this.slabs.push({
      x,
      z,
      ux: (bx - ax) / len,
      uz: (bz - az) / len,
      outX: -o.inX / depth,
      outZ: -o.inZ / depth,
      half: len / 2,
      depth,
      lo: tight ? y - icicle : y,
      hi: y + o.thick,
      slope: (by - ay) / len,
      icicle: tight ? 0 : icicle,
    });
    const reach = len / 2 + depth + NEAR_EDGE_M;
    this.grid.insertBox(this.slabs.length - 1, x - reach, z - reach, x + reach, z + reach);
  }

  clear(pos: THREE.Vector3): void {
    const near = this.grid.at(pos.x, pos.z);
    if (!near) return;
    for (const i of near) {
      const s = this.slabs[i];
      this.offSlab(s, pos);
      if (s.icicle > 0) this.offIcicles(s, pos);
    }
  }

  private offSlab(s: Slab, pos: THREE.Vector3): void {
    const dx = pos.x - s.x,
      dz = pos.z - s.z;
    const u = dx * s.ux + dz * s.uz,
      v = dx * s.outX + dz * s.outZ;
    if (Math.abs(u) >= s.half + NEAR_EDGE_M || v >= NEAR_EDGE_M || v <= -s.depth - NEAR_EDGE_M) return;
    let at = clamp(u, s.half);
    const under = s.lo + s.slope * at - pos.y,
      over = pos.y - s.hi - s.slope * at;
    let outY = 0;
    if (under > 0 || over > 0) {
      const edge = under > 0 ? s.lo : s.hi;
      at = clamp((u + s.slope * (pos.y - edge)) / (1 + s.slope * s.slope), s.half);
      outY = pos.y - edge - s.slope * at;
    }
    const outU = u - at,
      outV = Math.max(0, v);
    const d = Math.hypot(outU, outV, outY);
    if (d >= NEAR_EDGE_M) return;
    if (d < 1e-3) {
      const steep = NEAR_EDGE_M * Math.hypot(1, s.slope);
      if (-v <= Math.min(-under, -over)) this.shift(s, pos, 0, NEAR_EDGE_M - v);
      else pos.y += under > over ? under - steep : steep - over;
      return;
    }
    const push = (NEAR_EDGE_M - d) / d;
    pos.y += outY * push;
    this.shift(s, pos, outU * push, outV * push);
  }

  private offIcicles(s: Slab, pos: THREE.Vector3): void {
    const dx = pos.x - s.x,
      dz = pos.z - s.z;
    const u = dx * s.ux + dz * s.uz,
      v = dx * s.outX + dz * s.outZ;
    const edge = s.lo + s.slope * clamp(u, s.half);
    if (pos.y > edge) return;
    const room = v > 0 ? NEAR_EDGE_M : Math.min(NEAR_EDGE_M, s.depth - WALL_GAP_M);
    const outU = u - clamp(u, s.half),
      outY = Math.min(0, pos.y - edge + s.icicle);
    const d = Math.hypot(outU, v, outY);
    if (d >= room || d < 1e-3) return;
    const push = (room - d) / d;
    pos.y += outY * push;
    this.shift(s, pos, outU * push, v * push);
  }

  private shift(s: Slab, pos: THREE.Vector3, u: number, v: number): void {
    pos.x += s.ux * u + s.outX * v;
    pos.z += s.uz * u + s.outZ * v;
  }
}
