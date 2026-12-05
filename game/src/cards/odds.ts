/**
 * (cards) Pack odds, bad-luck protection and the collection score. Pure functions, no DOM: the album uses them
 * to open a pack, and the odds simulation (node, outside the game) runs the same code.
 *
 * One card = one rarity roll, then one card of that rarity, then one finish roll.
 *   rarity   RATE per card. Pity: every card that is not rare-or-better raises the next card's chance a little
 *            from SOFT on, and the HARD-th card is guaranteed (same for epic-or-better and legendary).
 *            A pack's third card is at least uncommon when the first two were common.
 *   card     undiscovered cards of that rarity weigh UNSEEN_WEIGHT, owned ones 1 (helps a big pool fill up)
 *   finish   SPECIAL chance per card, split by FINISHES weights; with its own soft / hard pity
 */
export const RARITIES = ["common", "uncommon", "rare", "epic", "legendary"] as const;
export type Rarity = 0 | 1 | 2 | 3 | 4;
/** base chance per card of each rarity (sums to 1) */
export const RATE = [0.594, 0.27, 0.1, 0.03, 0.006];
/** points per distinct card in the collection score */
export const RARITY_POINTS = [1, 2, 5, 12, 30];

export interface FinishDef {
  id: string;
  name: string;
  /** chance per card (base, before pity) */
  p: number;
  /** collection score multiplier */
  mul: number;
}
export const FINISHES: FinishDef[] = [
  { id: "base", name: "Base", p: 0, mul: 1 },
  { id: "holo", name: "Holo", p: 1 / 12, mul: 1.5 },
  { id: "golden", name: "Golden", p: 1 / 40, mul: 2 },
  { id: "glitch", name: "Glitch", p: 1 / 60, mul: 2 },
  { id: "fullart", name: "Full art", p: 1 / 80, mul: 2.5 },
  { id: "signed", name: "Signed", p: 1 / 120, mul: 3 },
];
FINISHES[0].p = 1 - FINISHES.slice(1).reduce((a, f) => a + f.p, 0);
/** chance per card of any special finish (holo or better) */
export const SPECIAL = 1 - FINISHES[0].p;

/** undiscovered cards are this many times as likely as ones you own (within the rolled rarity) */
export const UNSEEN_WEIGHT = 3;
export const PACK_SIZE = 3;

/**
 * Bad-luck protection. Counters = cards pulled since the last hit of that tier (or better).
 * From `soft` dry cards on the chance climbs (quadratically) towards 1; the `hard`-th dry card is a hit.
 * Hard ceilings sit where ~10 % of players would still be dry without protection.
 */
export const PITY = {
  /** rare or better: base 13.6 % per card */
  r: { soft: 10, hard: 17 },
  /** epic or better: base 3.6 % */
  e: { soft: 40, hard: 64 },
  /** legendary: base 0.6 % (the hard ceiling = 128 packs) */
  l: { soft: 240, hard: 384 },
  /** any special finish: base 14.6 % */
  f: { soft: 9, hard: 16 },
};
export interface Pity {
  r: number;
  e: number;
  l: number;
  f: number;
}
export const freshPity = (): Pity => ({ r: 0, e: 0, l: 0, f: 0 });

/** chance of a hit after `dry` misses, with base chance `p` */
export function pityChance(p: number, dry: number, t: { soft: number; hard: number }, on = true): number {
  if (!on) return p;
  if (dry + 1 >= t.hard) return 1;
  if (dry < t.soft) return p;
  const k = (dry - t.soft + 1) / (t.hard - t.soft);
  return p + (1 - p) * k * k;
}

const atLeast = (r: number) => RATE.slice(r).reduce((a, b) => a + b, 0);

/** Roll one card's rarity and finish (updates the pity counters). minRarity: 1 = at least uncommon. */
export function rollCard(rng: () => number, pity: Pity, minRarity = 0, on = true): { rarity: Rarity; finish: number } {
  const pL = pityChance(RATE[4], pity.l, PITY.l, on);
  const pE = Math.max(pityChance(atLeast(3), pity.e, PITY.e, on), pL);
  const pR = Math.max(pityChance(atLeast(2), pity.r, PITY.r, on), pE);
  const pU = minRarity >= 1 ? 1 : Math.max(atLeast(1), pR);
  const u = rng();
  const rarity: Rarity = u < pL ? 4 : u < pE ? 3 : u < pR ? 2 : u < pU ? 1 : 0;
  pity.l = rarity >= 4 ? 0 : pity.l + 1;
  pity.e = rarity >= 3 ? 0 : pity.e + 1;
  pity.r = rarity >= 2 ? 0 : pity.r + 1;
  const finish = rng() < pityChance(SPECIAL, pity.f, PITY.f, on) ? specialFinish(rng) : 0;
  pity.f = finish ? 0 : pity.f + 1;
  return { rarity, finish };
}

/** which special finish (1..), by the FINISHES weights */
function specialFinish(rng: () => number): number {
  let v = rng() * SPECIAL;
  for (let i = 1; i < FINISHES.length; i++) if ((v -= FINISHES[i].p) < 0) return i;
  return FINISHES.length - 1;
}

/** A finish at the normal base odds, without pity and without touching any counter (trade-ups). */
export function rollFinish(rng: () => number): number {
  return rng() < SPECIAL ? specialFinish(rng) : 0;
}

/** Pick one card index from `pool` (indices of one rarity); owned(i) = how many copies you have. */
export function pickCard(rng: () => number, pool: readonly number[], owned: (i: number) => number): number {
  let total = 0;
  for (const i of pool) total += owned(i) ? 1 : UNSEEN_WEIGHT;
  let v = rng() * total;
  for (const i of pool) if ((v -= owned(i) ? 1 : UNSEEN_WEIGHT) < 0) return i;
  return pool[pool.length - 1];
}

export interface Pull {
  card: number;
  rarity: Rarity;
  finish: number;
}

/** A whole pack: PACK_SIZE cards, the last at least uncommon if all before it were common. */
export function rollPack(rng: () => number, pity: Pity, byRarity: readonly (readonly number[])[], owned: (i: number) => number, on = true): Pull[] {
  const out: Pull[] = [];
  for (let k = 0; k < PACK_SIZE; k++) {
    const min = on && k === PACK_SIZE - 1 && out.every((p) => p.rarity === 0) ? 1 : 0;
    const { rarity, finish } = rollCard(rng, pity, min, on);
    const card = pickCard(rng, byRarity[rarity], (i) => owned(i) + out.filter((p) => p.card === i).length);
    out.push({ card, rarity, finish });
  }
  return out;
}

/** "1 in 12" for a finish, "1 in 1 700" for a specific card */
export function oneIn(p: number): string {
  const n = Math.round(1 / p);
  return `1 in ${n >= 10000 ? n.toLocaleString("en-GB").replace(/,/g, " ") : n}`;
}
