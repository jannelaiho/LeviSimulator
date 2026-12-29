import type { WeaponId } from "../combat/weapons";
import type { GunId } from "../combat/weapons";
import type { ToastKind } from "./itemTypes";

export interface CrimeState {
  weapon: { id: WeaponId; dur: number } | null;
  ground: GroundWeapon[];
  nextId: number;
  /** The ground weapon last put down by hand. */
  put?: number;
  empties: number;
  earned: number;
  loot: number;
  wallets: number;
  tills: Record<string, number>;
  taken: Record<string, number>;
  hitSeq: number;
  breakSeq: number;
  throwSeq: number;
  throwW: WeaponId | null;
  pop: { seq: number; amount: number };
  busk: { t: number; coins: number; x?: number; z?: number } | null;
  guns?: Partial<Record<GunId, number>>;
  shotSeq?: number;
  licence?: boolean;
  loaded?: Partial<Record<GunId, number>>;
}

export type CrimeCommand =
  | { a: "take"; w: WeaponId; key?: string; ground?: number; price?: number; fromHand?: boolean; text?: string; respawn?: number }
  | { a: "drop" }
  | { a: "used" }
  | { a: "throw" }
  | { a: "pack" }
  | { a: "toss" }
  | { a: "tossLand"; w: WeaponId; x: number; y: number; z: number; q: number[]; dur: number; interior?: string | null }
  | {
      a: "gain";
      amount: number;
      text: string;
      kind?: ToastKind;
      heat?: number;
      reason?: string;
      crime?: boolean;
      wallet?: boolean;
      key?: string;
      respawn?: number;
    }
  | { a: "pay"; amount: number; text: string; robbed?: boolean }
  | { a: "heat"; amount: number; reason: string }
  | { a: "empties"; n: number; key?: string; respawn?: number }
  | { a: "pantti" }
  | { a: "fence" }
  | { a: "till"; venueId: string; name: string }
  | { a: "busk"; on: boolean }
  | { a: "coin"; generous: number }
  | { a: "police"; choice: PoliceChoice; amount?: number; officer?: number; tired?: boolean }
  | { a: "gun"; op: "buy" | "ammo" | "draw" | "holster" | "load" | "loadAll"; w: GunId }
  | { a: "fired"; w: GunId; heat?: "escalate" | number; reason?: string; text?: string; hitOnly?: boolean; hurt?: boolean };

export interface GroundWeapon {
  id: number;
  w: WeaponId;
  x: number;
  z: number;
  yaw: number;
  dur: number;
  t: number;
  y?: number;
  q?: number[];
  interior?: string;
}

export type PoliceChoice = "apologise" | "pulla" | "argue" | "run" | "silent" | "bribe";
