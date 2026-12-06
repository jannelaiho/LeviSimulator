/**
 * Groups doing the round of the village bars (the polttarit, the celebrity and the fans): where they stand at each
 * bar and the way between them along the walkable roads, so the whole group (not just the one in front) stays out of
 * buildings.
 *
 *   barWalk()     resolved once from the world: a clear spot near each bar door and a road path for each leg
 *   Troupe        a group's make-up: its members' places in the file and in the ring, and its pace (STAG, ENTOURAGE)
 *   barMember()   where member i of a group is at a game time (0 = the leader)
 *
 * Pure functions of the world data, the happening and the clock: every client places the group in the same spot.
 */
import { type Walls, wallsOf } from "../npc/walls";
import type { Pt, World } from "../types";
import { attach, dijkstra, roadGraph, trace } from "./busRoute";
import { Path } from "./path";

/** members walk alternating this far either side of the way */
const LAT = 0.6;
/** metres over which a member walks from the ring into the file (and back at the next bar) */
const EASE = 3;
/** a body's radius, with a little to spare */
const BODY = 0.45;
/** clear radius around a stop: the ring or the file easing out of it, plus a body. A troupe's ring fits inside. */
const STOP_CLEAR = EASE + LAT + BODY;
/** clear half-width from a stop to its road: the file's side offset plus a body */
const WAY_CLEAR = LAT + BODY;

/** A group's make-up and pace. Per member (0 = the leader): */
export interface Troupe {
  n: number;
  /** minutes standing at each bar */
  dwell: number;
  /** walking pace, metres per game minute (a game minute is a real second) */
  pace: number;
  /** metres behind the leader in the file */
  back: Float64Array;
  /** which side of the way in the file: -1, 0 (on it) or 1 */
  side: Int8Array;
  /** place in the ring the group stands in at a bar: angle and radius round the stop */
  ang: Float64Array;
  ring: Float64Array;
  /** the last member's distance behind the leader */
  tail: number;
}

function troupe(
  n: number,
  dwell: number,
  pace: number,
  back: (i: number) => number,
  side: (i: number) => number,
  ang: (i: number) => number,
  ring: (i: number) => number,
): Troupe {
  const t: Troupe = { n, dwell, pace, back: new Float64Array(n), side: new Int8Array(n), ang: new Float64Array(n), ring: new Float64Array(n), tail: 0 };
  for (let i = 0; i < n; i++) {
    t.back[i] = back(i);
    t.side[i] = side(i);
    t.ang[i] = ang(i);
    t.ring[i] = Math.min(ring(i), STOP_CLEAR - BODY);
    t.tail = Math.max(t.tail, t.back[i]);
  }
  return t;
}

/** The polttarit: the groom in front, six friends in a file 1.3 m apart; at a bar they stand round him. 22 minutes at
 * each bar, a brisk walk (2.4 m/s, just short of a jog) between them. */
export const STAG = troupe(
  7,
  22,
  2.4,
  (i) => i * 1.3,
  (i) => (i === 0 ? 0 : i % 2 ? 1 : -1),
  (i) => (i / 7) * Math.PI * 2,
  (i) => (i === 0 ? 0 : 1.8),
);

/** The celebrity and twelve fans: at a bar the fans crowd round in three rings; walking, they follow in pairs. A
 * sighting (54 minutes) is spent holding court at one bar, then heading off along the road towards the next one at
 * the polttarit's pace. */
export const ENTOURAGE = troupe(
  13,
  24,
  2.4,
  (i) => (i === 0 ? 0 : 1.6 + Math.floor((i - 1) / 2) * 1.1),
  (i) => (i === 0 ? 0 : (i - 1) % 2 ? 1 : -1),
  (i) => (i === 0 ? 0 : ((i - 1) / 12) * Math.PI * 2 + 0.3),
  (i) => (i === 0 ? 0 : 2 + ((i - 1) % 3) * 0.8),
);

export interface BarWalk {
  /** where the group stands at each bar, in route order */
  stops: Pt[];
  /** leg i: stops[i] to stops[(i + 1) % n] along the roads */
  legs: Path[];
  /** room for the file's side offsets along each leg, left and right (see roomOf) */
  left: Float32Array[];
  right: Float32Array[];
  /** per stop, the bar's door when a crowd can come out of it straight to the stop (else null) */
  doors: (Pt | null)[];
  /** the walls the round was checked against */
  walls: Walls;
}

