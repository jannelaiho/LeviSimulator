import type { Pt } from "../types";
import { Path } from "./path";
import { turnedTo } from "../math";
import type { Places } from "./places";
import type { Solid } from "./watchers";

export interface SlalomPlace {
  x: number;
  z: number;
  yaw: number;
  speed: number;
  act: "ski" | "cheer" | "idle" | "walk";
}

/** Seconds from one racer's start to the next: all six come down while the contest is on. */
export const SLALOM_EVERY = 34;
/** Racers who can be out at one time: on the way down, beside the finish, or on foot to the office. */
export const SLALOM_OUT = 3;
/** Seconds from standing at the start to full speed. */
const PUSH_S = 4;
const CHEER_S = 8;
const TURN_S = 1.2;
const LEAVE_S = SLALOM_EVERY * 2;
const WALK_MPS = 1.3;
/** Metres past the finish where nobody halts: the way to the office goes round there. */
const CLEAR_M = 14;
/** The line is a chain of straight pieces from gate to gate: its corners are rounded over this far to each side. */
const BEND_M = 5;
const SKIER_ROOM_M = 0.6;
const GATE_WIDTHS_M = [1.2, 1.7, 2.2, 2.7, 3.2, 3.7];

const yawOf = (dx: number, dz: number): number => Math.atan2(-dx, -dz);

/** `gone` metres on the way from a to b, for somebody who faced `was` before. */
function walk(ax: number, az: number, bx: number, bz: number, gone: number, was: number, out: SlalomPlace): boolean {
  const dx = bx - ax,
    dz = bz - az,
    way = Math.hypot(dx, dz);
  if (gone > way) return false;
  out.x = ax + (dx / way) * gone;
  out.z = az + (dz / way) * gone;
  out.yaw = turnedTo(was, yawOf(dx, dz), gone / WALK_MPS / TURN_S);
  out.speed = WALK_MPS;
  out.act = "walk";
  return true;
}

const freeWay = ([ax, az]: Pt, [bx, bz]: Pt, solid: Solid): boolean => {
  const n = Math.ceil(Math.hypot(bx - ax, bz - az));
  for (let i = 0; i <= n; i++) if (solid(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n, SKIER_ROOM_M)) return false;
  return true;
};

/** From the start past the inner side of every gate to the finish, wider past a gate with something solid beside it. */
export function slalomLine({ start, gates, finish }: Pick<Places["slalom"], "start" | "gates" | "finish">, solid: Solid): Path {
  const pts: Pt[] = [start];
  gates.forEach((g, i) => {
    const side = i % 2 ? 1 : -1;
    const past = (m: number): Pt => [g.x - g.ox * side * m, g.z - g.oz * side * m];
    const before = pts[pts.length - 1];
    const free = GATE_WIDTHS_M.find((m) => freeWay(before, past(m), solid));
    pts.push(past(free ?? GATE_WIDTHS_M[0]));
  });
  return new Path([...pts, finish]);
}

/** The way of the computer's slalom racers: down past the gates in the time of the results, to a halt behind the finish, then on foot to the office. */
export class SlalomRacer {
  private readonly end: number[];
  private readonly a = [0, 0, 0, 0];
  private readonly b = [0, 0, 0, 0];

  constructor(
    private readonly line: Path,
    private readonly office: Places["slalom"]["office"],
  ) {
    this.end = line.at(line.total);
  }

  /** Where racer `k`, who needs `time` seconds, is `t` seconds after the start. False when they are not out. */
  at(k: number, t: number, time: number, out: SlalomPlace): boolean {
    if (t < 0) return false;
    const top = this.line.total / (time - PUSH_S / 2);
    if (t < time) {
      out.speed = top * Math.min(1, t / PUSH_S);
      out.act = "ski";
      this.onLine(t < PUSH_S ? (top * t * t) / (2 * PUSH_S) : top * (t - PUSH_S / 2), out);
      return true;
    }
    const [fx, fz, ex, ez] = this.end;
    const j = k % 3;
    const on = 11.4 - j * 1.2,
      side = (j - 1) * 2.4;
    const px = fx + ex * on - ez * side,
      pz = fz + ez * on + ex * side;
    const brake = (2 * Math.hypot(on, side)) / top;
    const past = t - time;
    const ahead = yawOf(ex, ez),
      back = ahead + Math.PI + 0.6;
    if (past < brake) {
      const left = 1 - past / brake;
      const way = 1 - left * left;
      out.x = fx + (px - fx) * way;
      out.z = fz + (pz - fz) * way;
      out.yaw = ahead;
      out.speed = top * left;
      out.act = "ski";
      return true;
    }
    if (t < LEAVE_S) {
      out.x = px;
      out.z = pz;
      out.yaw = turnedTo(ahead, back, (past - brake) / TURN_S);
      out.speed = 0;
      out.act = past - brake < CHEER_S ? "cheer" : "idle";
      return true;
    }
    const gone = (t - LEAVE_S) * WALK_MPS;
    const clear = CLEAR_M - on;
    const cx = px + ex * clear,
      cz = pz + ez * clear;
    return gone < clear ? walk(px, pz, cx, cz, gone, back, out) : walk(cx, cz, this.office[0], this.office[1], gone - clear, ahead, out);
  }

  /** Whether a spectator here would stand in the way of those who finish, halt or walk to the office. */
  inWay(x: number, z: number): boolean {
    const [fx, fz, ex, ez] = this.end;
    const on = (x - fx) * ex + (z - fz) * ez,
      side = (z - fz) * ex - (x - fx) * ez;
    return on < CLEAR_M + 1 && side > -4 && side < (on > 8 ? 10 : 4);
  }

  private onLine(s: number, out: SlalomPlace): void {
    const { line, a, b } = this;
    const reach = Math.max(0.01, Math.min(BEND_M, s, line.total - s));
    line.at(s - reach, a);
    line.at(s + reach, b);
    out.x = (a[0] + b[0]) / 2;
    out.z = (a[1] + b[1]) / 2;
    out.yaw = yawOf(b[0] - a[0], b[1] - a[1]);
  }
}
