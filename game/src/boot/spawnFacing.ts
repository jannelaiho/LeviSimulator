interface Doored {
  x: number;
  z: number;
  door: readonly [number, number];
}

export function spawnYaw(venues: readonly Doored[], spawn: { x: number; z: number }): number {
  let best: Doored | null = null;
  let bd = 15;
  for (const v of venues) {
    const d = Math.hypot(v.door[0] - spawn.x, v.door[1] - spawn.z);
    if (d < bd) {
      bd = d;
      best = v;
    }
  }
  if (!best) return 0;
  return Math.atan2(best.door[0] - best.x, best.door[1] - best.z);
}
