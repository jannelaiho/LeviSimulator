import { clamp } from "../sim/state";
import { angDiff } from "../npc/rng";

/** Everything here is in the race field's own metres: `s` along the course from the start line, `l` across it towards the betting stand, which is the open side. */
/** Where the reindeer is tied, a step up the course from its handler. */
export const HOME = { s: 34, l: 22.5 };
export const GROUND = { s0: -14, s1: 112, l0: 19, l1: 44 };
const LOOP = { s: 74, l: 32, rs: 24, rl: 10 };
const LOOP_AT_START = -2.6;

export const FLIGHT_R = 13;
/** An engine is minded from this much further off. */
export const LOUD = 1.5;
const TOO_CLOSE = 5;
export const RUSH_R = 9;
const RUSH_V = 3.2;
const PANIC_SECS = 1.5;
const LURE_R = 15;
export const CATCH_R = 3.6;
const EDGE = 6;
const BOLT_V = 8;
const CALM_AFTER = 22;

export type Mood = "loose" | "driven" | "panic" | "lured";

export interface Bolter {
  s: number;
  l: number;
  dir: number;
  v: number;
  mood: Mood;
  age: number;
  loop: number;
  panicT: number;
  jink: number;
  panics: number;
}

export interface Chaser {
  s: number;
  l: number;
  /** Something loud, such as a car or a snowmobile: it panics the deer from further off. */
  loud: boolean;
}

export const newBolter = (): Bolter => ({ s: HOME.s, l: HOME.l, dir: 0.4, v: 0, mood: "loose", age: 0, loop: LOOP_AT_START, panicT: 0, jink: 1, panics: 0 });

export function resetBolter(b: Bolter): void {
  Object.assign(b, newBolter());
}

const freeSpeed = (age: number): number => {
  if (age < 5) return BOLT_V;
  const tired = clamp((age - 5) / (CALM_AFTER - 5), 0, 1);
  return 5 - 3 * tired;
};

/** Puts a step that ran into a trunk or a wall right, given where it began. */
export type Slide = (b: Bolter, s0: number, l0: number, dt: number) => void;

/** `closing` is how fast the chaser is coming nearer in metres a second. Returns true when the deer has reached its handler. */
export function stepBolter(b: Bolter, dt: number, chaser: Chaser | null, closing: number, slide?: Slide): boolean {
  if (dt <= 0) return false;
  b.age += dt;
  b.panicT = Math.max(0, b.panicT - dt);
  const homeS = HOME.s - b.s,
    homeL = HOME.l - b.l;
  const home = Math.hypot(homeS, homeL);
  const awayS = chaser ? b.s - chaser.s : 0,
    awayL = chaser ? b.l - chaser.l : 0;
  const near = chaser ? Math.hypot(awayS, awayL) : Infinity;
  const flight = chaser?.loud ? FLIGHT_R * LOUD : FLIGHT_R;

  if (near < flight && b.panicT <= 0 && (chaser?.loud || near < TOO_CLOSE || (near < RUSH_R && closing > RUSH_V))) {
    b.panicT = PANIC_SECS;
    b.panics++;
    // breaks past whichever shoulder faces away from the handler, so rushing it always costs ground
    b.jink = awayS * homeL - awayL * homeS > 0 ? -1 : 1;
  }

  let toS: number, toL: number, want: number, turn: number;
  if (b.panicT > 0) {
    b.mood = "panic";
    const a = (near < Infinity ? Math.atan2(awayL, awayS) : b.dir) + b.jink * 1.1;
    toS = Math.cos(a);
    toL = Math.sin(a);
    want = 8.5;
    turn = 5;
  } else if (home < LURE_R && b.age > 8) {
    b.mood = "lured";
    toS = homeS / (home || 1);
    toL = homeL / (home || 1);
    want = near < flight ? 2.6 : 1.5;
    turn = 3;
  } else if (near < flight) {
    b.mood = "driven";
    toS = awayS / (near || 1);
    toL = awayL / (near || 1);
    want = 2 + 2.8 * clamp((flight - near) / (flight - TOO_CLOSE), 0, 1);
    turn = 3;
  } else {
    b.mood = "loose";
    want = freeSpeed(b.age);
    const aimS = LOOP.s + Math.cos(b.loop) * LOOP.rs,
      aimL = LOOP.l + Math.sin(b.loop) * LOOP.rl;
    toS = aimS - b.s;
    toL = aimL - b.l;
    const d = Math.hypot(toS, toL) || 1;
    if (d < 9) b.loop += 0.25;
    toS /= d;
    toL /= d;
    turn = 2.2;
  }

  toS += clamp((GROUND.s0 + EDGE - b.s) / EDGE, 0, 1) * 1.6 - clamp((b.s - GROUND.s1 + EDGE) / EDGE, 0, 1) * 1.6;
  toL += clamp((GROUND.l0 + 3 - b.l) / 3, 0, 1) * 1.6 - clamp((b.l - GROUND.l1 + EDGE) / EDGE, 0, 1) * 1.6;

  b.dir += clamp(angDiff(b.dir, Math.atan2(toL, toS)), -turn * dt, turn * dt);
  b.v += clamp(want - b.v, -6 * dt, 7 * dt);
  const s0 = b.s,
    l0 = b.l;
  b.s = clamp(b.s + Math.cos(b.dir) * b.v * dt, GROUND.s0, GROUND.s1);
  b.l = clamp(b.l + Math.sin(b.dir) * b.v * dt, GROUND.l0, GROUND.l1);
  slide?.(b, s0, l0, dt);
  return b.age > 8 && b.mood !== "panic" && Math.hypot(HOME.s - b.s, HOME.l - b.l) < CATCH_R;
}

/** Where it has got to by itself after `secs`, for a player who turns up in the middle of it. */
export function runAlone(b: Bolter, secs: number, slide?: Slide): void {
  resetBolter(b);
  for (let t = 0; t + 0.05 <= secs; t += 0.05) stepBolter(b, 0.05, null, 0, slide);
}

/** Trots or walks to a spot and stands there; true once it has arrived. */
export function goTo(b: Bolter, dt: number, s: number, l: number, speed: number, face: number, slide?: Slide): boolean {
  const ds = s - b.s,
    dl = l - b.l;
  const d = Math.hypot(ds, dl);
  const there = d < 0.25;
  const want = there ? 0 : Math.min(speed, 0.4 + d * 1.2);
  b.v += clamp(want - b.v, -8 * dt, 4 * dt);
  b.dir += clamp(angDiff(b.dir, there ? face : Math.atan2(dl, ds)), -3 * dt, 3 * dt);
  if (there) b.v = 0;
  else {
    const step = Math.min(d, b.v * dt);
    const s0 = b.s,
      l0 = b.l;
    b.s += (ds / d) * step;
    b.l += (dl / d) * step;
    slide?.(b, s0, l0, dt);
  }
  return there;
}

export const PAY_MIN = 25,
  PAY_MAX = 80;
export function catchPay(secsLeft: number, secsTotal: number, panics: number): number {
  const early = clamp(secsLeft / Math.max(1, secsTotal), 0, 1);
  return Math.round(clamp(35 + 60 * early - 5 * panics, PAY_MIN, PAY_MAX) / 5) * 5;
}

export const HELP_MIN_M = 6;
/** Enough for a share when whoever drove it furthest has left the room. */
export const FINISH_MIN_M = 0.5;
/** Half of what the one who drove it most gets. */
export function helperPay(gained: number, fullPay: number): number {
  return gained < HELP_MIN_M ? 0 : Math.round(fullPay / 10) * 5;
}
