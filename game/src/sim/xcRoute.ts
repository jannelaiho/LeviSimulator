/**
 * (xc) Routing the cross-country trails around the village: the OSM ski-trail lines run straight through houses,
 * car parks, roads and downhill pistes (they were drawn on a summer map). This keeps every trail corridor clear of
 * them, with 3–5 m to spare:
 *
 *  - buildings (footprint polygons), downhill pistes (centrelines 34 m wide, as the terrain shader draws them, and
 *    piste areas), snow park / sled runs and lift stations are HARD: the trail is pushed out around them
 *    (an elastic band: push points out, smooth the pushed stretch, resample, repeat).
 *  - roads (main / street / service; service roads with their rows of parking bays) may be CROSSED, once and nearly square on:
 *    a trail running along a road is pushed off to the side; a shallow or wandering crossing is not allowed.
 *  - whatever still can't be made clear (a gap narrower than the trail, a detour more than ~30 m off the original
 *    line, a bad crossing) is cut out: the trail ends there instead of going through something.
 *
 * Pure data, deterministic (the sim's xcNet builds it once per world). Footpaths / tracks are fine to share.
 * The audit (`audit`) is what the tests count: hard-obstacle hits and bad road crossings along a trail.
 */
import type { Pt, WorldFeatures } from "../types";

/** wanted clearance from the trail edge (m) while routing */
const CLEAR = 4;
/** minimum clearance the result must have (else the stretch is cut) */
export const MIN_CLEAR = 3;
/** a trail point may end up at most this far from where OSM drew it */
const MAX_SHIFT = 32;
/** downhill piste half width (world/surface.ts paints pistes 34 m wide) */
const PISTE_HW = 17;
/** lift station keep-out radius around the bottom / top point */
const STATION_R = 10;
/** road kinds a trail may cross but not follow */
const ROAD_KINDS = new Set(["main", "street", "service"]);
/** a road crossing must be at least this steep (sin of the angle between trail and road) */
const CROSS_SIN = 0.7;
const CELL = 32;
/** furthest any obstacle can matter (piste hw + wide trail hw + clearance + margin) */
const REACH = PISTE_HW + 3.4 + CLEAR + 4;

/** obstacle categories (audit buckets) */
export const OB = { building: 0, piste: 1, lift: 2, road: 3 } as const;
export const OB_NAMES = ["building", "piste", "lift", "road"];

interface Poly {
  cat: number;
  /** extra keep-out beyond the outline (a big building's yard / car park, as world/surface.ts paints it) */
  pad: number;
  pts: Float64Array;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}
interface Cap {
  cat: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  r: number;
  road: boolean;
  /** roads: half width of the driven surface (r also covers the parking bays) */
  core: number;
}

export interface Probe {
  /** push to apply (summed over the obstacles that are too close) */
  px: number;
  pz: number;
  /** worst (smallest) clearance from the trail edge to a hard obstacle, and its category / index */
  clr: number;
  cat: number;
  id: number;
}

export class Obstacles {
  readonly polys: Poly[] = [];
  readonly caps: Cap[] = [];
  private cells = new Map<number, number[]>(); // >= 0 poly index, < 0 -(cap index + 1)
  private dim = 0;
  private half = 0;

  constructor(f: WorldFeatures, half = 2700) {
    this.half = half;
    this.dim = Math.ceil((2 * half) / CELL);
    // buildings: the outline plus the yard the terrain shader paints round it (car parks / entrances: 7 m round
    // the big ones, 4.5 m round houses and cabins), so trails don't run across a car park either
    for (const b of f.buildings) if (b.points.length >= 3) this.addPoly(OB.building, b.points, b.kind === "house" || b.kind === "cabin" ? 1.5 : 4);
    for (const p of f.pistes) {
      if (p.type !== "downhill" && p.type !== "snow_park" && p.type !== "sled") continue;
      if (p.area) {
        if (p.points.length >= 3) this.addPoly(OB.piste, p.points);
        continue;
      }
      for (let i = 1; i < p.points.length; i++) this.addCap(OB.piste, p.points[i - 1], p.points[i], p.type === "sled" ? 4 : PISTE_HW, false);
    }
    for (const l of f.lifts) {
      if (l.points.length < 2) continue;
      for (const q of [l.points[0], l.points[l.points.length - 1]]) this.addCap(OB.lift, q, q, STATION_R, false);
    }
    for (const r of f.roads) {
      if (!ROAD_KINDS.has(r.kind)) continue;
      // service roads near the hubs are lined with parking bays (world/props.ts: cars at width / 2 + 2.7, 5 m deep)
      const r0 = r.width / 2 + (r.kind === "service" ? 6 : 0.5);
      for (let i = 1; i < r.points.length; i++) this.addCap(OB.road, r.points[i - 1], r.points[i], r0, true, r.width / 2 + 0.5);
    }
  }

