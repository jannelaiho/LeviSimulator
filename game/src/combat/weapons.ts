/**
 * Improvised weapons: "anything is a weapon". Pure data shared by the sim (src/sim/crime.ts), the
 * render / input side (src/player/crime.ts, src/player/weaponView.ts), the NPC hit resolution
 * (src/npc/fight.ts via AttackMod) and the multiplayer wire (index on the wire = WEAPON_IDS index + 1,
 * 0 = bare fists). No three.js, no DOM.
 */

export const WEAPON_IDS = ["pole", "ski", "shovel", "bottle", "fish", "chicken", "baguette", "snowball", "chair", "sign"] as const;
export type WeaponId = (typeof WEAPON_IDS)[number];

export interface WeaponDef {
  name: string;
  /** "a ski pole" */
  a: string;
  /** damage per hit vs. NPC hp (fists: punch 1, haymaker 2.6) */
  dmg: number;
  /** reach in metres (fists 1.6) */
  reach: number;
  /** swing duration multiplier (1 = punch speed; >1 slower) */
  speed: number;
  /** knock-back */
  push: number;
  /** hits before it breaks (99 = practically forever) */
  dur: number;
  /** PvP knock strength 1..3 (a haymaker adds one) */
  strength: number;
  /** can be thrown (LMB for pure throwables, Shift+LMB otherwise) */
  throwable: boolean;
  /** only thrown (snowball) */
  throwOnly?: boolean;
  /** comic hit texts */
  hit: string[];
  /** text when it breaks */
  breakText?: string;
  /** audio.play name + pitch on a hit */
  snd: string;
  pitch: number;
  /** extra police interest per hit (on top of the brawl heat) */
  heat: number;
  /** blood multiplier (snowballs and rubber chickens draw none) */
  blood: number;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  pole: {
    name: "Ski pole", a: "a ski pole", dmg: 1.3, reach: 2.3, speed: 0.9, push: 1.3, dur: 8, strength: 1, throwable: false,
    hit: ["THWACK!", "POKE!", "SWISH-THWACK!", "*pole noises*"], breakText: "The ski pole bends into a perfect L. Modern art.", snd: "clack", pitch: 1.2, heat: 2, blood: 0.8,
  },
  ski: {
    name: "Lost ski", a: "a lost ski", dmg: 2.1, reach: 2.6, speed: 1.35, push: 2.8, dur: 6, strength: 2, throwable: false,
    hit: ["SKI-BONK!", "THWONK!", "WHAP!", "SLALOM'D!"], breakText: "The ski snaps in two. The binding flies off into the dark.", snd: "clatter", pitch: 1, heat: 4, blood: 1.2,
  },
  shovel: {
    name: "Snow shovel", a: "a snow shovel", dmg: 2.4, reach: 2.2, speed: 1.3, push: 2.6, dur: 10, strength: 2, throwable: false,
    hit: ["BOINNG!", "CLANG!", "*shovel noise*", "PLONK!"], breakText: "The shovel blade flies off. You are now holding a stick.", snd: "clunk", pitch: 0.9, heat: 5, blood: 1.2,
  },
  bottle: {
    name: "Empty bottle", a: "an empty bottle", dmg: 1.9, reach: 1.6, speed: 0.9, push: 1.4, dur: 1, strength: 2, throwable: true,
    hit: ["KLIRR!"], breakText: "KLIRR! The bottle shatters. Pantti money: gone.", snd: "glass", pitch: 1, heat: 6, blood: 1.4,
  },
  fish: {
    name: "Frozen fish", a: "a frozen fish", dmg: 1.2, reach: 1.8, speed: 0.8, push: 1.1, dur: 12, strength: 1, throwable: false,
    hit: ["*fish slap*", "SLAP!", "FLOP!", "*wet thud*"], breakText: "The fish finally thaws and flops out of your hand. It looks relieved.", snd: "splash", pitch: 1.7, heat: 2, blood: 0.6,
  },
  chicken: {
    name: "Rubber chicken", a: "a rubber chicken", dmg: 0.45, reach: 1.7, speed: 0.7, push: 0.7, dur: 99, strength: 1, throwable: false,
    hit: ["SQUEEEAK!", "*honk*", "BWAAK!", "SQUONK!"], snd: "beep", pitch: 0.55, heat: 0, blood: 0,
  },
  baguette: {
    name: "Baguette", a: "a frozen baguette", dmg: 0.8, reach: 1.9, speed: 0.8, push: 1, dur: 4, strength: 1, throwable: false,
    hit: ["CRUNCH!", "*crumbs*", "BAGUETTE'D!", "CROÛTE!"], breakText: "The baguette explodes into croutons. The birds are delighted.", snd: "thump", pitch: 1.4, heat: 1, blood: 0.3,
  },
  snowball: {
    name: "Snowball", a: "a snowball", dmg: 0.35, reach: 1.5, speed: 0.8, push: 0.9, dur: 1, strength: 1, throwable: true, throwOnly: true,
    hit: ["SPLOFF!", "*poof*", "SNOWBALL'D!", "PAF!"], snd: "thump", pitch: 1.6, heat: 0, blood: 0,
  },
  chair: {
    name: "Terrace chair", a: "a terrace chair", dmg: 2.9, reach: 2, speed: 1.55, push: 3.6, dur: 3, strength: 3, throwable: false,
    hit: ["KRASH!", "CHAIR'D!", "WRESTLEMANIA!", "KA-RUNCH!"], breakText: "The chair explodes into kindling. Very wrestling. Much splinters.", snd: "clatter", pitch: 0.8, heat: 8, blood: 1.5,
  },
  sign: {
    name: "Street sign", a: "a bent street sign", dmg: 2.2, reach: 2.6, speed: 1.45, push: 3, dur: 5, strength: 2, throwable: false,
    hit: ["BONG!", "STOP!", "YIELD!", "*metal gong*"], breakText: "The sign folds in half. It now says \"ST\".", snd: "clunk", pitch: 1.3, heat: 6, blood: 1.1,
  },
};

