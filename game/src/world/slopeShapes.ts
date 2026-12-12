// Roller sections and banked turns shaped into the downhill runs, between the kickers (slopeJumps.ts).
// Both are smooth height added on top of the terrain, so the ski physics needs nothing new: a roller's crest
// pops a fast skier into the air like any crest, and a berm's banked wall holds a carving skier in the turn.
import * as THREE from "three";
import type { Pt, WorldFeatures } from "../types";
import type { Heightfield } from "./terrain";
import { at as pointAlong, distToPolyline, nearestDir } from "./polyline";
import type { SlopeJumps } from "./slopeJumps";
import { polylineLength } from "./util";

export interface Rollers {
  kind: "rollers";
  x: number;
  z: number;
  dx: number;
  dz: number;
  /** number of humps */
  n: number;
  /** metres from one crest to the next */
  P: number;
  H: number;
  W: number;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

export interface Berm {
  kind: "berm";
  /** smoothed centreline samples through the bend */
  xs: Float64Array;
  zs: Float64Array;
  /** arc length at each sample */
  cum: Float64Array;
  /** +1 or −1: which side of the centreline (by its left normal) is the outside of the bend */
  o: number;
  H: number;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

export type SlopeShape = Rollers | Berm;

const CELL = 40;
const EVENT_PISTE = "piste1378406771";
/** metres along a run between shape stations */
const STATION = 140;
const SCAN = 15;
const MAX_SHAPES = 220;
/** berm cross-section, metres out from the centreline: wall from U0 to U1, flat top to U2, back down by U3 */
const U0 = 9;
const U1 = 16;
const U2 = 17;
const U3 = 22;
/** metres at each end of a berm over which it grows from nothing */
const BERM_FADE = 12;
const BERM_HALF = 25;
const BERM_STEP = 2.5;
const ROLLER_N = 5;
const ROLLER_P = 7.5;
const ROLLER_W = 9;
const ROLLER_LANE = 9;
/** share of a roller's length that is its face up to the crest */
const ROLLER_UP = 0.6;
/** metres over which a roller fades out to each side */
const ROLLER_EDGE = 2.5;

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export class SlopeShapes {
  readonly group = new THREE.Group();
  readonly shapes: SlopeShape[] = [];
  private grid = new Map<number, SlopeShape[]>();

  constructor(
    private hf: Heightfield,
    f: WorldFeatures,
    jumps: SlopeJumps,
    blocked?: (x: number, z: number, r: number) => boolean,
  ) {
    this.group.name = "slope-shapes";
    const lifts = f.lifts.map((l) => ({ pts: l.points, box: boxOf(l.points, 14) }));
    const allRuns = f.pistes.filter((p) => (p.type === "downhill" || p.type === "snow_park") && !p.area && p.points.length >= 2);
    const ends = allRuns.flatMap((p) => [p.points[0], p.points[p.points.length - 1]]);
    const liftBottoms = f.lifts.map((l) => {
      const a = l.points[0],
        b = l.points[l.points.length - 1];
      return hf.heightAt(a[0], a[1]) < hf.heightAt(b[0], b[1]) ? a : b;
    });
    const buildings = new Map<number, number[][]>();
    for (const b of f.buildings) {
      const bb = boxOf(b.points, 6);
      for (let cx = Math.floor(bb[0] / CELL); cx <= Math.floor(bb[1] / CELL); cx++)
        for (let cz = Math.floor(bb[2] / CELL); cz <= Math.floor(bb[3] / CELL); cz++) {
          const l = buildings.get(key(cx, cz));
          if (l) l.push(bb);
          else buildings.set(key(cx, cz), [bb]);
        }
    }
    const runBoxes = allRuns.map((p) => boxOf(p.points, 30));
    // where a kicker's skier is: the ramp and the whole flight and landing
    const kickerZone = new Map<number, Pt[]>();
    for (const j of jumps.jumps)
      for (let d = -j.L; d <= (j.F ?? 50); d += 5)
        // a mega jump is as wide as a plain kicker's whole lane, so its edges count too
        for (const lat of j.K === undefined ? [0] : [-j.W / 2 - 1.5, 0, j.W / 2 + 1.5]) {
          const x = j.x + j.dx * d - j.dz * lat,
            z = j.z + j.dz * d + j.dx * lat;
          const k = key(Math.floor(x / CELL), Math.floor(z / CELL));
          const l = kickerZone.get(k);
          if (l) l.push([x, z]);
          else kickerZone.set(k, [[x, z]]);
        }
    const nearKicker = (x: number, z: number, r: number): boolean => {
      const cx = Math.floor(x / CELL),
        cz = Math.floor(z / CELL);
      for (let i = cx - 1; i <= cx + 1; i++)
        for (let k = cz - 1; k <= cz + 1; k++) for (const [kx, kz] of kickerZone.get(key(i, k)) ?? []) if (Math.hypot(kx - x, kz - z) < r) return true;
      return false;
    };

    /** a point a shape covers must be clear of everything people stand on, ride or fly over */
    const clear = (own: Pt[], x: number, z: number, onRun: number, kick: number): boolean => {
      if (nearKicker(x, z, kick)) return false;
      for (const l of lifts) if (inBox(l.box, x, z) && distToPolyline(l.pts, x, z) < 14) return false;
      for (const [x0, x1, z0, z1] of buildings.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? [])
        if (x > x0 && x < x1 && z > z0 && z < z1) return false;
      for (let i = 0; i < allRuns.length; i++) {
        const p = allRuns[i];
        if (p.points === own || !inBox(runBoxes[i], x, z)) continue;
        if (nearestDir(p.points, x, z).d < 22) return false;
      }
      if (blocked?.(x, z, 1.5)) return false;
      return distToPolyline(own, x, z) <= onRun;
    };
    const awayFromEnds = (x: number, z: number): boolean => {
      for (const [ex, ez] of ends) if (Math.hypot(ex - x, ez - z) < 50) return false;
      for (const [bx, bz] of liftBottoms) if (Math.hypot(bx - x, bz - z) < 80) return false;
      for (const s of this.shapes) if (Math.hypot((s.x0 + s.x1) / 2 - x, (s.z0 + s.z1) / 2 - z) < 70) return false;
      return true;
    };

    // only downhill runs get shapes: trees stand back 22.5 m from those (trees.ts) but only 7 m from a snow park line,
    // and a berm reaches U3 out
    const runs = allRuns
      .filter((p) => p.type === "downhill" && p.id !== EVENT_PISTE && p.difficulty !== "novice")
      .map((p) => ({ p, len: polylineLength(p.points) }))
      .filter((r) => r.len > 200)
      .sort((a, b) => b.len - a.len);
    // bends are rarer than straights, so the berms get first pick and the rollers fill in between
    for (const pass of ["berm", "rollers"] as const)
      for (const { p, len } of runs) {
        let pts = p.points;
        if (hf.heightAt(pts[0][0], pts[0][1]) < hf.heightAt(pts[pts.length - 1][0], pts[pts.length - 1][1])) pts = [...pts].reverse();
        const steep = p.difficulty === "advanced" || p.difficulty === "expert";
        let last = -Infinity;
        let station = 0;
        for (let s = 60; s < len - 60 && this.shapes.length < MAX_SHAPES; s += pass === "berm" ? 5 : SCAN) {
          if (s - last < STATION) continue;
          const made =
            pass === "berm"
              ? this.tryBerm(pts, s, steep, clear, awayFromEnds, p.points)
              : this.tryRollers(pts, s, station, steep, clear, awayFromEnds, p.points);
          if (!made) continue;
          this.shapes.push(made);
          station++;
          last = s;
        }
      }

    for (const sh of this.shapes)
      for (let cx = Math.floor(sh.x0 / CELL); cx <= Math.floor(sh.x1 / CELL); cx++)
        for (let cz = Math.floor(sh.z0 / CELL); cz <= Math.floor(sh.z1 / CELL); cz++) {
          const k = key(cx, cz);
          const l = this.grid.get(k);
          if (l) l.push(sh);
          else this.grid.set(k, [sh]);
        }
    this.buildMesh();
    const nb = this.shapes.filter((s) => s.kind === "berm").length;
    console.info(`[world] ${nb} banked turns, ${this.shapes.length - nb} roller sections`);
  }

  private tryBerm(
    pts: Pt[],
    s: number,
    steep: boolean,
    clear: (own: Pt[], x: number, z: number, onRun: number, kick: number) => boolean,
    awayFromEnds: (x: number, z: number) => boolean,
    own: Pt[],
  ): Berm | null {
    const a = pointAlong(pts, s - 25),
      b = pointAlong(pts, s),
      c = pointAlong(pts, s + 25);
    const d1x = b[0] - a[0],
      d1z = b[1] - a[1],
      d2x = c[0] - b[0],
      d2z = c[1] - b[1];
    const turn = Math.atan2(d1x * d2z - d1z * d2x, d1x * d2x + d1z * d2z);
    if (Math.abs(turn) < 0.25 || Math.abs(turn) > 1.2) return null;
    const drop =
      this.hf.heightAt(pointAlong(pts, s - BERM_HALF)[0], pointAlong(pts, s - BERM_HALF)[1]) -
      this.hf.heightAt(pointAlong(pts, s + BERM_HALF)[0], pointAlong(pts, s + BERM_HALF)[1]);
    if (drop < 4 || drop > 30) return null;
    if (!awayFromEnds(b[0], b[1])) return null;
    const n = Math.round((2 * BERM_HALF) / BERM_STEP) + 1;
    let xs = new Float64Array(n),
      zs = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const q = pointAlong(pts, s - BERM_HALF + i * BERM_STEP);
      xs[i] = q[0];
      zs[i] = q[1];
    }
    // rounding the corner keeps the outward offset continuous where the run's polyline has a sharp vertex
    for (let pass = 0; pass < 4; pass++) {
      const nx = xs.slice(),
        nz = zs.slice();
      for (let i = 1; i < n - 1; i++) {
        nx[i] = 0.25 * xs[i - 1] + 0.5 * xs[i] + 0.25 * xs[i + 1];
        nz[i] = 0.25 * zs[i - 1] + 0.5 * zs[i] + 0.25 * zs[i + 1];
      }
      xs = nx;
      zs = nz;
    }
    const cum = new Float64Array(n);
    for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
    // the turn bends toward the left normal when `turn` > 0, so the outside is the right
    const o = turn > 0 ? -1 : 1;
    let x0 = Infinity,
      x1 = -Infinity,
      z0 = Infinity,
      z1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const [ox, oz] = outward(xs, zs, i, o);
      for (const u of [U0, (U0 + U1) / 2, U1, U2, U3]) {
        const x = xs[i] + ox * u,
          z = zs[i] + oz * u;
        if (i % 2 === 0 && !clear(own, x, z, 28, 4.5)) return null;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        z0 = Math.min(z0, z);
        z1 = Math.max(z1, z);
      }
    }
    return { kind: "berm", xs, zs, cum, o, H: steep ? 3.5 : 3, x0: x0 - 1, x1: x1 + 1, z0: z0 - 1, z1: z1 + 1 };
  }

