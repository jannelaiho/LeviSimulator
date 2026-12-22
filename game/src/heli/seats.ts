import { PAX_SEATS } from "./wire";

/** metres: the seats above the skids (the pilot's too; an avatar standing there is hidden inside the cabin) */
export const SEAT_LIFT = 0.6;

/** each seat's x (right) and z (back) in the helicopter's own frame, metres */
export const SEATS: readonly (readonly [number, number])[] = [
  [-0.42, 0.55],
  [0.42, 0.55],
  [0, 0.9],
];

/** where a helicopter is and how it leans, as its model is drawn */
export interface Tilted {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly roll: number;
}

/** metres from a standing passenger's feet to the middle of the body, which is what the cabin carries round as it tilts */
const MIDDLE_M = 0.9;

export function freeSeat(taken: number): number {
  for (let i = 0; i < PAX_SEATS; i++) if (!(taken & (1 << i))) return i;
  return -1;
}

export function seatAt(x: number, z: number, yaw: number, seat: number, out: { x: number; z: number }): void {
  const [sx, sz] = SEATS[seat] ?? SEATS[0];
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  out.x = x + sx * c + sz * s;
  out.z = z - sx * s + sz * c;
}

/** the feet of a passenger who stays upright in a tilted cabin: the middle of the body keeps its place in it, so nobody pokes out through the shell */
export function tiltedSeat(h: Tilted, seat: number, out: { x: number; y: number; z: number }): void {
  const [sx, sz] = SEATS[seat] ?? SEATS[0];
  const up = SEAT_LIFT + MIDDLE_M;
  const cr = Math.cos(h.roll);
  const sr = Math.sin(h.roll);
  const cp = Math.cos(h.pitch);
  const sp = Math.sin(h.pitch);
  const x = sx * cr + up * sr;
  const y = up * cr - sx * sr;
  const z = y * sp + sz * cp;
  const c = Math.cos(h.yaw);
  const s = Math.sin(h.yaw);
  out.x = h.x + x * c + z * s;
  out.y = h.y + y * cp - sz * sp - MIDDLE_M;
  out.z = h.z - x * s + z * c;
}
