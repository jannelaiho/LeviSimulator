import type { Animal } from "../forestLife";
import { coat } from "./coats";
import type { ForestBeast } from "./forest";
import { addGait, arch, beat, carry, clamp01, covers, flick, flight, lay, limp, TAU, type Gait } from "./paws";
import type { BeastPose } from "./pose";

/** The front feet land one after the other, then both long hind feet swing past them and land ahead. */
const HOP: Gait = { lands: [0, 0.07, 0.4, 0.42], duty: [0.15, 0.285], ahead: [0.5, 0.62], behind: [0.55, 0.85], lift: [0.6, 0.55], free: 0.8 };
const BOLT: Gait = { lands: [0, 0.1, 0.33, 0.37], duty: [0.085, 0.165], ahead: [0.6, 0.92], behind: [0.75, 0.95], lift: [0.8, 0.45], free: 0.95 };
const COATS = [
  coat("#d3cec6", "#efece6", "#fbfaf7", "#a89a87", "#ece8e0", "#1b1715", "#6a4322", "#8d706a"),
  coat("#c4bcb0", "#e9e5dd", "#faf8f4", "#8f7c66", "#e4ded3", "#1b1715", "#5e3a1d", "#86685f"),
  coat("#dfdcd6", "#f4f2ee", "#fdfcfa", "#c0b5a5", "#f0ede7", "#1f1a18", "#73492a", "#94776f"),
];
export const HARE_COATS = COATS;

const going = (v: number): number => clamp01((v - 0.15) / 0.8);
const running = (v: number): number => clamp01((v - 3) / 1.6);
const LEG_M = 0.12;
const HOP_M = LEG_M * covers(HOP);
const BOLT_M = LEG_M * covers(BOLT);

function harePose(p: BeastPose, a: Animal, time: number): void {
  if (a.state === "dead") return limp(p, a.seed);
  const t = time + a.seed * 40;
  const ph = a.phase / TAU;
  const moving = going(a.v);
  const still = 1 - moving;
  const run = running(a.v);
  const hop = moving * (1 - run);
  addGait(p, HOP, ph, hop);
  addGait(p, BOLT, ph, run);

  const tuck = arch(beat(ph, 0.4)) * hop + arch(beat(ph, 0.34)) * run * 1.25;
  p.hips = 0.24 * tuck + 0.16 * beat(ph, 0.62) * hop + 0.2 * beat(ph, 0.6) * run;
  p.chest = -0.42 * tuck;
  p.lower = 0.02 * hop + 0.035 * Math.max(0, tuck) - 0.045 * flight(ph, 0.77) * hop - 0.13 * flight(ph, 0.56) * run;

  const alert = still * clamp01((a.pitch - 0.09) / 0.08);
  const rest = still * (1 - alert);
  p.lower += 0.056 * rest + 0.052 * alert;
  p.hips += 0.34 * rest + 0.46 * alert;
  p.chest += -0.4 * rest - 0.04 * alert;
  p.legs[0].a += 0.02 * rest - 0.1 * alert;
  p.legs[1].a += 0.08 * rest - 0.16 * alert;
  const nibble = rest * clamp01(Math.sin(t * 0.33) * 4 - 1.6);
  const neck = 0.62 * rest + 0.55 * alert - 0.1 * hop - 0.35 * run - 1.25 * nibble;
  const head = 0.08 * rest + 0.12 * alert - 0.05 * run - 0.35 * nibble + 0.015 * Math.sin(t * 11) * still;
  carry(p, neck, head, -0.25 * moving - 0.2 * still);
  p.jaw = nibble * (0.08 + 0.08 * Math.sin(t * 12));
  const look = Math.sin(t * 0.41) + Math.sin(t * 0.97 + 1);
  p.neckYaw = look * 0.16 * rest;
  p.headYaw = look * 0.12 * rest;
  for (let i = 0; i < 2; i++) {
    const turn = Math.sin(t * 0.6 + i * 2.6);
    p.earBack[i] = rest * (0.75 + 0.3 * turn) + 0.55 * hop + 0.95 * run + 0.5 * flick(t, i) * rest - 0.1 * alert;
    p.earOut[i] = 0.12 * rest * turn + 0.05 * alert;
  }
}

export const HARE: ForestBeast = {
  body: "hare",
  pose: harePose,
  stride: (v) => HOP_M * going(v) * (1 - running(v)) + BOLT_M * running(v),
  coat: (a) => COATS[Math.floor(a.seed * 97) % COATS.length],
  place(a, at, lean) {
    if (a.state === "dead") lay(at, lean, 0.06 * a.scale);
    else lean.x = lean.z = 0;
  },
};
