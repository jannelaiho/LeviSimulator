/** The hut while playing offline: the player's own wood box and page of the guest book. */
export interface OwnHut {
  day: number;
  wood: number;
  left: number;
  took: number;
  line: number;
}

export interface HutState {
  v: 1;
  /** chopped logs in the player's arms */
  logs: number;
  /** real seconds the stove still burns */
  fire: number;
  /** Helsinki day of the last signature in the shared book, 0 for never */
  signed: number;
  own: OwnHut;
}

export type HutCommand =
  | { a: "chop" }
  | { a: "stack"; n: number; first: boolean }
  | { a: "fire"; s: number }
  | { a: "signed"; day: number }
  | { a: "ownLight"; day: number }
  | { a: "ownStack"; day: number }
  | { a: "ownSign"; day: number; line: number };
