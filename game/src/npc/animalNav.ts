/**
 * (solid) Ground movement for animals that respects the world: building footprints, props, fences, parked cars
 * and the map edge (all through World.collide, the player's own collision), tree trunks (forestRegistry) and,
 * for species that have no business out on the ice, the lakes.
 *
 * Steering, not just a push-out: when a step runs into something the animal remembers the obstacle's normal and
 * a side for about a second and heads along it (navFace() overrides the yaw its behaviour asked for), so a hare
 * fleeing into a cabin wall turns and runs along the wall and round the corner instead of grinding its nose into
 * the logs or sliding sideways while facing the wall. The side is kept while it keeps hitting things, so it goes
 * round a building one way rather than flipping back and forth.
 *
 * Cost: one World.collide (two grid lookups in open country) + one trunk query per MOVING ground animal per
 * frame; nothing for an animal that stands still or flies. No allocations.
 */
import * as THREE from "three";
import type { LakeData, World } from "../types";
import { forestRegistry } from "../world/trees";

/** Steering memory: optional fields on any animal. */
export interface NavMem {
  /** seconds of heading along the obstacle left */
  navT?: number;
  /** the heading while navT > 0 (yaw; forward = (-sin, -cos)) */
  navYaw?: number;
  /** the obstacle's outward normal */
  navNx?: number;
  navNz?: number;
  /** side along the obstacle (+1 / -1) and how long ago it last hit something (the side is kept while recent) */
  navS?: number;
  navAge?: number;
}

/** A/B switch and counters for tests (window.__animalNav.off = true: the old behaviour, straight through). */
export const NAV_DEBUG = { off: false, moves: 0, hits: 0, lake: 0 };
(globalThis as { __animalNav?: typeof NAV_DEBUG }).__animalNav = NAV_DEBUG;

const P = new THREE.Vector3();
let qx = 0,
  qz = 0,
  qr = 0,
  qhit = false;
const trunkCb = (tx: number, tz: number, tr: number): void => {
  const dx = qx - tx,
    dz = qz - tz;
  const d = Math.hypot(dx, dz),
    m = tr + qr;
  if (d < m && d > 1e-4) {
    qx = tx + (dx / d) * m;
    qz = tz + (dz / d) * m;
    qhit = true;
  }
};

// ---------------------------------------------------------------- lakes (a coarse mask, rasterised once)

const LCELL = 5;
interface LakeMask {
  x0: number;
  z0: number;
  w: number;
  h: number;
  bits: Uint8Array;
}
const masks = new WeakMap<World, LakeMask[]>();
function rasterise(l: LakeData): LakeMask | null {
  const pts = l.outline;
  if (!pts || pts.length < 3) return null;
  let x0 = Infinity,
    z0 = Infinity,
    x1 = -Infinity,
    z1 = -Infinity;
  for (const [x, z] of pts) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  const w = Math.max(1, Math.ceil((x1 - x0) / LCELL)),
    h = Math.max(1, Math.ceil((z1 - z0) / LCELL));
  const bits = new Uint8Array(w * h);
  const xs: number[] = [];
  // scanline fill along the cell centres
  for (let r = 0; r < h; r++) {
    const z = z0 + (r + 0.5) * LCELL;
    xs.length = 0;
    for (let k = 0, j = pts.length - 1; k < pts.length; j = k++) {
      const az = pts[j][1],
        bz = pts[k][1];
      if (bz > z !== az > z) xs.push(pts[k][0] + ((z - bz) / (az - bz)) * (pts[j][0] - pts[k][0]));
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const c0 = Math.max(0, Math.ceil((xs[i] - x0) / LCELL - 0.5)),
        c1 = Math.min(w - 1, Math.floor((xs[i + 1] - x0) / LCELL - 0.5));
      for (let c = c0; c <= c1; c++) bits[r * w + c] = 1;
    }
  }
  return { x0, z0, w, h, bits };
}
/** Is (x, z) out on a lake / pond / river (frozen over in the game's December)? ~5 m resolution. */
export function onLake(world: World, x: number, z: number): boolean {
  let ms = masks.get(world);
  if (!ms) {
    ms = [];
    for (const l of world.features.lakes ?? []) {
      const m = rasterise(l);
      if (m) ms.push(m);
    }
    masks.set(world, ms);
  }
  for (let i = 0; i < ms.length; i++) {
    const m = ms[i];
    const c = Math.floor((x - m.x0) / LCELL),
      r = Math.floor((z - m.z0) / LCELL);
    if (c < 0 || r < 0 || c >= m.w || r >= m.h) continue;
    if (m.bits[r * m.w + c]) return true;
  }
  return false;
}

// ---------------------------------------------------------------- moving

/** Result of the last animalMove(): where it ended up and the normal of what it hit. */
export const NAV = { x: 0, z: 0, nx: 0, nz: 0 };

