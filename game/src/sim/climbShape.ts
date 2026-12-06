/**
 * (climb) Climbable shapes: plain data + pure geometry, shared by the world collision (src/world/queries.ts, which
 * owns the static ones: street furniture boxes / circles with a height, buildings) and the sim (src/sim/climb.ts,
 * which adds vehicles and whatever the render glue feeds in: the tour bus, poliisi vans). No three.js.
 *
 * Box convention = WorldQueries obstacles: centre x, z, yaw as Object3D.rotation.y, c / s = cos / sin yaw,
 * local x axis = (c, -s), local z axis = (s, c); hw / hd = half extents along them. A sim vehicle (forward =
 * (-sin yaw, -cos yaw)) is the same box with hw = width / 2, hd = length / 2.
 */

/** climb kinds (ck): how the top is shaped / what it is */
export const CK = {
  plain: 0,
  /** car: bonnet / boot lower than the roof (along local z) */
  car: 1,
  van: 2,
  pickup: 3,
  /** coach / snowcat / container: flat */
  bus: 4,
  /** packed snow (a snowed-in car mound): slippery */
  snow: 5,
  /** a building (poly outline, pitched roof) */
  building: 6,
  /** solid but not climbable (no height known, or hot / thin / too awkward): your hands only slap it */
  wall: 7,
  /** stair treads, landings and roof walkways (src/roofstairs): walked up as a ramp, not a roof */
  stair: 8,
  /** a wall ladder (src/roofstairs): Space climbs it, stepping off the roof beside it climbs down */
  ladder: 9,
} as const;

/** The id of every roof stair and ladder shape: static like -1, but a step between one and a roof or another top
 *  counts as a new perch (it decides whether you are up on a roof). */
export const STAIR_ID = -2;

/**
 * Up on a roof stair or its walkway. World.collide without a feet height treats a stair tower as solid from the
 * ground up, so body moves there (a lunge, a fall) pass the feet height.
 */
export function onStairs(p: { perch?: { id: number } | null }): boolean {
  return p.perch?.id === STAIR_ID;
}

/** (climb) a snowman (src/world/props.ts, yards, and snowmen built at runtime): circle radius, top height, kind. Runtime ones
 *  register it with setThinSolids(owner, [x, z, SNOWMAN.r, 0, 0, …], [groundY, SNOWMAN.h, …]) (src/world/thinSolids.ts). */
export const SNOWMAN = { r: 0.45, h: 1.6, ck: CK.snow } as const;

/**
 * Heights of a top that is not flat (a snowed-in car's drift), above the base: nx * nz nodes, row by row along
 * the local z axis, evenly over local x -gx..gx and z -gz..gz; outside that the nearest edge node's height.
 */
export interface TopGrid {
  nx: number;
  nz: number;
  gx: number;
  gz: number;
  h: Float32Array;
}

/** Height of a TopGrid at a local position, bilinear between its nodes. */
export function gridTop(g: TopGrid, lx: number, lz: number): number {
  const fx = ((Math.min(g.gx, Math.max(-g.gx, lx)) + g.gx) / (2 * g.gx)) * (g.nx - 1),
    fz = ((Math.min(g.gz, Math.max(-g.gz, lz)) + g.gz) / (2 * g.gz)) * (g.nz - 1);
  const i = Math.min(g.nx - 2, Math.floor(fx)),
    j = Math.min(g.nz - 2, Math.floor(fz));
  const tx = fx - i,
    tz = fz - j;
  const h = g.h,
    k = j * g.nx + i;
  return (h[k] * (1 - tx) + h[k + 1] * tx) * (1 - tz) + (h[k + g.nx] * (1 - tx) + h[k + g.nx + 1] * tx) * tz;
}

export interface ClimbShape {
  /** -1 = static (STAIR_ID: a roof stair or ladder, static too); otherwise a vehicle id (sim DriveState) or an extra id (>= 1e6): you ride along when it moves */
  id: number;
  x: number;
  z: number;
  c: number;
  s: number;
  hw: number;
  hd: number;
  circle: boolean;
  /** ground (floor) height under it, absolute y */
  base: number;
  /** highest point of the top above base (m); buildings: the wall top (eaves) */
  h: number;
  ck: number;
  /** building outline [x, z, x, z, …] (ck building) */
  poly?: number[] | null;
  /** building roof: rise per metre in from the eaves, and the most it rises */
  pitch?: number;
  rise?: number;
  /** 0..1 how slippery the top / its edge is (snow on a pitched roof, a snowed-in car) */
  slick?: number;
  /** a police vehicle (climbing it in view is cheeky) */
  cop?: boolean;
  /** a top that follows a drawn shape (h is then its highest point) */
  grid?: TopGrid | null;
}

