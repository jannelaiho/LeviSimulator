/**
 * What the roof stairs and ladders are to everything that moves (plain data, no three.js):
 *  - to someone on foot (World.collide with the feet's height): rails, landing edges and the undersides of the
 *    flights, each solid only between two heights, so the flights above and below do not get in the way;
 *  - to NPCs, vehicles and placement probes (no feet height): the tower's or ladder's whole footprint;
 *  - to the camera's probe (minPost > 0): nothing, the steelwork is open;
 *  - to the sim's climbing (World.climbShapes): the flights as ramps, landings and the roof walkway as tops (CK.stair),
 *    a ladder as a CK.ladder shape.
 */
import { CK, type ClimbShape, STAIR_ID, type TopGrid } from "../sim/climbShape";
import { LADDER, type LadderPlan, type RoofAccess, STAIR, type StairPlan, toWorld, towerLength } from "./plan";

/** a walker's body above the feet: below this is stepped over, above it is over the head (m) */
const KNEE = 0.45;
const HEAD = 1.75;
/** rail and post thickness (m) */
const RAIL_T = 0.06;
/** rails reach this far under a flight: nobody walks in under the low end (m) */
const RAIL_SKIRT = 1;
const CELL = 8;
/** the ground in front of a stair's entry or a ladder's foot that later placements leave free: its radius (m) */
const APPROACH = 1;
/** how far in over the roof's edge a plain ladder's walkway reaches (m) */
const PLAIN_IN = 0.6;
/** items are filed in every cell within this of their box (m): a lookup reads its own cell only */
const REACH = 3;
/** fields per layered box: x, z, c, s, hw, hd, y0, y1, k (y0 / y1 at its centre, k: their rise per metre along it) */
const LB = 9;
/** fields per footprint box: x, z, c, s, hw, hd */
const FB = 6;

const key = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);

export class RoofSolids {
  private readonly layers: number[] = [];
  private readonly feet: number[] = [];
  readonly shapes: ClimbShape[] = [];
  /** outlines (x, z corners) of every footprint, for the NPCs' wall hash */
  readonly outlines: [number, number][][] = [];
  /** the ground kept free to get on: x, z, r of each stair entry and ladder foot */
  readonly approaches: number[] = [];
  private readonly cells = new Map<number, number[]>();
  private readonly footCells = new Map<number, number[]>();
  private readonly shapeCells = new Map<number, number[]>();

  constructor(list: readonly RoofAccess[]) {
    for (const a of list) {
      if (a.kind === "stairs") this.stairs(a);
      else this.ladder(a);
    }
  }

  // ---------------------------------------------------------------- queries

  /** Push pos out (World.collide's rules; see the module comment). True if it moved. */
  collide(pos: { x: number; z: number }, r: number, feetY: number | undefined, minPost: number): boolean {
    if (minPost > 0) return false;
    let hit = false;
    for (let pass = 0; pass < 2; pass++) {
      const k = key(Math.floor(pos.x / CELL), Math.floor(pos.z / CELL));
      const l = feetY === undefined ? this.footCells.get(k) : this.cells.get(k);
      if (!l) return hit;
      const a = feetY === undefined ? this.feet : this.layers;
      let moved = false;
      for (let j = 0; j < l.length; j++) {
        const i = l[j];
        if (feetY !== undefined) {
          const rx = pos.x - a[i],
            rz = pos.z - a[i + 1];
          const lz = rx * a[i + 3] + rz * a[i + 2];
          const cl = Math.max(-a[i + 5], Math.min(a[i + 5], lz));
          const lo = a[i + 6] + a[i + 8] * cl,
            hi = a[i + 7] + a[i + 8] * cl;
          if (hi <= feetY + KNEE || lo >= feetY + HEAD) continue;
        }
        if (pushBox(pos, r, a[i], a[i + 1], a[i + 2], a[i + 3], a[i + 4], a[i + 5])) moved = true;
      }
      if (!moved) break;
      hit = true;
    }
    return hit;
  }

