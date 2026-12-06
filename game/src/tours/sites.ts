/**
 * (tours) Where the day trips happen: one "safari base" in the clearing west of Sirkka (end of the lane, ~1 km from
 * the village square), with the kennels, the reindeer paddock + kota and the snowmobile shed, and the trails that
 * start there. Pure data, deterministic (same world -> same places on every client), no three.js.
 *
 *   husky loop     closed forest loop south of the base (inside the snowmobile loop: the trails never cross)
 *   sleigh loop    short closed loop round the paddock and through the edge of the woods
 *   safari loop    closed snowmobile route: out round the base, down the west side, along the foot of the hill to
 *                  the lean-to (laavu) on the shore meadow of Immeljärvi, back up the east side
 *   aurora route   open: base -> the same shore meadow (the lake gives an open sky to the north and east)
 *
 * The control points were picked on the map (open / thin forest, gentle ground, clear of streets, yards and the
 * lake); the splines are then pushed off anything solid with the XC router's obstacle field (sim/xcRoute.ts), and
 * auditTourSites() is what the tests count.
 */
import type { Pt, WorldFeatures } from "../types";
import { Obstacles, type Probe } from "../sim/xcRoute";
import { lakeAt } from "../sim/iceField";
import { makePath, pathAt, pathNear, resample, spline, STEP, type PathHit, type PathPt, type TPath } from "./path";

export interface Spot {
  x: number;
  z: number;
  /** facing (sim yaw: forward = (-sin, -cos)) */
  yaw: number;
}

export interface TourSites {
  /** centre of the base clearing */
  base: Pt;
  /** where the transfer drops you / the welcome sign stands */
  entrance: Spot;
  husky: {
    loop: TPath;
    /** kennel yard centre (dogs on stake-out lines, kennels, the musher's hut) */
    yard: Spot;
    /** half width of the trail corridor (trees are cleared to this + a little) */
    hw: number;
  };
  reindeer: {
    loop: TPath;
    paddock: Spot;
    /** the kota (fire hut): hot juice */
    kota: Spot;
    /** the feeding fence */
    feed: Spot;
    hw: number;
  };
  safari: {
    loop: TPath;
    shed: Spot;
    /** the lean-to and its fire; stopS = where the convoy parks (distance along the loop) */
    laavu: Spot;
    fire: Pt;
    stopS: number;
    hw: number;
  };
  aurora: {
    /** the sled's way out (open path, base -> shore meadow) */
    route: TPath;
    /** where you stand and wait for the sky */
    spot: Spot;
    /** where the minibus lets you out */
    drop: Pt;
    /** where the trip leaves from at the base */
    start: Spot;
  };
  /** lantern posts (real light sources: src/tours/lights.ts) */
  lamps: Pt[];
  /** circles trees / forest dressing must keep clear of: [x, z, r, ...] */
  clear: number[];
}

/** the world's invisible wall is at size / 2 - 25; keep trails well inside */
const EDGE = 2645;

const yawTo = (fromX: number, fromZ: number, toX: number, toZ: number): number => Math.atan2(-(toX - fromX), -(toZ - fromZ));

// ---- control points (x east, z south). See the header for how they were chosen.
const BASE: Pt = [-2505, -1612];
const HUSKY: Pt[] = [
  [-2533, -1572],
  [-2545, -1552],
  [-2562, -1540],
  [-2574, -1522],
  [-2560, -1502],
  [-2572, -1480],
  [-2596, -1466],
  [-2604, -1440],
  [-2590, -1416],
  [-2596, -1390],
  [-2580, -1362],
  [-2552, -1338],
  [-2520, -1334],
  [-2496, -1350],
  [-2490, -1380],
  [-2506, -1404],
  [-2498, -1432],
  [-2480, -1452],
  [-2488, -1480],
  [-2506, -1500],
  [-2498, -1526],
  [-2484, -1548],
  [-2492, -1572],
  [-2506, -1590],
  [-2522, -1589],
];
const SLEIGH: Pt[] = [
  [-2538, -1622],
  [-2566, -1640],
  [-2594, -1630],
  [-2604, -1600],
  [-2586, -1578],
  [-2556, -1586],
  [-2536, -1602],
];
const SAFARI: Pt[] = [
  [-2470, -1650],
  [-2512, -1676],
  [-2570, -1676],
  [-2618, -1644],
  [-2636, -1584],
  [-2634, -1512],
  [-2624, -1442],
  [-2606, -1374],
  [-2574, -1318],
  [-2522, -1286],
  [-2468, -1272],
  [-2426, -1252],
  [-2394, -1255],
  [-2386, -1284],
  [-2410, -1318],
  [-2440, -1366],
  [-2456, -1430],
  [-2459, -1500],
  [-2456, -1570],
  [-2458, -1622],
];
/** index of the SAFARI control point where the convoy stops for the break */
const SAFARI_STOP = 12;
const AURORA: Pt[] = [
  [-2452, -1628],
  [-2456, -1570],
  [-2459, -1500],
  [-2456, -1430],
  [-2440, -1366],
  [-2410, -1318],
  [-2390, -1284],
  [-2386, -1262],
];

