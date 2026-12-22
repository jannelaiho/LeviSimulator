export interface SledPaint {
  name: string;
  hex: string;
}

/** Append only: a save and the wire hold the index, and a friend's game knows the owner's machine by the exact hex. */
export const SLED_PAINTS: readonly SledPaint[] = [
  { name: "Barn red", hex: "#8a3022" },
  { name: "Cloudberry", hex: "#d88a1e" },
  { name: "Coffee-pot blue", hex: "#2b5f8f" },
  { name: "Bog green", hex: "#4d5b2c" },
];

export const isSledPaint = (hex: string): boolean => SLED_PAINTS.some((p) => p.hex === hex.toLowerCase());
