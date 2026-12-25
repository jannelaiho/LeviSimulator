import type { Path } from "./path";
import { derbyNpcS } from "./rules";
import type { Pt } from "../types";

type Loop = Pick<Path, "at" | "total">;
export interface DerbyCourse {
  loop: Loop;
  start: Pt;
  dir: Pt;
}
export interface SledPlace {
  x: number;
  z: number;
  yaw: number;
}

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
