// The one string hash and the one seeded generator that content seeded from ids shares. Saved and shared content
// derives from these outputs, so they must never change; tests/seeded-unit.mjs pins them.

/** FNV-1a over UTF-16 code units; salt 0 is the plain hash. */
export function hashStr(s: string, salt = 0): number {
  let h = (2166136261 ^ salt) >>> 0;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h >>> 0;
}

/** Mulberry32; a seed of 0 is treated as 1. */
export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