  private ci(v: number): number {
    return Math.max(0, Math.min(this.dim - 1, Math.floor((v + this.half) / CELL)));
  }
  private insert(code: number, x0: number, z0: number, x1: number, z1: number): void {
    for (let cz = this.ci(z0 - REACH); cz <= this.ci(z1 + REACH); cz++)
      for (let cx = this.ci(x0 - REACH); cx <= this.ci(x1 + REACH); cx++) {
        const k = cz * this.dim + cx;
        let l = this.cells.get(k);
        if (!l) this.cells.set(k, (l = []));
        l.push(code);
      }
  }
  private addPoly(cat: number, pts: Pt[], pad = 0): void {
    const a = new Float64Array(pts.length * 2);
    let x0 = Infinity,
      z0 = Infinity,
      x1 = -Infinity,
      z1 = -Infinity;
    pts.forEach(([x, z], i) => {
      a[i * 2] = x;
      a[i * 2 + 1] = z;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    });
    if (x1 < -this.half || x0 > this.half || z1 < -this.half || z0 > this.half) return;
    this.polys.push({ cat, pad, pts: a, x0, z0, x1, z1 });
    this.insert(this.polys.length - 1, x0, z0, x1, z1);
  }
  private addCap(cat: number, a: Pt, b: Pt, r: number, road: boolean, core = r): void {
    const x0 = Math.min(a[0], b[0]) - r,
      x1 = Math.max(a[0], b[0]) + r,
      z0 = Math.min(a[1], b[1]) - r,
      z1 = Math.max(a[1], b[1]) + r;
    if (x1 < -this.half || x0 > this.half || z1 < -this.half || z0 > this.half) return;
    this.caps.push({ cat, ax: a[0], az: a[1], bx: b[0], bz: b[1], r, road, core });
    this.insert(-this.caps.length, x0, z0, x1, z1);
  }

