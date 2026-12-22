export interface RoofRecord {
  /** Per part of the roof: the real day it was last cleared, 0 when this player never saw it cleared. */
  days: number[];
  /** Per part: how deep the snow was that came down, in centimetres. */
  fell: number[];
  owed: number;
  fine: number;
  /** The real day the buried doorway was dug free. */
  door: number;
}

export type RoofBook = Record<string, RoofRecord>;

export type RoofCommand =
  | { a: "clear"; roof: string; part: number; day: number; cm: number; paid: boolean }
  | { a: "door"; roof: string; day: number }
  | { a: "harm"; roof: string; what: "person" | "car"; car?: number }
  | { a: "swept"; x: number; y: number; z: number; nx: number; nz: number; seconds: number }
  | { a: "settle"; roof: string };
