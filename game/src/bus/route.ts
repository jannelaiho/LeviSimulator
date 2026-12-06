/**
 * The village ski bus line ("Skibussi 1"): route and timetable, pure functions of the road data and the real bus
 * stops (OpenStreetMap, world features busStops). Every client builds the same line, and the timetable is a function
 * of the shared clock (src/bus/line.ts), so the coaches are in the same place for everyone.
 *
 * The route is the list PLAN below: points on named roads, in driving order, joined by the shortest way along the
 * main roads and streets. At a point marked `turn` the coach turns round (the end of a branch of the line). It
 * drives on the right-hand lane and stops at every real stop it passes with the stop on its door side (right),
 * DWELL s each. Most stops are pairs, one per direction, so the branches are driven out and back.
 *
 * No three.js; tests run it in Node.
 */
import type { Pt, RoadData } from "../types";

export interface BusStop {
  name: string;
  /** distance along the lane path of the coach origin while it stands there */
  s: number;
  /** the waiting spot (the stop sign, or the shelter bench), for the "Get on" reach */
  wx: number;
  wz: number;
}

export interface BusLineRoute {
  /** the lane line the coach origin follows (closed: the last point is the first) */
  pts: Pt[];
  cum: number[];
  total: number;
  stops: BusStop[];
  /** timetable: sample i at s = i * DS: time of passing (cycle seconds) and speed */
  T: number[];
  V: number[];
  /** seconds per cycle */
  cycle: number;
  /** per stop: [arrive, depart] cycle seconds */
  times: [number, number][];
}

/** A stop the line may serve: where it is (the OSM node) and where people wait for it. */
export interface StopSpot {
  name: string;
  x: number;
  z: number;
  /** unit normal from the road to the side the stop is on (src/world/busStopKerb.ts) */
  nx: number;
  nz: number;
  wx: number;
  wz: number;
}

export const DS = 2;
export const DWELL = 12;
/** door centre ahead of the coach origin (src/drive/vehicleLook.ts busShape, as src/events/bus.ts) */
export const DOOR_Z = 5.15;
export const AXLE_F = 3.9;
export const AXLE_R = 3.4;
/** a stop further than this from the lane (m) is not on the line (hotel drives the coach does not enter) */
const STOP_REACH = 26;

interface Via {
  /** the road the point is on (stable OSM-based road id) */
  road: string;
  x: number;
  z: number;
  turn?: true;
}

/**
 * The line in driving order, a cycle. It starts after the turn at the Zero Point terminus by the front slopes and
 * runs its branches out and back so that each stop of a pair is passed on its own side.
 */
const PLAN: Via[] = [
  // Zero Point -> west along Hissitie -> the little roundabout -> north-east up Leviraitti (Leviraitti 14)
  { road: "r23447653", x: -1410, z: -1687 },
  { road: "r50918622", x: -1544, z: -1866 },
  // on north past Leviraitti 22, round beyond Himmeriikintie, back down
  { road: "r10743837", x: -1419, z: -2448, turn: true },
  // east along Rakkavaarantie (Hullu Poro I), the Hullu Poro roundabout, Wanha Poro, the Kelorakka roundabout,
  // Kelorakka P, round beyond Kelorakka E
  { road: "r23447703", x: -1400, z: -2093 },
  { road: "r396584953", x: -1200, z: -2021 },
  { road: "r122085210", x: -623, z: -2393, turn: true },
  // back west (Kelorakka E, Hullu Poro L), down Leviraitti (Leviraitti 13), the roundabouts, north up Levintie
  // past Kätkä to Kätkän th, round beyond it
  { road: "r23447703", x: -1400, z: -2093 },
  { road: "r50918622", x: -1544, z: -1866 },
  { road: "r27705245", x: -1628, z: -1950 },
  { road: "r121858445", x: -1872, z: -2718, turn: true },
  // back (Kätkä), down Myllyjoentie (Martinmukka, Mylly), out along Kätkänrannantie past Hotelli K5, round
  { road: "r25444529", x: -1759, z: -2469 },
  { road: "r25444529", x: -1835, z: -2300 },
  { road: "r41423613", x: -1905, z: -1727, turn: true },
  // to the big roundabout and south on Levintie to Koutaniementie, round beyond it
  { road: "r119432522", x: -1884, z: -1355, turn: true },
  // north again, the roundabouts, east along Hissitie (Hotelli levitunturi) to Zero Point R2 and R1, round
  { road: "r23447653", x: -1410, z: -1687 },
  { road: "r122084741", x: -1239, z: -1747, turn: true },
];

