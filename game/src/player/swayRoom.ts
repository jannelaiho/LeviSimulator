const STEP_M = 0.1;

/** How much of a tipsy camera's sideways sway (0 to 1) fits before it meets a wall. */
export function swayRoom(x: number, z: number, dx: number, dz: number, y: number, blocked?: (x: number, z: number, y?: number) => boolean): number {
  if (!blocked) return 1;
  const steps = Math.ceil(Math.hypot(dx, dz) / STEP_M);
  for (let i = 1; i <= steps; i++) if (blocked(x + (dx * i) / steps, z + (dz * i) / steps, y)) return (i - 1) / steps;
  return 1;
}