/** Circle of radius r swept from a to b clear of every footprint? */
function clearWay(walls: Walls, a: Pt, b: Pt, r: number): boolean {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(1, Math.ceil(L / 0.5));
  for (let i = 0; i <= n; i++) if (walls.blockedWide(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n, r) >= 0) return false;
  return true;
}

/**
 * The round for the bar doors in `route` (points just outside each door). Each stop is the clear spot nearest its
 * door with a clear straight way to the road network; each leg runs from stop to road, along the walkable roads
 * (shortest way) and off the road to the next stop.
 */
export function barWalk(w: World, route: Pt[], doors: (Pt | null)[] = []): BarWalk {
  const walls = wallsOf(w);
  const roads = w.features.roads ?? [];
  let cx = 0,
    cz = 0;
  for (const p of route) {
    cx += p[0] / route.length;
    cz += p[1] / route.length;
  }
  let far = 0;
  for (const p of route) far = Math.max(far, Math.hypot(p[0] - cx, p[1] - cz));
  // roads a little past the farthest bar: enough for any sensible way between them, and Dijkstra stays quick
  const net = () => roadGraph(roads, ["main", "street", "path", "service"], cx, cz, far + 150, false);
  // the stops: probing a candidate adds a node to its road in this graph, so the legs get fresh graphs below
  const probe = net();
  const stops: Pt[] = [];
  const linked: boolean[] = [];
  for (const d of route) {
    let stop: Pt = d,
      ok = false;
    // nearest first: rings of candidate spots round the door front
    search: for (let r = 0; r <= 24; r += 1) {
      const k = r === 0 ? 1 : Math.max(8, Math.round(r * 4));
      for (let j = 0; j < k; j++) {
        const a = (j / k) * Math.PI * 2;
        const p: Pt = [d[0] + Math.cos(a) * r, d[1] + Math.sin(a) * r];
        if (walls.blockedWide(p[0], p[1], STOP_CLEAR) >= 0) continue;
        const n = attach(probe, p[0], p[1], 60);
        if (n < 0 || !clearWay(walls, p, [probe.x[n], probe.z[n]], WAY_CLEAR)) continue;
        stop = p;
        ok = true;
        break search;
      }
    }
    stops.push(stop);
    linked.push(ok);
  }
  const legs: Path[] = [];
  const left: Float32Array[] = [];
  const right: Float32Array[] = [];
  for (let i = 0; i < stops.length; i++) {
    const j = (i + 1) % stops.length;
    const pts: Pt[] = [stops[i]];
    if (linked[i] && linked[j] && i !== j) {
      const g = net();
      const n0 = g.x.length;
      const a = attach(g, stops[i][0], stops[i][1], 60),
        b = attach(g, stops[j][0], stops[j][1], 60);
      // both ends on the same stretch of road: attach() links each to the stretch's ends only, so link them directly
      // (else the way would run past the next stop to the stretch's end and back)
      const ea = g.adj[a],
        eb = g.adj[b];
      if (a >= n0 && b > a && ea[0] === eb[0] && ea[3] === eb[3]) {
        const l = Math.hypot(g.x[b] - g.x[a], g.z[b] - g.z[a]);
        ea.push(b, l, ea[2]);
        eb.push(a, l, eb[2]);
      }
      const r = dijkstra(g, a);
      if (Number.isFinite(r.dist[b])) for (const p of trace(g, r, b).pts) pts.push(p);
    }
    pts.push(stops[j]);
    // drop points closer than 0.5 m (junction clusters, a stop on its road)
    const tidy: Pt[] = [pts[0]];
    for (let k = 1; k < pts.length; k++) {
      const q = tidy[tidy.length - 1];
      if (Math.hypot(pts[k][0] - q[0], pts[k][1] - q[1]) > 0.5 || k === pts.length - 1) tidy.push(pts[k]);
    }
    const leg = new Path(tidy.length > 1 ? tidy : [stops[i], stops[j]]);
    legs.push(leg);
    const [l, r] = roomOf(walls, leg);
    left.push(l);
    right.push(r);
  }
  // a door counts if the way out of it to the stop is clear (past the first half metre, which is the doorway)
  const exits = stops.map((st, i) => {
    const d = doors[i];
    if (!d) return null;
    const L = Math.hypot(st[0] - d[0], st[1] - d[1]);
    if (L < 1 || L > 15) return null;
    const out: Pt = [d[0] + ((st[0] - d[0]) / L) * 0.5, d[1] + ((st[1] - d[1]) / L) * 0.5];
    return clearWay(walls, out, st, BODY) ? d : null;
  });
  return { stops, legs, left, right, doors: exits, walls };
}

