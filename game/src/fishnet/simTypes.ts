import type { Fish } from "../sim/minigamesTypes";
import type { FindId } from "./finds";

export type NetItem = { fish: Fish } | { find: FindId };

export interface FishnetState {
  v: 1;
  /** Helsinki day number the net went down, null while there is none in the water */
  set: number | null;
  /** what is still in the net while it is being lifted, next one first */
  left: NetItem[] | null;
  last: NetItem | null;
  pulls: number;
  lifted: number;
  dry: number;
  finds: FindId[];
  /** ids from a newer game, kept so that an older tab does not throw them away */
  later?: string[];
}

/** `today` is the Helsinki day number, passed in because the simulation has no real clock. */
export type FishnetCommand = { a: "set"; today: number } | { a: "pull"; today: number } | { a: "returnRing" };
