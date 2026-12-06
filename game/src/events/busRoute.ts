/**
 * (busfix) Routes for the tour bus happening (src/events/bus.ts), resolved once from the road data:
 *
 *   busDrive()   the coach's drive: in from the south along the main road (the Kittilä road), the stop in the
 *                village, then on round the roundabout and out of the village on a main road. Centreline points.
 *   walkRoute()  a passenger's walk from the stop to a door: shortest way along the walkable road network
 *                (main / street / path / service), kept to one edge of the road, then across to the door.
 *
 * Pure functions of the world features: every client gets the same routes. No dependency on places.ts (it calls
 * busDrive), so there is no import cycle.
 */
import type { Pt, RoadData, RoadKind } from "../types";

export interface Graph {
  x: number[];
  z: number[];
  /** per node: [neighbour, length, road width, …] */
  adj: number[][];
  /** undirected segments for attach(): a, b, width */
  seg: number[];
}

const keyOf = (x: number, z: number) => `${Math.round(x * 2)},${Math.round(z * 2)}`;

/**
 * Graph over the road polylines of the given kinds within `radius` of (cx, cz). Vertices shared between roads
 * (same 0.5 m cell, as src/npc/roads.ts) are junctions. `oneWayLoops`: closed roads (roundabouts) only run
 * anticlockwise on the map (right-hand traffic); `clockwise` turns that round, for a route that is traced
 * backwards from its end.
 */
export function roadGraph(roads: RoadData[], kinds: RoadKind[], cx: number, cz: number, radius: number, oneWayLoops: boolean, clockwise = false): Graph {
  const g: Graph = { x: [], z: [], adj: [], seg: [] };
  const ids = new Map<string, number>();
  const node = (x: number, z: number) => {
    const k = keyOf(x, z);
    let id = ids.get(k);
    if (id === undefined) {
      id = g.x.length;
      ids.set(k, id);
      g.x.push(x);
      g.z.push(z);
      g.adj.push([]);
    }
    return id;
  };
  for (const rd of roads) {
    if (!kinds.includes(rd.kind) || rd.points.length < 2) continue;
    if (!rd.points.some((p) => Math.hypot(p[0] - cx, p[1] - cz) < radius)) continue;
    const pts = rd.points;
    const n = pts.length;
    const loop = oneWayLoops && n > 3 && Math.hypot(pts[0][0] - pts[n - 1][0], pts[0][1] - pts[n - 1][1]) < 0.5;
    let fwd = true,
      back = true;
    if (loop) {
      // signed area with z pointing south: > 0 = clockwise on the map
      let area = 0;
      for (let i = 0; i < n - 1; i++) area += pts[i][0] * pts[i + 1][1] - pts[i + 1][0] * pts[i][1];
      fwd = area < 0 !== clockwise;
      back = !fwd;
    }
    for (let i = 0; i < n - 1; i++) {
      const a = node(pts[i][0], pts[i][1]),
        b = node(pts[i + 1][0], pts[i + 1][1]);
      if (a === b) continue;
      const len = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
      if (fwd) g.adj[a].push(b, len, rd.width);
      if (back) g.adj[b].push(a, len, rd.width);
      g.seg.push(a, b, rd.width);
    }
  }
  return g;
}