/**
 * Move a by (mx, mz), kept out of solids. r = body radius. mem (optional) gets the steering memory; feed the
 * behaviour's desired yaw through navFace() before turning. trunks: collide with tree trunks too. noLake: the
 * species stays off the ice. Returns true when something was in the way.
 */
export function animalMove(
  world: World,
  a: { x: number; z: number },
  mx: number,
  mz: number,
  r: number,
  mem: NavMem | null,
  dt: number,
  trunks = true,
  noLake = false,
): boolean {
  if (!Number.isFinite(mx + mz)) return false;
  if (mem && mem.navAge !== undefined) mem.navAge += dt;
  if (NAV_DEBUG.off) {
    a.x += mx;
    a.z += mz;
    return false;
  }
  // a fast animal on a slow frame: sub-step so it can't hop over a thin fence
  const len = Math.hypot(mx, mz);
  const n = len > 0.4 ? Math.min(4, Math.ceil(len / 0.4)) : 1;
  if (n === 1) return step(world, a, mx, mz, r, mem, trunks, noLake);
  for (let i = 0; i < n; i++) if (step(world, a, mx / n, mz / n, r, mem, trunks, noLake)) return true;
  return false;
}
function step(world: World, a: { x: number; z: number }, mx: number, mz: number, r: number, mem: NavMem | null, trunks: boolean, noLake: boolean): boolean {
  const tx = a.x + mx,
    tz = a.z + mz;
  NAV_DEBUG.moves++;
  P.set(tx, 0, tz);
  let hit = world.collide(P, r);
  if (trunks) {
    qx = P.x;
    qz = P.z;
    qr = r;
    qhit = false;
    forestRegistry.current?.eachTrunk(qx, qz, r + 0.2, trunkCb);
    if (qhit) {
      P.x = qx;
      P.z = qz;
      hit = true;
    }
  }
  let nx = P.x - tx,
    nz = P.z - tz;
  if (noLake && onLake(world, P.x, P.z) && !onLake(world, a.x, a.z)) {
    // the shore: stay put this step; normal = towards the dry cells around
    NAV_DEBUG.lake++;
    nx = 0;
    nz = 0;
    for (let k = 0; k < 8; k++) {
      const cx = Math.cos(k * 0.7853981),
        cz = Math.sin(k * 0.7853981);
      if (!onLake(world, a.x + cx * LCELL * 1.5, a.z + cz * LCELL * 1.5)) (nx += cx), (nz += cz);
    }
    if (nx * nx + nz * nz < 1e-6) (nx = -mx), (nz = -mz);
    P.x = a.x;
    P.z = a.z;
    hit = true;
  }
  if (!hit) {
    a.x = tx;
    a.z = tz;
    return false;
  }
  // a push-out gone wrong (NaN, or teleported across a building): don't move at all this step
  if (!Number.isFinite(P.x + P.z) || Math.hypot(P.x - a.x, P.z - a.z) > Math.hypot(mx, mz) + 2.5) return true;
  a.x = P.x;
  a.z = P.z;
  NAV_DEBUG.hits++;
  const nl = Math.hypot(nx, nz);
  if (nl < 1e-6) return true;
  nx /= nl;
  nz /= nl;
  NAV.x = P.x;
  NAV.z = P.z;
  NAV.nx = nx;
  NAV.nz = nz;
  if (mem) {
    const len = Math.hypot(mx, mz) || 1e-6;
    // which way along it: the way it was already going; head-on = keep the side of a recent detour, else pick by seed-less parity of position
    const cr = (mx * nz - mz * nx) / len;
    let s = mem.navS ?? 0;
    if (!((mem.navAge ?? 9) < 2.5 && s !== 0))
      s = Math.abs(cr) > 0.12 ? (cr > 0 ? -1 : 1) : s !== 0 ? s : (Math.floor(a.x * 3) + Math.floor(a.z * 3)) & 1 ? 1 : -1;
    mem.navS = s;
    mem.navNx = nx;
    mem.navNz = nz;
    mem.navAge = 0;
    // along the obstacle, leaning a little away from it so it peels off instead of rubbing
    const hx = -nz * s + nx * 0.22,
      hz = nx * s + nz * 0.22;
    mem.navYaw = Math.atan2(-hx, -hz);
    mem.navT = 0.9;
  }
  return true;
}

/**
 * The yaw to turn to this frame: the behaviour's `face`, or, while rounding an obstacle, the heading along it.
 * The detour ends early as soon as the wanted direction points clear of the obstacle.
 */
export function navFace(mem: NavMem, face: number, dt: number): number {
  const t = mem.navT ?? 0;
  if (t <= 0) return face;
  mem.navT = t - dt;
  const fx = -Math.sin(face),
    fz = -Math.cos(face);
  if (fx * (mem.navNx ?? 0) + fz * (mem.navNz ?? 0) > 0.25) {
    mem.navT = 0;
    return face;
  }
  return mem.navYaw ?? face;
}
/** true while navFace() is steering (callers may want a quicker turn rate then) */
export function navBusy(mem: NavMem): boolean {
  return (mem.navT ?? 0) > 0;
}
