import type { Vector3 } from "three";
import { coat, type Coat } from "./coats";
import { resetDogPose, type DogPose } from "./dogSolve";
import { clamp01 } from "../../math.ts";

const TAU = Math.PI * 2;

const RED = "#a3262b";
const TONGUE = "#c4626a";
const dog = (back: string, flank: string, pale: string, face: string, leg: string): Coat => coat(back, flank, pale, face, leg, "#141111", RED, TONGUE);
export const HUSKY_COATS: readonly Coat[] = [
  dog("#3d4046", "#75726e", "#d3ccbf", "#4c4c4f", "#b3a792"),
  dog("#19181b", "#232124", "#a87f55", "#1c1a1c", "#8d6843"),
  dog("#7f4728", "#a9693d", "#e6d5bb", "#8b5331", "#d2ad83"),
  dog("#1b1b1e", "#262528", "#e4dfd6", "#1e1d20", "#dcd6cc"),
  dog("#d6cab5", "#e5dccb", "#f0eadf", "#d9ccb5", "#eae2d4"),
  dog("#2d2b2f", "#dad5cb", "#e9e5dc", "#343134", "#ddd8ce"),
  dog("#a27c4d", "#bf9a67", "#dfceac", "#86623a", "#c7a776"),
  dog("#2b2521", "#64503e", "#b9a182", "#2f2723", "#927859"),
  dog("#60656c", "#92969a", "#dbd9d2", "#686c71", "#c4c0b6"),
  dog("#3b271d", "#523829", "#b59c82", "#3e2a20", "#6d4c38"),
];

const EAR = { up: [1, 2], half: [4, 8] };
const HARNESS = 16;
const TONGUE_OUT = 32;
const ears = (left: number, right: number): number => (left ? EAR.half[0] : EAR.up[0]) | (right ? EAR.half[1] : EAR.up[1]);

/** The kennel: each dog keeps its own coat, ears and size. */
const KENNEL = [
  { coat: 0, ears: ears(0, 0), size: 1.0 },
  { coat: 1, ears: ears(1, 1), size: 0.97 },
  { coat: 2, ears: ears(0, 1), size: 0.99 },
  { coat: 3, ears: ears(0, 0), size: 1.03 },
  { coat: 5, ears: ears(1, 1), size: 1.01 },
  { coat: 8, ears: ears(0, 0), size: 1.06 },
  { coat: 4, ears: ears(0, 0), size: 0.96 },
  { coat: 7, ears: ears(1, 0), size: 1.04 },
  { coat: 6, ears: ears(1, 1), size: 0.98 },
  { coat: 9, ears: ears(0, 0), size: 1.0 },
  { coat: 0, ears: ears(1, 0), size: 0.95 },
] as const;
const dogNo = (i: number): (typeof KENNEL)[number] => KENNEL[i % KENNEL.length];
export const huskyCoat = (i: number): Coat => HUSKY_COATS[dogNo(i).coat];
export const huskySize = (i: number): number => dogNo(i).size;
export const huskyWears = (i: number, harness: boolean, panting: boolean): number => dogNo(i).ears | (harness ? HARNESS : 0) | (panting ? TONGUE_OUT : 0);

/** Where the tug line clips on, on the sculpted body: the end of the harness, over the root of the tail. */
export const tugClip = (out: Vector3): Vector3 => out.set(0, 0.602, 0.29);

/** Metres a dog covers in one stride at this speed. */
export const huskyStride = (v: number): number => Math.max(0.02, (0.35 + 0.29 * v) * clamp01(v / 0.8));

export interface DogMood {
  /** Strides run so far. */
  strides: number;
  v: number;
  time: number;
  seed: number;
  /** Leaping and screaming in the harness, 0..1. */
  hype: number;
  /** Too far down the trail to be proud about it. */
  tired: number;
  /** How much it wants to get going while it stands, 0..1. */
  keen: number;
  sit: number;
  /** Flat on its belly with its head up. */
  down: number;
  /** Asleep in a ball, tail over the nose. */
  curl: number;
}
export const newDogMood = (): DogMood => ({ strides: 0, v: 0, time: 0, seed: 0, hype: 0, tired: 0, keen: 0, sit: 0, down: 0, curl: 0 });