/** Node nearest (x, z), or -1 beyond `max` m. */
function nearestNode(g: Graph, x: number, z: number, max = 60): number {
  let best = -1,
    bd = max;
  for (let i = 0; i < g.x.length; i++) {
    const d = Math.hypot(g.x[i] - x, g.z[i] - z);
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}

/** Add a node at the point of the network nearest (x, z) (within `max` m), linked both ways to its segment's ends. -1 = none. */
export function attach(g: Graph, x: number, z: number, max = 45): number {
  let bd = max,
    ba = -1,
    bb = -1,
    bt = 0,
    bw = 6;
  for (let i = 0; i < g.seg.length; i += 3) {
    const a = g.seg[i],
      b = g.seg[i + 1];
    const ax = g.x[a],
      az = g.z[a],
      dx = g.x[b] - ax,
      dz = g.z[b] - az;
    const l2 = dx * dx + dz * dz;
    if (l2 < 1e-6) continue;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    const d = Math.hypot(ax + dx * t - x, az + dz * t - z);
    if (d < bd) {
      bd = d;
      ba = a;
      bb = b;
      bt = t;
      bw = g.seg[i + 2];
    }
  }
  if (ba < 0) return -1;
  if (bt < 0.02) return ba;
  if (bt > 0.98) return bb;
  const id = g.x.length;
  const px = g.x[ba] + (g.x[bb] - g.x[ba]) * bt,
    pz = g.z[ba] + (g.z[bb] - g.z[ba]) * bt;
  g.x.push(px);
  g.z.push(pz);
  g.adj.push([]);
  const la = Math.hypot(px - g.x[ba], pz - g.z[ba]),
    lb = Math.hypot(px - g.x[bb], pz - g.z[bb]);
  g.adj[id].push(ba, la, bw, bb, lb, bw);
  g.adj[ba].push(id, la, bw);
  g.adj[bb].push(id, lb, bw);
  g.seg.push(ba, id, bw, id, bb, bw);
  return id;
}

/** Dijkstra from `from`; `skip` nodes are not entered. Returns dist + prev (+ the width of the edge into each node). */
export function dijkstra(g: Graph, from: number, skip?: Set<number>): { dist: Float64Array; prev: Int32Array; wid: Float32Array } {
  const n = g.x.length;
  const dist = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const wid = new Float32Array(n).fill(6);
  const done = new Uint8Array(n);
  dist[from] = 0;
  // the graphs are a few hundred nodes: a plain scan for the minimum is fine (runs once per route at start-up)
  for (;;) {
    let u = -1,
      ud = Infinity;
    for (let i = 0; i < n; i++)
      if (!done[i] && dist[i] < ud) {
        ud = dist[i];
        u = i;
      }
    if (u < 0) break;
    done[u] = 1;
    const a = g.adj[u];
    for (let k = 0; k < a.length; k += 3) {
      const v = a[k];
      if (done[v] || skip?.has(v)) continue;
      const nd = ud + a[k + 1];
      if (nd < dist[v]) {
        dist[v] = nd;
        prev[v] = u;
        wid[v] = a[k + 2];
      }
    }
  }
  return { dist, prev, wid };
}

export function trace(g: Graph, r: { prev: Int32Array; wid: Float32Array }, to: number): { pts: Pt[]; wid: number[] } {
  const pts: Pt[] = [],
    wid: number[] = [];
  for (let u = to, guard = 0; u >= 0 && guard < 5000; u = r.prev[u], guard++) {
    pts.push([g.x[u], g.z[u]]);
    wid.push(r.wid[u]);
  }
  pts.reverse();
  wid.reverse();
  if (wid.length > 1) wid[0] = wid[1];
  return { pts, wid };
}

export interface BusDrive {
  /** centreline of the whole drive */
  pts: Pt[];
  /** road width at each point */
  wid: number[];
  /** the stop (a point on the centreline) */
  stop: Pt;
}

/**
 * The coach's drive. It comes from the Kittilä side: up the main road from the south-west, round the roundabouts
 * and into the village main road, where it stops at the point nearest the centre (where it always stopped) with
 * its door towards the village. Then it carries on north-east along the main road and out of the village.
 * (It used to come the other way, down from the north, and popped up 270 m short of the stop.)
 */
export function busDrive(roads: RoadData[], village: { x: number; z: number }): BusDrive {
  const road = (id: string) => roads.find((r) => r.id === id);
  // the village main road past the centre, north-east end first, with the road north out of the village before it
  const core: { pts: Pt[]; wid: number[] } = { pts: [], wid: [] };
  for (const id of ["r10743837", "r1015672969", "r50918622"]) {
    const r = road(id);
    if (!r) continue;
    let p = r.points;
    if (core.pts.length) {
      // join end to end whichever way round the data has it
      const e = core.pts[core.pts.length - 1];
      const d0 = Math.hypot(p[0][0] - e[0], p[0][1] - e[1]),
        d1 = Math.hypot(p[p.length - 1][0] - e[0], p[p.length - 1][1] - e[1]);
      if (Math.min(d0, d1) > 30) continue; // not connected: leave it out
      if (d1 < d0) p = p.slice().reverse();
      p = p.slice(1);
    } else if (id === "r10743837") {
      // its village end last
      const nx = road("r1015672969")?.points[0];
      if (nx && Math.hypot(p[0][0] - nx[0], p[0][1] - nx[1]) < Math.hypot(p[p.length - 1][0] - nx[0], p[p.length - 1][1] - nx[1])) p = p.slice().reverse();
    }
    for (const q of p) {
      core.pts.push(q);
      core.wid.push(r.width);
    }
  }
  if (core.pts.length < 2) {
    core.pts = [
      [village.x, village.z - 300],
      [village.x, village.z - 20],
    ];
    core.wid = [7.5, 7.5];
  }
  // the stop: the point of the village stretch nearest the centre (sampled every 4 m, as before)
  const v0 = road("r1015672969")?.points[0];
  let i0 = 1;
  if (v0) for (let i = 0; i < core.pts.length; i++) if (Math.hypot(core.pts[i][0] - v0[0], core.pts[i][1] - v0[1]) < 0.5) i0 = Math.max(1, i + 1);
  let stop: Pt = core.pts[core.pts.length - 1],
    sd = Infinity;
  for (let i = i0; i < core.pts.length; i++) {
    const a = core.pts[i - 1],
      b = core.pts[i];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let s = 0; s < L; s += 4) {
      const x = a[0] + ((b[0] - a[0]) * s) / L,
        z = a[1] + ((b[1] - a[1]) * s) / L;
      const d = Math.hypot(x - village.x, z - village.z);
      if (d < sd) {
        sd = d;
        stop = [x, z];
      }
    }
  }
  // the way in: main roads leading to the south-west end of that stretch (never along the stretch itself), from the
  // farthest point they come from. Traced from the village end, so roundabouts count the other way round.
  const end = core.pts[core.pts.length - 1];
  const g = roadGraph(roads, ["main"], end[0], end[1], 2600, true, true);
  const from = nearestNode(g, end[0], end[1], 25);
  let inn: { pts: Pt[]; wid: number[] } = { pts: [], wid: [] };
  if (from >= 0) {
    const skip = new Set<number>();
    for (const p of core.pts) {
      const n = nearestNode(g, p[0], p[1], 0.6);
      if (n >= 0 && n !== from) skip.add(n);
    }
    const r = dijkstra(g, from, skip);
    let best = -1,
      bd = 0;
    for (let i = 0; i < g.x.length; i++) {
      // far enough to arrive from out of sight, no further: the coach has a timetable
      if (!Number.isFinite(r.dist[i]) || r.dist[i] > 1500) continue;
      const d = Math.hypot(g.x[i] - stop[0], g.z[i] - stop[1]);
      if (d > bd) {
        bd = d;
        best = i;
      }
    }
    if (best >= 0) inn = trace(g, r, best);
  }
  // in (far end first) + the village stretch and the road north, driven the other way round
  const pts = [...inn.pts.slice(1).reverse(), ...core.pts.slice().reverse()];
  const wid = [...inn.wid.slice(1).reverse(), ...core.wid.slice().reverse()];
  return { pts, wid, stop };
}

