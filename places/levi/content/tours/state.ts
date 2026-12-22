import { tourWeatherBlock } from "../../../../game/src/weather/runtime";
import type { SimState } from "../../../../game/src/sim/types";
import { hourOfDay } from "../../../../game/src/sim/state";
import { AURORA_SLED_EXTRA, hourOpen, TOURS, type TourId } from "./defs";
import type { ToursState } from "./stateTypes";
export type { ToursState } from "./stateTypes";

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

export function bookBlock(s: SimState, id: TourId, sled = false): string | null {
  const t = toursOf(s);
  if (t.booked)
    return t.booked.id === id
      ? "Already booked. Go and do it."
      : `You already hold a ticket for the ${TOURS[t.booked.id].name.toLowerCase()}. One tour at a time.`;
  const wxNo = tourWeatherBlock(id);
  if (wxNo) return wxNo;
  if (!isOpen(s, id))
    return `The ${TOURS[id].name.toLowerCase()} runs ${String(TOURS[id].from).padStart(2, "0")}:00–${String(TOURS[id].to).padStart(2, "0")}:00.`;
  const p = priceOf(id, sled);
  if (s.stats.money < p) return `€${p}. You have €${Math.round(s.stats.money)}. The reindeer do not take IOUs.`;
  return null;
}

export function book(s: SimState, id: TourId, sled = false): boolean {
  if (bookBlock(s, id, sled)) return false;
  const p = priceOf(id, sled);
  s.stats.money -= p;
  toursOf(s).booked = { id, sled: id === "aurora" ? sled : undefined, paid: p };
  return true;
}

export function punchTicket(s: SimState): void {
  const t = toursOf(s);
  if (t.booked) t.riding = t.booked;
  t.booked = null;
  t.rideHome = true;
}

export function returnTicket(s: SimState): TourId | null {
  const t = toursOf(s);
  const ticket = t.riding;
  t.riding = undefined;
  if (!ticket || t.booked) return null;
  t.booked = ticket;
  return ticket.id;
}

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