/** When each foot lands, front left first. The gallop runs round the body: hind left, hind right, front right, front left. */
const TROT = [0, 0.5, 0.5, 0];
const GALLOP = [0, 0.88, 0.45, -0.44];
/** The gallop's folded moment, all four feet under the body. */
const GATHERED = 0.34;
const LEG_M = 0.385;
const STEP = { a: 0, l: 0 };
function step(u: number, duty: number, ahead: number, behind: number): void {
  u -= Math.floor(u);
  if (u < duty) {
    STEP.a = Math.atan(Math.tan(ahead) + ((Math.tan(behind) - Math.tan(ahead)) * u) / duty);
    STEP.l = 0;
    return;
  }
  const w = (u - duty) / (1 - duty);
  STEP.a = behind + (ahead - behind) * (0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, w * 1.12)));
  STEP.l = Math.sin(Math.PI * w ** 0.8);
}

export function huskyPose(p: DogPose, m: DogMood): DogPose {
  resetDogPose(p);
  const t = m.time + m.seed * 17;
  if (m.v > 0.15) run(p, m, t);
  else stand(p, m, t);
  if (m.hype > 0.01) scream(p, m, t);
  if (m.sit > 0.01) settle(p, SIT, m.sit, t);
  if (m.down > 0.01) settle(p, DOWN, m.down, t);
  if (m.curl > 0.01) settle(p, CURL, m.curl, t);
  return p;
}

function run(p: DogPose, m: DogMood, t: number): void {
  const go = clamp01(m.v / 1.5);
  const g = clamp01((m.v - 3.6) / 1.6);
  const trot = 1 - g;
  const ph = m.strides + m.seed * 0.37;
  const mirror = Math.floor(m.seed * 5) % 2;
  const reach = 0.82 + 0.18 * clamp01((m.v - 5) / 4);
  const duty = (0.52 - 0.16 * clamp01((m.v - 0.8) / 3)) * trot + (0.27 - 0.07 * clamp01((m.v - 5) / 4)) * g;
  const passes = (huskyStride(m.v) * duty) / LEG_M;
  const ahead = Math.atan(passes * 0.46);
  const behind = Math.atan(passes * 0.54);
  for (let k = 0; k < 4; k++) {
    const front = k < 2;
    const L = p.legs[k];
    const side = mirror ? k ^ 1 : k;
    const lands = TROT[side] * trot + GALLOP[side] * g;
    step(ph - lands, duty, ahead, -behind);
    L.a = STEP.a;
    L.l = STEP.l * go * ((front ? 0.42 : 0.3) * trot + (front ? 0.85 : 0.6) * g);
  }
  const gather = Math.cos((ph - GATHERED) * TAU) * g;
  const bob = Math.cos(ph * 2 * TAU) * trot;
  p.lower = 0.028 + 0.018 * go + 0.01 * bob - 0.022 * Math.cos((ph - GATHERED) * TAU) * g;
  p.hips = -0.03 * go + 0.17 * reach * gather;
  p.chest = 0.02 * go - 0.29 * reach * gather;
  p.neck = -0.34 - 0.14 * g - 0.22 * m.tired + 0.1 * gather + 0.03 * bob;
  p.head = 0.2 + 0.1 * g + 0.02 * gather - 0.12 * m.tired;
  p.neckYaw = Math.sin(t * 0.7) * 0.05 + Math.max(0, Math.sin(t * 0.23) - 0.9) * 3;
  p.headRoll = Math.sin(ph * TAU) * 0.03;
  p.jaw = 0.2 + 0.12 * g + 0.05 * Math.sin(t * 19);
  p.tail = (-0.12 - 0.5 * g - 0.2 * Math.sin(m.seed * 3)) * (1 - m.tired) - 0.1 * gather;
  p.tip = -0.15 - 0.25 * g - 0.14 * Math.sin((ph - GATHERED) * TAU) * g;
  p.tailYaw = Math.sin(ph * TAU) * (0.1 + 0.08 * trot);
  p.tipYaw = Math.sin(ph * TAU - 0.9) * 0.16;
  for (let i = 0; i < 2; i++) {
    p.earBack[i] = 0.45 + 0.4 * g + 0.08 * Math.sin((ph + i * 0.1) * TAU);
    p.earOut[i] = -0.12;
  }
}

