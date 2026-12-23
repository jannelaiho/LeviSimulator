import type { SimState } from "../sim";
import { PAX_SEATS } from "./wire";

/** marks a save taken mid-ride, so loading it puts the player on the ground instead of in the sky */
export type HeliPassenger = SimState & { heliRide?: 1 };
export const isHeliPassenger = (s: SimState): boolean => !!(s as HeliPassenger).heliRide;

/** metres: the seats above the skids (the pilot's too; an avatar standing there is hidden inside the cabin) */
export const SEAT_LIFT = 0.6;

/** metres: the floor under a seated passenger's boots above the skids, clear of the rounded belly */
export const FLOOR_M = 0.88;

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

/** where the floor under a seat is in a leaning helicopter; `lean` turns the body standing there to match */
export function tiltedSeat(h: Tilted, seat: number, out: { x: number; y: number; z: number }): void {
  const [sx, sz] = SEATS[seat] ?? SEATS[0];
  const cr = Math.cos(h.roll);
  const sr = Math.sin(h.roll);
  const cp = Math.cos(h.pitch);
  const sp = Math.sin(h.pitch);
  const x = sx * cr + FLOOR_M * sr;
  const y = FLOOR_M * cr - sx * sr;
  const z = y * sp + sz * cp;
  const c = Math.cos(h.yaw);
  const s = Math.sin(h.yaw);
  out.x = h.x + x * c + z * s;
  out.y = h.y + y * cp - sz * sp;
  out.z = h.z - x * s + z * c;
}

/** leans a body the way the helicopter's model leans */
export function lean(h: Tilted, pose: { rootPitch: number; rootRoll: number }): void {
  pose.rootPitch = h.pitch;
  pose.rootRoll = -h.roll;
}