  /** Does a circle overlap a tower, a ladder or the ground in front of one? For things placed after load. */
  near(x: number, z: number, r: number): boolean {
    const l = this.footCells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (l)
      for (let j = 0; j < l.length; j++) {
        const i = l[j],
          a = this.feet;
        const rx = x - a[i],
          rz = z - a[i + 1];
        const lx = rx * a[i + 2] - rz * a[i + 3],
          lz = rx * a[i + 3] + rz * a[i + 2];
        const ex = Math.abs(lx) - a[i + 4],
          ez = Math.abs(lz) - a[i + 5];
        if (Math.hypot(Math.max(0, ex), Math.max(0, ez)) < r) return true;
      }
    const q = this.approaches;
    for (let i = 0; i < q.length; i += 3) if ((q[i] - x) ** 2 + (q[i + 1] - z) ** 2 < (q[i + 2] + r) ** 2) return true;
    return false;
  }

  /** Append the climb shapes near (x, z) to out from n; returns the new count. Reuses out's objects. */
  climbShapes(x: number, z: number, r: number, out: ClimbShape[], n: number): number {
    const l = this.shapeCells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!l) return n;
    for (let j = 0; j < l.length; j++) {
      const sh = this.shapes[l[j]];
      const ext = Math.hypot(sh.hw, sh.hd) + r;
      if (Math.abs(sh.x - x) > ext || Math.abs(sh.z - z) > ext) continue;
      const o = (out[n] ??= { id: -1, x: 0, z: 0, c: 1, s: 0, hw: 0, hd: 0, circle: false, base: 0, h: 0, ck: 0 });
      n++;
      o.id = sh.id;
      o.x = sh.x;
      o.z = sh.z;
      o.c = sh.c;
      o.s = sh.s;
      o.hw = sh.hw;
      o.hd = sh.hd;
      o.circle = false;
      o.base = sh.base;
      o.h = sh.h;
      o.ck = sh.ck;
      o.poly = null;
      o.pitch = 0;
      o.rise = 0;
      o.slick = 0;
      o.cop = false;
      o.grid = sh.grid ?? null;
    }
    return n;
  }

  // ---------------------------------------------------------------- building

  private stairs(a: StairPlan): void {
    const W = a.lane,
      D = a.land,
      L = a.run,
      g = a.gap,
      TL = towerLength(a);
    const H = (k: number) => a.foot + k * a.rise;
    for (let k = 0; k < a.flights; k++) {
      const up = k % 2 === 0;
      const d0 = up ? g + W : g,
        d1 = d0 + W;
      // the flight's ramp: y at s = D and at s = D + L
      const yD = up ? H(k) : H(k + 1),
        yE = up ? H(k + 1) : H(k);
      const mid = (yD + yE) / 2,
        slope = (yE - yD) / L;
      const rD = yD - a.foot,
        rE = yE - a.foot;
      this.shape(a, D + L / 2, (d0 + d1) / 2, L / 2, W / 2, CK.stair, mid, { nx: 2, nz: 2, gx: W / 2, gz: L / 2, h: new Float32Array([rD, rD, rE, rE]) });
      for (const d of [d0, d1]) this.rail(a, D, d, D + L, d, mid - RAIL_SKIRT, mid + STAIR.rail, slope);
      this.slab(a, D + L / 2, (d0 + d1) / 2, L / 2, W / 2, mid - 0.25, mid - 0.02, slope);
      // the landing it arrives at: the far end going up the s axis, the near end coming back
      const y = H(k + 1);
      const top = k === a.flights - 1;
      const sa = up ? D + L : 0,
        sb = sa + D,
        end = up ? TL : 0;
      this.shape(a, (sa + sb) / 2, g + W, D / 2, W, CK.stair, y);
      this.slab(a, (sa + sb) / 2, g + W, D / 2, W, y - 0.25, y - 0.02, 0);
      this.rail(a, end, g, end, g + 2 * W, y - 0.3, y + STAIR.rail, 0);
      this.rail(a, sa, g + 2 * W, sb, g + 2 * W, y - 0.3, y + STAIR.rail, 0);
      if (!top) {
        this.rail(a, sa, g, sb, g, y - 0.3, y + STAIR.rail, 0);
        continue;
      }
      // the top: the other lane is a drop to the flight below; the wall side is the bridge onto the roof
      const edge = up ? D + L : D;
      this.rail(a, edge, up ? g : g + W, edge, up ? g + W : g + 2 * W, y - 0.3, y + STAIR.rail, 0);
      this.shape(a, (sa + sb) / 2, (g + 0.05 - 0.6) / 2, D / 2, (g + 0.65) / 2, CK.stair, y);
      for (const s of [sa, sb]) this.rail(a, s, 0, s, g, y - 0.3, y + STAIR.rail, 0);
    }
    // corner columns, ground to handrail
    for (const s of [0, TL]) for (const d of [g, g + 2 * W]) this.rail(a, s - 0.04, d, s + 0.04, d, a.foot - 1, a.top + STAIR.rail, 0);
    this.footprint(a, TL / 2, (g + 2 * W + 0.05) / 2, TL / 2 + 0.05, (g + 2 * W + 0.05) / 2);
    const [ex, ez] = toWorld(a, -APPROACH, g + 1.5 * W);
    this.approaches.push(ex, ez, APPROACH);
  }

  private ladder(l: LadderPlan): void {
    // the ladder: local z along the wall's outward normal
    const [x, z] = toWorld(l, 0, l.off);
    this.put({ id: STAIR_ID, x, z, c: l.nz, s: l.nx, hw: 0.4, hd: 0.06, circle: false, base: l.foot, h: l.step - l.foot, ck: CK.ladder, slick: 0, grid: null });
    // the walkway: flat from the ladder to the eave's edge, then up the roof to the ridge; a plain ladder's stays
    // flat a little way in over the edge
    const out = l.off + 0.1;
    if (l.ridge > 0) {
      this.walkway(l, (out + l.eave) / 2, (out - l.eave) / 2 + 0.05, l.step, l.step, l.foot);
      this.walkway(l, (l.eave - l.ridge) / 2, (l.eave + l.ridge) / 2, l.ridgeY, l.step, l.foot);
    } else this.walkway(l, (out - PLAIN_IN) / 2, (out + PLAIN_IN) / 2, l.step, l.step, l.foot);
    // the rails and brackets: solid to a walker up to just under the eave (the top is stepped over onto the roof)
    const hn = l.off / 2 + 0.04;
    this.layer(l, 0, hn, LADDER.half + 0.08, hn, l.foot - 1, l.step - 0.5, 0);
    this.footprint(l, 0, hn, LADDER.half + 0.08, hn);
    const [fx, fz] = toWorld(l, 0, l.off + APPROACH);
    this.approaches.push(fx, fz, APPROACH);
  }

  /** a walkway top along n from d = dc - hn (y = yIn) to dc + hn (y = yOut) */
  private walkway(l: LadderPlan, dc: number, hn: number, yIn: number, yOut: number, base: number): void {
    const [x, z] = toWorld(l, 0, dc);
    const grid: TopGrid = { nx: 2, nz: 2, gx: 0.35, gz: hn, h: new Float32Array([yIn - base, yIn - base, yOut - base, yOut - base]) };
    this.put({ id: STAIR_ID, x, z, c: l.nz, s: l.nx, hw: 0.35, hd: hn, circle: false, base, h: Math.max(yIn, yOut) - base, ck: CK.stair, slick: 0, grid });
  }

  /** a top centred at (s, d), half sizes hs along u and hn along n: flat at y, or following grid (heights above the foot) */
  private shape(a: StairPlan, s: number, d: number, hs: number, hn: number, ck: number, y: number, grid?: TopGrid): void {
    const [x, z] = toWorld(a, s, d);
    const h = grid ? Math.max(...grid.h) : y - a.foot;
    // local z along the wall (u): c = cos yaw = uz, s = sin yaw = ux
    this.put({ id: STAIR_ID, x, z, c: a.uz, s: a.ux, hw: hn, hd: hs, circle: false, base: a.foot, h, ck, slick: 0, grid: grid ?? null });
  }

  private put(sh: ClimbShape): void {
    const i = this.shapes.length;
    this.shapes.push(sh);
    const ext = Math.hypot(sh.hw, sh.hd);
    file(this.shapeCells, i, sh.x - ext, sh.z - ext, sh.x + ext, sh.z + ext);
  }

  /** a thin rail or post between two (s, d) points, solid for a walker between y0 and y1 (at its middle; rising by k per metre from a to b) */
  private rail(f: StairPlan, sA: number, dA: number, sB: number, dB: number, y0: number, y1: number, k: number): void {
    const [ax, az] = toWorld(f, sA, dA),
      [bx, bz] = toWorld(f, sB, dB);
    const len = Math.hypot(bx - ax, bz - az) || 1e-3;
    const dx = (bx - ax) / len,
      dz = (bz - az) / len;
    this.layerAt((ax + bx) / 2, (az + bz) / 2, dz, dx, RAIL_T / 2, len / 2 + RAIL_T / 2, y0, y1, k);
  }

  /** a flight's or landing's underside: centred at (s, d), half sizes hs along u and hn along n */
  private slab(f: StairPlan, s: number, d: number, hs: number, hn: number, y0: number, y1: number, k: number): void {
    this.layer(f, s, d, hs, hn, y0, y1, k);
  }

  /** a layered box centred at (s, d), half sizes hs along u (its length, where k applies) and hn along n */
  private layer(f: StairPlan | LadderPlan, s: number, d: number, hs: number, hn: number, y0: number, y1: number, k: number): void {
    const [x, z] = toWorld(f, s, d);
    this.layerAt(x, z, f.uz, f.ux, hn, hs, y0, y1, k);
  }

  private layerAt(x: number, z: number, c: number, s: number, hw: number, hd: number, y0: number, y1: number, k: number): void {
    const i = this.layers.length;
    this.layers.push(x, z, c, s, hw, hd, y0, y1, k);
    const e = Math.hypot(hw, hd);
    file(this.cells, i, x - e, z - e, x + e, z + e);
  }

  /** the solid footprint for everything without feet: centred at (s, d), half sizes hs along u and hn along n */
  private footprint(f: StairPlan | LadderPlan, s: number, d: number, hs: number, hn: number): void {
    const [x, z] = toWorld(f, s, d);
    const i = this.feet.length;
    this.feet.push(x, z, f.uz, f.ux, hn, hs);
    const e = Math.hypot(hs, hn);
    file(this.footCells, i, x - e, z - e, x + e, z + e);
    const corner = (ss: number, dd: number): [number, number] => toWorld(f, s + ss, d + dd);
    this.outlines.push([corner(-hs, -hn), corner(hs, -hn), corner(hs, hn), corner(-hs, hn)]);
  }

  /** counts for the debug handle and tests */
  get counts(): { layers: number; footprints: number; shapes: number } {
    return { layers: this.layers.length / LB, footprints: this.feet.length / FB, shapes: this.shapes.length };
  }
}

