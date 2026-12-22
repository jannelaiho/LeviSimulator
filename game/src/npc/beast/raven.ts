import { Color } from "three";
import { birdPose, birdSolver, glance, hop, type BirdHabit, type BirdState } from "./birdPose";
import type { Coat } from "./coats";
import type { BeastPose } from "./pose";

const coat = (...hex: string[]): Coat => hex.map((h) => new Color(h));
/** Blue-black, and a first-winter bird with browner wings. */
export const RAVEN_COATS: readonly Coat[] = [
  coat("#1b1d27", "#343a50", "#4a5060", "#171920", "#1c1b1f", "#0a0a0c", "#26262c", "#1a1210"),
  coat("#1a1818", "#2f2b2d", "#3a3638", "#131214", "#1b191a", "#090808", "#1f1d1e", "#2a2420"),
];

const HABIT: BirdHabit = {
  fit: { tilt: 0.3, roll: [0.771, 1.134, 1.262], root: 0, inner: 0.275, outer: 1.517, taper: [-0.002, -0.006], arm: 0.158, shift: [0.006, 0.02, -0.02] },
  rate: 16,
  swing: 0.62,
  middle: 0.16,
  glide: 0.1,
  heave: 0.02,
  neck: -0.35,
  head: 0.12,
  tailRest: 0.3,
  tailFly: 0.62,
  tailTurn: 0.18,
  step: 0,
  hop: 0.06,
  half: 0.075,
};
export const RAVEN_RATE = HABIT.rate;
export const solveRaven = birdSolver(HABIT.fit);

function ground(p: BeastPose, a: BirdState, t: number): void {
  const u = t + a.seed * 40;
  p.headYaw = glance(t, a.seed) * 0.7;
  p.headRoll = glance(t, a.seed + 0.4, 0.5) * 0.25;
  // it moves by sliding towards its next spot, so the hops are counted along what is left of the way
  const left = a.state === "ground" ? Math.min(3, Math.hypot(a.tx - a.x, a.tz - a.z)) : 0;
  if (left > 0.12) hop(p, HABIT, Math.abs(Math.sin((left * Math.PI) / 0.32)));
  const croak = ease(Math.sin(u * 0.43));
  const eat = left < 0.12 ? ease(Math.sin(u * 0.61 + 2)) * (1 - croak) : 0;
  const peck = eat * (0.5 + 0.5 * Math.sin(u * 7));
  p.hips -= eat * 0.5 + croak * 0.1;
  p.neck -= eat * 0.75 + peck * 0.25 + croak * 0.3;
  p.head -= eat * 0.35 - croak * 0.25;
  p.headYaw *= 1 - eat;
  p.tail += eat * 0.2;
  p.jaw = croak * Math.max(0, Math.sin(u * 5)) * 0.4 + peck * 0.15;
}
const ease = (v: number): number => Math.min(1, Math.max(0, (v - 0.8) * 8));

export const ravenPose = (p: BeastPose, a: BirdState, t: number): void => birdPose(p, a, t, HABIT, ground);
export const ravenCoat = (seed: number): Coat => RAVEN_COATS[seed * 97 - Math.floor(seed * 97) < 0.75 ? 0 : 1];
