import { MathUtils } from "three";

const smooth = (a: number, b: number, v: number) => MathUtils.smoothstep(v, a, b);

export function strideHz(v: number): number {
  v = Math.abs(v);
  return v <= 2 ? 0.45 + 0.35 * v : v <= 7 ? 1.15 + 0.1 * (v - 2) : 1.65 + 0.06 * (v - 7);
}
export function gaitW(v: number, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
  v = Math.abs(v);
  const w = 1 - smooth(1.8, 2.8, v),
    g = smooth(6.5, 8.5, v);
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
const DUTY = [0.62, 0.45, 0.36];
const AMP = [0.28, 0.42, 0.6];
/** one leg's swing angle (+ = hoof forward) and lift (0..1) at its cycle position u */
function leg(u: number, d: number, a: number, out: { a: number; l: number }): void {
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

export function sampleDeerLeg(phase: number, index: number, weights: readonly number[], out: { a: number; l: number }): void {
  out.a = 0;
  out.l = 0;
  for (let i = 0; i < 3; i++) {
    if (weights[i] < 1e-3) continue;
    const u = phase + OFF[i][index];
    leg(u - Math.floor(u), DUTY[i], AMP[i] * (index < 2 ? 1 : 0.92), stride);
    out.a += weights[i] * stride.a;
    out.l += weights[i] * stride.l;
  }
}