interface G {
  x: number[];
  z: number[];
  w: number[];
  adj: number[][];
  /** undirected segments: a, b, road index */
  seg: number[];
}
const keyOf = (x: number, z: number) => `${Math.round(x * 2)},${Math.round(z * 2)}`;

/** main roads and streets near the plan, directed where they are roundabouts */
function graph(roads: RoadData[], box: [number, number, number, number]): G {
  const g: G = { x: [], z: [], w: [], adj: [], seg: [] };
  const ids = new Map<string, number>();
  const node = (x: number, z: number, w: number) => {
    const k = keyOf(x, z);
    let id = ids.get(k);
    if (id === undefined) {
      id = g.x.length;
      ids.set(k, id);
      g.x.push(x);
      g.z.push(z);
      g.w.push(w);
      g.adj.push([]);
    }
    return id;
  };
  for (let ri = 0; ri < roads.length; ri++) {
    const rd = roads[ri];
    if ((rd.kind !== "main" && rd.kind !== "street") || rd.points.length < 2) continue;
    const pts = rd.points,
      n = pts.length;
    if (!pts.some((p) => p[0] > box[0] && p[0] < box[1] && p[1] > box[2] && p[1] < box[3])) continue;
    // roundabouts one way (anticlockwise on the map: right-hand traffic), as src/events/busRoute.ts
    const loop = n > 3 && Math.hypot(pts[0][0] - pts[n - 1][0], pts[0][1] - pts[n - 1][1]) < 0.5;
    let fwd = true,
      back = true;
    if (loop) {
      let area = 0;
      for (let i = 0; i < n - 1; i++) area += pts[i][0] * pts[i + 1][1] - pts[i + 1][0] * pts[i][1];
      fwd = area < 0;
      back = !fwd;
    }
    // keep to the main roads where there is a choice
    const cost = rd.kind === "street" ? 1.6 : 1;
    for (let i = 0; i < n - 1; i++) {
      const a = node(pts[i][0], pts[i][1], rd.width),
        b = node(pts[i + 1][0], pts[i + 1][1], rd.width);
      if (a === b) continue;
      const len = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
      if (fwd) g.adj[a].push(b, len * cost);
      if (back) g.adj[b].push(a, len * cost);
      g.seg.push(a, b, ri);
    }
  }
  return g;
}

/** add a node on the segment of road `road` nearest (x, z), linked both ways; -1 = that road is not there */
function attach(g: G, roads: RoadData[], road: string, x: number, z: number): number {
  let bd = 30,
    ba = -1,
    bb = -1,
    bt = 0;
  for (let i = 0; i < g.seg.length; i += 3) {
    if (roads[g.seg[i + 2]].id !== road) continue;
    const a = g.seg[i],
      b = g.seg[i + 1];
    const dx = g.x[b] - g.x[a],
      dz = g.z[b] - g.z[a],
      l2 = dx * dx + dz * dz;
    if (l2 < 1e-6) continue;
    const t = Math.max(0, Math.min(1, ((x - g.x[a]) * dx + (z - g.z[a]) * dz) / l2));
    const d = Math.hypot(g.x[a] + dx * t - x, g.z[a] + dz * t - z);
    if (d < bd) (bd = d), (ba = a), (bb = b), (bt = t);
  }
  if (ba < 0) return -1;
  const id = g.x.length;
  const px = g.x[ba] + (g.x[bb] - g.x[ba]) * bt,
    pz = g.z[ba] + (g.z[bb] - g.z[ba]) * bt;
  g.x.push(px);
  g.z.push(pz);
  g.w.push(g.w[ba]);
  g.adj.push([]);
  const la = Math.hypot(px - g.x[ba], pz - g.z[ba]),
    lb = Math.hypot(px - g.x[bb], pz - g.z[bb]);
  // a one-way segment (a roundabout) stays one way through the new node
  const ab = g.adj[ba].indexOf(bb) >= 0,
    ba2 = g.adj[bb].indexOf(ba) >= 0;
  if (ab) g.adj[ba].push(id, la), g.adj[id].push(bb, lb);
  if (ba2) g.adj[bb].push(id, lb), g.adj[id].push(ba, la);
  return id;
}

