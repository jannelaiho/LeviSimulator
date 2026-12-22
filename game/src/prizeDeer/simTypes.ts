export interface PrizeDeerState {
  v: 1;
  /** Null until its owner has named it at the farm. */
  name: string | null;
  tint: number;
  mark: number;
}

export type PrizeDeerCommand = { a: "win" } | { a: "name"; name: string };
