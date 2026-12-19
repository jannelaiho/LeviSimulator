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
