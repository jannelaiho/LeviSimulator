import type { RideState, VehicleKind } from "../sim/driveTypes";
import { RIDE_SEATS } from "../sim/vehicle";

export interface SeatedFriends {
  /** Seats behind this driver that other players sit in. */
  seatsTaken(driver: number): ReadonlySet<number>;
  /** Whether somebody with a lower id than the player sits in this seat. */
  seatLost(driver: number, seat: number): boolean;
}

/** The first passenger seat nobody sits in, 0 (the driver's) when all are taken. */
export function freeRideSeat(kind: VehicleKind, used: ReadonlySet<number>): number {
  for (let i = 1; i < RIDE_SEATS[kind].length; i++) if (!used.has(i)) return i;
  return 0;
}

/** Friends who got on at once may share a seat: the lower id keeps it, the other moves along. False when there is no seat left. */
export function keepSeat(ride: Pick<RideState, "driver" | "kind" | "seat">, friends: SeatedFriends): boolean {
  if (!friends.seatLost(ride.driver, ride.seat)) return true;
  const seat = freeRideSeat(ride.kind, friends.seatsTaken(ride.driver));
  if (seat) ride.seat = seat;
  return seat > 0;
}