function file(cells: Map<number, number[]>, i: number, x0: number, z0: number, x1: number, z1: number): void {
  for (let cx = Math.floor((x0 - REACH) / CELL); cx <= Math.floor((x1 + REACH) / CELL); cx++)
    for (let cz = Math.floor((z0 - REACH) / CELL); cz <= Math.floor((z1 + REACH) / CELL); cz++) {
      const k = key(cx, cz);
      const l = cells.get(k);
      if (l) l.push(i);
      else cells.set(k, [i]);
    }
}

/** Push a circle out of an oriented box (src/world/queries.ts convention: local z axis = (s, c)). */
function pushBox(pos: { x: number; z: number }, r: number, ox: number, oz: number, c: number, s: number, hw: number, hd: number): boolean {
  const rx = pos.x - ox,
    rz = pos.z - oz;
  const lx = rx * c - rz * s,
    lz = rx * s + rz * c;
  if (Math.abs(lx) >= hw + r || Math.abs(lz) >= hd + r) return false;
  const cx = Math.max(-hw, Math.min(hw, lx)),
    cz = Math.max(-hd, Math.min(hd, lz));
  let ex = lx - cx,
    ez = lz - cz;
  const d = Math.hypot(ex, ez);
  let nx: number, nz: number;
  if (d > 1e-6) {
    if (d >= r) return false;
    ex /= d;
    ez /= d;
    nx = cx + ex * r;
    nz = cz + ez * r;
  } else if (hw - Math.abs(lx) < hd - Math.abs(lz)) {
    nx = Math.sign(lx || 1) * (hw + r);
    nz = lz;
  } else {
    nx = lx;
    nz = Math.sign(lz || 1) * (hd + r);
  }
  pos.x = ox + nx * c + nz * s;
  pos.z = oz - nx * s + nz * c;
  return true;
}
