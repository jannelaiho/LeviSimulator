import { CABINS, cabinDef, owns } from "../cabins/catalogue";
import { repairVehicle } from "../sim/carCrash";
import type { VehicleState } from "../sim/driveTypes";
import { toast } from "../sim/state";
import type { SimState, SimWorld } from "../sim/types";
import { driveOf, makeVehicle } from "../sim/vehicle";
import { SLED_PAINTS } from "./paints";
import type { SledSpot } from "./spot";

export const SLED_NAME = "Linksi Jänkä 59";
export const SLED_PRICE = 6900;
export const FETCH_PRICE = 40;
export const RESCUE_PRICE = 250;

/** metres from its place at which the sled still counts as standing there */
const HOME_M = 2.5;
/** metres: closer than this a player outdoors would see it come or go */
const SEEN_M = 60;
/** game minutes past midnight when the neighbour does the rounds: a sled left outside a bar is still there at closing time */
const ROUNDS_MIN = 6 * 60;
/** game minutes: ridden this shortly before the rounds, it counts as ridden that morning */
const REST_MIN = 120;
/** a wreck this bad cannot be ridden home by a neighbour */
const WRECKED = 50;

export interface OwnSled {
  v: 1;
  paint: number;
  /** the cabin it is taken back to */
  cabin: string;
  /** the day, counted from one morning round to the next, it was last ridden or brought home; tomorrow when ridden shortly before the round */
  day: number;
  /** under the ice or with the police */
  gone?: true;
}
type WithSled = SimState & { ownSled?: OwnSled };
export type SpotOf = (cabin: string) => SledSpot | null;

export const sledOf = (s: SimState): OwnSled | null => (s as WithSled).ownSled ?? null;

const sledDay = (s: SimState, ahead = 0): number => Math.floor((s.time + ahead - ROUNDS_MIN) / 1440) + 1;

export function ownVehicle(s: SimState): VehicleState | null {
  for (const v of driveOf(s).vehicles) if (v.own) return v;
  return null;
}

/** Repairs a damaged record rather than dropping it: it stands for a lot of the player's money. */
export function cleanSled(s: SimState): void {
  const x = s as WithSled;
  if (x.ownSled === undefined && !s.drive) return;
  const o = x.ownSled;
  const kept = !!o && typeof o === "object" && !Array.isArray(o);
  if (kept) {
    o.v = 1;
    if (!Number.isInteger(o.paint) || !SLED_PAINTS[o.paint]) {
      o.paint = 0;
      const v = ownVehicle(s);
      if (v) v.color = SLED_PAINTS[0].hex;
    }
    if (typeof o.cabin !== "string" || !cabinDef(o.cabin)) o.cabin = (CABINS.find((c) => owns(s, c.id)) ?? CABINS[0]).id;
    if (!Number.isFinite(o.day)) o.day = sledDay(s);
  } else {
    if (o !== undefined) console.warn("ownsled: unreadable record in the save, dropped", o);
    delete x.ownSled;
  }
  const d = driveOf(s);
  const keep = kept ? ownVehicle(s) : null;
  if (d.vehicles.some((v) => v.own && v !== keep)) d.vehicles = d.vehicles.filter((v) => !v.own || v === keep);
}

export type SledDeal = { ok: true } | { ok: false; why: "money" | "owned" | "unknown" | "blocked" | "towed" };

const beingTowed = (s: SimState, v: VehicleState | null): boolean => !!v && driveOf(s).tow?.id === v.id;
const blocked = (s: SimState, at: SledSpot): boolean => driveOf(s).vehicles.some((v) => !v.own && Math.hypot(v.x - at.x, v.z - at.z) < 3);

function bringHome(s: SimState, o: OwnSled, at: SledSpot, w: SimWorld): void {
  const d = driveOf(s);
  d.vehicles = d.vehicles.filter((v) => !v.own);
  const v = makeVehicle(s, "snowmobile", at.x, at.z, at.yaw, SLED_PAINTS[o.paint].hex, w, -1, SLED_NAME);
  v.own = true;
  v.stolen = false;
  v.entered = true;
  o.day = sledDay(s);
  delete o.gone;
}

export function buySled(s: SimState, cabin: string, paint: number, at: SledSpot, w: SimWorld): SledDeal {
  if (!cabinDef(cabin) || !SLED_PAINTS[paint]) return { ok: false, why: "unknown" };
  if (sledOf(s)) return { ok: false, why: "owned" };
  if (s.stats.money < SLED_PRICE) return { ok: false, why: "money" };
  if (blocked(s, at)) return { ok: false, why: "blocked" };
  s.stats.money -= SLED_PRICE;
  const o: OwnSled = { v: 1, paint, cabin, day: sledDay(s) };
  (s as WithSled).ownSled = o;
  bringHome(s, o, at, w);
  return { ok: true };
}

