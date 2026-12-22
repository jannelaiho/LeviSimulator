/** vcol JOIN_TAG 0x100000 (bits 20..23 = 0001, never bit 23, so no worker change); old clients ignore it. */
export const JOIN_TAG = 0x100000;
export const JOIN_TAG_MASK = 0xf00000;
export const JK = { bus: 1, coach: 2, torch: 3, lie: 4, sparkler: 5, derby: 6 } as const;

export const joinToWire = (kind: number, liftCm = 0): number => JOIN_TAG | (kind & 15) | ((Math.max(0, Math.min(127, Math.round(liftCm))) & 127) << 4);
export function joinFromWire(v: number): { kind: number; lift: number } | null {
  if ((v & JOIN_TAG_MASK) !== JOIN_TAG) return null;
  const kind = v & 15;
  if (kind < 1 || kind > JK.derby) return null;
  return { kind, lift: ((v >> 4) & 127) / 100 };
}

/** What another player rides or holds; in a car vcol is its paint, which can look like the tag. */
export const joinOf = (c: { mode: string; interior: string; vcol: number }): ReturnType<typeof joinFromWire> =>
  (c.mode === "walk" || c.mode === "ski") && !c.interior ? joinFromWire(c.vcol) : null;

/** Sits in the village bus or a tour coach. */
export function aboardBus(c: { mode: string; interior: string; vcol: number }): boolean {
  const kind = joinOf(c)?.kind;
  return kind === JK.bus || kind === JK.coach;
}

/** Driving a sleigh in the reindeer derby: 0 to 1, how far the reindeer's head is down eating; -1 when not in a sleigh. */
export const derbyFromWire = (v: number): number => ((v & (JOIN_TAG_MASK | 15)) === (JOIN_TAG | JK.derby) ? Math.min(1, ((v >> 4) & 127) / 100) : -1);

/** The same for another player; in a car the value is its paint. */
export const derbyOf = (c: { mode: string; interior: string; vcol: number }): number => (c.mode === "walk" && !c.interior ? derbyFromWire(c.vcol) : -1);
