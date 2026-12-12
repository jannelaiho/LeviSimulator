/**
 * Ghost races: the pure half. A course is a downhill piste read from its top end to its bottom end; a run is the
 * player's path down it sampled four times a second; the ghost is the best stored run, replayed against the clock.
 * ghost.feature.ts feeds it the sim state and draws the result, so everything here can be tested without a browser.
 */
import type { PisteData, Pt } from "../types";
import { pisteTitle } from "../world/pisteLabel";

/** seconds between recorded samples */
export const SAMPLE_DT = 0.25;
/** numbers per sample: x, z, yaw, metres along the course, flags, lean */
export const STRIDE = 6;
/** a course is at least this long and falls at least this far, so a bunny slope is not a race */
export const MIN_LEN_M = 250;
export const MIN_DROP_M = 40;
/** metres around the top end where a run starts, and around the bottom end where it counts as finished */
export const START_R = 14;
export const FINISH_R = 20;
/** a run is dropped when the player is this far from the piste line for OFF_S seconds, or takes longer than MAX_S */
export const OFF_M = 40;
export const OFF_S = 6;
export const MAX_S = 900;
/** a position jump bigger than this between two frames (a teleport, a taxi) ends the run */
export const JUMP_M = 60;

export const F_TUCK = 1;
export const F_PLOUGH = 2;
export const F_BOARD = 4;

export interface Course {
  id: string;
  name: string;
  /** points from the top to the bottom */
  pts: Pt[];
  /** metres along the line at each point */
  cum: number[];
  len: number;
}

export interface Hit {
  /** metres along the course of the closest point */
  s: number;
  /** metres from the line */
  d: number;
}

export function buildCourse(p: PisteData, heightAt: (x: number, z: number) => number): Course | null {
  if (p.type !== "downhill" || p.area || p.points.length < 2) return null;
  const a = p.points[0];
  const b = p.points[p.points.length - 1];
  const down = heightAt(a[0], a[1]) >= heightAt(b[0], b[1]);
  const pts = down ? p.points : [...p.points].reverse();
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const len = cum[cum.length - 1];
  const top = pts[0];
  const bot = pts[pts.length - 1];
  if (len < MIN_LEN_M || heightAt(top[0], top[1]) - heightAt(bot[0], bot[1]) < MIN_DROP_M) return null;
  return { id: p.id, name: pisteTitle(p), pts, cum, len };
}

/** closest point of the course line to (x, z); fills and returns `out` */
export function project(c: Course, x: number, z: number, out: Hit): Hit {
  let best = Infinity;
  let bs = 0;
  for (let i = 0; i < c.pts.length - 1; i++) {
    const ax = c.pts[i][0];
    const az = c.pts[i][1];
    const dx = c.pts[i + 1][0] - ax;
    const dz = c.pts[i + 1][1] - az;
    const l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    const d = Math.hypot(x - (ax + dx * t), z - (az + dz * t));
    if (d < best) {
      best = d;
      bs = c.cum[i] + t * Math.sqrt(l2);
    }
  }
  out.s = bs;
  out.d = best;
  return out;
}

export function nearTop(c: Course, x: number, z: number): boolean {
  return Math.hypot(x - c.pts[0][0], z - c.pts[0][1]) < START_R;
}

/** one recorded run: how long it took and the samples (STRIDE numbers each, every SAMPLE_DT seconds) */
export interface Run {
  time: number;
  d: number[];
}

