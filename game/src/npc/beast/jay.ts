import { Color } from "three";
import { birdPose, birdSolver, glance, type BirdHabit, type BirdState } from "./birdPose";
import type { Coat } from "./coats";
import type { BeastPose } from "./pose";

const coat = (...hex: string[]): Coat => hex.map((h) => new Color(h));
/** Siberian jay: grey-brown, sooty cap, rust on rump, tail and wings. */
export const JAY_COATS: readonly Coat[] = [
  coat("#6f6860", "#8c847b", "#c9bba4", "#3b322d", "#1d1b1b", "#100f10", "#211f20", "#b0581f"),
  coat("#787067", "#968d82", "#d2c5af", "#463b34", "#211f1e", "#121111", "#252223", "#a8602c"),
];

const HABIT: BirdHabit = {
  fit: { tilt: 0.36, roll: [0.917, 1.02, 1.1], root: 0.165, inner: 0.477, outer: 1.454, taper: [0.084, 0.066], arm: 0.289, shift: [0.012, 0.015, 0.01] },
  rate: 34,
  swing: 0.75,
  middle: 0.12,
  glide: 0.06,
  heave: 0.01,
  neck: -0.2,
  head: 0,
  tailRest: 0.3,
  tailFly: 0.8,
  tailTurn: 0.14,
  step: 0,
  hop: 0.03,
  half: 0.045,
};
export const JAY_RATE = HABIT.rate;
export const solveJay = birdSolver(HABIT.fit);

/** Curious: the head tips to one side and then the other, the tail flicks as it settles. */
function ground(p: BeastPose, a: BirdState, t: number): void {
  const u = t + a.seed * 40;
  p.headYaw += glance(t, a.seed, 1.6) * 0.9;
  p.headRoll += glance(t, a.seed + 0.3, 1.1) * 0.5;
  p.neck += glance(t, a.seed + 0.6, 0.8) * 0.18;
  const bow = Math.max(0, glance(t, a.seed + 0.8, 0.7) - 0.35);
  p.hips -= bow * 0.6;
  p.neck -= bow * 0.5;
  p.head -= bow * 0.3;
  p.tail += bow * 0.5 + Math.max(0, Math.sin(u * 0.9) - 0.9) * Math.sin(u * 22) * 2.2;
}

export const jayPose = (p: BeastPose, a: BirdState, t: number): void => birdPose(p, a, t, HABIT, ground);
export const jayCoat = (seed: number): Coat => JAY_COATS[seed * 71 - Math.floor(seed * 71) < 0.6 ? 0 : 1];