function path(g: G, from: number, to: number): number[] {
  const n = g.x.length;
  const dist = new Float64Array(n).fill(Infinity),
    prev = new Int32Array(n).fill(-1),
    done = new Uint8Array(n);
  dist[from] = 0;
  for (;;) {
    let u = -1,
      ud = Infinity;
    for (let i = 0; i < n; i++) if (!done[i] && dist[i] < ud) (ud = dist[i]), (u = i);
    if (u < 0 || u === to) break;
    done[u] = 1;
    const a = g.adj[u];
    for (let k = 0; k < a.length; k += 2) {
      const v = a[k],
        nd = ud + a[k + 1];
      if (nd < dist[v]) (dist[v] = nd), (prev[v] = u);
    }
  }
  if (!Number.isFinite(dist[to])) return [];
  const out: number[] = [];
  for (let u = to, guard = 0; u >= 0 && guard < 20000; u = prev[u], guard++) out.push(u);
  return out.reverse();
}

/** lane line: the centreline shifted right by the lane offset (mitred) */
function laneOf(c: Pt[], w: number[]): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < c.length; i++) {
    const p = c[i],
      q0 = c[Math.max(0, i - 1)],
      q1 = c[Math.min(c.length - 1, i + 1)];
    let ax = p[0] - q0[0],
      az = p[1] - q0[1],
      bx = q1[0] - p[0],
      bz = q1[1] - p[1];
    const al = Math.hypot(ax, az),
      bl = Math.hypot(bx, bz);
    if (al > 1e-6) (ax /= al), (az /= al);
    if (bl > 1e-6) (bx /= bl), (bz /= bl);
    if (al <= 1e-6) (ax = bx), (az = bz);
    if (bl <= 1e-6) (bx = ax), (bz = az);
    let nx = -(az + bz),
      nz = ax + bx;
    const nl = Math.hypot(nx, nz);
    if (nl < 0.3) (nx = -az), (nz = ax);
    else (nx /= nl), (nz /= nl);
    const cos = Math.max(0.6, nx * -az + nz * ax);
    const off = Math.min(2.1, Math.max(1.5, w[i] / 4 - 0.3)) / cos;
    out.push([p[0] + nx * off, p[1] + nz * off]);
  }
  return out;
}

/**
 * A turning loop at the end of a branch: from the lane end (heading f, right normal r) out to the right, round a
 * circle ahead and back into the other lane, ending where the next run's lane starts.
 */
function turn(end: Pt, f: Pt, start: Pt): Pt[] {
  const R = 8.5,
    L = 9;
  const rx = -f[1],
    rz = f[0];
  // centre of the road at the end
  const cx = (end[0] + start[0]) / 2,
    cz = (end[1] + start[1]) / 2;
  const out: Pt[] = [];
  const at = (u: number, v: number): Pt => [cx + f[0] * u + rx * v, cz + f[1] * u + rz * v];
  const o = Math.hypot(end[0] - cx, end[1] - cz);
  for (let i = 1; i <= 3; i++) {
    const k = i / 4,
      e = k * k * (3 - 2 * k);
    out.push(at(L * k, o + (R - o) * e));
  }
  for (let i = 0; i <= 12; i++) {
    // from the right, round the front, to the left
    const a = (i / 12) * Math.PI;
    out.push(at(L + Math.sin(a) * R, Math.cos(a) * R));
  }
  for (let i = 3; i >= 1; i--) {
    const k = i / 4,
      e = k * k * (3 - 2 * k);
    out.push(at(L * k, -(o + (R - o) * e)));
  }
  return out;
}

