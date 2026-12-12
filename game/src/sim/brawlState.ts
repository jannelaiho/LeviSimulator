// The brawl state accessor and the heat level at which police come, kept apart so wanted, climb, pee, physics and
// vehicle need not import brawl.ts. brawl.ts re-exports them.
import type { BrawlState } from "./brawl";
import type { SimState } from "./types";

export const POLICE_HEAT = 80;

export function brawlState(s: SimState): BrawlState {
  if (!s.brawl) {
    s.brawl = {
      heat: 0,
      dignity: 100,
      downT: 0,
      downTotal: 0,
      swing: null,
      strikeSeq: 0,
      strikeKind: "punch",
      strikeMiss: false,
      spam: 0,
      calm: 99,
      bans: {},
      putka: null,
      policeComing: false,
      msgCd: 0,
      knockdowns: 0,
    };
  }
  return s.brawl;
}