  /** nearest point on polygon i's outline to (x, z) -> Q, returns the signed distance (negative inside) */
  private polySd(p: Poly, x: number, z: number): number {
    const a = p.pts,
      n = a.length / 2;
    let best = Infinity,
      inside = false;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = a[i * 2],
        zi = a[i * 2 + 1],
        xj = a[j * 2],
        zj = a[j * 2 + 1];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
      const ex = xi - xj,
        ez = zi - zj,
        l2 = ex * ex + ez * ez || 1;
      const t = Math.max(0, Math.min(1, ((x - xj) * ex + (z - zj) * ez) / l2));
      const qx = xj + ex * t,
        qz = zj + ez * t;
      const d = Math.hypot(x - qx, z - qz);
      if (d < best) {
        best = d;
        Q.x = qx;
        Q.z = qz;
      }
    }
    return inside ? -best : best;
  }
  /** capsule: distance from the centre segment -> Q = nearest point there */
  private capD(c: Cap, x: number, z: number): number {
    const ex = c.bx - c.ax,
      ez = c.bz - c.az,
      l2 = ex * ex + ez * ez;
    const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((x - c.ax) * ex + (z - c.az) * ez) / l2)) : 0;
    Q.x = c.ax + ex * t;
    Q.z = c.az + ez * t;
    return Math.hypot(x - Q.x, z - Q.z);
  }

  /**
   * Clearance of a trail point (centre x, z, half width hw, heading tx, tz) and the push that would give it `want`
   * metres from the trail edge to every hard obstacle, and to roads it is running along (|cos| > 0.6).
   */
  probe(x: number, z: number, hw: number, tx: number, tz: number, want: number, o: Probe): Probe {
    o.px = o.pz = 0;
    o.clr = Infinity;
    o.cat = -1;
    o.id = -1;
    const l = this.cells.get(this.ci(z) * this.dim + this.ci(x));
    if (!l) return o;
    const R = hw + want;
    for (const code of l) {
      let sd: number, nx: number, nz: number;
      if (code >= 0) {
        const p = this.polys[code];
        if (x < p.x0 - REACH || x > p.x1 + REACH || z < p.z0 - REACH || z > p.z1 + REACH) continue;
        sd = this.polySd(p, x, z);
        const d = Math.abs(sd) || 1e-6;
        nx = (x - Q.x) / d;
        nz = (z - Q.z) / d;
        if (sd < 0) (nx = -nx), (nz = -nz);
        if (Math.abs(sd) < 1e-6) (nx = tz), (nz = -tx);
        sd -= p.pad;
        const c = sd - hw;
        if (c < o.clr) (o.clr = c), (o.cat = p.cat), (o.id = code);
      } else {
        const c = this.caps[-code - 1];
        const d = this.capD(c, x, z);
        const ux = c.bx - c.ax,
          uz = c.bz - c.az,
          ul = Math.hypot(ux, uz);
        if (c.road) {
          // a road only pushes when the trail runs along it
          if (ul < 1e-6 || Math.abs((tx * ux + tz * uz) / ul) < 0.6) continue;
        }
        sd = d - c.r;
        if (d > 1e-3) (nx = (x - Q.x) / d), (nz = (z - Q.z) / d);
        else if (ul > 1e-6) {
          // on the centreline: off to the trail's right
          nx = -uz / ul;
          nz = ux / ul;
          if (nx * -tz + nz * tx < 0) (nx = -nx), (nz = -nz);
        } else (nx = tz), (nz = -tx);
        if (!c.road) {
          const cl = sd - hw;
          if (cl < o.clr) (o.clr = cl), (o.cat = c.cat), (o.id = code);
        }
      }
      if (sd < R) {
        o.px += nx * (R - sd);
        o.pz += nz * (R - sd);
      }
    }
    return o;
  }

  /** the road a point's corridor touches (centre within road hw + trail hw + MIN_CLEAR): cap index or -1, + side */
  roadAt(x: number, z: number, hw: number): { cap: number; side: number; ux: number; uz: number } {
    const R = ROAD;
    R.cap = -1;
    const l = this.cells.get(this.ci(z) * this.dim + this.ci(x));
    if (!l) return R;
    let best = Infinity;
    for (const code of l) {
      if (code >= 0) continue;
      const c = this.caps[-code - 1];
      if (!c.road) continue;
      const d = this.capD(c, x, z);
      if (d < c.r + hw + MIN_CLEAR && d - c.r < best) {
        best = d - c.r;
        const ux = c.bx - c.ax,
          uz = c.bz - c.az,
          ul = Math.hypot(ux, uz) || 1;
        R.cap = -code - 1;
        R.ux = ux / ul;
        R.uz = uz / ul;
        R.side = Math.sign(ux * (z - c.az) - uz * (x - c.ax)) || 1;
      }
    }
    return R;
  }

  /** distance from (x, z) to the nearest driven road surface (main / street / service), Infinity if none near */
  roadSurfaceD(x: number, z: number): number {
    const l = this.cells.get(this.ci(z) * this.dim + this.ci(x));
    let best = Infinity;
    if (!l) return best;
    for (const code of l) {
      if (code >= 0) continue;
      const c = this.caps[-code - 1];
      if (c.road) best = Math.min(best, this.capD(c, x, z) - c.core);
    }
    return best;
  }

  /** which side of road cap `i`'s line a point is on (+1 / -1) */
  sideOf(i: number, x: number, z: number): number {
    const c = this.caps[i];
    return Math.sign((c.bx - c.ax) * (z - c.az) - (c.bz - c.az) * (x - c.ax)) || 1;
  }

  /** is a round spot (radius r) clear of everything, roads included? */
  spotClear(x: number, z: number, r: number): boolean {
    const o = this.probe(x, z, r, 1, 0, 0, PR);
    if (o.clr < 0) return false;
    return this.roadAt(x, z, r).cap < 0;
  }
}
const Q = { x: 0, z: 0 };
const PR: Probe = { px: 0, pz: 0, clr: 0, cat: -1, id: -1 };
const ROAD = { cap: -1, side: 0, ux: 0, uz: 0 };

