/**
 * (social) "A voluntary administrative fee": offering the poliisi money during the friendly chat (src/player/crime.ts
 * talk card → sim/crime.ts policeTalk). Pure: the sim applies the result.
 *
 * The joke: Finnish poliisi are incorruptible. It almost never works and it makes things worse: an attempted-bribery
 * charge (BRIBE_CHARGE + the amount on top of the usual fine) and a deadpan line. Very rarely a tired officer
 * (TIRED_PCT % of officers, deterministic per officer) at 03–05 lets a minor thing go for the smallest amount,
 * "for the coffee fund". Serious offences (guns, shots, robbery, hit-and-run, ★★★) never: you are arrested
 * (the normal arrest, played out on the spot). The pulla stays the reliable soft option.
 */

export type BribeOutcome = "coffee" | "refused" | "arrest";

/** extra fine for attempted bribery of an official, on top of the usual fine and the amount offered */
export const BRIBE_CHARGE = 50;
/** % of officers who are tired enough (deterministic per officer) */
export const TIRED_PCT = 6;
/** chance a tired officer actually takes the coffee money (smallest amount, minor offence, 03–05) */
export const COFFEE_P = 0.85;

const SERIOUS = /gun|shoot|shot|flare|rob|hit-and-run|hit and run|ran (someone|people|a pedestrian) over|rammed|officer|carjack/i;

/** The amounts on the card, scaled to the fine at stake (talk fines are €40–80). */
export function bribeAmounts(stars: number): number[] {
  return stars <= 1 ? [10, 20, 50] : [20, 50, 100];
}
export function isSerious(reason: string, stars: number): boolean {
  return stars >= 3 || SERIOUS.test(reason);
}
/** Deterministic per officer (seed from src/npc/police.ts). */
export function tiredOfficer(officer: number): boolean {
  let h = Math.imul((Math.floor(officer * 1e6) ^ 0x5bd1e995) >>> 0, 2654435761) >>> 0;
  h = (h ^ (h >>> 15)) >>> 0;
  return h % 100 < TIRED_PCT;
}

export interface BribeIn {
  amount: number;
  stars: number;
  reason: string;
  hour: number;
  /** officer seed (src/npc/police.ts Officer.seed); NaN/undefined = unknown = not tired */
  officer: number;
  knockdowns: number;
  /** 0..1 */
  roll: number;
  /** 0..1, picks the usual fine (€40..80) */
  roll2: number;
  /** test hook: force the officer's mood */
  forceTired?: boolean;
}
export interface BribeOut {
  outcome: BribeOutcome;
  /** fine to pay (before capping at the money you have); 0 for coffee / arrest */
  fine: number;
  /** what you hand over and they keep (coffee only) */
  paid: number;
  line: string;
}

const pick = <T>(a: T[], r: number): T => a[Math.min(a.length - 1, Math.floor(r * a.length))];
const REFUSED = [
  "The officer looks at the money. Then at you. Then writes for a long time. \"Lahjonnan yritys.\" (Attempted bribery.)",
  "\"We have a word for this in Finland,\" he says. \"It is a long word. It is on your fine now.\"",
  "His partner stops sipping her coffee. \"Did he just…\" \"He did.\" More paperwork. For you.",
  "\"Put that away. Slowly.\" He photographs it for the report. You are now in a report.",
];
const TOO_MUCH = "\"That's not coffee money. That's a bribe.\" The tired officer suddenly looks very awake.";
const COFFEE = [
  "It's 4 am. The officer looks at the note, then at the thermos. \"…For the coffee fund. This time.\" He nods you away.",
  "\"Kahvikassa,\" (the coffee fund) he mumbles, folding the note. \"Go home. Drink water. I never saw you.\"",
];
const ARREST = [
  "\"For THAT? With money?\" The handcuffs come out before you finish the sentence.",
  "Offering cash after that. Bold. \"Putka.\" (Cell.) The partner is already opening the van.",
];

export function bribeOutcome(b: BribeIn): BribeOut {
  const amounts = bribeAmounts(b.stars);
  const base = 40 + Math.round(b.roll2 * 4) * 10;
  if (isSerious(b.reason, b.stars)) return { outcome: "arrest", fine: 0, paid: 0, line: pick(ARREST, b.roll) };
  const tired = b.forceTired ?? (Number.isFinite(b.officer) && tiredOfficer(b.officer));
  const h = ((b.hour % 24) + 24) % 24;
  const minor = b.knockdowns < 2;
  if (tired && h >= 3 && h < 5 && minor) {
    if (b.amount <= amounts[0] && b.roll < COFFEE_P) return { outcome: "coffee", fine: 0, paid: b.amount, line: pick(COFFEE, b.roll2) };
    if (b.amount > amounts[0]) return { outcome: "refused", fine: base + BRIBE_CHARGE + b.amount, paid: 0, line: TOO_MUCH };
  }
  return { outcome: "refused", fine: base + BRIBE_CHARGE + b.amount, paid: 0, line: pick(REFUSED, b.roll) };
}

/** The officer the player is talking to (nearest on foot): its seed, for tiredOfficer(). NaN if none. */
export function nearestOfficerSeed(police: unknown, x: number, z: number): number {
  const vans = (police as { vans?: { officers: { x: number; z: number; seed: number; mode?: string }[] }[] }).vans ?? [];
  let best = NaN, bd = Infinity;
  for (const v of vans) for (const o of v.officers) {
    if (o.mode === "ride") continue;
    const d = Math.hypot(o.x - x, o.z - z);
    if (d < bd) (bd = d), (best = o.seed);
  }
  return best;
}
