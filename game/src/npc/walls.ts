/**
 * Cheap NPC collision for crowds. Buildings use a fine 4 m hash; the shared world collision pass handles smaller
 * solids such as props. Neither allocates per move: results go to module-level scratch values.
 *
 *  - pushOut(x, z, r): move a circle out of every footprint it overlaps (OUT.x / OUT.z, OUT.nx / OUT.nz = last wall normal)
 *  - blocked(x, z, r): spawn / placement validity test (popin & co. can call spotFree() before placing someone)
 *  - slideSolidMove(): move a body by (mx, mz), slide along walls and props, and when it walks head-on into one, follow
 *    the obstacle
 *    (tangent, side chosen towards the goal) for a moment instead of grinding: chasers / fleers round corners.
 */
import type { World } from "../types";
import * as THREE from "three";

const CELL = 4;
/** largest radius callers use (reindeer 0.8 * scale, moose / bears call World.collide themselves) */
const MAXR = 1.5;
const OFF = 32768;
const key = (ix: number, iz: number) => (ix + OFF) * 65536 + (iz + OFF);
export type WallWorld = { features?: Pick<World["features"], "buildings"> };

/** results of the last call (no allocation) */
export const OUT = { x: 0, z: 0, nx: 0, nz: 0 };
const SOLID_PROBE = new THREE.Vector3();
/** A/B switch for tests (window.__navcolWalls.off = true: NPC walls off, the old behaviour) */
export const WALLS_DEBUG: { off: boolean; walls?: Walls; calls: number } = { off: false, calls: 0 };
(globalThis as { __navcolWalls?: typeof WALLS_DEBUG }).__navcolWalls = WALLS_DEBUG;

export class Walls {
  private cells = new Map<number, number[]>();
  /** per building: bbox and the outline as a flat [x0, z0, x1, z1, …] */
  private x0: Float64Array;
  private z0: Float64Array;
  private x1: Float64Array;
  private z1: Float64Array;
  private pts: Float64Array[];
  /** stats for tests: push-outs done (window.__levi.npcs.walls.hits) */
  hits = 0;

  constructor(world: WallWorld) {
    const B = world.features?.buildings ?? []; // (fight2) an interior's brawl world has no town footprints
    const n = B.length;
    this.x0 = new Float64Array(n);
    this.z0 = new Float64Array(n);
    this.x1 = new Float64Array(n);
    this.z1 = new Float64Array(n);
    this.pts = [];
    for (let i = 0; i < n; i++) {
      const p = B[i].points;
      const f = new Float64Array(p.length * 2);
      let x0 = Infinity,
        z0 = Infinity,
        x1 = -Infinity,
        z1 = -Infinity;
      for (let k = 0; k < p.length; k++) {
        const x = p[k][0],
          z = p[k][1];
        f[k * 2] = x;
        f[k * 2 + 1] = z;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (z < z0) z0 = z;
        if (z > z1) z1 = z;
      }
      this.pts.push(f);
      this.x0[i] = x0;
      this.z0[i] = z0;
      this.x1[i] = x1;
      this.z1[i] = z1;
      for (let ix = Math.floor((x0 - MAXR) / CELL); ix <= Math.floor((x1 + MAXR) / CELL); ix++)
        for (let iz = Math.floor((z0 - MAXR) / CELL); iz <= Math.floor((z1 + MAXR) / CELL); iz++) {
          const k = key(ix, iz);
          const l = this.cells.get(k);
          if (l) l.push(i);
          else this.cells.set(k, [i]);
        }
    }
  }

  /**
   * A footprint that is not a building (roof stairs, src/roofstairs), added after load; blocked() then returns an
   * index past the buildings for it. Load time only: it copies the per-footprint arrays.
   */
  addFootprint(points: readonly (readonly [number, number])[]): void {
    const i = this.pts.length;
    const grow = (a: Float64Array): Float64Array => {
      const b = new Float64Array(i + 1);
      b.set(a);
      return b;
    };
    this.x0 = grow(this.x0);
    this.z0 = grow(this.z0);
    this.x1 = grow(this.x1);
    this.z1 = grow(this.z1);
    const f = new Float64Array(points.length * 2);
    let x0 = Infinity,
      z0 = Infinity,
      x1 = -Infinity,
      z1 = -Infinity;
    for (let k = 0; k < points.length; k++) {
      const x = points[k][0],
        z = points[k][1];
      f[k * 2] = x;
      f[k * 2 + 1] = z;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    this.pts.push(f);
    this.x0[i] = x0;
    this.z0[i] = z0;
    this.x1[i] = x1;
    this.z1[i] = z1;
    for (let ix = Math.floor((x0 - MAXR) / CELL); ix <= Math.floor((x1 + MAXR) / CELL); ix++)
      for (let iz = Math.floor((z0 - MAXR) / CELL); iz <= Math.floor((z1 + MAXR) / CELL); iz++) {
        const k = key(ix, iz);
        const l = this.cells.get(k);
        if (l) l.push(i);
        else this.cells.set(k, [i]);
      }
  }

  /** Building index whose footprint the circle overlaps (-1 = none). */
  blocked(x: number, z: number, r = 0.4): number {
    if (WALLS_DEBUG.off) return -1;
    const l = this.cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!l) return -1;
    for (let j = 0; j < l.length; j++) {
      const i = l[j];
      if (x < this.x0[i] - r || x > this.x1[i] + r || z < this.z0[i] - r || z > this.z1[i] + r) continue;
      if (this.one(i, x, z, r, false)) return i;
    }
    return -1;
  }