// ---------------------------------------------------------------- polyline helpers
function resample(xs: number[], zs: number[], step: number): { xs: number[]; zs: number[] } {
  const ox = [xs[0]],
    oz = [zs[0]];
  let carry = 0;
  for (let i = 1; i < xs.length; i++) {
    const ax = xs[i - 1],
      az = zs[i - 1],
      bx = xs[i],
      bz = zs[i];
    const l = Math.hypot(bx - ax, bz - az);
    if (l < 1e-6) continue;
    let d = step - carry;
    while (d < l) {
      ox.push(ax + ((bx - ax) * d) / l);
      oz.push(az + ((bz - az) * d) / l);
      d += step;
    }
    carry = l - (d - step);
  }
  const n = xs.length - 1;
  if (Math.hypot(xs[n] - ox[ox.length - 1], zs[n] - oz[oz.length - 1]) > 0.3 * step) {
    ox.push(xs[n]);
    oz.push(zs[n]);
  } else {
    ox[ox.length - 1] = xs[n];
    oz[oz.length - 1] = zs[n];
  }
  return { xs: ox, zs: oz };
}
function lengthOf(xs: number[], zs: number[]): number {
  let L = 0;
  for (let i = 1; i < xs.length; i++) L += Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
  return L;
}

export interface AuditResult {
  /** sample points (every ~1 m) too close to a hard obstacle, per category [building, piste, lift, road] */
  samples: number[];
  /** distinct obstacles hit, per category (roads: bad crossings / runs along a road) */
  hits: number[];
  /** per original point: bad? (for cutting) */
  bad: Uint8Array;
  /** good road crossings */
  crossings: number;
}

/**
 * Check a trail centreline: hard obstacles within `minClear` of the corridor edge (sampled every metre), and the
 * road contacts: each must be a single, nearly square crossing from one side to the other.
 */
export function audit(obs: Obstacles, xs: ArrayLike<number>, zs: ArrayLike<number>, hw: number, minClear = MIN_CLEAR): AuditResult {
  const n = xs.length;
  const res: AuditResult = { samples: [0, 0, 0, 0], hits: [0, 0, 0, 0], bad: new Uint8Array(n), crossings: 0 };
  const seen = new Set<number>();
  for (let i = 0; i < n - 1; i++) {
    const ax = xs[i],
      az = zs[i],
      bx = xs[i + 1],
      bz = zs[i + 1];
    const l = Math.hypot(bx - ax, bz - az);
    const tx = (bx - ax) / (l || 1),
      tz = (bz - az) / (l || 1);
    const k = Math.max(1, Math.ceil(l));
    for (let j = 0; j < k; j++) {
      const f = j / k;
      const o = obs.probe(ax + (bx - ax) * f, az + (bz - az) * f, hw, tx, tz, 0, PR);
      if (o.clr < minClear - 0.05) {
        res.samples[o.cat]++;
        res.bad[i] = res.bad[i + 1] = 1;
        const key = o.cat * 1e6 + o.id + 5e5;
        if (!seen.has(key)) {
          seen.add(key);
          res.hits[o.cat]++;
        }
      }
    }
  }
  // road contacts: runs of points whose corridor touches a road
  let i = 0;
  while (i < n) {
    const r0 = obs.roadAt(xs[i], zs[i], hw);
    if (r0.cap < 0) {
      i++;
      continue;
    }
    const cap = r0.cap;
    let j = i;
    let roads = 1;
    let last = cap;
    while (j + 1 < n) {
      const r = obs.roadAt(xs[j + 1], zs[j + 1], hw);
      if (r.cap < 0) break;
      if (r.cap !== last && Math.abs(r.cap - last) > 1) roads++; // consecutive cap indices = the same road
      last = r.cap;
      j++;
    }
    // entry / exit: the points just outside the run
    const a = Math.max(0, i - 1),
      b = Math.min(n - 1, j + 1);
    const sa = obs.sideOf(cap, xs[a], zs[a]),
      sb = obs.sideOf(last, xs[b], zs[b]);
    const dx = xs[b] - xs[a],
      dz = zs[b] - zs[a],
      dl = Math.hypot(dx, dz) || 1;
    const sin = Math.abs((dx * r0.uz - dz * r0.ux) / dl);
    const runLen = lengthOf(
      Array.from({ length: b - a + 1 }, (_, q) => xs[a + q]),
      Array.from({ length: b - a + 1 }, (_, q) => zs[a + q]),
    );
    const c = obs.caps[cap];
    const span = (2 * (c.r + hw + MIN_CLEAR)) / Math.max(CROSS_SIN, sin) + 10;
    const ok = a !== i && b !== j && sa !== sb && sin >= CROSS_SIN && runLen <= span && roads <= 2;
    if (ok) res.crossings++;
    else {
      res.hits[OB.road]++;
      res.samples[OB.road] += j - i + 1;
      for (let q = a; q <= b; q++) res.bad[q] = 1;
    }
    i = j + 1;
  }
  return res;
}

