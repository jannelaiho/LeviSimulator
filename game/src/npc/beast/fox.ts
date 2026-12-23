import type { Animal } from "../forestLife";
import { coat } from "./coats";
import type { ForestBeast } from "./forest";
import { addGait, arch, covers, beat, carry, clamp01, flick, lay, limp, TAU, type Gait } from "./paws";
import type { BeastPose } from "./pose";

/** Each hind foot lands in the print of the front one, all four almost on one line. */
export const TROT: Gait = { lands: [0, 0.5, 0.5, 0], duty: [0.33, 0.33], ahead: [0.42, 0.4], behind: [0.42, 0.46], lift: [0.4, 0.34], free: 0.2 };
export const PROWL: Gait = { lands: [0.25, 0.75, 0, 0.5], duty: [0.6, 0.6], ahead: [0.5, 0.5], behind: [0.5, 0.52], lift: [0.45, 0.4], free: 0 };
export const GALLOP: Gait = { lands: [0.43, 0.54, 0, 0.1], duty: [0.19, 0.24], ahead: [0.72, 0.9], behind: [0.66, 0.8], lift: [0.75, 0.6], free: 0.8 };
const GATHERED = 0.9;

export const FOX_COAT = coat("#843f1f", "#b06632", "#e6dfd3", "#b3672f", "#231713", "#15100e", "#c48a2c", "#100e0e");

const running = (v: number): number => clamp01((v - 3.4) / 1);
const trotting = (v: number): number => clamp01((v - 1.1) / 0.7) * (1 - running(v));
const LEG_M = 0.3;
const PROWL_M = LEG_M * covers(PROWL);
const TROT_M = LEG_M * covers(TROT);
const GALLOP_M = 0.255 * covers(GALLOP);

export function gallopBack(p: BeastPose, ph: number, k: number): void {
  const f = arch(beat(ph, GATHERED));
  p.hips += k * (0.17 * f + 0.05 * Math.sin((ph - 0.2) * TAU));
  p.chest -= k * 0.36 * f;
  p.lower -= k * (0.02 + 0.035 * Math.cos(2 * (ph - GATHERED) * TAU));
}

function foxPose(p: BeastPose, a: Animal, time: number): void {
  if (a.state === "dead") return limp(p, a.seed);
  const t = time + a.seed * 40;
  const ph = a.phase / TAU;
  const s = a.state;
  const moving = clamp01(a.v / 0.7);
  const still = 1 - moving;
  const run = running(a.v);
  const trot = trotting(a.v);
  addGait(p, PROWL, ph, moving * (1 - trot - run));
  addGait(p, TROT, ph, trot);
  addGait(p, GALLOP, ph, run);
  for (const L of p.legs) L.out = -0.14 * trot;
  p.lower -= 0.008 * trot * Math.cos(2 * (ph - 0.22) * TAU);
  p.chestYaw = 0.04 * trot * Math.sin(ph * TAU);
  gallopBack(p, ph, run);

  let neck = 0.05 * still - 0.22 * trot - 0.5 * run - 0.25 * moving * (1 - trot - run);
  let head = -0.04 + 0.05 * Math.sin(t * 0.9) * still - 0.1 * run;
  let tail = 0.12 * still - 0.3 * trot - 0.5 * run + 0.16 * run * Math.sin((ph - 0.05) * TAU);
  p.tailYaw = 0.14 * trot * Math.sin(ph * TAU - 0.9) + 0.12 * still * Math.sin(t * 0.7);
  const look = Math.sin(t * 0.53) + Math.sin(t * 1.07 + 2);
  p.neckYaw = look * (0.2 * still + 0.05 * trot);
  p.headYaw = look * 0.12 * (still + 0.3 * trot);
  for (let i = 0; i < 2; i++) {
    p.earBack[i] = 0.75 * run + 0.4 * flick(t, i) * (1 - run);
    p.earOut[i] = 0.1 * Math.sin(t * 0.8 + i * 2);
  }

  if (s === "listen") {
    const k = clamp01(-a.pitch / 0.3);
    const coil = clamp01(a.st - 0.7) * k;
    neck += (0.12 - neck) * k;
    head += (-0.55 - head) * k;
    tail += (-0.25 - tail) * k;
    p.neckYaw *= 1 - k;
    p.headYaw = 0.16 * k * Math.sin(a.st * 1.7);
    p.headRoll = 0.42 * k * Math.sin(a.st * 2);
    p.lower += 0.045 * coil;
    p.hips += 0.1 * coil;
    p.earOut[0] = p.earOut[1] = -0.12 * k;
    p.earBack[0] = p.earBack[1] = 0;
    const paw = p.legs[a.seed > 0.5 ? 0 : 1];
    const held = k * (1 - coil);
    paw.a += 0.3 * held;
    paw.l += 0.75 * held;
  } else if (s === "stare") {
    const k = clamp01(a.st * 4) * still;
    neck += 0.2 * k;
    head += 0.02 * k;
    p.neckYaw *= 1 - 0.85 * k;
    p.headYaw *= 1 - 0.85 * k;
    p.earBack[0] = p.earBack[1] = 0;
    p.earOut[0] = p.earOut[1] = -0.08 * k;
  } else if (s === "stalk") {
    p.lower += 0.105;
    p.hips += 0.05;
    neck = -0.42;
    head = -0.02;
    tail = -0.02;
    p.neckYaw = p.headYaw = 0;
    p.earBack[0] = p.earBack[1] = 0;
    p.chestYaw = 0.05 * Math.sin(ph * TAU);
  } else if (s === "scraps") {
    const k = clamp01(-a.pitch / 0.4) * (1 - 0.6 * moving);
    const tug = Math.max(0, Math.sin(t * 1.9)) * Math.sin(t * 17);
    p.chest -= 0.3 * k;
    p.lower += 0.03 * k;
    neck += (-1.28 - neck) * k;
    head += (-0.72 + 0.1 * tug - head) * k;
    tail += 0.15 * k;
    p.headRoll = 0.18 * k * Math.sin(t * 1.3);
    p.jaw = 0.28 * k * (0.5 + 0.5 * Math.sin(t * 9));
    p.legs[0].a += 0.2 * k * still;
    p.legs[1].a -= 0.1 * k * still;
  } else if (s === "shake") {
    const k = 1 - clamp01(a.st / 0.8);
    p.headRoll = 0.7 * k * Math.sin(a.st * 34);
    p.neckYaw = 0.25 * k * Math.sin(a.st * 34 - 0.8);
    p.chestYaw = 0.14 * k * Math.sin(a.st * 34 - 1.6);
    p.tailYaw = 0.5 * k * Math.sin(a.st * 34 - 2.4);
    p.earBack[0] = p.earBack[1] = 0.6 * k;
  }
  carry(p, neck, head, tail);
  if (s === "pounce" || (s === "" && a.alt > 0.05)) leap(p, a);
  else if (s === "buried") dive(p, t);
}

