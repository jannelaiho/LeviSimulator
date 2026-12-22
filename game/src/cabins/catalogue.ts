import { featureAnchor } from "../place/anchors";
import { day, toast } from "../sim/state";
import type { SimState } from "../sim/types";

export interface CabinDef {
  /** stable: saves refer to it */
  id: string;
  name: string;
  building: string;
}

/** Log cabins a short walk from the hotel; append, never renumber or reuse an id. */
export const CABINS: readonly CabinDef[] = [
  { id: "cabin1", name: "Kelo cabin", building: featureAnchor("cabin.kelo") },
  { id: "cabin2", name: "Riekko cabin", building: featureAnchor("cabin.riekko") },
  { id: "cabin3", name: "Kataja cabin", building: featureAnchor("cabin.kataja") },
  { id: "cabin4", name: "Pikku-Levi cabin", building: featureAnchor("cabin.pikkuLevi") },
];

/** Euros for a rent of RENT_NIGHTS nights */
export const RENT_PRICE = 100;
export const RENT_NIGHTS = 3;
/** Check-out is at noon, in minutes after midnight */
const CHECKOUT_MIN = 12 * 60;
export const BUY_PRICE = 3000;

export type DecorId = "rug" | "plant" | "lamp" | "skis" | "pelt" | "antlers" | "lights" | "armchair" | "bookshelf" | "bear";

export interface DecorDef {
  id: DecorId;
  name: string;
  price: number;
}

export const DECOR: readonly DecorDef[] = [
  { id: "plant", name: "Potted spruce", price: 25 },
  { id: "rug", name: "Rag rug", price: 40 },
  { id: "lights", name: "String lights", price: 45 },
  { id: "lamp", name: "Bedside lamp", price: 60 },
  { id: "skis", name: "Old wooden skis", price: 90 },
  { id: "pelt", name: "Reindeer hide", price: 140 },
  { id: "antlers", name: "Antlers", price: 180 },
  { id: "armchair", name: "Fireside armchair", price: 260 },
  { id: "bookshelf", name: "Bookshelf", price: 320 },
  { id: "bear", name: "Chainsaw-carved bear", price: 450 },
];

export interface CabinState {
  v: 1;
  rent?: { id: string; until: number };
  owned: string[];
  decor: DecorId[];
  away: DecorId[];
  /** names this character's own room in each cabin (ROOM_TOKEN), so other key holders of the same cabin are elsewhere */
  room?: string;
}
type WithCabins = SimState & { cabins?: CabinState };

const isCabin = (id: unknown): id is string => typeof id === "string" && CABINS.some((c) => c.id === id);
const isDecor = (id: unknown): id is DecorId => typeof id === "string" && DECOR.some((d) => d.id === id);

/** The player's cabin state, made on first use. Cheap: label code calls it every frame. */
export function cabinOf(s: SimState): CabinState {
  const x = s as WithCabins;
  const c = x.cabins;
  if (!c || typeof c !== "object" || c.v !== 1) {
    x.cabins = { v: 1, owned: [], decor: [], away: [] };
    return x.cabins;
  }
  // a room can be laid out from a loaded save before cleanCabins runs: mend a broken list, keep the others
  if (!Array.isArray(c.owned)) c.owned = [];
  if (!Array.isArray(c.decor)) c.decor = [];
  if (!Array.isArray(c.away)) c.away = [];
  return c;
}

export function cleanCabins(s: SimState): CabinState {
  const c = cabinOf(s);
  c.owned = Array.isArray(c.owned) ? c.owned.filter(isCabin) : [];
  c.decor = Array.isArray(c.decor) ? c.decor.filter(isDecor) : [];
  c.away = Array.isArray(c.away) ? c.away.filter(isDecor) : [];
  if (c.room !== undefined && !(typeof c.room === "string" && ROOM_TOKEN.test(c.room))) delete c.room;
  const r = c.rent;
  if (r !== undefined && (!r || typeof r !== "object" || !isCabin(r.id) || typeof r.until !== "number" || !Number.isFinite(r.until))) delete c.rent;
  return c;
}

export const ROOM_TOKEN = /^[a-z0-9]{6}$/;

/** This character's room token, made on first use; random, since nothing else names a character across devices. */
export function roomToken(s: SimState): string {
  const c = cabinOf(s);
  if (typeof c.room !== "string" || !ROOM_TOKEN.test(c.room)) {
    let t = "";
    for (let i = 0; i < 6; i++) t += "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 36)];
    c.room = t;
  }
  return c.room;
}

