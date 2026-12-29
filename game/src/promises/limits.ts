/** A promise is told to friends and saved by its place in this list: append, never reorder. */
export const KINDS = ["drink", "fall", "fight", "spend", "drive", "bar"] as const;
export type PromiseKind = (typeof KINDS)[number];

export const HOLDING = 0;
export const BROKEN = 1;
export const KEPT = 2;

export const TRIES_MAX = 99;
export const HELD_MAX = 9_999_999;