/** Up off the hind legs with the front paws tucked, over the top with an arched back, and down on both front feet and the nose. */
function leap(p: BeastPose, a: Animal): void {
  const fall = clamp01((2.6 - a.vy) / 4.6);
  const over = 4 * fall * (1 - fall);
  const go = clamp01(a.st * 9);
  p.hips = 0.12 * over;
  p.chest = -0.34 * over - 0.08 * fall;
  p.neck = 0.1 - 0.12 * fall;
  p.head = -0.25 + 0.12 * fall;
  p.tail = -0.35 - 0.35 * over + 0.3 * fall;
  p.neckYaw = p.headYaw = 0;
  p.lower = 0;
  for (let k = 0; k < 4; k++) {
    const L = p.legs[k];
    const d = k % 2 ? 0.07 : -0.07;
    L.plant = 1 - go;
    L.out = 0;
    if (k < 2) {
      L.a = go * (0.35 + 0.85 * fall + d);
      L.l = go * 0.95 * (1 - fall);
    } else {
      L.a = go * (-1.05 + 0.75 * fall + d);
      L.l = go * (0.05 + 0.75 * over);
    }
  }
  for (let i = 0; i < 2; i++) p.earBack[i] = 0.5 * fall;
}

/** Head and shoulders in the snow, hind feet scrabbling for the ground. */
function dive(p: BeastPose, t: number): void {
  const dig = Math.sin(t * 12);
  p.hips = 0.06 * Math.sin(t * 6);
  p.chest = -0.1;
  p.chestYaw = 0.12 * Math.sin(t * 7);
  p.neck = 0.05;
  p.head = -0.1;
  p.tail = -0.25 + 0.12 * Math.sin(t * 5);
  p.tailYaw = 0.35 * Math.sin(t * 7 - 1);
  for (let k = 0; k < 4; k++) {
    const L = p.legs[k];
    const kick = k % 2 ? dig : -dig;
    L.plant = 0;
    L.a = k < 2 ? 1 + 0.35 * kick : 0.72 + 0.2 * kick;
    L.l = (k < 2 ? 0.3 : 0.28) + 0.2 * Math.max(0, kick);
    L.out = k < 2 ? 0 : 0.12;
  }
}

export const FOX: ForestBeast = {
  body: "fox",
  pose: foxPose,
  stride(v) {
    const run = running(v),
      trot = trotting(v);
    return PROWL_M * clamp01(v / 0.7) * (1 - trot - run) + TROT_M * trot + GALLOP_M * run;
  },
  coat: () => FOX_COAT,
  place(a, at, lean) {
    const s = a.state;
    if (s === "dead") lay(at, lean, 0.075 * a.scale);
    else if (s === "buried") lean.x = a.pitch || -1.15;
    else if (s === "pounce") lean.x *= clamp01(a.st * 9);
    else if (s !== "shake") {
      lean.x = lean.z = 0;
      at.y += a.sink;
    }
  },
};
