export interface ColdState {
  v: 1;
  /** the thermometer is off its nail and in the player's hand */
  out: boolean;
  /** the last night a reading was written down */
  night: number | null;
}

export type ColdCommand = { a: "take" } | { a: "back" } | { a: "write"; night: number; tempC: number };
