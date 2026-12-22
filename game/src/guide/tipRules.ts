const GAP_S = 600;
const MAX_TIPS = 3;
const NEWCOMER_NIGHT_GAP_S = 240;
const NEWCOMER_MAX_TIPS = 6;

export type TipTurn = "none" | "night" | "any";

/** Which tips may come now: a newcomer's nights are short of things to do, so something open at night may come sooner. */
export function tipTurn(newcomer: boolean, night: boolean, sinceTip: number, tips: number): TipTurn {
  if (tips >= (newcomer ? NEWCOMER_MAX_TIPS : MAX_TIPS)) return "none";
  if (sinceTip >= GAP_S) return "any";
  return newcomer && night && sinceTip >= NEWCOMER_NIGHT_GAP_S ? "night" : "none";
}

export interface TipRank {
  night: boolean;
  d: number;
}

export const tipBeats = (a: TipRank, b: TipRank | null): boolean => !b || (a.night === b.night ? a.d < b.d : a.night);