const PR: Probe = { px: 0, pz: 0, clr: 0, cat: -1, id: -1 };

/** Spline through the control points, pushed off buildings / lift stations / pistes (and off roads it would run along). */
function route(obs: Obstacles, ctrl: Pt[], closed: boolean, hw: number): TPath {
  let pts = resample(spline(ctrl, closed, STEP), closed, STEP);
  for (let it = 0; it < 30; it++) {
    const n = pts.length;
    let moved = 0;
    const act = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const a = closed ? (i - 1 + n) % n : Math.max(0, i - 1),
        b = closed ? (i + 1) % n : Math.min(n - 1, i + 1);
      const tx = pts[b][0] - pts[a][0],
        tz = pts[b][1] - pts[a][1],
        tl = Math.hypot(tx, tz) || 1;
      obs.probe(pts[i][0], pts[i][1], hw, tx / tl, tz / tl, 4, PR);
      if (PR.px || PR.pz) {
        const pl = Math.hypot(PR.px, PR.pz),
          k = Math.min(pl, 2) / pl;
        pts[i][0] += PR.px * 0.7 * k;
        pts[i][1] += PR.pz * 0.7 * k;
        moved++;
        for (let q = -6; q <= 6; q++) {
          const j = closed ? (i + q + n) % n : i + q;
          if (j >= 0 && j < n) act[j] = 1;
        }
      }
    }
    if (!moved) break;
    for (let pass = 0; pass < 2; pass++)
      for (let i = 0; i < n; i++) {
        if (!act[i] || (!closed && (i === 0 || i === n - 1))) continue;
        const a = pts[(i - 1 + n) % n],
          b = pts[(i + 1) % n];
        pts[i][0] += 0.3 * (a[0] + b[0] - 2 * pts[i][0]);
        pts[i][1] += 0.3 * (a[1] + b[1] - 2 * pts[i][1]);
      }
    if (it % 5 === 4) pts = resample(pts, closed, STEP);
  }
  return makePath(resample(pts, closed, STEP), closed);
}

let cache: { f: WorldFeatures; sites: TourSites } | null = null;

export function tourSites(f: WorldFeatures): TourSites {
  if (cache && cache.f === f) return cache.sites;
  const obs = new Obstacles(f);
  const husky = route(obs, HUSKY, true, 1.4);
  const sleigh = route(obs, SLEIGH, true, 1.4);
  const safari = route(obs, SAFARI, true, 1.8);
  const aurora = route(obs, AURORA, false, 1.8);
  const H: PathHit = { s: 0, d: 0, u: 0 };
  const stop = SAFARI[SAFARI_STOP];
  const stopS = pathNear(safari, stop[0], stop[1], H).s;
  const P: PathPt = { x: 0, z: 0, tx: 1, tz: 0 };

  // kennel yard: north of the loop's top bend, between the trail and the middle of the base; the sled waits on the start line
  pathAt(husky, 0, P);
  const yard: Spot = { x: -2503, z: -1603, yaw: yawTo(0, 0, P.tx, P.tz) };
  pathAt(sleigh, 0, P);
  const paddock: Spot = { x: -2566, z: -1608, yaw: 0 };
  const kota: Spot = { x: -2520, z: -1634, yaw: yawTo(-2520, -1634, -2532, -1622) };
  const feed: Spot = { x: -2549, z: -1611, yaw: yawTo(-2549, -1611, -2566, -1608) };
  const shed: Spot = { x: -2458, z: -1657, yaw: yawTo(-2458, -1657, -2470, -1650) };
  // lean-to on the shore meadow (the flattest patch there): the fire and the open side towards the lake and the fell (east)
  const fire: Pt = [-2369, -1262];
  const laavu: Spot = { x: fire[0], z: fire[1], yaw: -Math.PI / 2 };
  // the aurora watchers stand north-west of it, facing north across the meadow
  const spot: Spot = { x: -2379, z: -1243, yaw: 0 };
  const entrance: Spot = { x: -2446, z: -1606, yaw: yawTo(-2446, -1606, BASE[0], BASE[1]) };
  const start: Spot = { x: AURORA[0][0] + 3, z: AURORA[0][1] + 6, yaw: yawTo(0, 0, 0, 1) };

  // ---- keep-clear circles for the forest: trail corridors + the yards
  const clear: number[] = [];
  const along = (p: TPath, r: number) => {
    for (let s = 0; s < p.len; s += 2.5) {
      pathAt(p, s, P);
      clear.push(P.x, P.z, r);
    }
  };
  along(husky, 4.2);
  along(sleigh, 3.8);
  along(safari, 5.2);
  along(aurora, 5.2);
  clear.push(yard.x, yard.z, 12, paddock.x, paddock.z, 17, kota.x, kota.z, 8, feed.x, feed.z, 6, shed.x, shed.z, 11, shed.x - 8, shed.z + 12, 10);
  clear.push(fire[0], fire[1], 11, spot.x, spot.z, 9, entrance.x, entrance.z, 8, start.x, start.z, 7, BASE[0], BASE[1], 14);

  const lamps: Pt[] = [
    [entrance.x + 2.5, entrance.z + 3],
    [yard.x - 4, yard.z + 6],
    [-2534.5, -1618.5],
    [kota.x - Math.sin(kota.yaw) * 3.6 + 1.8, kota.z - Math.cos(kota.yaw) * 3.6 + 1.2],
    [shed.x - 7, shed.z + 2.5],
  ];
  for (const l of lamps) clear.push(l[0], l[1], 2.5);
  const sites: TourSites = {
    base: BASE,
    entrance,
    husky: { loop: husky, yard, hw: 1.9 },
    reindeer: { loop: sleigh, paddock, kota, feed, hw: 1.7 },
    safari: { loop: safari, shed, laavu, fire, stopS, hw: 2.4 },
    aurora: { route: aurora, spot, drop: [-2372, -1276], start },
    lamps,
    clear,
  };
  cache = { f, sites };
  grid = null;
  return sites;
}

