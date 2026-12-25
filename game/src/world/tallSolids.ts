export const tallSolids: number[] = [];

export function addTallSolid(x: number, z: number, r: number, topY: number): void {
  tallSolids.push(x, z, r, topY);
}

export function hitsTallSolid(x: number, y: number, z: number, radius: number): boolean {
  for (let i = 0; i < tallSolids.length; i += 4) {
    const dx = x - tallSolids[i];
    const dz = z - tallSolids[i + 1];
    const reach = tallSolids[i + 2] + radius;
    if (dx * dx + dz * dz < reach * reach && y < tallSolids[i + 3]) return true;
  }
  return false;
}

/** Moves a circle at height y out of the masts and pylons that reach up to it. */
export function offTallSolids(at: { x: number; z: number }, y: number, radius: number): boolean {
  let hit = false;
  for (let i = 0; i < tallSolids.length; i += 4) {
    const dx = at.x - tallSolids[i],
      dz = at.z - tallSolids[i + 1],
      reach = tallSolids[i + 2] + radius;
    const d2 = dx * dx + dz * dz;
    if (d2 >= reach * reach || d2 < 1e-6 || y >= tallSolids[i + 3]) continue;
    const k = reach / Math.sqrt(d2);
    at.x = tallSolids[i] + dx * k;
    at.z = tallSolids[i + 1] + dz * k;
    hit = true;
  }
  return hit;
}
