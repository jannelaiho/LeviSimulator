import type { TourId } from "./defs";

export interface ToursState {
  booked: { id: TourId; sled?: boolean; paid: number } | null;
  best: Partial<Record<TourId, number>>;
  done: Partial<Record<TourId, number>>;
  memories: string[];
  rideHome?: boolean;
}
