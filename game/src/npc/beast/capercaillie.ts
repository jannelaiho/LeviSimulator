import { Color } from "three";
import { birdPose, birdSolver, glance, setTail, setWings, type BirdHabit, type BirdState } from "./birdPose";
import type { Coat } from "./coats";
import type { BeastPose } from "./pose";

const coat = (...hex: string[]): Coat => hex.map((h) => new Color(h));
/** The cock: slate grey, brown wings, a green shine on the breast. */
export const CAPERCAILLIE_COATS: readonly Coat[] = [
  coat("#3b3e46", "#54402f", "#dcd8cd", "#1c4f41", "#6d675f", "#141416", "#d9cda6", "#c4231a"),
  coat("#454750", "#4a3829", "#d6d1c4", "#1f4a46", "#66605a", "#171719", "#cfc198", "#b9291d"),
];

const HABIT: BirdHabit = {
  fit: { tilt: 0.33, roll: [0.815, 1.245, 1.355], root: 0, inner: 0.523, outer: 1.495, taper: [-0.196, -0.125], arm: 0.39, shift: [0.004, 0.019, -0.024] },
  rate: 28,
  swing: 0.66,
  middle: 0.12,
  glide: -0.12,
  heave: 0.02,
  neck: -0.75,
  head: 0.5,
  tailRest: 0.24,
  tailFly: 0.55,
  tailTurn: 0.15,
  step: 0.45,
  hop: 0.02,
  half: 0.125,
};
export const CAPERCAILLIE_RATE = HABIT.rate;
export const solveCapercaillie = birdSolver(HABIT.fit);

/** Struts and nibbles; now and then it stops to show off, bill to the sky, beard out and the tail up in a full fan. */
function ground(p: BeastPose, a: BirdState, t: number): void {
  const down = Math.min(1, Math.max(0, -a.pitch / 0.4));
  const u = t + a.seed * 40;
  const show = capercaillieShow(t, a.seed) * (1 - down);
  p.neck += 0.12 * (1 - down) - down * 1.25;
  p.head += -0.12 * (1 - down) - down * 0.2;
  p.headYaw += glance(t, a.seed, 0.6) * 0.7 * (1 - down) * (1 - show);
  if (show > 0) {
    p.neck += 0.22 * show;
    p.head += (0.28 + 0.04 * Math.sin(u * 9)) * show;
    p.jaw = Math.max(0, Math.sin(u * 9)) * 0.22 * show;
    p.hips += 0.1 * show;
    p.tail -= 1.4 * show;
    setTail(p, HABIT.tailRest + (1 - HABIT.tailRest) * show);
    setWings(p, 1 - 0.1 * show, -0.12 * show);
  }
}
/** 0..1, how far into its display it is: some seconds of every half minute. */
export function capercaillieShow(t: number, seed: number): number {
  const s = (Math.sin((t + seed * 90) * 0.21) - 0.62) * 9;
  return s <= 0 ? 0 : s >= 1 ? 1 : s * s * (3 - 2 * s);
}

export const capercailliePose = (p: BeastPose, a: BirdState, t: number): void => birdPose(p, a, t, HABIT, ground);
export const capercaillieCoat = (seed: number): Coat => CAPERCAILLIE_COATS[seed * 61 - Math.floor(seed * 61) < 0.6 ? 0 : 1];
