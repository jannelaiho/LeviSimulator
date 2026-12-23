import { clamp, clamp01, smooth } from "../../math.ts";

/** A straight flight of steps. `x`, `z` is the middle of the edge it starts from and `ux`, `uz` the way it runs; `rise` is negative where that way leads down. */
export interface Flight {
  x: number;
  z: number;
  ux: number;
  uz: number;
  half: number;
  run: number;
  foot: number;
  rise: number;
  steps: number;
}
export type FlightAt = (x: number, y: number, z: number) => Flight | null;

export const STEP_RISE = 0.18;
export const stepsIn = (rise: number): number => Math.max(2, Math.round(rise / STEP_RISE));

/** How far a level foot reaches ahead of and behind its ankle, and how high the ankle stands over the sole. */
export const HEEL = 0.088;
export const TOE = 0.212;
export const SOLE = 0.108;
const FOOT_MIDDLE = (TOE - HEEL) / 2;

/** A foot in the air has left its step until it is this far on its way, and then makes for the next. */
export const AIMS_FROM = 0.45;
/** A step this far from the foot that stands on it, in metres, is not its own any more. */
const FAR = 0.3;
const GRIP_S = 0.1;
const FOLLOW = 14;
/** Somebody this many metres off the flight has been moved, not walked. */
const STRAYED = 1;

/** The step a foot stands on or left last, and how firmly, 0 to 1. */
interface Hold {
  step: number;
  held: boolean;
  grip: number;
  /** From where the foot would stand on level ground to the middle of the step, in metres. */
  off: number;
}
const newHold = (): Hold => ({ step: 0, held: false, grip: 0, off: 0 });

/** Somebody's feet on a flight: `on` is 0 to 1, `ahead` and `right` how much of the flight lies that way, `at` how far along it the body is. */
export interface Treads {
  flight: Flight | null;
  on: number;
  ahead: number;
  right: number;
  at: number;
  y: number;
  scale: number;
  dt: number;
  leftFoot: Hold;
  rightFoot: Hold;
}
export const newTreads = (): Treads => ({ flight: null, on: 0, ahead: 0, right: 0, at: 0, y: 0, scale: 1, dt: 0, leftFoot: newHold(), rightFoot: newHold() });

export function feelSteps(t: Treads, flightAt: FlightAt | null | undefined, x: number, y: number, z: number, yaw: number, scale: number, dt: number): void {
  const here = flightAt?.(x, y, z) ?? null;
  const k = 1 - Math.exp(-FOLLOW * dt);
  if (here !== t.flight) {
    t.on -= t.on * k;
    if (t.on < 0.04 || !t.flight) {
      t.flight = here;
      t.on = 0;
      t.leftFoot.grip = t.rightFoot.grip = 0;
      t.leftFoot.held = t.rightFoot.held = false;
    }
  } else if (here) t.on += (1 - t.on) * k;
  const f = t.flight;
  if (!f) return;
  t.at = (x - f.x) * f.ux + (z - f.z) * f.uz;
  if (t.at < -STRAYED || t.at > f.run + STRAYED || Math.abs(y - f.foot - f.rise * clamp01(t.at / f.run)) > STRAYED) {
    t.flight = null;
    t.on = 0;
    return;
  }
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  t.ahead = -s * f.ux - c * f.uz;
  t.right = c * f.ux - s * f.uz;
  t.y = y;
  t.scale = scale;
  t.dt = dt;
}

export const FOOT = { ahead: 0, rise: 0 };

/** Where the level sole of a foot tilted by `a` (heel up is negative) is: ahead of its ankle, and how high the ankle stands over it. */
const soleAhead = (a: number): number => (a < 0 ? -TOE + TOE * Math.cos(a) + SOLE * Math.sin(a) : HEEL - HEEL * Math.cos(a) + SOLE * Math.sin(a));
export const ankleOver = (a: number): number => (a < 0 ? -TOE * Math.sin(a) : HEEL * Math.sin(a)) + SOLE * Math.cos(a);

function take(h: Hold, stands: number, swing: number, deep: number, steps: number, dt: number): void {
  const flying = swing > 0.001 && swing < AIMS_FROM;
  if (h.held) h.held = !flying && Math.abs(h.step * deep - stands) < FAR;
  else if (!flying && h.grip === 0) {
    h.held = true;
    h.step = clamp(Math.round(stands / deep), 0, steps);
  }
  if (h.held) h.off = (h.step === 0 && stands < 0) || (h.step === steps && stands > steps * deep) ? 0 : h.step * deep - stands;
  h.grip = clamp01(h.grip + (h.held ? dt : -dt) / GRIP_S);
}

/** Lifts one foot onto the steps: `ankle` is how far ahead of the body it is, `swing` and `plant` as in a Pose. */
export function onStep(t: Treads, f: Flight, h: Hold, ankle: number, side: number, tilt: number, swing: number, plant: number): void {
  const deep = f.run / f.steps;
  const across = t.at + side * t.right * t.scale;
  const at = across + (ankle + soleAhead(tilt) + FOOT_MIDDLE) * t.ahead * t.scale;
  take(h, swing > 0.001 ? across + (plant + FOOT_MIDDLE) * t.ahead * t.scale : at, swing, deep, f.steps, t.dt);
  const grip = smooth(h.grip);
  const inside = at > 0 && at < f.run ? 1 : 0;
  const swings = f.foot + f.rise * clamp01(at / f.run) + (inside * Math.abs(f.rise)) / f.steps / 2;
  const rests = f.foot + (f.rise * h.step) / f.steps;
  FOOT.ahead = ((grip * t.on * h.off) / t.scale) * t.ahead;
  FOOT.rise = ((swings + (rests - swings) * grip - t.y) / t.scale) * t.on;
}