function stand(p: DogPose, m: DogMood, t: number): void {
  const k = m.keen;
  const glance = Math.sin(t * 0.43) + 0.7 * Math.sin(t * 1.07 + 1);
  p.lower = 0.004 * Math.sin(t * 2.4);
  p.neckYaw = glance * (0.22 + 0.12 * k);
  p.headYaw = glance * 0.16;
  p.headRoll = 0.09 * Math.sin(t * 0.61);
  p.neck = 0.05 * Math.sin(t * 0.9) + 0.12 * k;
  p.head = -0.04 - 0.08 * k;
  p.tail = 0.2 - (1.15 + 0.3 * Math.sin(m.seed * 9)) * k;
  p.tip = -0.5 - 0.3 * k;
  p.tailYaw = Math.sin(t * 9) * 0.34 * k;
  p.tipYaw = Math.sin(t * 9 - 0.8) * 0.34 * k;
  p.jaw = k * (0.1 + 0.05 * Math.sin(t * 17));
  const shift = Math.sin(t * 0.52);
  p.legs[0].a = 0.03 + 0.03 * shift;
  p.legs[1].a = -0.03;
  p.legs[2].a = -0.1 - 0.03 * shift;
  p.legs[3].a = 0.02;
  const stamp = Math.max(0, Math.sin(t * 5.2)) * clamp01(Math.sin(t * 0.77) * 4 - 1) * k;
  const paw = p.legs[Math.sin(t * 0.385) > 0 ? 0 : 1];
  paw.l = 0.7 * stamp;
  paw.a += 0.25 * stamp;
  for (let i = 0; i < 2; i++) {
    p.earBack[i] = Math.max(0, Math.sin(t * (0.9 + i * 0.21) + i * 2) - 0.6) * 1.4;
    p.earOut[i] = 0.05 * Math.sin(t * 0.8 + i);
  }
}

const LEAP = [1, 0.35, 0.45];
const THROAT = [0.1, 0.35, -0.3];
const CROWN = [0.05, 0.42, 0.25];
/** Before the start: some leap against the tug, some scream at the sky, some dig in and pull. */
function scream(p: DogPose, m: DogMood, t: number): void {
  const h = m.hype;
  const style = Math.floor(m.seed * 3) % 3;
  const beat = t * (6.5 + (Math.floor(m.seed * 11) % 3) * 0.8);
  const leap = Math.max(0, Math.sin(beat)) * h;
  const crouch = Math.max(0, -Math.sin(beat)) * h;
  const high = LEAP[style];
  const air = leap * high;
  p.hips = 0.46 * air - (style === 2 ? 0.1 * h : 0) - 0.03 * crouch;
  p.chest = 0.1 * air + 0.05 * crouch;
  p.lower = 0.045 * crouch - 0.12 * air * air + (style === 2 ? 0.05 * h : 0);
  p.neck = THROAT[style] * h - 0.25 * air;
  p.head = CROWN[style] * h;
  p.neckYaw = Math.sin(t * 2.3 + m.seed) * 0.35 * h;
  p.headYaw = Math.sin(t * 3.7) * 0.15 * h;
  p.jaw = h * (0.22 + 0.32 * Math.max(0, Math.sin(beat * 2 + 0.6)));
  p.tail = (-1.25 - 0.2 * leap) * h;
  p.tip = -0.65 * h;
  p.tailYaw = Math.sin(t * 13) * 0.4 * h;
  p.tipYaw = Math.sin(t * 13 - 0.9) * 0.35 * h;
  for (let k = 0; k < 4; k++) {
    const L = p.legs[k];
    const right = k % 2;
    if (k < 2) {
      L.plant = 1 - clamp01(air * 3);
      L.a = (0.5 + 0.35 * right) * air + (style === 2 ? -0.28 : 0.05) * h * (1 - air);
      L.l = (0.55 - 0.2 * right) * air;
    } else {
      L.plant = 1 - clamp01((air - 0.72) * 4);
      L.a = -0.36 * air - (style === 2 ? 0.34 + 0.12 * right : 0.06) * h + 0.1 * crouch;
      L.l = 0;
    }
  }
  for (let i = 0; i < 2; i++) p.earBack[i] = (0.35 + 0.35 * Math.sin(beat + i)) * h;
}

