export type Stage = "fetch" | "carry";

export const REACH = 3.5;
export const SHOP_REACH = 4;
export const SAFE_MPS = 3.6;
export const WOBBLE_PER_MPS = 1.5;
export const CRASH_HIT = 35;
export const BASE = 10;
export const COND_PAY = 55;
export const PUNCT_PAY = 55;
export const REDO_CUT = 10;
export const FAST_MPS = 6.5;
export const SLOW_MPS = 2.9;
export const ROUTE_FACTOR = 1.3;
export const DRIVE_WOBBLE_CAP = 3;

export const wobbleRate = (mps: number): number => Math.max(0, mps - SAFE_MPS) * WOBBLE_PER_MPS;

export const punctuality = (secs: number, metres: number): number => {
  const route = metres * ROUTE_FACTOR;
  const fast = route / FAST_MPS;
  const slow = route / SLOW_MPS;
  return Math.min(1, Math.max(0, (slow - secs) / (slow - fast)));
};

export const payout = (cond: number, secs: number, metres: number, ruined: number): number => {
  const c = Math.min(1, Math.max(0, cond / 100));
  const eur = BASE + COND_PAY * (1 - (1 - c) * (1 - c)) + PUNCT_PAY * punctuality(secs, metres) - REDO_CUT * ruined;
  return Math.max(BASE / 2, Math.round(eur / 5) * 5);
};

export const grade = (cond: number): string => (cond >= 85 ? "flawless" : cond >= 55 ? "a little lopsided" : "a modern art piece");

export const WARN = [75, 50, 25] as const;

export const LINES = {
  ask: '"The wedding cake never arrived! The ceremony is about to end and the guests are hungry. A shop in the village has a spare. Please hurry, but it is a very delicate cake!"',
  take: "The baker lowers the cake into your hands. It has three tiers and a tiny marzipan reindeer on top. Walk carefully, or be quick, but not both.",
  warn: ["The top tier is leaning.", "The reindeer has slid off the cake and into your sleeve.", "The cake is mostly an idea now."],
  crash: "You hit the ground and the cake keeps going without you.",
  ruined: "The cake is a heap of cream. Back to the shop for another one.",
  done: (eur: number, cond: number) => `The couple cuts a ${grade(cond)} cake. The groom's mother gives you €${eur} and a very long hug.`,
  wait: ['"A cake. We asked for one cake."', '"Is it a bad sign if the cake is late?"'],
} as const;
