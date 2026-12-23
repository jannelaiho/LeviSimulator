import type { RideState, VehicleKind } from "../sim/driveTypes";
import { RIDE_SEATS } from "../sim/vehicle";

export interface SeatedFriends {
  /** Seats behind this driver that other players sit in. */
  seatsTaken(driver: number): ReadonlySet<number>;
  /** Whether this seat, which the player sits in, belongs to another player who sits there too. */
  seatLost(driver: number, seat: number): boolean;
}

/** The first passenger seat nobody sits in, 0 (the driver's) when all are taken. */
export function freeRideSeat(kind: VehicleKind, used: ReadonlySet<number>): number {
  for (let i = 1; i < RIDE_SEATS[kind].length; i++) if (!used.has(i)) return i;
  return 0;
}

/** Friends who did not yet see each other may share a seat: whoever sat down first keeps it, the other moves along. False when there is no seat left. */
export function keepSeat(ride: Pick<RideState, "driver" | "kind" | "seat">, friends: SeatedFriends): boolean {
  if (!friends.seatLost(ride.driver, ride.seat)) return true;
  const seat = freeRideSeat(ride.kind, friends.seatsTaken(ride.driver));
  if (seat) ride.seat = seat;
  return seat > 0;
}
