import type { TourId } from "./defs";

export interface TourTicket {
  id: TourId;
  sled?: boolean;
  paid: number;
}

export interface ToursState {
  booked: TourTicket | null;
  /** The ticket of the tour being ridden, handed back if the game is closed halfway. */
  riding?: TourTicket;
  best: Partial<Record<TourId, number>>;
  done: Partial<Record<TourId, number>>;
  memories: string[];
  rideHome?: boolean;
}
