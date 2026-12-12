/**
 * Jonna's favour: staff prices at her bar. Kept apart from state.ts so the sim's price rule can read it without
 * importing the quest data, and it reads the save without creating legend state.
 */
import type { SimState } from "../sim/types";

/** Price factor for drinks at the bar where Jonna's favour applies. */
export const STAFF_PRICE = 0.7;
/** Steps in Jonna's arc; the favour is earned when all are done. */
const JONNA_STEPS = 3;

type S = SimState & { legend?: { steps?: { bartender?: number }; bar?: string } };

/** Price factor for drinks in a venue. */
export function staffPriceIn(s: SimState, venueId: string | null | undefined): number {
  const l = (s as S).legend;
  if (!venueId || !l || l.bar !== venueId) return 1;
  return (l.steps?.bartender ?? 0) >= JONNA_STEPS ? STAFF_PRICE : 1;
}
