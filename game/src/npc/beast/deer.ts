import { gaitW, sampleDeerLeg } from "../deerGait";
import { smoothstep } from "../../math.ts";
import { resetBeastPose, type BeastPose } from "./pose";

const TAU = Math.PI * 2;
const W: [number, number, number] = [0, 0, 0];
const LEG = { a: 0, l: 0 };
const LIE_DROP = 0.58;

/** Which antlers a reindeer wears, as bits of its body's optional parts. Uses the size steps a ridden one has on the wire, so every player sees the same. */
export function antlersOf(tint: number, scale: number): number {
  const h = (Math.max(0, Math.min(15, Math.round((scale - 0.7) / 0.025))) * 7 + tint * 13) % 16;
  if (h < 6) return 0b0011;
  if (h < 8) return 0b0001;
  if (h < 9) return 0b0010;
  if (h < 14) return 0b1100;
  return h < 15 ? 0b0100 : 0;
}

export interface DeerMood {
  /** Stride position, 0..1. */
  phase: number;
  v: number;
  time: number;
  seed: number;
  graze: number;
  /** Lean of the ground, so the head stays level on a slope. */
  slope?: number;
  /** 0 stands, 1 lies with its legs folded under it. */
  rest?: number;
}

/** Standing, digging for lichen, walking, trotting or galloping. */
export function deerPose(p: BeastPose, m: DeerMood): BeastPose {
  resetBeastPose(p);
  const w = gaitW(m.v, W);
  const moving = Math.min(1, Math.abs(m.v) / 1.2);
  const still = 1 - moving;
  const g = m.graze;
  const ph = m.phase * TAU;
  const t = m.time + m.seed * 31;
  for (let k = 0; k < 4; k++) {
    sampleDeerLeg(m.phase, k, m.v, w, LEG);
    p.legs[k].a = LEG.a;
    p.legs[k].l = LEG.l * Math.min(1, Math.abs(m.v) / 0.4) * (0.62 + 0.38 * w[2]);
  }
  const gallop = w[2] * moving;
  p.hips = 0.05 * gallop * Math.sin(ph + 0.6);
  p.chest = -0.1 * gallop * Math.sin(ph + 0.9);
  p.lower = 0.012 * moving + 0.045 * w[1] - 0.014 * moving * (w[0] + 2 * w[1]) * Math.cos(2 * ph);
  // a working reindeer carries its head level with its back, low when it walks, stretched out when it runs
  p.neck = -0.16 * moving * w[0] - 0.22 * w[1] - 0.3 * w[2] + 0.05 * Math.sin(2 * ph + 0.5) * moving * (w[0] + w[1]) + 0.1 * gallop * Math.sin(ph + 2.2);
  p.head = -p.neck * 0.55 + 0.02 * Math.sin(t * 1.3);
  const glance = Math.sin(t * 0.31) + Math.sin(t * 0.83 + 1);
  p.neckYaw = glance * 0.24 * still * (1 - g);
  p.headYaw = glance * 0.14 * still * (1 - g);
  p.headRoll = Math.sin(t * 0.47) * 0.06 * still;
  const chew = Math.max(0, Math.sin(t * 0.21)) * still * (1 - g);
  p.jaw = chew * (0.5 + 0.5 * Math.sin(t * 7)) * 0.16;
  if (g > 0) {
    p.neck += (-1.78 - p.neck) * g;
    p.head += (0.72 - p.head) * g;
    p.chest -= 0.1 * g;
    p.jaw += g * (0.5 + 0.5 * Math.sin(t * 8)) * 0.14;
    p.neckYaw += Math.sin(t * 0.4) * 0.14 * g;
    dig(p, t, g * still);
  }
  for (let i = 0; i < 2; i++) {
    const flick = Math.max(0, Math.sin(t * (1.1 + i * 0.23) + i * 2) - 0.93) * 10;
    p.earBack[i] = 0.35 * w[1] + 0.8 * w[2] + flick * 0.6 * still;
    p.earOut[i] = 0.12 * Math.sin(t * 0.7 + i * 1.9) - 0.2 * g;
  }
  p.tail = 0.5 * gallop;
  p.tailYaw = Math.max(0, Math.sin(t * 0.9) - 0.8) * Math.sin(t * 24) * 2;
  if (m.slope) p.neck -= m.slope * 0.5;
  if (m.rest) lieDown(p, m.rest, t);
  return p;
}

/** Down on the front knees first, and up again hind end first. */
function lieDown(p: BeastPose, rest: number, t: number): void {
  const fore = smoothstep(0, 0.6, rest);
  const hind = smoothstep(0.35, 1, rest);
  const down = (fore + hind) / 2;
  p.lower += LIE_DROP * down;
  p.hips -= 0.42 * (fore - hind);
  p.neck += 0.25 * (fore - hind) * fore;
  for (let k = 0; k < 4; k++) {
    const fold = k < 2 ? fore : hind;
    const L = p.legs[k];
    L.plant = 1 - fold;
    L.a = L.a * (1 - fold) + fold * (k < 2 ? -0.35 : 0.75);
    L.l = L.l * (1 - fold) + fold;
    L.out = 0.06 * fold;
  }
  const chew = down * Math.max(0, Math.min(1, 0.6 + Math.sin(t * 0.13) * 2));
  p.jaw = Math.max(p.jaw * (1 - down), chew * (0.5 + 0.5 * Math.sin(t * 6)) * 0.13);
  p.headYaw += chew * 0.03 * Math.sin(t * 6);
}