/** A troupe coming out of a bar's door: the order they come out in and each one's way to its place in the ring. */
interface ExitPlan {
  /** per member: metres the first one out has walked when this one steps out */
  lead: Float32Array;
  /** per member: door to ring spot */
  way: Path[];
  /** minutes until the last one is in its place */
  time: number;
}
/** metres between one and the next coming out of a door */
const EXIT_GAP = 0.9;
/** how far a member on its way keeps from a spot someone already stands on (about a body's width) */
const SPOT_CLEAR = 0.9;
const plans = new WeakMap<BarWalk, Map<Troupe, (ExitPlan | null)[]>>();

/**
 * Plan troupe T coming out of stop k's door. The leader comes out first and goes to the stop; then the members
 * whose spots are farthest from the door, so nobody needs to pass a spot already taken. Each one goes straight to its
 * spot if it can, else round the outside of the ring (by one point beside its spot, or two), keeping SPOT_CLEAR from
 * every spot already taken and clear of walls. One steps out only once it will be in place after everyone before it,
 * so nobody still on the way passes a spot someone already stands on. null if some member has no such way.
 */
function planExit(B: BarWalk, T: Troupe, k: number): ExitPlan | null {
  const door = B.doors[k];
  if (!door) return null;
  const st = B.stops[k];
  const walls = B.walls;
  const sx = (i: number) => st[0] + Math.cos(T.ang[i]) * T.ring[i],
    sz = (i: number) => st[1] + Math.sin(T.ang[i]) * T.ring[i];
  const order = [...Array(T.n).keys()].sort((i, j) =>
    i === 0 ? -1 : j === 0 ? 1 : Math.hypot(sx(j) - door[0], sz(j) - door[1]) - Math.hypot(sx(i) - door[0], sz(i) - door[1]),
  );
  const lead = new Float32Array(T.n);
  let maxR = 0;
  for (let i = 0; i < T.n; i++) maxR = Math.max(maxR, T.ring[i]);
  const taken: Pt[] = [];
  const way: Path[] = new Array(T.n);
  // the way is clear: of walls past the doorway, and of every spot already taken
  const ok = (pts: Pt[]): boolean => {
    for (let s = 0; s + 1 < pts.length; s++) {
      const a = pts[s],
        b = pts[s + 1];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(1, Math.ceil(L / 0.1));
      for (let j = 0; j <= n; j++) {
        const x = a[0] + ((b[0] - a[0]) * j) / n,
          z = a[1] + ((b[1] - a[1]) * j) / n;
        // the doorway itself is in the wall: walls count from half a metre out
        if (Math.hypot(x - door[0], z - door[1]) > 0.5 && walls.blocked(x, z, BODY) >= 0) return false;
        for (const q of taken) if (Math.hypot(x - q[0], z - q[1]) < SPOT_CLEAR) return false;
      }
    }
    return true;
  };
  const len = (pts: Pt[]) => {
    let l = 0;
    for (let s = 1; s < pts.length; s++) l += Math.hypot(pts[s][0] - pts[s - 1][0], pts[s][1] - pts[s - 1][1]);
    return l;
  };
  // metres walked by the first one out when the last so far is in its place
  let done = 0;
  for (let r = 0; r < order.length; r++) {
    const i = order[r];
    const spot: Pt = [sx(i), sz(i)];
    let best: Pt[] | null = null;
    const consider = (pts: Pt[]) => {
      if ((!best || len(pts) < len(best)) && ok(pts)) best = pts;
    };
    consider([door, spot]);
    if (!best) {
      // round the outside of the ring: a point just outside it beside the spot, reached straight or by one more point
      const R = maxR + SPOT_CLEAR + 0.1;
      const side: Pt = [st[0] + Math.cos(T.ang[i]) * R, st[1] + Math.sin(T.ang[i]) * R];
      for (const r of [R, R + 0.8])
        for (let a = 0; a < 24; a++) {
          const w: Pt = [st[0] + Math.cos((a / 24) * Math.PI * 2) * r, st[1] + Math.sin((a / 24) * Math.PI * 2) * r];
          consider([door, w, spot]);
          consider([door, w, side, spot]);
        }
    }
    if (!best) return null;
    way[i] = new Path(best);
    taken.push(spot);
    // out after the one before, and in place after everyone before it: then nobody walking passes a spot taken
    lead[i] = Math.max(r ? lead[order[r - 1]] + EXIT_GAP : 0, done + 0.1 - way[i].total);
    done = lead[i] + way[i].total;
  }
  return { lead, way, time: done / T.pace };
}

