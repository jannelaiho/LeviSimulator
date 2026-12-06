/**
 * (tours) Saved tour state (plain data on SimState.tours): the paid booking, personal bests, trip memories.
 * A run in progress is not saved: after a reload the booking is still there and the tour starts again.
 */
import { tourWeatherBlock } from "../weather/runtime"; // (wx)
import type { SimState } from "../sim/types";
import { hourOfDay } from "../sim/state";
import { AURORA_SLED_EXTRA, hourOpen, TOURS, type TourId } from "./defs";

export interface ToursState {
  /** the paid tour waiting to be started (one at a time) */
  booked: { id: TourId; sled?: boolean; paid: number } | null;
  /** personal bests: husky lap (s), safari convoy score, aurora photo score, reindeer feeding round (s) */
  best: Partial<Record<TourId, number>>;
  /** tours completed, per kind */
  done: Partial<Record<TourId, number>>;
  /** trip memories earned (keys of MEMORIES) */
  memories: string[];
  /** a free ride back to the village is owed (set when a tour ends out at the base / the shore) */
  rideHome?: boolean;
}

export const MEMORIES: Record<string, string> = {
  musher: "Musher: drove a dog team round the loop",
  musherFall: "Rule one: fell off the sled, the dogs went on alone",
  musherFast: "Iditarod material: husky loop in under 1:50",
  convoy: "Duckling: finished the snowmobile safari in line",
  convoyStar: "Model tourist: convoy score 90+",
  killswitch: "Kill switch: the guide switched your snowmobile off",
  makkara: "Makkara: grilled a sausage at the lean-to",
  sleigh: "Poronkusema: rode a reindeer sleigh",
  lichen: "Lichen dealer: fed the whole herd",
  kota: "Kota: hot juice by the fire",
  aurora: "Revontulet: photographed the northern lights",
  auroraBust: "Behind the cloud: an aurora hunt with no aurora",
};

export function toursOf(s: SimState): ToursState {
  const st = s as SimState & { tours?: ToursState };
  if (!st.tours) st.tours = { booked: null, best: {}, done: {}, memories: [] };
  return st.tours;
}

export function priceOf(id: TourId, sled = false): number {
  return TOURS[id].price + (id === "aurora" && sled ? AURORA_SLED_EXTRA : 0);
}

export function isOpen(s: SimState, id: TourId): boolean {
  return hourOpen(TOURS[id], hourOfDay(s));
}

/** Why this tour can't be booked right now (null = it can). */
export function bookBlock(s: SimState, id: TourId, sled = false): string | null {
  const t = toursOf(s);
  if (t.booked)
    return t.booked.id === id
      ? "Already booked. Go and do it."
      : `You already hold a ticket for the ${TOURS[t.booked.id].name.toLowerCase()}. One tour at a time.`;
  const wxNo = tourWeatherBlock(id); // (wx) a blizzard cancels the tours
  if (wxNo) return wxNo;
  if (!isOpen(s, id))
    return `The ${TOURS[id].name.toLowerCase()} runs ${String(TOURS[id].from).padStart(2, "0")}:00–${String(TOURS[id].to).padStart(2, "0")}:00.`;
  const p = priceOf(id, sled);
  if (s.stats.money < p) return `€${p}. You have €${Math.round(s.stats.money)}. The reindeer do not take IOUs.`;
  return null;
}

/** Pay and hold the ticket. Returns false (with nothing changed) when it can't be booked. */
export function book(s: SimState, id: TourId, sled = false): boolean {
  if (bookBlock(s, id, sled)) return false;
  const p = priceOf(id, sled);
  s.stats.money -= p;
  toursOf(s).booked = { id, sled: id === "aurora" ? sled : undefined, paid: p };
  return true;
}

/** A trip memory (once each): a little fun, like the game's achievements. Returns its text when it is new (the caller puts it in its one toast). */
export function remember(s: SimState, key: string): string | null {
  const t = toursOf(s);
  if (t.memories.includes(key)) return null;
  t.memories.push(key);
  s.stats.fun += 8;
  return MEMORIES[key] ?? key;
}

export function fmtLap(t: number): string {
  const m = Math.floor(t / 60);
  const sec = t - m * 60;
  return `${m}:${sec < 10 ? "0" : ""}${sec.toFixed(1)}`;
}
