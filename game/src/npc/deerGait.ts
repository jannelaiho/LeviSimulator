import { clamp01, smoothstep } from "../math.ts";

/** Strides a second. A faster reindeer mostly takes longer strides, not quicker ones. */
export function strideHz(v: number): number {
  v = Math.abs(v);
  return v <= 2 ? 0.25 + 0.55 * v : v <= 7 ? 1.35 + 0.13 * (v - 2) : 2 + 0.09 * (v - 7);
}
/** The same in radians, for a stride counted in turns of a circle. */
export const strideRad = (v: number): number => strideHz(v) * Math.PI * 2;

export function gaitW(v: number, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
  v = Math.abs(v);
  const w = 1 - smoothstep(1.8, 2.8, v),
    g = smoothstep(6.5, 8.5, v);
  out[0] = w;
  out[1] = Math.max(0, 1 - w - g);
  out[2] = g;
  return out;
}

const OFF = [
  [0.25, 0.75, 0, 0.5],
  [0, 0.5, 0.5, 0],
  [0.57, 0.45, 0, 0.12],
];
/** Share of a stride a foot stays down, for each gait at its slowest and fastest. */
const DUTY = [
  { from: 0.4, to: 2, slow: 0.7, fast: 0.6 },
  { from: 2, to: 6.5, slow: 0.5, fast: 0.32 },
  { from: 7, to: 12, slow: 0.3, fast: 0.2 },
];
/** Metres from the ground to where a front and a hind leg swing. */
const LEG_M = [0.79, 0.84];

export function strideLeg(u: number, d: number, a: number, out: { a: number; l: number }): void {
  if (u < d) {
    out.a = a * (1 - (2 * u) / d);
    out.l = 0;
  } else {
    const w = (u - d) / (1 - d);
    out.a = -a + 2 * a * (0.5 - 0.5 * Math.cos(Math.PI * w));
    out.l = Math.sin(Math.PI * w);
  }
}

const stride = { a: 0, l: 0 };

/** One leg of a reindeer at `v`. A foot on the ground passes exactly the ground the reindeer covers. */
export function sampleDeerLeg(phase: number, index: number, v: number, weights: readonly number[], out: { a: number; l: number }): void {
  v = Math.abs(v);
  out.a = 0;
  out.l = 0;
  const covers = v / strideHz(v) / LEG_M[index < 2 ? 0 : 1];
  for (let i = 0; i < 3; i++) {
    if (weights[i] < 1e-3) continue;
    const g = DUTY[i];
    const duty = g.slow + (g.fast - g.slow) * clamp01((v - g.from) / (g.to - g.from));
    const u = phase + OFF[i][index];
    strideLeg(u - Math.floor(u), duty, (covers * duty) / 2, stride);
    out.a += weights[i] * Math.atan(stride.a);
    out.l += weights[i] * stride.l;
  }
}
