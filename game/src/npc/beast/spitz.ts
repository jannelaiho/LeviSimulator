import type { Animal } from "../forestLife";
import { coat } from "./coats";
import { GALLOP, gallopBack, PROWL, TROT } from "./fox";
import type { ForestBeast } from "./forest";
import { addGait, carry, covers, clamp01, flick, TAU } from "./paws";
import type { BeastPose } from "./pose";

export const SPITZ_COATS = [
  coat("#96501f", "#bf742f", "#e3bd88", "#bb7030", "#c98a4c", "#17100d", "#d9a366", "#110e0d"),
  coat("#80401b", "#aa5e27", "#dbb07a", "#a65b28", "#b97a40", "#17100d", "#cb9152", "#110e0d"),
];

const running = (v: number): number => clamp01((v - 3) / 1.2);
const trotting = (v: number): number => clamp01((v - 0.9) / 0.6) * (1 - running(v));
const LEG_M = 0.35;
const PROWL_M = LEG_M * covers(PROWL);
const TROT_M = LEG_M * covers(TROT);
const GALLOP_M = 0.3 * covers(GALLOP);

function spitzPose(p: BeastPose, a: Animal, time: number): void {
  const t = time + a.seed * 40;
  const ph = a.phase / TAU;
  const moving = clamp01(a.v / 0.7);
  const still = 1 - moving;
  const run = running(a.v);
  const trot = trotting(a.v);
  addGait(p, PROWL, ph, moving * (1 - trot - run));
  addGait(p, TROT, ph, trot);
  addGait(p, GALLOP, ph, run);
  for (const L of p.legs) L.out = -0.07 * trot;
  p.lower -= 0.01 * trot * Math.cos(2 * (ph - 0.22) * TAU);
  gallopBack(p, ph, run * 0.9);
  let neck = 0.06 * still - 0.05 * trot - 0.4 * run;
  let head = 0.02 * still - 0.05 * trot - 0.12 * run;
  let tail = 0.3 * run + 0.12 * run * Math.sin((ph - 0.05) * TAU);
  const look = Math.sin(t * 0.6) + Math.sin(t * 1.21 + 2);
  p.neckYaw = look * 0.18 * still;
  p.headYaw = look * 0.12 * still;
  p.jaw = 0.03 + 0.12 * run + 0.02 * Math.sin(t * 11);
  p.tailYaw = 0.1 * still * Math.sin(t * 5);
  for (let i = 0; i < 2; i++) p.earBack[i] = 0.55 * run + 0.35 * flick(t, i) * still;

  if (a.state === "bay") {
    const k = still * clamp01(a.pitch / 0.3);
    const u = (t * 2.7) % 1;
    const bark = Math.sin(t * 0.8) > -0.75 ? Math.max(0, Math.sin(u * Math.PI * 1.7)) * (u < 0.59 ? 1 : 0) : 0;
    p.hips += k * (0.1 + 0.05 * bark);
    p.lower += k * (0.022 - 0.012 * bark);
    neck += (0.42 + 0.08 * bark - neck) * k;
    head += (0.62 + 0.14 * bark - head) * k;
    p.jaw += (0.05 + 0.75 * bark - p.jaw) * k;
    p.neckYaw = 0.1 * k * Math.sin(t * 0.5);
    p.headYaw = 0;
    p.headRoll = 0.1 * k * Math.sin(t * 0.7);
    tail -= 0.08 * k * bark;
    p.tailYaw = 0.1 * k * Math.sin(t * 8);
    for (let i = 0; i < 4; i++) {
      const L = p.legs[i];
      L.a += k * (i < 2 ? 0.26 - 0.1 * (i % 2) : -0.16 + 0.12 * (i % 2));
      if (i < 2) L.l += 0.12 * bark * k;
      L.out += 0.06 * k;
    }
    p.earBack[0] = p.earBack[1] = 0.2 * bark * k;
  } else if (a.state === "visit") {
    const w = Math.sin(t * 15);
    neck += 0.12 * still;
    head += 0.3 * still;
    p.tailYaw = 0.55 * still * w;
    p.chestYaw = 0.05 * still * Math.sin(t * 15 - 1.2);
    p.headRoll = 0.16 * still * Math.sin(t * 1.4);
    p.earBack[0] = p.earBack[1] = 0.45 * still + 0.55 * run;
    p.jaw = 0.16 + 0.05 * Math.sin(t * 13);
  }
  carry(p, neck, head, tail);
}

export const SPITZ: ForestBeast = {
  body: "spitz",
  pose: spitzPose,
  stride(v) {
    const run = running(v),
      trot = trotting(v);
    return PROWL_M * clamp01(v / 0.7) * (1 - trot - run) + TROT_M * trot + GALLOP_M * run;
  },
  coat: (a) => SPITZ_COATS[a.seed > 0.5 ? 1 : 0],
  place(_a, _at, lean) {
    lean.x = 0;
  },
};