/**
 * Plan troupe T coming out of every bar on round B. Planning is slow (hundreds of candidate ways per bar): do it at
 * load. Until it is done, nobody comes out of a door (exitTime is -1).
 */
export function planExits(B: BarWalk, T: Troupe): void {
  let m = plans.get(B);
  if (!m) plans.set(B, (m = new Map()));
  if (m.has(T)) return;
  const l: (ExitPlan | null)[] = [];
  for (let k = 0; k < B.stops.length; k++) l[k] = planExit(B, T, k);
  m.set(T, l);
}

function exitPlan(B: BarWalk, T: Troupe, k: number): ExitPlan | null {
  return plans.get(B)?.get(T)?.[k] ?? null;
}

/**
 * Minutes troupe T needs to come out of stop k's door into its ring; -1 if it cannot (no door, no clear way, or not
 * planned by planExits).
 */
export function exitTime(B: BarWalk, T: Troupe, k: number): number {
  return exitPlan(B, T, k)?.time ?? -1;
}

/**
 * Member i of troupe T coming out of stop k's door, `t` minutes after the first one stepped out (see planExit).
 * Writes [x, z, dirX, dirZ]; returns 0 while still inside, 1 on its way, 2 once in its place in the ring.
 */
export function barExit(B: BarWalk, T: Troupe, k: number, i: number, t: number, out: number[]): number {
  const plan = exitPlan(B, T, k);
  if (!plan) return 2;
  const d = t * T.pace - plan.lead[i];
  if (d < 0) return 0;
  const way = plan.way[i];
  way.at(d, out);
  if (d >= way.total) {
    out[2] = out[3] = 0;
    return 2;
  }
  return 1;
}

/** Minutes a troupe spends on leg i: standing at its start until the last member has walked to its end. */
const legTime = (B: BarWalk, T: Troupe, i: number) => T.dwell + (B.legs[i].total + T.tail) / T.pace;

/** Minutes for a troupe's whole round. */
export function roundTime(B: BarWalk, T: Troupe): number {
  let t = 0;
  for (let i = 0; i < B.legs.length; i++) t += legTime(B, T, i);
  return t || 1;
}

const tmp = [0, 0, 0, 0];
const tmp2 = [0, 0, 0, 0];
/** half the chord the file's heading is taken over: the heading (and the side offsets) turn smoothly at corners */
const CHORD = 1.5;

/** Way point and heading at distance s along a leg: [x, z, dirX, dirZ] in tmp. */
function wayAt(path: Path, s: number): number[] {
  path.at(s + CHORD, tmp2);
  const x1 = tmp2[0],
    z1 = tmp2[1];
  path.at(s - CHORD, tmp2);
  const dx = x1 - tmp2[0],
    dz = z1 - tmp2[1],
    dl = Math.sqrt(dx * dx + dz * dz);
  path.at(s, tmp);
  if (dl > 0.2) {
    tmp[2] = dx / dl;
    tmp[3] = dz / dl;
  }
  return tmp;
}

/**
 * Room for the side offsets along a leg, one value a metre on each side (0 = walk on the way itself, 1 = the full
 * offset): 0 within 2 m of anywhere a member at the full offset would touch a wall, so the file narrows where the
 * way squeezes between buildings, smoothly.
 */
