export const SLED = { footZ: 0.95, runZ: 1.12, footX: 0.25, footY: 0.07, barY: 1.02, barZ: 0.52, towZ: -1.25, len: 2.5 };

/** Metres above the snow the hips and the floor under the feet are at, and how far ahead of the hips the feet have room. */
export interface RideSeat {
  readonly hipY: number;
  readonly floorY: number;
  readonly room: number;
}
export const SLEIGH_GUEST: RideSeat = { hipY: 0.7, floorY: 0.25, room: 0.83 };
export const SLEIGH_DRIVER: RideSeat = { hipY: 0.72, floorY: 0.25, room: 0.4 };
export const REKI_GUEST: RideSeat = { hipY: 0.61, floorY: 0.34, room: 1.17 };

export const SLEIGH = { guestZ: 0.55, driverZ: -0.45, deerZ: -3.0, lampX: 0.5, lampY: 0.78, lampZ: -0.95 };
export const REKI = { seatZ: 0.25, hitch: 2.9 };
