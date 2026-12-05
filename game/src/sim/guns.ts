/**
 * Guns (src/player/guns.ts, src/combat/weapons.ts GUNS): the bit of gun state that other sim modules need
 * without importing src/sim/crime.ts (sim/brawl.ts arrests confiscate them). Ownership + ammo live on
 * CrimeState.guns (gun id -> rounds left; a key present = you own it). No three.js.
 */
import { GUNS, GUN_IDS, WEAPONS, isGun, type GunId } from "../combat/weapons";
import { toast } from "./state";
import type { SimState } from "./types";

type GunHolder = { guns?: Partial<Record<GunId, number>>; weapon: { id: string } | null; loaded?: Partial<Record<GunId, number>> };

/**
 * (shoot) Rounds in the gun's magazine (of the rounds you own: CrimeState.guns). A missing entry (old saves, a new gun)
 * is a full magazine. The flare pistol has none: every flare you own is ready. total = rounds owned (default: as now).
 */
export function loadedRounds(s: SimState, id: GunId, total?: number): number {
  const c = s.crime as GunHolder | undefined;
  const n = total ?? c?.guns?.[id] ?? 0;
  const cap = GUNS[id].mag;
  if (!cap) return n;
  const l = c?.loaded?.[id];
  return Math.max(0, Math.min(n, cap, l === undefined ? cap : l));
}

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
  c.loaded = {}; // (shoot)
  const names = list.map((id) => WEAPONS[id].name.toLowerCase());
  const what = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
  toast(s, `They confiscate your ${what}. "You can apply to get ${list.length > 1 ? "them" : "it"} back. In writing. In Finnish."`, "bad");
  return true;
}