/**
 * Route one trail centreline (points every ~4 m) around the obstacles. Returns the clear pieces (possibly none),
 * each a list of points every `step` m.
 */
export function routeTrail(obs: Obstacles, pts: Pt[], hw: number, step = 4, minLen = 80): Pt[][] {
  let xs = pts.map((p) => p[0]),
    zs = pts.map((p) => p[1]);
  const x0 = xs.slice(),
    z0 = zs.slice();
  const L0 = lengthOf(x0, z0);
  const o: Probe = { px: 0, pz: 0, clr: 0, cat: -1, id: -1 };
  for (let it = 0; it < 48; it++) {
    const n = xs.length;
    const act = new Uint8Array(n);
    let moved = 0;
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1),
        b = Math.min(n - 1, i + 1);
      const tx = xs[b] - xs[a],
        tz = zs[b] - zs[a],
        tl = Math.hypot(tx, tz) || 1;
      obs.probe(xs[i], zs[i], hw, tx / tl, tz / tl, CLEAR, o);
      if (o.px || o.pz) {
        const pl = Math.hypot(o.px, o.pz),
          k = Math.min(pl, 3) / pl; // at most 3 m per pass: the band follows
        xs[i] += o.px * 0.7 * k;
        zs[i] += o.pz * 0.7 * k;
        moved++;
        for (let q = Math.max(0, i - 5); q <= Math.min(n - 1, i + 5); q++) act[q] = 1;
      }
    }
    if (!moved && it > 0) break;
    // smooth only the stretches being pushed (the rest keeps its OSM shape)
    for (let pass = 0; pass < 2; pass++)
      for (let i = 1; i < n - 1; i++) {
        if (!act[i]) continue;
        xs[i] += 0.3 * (xs[i - 1] + xs[i + 1] - 2 * xs[i]);
        zs[i] += 0.3 * (zs[i - 1] + zs[i + 1] - 2 * zs[i]);
      }
    if (it % 6 === 5) {
      const r = resample(xs, zs, step);
      xs = r.xs;
      zs = r.zs;
    }
  }
  const r = resample(xs, zs, step);
  xs = r.xs;
  zs = r.zs;
  // bad: too close to something, a bad road crossing, or pushed too far from the original line
  const bad = audit(obs, xs, zs, hw).bad;
  const n = xs.length,
    n0 = x0.length;
  const L = lengthOf(xs, zs) || 1;
  for (let i = 0, cum = 0; i < n; i++) {
    if (i) cum += Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
    const c = Math.round((cum / L) * (L0 / step));
    let dmin = Infinity;
    for (let q = Math.max(0, c - 40); q <= Math.min(n0 - 1, c + 40); q++) dmin = Math.min(dmin, Math.hypot(xs[i] - x0[q], zs[i] - z0[q]));
    if (dmin > MAX_SHIFT) bad[i] = 1;
  }
  let pieces = cutBad(xs, zs, bad, minLen);
  // the margins were dropped blind: re-check the pieces, cut again where needed
  for (let round = 0; round < 3; round++) {
    const next: Pt[][] = [];
    let changed = false;
    for (const p of pieces) {
      const px = p.map((q) => q[0]),
        pz = p.map((q) => q[1]);
      const a = audit(obs, px, pz, hw);
      if (a.hits.every((h) => h === 0)) next.push(p);
      else {
        changed = true;
        next.push(...cutBad(px, pz, a.bad, minLen));
      }
    }
    pieces = next;
    if (!changed) break;
  }
  return pieces;
}

/** split a polyline at its bad points (dropping one more point of margin each side); keep pieces >= minLen */
function cutBad(xs: number[], zs: number[], bad: Uint8Array, minLen: number): Pt[][] {
  const n = xs.length;
  const out: Pt[][] = [];
  let cur: Pt[] = [];
  const flush = () => {
    if (cur.length > 2) cur.pop();
    if (
      cur.length >= 2 &&
      lengthOf(
        cur.map((p) => p[0]),
        cur.map((p) => p[1]),
      ) >= minLen
    )
      out.push(cur);
    cur = [];
  };
  for (let i = 0; i < n; i++) {
    if (bad[i]) {
      flush();
      continue;
    }
    if (!cur.length && i > 0 && bad[i - 1]) continue;
    cur.push([xs[i], zs[i]]);
  }
  flush();
  return out;
}
