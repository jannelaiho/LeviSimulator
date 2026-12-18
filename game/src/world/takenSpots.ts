const spots: number[] = [];

export function takeSpot(x: number, z: number, r: number): void {
  spots.push(x, z, r);
}

export function spotTaken(x: number, z: number, r: number): boolean {
  for (let i = 0; i + 2 < spots.length; i += 3) {
    const dx = spots[i] - x,
      dz = spots[i + 1] - z,
      m = spots[i + 2] + r;
    if (dx * dx + dz * dz < m * m) return true;
  }
  return false;
}

export function takenSpots(): readonly number[] {
  return spots;
}

export function clearTakenSpots(): void {
  spots.length = 0;
}