export const weaponIndex = (id: WeaponId | null | undefined): number => (id ? WEAPON_IDS.indexOf(id) + 1 : 0);
export const weaponAt = (i: number): WeaponId | null => (Number.isInteger(i) && i >= 1 && i <= WEAPON_IDS.length ? WEAPON_IDS[i - 1] : null);
export const isWeaponId = (v: unknown): v is WeaponId => typeof v === "string" && (WEAPON_IDS as readonly string[]).includes(v);

/** Modifier for one strike (src/npc/fight.ts). */
export interface AttackMod {
  range: number;
  dmg: number;
  push: number;
  burst: string;
}

/** Strike modifier for a swing kind with a weapon (shoves are always bare hands). */
export function attackMod(id: WeaponId, kind: "punch" | "haymaker" | "shove", r = Math.random()): AttackMod | null {
  if (kind === "shove") return null;
  const w = WEAPONS[id];
  const big = kind === "haymaker";
  return { range: w.reach + (big ? 0.2 : 0), dmg: w.dmg * (big ? 1.6 : 1), push: w.push * (big ? 1.4 : 1), burst: w.hit[Math.floor(r * w.hit.length)] };
}

/** PvP knock strength for a swing / throw with weapon index wi (0 = fists). */
export function pvpStrength(kind: "punch" | "haymaker" | "shove" | "throw", wi: number): number {
  const id = weaponAt(wi);
  if (kind === "shove") return 1;
  if (!id) return kind === "haymaker" ? 2 : 1;
  const w = WEAPONS[id];
  return Math.max(1, Math.min(3, w.strength + (kind === "haymaker" ? 1 : 0)));
}

// ---------------------------------------------------------------- held weapon on the wire + throw animation

/**
 * Held weapon in WireState.flags bits WEAPON_SHIFT..+3 (src/net/protocol.ts): 1..10 = WEAPON_IDS index + 1
 * (carried), THROW_BASE + i = mid-throw with THROWN[i] (wind-up + release), 0 = empty-handed.
 */
export const WEAPON_SHIFT = 16;
export const WEAPON_BITS = 0xf << WEAPON_SHIFT;
const THROW_BASE = 11;
const THROWN = WEAPON_IDS.filter((id) => WEAPONS[id].throwable);
export function weaponToBits(id: WeaponId | null, throwing: boolean): number {
  if (!id) return 0;
  const n = throwing && THROWN.includes(id) ? THROW_BASE + THROWN.indexOf(id) : weaponIndex(id);
  return (n & 15) << WEAPON_SHIFT;
}
export function weaponFromBits(flags: number): { id: WeaponId | null; throwing: boolean } {
  const n = (flags & WEAPON_BITS) >>> WEAPON_SHIFT;
  if (n >= THROW_BASE) return { id: THROWN[n - THROW_BASE] ?? null, throwing: true };
  return { id: weaponAt(n), throwing: false };
}

/** Throw timing (seconds): wind-up until THROW_RELEASE (the projectile leaves the hand), then follow-through. */
export const THROW_RELEASE = 0.24;
export const THROW_TOTAL = 0.55;

/** Pose fields the throw touches (structurally matches src/npc/rig.ts Pose). */
interface ThrowPose {
  shR: number;
  elbowR: number;
  armOutR: number;
  shL: number;
  elbowL: number;
  torsoYaw: number;
  torsoPitch: number;
  headPitch: number;
}
/** Overarm throw: arm cocked back behind the head, then whipped forward and down. at = seconds since start. */
export function throwPose(p: ThrowPose, at: number): void {
  if (at < THROW_RELEASE) {
    const k = Math.min(1, at / (THROW_RELEASE * 0.7));
    p.shR = 3.3 * k + p.shR * (1 - k);
    p.elbowR = 1.5 * k + p.elbowR * (1 - k);
    p.armOutR = 0.35;
    p.shL = 1.3; // left arm points at the target
    p.elbowL = 0.2;
    p.torsoYaw = 0.45 * k;
    p.torsoPitch = -0.12 * k;
  } else {
    p.shR = 1.25;
    p.elbowR = 0.15;
    p.armOutR = 0.1;
    p.shL = 0.5;
    p.elbowL = 0.9;
    p.torsoYaw = -0.5;
    p.torsoPitch = 0.28;
    p.headPitch += 0.1;
  }
}

/** Carrying a weapon in the right fist, ready to swing (same arm as src/player/avatar.ts hold.weapon). */
export function carryPose(p: ThrowPose): void {
  p.shR = 0.45;
  p.elbowR = 1.15;
  p.armOutR = 0.25;
}
