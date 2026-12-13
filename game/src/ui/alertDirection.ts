/**
 * Words for where an encounter is, from the player: "north-east, 420 m". World x is east and z is south
 * (see docs/agent-code-notes.md), so a negative dz is north.
 */
const POINTS = ["east", "south-east", "south", "south-west", "west", "north-west", "north", "north-east"];

export function compassWord(dx: number, dz: number): string {
  const d = Math.hypot(dx, dz);
  if (d < 30) return "right here";
  const i = Math.round(Math.atan2(dz, dx) / (Math.PI / 4));
  const dist = d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1)} km`;
  return `${POINTS[((i % 8) + 8) % 8]}, ${dist}`;
}
