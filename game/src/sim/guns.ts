/**
 * Guns (src/player/guns.ts, src/combat/weapons.ts GUNS): the bit of gun state that other sim modules need
 * without importing src/sim/crime.ts (sim/brawl.ts arrests confiscate them). Ownership + ammo live on
 * CrimeState.guns (gun id -> rounds left; a key present = you own it). No three.js.
 */
import { GUN_IDS, WEAPONS, isGun, type GunId } from "../combat/weapons";
import { toast } from "./state";
import type { SimState } from "./types";

type GunHolder = { guns?: Partial<Record<GunId, number>>; weapon: { id: string } | null };

/** Owned guns (id -> rounds left). */
export function ownedGuns(s: SimState): GunId[] {
  const g = (s.crime as GunHolder | undefined)?.guns;
  return g ? GUN_IDS.filter((id) => g[id] !== undefined) : [];
}

/** The poliisi take every gun you own (arrest / a chat that ends in a fine with a gun in hand). */
export function confiscateGuns(s: SimState): boolean {
  const c = s.crime as GunHolder | undefined;
  if (!c) return false;
  const list = ownedGuns(s);
  if (isGun(c.weapon?.id)) c.weapon = null;
  if (!list.length) return false;
  c.guns = {};
  const names = list.map((id) => WEAPONS[id].name.toLowerCase());
  const what = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
  toast(s, `They confiscate your ${what}. "You can apply to get ${list.length > 1 ? "them" : "it"} back. In writing. In Finnish."`, "bad");
  return true;
}
