/**
 * Rules of the ice slalom: on some days the village marks a course of cone gates on the frozen lake for anyone with a
 * car or snowmobile. Everyone in the room sees the same days and the same course (both are pure functions of the world
 * clock and the lake), the run is timed on the client and the result goes on a shared board. Plain numbers, no
 * three.js, so a Node test can run it.
 */
import { hash01 } from "../npc/rng";
import { pointInPoly, shoreDist, thicknessAt, type LakeInfo } from "../sim/iceField";

/** the first day with a course, and the share of later days that have one */
export const FIRST_DAY = 2;
export const DAY_ODDS = 0.35;
/** game minutes the course stands (8 real minutes: a game minute is 2 real seconds) */
export const OPEN_MIN = 240;
const START_FROM = 10 * 60;
const START_SPAN = 180;
const SEED = 0x1ce5;

/** gates including the start; metres between them, sideways swing, cone offset from the gate centre, pass radius */
export const GATES = 9;
export const SPACING = 24;
export const SWING = 7;
export const CONE_OFF = 4.4;
export const PASS_R = 4.4;
/** ice thickness (cm) every gate, the cones' sides and the run-out must have, and the shore margin (m) */
export const SAFE_CM = 30;
export const SHORE_M = 14;
/** a run is dropped after this long, or when the car is this far from the course */
export const MAX_S = 90;
export const LOST_M = 70;
/** fastest run that counts for the board and the time that pays the prize */
export const PAR_S = 24;
export const PRIZE_EURO = 30;
export const PRIZE_FUN = 5;

/**
 * Only vehicles the lake's ice carries run the course: the sim (sim/ice.ts) asks 19 cm of ice for a snowmobile and 46 cm
 * for a car, and the lake is 30 to 45 cm. A heavier one would crack it and go under, so it gets a hint instead.
 */
export const LIGHT_KINDS: readonly string[] = ["snowmobile", "kicksled"];
export const lightEnough = (kind: string): boolean => LIGHT_KINDS.includes(kind);

export interface Window {
  day: number;
  start: number;
  end: number;
}

export interface Course {
  /** gate centres in driving order, the first is the start line and the last the finish */
  gates: [number, number][];
  /** unit vector along the course, and the one across it (cones stand at ± CONE_OFF along this) */
  dir: [number, number];
  side: [number, number];
}

/** The course open at world minute `t` (Day 1 00:00 = 0), or null. */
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

/** Whether ice at (x, z) is thick enough, inside the lake and away from the shore. */
export function safeAt(L: LakeInfo, x: number, z: number): boolean {
  return pointInPoly(x, z, L.lake.outline) && shoreDist(x, z, L.lake.outline).d >= SHORE_M && thicknessAt(L, x, z).t >= SAFE_CM;
}

/**
 * Lay the course out on a lake: the candidate nearest `near` whose every gate, cone and run-out is on safe ice, tried in
 * 16 headings. Null when the lake has no room (then the event simply does not happen there).
 */
export function layout(L: LakeInfo, near: { x: number; z: number }): Course | null {
  let found: { c: Course; d: number } | null = null;
  const N = 9;
  for (let i = 0; i <= N; i++) {
    for (let j = 0; j <= N; j++) {
      const ox = L.minX + ((L.maxX - L.minX) * (i + 0.5)) / (N + 1);
      const oz = L.minZ + ((L.maxZ - L.minZ) * (j + 0.5)) / (N + 1);
      const d = Math.hypot(ox - near.x, oz - near.z);
      if (found && d >= found.d) continue;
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

/** A run starts when the car reaches the start gate. */
export const atGate = (c: Course, i: number, x: number, z: number): boolean => Math.hypot(c.gates[i][0] - x, c.gates[i][1] - z) <= PASS_R;

/**
 * One step of a run: `gate` is the next gate to pass. Returns "done" after the finish, "lost" when the run is dropped
 * (too slow, or driven away from the course) and null otherwise.
 */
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

/** Money for a run: only a run at or under par pays. */
export const prizeFor = (t: number): number => (t <= PAR_S ? PRIZE_EURO : 0);

/** The time as the prompt line shows it. */
export const fmt = (t: number): string => t.toFixed(1) + " s";
