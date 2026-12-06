/**
 * (fight2) Melee moves: one table for the player, the other players and the NPCs. Pure TS (no three.js): the sim
 * (src/sim/brawl.ts) reads the timings, the render side poses them (src/combat/poses.ts) and sweeps the limbs
 * (src/combat/hit.ts).
 *
 * Every move maps onto one of the three legacy swing kinds (punch / haymaker / shove): the wire, the weapon code
 * (src/combat/weapons.ts attackMod) and old clients only ever see those. The detailed move rides in a 3-bit code
 * in WireState.flags (see moveBits below) that old clients ignore.
 */

export type BaseKind = "punch" | "haymaker" | "shove";
export type MoveId = "jab" | "cross" | "hook" | "haymaker" | "shove" | "lowkick" | "pushkick" | "dropkick" | "stomp";
export type Zone = "head" | "body" | "leg";
/** which limb lands the blow: right / left hand, right foot, both hands (shove), both feet (dropkick) */
export type Limb = "handR" | "handL" | "footR" | "hands" | "feet";

export interface MoveDef {
  base: BaseKind;
  /** wire move code 1..7 (0 = the base kind says it all) */
  code: number;
  /** total seconds, impact at hitAt; the limb is "live" from hitAt - pre to hitAt + post */
  dur: number;
  hitAt: number;
  pre: number;
  post: number;
  energy: number;
  /** forward push on the attacker at impact (m/s) */
  lunge: number;
  limb: Limb;
  /** limb tip radius for the sweep (m) */
  tipR: number;
  /** damage (NPC hp) and impulse (m/s on a body of mass 1) */
  dmg: number;
  push: number;
  /** strength 1..3 when it lands on a player (PvP / sim getHit) */
  strength: number;
  /** a raised guard doesn't stop it (haymaker, kicks): it breaks the guard instead */
  breaksGuard: boolean;
  /** police interest when it lands (sim/brawl.ts landed) */
  heat: number;
  /** only against someone lying down */
  downOnly?: boolean;
  /** where it lands whatever the contact height says (kicks / shoves have a target in mind) */
  zone?: Zone;
}

export const MOVES: Record<MoveId, MoveDef> = {
  // the 1-2-3: quick left, right, then a heavier left hook to finish the string
  jab: {
    base: "punch",
    code: 1,
    dur: 0.34,
    hitAt: 0.15,
    pre: 0.04,
    post: 0.06,
    energy: 0.6,
    lunge: 0.8,
    limb: "handL",
    tipR: 0.09,
    dmg: 0.8,
    push: 0.9,
    strength: 1,
    breaksGuard: false,
    heat: 6,
  },
  cross: {
    base: "punch",
    code: 2,
    dur: 0.4,
    hitAt: 0.19,
    pre: 0.04,
    post: 0.07,
    energy: 0.8,
    lunge: 1.1,
    limb: "handR",
    tipR: 0.09,
    dmg: 1.1,
    push: 1.3,
    strength: 1,
    breaksGuard: false,
    heat: 8,
  },
  hook: {
    base: "punch",
    code: 3,
    dur: 0.58,
    hitAt: 0.3,
    pre: 0.07,
    post: 0.08,
    energy: 1.2,
    lunge: 1.3,
    limb: "handL",
    tipR: 0.1,
    dmg: 1.7,
    push: 1.9,
    strength: 2,
    breaksGuard: false,
    heat: 10,
  },
  haymaker: {
    base: "haymaker",
    code: 0,
    dur: 0.85,
    hitAt: 0.5,
    pre: 0.08,
    post: 0.1,
    energy: 2.5,
    lunge: 1.5,
    limb: "handR",
    tipR: 0.11,
    dmg: 2.6,
    push: 2.3,
    strength: 2,
    breaksGuard: true,
    heat: 13,
    zone: "head",
  },
  shove: {
    base: "shove",
    code: 0,
    dur: 0.45,
    hitAt: 0.2,
    pre: 0.05,
    post: 0.08,
    energy: 0.6,
    lunge: 1.2,
    limb: "hands",
    tipR: 0.14,
    dmg: 0.4,
    push: 2.6,
    strength: 1,
    breaksGuard: false,
    heat: 4,
    zone: "body",
  },
  // kicks
  lowkick: {
    base: "punch",
    code: 4,
    dur: 0.55,
    hitAt: 0.27,
    pre: 0.06,
    post: 0.08,
    energy: 1.0,
    lunge: 0.6,
    limb: "footR",
    tipR: 0.12,
    dmg: 0.9,
    push: 0.9,
    strength: 1,
    breaksGuard: true,
    heat: 9,
    zone: "leg",
  },
  pushkick: {
    base: "shove",
    code: 5,
    dur: 0.75,
    hitAt: 0.4,
    pre: 0.06,
    post: 0.1,
    energy: 1.6,
    lunge: 0.5,
    limb: "footR",
    tipR: 0.14,
    dmg: 0.8,
    push: 3.6,
    strength: 2,
    breaksGuard: true,
    heat: 9,
    zone: "body",
  },
  dropkick: {
    base: "haymaker",
    code: 6,
    dur: 1.0,
    hitAt: 0.32,
    pre: 0.08,
    post: 0.2,
    energy: 3.5,
    lunge: 3.2,
    limb: "feet",
    tipR: 0.16,
    dmg: 2.0,
    push: 4.6,
    strength: 3,
    breaksGuard: true,
    heat: 12,
    zone: "body",
  },
  // a boot nudge on somebody already lying there (comedic, not a curb stomp: a prod in the ribs)
  stomp: {
    base: "punch",
    code: 7,
    dur: 0.6,
    hitAt: 0.3,
    pre: 0.06,
    post: 0.08,
    energy: 0.8,
    lunge: 0.3,
    limb: "footR",
    tipR: 0.14,
    dmg: 0.5,
    push: 0.6,
    strength: 1,
    breaksGuard: false,
    heat: 16,
    downOnly: true,
    zone: "body",
  },
};

