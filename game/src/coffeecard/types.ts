/** One pass of the knife or the ink on a rubber stamp, in a square of 100 by 100. */
export type Mark = { ink: string } | { cut: string } | { line: string; w: number; cut?: true } | { text: string; x: number; y: number; px: number; cut?: true };

export interface CardPlace {
  venue: string;
  name: string;
  pad: "cafe" | "bar" | "hotel";
  stamp: readonly Mark[];
}

export type Leaf = readonly CardPlace[];
