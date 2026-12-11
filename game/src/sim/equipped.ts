/**
 * The equipped thing: the one item (or ride) that Q acts on. It is derived, never stored: the sim already holds
 * the drink and the cigarette (SimState.carry), the improvised weapon, the snowball and the drawn gun
 * (CrimeState.weapon) and the car, lift and taxi (player mode, SimState.drive). What only the client knows (the
 * reindeer, a husky or sleigh tour seat, a sled carried from the sled hill) comes in through EquipCtx.
 *
 * Nothing here is sent on the wire. Callers that run every frame pass their own `out` so nothing is allocated.
 */
import { isGun } from "../combat/weapons";
import type { SimState } from "./types";

export const EQUIP_KINDS = ["empty", "drink", "smoke", "snowball", "weapon", "gun", "sled", "ride"] as const;
export type EquipKind = (typeof EQUIP_KINDS)[number];

/** A ride that the client tracks outside the sim. */
export type EquipMount = "reindeer" | "husky" | "sleigh";
export type EquipSled = "toboggan" | "tube";

/**
 * `id` names the thing within its kind: the ItemId of a drink, the WeaponId of a weapon ("snowball" for a
 * snowball), the GunId of a gun, the sled's kind, or the ride (a VehicleKind, an EquipMount or "lift").
 * Empty hands and a cigarette have none.
 */
export interface Equipped {
  kind: EquipKind;
  id: string | null;
}

export interface EquipCtx {
  mount?: EquipMount | null;
  sled?: EquipSled | null;
}

function set(out: Equipped, kind: EquipKind, id: string | null): Equipped {
  out.kind = kind;
  out.id = id;
  return out;
}

/** The ride the player sits on, or null when on foot or skis. */
function rideOf(s: SimState, ctx: EquipCtx | null | undefined): string | null {
  const p = s.player;
  if (p.mode === "lift") return "lift";
  if (p.mode === "drive") {
    const d = s.drive;
    if (d && d.current >= 0) {
      for (const v of d.vehicles) if (v.id === d.current) return v.kind;
    }
    if (d?.ride) return d.ride.kind;
    // A taxi you are the passenger of is not in the vehicle list.
    if (d?.taxi?.phase === "riding") return "taxi";
    // Drive mode with no vehicle state yet (an old save, or the tick that seats you): still a ride.
    return "car";
  }
  return ctx?.mount ?? null;
}

/**
 * What is in the hands, ignoring any ride: a drawn gun first, then a snowball or other improvised weapon, then a
 * drink, then a carried sled, then a lit cigarette. Q falls back to this on a ride that has no use of its own.
 */
export function inHand(s: SimState, ctx?: EquipCtx | null, out: Equipped = { kind: "empty", id: null }): Equipped {
  const w = s.crime?.weapon;
  if (w) {
    if (isGun(w.id)) return set(out, "gun", w.id);
    return set(out, w.id === "snowball" ? "snowball" : "weapon", w.id);
  }
  const h = s.carry?.hand;
  if (h) return set(out, "drink", h.item);
  if (ctx?.sled) return set(out, "sled", ctx.sled);
  if (s.carry?.smoke) return set(out, "smoke", null);
  return set(out, "empty", null);
}

/** Names what Q uses right now. A ride wins over the hands, because while riding Q belongs to the ride. */
export function equipped(s: SimState, ctx?: EquipCtx | null, out: Equipped = { kind: "empty", id: null }): Equipped {
  const ride = rideOf(s, ctx);
  return ride ? set(out, "ride", ride) : inHand(s, ctx, out);
}