/** The plan's runs (centrelines between two turns), or null when a road of the plan is missing (other data). */
function runs(roads: RoadData[]): { c: Pt[]; w: number[] }[] | null {
  let x0 = Infinity,
    x1 = -Infinity,
    z0 = Infinity,
    z1 = -Infinity;
  for (const v of PLAN) (x0 = Math.min(x0, v.x)), (x1 = Math.max(x1, v.x)), (z0 = Math.min(z0, v.z)), (z1 = Math.max(z1, v.z));
  const g = graph(roads, [x0 - 300, x1 + 300, z0 - 300, z1 + 300]);
  const nodes = PLAN.map((v) => attach(g, roads, v.road, v.x, v.z));
  if (nodes.some((n) => n < 0)) return null;
  const out: { c: Pt[]; w: number[] }[] = [];
  let cur: { c: Pt[]; w: number[] } = { c: [], w: [] };
  // PLAN ends with a turn, so the first run starts at the last point
  for (let i = 0; i < PLAN.length; i++) {
    const from = nodes[(i + PLAN.length - 1) % PLAN.length],
      to = nodes[i];
    const ids = path(g, from, to);
    if (ids.length < 2) return null;
    for (const u of ids) {
      const last = cur.c[cur.c.length - 1];
      if (last && Math.hypot(g.x[u] - last[0], g.z[u] - last[1]) < 1) continue;
      cur.c.push([g.x[u], g.z[u]]);
      cur.w.push(g.w[u]);
    }
    if (PLAN[i].turn) {
      out.push(cur);
      cur = { c: [], w: [] };
    }
  }
  return out;
}

/**
 * Build the line. `stops` = the stops it may serve (src/bus/line.ts: the real stops). Returns null when the roads
 * are not there (other data, tests with a stub world).
 */
export function buildLine(roads: RoadData[], stops: StopSpot[]): BusLineRoute | null {
  const rs = runs(roads);
  if (!rs || rs.some((r) => r.c.length < 2)) return null;
  const lanes = rs.map((r) => laneOf(r.c, r.w));
  const pts: Pt[] = [];
  for (let i = 0; i < lanes.length; i++) {
    const ln = lanes[i],
      nx = lanes[(i + 1) % lanes.length];
    for (const p of ln) pts.push(p);
    const a = ln[ln.length - 2],
      b = ln[ln.length - 1];
    const fl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    for (const p of turn(b, [(b[0] - a[0]) / fl, (b[1] - a[1]) / fl], nx[0])) pts.push(p);
  }
  pts.push(pts[0]);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = cum[cum.length - 1];
  const at = (s: number, o: number[]) => pathAt(pts, cum, s, o);
  // ---- stops: each real stop where the coach passes it on its door side, nearest pass
  const o4 = [0, 0, 0, 0];
  const line: BusStop[] = [];
  for (const q of stops) {
    let best = -1,
      bd = STOP_REACH;
    for (let s = 0; s < total; s += 1) {
      at(s, o4);
      const dx = q.x - o4[0],
        dz = q.z - o4[1],
        d = Math.hypot(dx, dz);
      if (d >= bd) continue;
      // right of the heading = (-dz, dx); a node drawn on the road itself goes by the side its sign is on
      const right = d < 4 ? q.nx * -o4[3] + q.nz * o4[2] > 0.7 : dx * -o4[3] + dz * o4[2] > 0.5;
      if (!right) continue;
      bd = d;
      best = s;
    }
    if (best >= 0) line.push({ name: q.name, s: best - DOOR_Z + 0.5, wx: q.wx, wz: q.wz });
  }
  for (const st of line) st.s = ((st.s % total) + total) % total;
  line.sort((a, b) => a.s - b.s);
  // two stops that map to (almost) the same spot: keep one
  for (let i = line.length - 1; i > 0; i--) if (line[i].s - line[i - 1].s < 15) line.splice(i, 1);
  // ---- speed profile: 40 km/h, slower in bends and on the turning loops, braking to every stop
  const n = Math.floor(total / DS);
  const lim: number[] = [];
  for (let k = 0; k <= n; k++) {
    const s = k * DS;
    at(Math.max(0, s - 4), o4);
    const a0 = Math.atan2(o4[2], o4[3]);
    at(Math.min(total, s + 4), o4);
    let da = Math.atan2(o4[2], o4[3]) - a0;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    const kurv = Math.abs(da) / 8;
    lim.push(Math.max(2.5, Math.min(11, Math.sqrt(1.4 / Math.max(kurv, 1e-4)))));
  }
  const stopK = new Set(line.map((q) => Math.round(q.s / DS)));
  const V = lim.slice();
  for (const k of stopK) V[k] = 0;
  const ACC = 0.9,
    DEC = 1.3;
  // two passes round the loop handle the wrap
  for (let pass = 0; pass < 2; pass++) {
    for (let k = 1; k <= n; k++) if (!stopK.has(k)) V[k] = Math.min(V[k], Math.sqrt(V[k - 1] ** 2 + 2 * ACC * DS));
    V[0] = Math.min(V[0], V[n]);
  }
  for (let pass = 0; pass < 2; pass++) {
    for (let k = n - 1; k >= 0; k--) if (!stopK.has(k)) V[k] = Math.min(V[k], Math.sqrt(V[k + 1] ** 2 + 2 * DEC * DS));
    V[n] = Math.min(V[n], V[0]);
  }
  const T: number[] = [0];
  const times: [number, number][] = [];
  let t = 0;
  const kOf = line.map((q) => Math.round(q.s / DS));
  for (let k = 0; k < n; k++) {
    const j = kOf.indexOf(k);
    if (j >= 0) {
      times[j] = [t, t + DWELL];
      t += DWELL;
    }
    t += DS / Math.max(0.35, (V[k] + V[k + 1]) / 2);
    T.push(t);
  }
  for (let j = 0; j < line.length; j++) line[j].s = kOf[j] * DS;
  return { pts, cum, total: n * DS, stops: line, T, V, cycle: t, times };
}

