import { Color } from "three";
import { birdPose, birdSolver, glance, type BirdHabit, type BirdState } from "./birdPose";
import type { Coat } from "./coats";
import type { BeastPose } from "./pose";

const coat = (...hex: string[]): Coat => hex.map((h) => new Color(h));
/** Winter white: a cock with a black line through the eye and a red comb, and a hen without either. */
export const PTARMIGAN_COATS: readonly Coat[] = [
  coat("#f3f3f0", "#d3d7dd", "#f8f8f6", "#17161a", "#e6e5e0", "#1b1a1d", "#1d1c1e", "#b3261c"),
  coat("#f1f0ec", "#d5d6d8", "#f6f5f2", "#efeeea", "#e4e2dc", "#211f21", "#242224", "#e9d5cd"),
];

const HABIT: BirdHabit = {
  fit: { tilt: 0.16, roll: [0.904, 1.069, 1.1], root: 0, inner: 0.648, outer: 1.525, taper: [-0.278, -0.2], arm: 0.433, shift: [-0.009, 0.021, -0.008] },
  rate: 44,
  swing: 0.72,
  middle: 0.12,
  glide: -0.16,
  heave: 0.008,
  neck: -0.3,
  head: 0.2,
  tailRest: 0.28,
  tailFly: 0.7,
  tailTurn: 0.12,
  step: 0.42,
  hop: 0.02,
  half: 0.085,
};
export const PTARMIGAN_RATE = HABIT.rate;
export const solvePtarmigan = birdSolver(HABIT.fit);

/** It feeds on birch buds and tips the whole of itself down to them; between bites it stretches up to look. */
function ground(p: BeastPose, a: BirdState, t: number): void {
  const down = Math.min(1, Math.max(0, -a.pitch / 0.4));
  const u = t + a.seed * 40;
  const wary = Math.max(0, Math.sin(u * 0.37)) * (1 - down);
  p.neck += wary * 0.28 - down * (1.15 + 0.2 * Math.sin(u * 13));
  p.head += -wary * 0.22 - down * 0.35;
  p.hips += wary * 0.1;
  p.headYaw += glance(t, a.seed) * 0.8 * (1 - down);
  p.tail += 0.12 * down;
}

export const ptarmiganPose = (p: BeastPose, a: BirdState, t: number): void => birdPose(p, a, t, HABIT, ground);
export const ptarmiganCoat = (seed: number): Coat => PTARMIGAN_COATS[seed * 53 - Math.floor(seed * 53) < 0.55 ? 0 : 1];
