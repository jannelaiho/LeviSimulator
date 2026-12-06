/**
 * Whether a saved trip may start at your hotel's door instead of where the save left you (the title's hotel entry).
 * Refused while the poliisi want you, so the hotel is never a free escape, and whenever a jump would strand
 * something: a vehicle, a lift, a ride, a stolen pair, an ice-hole swim and its rescue, the jacket in this venue's
 * coat check, a booking or a shot-ski run. It reads the state and changes nothing.
 */
import { carriedOf } from "./stolenSkis";
import type { SimState } from "./types";
import { wantedOf, wantedStars } from "./wanted";

export type HotelBlock = "wanted" | "vehicle" | "stolen" | "ice" | "coat" | "busy";

/** What the title shows beside the entry when it is refused. */
export const HOTEL_BLOCK_TEXT: Record<HotelBlock, string> = {
  wanted: "not while the poliisi want you",
  vehicle: "not from a vehicle or a lift",
  stolen: "not with stolen skis",
  ice: "not from an ice hole",
  coat: "collect your jacket first",
  busy: "not right now",
};

/** null = the trip may start at the hotel. A blackout needs no check: a loaded save never has one. */
export function hotelStartBlock(s: SimState): HotelBlock | null {
  const d = s.drive;
  const w = (s as SimState & { wanted?: unknown }).wanted ? wantedOf(s) : null;
  if (wantedStars(s) > 0 || d?.police || (w && (w.phase === "chase" || w.phase === "search" || w.bust))) return "wanted";
  const mode = s.player.mode;
  if (mode === "drive" || mode === "lift" || (d && (d.current >= 0 || d.ride))) return "vehicle";
  if (d?.skis || carriedOf(s)) return "stolen";
  // the hypothermia rescue and its bill would be skipped
  if (s.ice?.swim || s.ice?.rescue) return "ice";
  // leaving this way would skip the door, where the coat check stops you or sends you out in a hoodie
  if (s.coat?.at && s.coat.at === s.interior?.id) return "coat";
  if (mode === "crashed" || s.brawl?.putka || s.shotski?.run) return "busy";
  return null;
}
