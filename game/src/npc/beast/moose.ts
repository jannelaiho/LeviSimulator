import { strideLeg } from "../deerGait";
import { coat } from "./coats";
import { resetBeastPose, type BeastPose } from "./pose";

const TAU = Math.PI * 2;
const WALK = [0.25, 0.75, 0, 0.5];
const TROT = [0, 0.5, 0.5, 0];
const LEG = { a: 0, l: 0 };
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

export const MOOSE_COAT = coat("#231a15", "#3f3128", "#a3968a", "#473528", "#857b71", "#14100d", "#a8926c", "#0f0c0a");
/** Calves are redder. */
export const CALF_COAT = coat("#49301f", "#6a4830", "#b3a08a", "#6b4a34", "#8d7a68", "#1a1410", "#a8926c", "#120e0c");

/** Optional parts of the moose's body. */
const SPIKES = 1;
const FORKS = 2;
const BRISTLES = 4;
export const mooseWears = (antlers: number, hackle: number): number => (antlers === 1 ? SPIKES : antlers === 2 ? FORKS : 0) | (hackle > 0.45 ? BRISTLES : 0);

export interface MooseMood {
  /** Stride position, 0..1. */
  phase: number;
  v: number;
  time: number;
  seed: number;
  headPitch: number;
  headYaw: number;
  earBack: number;
  rear: number;
  /** On its side, 0..1, and whether the legs still kick. */
  roll: number;
  kicking: boolean;
  /** How far one front foot is lifted to stamp, 0..1. */
  stamp: number;
  /** Position in a front-foot kick, 0..1, or below 0. */
  kick: number;
  stumble: number;
}

const trotting = (v: number): number => clamp01((v - 2.4) / 2.5);
/** Metres a moose covers in one stride at this speed: what its planted feet pass under it. */
export const mooseStride = (v: number): number => (1.9 + 1.4 * trotting(v)) * Math.min(1, Math.max(0.3, v));

/** Everything a moose does. It never gallops: it walks, and past that it trots with high knees. */
export function moosePose(p: BeastPose, m: MooseMood): BeastPose {
  resetBeastPose(p);
  const run = trotting(m.v);
  const walk = clamp01(m.v);
  const t = m.time + m.seed * 17;
  const ph = m.phase * TAU;
  for (let k = 0; k < 4; k++) {
    const L = p.legs[k];
    let u = m.phase + WALK[k];
    strideLeg(u - Math.floor(u), 0.64, 0.5, LEG);
    let a = LEG.a * (1 - run);
    let l = LEG.l * (1 - run) * 0.62;
    u = m.phase + TROT[k];
    strideLeg(u - Math.floor(u), 0.46, 0.6, LEG);
    a += LEG.a * run;
    l += LEG.l * run * (k < 2 ? 1 : 0.8);
    L.a = a * walk;
    L.l = l * walk;
  }
  const still = (1 - walk) * (1 - m.roll);
  p.lower = 0.02 * walk - 0.045 * run * Math.cos(2 * ph);
  p.hips = 0.012 * Math.sin(t * 1.4) + 0.02 * walk * (1 - run) * Math.sin(2 * ph);
  p.neck = -m.headPitch * 0.95 + 0.05 * walk * (1 - run) * Math.sin(2 * ph + 0.8) - 0.1 * run;
  p.head = m.headPitch * (m.headPitch > 0.5 ? 0.45 : 0.1) + 0.18 * run;
  p.neckYaw = m.headYaw * 0.6 + Math.sin(t * 0.29) * 0.08 * still;
  p.headYaw = m.headYaw * 0.4;
  p.headRoll = Math.sin(t * 0.43) * 0.05 * still;
  const chew = Math.max(0, Math.sin(t * 0.33)) * still * (1 - m.earBack);
  p.jaw = chew * (0.5 + 0.5 * Math.sin(t * 5.5)) * 0.17;
  p.headYaw += chew * Math.sin(t * 5.5) * 0.03;
  for (let i = 0; i < 2; i++) {
    p.earBack[i] = Math.max(-0.4, m.earBack) + Math.max(0, Math.sin(t * (0.9 + i * 0.27) + i * 2.4) - 0.9) * 6 * still;
    p.earOut[i] = 0.14 * (1 - m.roll) * Math.sin(t * 0.7 + i * 2) + 0.35 * Math.max(0, m.earBack);
  }
  p.tail = 0.4 * run;
  if (m.stamp > 0) {
    p.legs[1].a += m.stamp * 0.4;
    p.legs[1].l = Math.max(p.legs[1].l, m.stamp * 0.75);
  }
  if (m.rear > 0.01) {
    const r = m.rear;
    p.hips += r * 0.52;
    p.neck += r * 0.12;
    p.head -= r * 0.4;
    for (let k = 0; k < 2; k++) {
      const L = p.legs[k];
      L.plant = 1 - Math.min(1, r * 3);
      L.a += r * (0.35 + 0.25 * k);
      L.l = Math.max(L.l, r * 0.8);
    }
  }
  if (m.kick >= 0) {
    const s = m.kick;
    const lift = s < 0.45 ? s / 0.45 : s < 0.6 ? 1 - (s - 0.45) / 0.15 : 0;
    const strike = s < 0.45 ? 0 : s < 0.6 ? (s - 0.45) / 0.15 : 1 - (s - 0.6) / 0.4;
    for (let k = 0; k < 2; k++) {
      const L = p.legs[k];
      L.a = (lift * 0.75 + strike * 0.95) * (0.85 + 0.15 * k);
      L.l = lift * 0.95 * (1 - strike) + 0.1;
      L.out = strike * 0.08;
    }
  }
  if (m.stumble > 0) for (let k = 0; k < 2; k++) p.legs[k].a += Math.sin(t * 5 + k * 2) * 0.16 * m.stumble;
  if (m.roll > 0.01) {
    const r = m.roll;
    p.neck = p.neck * (1 - r) - 0.25 * r;
    p.head = p.head * (1 - r) + 0.1 * r;
    p.lower *= 1 - r;
    for (let k = 0; k < 4; k++) {
      const L = p.legs[k];
      const kick = Math.sin(m.time * 8 + k * 1.9) * 0.35 * (m.kicking ? 1 : 0.06);
      L.plant = 1 - r;
      L.a = L.a * (1 - r) + r * ((k < 2 ? 0.25 : -0.05) + kick + (k % 2) * 0.12);
      L.l = L.l * (1 - r) + r * (0.22 + (k % 2) * 0.12 + Math.max(0, kick));
      L.out = r * (k % 2 ? 0.05 : -0.08);
    }
  }
  return p;
}