interface Rest {
  lower: number;
  hips: number;
  chest: number;
  chestYaw: number;
  neck: number;
  neckYaw: number;
  head: number;
  headYaw: number;
  tail: number;
  tailYaw: number;
  tip: number;
  tipYaw: number;
  roll: number;
  fore: readonly [a: number, l: number, paw: number, out: number, plant: number];
  hind: readonly [a: number, l: number, paw: number, out: number, plant: number];
  jaw: number;
  /** How much of the looking about and wagging is left. */
  awake: number;
}
const SIT: Rest = {
  lower: 0.345,
  hips: 0.84,
  chest: 0.2,
  chestYaw: 0,
  neck: -0.38,
  neckYaw: 0,
  head: -0.55,
  headYaw: 0,
  tail: -1.2,
  tailYaw: 0.35,
  tip: 0.05,
  tipYaw: 0.5,
  roll: 0,
  fore: [0.1, 0, 0, 0.03, 1],
  hind: [0.95, 0, 0.88, 0.3, 1],
  jaw: 0.14,
  awake: 1,
};
const DOWN: Rest = {
  lower: 0.342,
  hips: 0.02,
  chest: 0.03,
  chestYaw: 0,
  neck: 0.1,
  neckYaw: 0,
  head: -0.12,
  headYaw: 0,
  tail: -0.4,
  tailYaw: 0.5,
  tip: 0.1,
  tipYaw: 0.4,
  roll: 0,
  fore: [1.05, 0, 0.88, 0.05, 1],
  hind: [0.8, 0, 0.88, 0.25, 1],
  jaw: 0.2,
  awake: 1,
};
/** Curled up in a nest in the snow, which covers the tucked front paws. */
const CURL: Rest = {
  lower: 0.41,
  hips: 0.02,
  chest: 0,
  chestYaw: 1.3,
  neck: -0.95,
  neckYaw: 1.75,
  head: -0.1,
  headYaw: 1.0,
  tail: -0.85,
  tailYaw: -2.0,
  tip: 0.35,
  tipYaw: -0.35,
  roll: 0,
  fore: [-0.5, 1, 0, -0.1, 0],
  hind: [0.92, 0, 0.88, 0.05, 1],
  jaw: 0,
  awake: 0,
};

function settle(p: DogPose, r: Rest, k: number, t: number): void {
  const keep = (v: number, to: number): number => v * (1 - k * (1 - r.awake * 0.6)) + to * k;
  const go = (v: number, to: number): number => v + (to - v) * k;
  const breath = Math.sin(t * (r.awake ? 6 : 1.7));
  p.lower = go(p.lower, r.lower);
  p.hips = go(p.hips, r.hips);
  p.chest = go(p.chest, r.chest + 0.008 * breath);
  p.chestYaw = go(p.chestYaw, r.chestYaw);
  p.neck = keep(p.neck, r.neck);
  p.neckYaw = keep(p.neckYaw, r.neckYaw);
  p.head = keep(p.head, r.head);
  p.headYaw = keep(p.headYaw, r.headYaw);
  p.headRoll *= 1 - k * (1 - r.awake);
  p.jaw = go(p.jaw, r.jaw + 0.04 * Math.sin(t * 17) * r.awake);
  p.tail = go(p.tail, r.tail);
  p.tailYaw = keep(p.tailYaw, r.tailYaw);
  p.tip = go(p.tip, r.tip);
  p.tipYaw = keep(p.tipYaw, r.tipYaw);
  p.roll = go(p.roll, r.roll);
  for (let i = 0; i < 4; i++) {
    const L = p.legs[i];
    const to = i < 2 ? r.fore : r.hind;
    L.a = go(L.a, to[0]);
    L.l = go(L.l, to[1]);
    L.out = go(L.out, to[3]);
    L.plant = go(L.plant, to[4]);
    p.paws[i] = go(p.paws[i], to[2]);
  }
  if (!r.awake) for (let i = 0; i < 2; i++) p.earBack[i] = go(p.earBack[i], 0.7);
}
