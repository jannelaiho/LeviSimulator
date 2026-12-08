/**
 * Ground taken by things placed by rule after the world loaded (rental huts, the season's decorations, the tours
 * kiosk), each with the room it keeps round itself, for a placer that runs after all of them (the mölkky pitch).
 * Reporting a spot changes nothing for the thing itself: it is placed exactly as before and only says where it went.
 */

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
