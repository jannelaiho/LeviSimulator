import { hash01 } from "../npc/rng";
import { onceDark } from "../season/evening";
import type { Sun } from "../season/solar";
import type { SimState } from "../sim/types";

const DUSK_H = 20;
const DARK_DEG = 3;
const LATEST_H = 22;
const LASTS_H = 3;
const ASH_UNTIL_H = 4;
const DAY_MIN = 1440;

export const LIT_AT_MIN = 10;
const FULL_AT_MIN = 40;
const SINKS_FROM_MIN = 120;
const END_MIN = LASTS_H * 60;
const HEAT_AT_END = 0.3;
export const EMBERS = 0.12;
const EMBERS_AT_MIN = END_MIN + 45;

export const PILE_R = 2.3;
export const SAUSAGE_REACH_M = PILE_R + 1.8;
export const WITCHES_AT = 4;
export const PEOPLE = { low: 7, medium: 10, high: 13 } as const;

export const startHour = (sun: Sun): number => onceDark(sun, DUSK_H, DARK_DEG, LATEST_H);
export const endHour = (sun: Sun): number => startHour(sun) + LASTS_H;

export interface Burn {
  /** 0 is cold, 1 the full blaze */
  heat: number;
  /** how much of the wood is gone, 0 to 1 */
  burnt: number;
}

const between = (t: number, from: number, to: number): number => Math.min(1, Math.max(0, (t - from) / (to - from)));

/** The same for everybody: it follows only from the clock and the time it is lit, in minutes of the day. */
export function burnAt(minute: number, start: number, out: Burn): Burn {
  const t = (((minute - start) % DAY_MIN) + DAY_MIN) % DAY_MIN;
  const ashFor = DAY_MIN - start + ASH_UNTIL_H * 60;
  if (t < LIT_AT_MIN || t >= ashFor) {
    out.heat = out.burnt = 0;
    return out;
  }
  out.burnt = between(t, LIT_AT_MIN, END_MIN);
  if (t < SINKS_FROM_MIN) out.heat = Math.max(0.08, between(t, LIT_AT_MIN, FULL_AT_MIN));
  else if (t < END_MIN) out.heat = 1 - (1 - HEAT_AT_END) * between(t, SINKS_FROM_MIN, END_MIN);
  else out.heat = HEAT_AT_END - (HEAT_AT_END - EMBERS) * between(t, END_MIN, EMBERS_AT_MIN);
  return out;
}

export interface Place {
  x: number;
  z: number;
}

const ARC_FOR_WITCHES = 1.5;
const WITCH_RING_M = 4.6;

/** The first four are the witches, close together and nearest to the sausages; the villagers stand round the rest. */
export function ring(at: Place, villagers: number): Place[] {
  const out: Place[] = [];
  const put = (a: number, r: number) => out.push({ x: at.x + Math.sin(a) * r, z: at.z + Math.cos(a) * r });
  for (let i = 0; i < WITCHES_AT; i++) put((i / (WITCHES_AT - 1) - 0.5) * ARC_FOR_WITCHES * 0.75, WITCH_RING_M);
  const open = Math.PI * 2 - ARC_FOR_WITCHES;
  for (let i = 0; i < villagers; i++) {
    const a = ARC_FOR_WITCHES / 2 + ((i + 0.5 + (hash01(i, 1, 0x4b) - 0.5) * 0.4) / villagers) * open;
    put(a, 5.6 + hash01(i, 2, 0x4b) * 1.6);
  }
  return out;
}

export function eatSausage(s: SimState): void {
  s.stats.energy = Math.min(100, s.stats.energy + 10);
  s.stats.fun += 2;
}

export const LINES = {
  wait: ['"Matti has the matches. Matti is in the sauna."', '"It is not a pile of rubbish. It is a tradition."', '"Is that my pallet?"'],
  burns: [
    '"The smoke keeps the witches away."',
    '"There goes my left ski. The right one broke in January."',
    '"You smell of this until May."',
    '"Stand on the other side. The smoke will follow you."',
    '"Is that my pallet?" "It was."',
  ],
  sinks: ['"Now you could bake a potato. Nobody brought a potato."', '"Somebody has to stay and watch it. Not me."'],
  witches: [
    '"It does not keep us away."',
    '"We came for the sausages."',
    '"Who put our spare broom in there?"',
    '"Our coffee pot is empty. It was always empty."',
  ],
  sausage: "Black on one side, cold on the other. The witches did the cooking.",
} as const;