  private tryRollers(
    pts: Pt[],
    s: number,
    station: number,
    steep: boolean,
    clear: (own: Pt[], x: number, z: number, onRun: number, kick: number) => boolean,
    awayFromEnds: (x: number, z: number) => boolean,
    own: Pt[],
  ): Rollers | null {
    const len = ROLLER_N * ROLLER_P;
    const a = pointAlong(pts, s - 20),
      b = pointAlong(pts, s),
      c = pointAlong(pts, s + len + 5);
    const ux = b[0] - a[0],
      uz = b[1] - a[1],
      ul = Math.hypot(ux, uz) || 1;
    const dx = ux / ul,
      dz = uz / ul;
    const ox = c[0] - b[0],
      oz = c[1] - b[1],
      ol = Math.hypot(ox, oz) || 1;
    if ((dx * ox + dz * oz) / ol < 0.97) return null;
    const slope = (this.hf.heightAt(b[0], b[1]) - this.hf.heightAt(c[0], c[1])) / ol;
    if (slope < 0.07 || slope > 0.35) return null;
    const side = station % 2 ? 1 : -1;
    const x = b[0] - dz * side * ROLLER_LANE,
      z = b[1] + dx * side * ROLLER_LANE;
    if (!awayFromEnds(x + dx * len * 0.5, z + dz * len * 0.5)) return null;
    const hw = ROLLER_W / 2 + 0.5;
    for (let d = -6; d <= len + 12; d += 6) for (const lat of [-hw, 0, hw]) if (!clear(own, x + dx * d - dz * lat, z + dz * d + dx * lat, 20, 10)) return null;
    const ex = x + dx * len,
      ez = z + dz * len;
    return {
      kind: "rollers",
      x,
      z,
      dx,
      dz,
      n: ROLLER_N,
      P: ROLLER_P,
      H: steep ? 1.25 : 1,
      W: ROLLER_W,
      x0: Math.min(x, ex) - hw - 1,
      x1: Math.max(x, ex) + hw + 1,
      z0: Math.min(z, ez) - hw - 1,
      z1: Math.max(z, ez) + hw + 1,
    };
  }

