/** When and how the show launches shells: a pure function of the shared world minute, so every player sees the same one. */
export interface FirePlan {
  seed: number;
  /** Shells in this burst. */
  k: number;
  /** Seconds into the minute the burst starts. */
  lag: number;
}

const hash = (n: number): number => {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  return (h ^ (h >>> 13)) >>> 0;
};

/** Roughly one burst per world minute (a minute lasts a real second online). Null: a quiet beat. */
export function firePlan(minute: number): FirePlan | null {
  const seed = hash(Math.floor(minute)) || 1;
  const u = (seed >>> 8) / 16777216;
  if (u > 0.8) return null;
  return { seed, k: u < 0.2 ? 3 : 1, lag: ((seed & 255) / 255) * 0.5 };
}