/** lowest part of the top above base (where the collision stops once your feet are above it) */
export function minTop(sh: { h: number; ck: number }): number {
  if (sh.ck === CK.car) return sh.h * 0.66;
  if (sh.ck === CK.van) return Math.min(1.1, sh.h);
  if (sh.ck === CK.pickup) return Math.min(1.05, sh.h);
  return sh.h;
}

/** top height above base at a local position (|lz| / hd = u 0..1); beyond the ends and sides = the edge height */
export function profileTop(h: number, ck: number, hd: number, lz: number, lx = 0, grid: TopGrid | null = null): number {
  return grid ? gridTop(grid, lx, lz) : profile({ h, ck, hd } as ClimbShape, 0, Math.min(hd, Math.abs(lz)));
}
function profile(sh: ClimbShape, lx: number, lz: number): number {
  if (sh.grid) return gridTop(sh.grid, lx, lz);
  const u = sh.hd > 0 ? Math.abs(lz) / sh.hd : 0;
  if (sh.ck === CK.car) return u > 0.55 ? sh.h * 0.66 : sh.h;
  if (sh.ck === CK.van) return u > 0.78 ? Math.min(1.1, sh.h) : sh.h;
  if (sh.ck === CK.pickup) return u > 0.6 ? Math.min(1.05, sh.h) : sh.h;
  return sh.h;
}

export function localOf(sh: ClimbShape, x: number, z: number, out: { lx: number; lz: number }): typeof out {
  const rx = x - sh.x,
    rz = z - sh.z;
  out.lx = rx * sh.c - rz * sh.s;
  out.lz = rx * sh.s + rz * sh.c;
  return out;
}
const L = { lx: 0, lz: 0 };

function pip(x: number, z: number, p: number[]): boolean {
  let inside = false;
  for (let i = 0, n = p.length, j = n - 2; i < n; j = i, i += 2) {
    const xi = p[i],
      zi = p[i + 1],
      xj = p[j],
      zj = p[j + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi) inside = !inside;
  }
  return inside;
}
function edgeDist(x: number, z: number, p: number[]): number {
  let best = Infinity;
  for (let i = 0, n = p.length, j = n - 2; i < n; j = i, i += 2) {
    const ax = p[j],
      az = p[j + 1],
      dx = p[i] - ax,
      dz = p[i + 1] - az;
    const l2 = dx * dx + dz * dz;
    let t = l2 > 0 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = ax + dx * t - x,
      ez = az + dz * t - z;
    best = Math.min(best, ex * ex + ez * ez);
  }
  return Math.sqrt(best);
}

/** Is (x, z) on the footprint (grown by margin m)? */
export function onShape(sh: ClimbShape, x: number, z: number, margin = 0): boolean {
  if (sh.poly) return pip(x, z, sh.poly) || (margin > 0 && edgeDist(x, z, sh.poly) < margin);
  if (sh.circle) return (x - sh.x) ** 2 + (z - sh.z) ** 2 < (sh.hw + margin) ** 2;
  localOf(sh, x, z, L);
  return Math.abs(L.lx) < sh.hw + margin && Math.abs(L.lz) < sh.hd + margin;
}

/** Absolute y of the top at (x, z), or -Infinity off the footprint (grown by margin). */
export function surfaceAt(sh: ClimbShape, x: number, z: number, margin = 0.1): number {
  if (!onShape(sh, x, z, margin)) return -Infinity;
  if (sh.poly) {
    const inn = pip(x, z, sh.poly) ? edgeDist(x, z, sh.poly) : 0;
    return sh.base + sh.h + Math.min(inn * (sh.pitch ?? 0), sh.rise ?? 0);
  }
  if (sh.circle) return sh.base + sh.h;
  localOf(sh, x, z, L);
  return sh.base + profile(sh, L.lx, sh.grid ? L.lz : Math.min(sh.hd, Math.abs(L.lz)));
}

/** Roof slope (rise per metre) under (x, z): 0 off a pitched roof's slope (the flat top / not a building) */
export function slopeAt(sh: ClimbShape, x: number, z: number): number {
  if (!sh.poly || !sh.pitch) return 0;
  const inn = edgeDist(x, z, sh.poly);
  return inn * sh.pitch < (sh.rise ?? 0) ? sh.pitch : 0;
}

/**
 * 2D ray (ox, oz) + t (dx, dz) (unit) against the footprint: [tIn, tOut, nx, nz] (face normal where it enters,
 * pointing back at the ray), or null if missed / the start is inside.
 */