  /** Extra height (m) of any roller or berm at (x, z). */
  bump(x: number, z: number): number {
    const l = this.grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!l) return 0;
    let h = 0;
    for (const sh of l) {
      if (x < sh.x0 || x > sh.x1 || z < sh.z0 || z > sh.z1) continue;
      h = Math.max(h, sh.kind === "rollers" ? rollerHeight(sh, x, z) : bermHeight(sh, x, z));
    }
    return h;
  }

  near(x: number, z: number): boolean {
    const l = this.grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!l) return false;
    for (const sh of l) if (x >= sh.x0 && x <= sh.x1 && z >= sh.z0 && z <= sh.z1) return true;
    return false;
  }

  private buildMesh(): void {
    const pos: number[] = [],
      col: number[] = [],
      idx: number[] = [];
    const snow = new THREE.Color("#f4f8ff"),
      side = new THREE.Color("#e6edf7");
    const grid = (ni: number, nk: number, place: (i: number, k: number) => [number, number], shade: (i: number, k: number) => THREE.Color) => {
      const base = pos.length / 3;
      for (let i = 0; i <= ni; i++)
        for (let k = 0; k <= nk; k++) {
          const [x, z] = place(i, k);
          pos.push(x, this.hf.heightAt(x, z) + this.bump(x, z) + 0.02, z);
          const c = shade(i, k);
          col.push(c.r, c.g, c.b);
        }
      for (let i = 0; i < ni; i++)
        for (let k = 0; k < nk; k++) {
          const a = base + i * (nk + 1) + k,
            b = a + nk + 1;
          idx.push(a, a + 1, b, a + 1, b + 1, b);
        }
    };
    for (const sh of this.shapes) {
      if (sh.kind === "rollers") {
        const len = sh.n * sh.P,
          hw = sh.W / 2,
          NA = sh.n * 8,
          NL = 8;
        grid(
          NA,
          NL,
          (i, k) => {
            const d = (len * i) / NA,
              lat = -hw + (2 * hw * k) / NL;
            return [sh.x + sh.dx * d - sh.dz * lat, sh.z + sh.dz * d + sh.dx * lat];
          },
          (_i, k) => (k === 0 || k === NL ? side : snow),
        );
      } else {
        const n = sh.xs.length,
          NU = 10;
        grid(
          n - 1,
          NU,
          (i, k) => {
            const [ox, oz] = outward(sh.xs, sh.zs, i, sh.o);
            const u = U0 - 0.5 + ((U3 + 0.5 - (U0 - 0.5)) * k) / NU;
            return [sh.xs[i] + ox * u, sh.zs[i] + oz * u];
          },
          (_i, k) => (k >= NU - 3 ? side : snow),
        );
      }
    }
    if (!idx.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }));
    m.name = "slope-shapes";
    m.receiveShadow = true;
    m.castShadow = true;
    this.group.add(m);
  }
}

