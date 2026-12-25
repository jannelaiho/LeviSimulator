import type { Path } from "./path";
import { hash01 } from "../npc/rng";
import type { Pt } from "../types";

type Loop = Pick<Path, "at" | "total">;
export interface DerbyCourse {
  loop: Loop;
  start: Pt;
  tent: Pt;
  dir: Pt;
}
export interface SledPlace {
  x: number;
  z: number;
  yaw: number;
}

export const DERBY_HEAT = 100,
  DERBY_LINEUP = 12,
  DERBY_LAPS = 2,
  DERBY_CPS = 6;
export const DERBY_NPCS = ["Aslak & Salama", "Pirjo & Pörrö", "Uula & Turbo-Tonttu", "Elle & Pertti", "Niilo & Lumipallo", "Sanna & Rudolfin Serkku"] as const;

export function derbyHeat(heat: number, lapLen: number): { name: string; T: number; stopAt: number }[] {
  const out: { name: string; T: number; stopAt: number }[] = [];
  const off = Math.floor(hash01(heat, 91) * DERBY_NPCS.length);
  for (let i = 0; i < 3; i++) {
    const T = ((lapLen * DERBY_LAPS) / 8.6) * (0.92 + hash01(heat, 92 + i) * 0.38);
    out.push({ name: DERBY_NPCS[(off + i * 2) % DERBY_NPCS.length], T, stopAt: hash01(heat, 95 + i) < 0.3 ? 0.3 + hash01(heat, 98 + i) * 0.5 : -1 });
  }
  return out;
}
export function derbyNpcS(n: { T: number; stopAt: number }, t: number, total: number): number {
  if (t <= 0) return 0;
  const stop = n.stopAt > 0 ? 3 : 0;
  const T = n.T;
  const run = (tt: number) => {
    const k = Math.min(1, tt / (T - stop));
    return (k < 0.08 ? (k * k) / 0.16 : k - 0.04) / 0.96;
  };
  let tt = t;
  if (stop && t > n.stopAt * T) tt = Math.max(n.stopAt * T, t - stop);
  return Math.min(1, run(tt)) * total;
}

/** How far the herder stands from the tent towards the start line, 0 to 1. */
export const DERBY_HERDER = 0.25;

/** From a rival's sleigh to its reindeer, in metres. */
export const RIVAL_DEER_M = 3;
/** Metres to the side of the lap, inside it from 0 up. All three fit between the posts of the finish banner. */
const RIVAL_LANES = [-1.8, 0.9, 3.5];
/** Metres behind the start line where rivals wait, ahead of the reindeer of friends in the second row. */
const LINE_UP_M = 3.1;
/** The straight way off the start line has turned into the lap this far along. */
const OFF_THE_LINE_M = 14;
/** The lap is a chain of straight pieces: headings are taken over this far to each side of a place. */
const BEND_M = 5;
const RUN_OUT_M = 9;

const from = [0, 0, 0, 0],
  to = [0, 0, 0, 0],
  mid = [0, 0, 0, 0],
  deer = [0, 0];

const wrap = (s: number, lap: number): number => ((s % lap) + lap) % lap;
const smooth = (u: number): number => u * u * (3 - 2 * u);

/** The point of lane `i` that is `s` metres along the course from the start line. */
function lanePoint(course: DerbyCourse, s: number, i: number, out: number[]): void {
  const { loop, start, dir } = course;
  const lane = RIVAL_LANES[i];
  loop.at(wrap(s - BEND_M, loop.total), from);
  loop.at(wrap(s, loop.total), mid);
  loop.at(wrap(s + BEND_M, loop.total), to);
  const dx = to[0] - from[0],
    dz = to[1] - from[1],
    l = Math.hypot(dx, dz) || 1;
  out[0] = mid[0] - (dz / l) * lane;
  out[1] = mid[1] + (dx / l) * lane;
  if (s >= OFF_THE_LINE_M) return;
  const straight = 1 - smooth(Math.max(0, s) / OFF_THE_LINE_M);
  out[0] += (start[0] + dir[0] * s - dir[1] * lane - out[0]) * straight;
  out[1] += (start[1] + dir[1] * s + dir[0] * lane - out[1]) * straight;
}

/** Metres past the start line `t` seconds after the start: from the line-up, over the finish at the rival's time, to a halt. */
export function rivalWay(rival: { T: number; stopAt: number }, t: number, total: number): number {
  const way = (derbyNpcS(rival, t, total) / total) * (total + LINE_UP_M) - LINE_UP_M;
  if (t <= rival.T) return way;
  const speed = (way - rivalWay(rival, rival.T - 0.1, total)) / 0.1;
  return way + RUN_OUT_M * (1 - Math.exp((-speed * (t - rival.T)) / RUN_OUT_M));
}

/** Where rival `i` of a heat is. Each keeps a lane of its own, so whoever catches another drives past beside it. */
export function rivalPlace(course: DerbyCourse, way: number, i: number, out: SledPlace): SledPlace {
  lanePoint(course, way, i, deer);
  out.x = deer[0];
  out.z = deer[1];
  let ahead = RIVAL_DEER_M;
  for (let k = 0; k < 3; k++) {
    lanePoint(course, way + ahead, i, deer);
    ahead *= RIVAL_DEER_M / (Math.hypot(deer[0] - out.x, deer[1] - out.z) || RIVAL_DEER_M);
  }
  out.yaw = Math.atan2(out.x - deer[0], out.z - deer[1]);
  return out;
}