/** Scrapes the snow off the lichen with one front foot, a few strokes at a time. */
function dig(p: BeastPose, t: number, k: number): void {
  const spell = Math.sin(t * 0.37);
  if (spell < 0.35 || k < 0.5) return;
  const on = Math.min(1, (spell - 0.35) * 6) * k;
  const s = (t * 1.5) % 1;
  const foot = p.legs[Math.sin(t * 0.11) > 0 ? 1 : 0];
  foot.a = on * (s < 0.4 ? -0.1 + 0.6 * (s / 0.4) : 0.5 - 0.6 * ((s - 0.4) / 0.6));
  foot.l = on * (s < 0.4 ? Math.sin((s / 0.4) * Math.PI) * 0.6 : 0.06);
  p.neck += 0.16 * on;
}

export interface DeerStunt {
  /** 0..1 how hard it bucks, and how far into the kicks it is in radians. */
  buck: number;
  buckAt: number;
  /** Position in a jump, 0..1, or below 0 on the ground. */
  hop: number;
  hopH: number;
  /** Counts down from 1 after a jump. */
  land: number;
  turn: number;
}

/** Bucking and jumping on top of `deerPose`. Returns how far the bucking alone tips the back. */
export function deerStunt(p: BeastPose, s: DeerStunt): number {
  let tip = 0;
  p.neckYaw -= s.turn * 0.22;
  p.headYaw -= s.turn * 0.12;
  if (s.buck > 0.01) {
    const b = s.buck;
    const k = Math.sin(s.buckAt);
    const rear = Math.max(0, k) * b;
    const kick = Math.max(0, -k) * b;
    p.hips = p.hips * (1 - b) + rear * 0.42 - kick * 0.36;
    p.chest = p.chest * (1 - b) + rear * 0.12 - kick * 0.1;
    tip = rear * 0.54 - kick * 0.46;
    p.lower -= kick * 0.3 + rear * 0.04;
    p.neck += -rear * 0.25 + kick * 0.3;
    p.head += -rear * 0.3 - kick * 0.35;
    p.tail += 0.9 * b;
    for (let i = 0; i < 4; i++) {
      const L = p.legs[i];
      const air = i < 2 ? rear : kick;
      L.plant = Math.min(1, Math.max(0, 1 - air * 4));
      L.a = L.a * (1 - b) + (i < 2 ? rear * (0.75 + 0.25 * (i % 2)) + kick * 0.25 : -kick * 1.15 + rear * 0.3);
      L.l = L.l * (1 - b) + (i < 2 ? rear * 0.9 : kick * 0.12);
    }
    for (let i = 0; i < 2; i++) p.earBack[i] = p.earBack[i] * (1 - b) + b;
  }
  if (s.hop >= 0 && s.hop <= 1) {
    const up = Math.sin(Math.PI * s.hop);
    p.lower -= s.hopH * up;
    p.hips = p.hips * (1 - up) + 0.3 * Math.cos(Math.PI * s.hop) * up;
    p.neck += 0.12 * up;
    for (let i = 0; i < 4; i++) {
      const L = p.legs[i];
      L.plant = 1 - Math.min(1, up * 2.5);
      L.a = L.a * (1 - up) + up * (i < 2 ? 0.55 : -0.75);
      L.l = L.l * (1 - up) + up * (i < 2 ? 0.75 : 0.45);
    }
  } else if (s.land > 0) p.lower += 0.1 * Math.sin(Math.PI * s.land);
  return tip;
}

export interface DeerFall {
  time: number;
  seed: number;
  flail: number;
  head: number;
  foldF: number;
  foldH: number;
  /** Legs stretched out slack, as when it lies stunned. */
  slack: boolean;
}

/** Off its feet: the legs hang from the body, kick, or fold under it. */
export function fallenDeerPose(p: BeastPose, f: DeerFall): BeastPose {
  resetBeastPose(p);
  p.neck = f.head * 0.7 + Math.sin(f.time * 4 + f.seed) * 0.12 * f.flail;
  p.head = f.head * 0.3;
  p.neckYaw = Math.sin(f.time * 5 + f.seed) * 0.35 * f.flail;
  p.earBack[0] = p.earBack[1] = 0.8;
  for (let k = 0; k < 4; k++) {
    const front = k < 2;
    const fold = front ? f.foldF : f.foldH;
    const ph = f.time * 11 + f.seed + k * 1.9;
    const L = p.legs[k];
    const kick = (Math.sin(ph) * 0.8 + Math.sin(ph * 1.7) * 0.25) * f.flail;
    L.plant = 0;
    L.a = fold * (front ? -0.35 : 0.75) + kick + (f.slack && fold < 0.5 ? (front ? -0.35 : 0.3) : 0);
    L.l = Math.max(fold, 0.55 * f.flail * (0.5 + 0.5 * Math.cos(ph)));
    L.out = 0.06 + 0.3 * f.flail * Math.abs(Math.sin(ph * 0.6));
  }
  return p;
}