/** where the ghost is at time t: fills `out` (x, z, yaw, s, flags, lean) and returns false once the run is over */
export function ghostAt(r: Run, t: number, out: number[]): boolean {
  const n = r.d.length / STRIDE;
  if (n < 2) return false;
  const f = Math.max(0, t) / SAMPLE_DT;
  const i = Math.min(n - 2, Math.floor(f));
  const k = Math.min(1, f - i);
  const a = i * STRIDE;
  const b = a + STRIDE;
  out[0] = r.d[a] + (r.d[b] - r.d[a]) * k;
  out[1] = r.d[a + 1] + (r.d[b + 1] - r.d[a + 1]) * k;
  let dy = r.d[b + 2] - r.d[a + 2];
  dy -= Math.round(dy / (Math.PI * 2)) * Math.PI * 2;
  out[2] = r.d[a + 2] + dy * k;
  out[3] = r.d[a + 3] + (r.d[b + 3] - r.d[a + 3]) * k;
  out[4] = r.d[k < 0.5 ? a + 4 : b + 4];
  out[5] = r.d[a + 5] + (r.d[b + 5] - r.d[a + 5]) * k;
  return t <= r.time;
}

/** the time the ghost passed `s` metres along the course; the run's own end time when it never got that far */
export function ghostTimeAt(r: Run, s: number): number {
  const n = r.d.length / STRIDE;
  let prevS = r.d[3];
  for (let i = 1; i < n; i++) {
    const cs = r.d[i * STRIDE + 3];
    if (cs >= s) {
      const span = cs - prevS;
      return (i - 1 + (span > 0 ? (s - prevS) / span : 1)) * SAMPLE_DT;
    }
    if (cs > prevS) prevS = cs;
  }
  return r.time;
}

/** how far ahead (negative) or behind (positive) of the ghost a run is after `t` seconds at `s` metres */
export function gap(r: Run, t: number, s: number): number {
  return t - ghostTimeAt(r, s);
}

export function fmtTime(sec: number): string {
  const t = Math.max(0, sec);
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s < 10 ? "0" : ""}${s.toFixed(1)}`;
}

export function fmtGap(sec: number): string {
  const v = Math.round(sec * 10) / 10;
  return v === 0 ? "0.0" : `${v > 0 ? "+" : "−"}${Math.abs(v).toFixed(1)}`;
}

/** the player's own run, sampled while it goes on */
export class Recorder {
  d: number[] = [];
  private next = 0;
  start(): void {
    this.d = [];
    this.next = 0;
  }
  /** call every frame with the run clock; keeps one sample per SAMPLE_DT */
  push(t: number, x: number, z: number, yaw: number, s: number, flags: number, lean: number): void {
    if (t < this.next) return;
    this.next = Math.max(this.next + SAMPLE_DT, t - SAMPLE_DT);
    this.d.push(round(x, 1), round(z, 1), round(yaw, 2), round(s, 0), flags, round(lean, 2));
  }
  finish(t: number, x: number, z: number, yaw: number, s: number, flags: number, lean: number): Run {
    this.d.push(round(x, 1), round(z, 1), round(yaw, 2), round(s, 0), flags, round(lean, 2));
    // the last sample is the finish itself, off the grid; the replay clamps to it
    const n = this.d.length / STRIDE;
    return { time: t, d: n >= 2 ? this.d : [] };
  }
}

const round = (v: number, dp: number): number => {
  const k = 10 ** dp;
  return Math.round(v * k) / k;
};

export type Book = Record<string, Run>;

/** best runs per piste, as saved on this device */
export function parseBook(raw: string | null): Book {
  if (!raw) return {};
  try {
    const j = JSON.parse(raw) as Record<string, { t?: unknown; d?: unknown }>;
    const out: Book = {};
    for (const [id, r] of Object.entries(j)) {
      if (typeof r?.t !== "number" || !Array.isArray(r.d) || r.d.length < STRIDE * 2 || r.d.length % STRIDE) continue;
      if (!r.d.every((v) => typeof v === "number" && Number.isFinite(v))) continue;
      out[id] = { time: r.t, d: r.d as number[] };
    }
    return out;
  } catch {
    return {};
  }
}

export function stringifyBook(b: Book): string {
  const o: Record<string, { t: number; d: number[] }> = {};
  for (const [id, r] of Object.entries(b)) o[id] = { t: Math.round(r.time * 100) / 100, d: r.d };
  return JSON.stringify(o);
}
