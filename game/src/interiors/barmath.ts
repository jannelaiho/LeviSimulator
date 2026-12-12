// Hash and noise helpers for the bar games, kept apart so the games need not import bargames.ts.

/** Small deterministic hash -> 0..1 (names, NPC strength per venue). */
export function h01(str: string, k = 0): number {
  let h = 2166136261 ^ k;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** Gaussian (Box-Muller) from a 0..1 source. */
export function gauss(r: () => number): number {
  const u = Math.max(1e-9, r());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}