/** point at distance s along the closed polyline: [x, z, dirX, dirZ] */
export function pathAt(pts: Pt[], cum: number[], s: number, out: number[]): number[] {
  const total = cum[cum.length - 1];
  s = ((s % total) + total) % total;
  let lo = 0,
    hi = cum.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (cum[m] <= s) lo = m;
    else hi = m;
  }
  const a = pts[lo],
    b = pts[hi];
  const L = cum[hi] - cum[lo] || 1;
  const u = (s - cum[lo]) / L;
  out[0] = a[0] + (b[0] - a[0]) * u;
  out[1] = a[1] + (b[1] - a[1]) * u;
  const dx = b[0] - a[0],
    dz = b[1] - a[1],
    dl = Math.hypot(dx, dz) || 1;
  out[2] = dx / dl;
  out[3] = dz / dl;
  return out;
}

/**
 * Where the timetable has a coach at cycle time t (seconds, any value: wrapped): distance along the route, speed,
 * and the stop it stands at (-1 = driving).
 */
export function timetable(L: BusLineRoute, t: number): { s: number; v: number; stop: number } {
  t = ((t % L.cycle) + L.cycle) % L.cycle;
  for (let j = 0; j < L.times.length; j++) if (t >= L.times[j][0] && t < L.times[j][1]) return { s: L.stops[j].s, v: 0, stop: j };
  const T = L.T;
  let lo = 0,
    hi = T.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (T[m] <= t) lo = m;
    else hi = m;
  }
  // inside sample lo: the dwell (if any) is at its start
  const j = L.stops.findIndex((q) => Math.round(q.s / DS) === lo);
  const t0 = j >= 0 ? L.times[j][1] : T[lo];
  const u = Math.max(0, Math.min(1, (t - t0) / Math.max(1e-6, T[hi] - t0)));
  return { s: (lo + u) * DS, v: L.V[lo] + (L.V[Math.min(L.V.length - 1, hi)] - L.V[lo]) * u, stop: -1 };
}
