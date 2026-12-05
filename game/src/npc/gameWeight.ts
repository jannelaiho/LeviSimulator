/**
 * (scores) How much one animal weighs. Every hare, fox, bird, moose and bear gets its own weight when it spawns:
 * most are ordinary, about one in twenty-five is a trophy past the usual maximum, and the closer to the species
 * record the rarer. The weight also sets how big it looks, so a big one can be picked out before the shot.
 * Shown when the carcass is taken (src/player/hunting.ts), which is also where the leaderboards hear of it.
 *
 * Math.random on purpose (not the seeded NPC Rng): the roll must not repeat between sessions, and it must not
 * shift the seeded spawn sequence.
 */
export interface WeightDef {
  /** usual range, kg */
  lo: number;
  hi: number;
  /** the heaviest there can be (a made-up but believable record) */
  rec: number;
  /** decimals when shown */
  digits: number;
}

export const GAME_KG = {
  hare: { lo: 2.0, hi: 4.4, rec: 5.8, digits: 2 },
  fox: { lo: 3.6, hi: 8.5, rec: 13.9, digits: 2 },
  ptarmigan: { lo: 0.42, hi: 0.72, rec: 0.91, digits: 2 },
  capercaillie: { lo: 2.9, hi: 4.9, rec: 6.7, digits: 2 },
  bear: { lo: 85, hi: 255, rec: 372, digits: 1 },
  mooseBull: { lo: 360, hi: 560, rec: 725, digits: 1 },
  mooseCow: { lo: 270, hi: 400, rec: 470, digits: 1 },
  mooseCalf: { lo: 110, hi: 170, rec: 195, digits: 1 },
} as const satisfies Record<string, WeightDef>;
export type WeightKind = keyof typeof GAME_KG;

const TROPHY = 0.04;

/** A weight for one animal, and its size next to an average one (0.93..1.07 usual, up to ~1.17 for a record). */
export function rollWeight(kind: WeightKind, rnd: () => number = Math.random): { kg: number; size: number } {
  const w: WeightDef = GAME_KG[kind];
  const k = 10 ** w.digits;
  if (rnd() < TROPHY) {
    // a trophy: past the usual maximum, squared so the record itself is a once-in-a-season animal
    const t = rnd() ** 2;
    return { kg: Math.round((w.hi + (w.rec - w.hi) * t) * k) / k, size: 1.07 + 0.1 * t };
  }
  const t = (rnd() + rnd()) / 2; // most are middling
  return { kg: Math.round((w.lo + (w.hi - w.lo) * t) * k) / k, size: 0.93 + 0.14 * t };
}

export const fmtKg = (kind: WeightKind, kg: number): string => `${kg.toFixed(GAME_KG[kind].digits)} kg`;
