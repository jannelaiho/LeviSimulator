/**
 * Race routes for vehicles: snowmobile tracks, footpaths for kick sleds and village roads for cars, read from the
 * world's road data. Ways are joined through plain joints (a point where exactly two ways of the class meet) into
 * longer lines, so every client builds the same list from the same data. Each line is raced from either end, cut to a
 * race length. Racers are judged against the stretch of route just ahead of them (projectSpan), so a shortcut across a
 * bend or a loop leaves the route instead of skipping it, and the checkpoints along it lead the way.
 */
import { OFF_M, OFF_S, type Course, type Hit } from "../ghost/model";
import type { Pt, RoadData, RoadKind } from "../types";

export type RaceKind = "ski" | "snowmobile" | "kicksled" | "car";

export interface RaceCourse extends Course {
  kind: RaceKind;
  /** metres along the course of each checkpoint, the finish last; empty for a piste */
  gates: number[];
}

interface Spec {
  prefix: string;
  roads: readonly RoadKind[];
  minM: number;
  maxM: number;
  /** a line without a road name */
  name: string;
}

export const ROUTES: Record<Exclude<RaceKind, "ski">, Spec> = {
  snowmobile: { prefix: "sm", roads: ["track"], minM: 700, maxM: 3000, name: "the snowmobile track" },
  kicksled: { prefix: "ks", roads: ["path"], minM: 400, maxM: 1200, name: "the footpath" },
  car: { prefix: "car", roads: ["main", "street"], minM: 800, maxM: 3000, name: "the road" },
};

/** how far from a vehicle route a racer may stray, and for how long, before they are out */
export const OFF_ROUTE: Record<RaceKind, { m: number; s: number }> = {
  ski: { m: OFF_M, s: OFF_S },
  snowmobile: { m: 40, s: 6 },
  kicksled: { m: 20, s: 6 },
  car: { m: 25, s: 5 },
};

/** metres between checkpoints */
export const GATE_M = 200;
/** the stretch of route a racer is judged against: this far behind their furthest point and this far ahead of it */
export const BACK_M = 40;
export const AHEAD_M = 200;

const key = (p: Pt): string => `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`;

/** the ways of these kinds joined through plain joints, each with the id of the way it was started from */
export function chains(roads: readonly RoadData[], kinds: readonly RoadKind[]): { id: string; name: string; pts: Pt[] }[] {
  const ways = roads.filter((r) => kinds.includes(r.kind) && r.points.length >= 2);
  const at = new Map<string, number[]>();
  const end = (k: string, i: number): void => {
    const l = at.get(k);
    if (l) l.push(i);
    else at.set(k, [i]);
  };
  ways.forEach((w, i) => {
    end(key(w.points[0]), i);
    end(key(w.points[w.points.length - 1]), i);
  });
  const used = new Set<number>();
  const out: { id: string; name: string; pts: Pt[] }[] = [];
  ways.forEach((w, i) => {
    if (used.has(i)) return;
    used.add(i);
    let pts: Pt[] = [...w.points];
    let name = w.name ?? "";
    for (const tail of [true, false]) {
      for (;;) {
        const k = key(tail ? pts[pts.length - 1] : pts[0]);
        const here = at.get(k) ?? [];
        const j = here.find((n) => !used.has(n));
        // a loop closing on itself, a junction of three or more, or a dead end
        if (here.length !== 2 || j === undefined) break;
        used.add(j);
        let q = ways[j].points;
        if (!name && ways[j].name) name = ways[j].name as string;
        if (tail) {
          if (key(q[0]) !== k) q = [...q].reverse();
          pts = pts.concat(q.slice(1));
        } else {
          if (key(q[q.length - 1]) !== k) q = [...q].reverse();
          pts = q.slice(0, -1).concat(pts);
        }
      }
    }
    out.push({ id: w.id, name, pts });
  });
  return out;
}