function roomOf(walls: Walls, path: Path): [Float32Array, Float32Array] {
  const n = Math.ceil(path.total) + 1;
  const ok = [new Uint8Array(n), new Uint8Array(n)];
  for (let k = 0; k < n; k++) {
    const w = wayAt(path, Math.min(k, path.total));
    for (let side = 0; side < 2; side++) {
      const lat = side ? LAT : -LAT;
      ok[side][k] = walls.blocked(w[0] - w[3] * lat, w[1] + w[2] * lat, BODY) < 0 ? 1 : 0;
    }
  }
  const room: [Float32Array, Float32Array] = [new Float32Array(n), new Float32Array(n)];
  for (let side = 0; side < 2; side++)
    for (let k = 0; k < n; k++) {
      let v = 1;
      for (let d = -2; d <= 2; d++) if (!ok[side][Math.max(0, Math.min(n - 1, k + d))]) v = 0;
      room[side][k] = v;
    }
  return room;
}

/** A member on `side` of the way at distance s along leg `leg`: writes [x, z, dirX, dirZ] to out. */
function fileAt(B: BarWalk, leg: number, s: number, side: number, out: number[]): number[] {
  const w = wayAt(B.legs[leg], s);
  let lat = 0;
  if (side !== 0) {
    const room = side > 0 ? B.right[leg] : B.left[leg];
    const f = Math.max(0, Math.min(room.length - 1, s));
    const k = Math.floor(f);
    const r = k + 1 < room.length ? room[k] + (room[k + 1] - room[k]) * (f - k) : room[k];
    lat = side * LAT * r;
  }
  out[0] = w[0] - w[3] * lat;
  out[1] = w[1] + w[2] * lat;
  out[2] = w[2];
  out[3] = w[3];
  return out;
}

const fa = [0, 0, 0, 0];

/**
 * Member i of troupe T at `t` minutes into its round, starting at stop `first`. Writes [x, z, dirX, dirZ, ringX,
 * ringZ]: dir is (0, 0) while the member stands in the ring round (ringX, ringZ), else the way it walks. Members
 * leave the ring in a straight line to their place in the file, walk the leg in file and fan out into the ring at
 * the next bar the same way.
 */
export function barMember(B: BarWalk, T: Troupe, first: number, t: number, i: number, out: number[]): number[] {
  const n = B.stops.length;
  const cycle = roundTime(B, T);
  let u = t % cycle;
  if (u < 0) u += cycle;
  let leg = first % n;
  for (let k = 0; k < n; k++) {
    const lt = legTime(B, T, leg);
    if (u < lt) break;
    u -= lt;
    leg = (leg + 1) % n;
  }
  const a = B.stops[leg],
    b = B.stops[(leg + 1) % n];
  const L = B.legs[leg].total;
  const s = (u - T.dwell) * T.pace - T.back[i];
  const ang = T.ang[i];
  const rr = T.ring[i];
  const end = s >= L;
  const ring = end || (s > 0 && s > L - s) ? b : a;
  out[4] = ring[0];
  out[5] = ring[1];
  const rx = ring[0] + Math.cos(ang) * rr,
    rz = ring[1] + Math.sin(ang) * rr;
  if (s <= 0 || end) {
    out[0] = rx;
    out[1] = rz;
    out[2] = out[3] = 0;
    return out;
  }
  const ease = Math.min(EASE, L / 2);
  if (s >= ease && s <= L - ease) return fileAt(B, leg, s, T.side[i], out);
  // between the ring and the file: a straight line from the ring spot to the file place `ease` metres along, or back
  const out0 = s < ease;
  fileAt(B, leg, out0 ? ease : L - ease, T.side[i], fa);
  const k = out0 ? s / ease : (L - s) / ease;
  out[0] = rx + (fa[0] - rx) * k;
  out[1] = rz + (fa[1] - rz) * k;
  let dx = out0 ? fa[0] - rx : rx - fa[0],
    dz = out0 ? fa[1] - rz : rz - fa[1];
  const dl = Math.sqrt(dx * dx + dz * dz);
  if (dl > 0.1) {
    dx /= dl;
    dz /= dl;
  } else {
    dx = fa[2];
    dz = fa[3];
  }
  out[2] = dx;
  out[3] = dz;
  return out;
}

/** The first stop of a happening's round (seeded, as the straight-line round before it). */
export function barFirst(B: BarWalk, seed: number): number {
  return Math.floor(seed * B.stops.length) % B.stops.length;
}
