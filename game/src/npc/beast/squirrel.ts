import type { Animal } from "../forestLife";
import { coat } from "./coats";
import type { ForestBeast } from "./forest";
import { addGait, arch, beat, carry, clamp01, covers, flight, lay, limp, TAU, type Gait } from "./paws";
import type { BeastPose } from "./pose";

/** Both front feet, then both hind feet outside and ahead of them, then a long flat jump. */
const BOUND: Gait = { lands: [0, 0.05, 0.3, 0.32], duty: [0.055, 0.13], ahead: [0.6, 0.95], behind: [0.65, 0.9], lift: [0.7, 0.45], free: 0.95 };
const COATS = [
  coat("#5d4538", "#7d6250", "#ece5da", "#7a4a31", "#83492b", "#1a1210", "#7c4a30", "#2c1f1c"),
  coat("#55473f", "#76685d", "#eee9e0", "#6e4a38", "#7a4c33", "#181210", "#63483a", "#2a201d"),
  coat("#663f2a", "#87593d", "#eae1d3", "#84472a", "#8b4724", "#1c120f", "#8a4524", "#2c1d1a"),
];
export const SQUIRREL_COATS = COATS;
const UP_A_TREE = 1.45;
const climbing = (a: Animal): boolean => a.state === "climb" || (a.state === "" && a.alt > 0.05);

const going = (v: number): number => clamp01((v - 0.1) / 0.8);
const LEG_M = 0.038;
const BOUND_M = LEG_M * covers(BOUND);

function squirrelPose(p: BeastPose, a: Animal, time: number): void {
  if (a.state === "dead") return limp(p, a.seed);
  const t = time + a.seed * 40;
  const ph = a.phase / TAU;
  const go = going(a.v);
  const still = 1 - go;
  const up = climbing(a) ? 0 : clamp01(a.pitch / 0.8) * still;
  const crouch = still - up;
  addGait(p, BOUND, ph, go);
  for (let k = 2; k < 4; k++) p.legs[k].out = 0.16 * go;
  const tuck = arch(beat(ph, 0.3)) * go;
  p.hips = 0.26 * tuck + 0.24 * beat(ph, 0.6) * go;
  p.chest = -0.5 * tuck;
  p.lower = 0.012 * go * (0.5 + 0.5 * tuck) - 0.07 * flight(ph, 0.46) * go + 0.012 * crouch;
  p.hips += 0.12 * crouch;
  let neck = -0.1 * go + 0.1 * crouch;
  let head = 0.05 * go + 0.06 * crouch * Math.sin(t * 2.3);
  let tail = 0.72 * go + 0.38 * go * Math.sin((ph - 0.72) * TAU) - 0.25 * crouch;
  const scold = Math.max(0, Math.sin(t * 0.9) - 0.3) * Math.max(0, Math.sin(t * 21));
  p.neckYaw = still * 0.3 * Math.sin(t * 0.7);
  p.headYaw = still * 0.2 * Math.sign(Math.sin(t * 1.9)) * Math.min(1, Math.abs(Math.sin(t * 1.9)) * 4);
  if (up > 0) {
    const gnaw = 0.5 + 0.5 * Math.sin(t * 0.5);
    p.hips += 1.02 * up;
    p.chest += -0.22 * up;
    p.lower += 0.021 * up;
    neck += (0.42 - neck) * up;
    head += (-0.12 + 0.05 * gnaw * Math.sin(t * 13) - head) * up;
    tail += (-0.22 - 0.3 * scold - tail) * up;
    p.jaw = up * gnaw * (0.1 + 0.1 * Math.sin(t * 15));
    p.neckYaw *= 1 - 0.6 * up;
    for (let k = 0; k < 2; k++) {
      const L = p.legs[k];
      L.plant = 1 - up;
      L.a = up * (0.35 + 0.12 * gnaw * Math.sin(t * 6.5));
      L.l = up * 0.85;
      L.out = -0.34 * up;
    }
    for (let k = 2; k < 4; k++) {
      p.legs[k].a += 0.12 * up;
      p.legs[k].out = 0.12 * up;
    }
  }
  carry(p, neck, head, tail);
  for (let i = 0; i < 2; i++) p.earBack[i] = 0.7 * go;
  if (climbing(a)) scurry(p, a, t);
}

/** Flat against the bark, legs spread, pulling itself up in jerks. */
function scurry(p: BeastPose, a: Animal, t: number): void {
  const k = a.state === "climb" ? clamp01(a.pitch / 1) : 1;
  const s = Math.sin((a.alt / 0.32) * TAU);
  p.hips *= 1 - k;
  p.chest = p.chest * (1 - k) - 0.12 * s * k;
  p.lower += 0.018 * k;
  p.neck += (0.35 - p.neck) * k;
  p.tail += (0.9 + 0.15 * Math.sin(t * 9) - p.tail) * k;
  for (let i = 0; i < 4; i++) {
    const L = p.legs[i];
    const swing = (i < 2 ? s : -s) + (i % 2 ? 0.35 : -0.35);
    L.a = L.a * (1 - k) + k * (0.55 * swing + (i < 2 ? 0.25 : -0.2));
    L.l = L.l * (1 - k) + k * 0.25 * Math.max(0, swing);
    L.out = 0.5 * k;
  }
}

export const SQUIRREL: ForestBeast = {
  body: "squirrel",
  pose: squirrelPose,
  stride: (v) => BOUND_M * going(v),
  coat: (a) => COATS[Math.floor(a.seed * 97) % COATS.length],
  place(a, at, lean) {
    if (a.state === "dead") return lay(at, lean, 0.03 * a.scale);
    lean.z = 0;
    if (a.state === "") lean.x = a.alt > 0.05 ? UP_A_TREE : 0;
    else lean.x = a.state === "climb" ? lean.x * clamp01(a.st * 5) : 0;
  },
};