  /**
   * blocked() for any radius: blocked() only looks in the cell of (x, z), where a building is filed only if it is
   * within MAXR, so a wider circle can miss a wall in the next cell. This looks in every cell the circle covers.
   */
  blockedWide(x: number, z: number, r: number): number {
    if (WALLS_DEBUG.off) return -1;
    for (let ix = Math.floor((x - r) / CELL); ix <= Math.floor((x + r) / CELL); ix++)
      for (let iz = Math.floor((z - r) / CELL); iz <= Math.floor((z + r) / CELL); iz++) {
        const l = this.cells.get(key(ix, iz));
        if (!l) continue;
        for (let j = 0; j < l.length; j++) {
          const i = l[j];
          if (x < this.x0[i] - r || x > this.x1[i] + r || z < this.z0[i] - r || z > this.z1[i] + r) continue;
          if (this.one(i, x, z, r, false)) return i;
        }
      }
    return -1;
  }

  /** Push the circle out of every footprint (a few passes for concave corners). True if it moved; result in OUT. */
  pushOut(x: number, z: number, r: number): boolean {
    OUT.x = x;
    OUT.z = z;
    WALLS_DEBUG.calls++;
    if (WALLS_DEBUG.off) return false;
    let hit = false;
    for (let pass = 0; pass < 3; pass++) {
      const l = this.cells.get(key(Math.floor(OUT.x / CELL), Math.floor(OUT.z / CELL)));
      if (!l) break;
      let any = false;
      for (let j = 0; j < l.length; j++) {
        const i = l[j];
        const px = OUT.x,
          pz = OUT.z;
        if (px < this.x0[i] - r || px > this.x1[i] + r || pz < this.z0[i] - r || pz > this.z1[i] + r) continue;
        if (this.one(i, px, pz, r, true)) any = true;
      }
      if (!any) break;
      hit = true;
    }
    if (hit) this.hits++;
    return hit;
  }

  /** circle vs building i; when push, moves OUT.x / OUT.z out and sets the normal */
  private one(i: number, px: number, pz: number, r: number, push: boolean): boolean {
    const f = this.pts[i];
    const n = f.length >> 1;
    let bestD = Infinity,
      cx = 0,
      cz = 0,
      ex = 0,
      ez = 0;
    let inside = false;
    for (let k = 0, j = n - 1; k < n; j = k++) {
      const ax = f[j * 2],
        az = f[j * 2 + 1],
        bx = f[k * 2],
        bz = f[k * 2 + 1];
      if (bz > pz !== az > pz && px < ((ax - bx) * (pz - bz)) / (az - bz) + bx) inside = !inside;
      const dx = bx - ax,
        dz = bz - az;
      const len2 = dx * dx + dz * dz;
      let t = len2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / len2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = ax + dx * t,
        qz = az + dz * t;
      const d = (px - qx) * (px - qx) + (pz - qz) * (pz - qz);
      if (d < bestD) {
        bestD = d;
        cx = qx;
        cz = qz;
        ex = dx;
        ez = dz;
      }
    }
    if (!inside && bestD >= r * r) return false;
    if (!push) return true;
    let ox = px - cx,
      oz = pz - cz;
    const ol = Math.sqrt(ox * ox + oz * oz);
    if (ol > 1e-6) {
      ox /= ol;
      oz /= ol;
      if (inside) {
        ox = -ox;
        oz = -oz;
      }
    } else {
      const el = Math.hypot(ex, ez) || 1;
      ox = ez / el;
      oz = -ex / el;
      if (this.insidePoly(i, cx + ox * 0.05, cz + oz * 0.05)) {
        ox = -ox;
        oz = -oz;
      }
    }
    OUT.x = cx + ox * r;
    OUT.z = cz + oz * r;
    OUT.nx = ox;
    OUT.nz = oz;
    return true;
  }

  private insidePoly(i: number, px: number, pz: number): boolean {
    const f = this.pts[i];
    const n = f.length >> 1;
    let c = false;
    for (let k = 0, j = n - 1; k < n; j = k++) {
      const ax = f[j * 2],
        az = f[j * 2 + 1],
        bx = f[k * 2],
        bz = f[k * 2 + 1];
      if (bz > pz !== az > pz && px < ((ax - bx) * (pz - bz)) / (az - bz) + bx) c = !c;
    }
    return c;
  }
}

