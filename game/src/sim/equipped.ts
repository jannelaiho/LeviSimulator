import { isGun } from "../combat/weapons";
import type { SimState } from "./types";

export const EQUIP_KINDS = ["empty", "drink", "smoke", "snowball", "weapon", "gun", "sled", "ride"] as const;
export type EquipKind = (typeof EQUIP_KINDS)[number];

export type EquipMount = "reindeer" | "husky" | "sleigh";
export type EquipSled = "toboggan" | "tube";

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

function rideOf(s: SimState, ctx: EquipCtx | null | undefined): string | null {
  const p = s.player;
  if (p.mode === "lift") return "lift";
  if (p.mode === "drive") {
    const d = s.drive;
    if (d && d.current >= 0) {
      for (const v of d.vehicles) if (v.id === d.current) return v.kind;
    }
    if (d?.ride) return d.ride.kind;
    if (d?.taxi?.phase === "riding") return "taxi";
    // Drive mode with no vehicle state yet (an old save, or the tick that seats you): still a ride.
    return "car";
  }
  return ctx?.mount ?? null;
}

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

export function equipped(s: SimState, ctx?: EquipCtx | null, out: Equipped = { kind: "empty", id: null }): Equipped {
  const ride = rideOf(s, ctx);
  return ride ? set(out, "ride", ride) : inHand(s, ctx, out);
}
