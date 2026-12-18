import type { BrawlState } from "./brawlTypes";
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
