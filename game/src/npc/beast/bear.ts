import { strideLeg } from "../deerGait";
import { coat } from "./coats";
import { resetBeastPose, type BeastPose } from "./pose";

const TAU = Math.PI * 2;
/** The two legs of a side swing almost together, so a walking bear rolls from side to side. */
const PACE = [0.14, 0.64, 0, 0.5];
const BOUND = [0.5, 0.6, 0.02, 0.1];
const LEG = { a: 0, l: 0 };
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

export const BEAR_COAT = coat("#8a6847", "#523a28", "#a78b6b", "#4a3424", "#33241a", "#120f0d", "#b5a68c", "#0f0d0c");

export interface BearMood {
  /** Stride position, 0..1. */
  phase: number;
  v: number;
  time: number;
  seed: number;
  headPitch: number;
  headYaw: number;
  rear: number;
  sit: number;
  roll: number;
  kicking: boolean;
  /** Position in a paw swipe, 0..1, or below 0. */
  swipe: number;
}

const running = (v: number): number => clamp01((v - 2.5) / 4);
/** Metres a bear covers in one stride at this speed: what its planted feet pass under it. */
export const bearStride = (v: number): number => (1.2 + 1.4 * running(v)) * Math.min(1, Math.max(0.3, v / 1.2));

export function bearPose(p: BeastPose, m: BearMood): BeastPose {
  resetBeastPose(p);
  const run = running(m.v);
  const walk = clamp01(m.v / 1.2);
  const still = (1 - walk) * (1 - m.roll);
  const t = m.time + m.seed * 13;
  const ph = m.phase * TAU;
  for (let k = 0; k < 4; k++) {
    const L = p.legs[k];
    let u = m.phase + PACE[k];
    strideLeg(u - Math.floor(u), 0.62, 0.6, LEG);
    let a = LEG.a * (1 - run);
    let l = LEG.l * (1 - run) * 0.5;
    u = m.phase + BOUND[k];
    strideLeg(u - Math.floor(u), 0.4, 0.85, LEG);
    a += LEG.a * run;
    l += LEG.l * run * 0.85;
    L.a = a * walk;
    L.l = l * walk;
    L.out = 0.03 * walk * (1 - run);
  }
  const amble = walk * (1 - run);
  p.lower = 0.02 * walk - 0.05 * run * Math.sin(ph + 1.2);
  p.hips = 0.014 * Math.sin(t * 1.6) + 0.13 * run * Math.sin(ph);
  p.chest = -0.17 * run * Math.sin(ph + 0.7);
  p.chestYaw = 0.07 * amble * Math.sin(ph);
  p.neck = -0.24 * amble - 0.05 * run + 0.12 * run * Math.sin(ph + 2.4) - m.headPitch * 0.75;
  p.head = 0.16 * amble - m.headPitch * 0.15;
  p.neckYaw = m.headYaw * 0.6 - 0.11 * amble * Math.sin(ph) + Math.sin(t * 0.37) * 0.09 * still;
  p.headYaw = m.headYaw * 0.4;
  p.headRoll = 0.05 * amble * Math.sin(ph + 0.6);
  p.jaw = 0.05 + 0.05 * Math.max(run, m.rear) * (1 + Math.sin(t * 9));
  for (let i = 0; i < 2; i++) p.earBack[i] = 0.55 * run + Math.max(0, Math.sin(t * (0.8 + i * 0.3) + i) - 0.9) * 5 * still;
  if (m.sit > 0.01) sitDown(p, m.sit, t);
  if (m.rear > 0.01) standUp(p, m.rear * (1 - m.sit), t);
  if (m.swipe >= 0) swipe(p, m.swipe);
  if (m.headPitch > 0.3) p.jaw += 0.04 * Math.abs(Math.sin(t * 6));
  if (m.roll > 0.01) {
    const r = m.roll;
    p.neck = p.neck * (1 - r) - 0.15 * r;
    p.lower *= 1 - r;
    for (let k = 0; k < 4; k++) {
      const L = p.legs[k];
      const kick = Math.sin(m.time * 9 + k * 1.7) * 0.35 * (m.kicking ? 1 : 0.05);
      L.plant = 1 - r;
      L.a = L.a * (1 - r) + r * ((k < 2 ? 0.35 : 0.1) + kick + (k % 2) * 0.15);
      L.l = L.l * (1 - r) + r * (0.25 + Math.max(0, kick));
    }
  }
  return p;
}

function sitDown(p: BeastPose, s: number, t: number): void {
  const pitch = 0.86 * s;
  p.lower += 0.42 * s;
  p.hips += pitch;
  p.chest += 0.12 * s;
  p.neck -= 0.55 * s;
  p.head -= 0.3 * s;
  for (let k = 0; k < 4; k++) {
    const L = p.legs[k];
    L.plant = 1 - s;
    if (k < 2) {
      L.a = L.a * (1 - s) + s * (0.42 - pitch + 0.05 * Math.sin(t * 0.8 + k * 2));
      L.l = 0.25 * s;
      L.out = 0.1 * s;
    } else {
      L.a = L.a * (1 - s) + s * (1.32 - pitch);
      L.l = 0.35 * s;
      L.out = 0.32 * s;
    }
  }
}

function standUp(p: BeastPose, r: number, t: number): void {
  p.hips += 1.08 * r;
  p.chest += 0.2 * r;
  p.neck -= 0.75 * r;
  p.head -= 0.42 * r;
  for (let k = 0; k < 2; k++) {
    const L = p.legs[k];
    L.plant = 1 - Math.min(1, r * 3);
    L.a = L.a * (1 - r) + r * (-0.95 + 0.07 * Math.sin(t * 2 + k));
    L.l = Math.max(L.l * (1 - r), 0.42 * r);
    L.out = 0.1 * r;
  }
  for (let k = 2; k < 4; k++) p.legs[k].out += 0.12 * r;
}

function swipe(p: BeastPose, s: number): void {
  const raise = s < 0.45 ? s / 0.45 : s < 0.65 ? 1 - (s - 0.45) / 0.2 : 0;
  const strike = s < 0.45 ? 0 : s < 0.65 ? (s - 0.45) / 0.2 : 1 - (s - 0.65) / 0.35;
  const L = p.legs[1];
  L.plant = 0;
  L.a = 0.1 + raise * 1.75 + strike * 0.75;
  L.l = 0.3 * raise;
  L.out = 0.55 * raise - 0.6 * strike;
  p.chestYaw += -0.25 * raise + 0.35 * strike;
  p.neckYaw += 0.2 * raise - 0.25 * strike;
  p.jaw += 0.4 * Math.max(raise, strike);
}
