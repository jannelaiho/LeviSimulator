/**
 * Where passengers sit in the helicopter (model.ts): behind the pilot, who stands at the origin, low enough that a
 * standing avatar stays hidden inside the cabin. Pure, so the unit tests can check the seats against the cabin.
 */
import { PAX_SEATS } from "./wire";

/** metres: the seats above the skids (the pilot's too; an avatar standing there is hidden inside the cabin) */
export const SEAT_LIFT = 0.6;

/** each seat's x (right) and z (back) in the helicopter's own frame, metres */
export const SEATS: readonly (readonly [number, number])[] = [
  [-0.42, 0.55],
  [0.42, 0.55],
  [0, 0.9],
];

/** the lowest seat not set in the bit mask `taken`, or -1 when all are */
export function freeSeat(taken: number): number {
  for (let i = 0; i < PAX_SEATS; i++) if (!(taken & (1 << i))) return i;
  return -1;
}

/**
 * The seat's world position in a helicopter standing at x, z turned to `yaw` (three.js rotation about y; the
 * cabin's tilt is left out), written into `out`. Allocates nothing.
 */
export function seatAt(x: number, z: number, yaw: number, seat: number, out: { x: number; z: number }): void {
  const [sx, sz] = SEATS[seat] ?? SEATS[0];
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  out.x = x + sx * c + sz * s;
  out.z = z - sx * s + sz * c;
}
