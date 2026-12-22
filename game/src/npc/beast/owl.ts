import { Color } from "three";
import { birdPose, birdSolver, glance, type BirdHabit, type BirdState } from "./birdPose";
import type { Coat } from "./coats";
import type { BeastPose } from "./pose";

const coat = (...hex: string[]): Coat => hex.map((h) => new Color(h));
/** Great grey owl: smoke grey, ringed face, small yellow eyes. */
export const OWL_COATS: readonly Coat[] = [
  coat("#5f5a53", "#8d867b", "#cfc9bd", "#a39b8f", "#9a9285", "#1b1918", "#cbb455", "#e2b81f"),
  coat("#565350", "#837f79", "#cbc8c1", "#9a958d", "#938d84", "#191818", "#c4ae58", "#e8c12b"),
];

const HABIT: BirdHabit = {
  fit: { tilt: 1.15, roll: [0.645, 1.333, 1.727], root: 0, inner: 0.012, outer: 1.322, taper: [0.056, -0.129], arm: 0.4, shift: [-0.028, 0.045, -0.01] },
  rate: 9,
  swing: 0.6,
  middle: 0.12,
  glide: 0.1,
  heave: 0.035,
  neck: 0.62,
  head: 0.42,
  tailRest: 0.42,
  tailFly: 0.85,
  tailTurn: -0.14,
  step: 0,
  hop: 0,
  half: 0.13,
};
export const OWL_RATE = HABIT.rate;
export const solveOwl = birdSolver(HABIT.fit);

/** Sits still while only the head turns, far round, and now and then bobs to judge a distance. */
function perch(p: BeastPose, a: BirdState, t: number): void {
  const u = t + a.seed * 40;
  const look = glance(t, a.seed, 0.28);
  p.neckYaw += look * 0.5;
  p.headYaw += look * 0.85;
  p.headRoll += glance(t, a.seed + 0.5, 0.23) * 0.22;
  const bob = Math.max(0, Math.sin(u * 0.33) - 0.85) * 6;
  p.neck -= bob * (0.12 + 0.08 * Math.sin(u * 3.4));
  p.head += bob * 0.1;
}

export const owlPose = (p: BeastPose, a: BirdState, t: number): void => birdPose(p, a, t, HABIT, perch);
export const owlCoat = (seed: number): Coat => OWL_COATS[seed * 83 - Math.floor(seed * 83) < 0.5 ? 0 : 1];
