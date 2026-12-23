import type { Animal } from "../forestLife";
import { coat } from "./coats";
import type { ForestBeast } from "./forest";
import { addGait, arch, beat, carry, clamp01, covers, flick, flight, lay, limp, TAU, type Gait } from "./paws";
import type { BeastPose } from "./pose";

/** Prints in groups of three: the second front foot and the first hind foot land together. */
const LOPE: Gait = { lands: [0, 0.21, 0.23, 0.45], duty: [0.25, 0.3], ahead: [0.75, 0.8], behind: [0.7, 0.75], lift: [0.7, 0.55], free: 0.6 };
const TRUDGE: Gait = { lands: [0.2, 0.7, 0, 0.5], duty: [0.52, 0.6], ahead: [0.55, 0.55], behind: [0.55, 0.55], lift: [0.45, 0.4], free: 0 };

export const WOLVERINE_COAT = coat("#241812", "#38271c", "#a98a5f", "#3a2a20", "#1c130f", "#0f0b0a", "#c9bda2", "#0d0b0b");

const going = (v: number): number => clamp01(v / 0.8);
const loping = (v: number): number => clamp01((v - 1.8) / 1.6);
const LEG_M = 0.235;
const TRUDGE_M = LEG_M * covers(TRUDGE);
const LOPE_M = LEG_M * covers(LOPE);

function wolverinePose(p: BeastPose, a: Animal, time: number): void {
  if (a.state === "dead") return limp(p, a.seed);
  const t = time + a.seed * 40;
  const ph = a.phase / TAU;
  const moving = going(a.v);
  const still = 1 - moving;
  const lope = loping(a.v);
  const walk = moving - lope * moving;
  addGait(p, TRUDGE, ph, walk);
  addGait(p, LOPE, ph, lope);
  const hunch = arch(beat(ph, 0.34));
  p.hips = 0.05 + lope * (0.05 + 0.15 * hunch + 0.1 * beat(ph, 0.62));
  p.chest = -0.12 - lope * (0.1 + 0.25 * hunch);
  p.chestYaw = 0.1 * walk * Math.sin(ph * TAU) + 0.12 * lope * Math.sin((ph - 0.1) * TAU);
  p.lower = 0.012 - lope * (0.055 * flight(ph, 0.74) + 0.012 * hunch);
  const nose = still * (0.5 + 0.5 * Math.sin(t * 0.45));
  carry(
    p,
    -0.2 * moving - 0.12 * lope + 0.1 * lope * beat(ph, 0.7) - 0.55 * nose,
    -0.16 * moving + 0.06 * lope * beat(ph, 0.75) - 0.35 * nose + 0.04 * nose * Math.sin(t * 9),
    -0.15 * still - 0.4 * lope + 0.24 * lope * beat(ph, 0.05),
  );
  p.neckYaw = -0.1 * lope * Math.sin((ph - 0.1) * TAU) + 0.22 * still * Math.sin(t * 0.6);
  p.headRoll = 0.06 * moving * Math.sin(ph * TAU);
  p.tailYaw = 0.18 * lope * Math.sin((ph - 0.3) * TAU);
  p.jaw = 0.1 * lope;
  for (let i = 0; i < 2; i++) p.earBack[i] = 0.4 * lope + 0.4 * flick(t, i) * still;
}

export const WOLVERINE: ForestBeast = {
  body: "wolverine",
  pose: wolverinePose,
  stride: (v) => TRUDGE_M * going(v) * (1 - loping(v)) + LOPE_M * loping(v),
  coat: () => WOLVERINE_COAT,
  place(a, at, lean) {
    if (a.state === "dead") return lay(at, lean, 0.12 * a.scale);
    lean.x = 0;
    lean.z = 0.07 * clamp01(a.v / 3) * Math.sin(a.phase - 0.4);
  },
};