const isLost = (v: VehicleState | null): boolean => !v || !!v.impounded;
const isBroken = (v: VehicleState): boolean => v.damage >= WRECKED || !!v.flip;

export { isMoving } from "../sim/vehicleBase";

export const fetchPrice = (s: SimState): number => {
  const v = ownVehicle(s);
  return !v || isLost(v) || isBroken(v) ? RESCUE_PRICE : FETCH_PRICE;
};

/** Down to walking pace. On its side it has to be pushed up first, which is also done with a held E. */
export const canMend = (s: SimState, at: SledSpot): boolean => {
  const v = ownVehicle(s);
  return !!v && v.damage >= 100 && !v.flip && standsAt(s, at) && driveOf(s).current !== v.id && !beingTowed(s, v) && s.stats.money >= RESCUE_PRICE;
};

export function mendSled(s: SimState, at: SledSpot): SledDeal {
  const o = sledOf(s);
  const v = ownVehicle(s);
  if (!o || !v || !canMend(s, at)) return { ok: false, why: s.stats.money < RESCUE_PRICE ? "money" : "unknown" };
  s.stats.money -= RESCUE_PRICE;
  repairVehicle(v);
  v.snow = v.screen = 0;
  o.day = sledDay(s);
  return { ok: true };
}

export function standsAt(s: SimState, at: SledSpot): boolean {
  const v = ownVehicle(s);
  return !!v && !v.impounded && Math.hypot(v.x - at.x, v.z - at.z) < HOME_M;
}

export function fetchSled(s: SimState, cabin: string, at: SledSpot, w: SimWorld): SledDeal {
  const o = sledOf(s);
  if (!o || !cabinDef(cabin)) return { ok: false, why: "unknown" };
  const v = ownVehicle(s);
  if (standsAt(s, at) || (v && driveOf(s).current === v.id)) return { ok: false, why: "owned" };
  if (beingTowed(s, v)) return { ok: false, why: "towed" };
  const price = fetchPrice(s);
  if (s.stats.money < price) return { ok: false, why: "money" };
  if (blocked(s, at)) return { ok: false, why: "blocked" };
  s.stats.money -= price;
  o.cabin = cabin;
  bringHome(s, o, at, w);
  return { ok: true };
}

/** Takes a sled nobody has touched since yesterday back to its cabin, out of the player's sight. True when the save changed. */
export function keepSled(s: SimState, spotOf: SpotOf, w: SimWorld): boolean {
  const o = sledOf(s);
  if (!o) return false;
  const d = driveOf(s);
  const v = ownVehicle(s);
  const today = sledDay(s);
  if (v && d.current === v.id) {
    o.day = sledDay(s, REST_MIN);
    return false;
  }
  const lost = isLost(v);
  const broken = !!v && isBroken(v);
  if (o.day > today && (lost || broken || o.day > sledDay(s, REST_MIN))) o.day = today;
  if (lost && !o.gone) {
    o.gone = true;
    s.events.push({
      text: `Your ${SLED_NAME} will be back at the cabin in the morning. The neighbour has a winch, a cousin at the poliisi and no questions.`,
      kind: "info",
      after: true,
    });
    return true;
  }
  if (today <= o.day) return false;
  const at = spotOf(o.cabin);
  if (!at) return false;
  if (v && !lost && !broken && standsAt(s, at)) {
    o.day = today;
    return false;
  }
  const p = s.player;
  const near = (x: number, z: number): boolean => Math.hypot(p.x - x, p.z - z) < SEEN_M;
  if (!s.interior && near(at.x, at.z)) return false;
  // indoors too: a sound sled outside the building the player is in is their way home
  if (v && !lost && near(v.x, v.z) && !(s.interior && broken)) return false;
  if (beingTowed(s, v)) return false;
  if (blocked(s, at)) {
    o.day = today;
    if (broken && standsAt(s, at))
      toast(s, `The neighbour came to mend your ${SLED_NAME}, but something is parked too close to it. Move it and he tries again tomorrow.`, "bad");
    else if (lost || broken)
      toast(s, `The neighbour came by with your ${SLED_NAME}, but something is parked on its place. Move it and he tries again tomorrow.`, "bad");
    return true;
  }
  bringHome(s, o, at, w);
  if (lost) toast(s, `Your ${SLED_NAME} is back at the cabin, dried out and running.`, "good");
  return true;
}