/** the line from its start, cut at `max` metres; null when shorter than `min` */
export function cut(id: string, name: string, kind: RaceKind, line: readonly Pt[], min: number, max: number): RaceCourse | null {
  const pts: Pt[] = [line[0]];
  const cum = [0];
  for (let i = 1; i < line.length; i++) {
    const a = pts[pts.length - 1];
    const b = line[i];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (d <= 0) continue;
    const s = cum[cum.length - 1];
    if (s + d >= max) {
      const k = (max - s) / d;
      pts.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]);
      cum.push(max);
      break;
    }
    pts.push(b);
    cum.push(s + d);
  }
  const len = cum[cum.length - 1];
  if (len < min || pts.length < 2) return null;
  const gates: number[] = [];
  const n = Math.max(1, Math.round(len / GATE_M));
  for (let i = 1; i <= n; i++) gates.push((len * i) / n);
  return { id, name, kind, pts, cum, len, gates };
}

/** every vehicle route of the world, both ways along each line */
export function buildRoutes(roads: readonly RoadData[]): RaceCourse[] {
  const out: RaceCourse[] = [];
  for (const kind of ["snowmobile", "kicksled", "car"] as const) {
    const sp = ROUTES[kind];
    for (const c of chains(roads, sp.roads)) {
      const name = c.name || sp.name;
      const a = cut(`${sp.prefix}:${c.id}:a`, name, kind, c.pts, sp.minM, sp.maxM);
      if (!a) continue;
      out.push(a);
      const b = cut(`${sp.prefix}:${c.id}:b`, name, kind, [...c.pts].reverse(), sp.minM, sp.maxM);
      if (b) out.push(b);
    }
  }
  return out;
}

/** the race class of a vehicle kind, or null for one that does not race (the piste groomer) */
export function raceKindOf(vehicle: string): RaceKind | null {
  if (vehicle === "snowmobile" || vehicle === "kicksled") return vehicle;
  if (vehicle === "car" || vehicle === "van" || vehicle === "taxi" || vehicle === "pickup" || vehicle === "police") return "car";
  return null;
}

/** closest point of the course line to (x, z) between `from` and `to` metres along it; fills and returns `out` */
export function projectSpan(c: Course, x: number, z: number, from: number, to: number, out: Hit): Hit {
  let best = Infinity;
  let bs = 0;
  for (let i = 0; i < c.pts.length - 1; i++) {
    if (c.cum[i + 1] < from || c.cum[i] > to) continue;
    const ax = c.pts[i][0];
    const az = c.pts[i][1];
    const dx = c.pts[i + 1][0] - ax;
    const dz = c.pts[i + 1][1] - az;
    const l = c.cum[i + 1] - c.cum[i];
    const l2 = dx * dx + dz * dz;
    const lo = Math.max(0, (from - c.cum[i]) / l);
    const hi = Math.min(1, (to - c.cum[i]) / l);
    const t = l2 > 0 ? Math.max(lo, Math.min(hi, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    const d = Math.hypot(x - (ax + dx * t), z - (az + dz * t));
    if (d < best) {
      best = d;
      bs = c.cum[i] + t * l;
    }
  }
  out.s = bs;
  out.d = best;
  return out;
}

/** where along the line `s` metres is; fills and returns `out` */
export function pointAt(c: Course, s: number, out: Pt): Pt {
  let i = 0;
  while (i < c.cum.length - 2 && c.cum[i + 1] < s) i++;
  const l = c.cum[i + 1] - c.cum[i];
  const k = l > 0 ? Math.min(1, Math.max(0, (s - c.cum[i]) / l)) : 0;
  out[0] = c.pts[i][0] + (c.pts[i + 1][0] - c.pts[i][0]) * k;
  out[1] = c.pts[i][1] + (c.pts[i + 1][1] - c.pts[i][1]) * k;
  return out;
}

/** the index of the next checkpoint not yet reached at `s` metres; gates.length when all are */
export function nextGate(c: RaceCourse, s: number): number {
  let i = 0;
  while (i < c.gates.length && c.gates[i] <= s + 1) i++;
  return i;
}
