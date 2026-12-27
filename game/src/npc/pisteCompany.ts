import { clamp } from "./rng";

/** Metres round the player within which the skiers of their own piste are counted. */
export const COMPANY_R = 200;
/** Metres along the piste, up and down from the player, where somebody who keeps them company starts. */
export const COMPANY_UP_M = [60, 240] as const;
export const COMPANY_DOWN_M = [130, 420] as const;
/** Nobody nearer than this to the player is taken away to make room on the player's own piste. */
export const COMPANY_TAKEN_FROM_M = 320;
/** Somebody who starts above a moving player comes down faster than the player by this much, up to the top speed in m/s. */
export const COMPANY_PASS = [1.12, 1.35] as const;
export const COMPANY_PASS_V = 17;

/** The fewest while the lifts run, unless the weather keeps people at home (a crowd under QUIET_CROWD). */
const COMPANY_LEAST = 2;
const QUIET_CROWD = 0.5;
const AT_NOON: Record<string, number> = { novice: 6, easy: 6, intermediate: 5, advanced: 3 };

/**
 * How many skiers belong within COMPANY_R of somebody on a piste: most on the easy ones, fewest on the black ones, fewer in the
 * evening, in bad weather and on a slow device, and each piste a little busier or quieter than the next (`share`, 0 to 1).
 */
export function companyWanted(difficulty: string, share: number, life: number, crowd: number, budget: number): number {
  if (life <= 0) return 0;
  const n = (AT_NOON[difficulty] ?? 5) * (0.75 + 0.5 * share) * life * clamp(crowd, 0, 1.5) * (0.5 + 0.5 * budget);
  return crowd < QUIET_CROWD ? Math.round(n) : Math.max(COMPANY_LEAST, Math.round(n));
}