export interface WalkRoute {
  /** the walking line itself (already on the road edge), from beside the coach door to the door */
  pts: Pt[];
  /** metres */
  length: number;
}

/**
 * The passengers' walks from the kerb at `from` (a point on the coach's road; `fwd` = the coach's heading there,
 * its door is on the right) to venue doors: for each destination the shortest way along the walkable network, on
 * the edge of the road the coach door opens onto (never down the middle), then across to `front` (a step outside
 * the door) and in. null = no way within `maxLen` m.
 */
export function walkRoutes(roads: RoadData[], from: Pt, fwd: Pt, dests: { front: Pt; door: Pt }[], maxLen = 420): (WalkRoute | null)[] {
  const g = roadGraph(roads, ["main", "street", "path", "service"], from[0], from[1], maxLen + 80, false);
  const a = attach(g, from[0], from[1], 12);
  if (a < 0) return dests.map(() => null);
  const ends = dests.map((d) => attach(g, d.front[0], d.front[1], 60));
  const r = dijkstra(g, a);
  return dests.map((d, i) =>
    ends[i] < 0 || !Number.isFinite(r.dist[ends[i]]) || r.dist[ends[i]] > maxLen ? null : edgeWalk(g, r, ends[i], from, fwd, d.front, d.door),
  );
}