export function rollerHeight(r: Rollers, x: number, z: number): number {
  const rx = x - r.x,
    rz = z - r.z;
  const d = rx * r.dx + rz * r.dz;
  if (d <= 0 || d >= r.n * r.P) return 0;
  const lat = Math.abs(-rx * r.dz + rz * r.dx);
  const hw = r.W / 2;
  if (lat >= hw) return 0;
  const edge = smooth((hw - lat) / ROLLER_EDGE);
  // a long face up and a shorter one down, meeting at a crest with a kink in it: a smooth hump only bobs the skier,
  // the kink is what lifts a fast one off the snow, while a slow one just rolls over it
  const q = d % r.P;
  const up = r.P * ROLLER_UP;
  const prof = q < up ? Math.pow(q / up, 1.5) : Math.pow(1 - (q - up) / (r.P - up), 1.5);
  return r.H * prof * edge;
}

export function bermHeight(b: Berm, x: number, z: number): number {
  const xs = b.xs,
    zs = b.zs;
  let best = Infinity,
    side = 0,
    along = 0;
  for (let i = 1; i < xs.length; i++) {
    const ax = xs[i - 1],
      az = zs[i - 1],
      vx = xs[i] - ax,
      vz = zs[i] - az,
      l2 = vx * vx + vz * vz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2));
    const px = x - ax - vx * t,
      pz = z - az - vz * t;
    const d2 = px * px + pz * pz;
    if (d2 < best) {
      best = d2;
      // left normal of the segment is (−vz, vx)
      side = -px * vz + pz * vx;
      along = b.cum[i - 1] + t * Math.sqrt(l2);
    }
  }
  if (side * b.o <= 0) return 0;
  const u = Math.sqrt(best);
  if (u <= U0 || u >= U3) return 0;
  const L = b.cum[b.cum.length - 1];
  const env = smooth(along / BERM_FADE) * smooth((L - along) / BERM_FADE);
  if (env <= 0) return 0;
  const prof = u < U1 ? smooth((u - U0) / (U1 - U0)) : u < U2 ? 1 : 1 - smooth((u - U2) / (U3 - U2));
  return b.H * env * prof;
}

/** Unit vector from sample i of a berm's centreline toward the outside of the bend. */
function outward(xs: Float64Array, zs: Float64Array, i: number, o: number): [number, number] {
  const a = Math.max(0, i - 1),
    b = Math.min(xs.length - 1, i + 1);
  const tx = xs[b] - xs[a],
    tz = zs[b] - zs[a],
    tl = Math.hypot(tx, tz) || 1;
  return [(-tz / tl) * o, (tx / tl) * o];
}

function boxOf(pts: Pt[], pad: number): [number, number, number, number] {
  let x0 = Infinity,
    x1 = -Infinity,
    z0 = Infinity,
    z1 = -Infinity;
  for (const [x, z] of pts) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    z0 = Math.min(z0, z);
    z1 = Math.max(z1, z);
  }
  return [x0 - pad, x1 + pad, z0 - pad, z1 + pad];
}

const inBox = (b: readonly number[], x: number, z: number) => x >= b[0] && x <= b[1] && z >= b[2] && z <= b[3];

const key = (cx: number, cz: number) => (cx + 1000) * 4096 + (cz + 1000);
