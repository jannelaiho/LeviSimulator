/**
 * The polttarit group's round of the village bars: where it stands at each bar and the way between them along the
 * walkable roads, so the whole group (not just the groom in front) stays out of buildings.
 *
 *   barWalk()     resolved once from the world: a clear spot near each bar door and a road path for each leg
 *   barMember()   where member i of the group is at a game time (0 = the groom, who leads)
 *
 * Pure functions of the world data, the happening and the clock: every client places the group in the same spot.
 */
import { type Walls, wallsOf } from "../npc/walls";
import type { Pt, World } from "../types";
import { attach, dijkstra, roadGraph, trace } from "./busRoute";
import { Path } from "./path";

/** members, the groom first */
export const BAR_GROUP = 7;
/** minutes standing at each bar */
const DWELL = 22;
/** walking pace, metres per game minute (a game minute is a real second): a brisk walk, just short of a jog */
const PACE = 2.4;
/** members walk in a file this far apart, alternating this far either side of the way */
const GAP = 1.3;
const LAT = 0.6;
/** radius of the ring the group stands in at a bar */
const RING = 1.8;
/** metres over which a member walks from the ring into the file (and back at the next bar) */
const EASE = 3;
/** a body's radius, with a little to spare */
const BODY = 0.45;
/** clear radius around a stop: the ring or the file easing out of it, plus a body */
const STOP_CLEAR = EASE + LAT + BODY;
/** clear half-width from a stop to its road: the file's side offset plus a body */
const WAY_CLEAR = LAT + BODY;
const TAIL = (BAR_GROUP - 1) * GAP;

export interface BarWalk {
  /** where the group stands at each bar, in route order */
  stops: Pt[];
  /** leg i: stops[i] to stops[(i + 1) % n] along the roads */
  legs: Path[];
  /** room for the file's side offsets along each leg, left and right (see roomOf) */
  left: Float32Array[];
  right: Float32Array[];
  /** minutes from arriving at stop i to arriving at the next one */
  legT: number[];
  /** minutes for the whole round */
  cycle: number;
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
export function barWalk(w: World, route: Pt[]): BarWalk {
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
  const legT: number[] = [];
  let cycle = 0;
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
    const t = DWELL + (leg.total + TAIL) / PACE;
    legT.push(t);
    cycle += t;
  }
  return { stops, legs, left, right, legT, cycle: cycle || 1 };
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

/** Member i's place in the file at distance s along leg `leg`: writes [x, z, dirX, dirZ] to out. */
function fileAt(B: BarWalk, leg: number, s: number, i: number, out: number[]): number[] {
  const w = wayAt(B.legs[leg], s);
  let lat = 0;
  if (i > 0) {
    const room = i % 2 ? B.right[leg] : B.left[leg];
    const f = Math.max(0, Math.min(room.length - 1, s));
    const k = Math.floor(f);
    const r = k + 1 < room.length ? room[k] + (room[k + 1] - room[k]) * (f - k) : room[k];
    lat = (i % 2 ? LAT : -LAT) * r;
  }
  out[0] = w[0] - w[3] * lat;
  out[1] = w[1] + w[2] * lat;
  out[2] = w[2];
  out[3] = w[3];
  return out;
}

const fa = [0, 0, 0, 0];

/**
 * Member i of the group at `t` minutes into its round, starting at stop `first`. Writes [x, z, dirX, dirZ, ringX,
 * ringZ]: dir is (0, 0) while the member stands in the ring round (ringX, ringZ), else the way it walks. Members
 * leave the ring in a straight line to their place in the file, walk the leg in file and fan out into the ring at
 * the next bar the same way.
 */
export function barMember(B: BarWalk, first: number, t: number, i: number, out: number[]): number[] {
  const n = B.stops.length;
  let u = t % B.cycle;
  if (u < 0) u += B.cycle;
  let leg = first % n;
  for (let k = 0; k < n && u >= B.legT[leg]; k++) {
    u -= B.legT[leg];
    leg = (leg + 1) % n;
  }
  const a = B.stops[leg],
    b = B.stops[(leg + 1) % n];
  const L = B.legs[leg].total;
  const s = (u - DWELL) * PACE - i * GAP;
  const ang = (i / BAR_GROUP) * Math.PI * 2;
  const rr = i === 0 ? 0 : RING;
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
  if (s >= ease && s <= L - ease) return fileAt(B, leg, s, i, out);
  // between the ring and the file: a straight line from the ring spot to the file place `ease` metres along, or back
  const out0 = s < ease;
  fileAt(B, leg, out0 ? ease : L - ease, i, fa);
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
