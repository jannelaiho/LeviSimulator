/** vcol JOIN_TAG 0x100000 (bits 20..23 = 0001, never bit 23, so no worker change); old clients ignore it. */
export const JOIN_TAG = 0x100000;
export const JOIN_TAG_MASK = 0xf00000;
export const JK = { bus: 1, coach: 2, torch: 3, lie: 4, sparkler: 5 } as const;

export const joinToWire = (kind: number, liftCm = 0): number => JOIN_TAG | (kind & 15) | ((Math.max(0, Math.min(127, Math.round(liftCm))) & 127) << 4);
export function joinFromWire(v: number): { kind: number; lift: number } | null {
  if ((v & JOIN_TAG_MASK) !== JOIN_TAG) return null;
  const kind = v & 15;
  if (kind < 1 || kind > 5) return null;
  return { kind, lift: ((v >> 4) & 127) / 100 };
}