/**
 * True when (x, z) + r lies inside a tour corridor / yard (forest dressing keeps logs, saplings and huts out).
 * False until tourSites() has been built for the world.
 */
let grid: Map<number, number[]> | null = null;
const CELL = 16;
const gkey = (cx: number, cz: number): number => (cx + 512) * 1024 + (cz + 512);
export function tourKeepClear(x: number, z: number, r = 0): boolean {
  if (!cache) return false;
  if (!grid) {
    grid = new Map();
    const c = cache.sites.clear;
    for (let i = 0; i < c.length; i += 3) {
      const rr = c[i + 2];
      for (let cx = Math.floor((c[i] - rr) / CELL); cx <= Math.floor((c[i] + rr) / CELL); cx++)
        for (let cz = Math.floor((c[i + 1] - rr) / CELL); cz <= Math.floor((c[i + 1] + rr) / CELL); cz++) {
          const k = gkey(cx, cz);
          let a = grid.get(k);
          if (!a) grid.set(k, (a = []));
          a.push(c[i], c[i + 1], rr);
        }
    }
  }
  const a = grid.get(gkey(Math.floor(x / CELL), Math.floor(z / CELL)));
  if (!a) return false;
  for (let i = 0; i < a.length; i += 3) {
    const d = a[i + 2] + r;
    if ((x - a[i]) ** 2 + (z - a[i + 1]) ** 2 < d * d) return true;
  }
  return false;
}

// ---------------------------------------------------------------- audit (tests)

export interface TourAudit {
  name: string;
  len: number;
  /** stations inside a building footprint (+ margin) / on a lift station / on a downhill piste */
  solid: number;
  /** stations on lake ice */
  lake: number;
  /** stations running along (not crossing) a street / service road */
  road: number;
  /** stations outside the playable area */
  edge: number;
  /** steepest gradient along the path (rise / run over 6 m) */
  maxGrade: number;
  /** tightest turn radius (m) */
  minRadius: number;
}

export function auditTourSites(f: WorldFeatures, heightAt: (x: number, z: number) => number): TourAudit[] {
  const t = tourSites(f);
  const obs = new Obstacles(f);
  const P: PathPt = { x: 0, z: 0, tx: 1, tz: 0 },
    Q: PathPt = { x: 0, z: 0, tx: 1, tz: 0 };
  const one = (name: string, p: TPath, hw: number): TourAudit => {
    const a: TourAudit = { name, len: p.len, solid: 0, lake: 0, road: 0, edge: 0, maxGrade: 0, minRadius: Infinity };
    for (let s = 0; s < p.len; s += 1) {
      pathAt(p, s, P);
      obs.probe(P.x, P.z, hw, P.tx, P.tz, 0, PR);
      if (PR.clr < 0) a.solid++;
      const r = obs.roadAt(P.x, P.z, hw);
      if (r.cap >= 0 && Math.abs(r.ux * P.tx + r.uz * P.tz) > 0.75) a.road++;
      if (lakeAt(f, P.x, P.z)) a.lake++;
      if (Math.abs(P.x) > EDGE || Math.abs(P.z) > EDGE) a.edge++;
      pathAt(p, s + 6, Q);
      if (p.closed || s + 6 < p.len) {
        a.maxGrade = Math.max(a.maxGrade, Math.abs(heightAt(Q.x, Q.z) - heightAt(P.x, P.z)) / 6);
        const sin = Math.abs(P.tx * Q.tz - P.tz * Q.tx);
        if (sin > 1e-4) a.minRadius = Math.min(a.minRadius, 6 / Math.asin(Math.min(1, sin)));
      }
    }
    return a;
  };
  return [
    one("husky", t.husky.loop, t.husky.hw),
    one("sleigh", t.reindeer.loop, t.reindeer.hw),
    one("safari", t.safari.loop, t.safari.hw),
    one("aurora", t.aurora.route, t.safari.hw),
  ];
}