/** wire code -> move (index = code) */
export const MOVE_BY_CODE: (MoveId | null)[] = [null, "jab", "cross", "hook", "lowkick", "pushkick", "dropkick", "stomp"];

/** The move a legacy swing kind stands for when nothing more is known (old clients, weapons). */
export const DEFAULT_MOVE: Record<BaseKind, MoveId> = { punch: "cross", haymaker: "haymaker", shove: "shove" };

export const isKick = (m: MoveId | null | undefined): boolean => m === "lowkick" || m === "pushkick" || m === "dropkick" || m === "stomp";

// ---------------------------------------------------------------- wire bits (src/net/index.ts localWire)

/**
 * The 3-bit move / stance code on the wire. Outdoors (walk / ski) it uses bits 9..11 (the indoor-only
 * sing / sleep / plunge bits; car damage bits are drive-only). Inside an interior it uses bits 1, 2 and 6
 * (tuck / plough / gettingUp: only meaningful there while knocked down, so the code is only sent while up).
 * With a swing running (swing bits 13-14 set) the code is the move (1..7, MOVE_BY_CODE); with no swing it is a
 * stance: 1 guard up, 2 dodging, 3 groggy. Old clients ignore these bits (they see the plain swing kind).
 */
export const STANCE = { guard: 1, dodge: 2, groggy: 3 } as const;
const OUT_SHIFT = 9;
export function moveBits(code: number, inside: boolean): number {
  const c = code & 7;
  if (!c) return 0;
  if (!inside) return c << OUT_SHIFT;
  return (c & 1 ? 2 : 0) | (c & 2 ? 4 : 0) | (c & 4 ? 64 : 0);
}
/** Read the code back (down bit 32768 clear; inside = the remote is in an interior). */
export function moveCode(flags: number, inside: boolean): number {
  if (flags & 32768) return 0;
  if (!inside) return (flags >> OUT_SHIFT) & 7;
  return (flags & 2 ? 1 : 0) | (flags & 4 ? 2 : 0) | (flags & 64 ? 4 : 0);
}

// ---------------------------------------------------------------- drink, stun

/** Drunk sloppiness: slower moves, wider misses, more self-inflicted falls (drunk 0..1). */
export function sloppiness(drunk: number): { slow: number; aimErr: number; selfFall: number } {
  const d = Math.max(0, Math.min(1, drunk));
  return { slow: 1 + d * 0.35, aimErr: d * 0.45, selfFall: d * 0.75 };
}

/** Diminishing stun: each recent hit counts less (recent = decaying hit count). */
export const stunScale = (recent: number): number => 1 / (1 + Math.max(0, recent) * 0.55);

/** Seconds after getting up during which nothing can put you straight back down (a stagger at most). */
export const GETUP_GRACE = 1.4;
/** Guard: seconds to raise it; a broken guard stays down this long. */
export const GUARD_RAISE = 0.12;
export const GUARD_BROKEN = 0.9;
/** Dodge: total length, the slip window inside it, and the cooldown from its start. */
export const DODGE_T = 0.42;
export const DODGE_SLIP = [0.03, 0.32] as const;
export const DODGE_CD = 0.85;