export function rayShape(sh: ClimbShape, ox: number, oz: number, dx: number, dz: number, out: number[]): boolean {
  if (sh.poly) {
    const p = sh.poly;
    if (pip(ox, oz, p)) return false;
    let t0 = Infinity,
      t1 = Infinity,
      nx = 0,
      nz = 0;
    const ts: number[] = [];
    for (let i = 0, n = p.length, j = n - 2; i < n; j = i, i += 2) {
      const ax = p[j],
        az = p[j + 1],
        ex = p[i] - ax,
        ez = p[i + 1] - az;
      const den = dx * ez - dz * ex;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((ax - ox) * ez - (az - oz) * ex) / den;
      const u = ((ax - ox) * dz - (az - oz) * dx) / den;
      if (t < 0 || u < 0 || u > 1) continue;
      ts.push(t);
      if (t < t0) {
        t0 = t;
        const el = Math.hypot(ex, ez) || 1;
        nx = ez / el;
        nz = -ex / el;
        if (nx * dx + nz * dz > 0) {
          nx = -nx;
          nz = -nz;
        }
      }
    }
    if (!Number.isFinite(t0)) return false;
    for (const t of ts) if (t > t0 + 1e-4 && t < t1) t1 = t;
    out[0] = t0;
    out[1] = Number.isFinite(t1) ? t1 : t0 + 50;
    out[2] = nx;
    out[3] = nz;
    return true;
  }
  if (sh.circle) {
    const rx = ox - sh.x,
      rz = oz - sh.z;
    const b = rx * dx + rz * dz,
      c = rx * rx + rz * rz - sh.hw * sh.hw;
    if (c <= 0) return false;
    const disc = b * b - c;
    if (disc < 0 || b > 0) return false;
    const q = Math.sqrt(disc);
    out[0] = -b - q;
    out[1] = -b + q;
    const hx = rx + dx * out[0],
      hz = rz + dz * out[0];
    const hl = Math.hypot(hx, hz) || 1;
    out[2] = hx / hl;
    out[3] = hz / hl;
    return true;
  }
  // oriented box: slabs in local frame
  localOf(sh, ox, oz, L);
  const ldx = dx * sh.c - dz * sh.s,
    ldz = dx * sh.s + dz * sh.c;
  let tin = -Infinity,
    tout = Infinity,
    ax = 0;
  const slab = (o: number, d: number, h: number, axis: number): boolean => {
    if (Math.abs(d) < 1e-9) return Math.abs(o) < h;
    let a = (-h - o) / d,
      b = (h - o) / d;
    if (a > b) [a, b] = [b, a];
    if (a > tin) {
      tin = a;
      ax = axis * (d > 0 ? -1 : 1);
    }
    tout = Math.min(tout, b);
    return true;
  };
  if (!slab(L.lx, ldx, sh.hw, 1) || !slab(L.lz, ldz, sh.hd, 2)) return false;
  if (tin > tout || tin < 0) return false;
  out[0] = tin;
  out[1] = tout;
  // normal in local frame -> world (local x axis = (c, -s), local z axis = (s, c))
  const lnx = Math.abs(ax) === 1 ? Math.sign(ax) : 0,
    lnz = Math.abs(ax) === 2 ? Math.sign(ax) : 0;
  out[2] = lnx * sh.c + lnz * sh.s;
  out[3] = -lnx * sh.s + lnz * sh.c;
  return true;
}

/** (climb) Building wall top rule, as src/world/town.ts: floor at the uphill edge (capped 2.5 m above the low side) + 0.45, walls >= 2.4 m */
export function buildingClimb(
  b: { height: number; levels: number; points: [number, number][] | number[][]; roof?: string; pitch?: number; kind: string },
  heightAt: (x: number, z: number) => number,
): { base: number; h: number; pitch: number; rise: number; slick: number; poly: number[] } {
  let low = Infinity,
    high = -Infinity,
    area = 0;
  const pts = b.points as number[][];
  const poly: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i],
      c = pts[(i + 1) % pts.length];
    for (let k = 0; k < 3; k++) {
      const y = heightAt(a[0] + ((c[0] - a[0]) * k) / 3, a[1] + ((c[1] - a[1]) * k) / 3);
      low = Math.min(low, y);
      high = Math.max(high, y);
    }
    area += a[0] * c[1] - c[0] * a[1];
    poly.push(a[0], a[1]);
  }
  area = Math.abs(area) / 2;
  const base = Math.min(high, low + 2.5) + 0.45;
  const h = Math.max(2.4, b.height || b.levels * 3 || 3);
  const deg = b.roof === "flat" ? 0 : (b.pitch ?? (b.kind === "industrial" ? 12 : b.kind === "cabin" || b.kind === "house" || area < 160 ? 36 : 20));
  const pitch = Math.tan((deg * Math.PI) / 180);
  const rise = b.roof === "flat" ? 0 : Math.min(6, Math.sqrt(area) * 0.5 * pitch);
  return { base, h, pitch, rise, slick: deg >= 25 ? 0.6 : deg >= 15 ? 0.25 : 0.05, poly };
}
