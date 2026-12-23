import type { Euler, Vector3 } from "three";
import type { BeastPose } from "./pose";
import { clamp01, smooth } from "../../math.ts";

export const TAU = Math.PI * 2;
export { clamp01 };

type FrontHind = readonly [number, number];
/** One stride: legs are front left, front right, hind left, hind right. */
export interface Gait {
  /** Where in the stride each foot lands, 0..1. */
  lands: readonly [number, number, number, number];
  /** Share of the stride a foot stays on the ground. */
  duty: FrontHind;
  /** Leg angle as the foot lands, and as it leaves. */
  ahead: FrontHind;
  behind: FrontHind;
  lift: FrontHind;
  /** How much a swinging leg hangs from the body instead of keeping to the ground. */
  free: number;
}

/** Leg lengths of ground that pass under an animal in one stride of this gait: what its planted feet push back. */
export const covers = (g: Gait): number =>
  0.5 * ((Math.tan(g.ahead[0]) + Math.tan(g.behind[0])) / g.duty[0] + (Math.tan(g.ahead[1]) + Math.tan(g.behind[1])) / g.duty[1]);

/** Adds `k` of a gait to the legs, so that two gaits can be blended. */
export function addGait(p: BeastPose, g: Gait, phase: number, k: number): void {
  if (k < 0.001) return;
  for (let i = 0; i < 4; i++) {
    const L = p.legs[i];
    const h = i < 2 ? 0 : 1;
    const duty = g.duty[h];
    const span = g.ahead[h] + g.behind[h];
    let u = phase - g.lands[i];
    u -= Math.floor(u);
    if (u < duty) {
      const from = Math.tan(g.ahead[h]);
      L.a += k * Math.atan(from - ((from + Math.tan(g.behind[h])) * u) / duty);
    } else {
      const w = (u - duty) / (1 - duty);
      const up = Math.sin(Math.PI * w);
      L.a += k * (span * smooth(w) - g.behind[h]);
      L.l += k * g.lift[h] * up;
      L.plant -= k * g.free * up;
    }
  }
}

/** Sets the neck, head and tail to angles against the ground, whatever the back is doing. */
export function carry(p: BeastPose, neck: number, head: number, tail: number): void {
  p.neck = neck - p.hips - p.chest;
  p.head = head - neck;
  p.tail = tail - p.hips;
}

/** 1 at `at` in the stride, -1 half a stride later. */
export const beat = (phase: number, at: number): number => Math.cos((phase - at) * TAU);

/** A back arches far more than it hollows: -1..1 in, less below 0. */
export const arch = (v: number): number => (v > 0 ? v : v * 0.35);

/** Height of a jump that takes off at `from` and lands a stride later, 0..1. */
export function flight(phase: number, from: number): number {
  let u = phase - from;
  u -= Math.floor(u);
  const w = u / (1 - from);
  return w < 1 ? 4 * w * (1 - w) : 0;
}

/** Quick flicks of one ear now and then, 0..1. */
export const flick = (t: number, i: number): number => Math.max(0, Math.sin(t * (1.1 + i * 0.23) + i * 2) - 0.93) * 14;

export function limp(p: BeastPose, seed: number): void {
  p.neck = -0.2;
  p.head = -0.15;
  p.headRoll = 0.25;
  p.tail = 0.25;
  p.earBack[0] = p.earBack[1] = 0.6;
  for (let k = 0; k < 4; k++) {
    const L = p.legs[k];
    L.plant = 0;
    L.a = (k < 2 ? 0.25 : -0.3) + 0.22 * Math.sin(seed * 9 + k * 2.4);
    L.l = 0.12;
  }
}

/** A dead animal lies on its side on the snow, not half in it. */
export function lay(at: Vector3, lean: Euler, height: number): void {
  at.y += height * Math.min(1, Math.abs(lean.z));
}
