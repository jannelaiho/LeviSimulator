import { cabinDef } from "../cabins/catalogue";
import type { VehicleState } from "../sim/driveTypes";
import { day, toast } from "../sim/state";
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
/** a wreck this bad cannot be ridden home by a neighbour */
const WRECKED = 50;

export interface OwnSled {
  v: 1;
  paint: number;
  /** the cabin it is taken back to */
  cabin: string;
  /** trip day it was last ridden or brought home */
  day: number;
  /** under the ice or with the police */
  gone?: true;
}
type WithSled = SimState & { ownSled?: OwnSled };
export type SpotOf = (cabin: string) => SledSpot | null;

export const sledOf = (s: SimState): OwnSled | null => (s as WithSled).ownSled ?? null;

export function ownVehicle(s: SimState): VehicleState | null {
  for (const v of driveOf(s).vehicles) if (v.own) return v;
  return null;
}

export function cleanSled(s: SimState): void {
  const x = s as WithSled;
  if (x.ownSled === undefined && !s.drive) return;
  const o = x.ownSled;
  const good =
    !!o &&
    typeof o === "object" &&
    o.v === 1 &&
    Number.isInteger(o.paint) &&
    !!SLED_PAINTS[o.paint] &&
    typeof o.cabin === "string" &&
    !!cabinDef(o.cabin) &&
    Number.isFinite(o.day);
  if (!good) delete x.ownSled;
  const d = driveOf(s);
  const keep = good ? ownVehicle(s) : null;
  if (d.vehicles.some((v) => v.own && v !== keep)) d.vehicles = d.vehicles.filter((v) => !v.own || v === keep);
}

export type SledDeal = { ok: true } | { ok: false; why: "money" | "owned" | "unknown" | "blocked" };

const blocked = (s: SimState, at: SledSpot): boolean => driveOf(s).vehicles.some((v) => !v.own && Math.hypot(v.x - at.x, v.z - at.z) < 3);

function bringHome(s: SimState, o: OwnSled, at: SledSpot, w: SimWorld): void {
  const d = driveOf(s);
  d.vehicles = d.vehicles.filter((v) => !v.own);
  const v = makeVehicle(s, "snowmobile", at.x, at.z, at.yaw, SLED_PAINTS[o.paint].hex, w, -1, SLED_NAME);
  v.own = true;
  v.stolen = false;
  v.entered = true;
  o.day = day(s);
  delete o.gone;
}

export function buySled(s: SimState, cabin: string, paint: number, at: SledSpot, w: SimWorld): SledDeal {
  if (!cabinDef(cabin) || !SLED_PAINTS[paint]) return { ok: false, why: "unknown" };
  if (sledOf(s)) return { ok: false, why: "owned" };
  if (s.stats.money < SLED_PRICE) return { ok: false, why: "money" };
  if (blocked(s, at)) return { ok: false, why: "blocked" };
  s.stats.money -= SLED_PRICE;
  const o: OwnSled = { v: 1, paint, cabin, day: day(s) };
  (s as WithSled).ownSled = o;
  bringHome(s, o, at, w);
  return { ok: true };
}

const isLost = (v: VehicleState | null): boolean => !v || !!v.impounded;
const isBroken = (v: VehicleState): boolean => v.damage >= WRECKED || !!v.flip;

export const fetchPrice = (s: SimState): number => {
  const v = ownVehicle(s);
  return !v || isLost(v) || isBroken(v) ? RESCUE_PRICE : FETCH_PRICE;
};

export function standsAt(s: SimState, at: SledSpot): boolean {
  const v = ownVehicle(s);
  return !!v && !v.impounded && Math.hypot(v.x - at.x, v.z - at.z) < HOME_M;
}

export function fetchSled(s: SimState, cabin: string, at: SledSpot, w: SimWorld): SledDeal {
  const o = sledOf(s);
  if (!o || !cabinDef(cabin)) return { ok: false, why: "unknown" };
  const v = ownVehicle(s);
  if (standsAt(s, at) || (v && driveOf(s).current === v.id)) return { ok: false, why: "owned" };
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
  const today = day(s);
  if (o.day > today) o.day = today;
  if (v && d.current === v.id) {
    o.day = today;
    return false;
  }
  const lost = isLost(v);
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
  if (v && !lost && !isBroken(v) && standsAt(s, at)) {
    o.day = today;
    return false;
  }
  const p = s.player;
  const inSight = (x: number, z: number): boolean => !s.interior && Math.hypot(p.x - x, p.z - z) < SEEN_M;
  if (inSight(at.x, at.z) || (v && inSight(v.x, v.z))) return false;
  if ((v && d.tow?.id === v.id) || blocked(s, at)) return false;
  bringHome(s, o, at, w);
  if (lost) toast(s, `Your ${SLED_NAME} is back at the cabin, dried out and running.`, "good");
  return true;
}
