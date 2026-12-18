import { carriedOf } from "./stolenSkis";
import type { SimState } from "./types";
import { wantedOf, wantedStars } from "./wanted";

export type HotelBlock = "wanted" | "vehicle" | "stolen" | "ice" | "coat" | "busy";

export const HOTEL_BLOCK_TEXT: Record<HotelBlock, string> = {
  wanted: "not while the poliisi want you",
  vehicle: "not from a vehicle or a lift",
  stolen: "not with stolen skis",
  ice: "not from an ice hole",
  coat: "collect your jacket first",
  busy: "not right now",
};

export function hotelStartBlock(s: SimState, stolenOk = false): HotelBlock | null {
  const d = s.drive;
  const w = (s as SimState & { wanted?: unknown }).wanted ? wantedOf(s) : null;
  if (wantedStars(s) > 0 || d?.police || (w && (w.phase === "chase" || w.phase === "search" || w.bust))) return "wanted";
  const mode = s.player.mode;
  if (mode === "drive" || mode === "lift" || (d && (d.current >= 0 || d.ride))) return "vehicle";
  if (!stolenOk && (d?.skis || carriedOf(s))) return "stolen";
  if (s.ice?.swim || s.ice?.rescue) return "ice";
  if (s.coat?.at && s.coat.at === s.interior?.id) return "coat";
  if (mode === "crashed" || s.brawl?.putka || s.shotski?.run) return "busy";
  return null;
}