export const cabinDef = (id: string): CabinDef | undefined => CABINS.find((c) => c.id === id);
export const isCabinId = isCabin;

export const owns = (s: SimState, id: string): boolean => cabinOf(s).owned.includes(id);
export const rents = (s: SimState, id: string): boolean => {
  const r = cabinOf(s).rent;
  return !!r && r.id === id && s.time < r.until;
};
/** Sim minutes until the rent of this cabin ends, or null without one. */
export const minutesToCheckOut = (s: SimState, id: string): number | null => (rents(s, id) && !owns(s, id) ? cabinOf(s).rent!.until - s.time : null);
export const hasKey = (s: SimState, id: string): boolean => owns(s, id) || rents(s, id);
export const hasAnyKey = (s: SimState): boolean => CABINS.some((c) => hasKey(s, c.id));

/** The sim minute a rent made now ends: noon after the last night. */
export const rentUntil = (s: SimState): number => (day(s) - 1 + RENT_NIGHTS) * 1440 + CHECKOUT_MIN;

export type CabinDeal = { ok: true } | { ok: false; why: "money" | "owned" | "unknown" };

export function rentCabin(s: SimState, id: string): CabinDeal {
  if (!isCabin(id)) return { ok: false, why: "unknown" };
  if (hasKey(s, id)) return { ok: false, why: "owned" };
  if (s.stats.money < RENT_PRICE) return { ok: false, why: "money" };
  s.stats.money -= RENT_PRICE;
  // one rent at a time: a new key replaces the old one
  cabinOf(s).rent = { id, until: rentUntil(s) };
  return { ok: true };
}

/** Another stay can be paid from this long before check-out, in sim minutes; not sooner, so a second press pays nothing. */
const STAY_ON_MIN = 24 * 60;

export const canStayOn = (s: SimState, id: string): boolean => rents(s, id) && cabinOf(s).rent!.until - s.time <= STAY_ON_MIN;

export function stayOn(s: SimState, id: string): CabinDeal {
  if (!isCabin(id)) return { ok: false, why: "unknown" };
  if (!canStayOn(s, id)) return { ok: false, why: "owned" };
  if (s.stats.money < RENT_PRICE) return { ok: false, why: "money" };
  s.stats.money -= RENT_PRICE;
  cabinOf(s).rent!.until += RENT_NIGHTS * 1440;
  return { ok: true };
}

export function buyCabin(s: SimState, id: string): CabinDeal {
  if (!isCabin(id)) return { ok: false, why: "unknown" };
  const c = cabinOf(s);
  if (c.owned.includes(id)) return { ok: false, why: "owned" };
  if (s.stats.money < BUY_PRICE) return { ok: false, why: "money" };
  s.stats.money -= BUY_PRICE;
  c.owned.push(id);
  if (c.rent?.id === id) delete c.rent;
  return { ok: true };
}

export function buyDecor(s: SimState, id: string): CabinDeal {
  const d = DECOR.find((q) => q.id === id);
  if (!d) return { ok: false, why: "unknown" };
  const c = cabinOf(s);
  if (c.decor.includes(d.id)) return { ok: false, why: "owned" };
  if (s.stats.money < d.price) return { ok: false, why: "money" };
  s.stats.money -= d.price;
  c.decor.push(d.id);
  return { ok: true };
}

export function toggleDecor(s: SimState, id: string): boolean {
  const c = cabinOf(s);
  if (!isDecor(id) || !c.decor.includes(id)) return false;
  const i = c.away.indexOf(id);
  if (i >= 0) c.away.splice(i, 1);
  else c.away.push(id);
  return true;
}

export const shownDecor = (s: SimState): DecorId[] => {
  const c = cabinOf(s);
  return c.decor.filter((d) => !c.away.includes(d));
};

export function rentLeftText(s: SimState): string | null {
  const r = cabinOf(s).rent;
  if (!r || s.time >= r.until) return null;
  const d = Math.floor(r.until / 1440) + 1;
  return d === day(s) ? "until noon today" : d === day(s) + 1 ? "until noon tomorrow" : `until noon on day ${d}`;
}

export function checkOut(s: SimState): string | null {
  // read without cabinOf: this runs every tick, and a save that never touched a cabin stays without the field
  const c = (s as WithCabins).cabins;
  if (!c?.rent || s.time < c.rent.until) return null;
  const name = cabinDef(c.rent.id)?.name ?? "the cabin";
  delete c.rent;
  toast(s, `Check-out: the key to ${name} goes back in the box by the door.`, "info");
  return name;
}
