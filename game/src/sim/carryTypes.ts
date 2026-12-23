import type { ItemId } from "./itemTypes";
import type { StolenSkis } from "./driveTypes";

export type HandHintKind = "eat" | "drink" | "give" | "take";
export interface HandHints {
  seq: number;
  ring: string[];
}

export interface CarryState {
  hand: HeldDrink | null;
  smoke: { drags: number; burn: number } | null;
  cigs: number;
  ground: GroundItem[];
  nextId: number;
  sipT: number;
  dragT: number;
  sipSeq: number;
  dragSeq: number;
  lightSeq: number;
  litSeq: number;
  coughSeq: number;
  spillSeq: number;
  fly: { seq: number; id: number; x: number; y: number; z: number } | null;
  /** The ground item last put down by hand. */
  put?: number;
  spillCd: number;
  emptyT: number;
  bum?: import("./bumTypes").BumState;
  act?: HandHints;
}

export type CarryCommand =
  | { a: "use"; smoke?: boolean }
  | { a: "drop"; put?: boolean }
  | { a: "toss" }
  | { a: "tossLand"; item: ItemId; x: number; y: number; z: number; yaw: number; total: number }
  | import("./bumTypes").BumCommand;

export interface GroundItem {
  id: number;
  kind: "skis" | "drink";
  x: number;
  y: number;
  z: number;
  yaw: number;
  t: number;
  day: number;
  item?: ItemId;
  sips?: number;
  total?: number;
  stolen?: StolenSkis | null;
  /** Lies on a roof or another top, at `y`. Everything else lies on the ground. */
  high?: boolean;
}

export interface HeldDrink {
  item: ItemId;
  sips: number;
  total: number;
}