const cache = new WeakMap<object, Walls>();
/** The shared Walls of a world (built on first use, ~700 footprints: a couple of ms). */
export function wallsOf(world: WallWorld): Walls {
  let w = cache.get(world);
  if (!w) {
    w = new Walls(world);
    cache.set(world, w);
    WALLS_DEBUG.walls = w;
  }
  return w;
}

/** Spawn / placement check: true when a circle of radius r at (x, z) is clear of every building footprint. */
export function spotFree(world: World, x: number, z: number, r = 0.4): boolean {
  return wallsOf(world).blocked(x, z, r) < 0;
}

/** Push (x, z) out of the footprints; writes the result to OUT and returns true if it moved. */
export function keepOut(world: World, x: number, z: number, r = 0.35): boolean {
  return wallsOf(world).pushOut(x, z, r);
}

/** Short wall-follow memory (optional fields on any body). */
export interface WallMem {
  /** seconds of wall-following left */
  wallT?: number;
  /** which way along the wall: +1 / -1 */
  wallS?: number;
  /** the wall's outward normal */
  wallNx?: number;
  wallNz?: number;
}

/**
 * Move b by (mx, mz) without entering a building: slide along walls; with `mem`, a head-on hit starts ~1 s of
 * wall-following along the tangent (side towards the goal direction), so chasers / fleers round the corner
 * instead of grinding into the wall. Returns true if a wall was touched. dt only drives the memory timer.
 */
export function slideMove(walls: Walls, b: { x: number; z: number }, mx: number, mz: number, r: number, mem: WallMem | null, dt: number): boolean {
  const len = Math.sqrt(mx * mx + mz * mz);
  if (mem && (mem.wallT ?? 0) > 0) {
    mem.wallT! -= dt;
    const nx = mem.wallNx ?? 0,
      nz = mem.wallNz ?? 0;
    // the goal direction points away from the wall again: done
    if (len > 1e-6 && (mx * nx + mz * nz) / len > 0.2) mem.wallT = 0;
    else if (len > 1e-6) {
      const s = mem.wallS ?? 1;
      // along the wall, hugging it slightly
      const tx = -nz * s,
        tz = nx * s;
      mx = (tx - nx * 0.15) * len;
      mz = (tz - nz * 0.15) * len;
    }
  }
  const tx = b.x + mx,
    tz = b.z + mz;
  if (!walls.pushOut(tx, tz, r)) {
    b.x = tx;
    b.z = tz;
    return false;
  }
  if (!Number.isFinite(OUT.x + OUT.z)) return true;
  const moved = Math.hypot(OUT.x - b.x, OUT.z - b.z);
  b.x = OUT.x;
  b.z = OUT.z;
  if (mem && len > 1e-4 && (mem.wallT ?? 0) <= 0 && moved < len * 0.5) {
    // head-on: pick the side of the wall the goal is on (cross product), else keep the old side
    const nx = OUT.nx,
      nz = OUT.nz;
    const cr = mx * nz - mz * nx;
    mem.wallS = Math.abs(cr) > len * 0.1 ? (cr > 0 ? -1 : 1) : (mem.wallS ?? 1);
    mem.wallNx = nx;
    mem.wallNz = nz;
    mem.wallT = 1.1;
  }
  return true;
}

/**
 * Move around buildings and the world's smaller solids. A solid collision starts the same short tangent-following
 * memory as a building collision, so a pedestrian does not stop against a round prop such as a hot tub.
 */
export function slideSolidMove(
  world: Pick<World, "collide">,
  walls: Walls,
  b: { x: number; z: number },
  mx: number,
  mz: number,
  r: number,
  feetY: number,
  mem: WallMem | null,
  dt: number,
): boolean {
  const x0 = b.x,
    z0 = b.z;
  const wallHit = slideMove(walls, b, mx, mz, r, mem, dt);
  if (WALLS_DEBUG.off) return wallHit;
  const cx = b.x,
    cz = b.z;
  SOLID_PROBE.set(cx, feetY, cz);
  if (!world.collide(SOLID_PROBE, r, feetY)) return wallHit;
  b.x = SOLID_PROBE.x;
  b.z = SOLID_PROBE.z;
  const moved = Math.hypot(b.x - x0, b.z - z0);
  const len = Math.hypot(mx, mz);
  const nx = b.x - cx,
    nz = b.z - cz;
  const nl = Math.hypot(nx, nz);
  if (mem && nl > 1e-4 && len > 1e-4 && (mem.wallT ?? 0) <= 0 && moved < len * 0.5) {
    const ox = nx / nl,
      oz = nz / nl;
    const cross = mx * oz - mz * ox;
    mem.wallS = Math.abs(cross) > len * 0.1 ? (cross > 0 ? -1 : 1) : (mem.wallS ?? 1);
    mem.wallNx = ox;
    mem.wallNz = oz;
    mem.wallT = 1.1;
  }
  return true;
}
