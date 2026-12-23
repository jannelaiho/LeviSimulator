import type { PocketId } from "./defs";
import type { GunId } from "../combat/weapons";

export interface LootState {
  key: string;
  taken: number[];
  /** what was taken under the last few other keys: a reload starts alone, before the room answers */
  before?: { key: string; taken: number[] }[];
  pocket: PocketItem[];
  lamp?: boolean;
}

export type LootCommand =
  | { a: "taken"; key: string; idx: number[] }
  | { a: "pocket"; id: PocketId; owner?: number; left?: number }
  | { a: "gun"; id: GunId }
  | { a: "use"; i: number }
  | { a: "spend"; i: number }
  | { a: "remove"; i: number }
  | { a: "return"; i: number }
  | { a: "lamp" }
  | { a: "flare" }
  | { a: "pebble" }
  | { a: "unground"; id: number };

export interface PocketItem {
  id: PocketId;
  n: number;
  owner?: number;
}
