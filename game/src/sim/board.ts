import type { SimState, Stats } from "./types";

export const BOARD_POWDER_MU = 0.07;
export const BOARD_PUSH = 0.6;
export const BOARD_SKID_MU = 0.45;

export const ownsBoard = (st: Stats): boolean => st.hasSkis && !!st.board && !st.xcSkis;

export function onBoard(s: SimState): boolean {
  const stolen = s.drive?.skis;
  if (stolen) return stolen.kind === "board";
  return ownsBoard(s.stats);
}