function edgeWalk(g: Graph, r: { prev: Int32Array; wid: Float32Array }, b: number, from: Pt, fwd: Pt, front: Pt, door: Pt): WalkRoute {
  const { pts: mid, wid } = trace(g, r, b);
  // drop vertices closer than 1 m (junction clusters) so the offsets below stay sane
  const cl: Pt[] = [],
    cw: number[] = [];
  for (let i = 0; i < mid.length; i++) {
    if (cl.length && i < mid.length - 1 && Math.hypot(mid[i][0] - cl[cl.length - 1][0], mid[i][1] - cl[cl.length - 1][1]) < 1) continue;
    cl.push(mid[i]);
    cw.push(wid[i]);
  }
  const pts: Pt[] = [];
  if (cl.length >= 2) {
    // the door side of the coach's road: right of the coach = right of the walker if they set off the coach's way
    const d0x = cl[1][0] - cl[0][0],
      d0z = cl[1][1] - cl[0][1];
    const side = d0x * fwd[0] + d0z * fwd[1] >= 0 ? 1 : -1;
    for (let i = 0; i < cl.length; i++) {
      const p = cl[i],
        q0 = cl[Math.max(0, i - 1)],
        q1 = cl[Math.min(cl.length - 1, i + 1)];
      // unit directions of the segments either side, the mitre normal between them (right-hand = (-dz, dx))
      let ax = p[0] - q0[0],
        az = p[1] - q0[1],
        bx = q1[0] - p[0],
        bz = q1[1] - p[1];
      const al = Math.hypot(ax, az),
        bl = Math.hypot(bx, bz);
      if (al > 1e-6) {
        ax /= al;
        az /= al;
      }
      if (bl > 1e-6) {
        bx /= bl;
        bz /= bl;
      }
      // the ends have one neighbour only
      if (al <= 1e-6) {
        ax = bx;
        az = bz;
      }
      if (bl <= 1e-6) {
        bx = ax;
        bz = az;
      }
      let nx = -(az + bz),
        nz = ax + bx;
      const nl = Math.hypot(nx, nz);
      if (nl < 0.3) {
        // a hairpin: use the incoming segment's normal
        nx = -az;
        nz = ax;
      } else {
        nx /= nl;
        nz /= nl;
      }
      const cos = Math.max(0.6, nx * -az + nz * ax); // mitre length, capped
      const w = Math.min(cw[i], cw[Math.min(cw.length - 1, i + 1)]);
      const off = (Math.max(0.9, w / 2 - 0.45) * side) / cos;
      pts.push([p[0] + nx * off, p[1] + nz * off]);
    }
  } else pts.push([from[0] - fwd[1] * 3.3, from[1] + fwd[0] * 3.3]);
  pts.push(front, door);
  // tidy: no doubled points
  const outPts: Pt[] = [];
  for (const p of pts) if (!outPts.length || Math.hypot(p[0] - outPts[outPts.length - 1][0], p[1] - outPts[outPts.length - 1][1]) > 0.3) outPts.push(p);
  let length = 0;
  for (let i = 1; i < outPts.length; i++) length += Math.hypot(outPts[i][0] - outPts[i - 1][0], outPts[i][1] - outPts[i - 1][1]);
  return { pts: outPts, length };
}
