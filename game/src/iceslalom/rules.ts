import { hash01 } from "../npc/rng";
import { pointInPoly, shoreDist, thicknessAt, type LakeInfo } from "../sim/iceField";

export const FIRST_DAY = 2;
export const DAY_ODDS = 0.35;
export const OPEN_MIN = 240;
const START_FROM = 10 * 60;
const START_SPAN = 180;
const SEED = 0x1ce5;

export const GATES = 9;
export const SPACING = 24;
export const SWING = 7;
export const CONE_OFF = 4.4;
export const PASS_R = 4.4;
export const SAFE_CM = 30;
export const SHORE_M = 14;
export const MAX_S = 90;
export const LOST_M = 70;
export const PAR_S = 24;
export const KICKSLED_PAR_S = 36;
export const PRIZE_EURO = 30;
export const PRIZE_FUN = 5;

export const LIGHT_KINDS: readonly string[] = ["snowmobile", "kicksled"];
export const lightEnough = (kind: string): boolean => LIGHT_KINDS.includes(kind);

export interface Window {
  day: number;
  start: number;
  end: number;
}

export interface Course {
  gates: [number, number][];
  dir: [number, number];
  side: [number, number];
}

export function windowAt(t: number): Window | null {
  const day = Math.floor(t / 1440) + 1;
  if (day < FIRST_DAY || hash01(day, SEED) >= DAY_ODDS) return null;
  const start = (day - 1) * 1440 + START_FROM + Math.floor(hash01(day, SEED, 1) * START_SPAN);
  return t >= start && t < start + OPEN_MIN ? { day, start, end: start + OPEN_MIN } : null;
}

const gateAt = (ox: number, oz: number, dx: number, dz: number, i: number): [number, number] => {
  const swing = i === 0 || i === GATES - 1 ? 0 : (i % 2 === 0 ? 1 : -1) * SWING;
  return [ox + dx * i * SPACING - dz * swing, oz + dz * i * SPACING + dx * swing];
};

export function safeAt(L: LakeInfo, x: number, z: number): boolean {
  return pointInPoly(x, z, L.lake.outline) && shoreDist(x, z, L.lake.outline).d >= SHORE_M && thicknessAt(L, x, z).t >= SAFE_CM;
}

/** Looks for the course a small step at a time: the whole search is too long for one frame. */
export function* layoutSteps(L: LakeInfo, near: { x: number; z: number }): Generator<undefined, Course | null> {
  let found: { c: Course; d: number } | null = null;
  const N = 9;
  for (let i = 0; i <= N; i++) {
    for (let j = 0; j <= N; j++) {
      const ox = L.minX + ((L.maxX - L.minX) * (i + 0.5)) / (N + 1);
      const oz = L.minZ + ((L.maxZ - L.minZ) * (j + 0.5)) / (N + 1);
      const d = Math.hypot(ox - near.x, oz - near.z);
      if (found && d >= found.d) continue;
      yield;
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const dx = Math.cos(a),
          dz = Math.sin(a);
        const c = tryCourse(L, ox, oz, dx, dz);
        if (c) {
          found = { c, d };
          break;
        }
      }
    }
  }
  return found?.c ?? null;
}

export function layout(L: LakeInfo, near: { x: number; z: number }): Course | null {
  const steps = layoutSteps(L, near);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

function tryCourse(L: LakeInfo, ox: number, oz: number, dx: number, dz: number): Course | null {
  const gates: [number, number][] = [];
  for (let i = 0; i < GATES; i++) gates.push(gateAt(ox, oz, dx, dz, i));
  const sx = -dz,
    sz = dx;
  const probe = (x: number, z: number): boolean =>
    safeAt(L, x, z) && safeAt(L, x + sx * (CONE_OFF + 4), z + sz * (CONE_OFF + 4)) && safeAt(L, x - sx * (CONE_OFF + 4), z - sz * (CONE_OFF + 4));
  for (const [x, z] of gates) if (!probe(x, z)) return null;
  // thin patches can sit between two safe gates: sample the line itself every 4 m
  for (let i = 1; i < GATES; i++) {
    const [ax, az] = gates[i - 1];
    const [bx, bz] = gates[i];
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 4);
    for (let k = 1; k < n; k++) if (!probe(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n)) return null;
  }
  // run-out past the finish and a roll-in before the start
  const last = gates[GATES - 1];
  if (!safeAt(L, last[0] + dx * 25, last[1] + dz * 25) || !safeAt(L, ox - dx * 18, oz - dz * 18)) return null;
  return { gates, dir: [dx, dz], side: [sx, sz] };
}

export type Run = { gate: number; t: number };

export const atGate = (c: Course, i: number, x: number, z: number): boolean => Math.hypot(c.gates[i][0] - x, c.gates[i][1] - z) <= PASS_R;

export function stepRun(c: Course, run: Run, x: number, z: number, dt: number): "done" | "lost" | null {
  run.t += dt;
  if (run.t > MAX_S) return "lost";
  if (atGate(c, run.gate, x, z)) {
    run.gate++;
    if (run.gate >= GATES) return "done";
  }
  let far = true;
  for (const g of c.gates) if (Math.hypot(g[0] - x, g[1] - z) <= LOST_M) far = false;
  return far ? "lost" : null;
}

export const parFor = (kind: string): number => (kind === "kicksled" ? KICKSLED_PAR_S : PAR_S);

export const prizeFor = (t: number, kind: string): number => (t <= parFor(kind) ? PRIZE_EURO : 0);

export const fmt = (t: number): string => t.toFixed(1) + " s";
