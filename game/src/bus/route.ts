/**
 * (join) The village ski bus line ("Skibussi 1"): route + timetable, pure functions of the road data and the
 * shelter positions. Every client builds the same line, and the timetable is a function of the shared clock
 * (src/bus/line.ts), so the coaches are in the same place for everyone.
 *
 * The line is an out-and-back cycle on the main road (the Kittilä road past the village) and the street along the
 * north edge of the village to the front slopes:
 *
 *   north end -> south along the main road -> south end (turn) -> back north -> east along the village street to
 *   the Front Slopes stop (turn) -> back west -> north to the north end (turn) -> again
 *
 * The coach drives on the right-hand lane (lane line = the centreline shifted right) and turns at the three ends
 * in a turning loop. It stops at every bus shelter it passes with the shelter on its door side (right), plus the
 * village street and the Front Slopes stop. Dwell DWELL s at each stop.
 *
 * No three.js; tests bundle this with esbuild and run it in Node.
 */
import type { Pt, RoadData } from "../types";

export interface BusStop {
  name: string;
  /** distance along the lane path of the coach origin while it stands there */
  s: number;
  /** the waiting spot (shelter bench / kerb), for the "Get on" reach */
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

export const DS = 2;
export const DWELL = 12;
/** door centre ahead of the coach origin (src/drive/vehicleLook.ts busShape, as src/events/bus.ts) */
export const DOOR_Z = 5.15;
export const AXLE_F = 3.9;
export const AXLE_R = 3.4;

/** the line's ends + the village street stops (parody / plain names) */
const ENDS = {
  north: { name: "Kittilä road north", x: -1875, z: -1466 },
  south: { name: "Sirkka south", x: -1678, z: -2440 },
  slopes: { name: "Front Slopes · Express gondoli", x: -1352, z: -1709 },
};
const STREET_STOPS = [{ name: "Village north", x: -1487, z: -1669 }];
/** shelter names by nearest point (the six main-road shelters; others get "Bus shelter") */
const SHELTER_NAMES: { name: string; x: number; z: number }[] = [
  { name: "Kittilä road north", x: -1875, z: -1466 },
  { name: "Taiga junction", x: -1748, z: -1704 },
  { name: "Roundabout", x: -1608, z: -1767 },
  { name: "Sirkka hotels", x: -1615, z: -1969 },
  { name: "Ä-market road", x: -1613, z: -2210 },
  { name: "Sirkka south", x: -1678, z: -2440 },
];

interface G {
  x: number[];
  z: number[];
  w: number[];
  adj: number[][];
  seg: number[];
}
const keyOf = (x: number, z: number) => `${Math.round(x * 2)},${Math.round(z * 2)}`;

function graph(roads: RoadData[]): G {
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
  for (const rd of roads) {
    if ((rd.kind !== "main" && rd.kind !== "street") || rd.points.length < 2) continue;
    const pts = rd.points,
      n = pts.length;
    if (!pts.some((p) => Math.abs(p[0] + 1600) < 700 && Math.abs(p[1] + 1950) < 900)) continue;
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
    const cost = rd.kind === "street" ? 1.6 : 1; // keep to the main road where there is a choice
    for (let i = 0; i < n - 1; i++) {
      const a = node(pts[i][0], pts[i][1], rd.width),
        b = node(pts[i + 1][0], pts[i + 1][1], rd.width);
      if (a === b) continue;
      const len = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
      if (fwd) g.adj[a].push(b, len * cost);
      if (back) g.adj[b].push(a, len * cost);
      g.seg.push(a, b);
    }
  }
  return g;
}

/** add a node on the nearest segment to (x, z), linked both ways */
function attach(g: G, x: number, z: number): number {
  let bd = 80,
    ba = -1,
    bb = -1,
    bt = 0;
  for (let i = 0; i < g.seg.length; i += 2) {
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
  g.adj[id].push(ba, la, bb, lb);
  g.adj[ba].push(id, la);
  g.adj[bb].push(id, lb);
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
  const out: number[] = [];
  for (let u = to, guard = 0; u >= 0 && guard < 5000; u = prev[u], guard++) out.push(u);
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

/** points of a leg: graph path from a to b, closer than 1 m merged */
function leg(g: G, a: number, b: number): { c: Pt[]; w: number[] } {
  const ids = path(g, a, b);
  const c: Pt[] = [],
    w: number[] = [];
  for (const u of ids) {
    if (c.length && Math.hypot(g.x[u] - c[c.length - 1][0], g.z[u] - c[c.length - 1][1]) < 1) continue;
    c.push([g.x[u], g.z[u]]);
    w.push(g.w[u]);
  }
  return { c, w };
}

/**
 * A turning loop at the end of a leg: from the lane end (heading f, right normal r) out to the right, round a
 * circle ahead and back into the other lane, ending where the next leg's lane starts.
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
    const a = (i / 12) * Math.PI; // from the right, round the front, to the left
    out.push(at(L + Math.sin(a) * R, Math.cos(a) * R));
  }
  for (let i = 3; i >= 1; i--) {
    const k = i / 4,
      e = k * k * (3 - 2 * k);
    out.push(at(L * k, -(o + (R - o) * e)));
  }
  return out;
}

export interface ShelterSpot {
  x: number;
  z: number;
}

/**
 * Build the line. `shelters` = bus-shelter seats (src/world/seats.ts keys "bus:…"). Returns null when the roads
 * are not there (other data, tests with a stub world).
 */
export function buildLine(roads: RoadData[], shelters: ShelterSpot[], heightAt?: (x: number, z: number) => number): BusLineRoute | null {
  const g = graph(roads);
  if (g.x.length < 10) return null;
  const nN = attach(g, ENDS.north.x - 8, ENDS.north.z - 30);
  const nS = attach(g, ENDS.south.x - 12, ENDS.south.z - 32);
  const nF = attach(g, ENDS.slopes.x + 8, ENDS.slopes.z);
  if (nN < 0 || nS < 0 || nF < 0) return null;
  const legs = [leg(g, nN, nS), leg(g, nS, nF), leg(g, nF, nN)];
  if (legs.some((l) => l.c.length < 2)) return null;
  const lanes = legs.map((l) => laneOf(l.c, l.w));
  const pts: Pt[] = [];
  for (let i = 0; i < 3; i++) {
    const ln = lanes[i],
      nx = lanes[(i + 1) % 3];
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
  // ---- stops: shelters on the door side within 10 m of the lane, the street stops, the Front Slopes end
  const o4 = [0, 0, 0, 0];
  const stops: BusStop[] = [];
  const nearest = (x: number, z: number, rightOnly: boolean, maxD: number): number => {
    let best = -1,
      bd = maxD;
    for (let s = 0; s < total; s += 1) {
      at(s, o4);
      const dx = x - o4[0],
        dz = z - o4[1],
        d = Math.hypot(dx, dz);
      if (d >= bd) continue;
      if (rightOnly && dx * -o4[3] + dz * o4[2] < 0.5) continue; // right of the heading = (-dz, dx)
      bd = d;
      best = s;
    }
    return best;
  };
  const name = (x: number, z: number) => {
    let n = "Bus shelter",
      bd = 30;
    for (const q of SHELTER_NAMES) if (Math.hypot(q.x - x, q.z - z) < bd) (bd = Math.hypot(q.x - x, q.z - z)), (n = q.name);
    return n;
  };
  for (const sh of shelters) {
    const s = nearest(sh.x, sh.z, true, 11);
    if (s >= 0) stops.push({ name: name(sh.x, sh.z), s: s - DOOR_Z + 0.5, wx: sh.x, wz: sh.z });
  }
  for (const q of STREET_STOPS) {
    const s = nearest(q.x, q.z, false, 12);
    if (s >= 0) {
      at(s, o4);
      stops.push({ name: q.name, s: s - DOOR_Z + 0.5, wx: o4[0] - o4[3] * 3, wz: o4[1] + o4[2] * 3 });
    }
  }
  {
    // the Front Slopes stop: the end of the eastbound leg, before the turning loop
    const s = cum[lanes[0].length + 19 + lanes[1].length - 1] - 10;
    at(s + DOOR_Z, o4);
    stops.push({ name: ENDS.slopes.name, s, wx: o4[0] - o4[3] * 3, wz: o4[1] + o4[2] * 3 });
  }
  for (const st of stops) st.s = ((st.s % total) + total) % total;
  stops.sort((a, b) => a.s - b.s);
  // two shelters that map to (almost) the same spot: keep one
  for (let i = stops.length - 1; i > 0; i--) if (stops[i].s - stops[i - 1].s < 15) stops.splice(i, 1);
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
  const stopK = new Set(stops.map((q) => Math.round(q.s / DS)));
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
  const kOf = stops.map((q) => Math.round(q.s / DS));
  for (let k = 0; k < n; k++) {
    const j = kOf.indexOf(k);
    if (j >= 0) {
      times[j] = [t, t + DWELL];
      t += DWELL;
    }
    t += DS / Math.max(0.35, (V[k] + V[k + 1]) / 2);
    T.push(t);
  }
  for (let j = 0; j < stops.length; j++) stops[j].s = kOf[j] * DS;
  void heightAt;
  return { pts, cum, total: n * DS, stops, T, V, cycle: t, times };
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
