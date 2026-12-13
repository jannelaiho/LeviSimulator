/** A building that has a door: its centre and its door point, in world metres. */
interface Doored {
  x: number;
  z: number;
  door: readonly [number, number];
}

/**
 * The yaw a new trip starts with: facing the door of the nearest building within 15 m of the spawn, so the camera
 * behind the player stands out in the street looking at the building. Facing away put the camera against the wall,
 * under the entrance canopy, with the door and its posts filling the first frame.
 */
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
  // forward is (-sin yaw, -cos yaw): point it from the door back into the building
  return Math.atan2(best.door[0] - best.x, best.door[1] - best.z);
}
