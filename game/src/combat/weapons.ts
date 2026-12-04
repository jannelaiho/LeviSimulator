/**
 * Improvised weapons: "anything is a weapon". Pure data shared by the sim (src/sim/crime.ts), the
 * render / input side (src/player/crime.ts, src/player/weaponView.ts), the NPC hit resolution
 * (src/npc/fight.ts via AttackMod) and the multiplayer wire (index on the wire = WEAPON_IDS index + 1,
 * 0 = bare fists). No three.js, no DOM.
 */

// guns (src/player/guns.ts) go last: wire indices 11..13 (THROW_BASE moves to 14, so mid-throw codes stay in 4 bits)
export const WEAPON_IDS = ["pole", "ski", "shovel", "bottle", "fish", "chicken", "baguette", "snowball", "chair", "sign", "rifle", "shotgun", "flaregun", "pistol"] as const;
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
    hit: ["KLIRR!"], breakText: "The bottle shatters. Pantti money: gone.", snd: "glass", pitch: 1, heat: 6, blood: 1.4,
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
  // guns: LMB / F fires (src/player/guns.ts); these melee numbers are only a fallback
  rifle: {
    name: "Hunting rifle", a: "a bolt-action hunting rifle", dmg: 1.8, reach: 2.1, speed: 1.3, push: 2.2, dur: 999, strength: 3, throwable: false,
    hit: ["*rifle butt*"], snd: "clunk", pitch: 0.8, heat: 20, blood: 1,
  },
  shotgun: {
    name: "Shotgun", a: "a pump shotgun", dmg: 1.8, reach: 2, speed: 1.3, push: 2.2, dur: 999, strength: 3, throwable: false,
    hit: ["*shotgun butt*"], snd: "clunk", pitch: 0.8, heat: 20, blood: 1,
  },
  flaregun: {
    name: "Flare pistol", a: "an orange flare pistol", dmg: 0.6, reach: 1.6, speed: 0.8, push: 0.8, dur: 999, strength: 1, throwable: false,
    hit: ["*plastic bonk*"], snd: "clack", pitch: 1.3, heat: 6, blood: 0.3,
  },
  pistol: {
    name: "Pistol", a: "a black 9 mm pistol", dmg: 1.2, reach: 1.6, speed: 1, push: 1.4, dur: 999, strength: 2, throwable: false,
    hit: ["*pistol whip*"], snd: "clunk", pitch: 1.1, heat: 20, blood: 1,
  },
};

// ---------------------------------------------------------------- guns

export const GUN_IDS = ["rifle", "shotgun", "flaregun", "pistol"] as const;
export type GunId = (typeof GUN_IDS)[number];
export const isGun = (id: unknown): id is GunId => typeof id === "string" && (GUN_IDS as readonly string[]).includes(id);

export interface GunDef {
  /** max range of a hit (m) */
  range: number;
  /** projectiles per shot (shotgun pellets) */
  pellets: number;
  /** cone half-angle (rad) aimed / from the hip */
  spreadAim: number;
  spreadHip: number;
  /** seconds between shots (bolt / pump / reload) */
  cycle: number;
  /** damage + push per pellet at point blank (NPC hit, src/npc/fight.ts AttackMod) */
  dmg: number;
  push: number;
  /** camera kick (rad) */
  recoil: number;
  /** price with the first box of ammo, ammo per box, box price */
  price: number;
  box: number;
  boxPrice: number;
  ammoName: string;
  /** audio.play variant of "gunshot" and the panner reference distance (m) */
  snd: number;
  loud: number;
  /** a slow glowing projectile instead of a hitscan (flare) */
  flare?: boolean;
}

export const GUNS: Record<GunId, GunDef> = {
  rifle: { range: 150, pellets: 1, spreadAim: 0.002, spreadHip: 0.035, cycle: 1.35, dmg: 6, push: 4.6, recoil: 0.07, price: 160, box: 10, boxPrice: 15, ammoName: "rifle rounds", snd: 0, loud: 60 },
  shotgun: { range: 40, pellets: 9, spreadAim: 0.04, spreadHip: 0.07, cycle: 0.95, dmg: 1.1, push: 0.75, recoil: 0.1, price: 110, box: 10, boxPrice: 12, ammoName: "shells", snd: 1, loud: 50 },
  flaregun: { range: 25, pellets: 1, spreadAim: 0.01, spreadHip: 0.04, cycle: 2.2, dmg: 0.8, push: 1.4, recoil: 0.04, price: 20, box: 3, boxPrice: 6, ammoName: "flares", snd: 2, loud: 18, flare: true },
  pistol: { range: 60, pellets: 1, spreadAim: 0.006, spreadHip: 0.03, cycle: 0.3, dmg: 3.2, push: 2.6, recoil: 0.05, price: 90, box: 15, boxPrice: 10, ammoName: "9 mm rounds", snd: 0, loud: 45 },
};

/** Pose fields a gun touches (structurally matches src/npc/rig.ts Pose). */
interface GunPose {
  shR: number;
  elbowR: number;
  armOutR: number;
  twistR: number;
  shL: number;
  elbowL: number;
  armOutL: number;
  twistL: number;
  torsoYaw: number;
  headPitch: number;
}
/**
 * Holding a gun: low ready (aim 0) .. shouldered and pointing where you look (aim 1). pitch = aim elevation
 * (rad, + = up). The gun lies along the right forearm (src/player/weaponView.ts), so the forearm angle is the
 * barrel angle: shoulder + elbow flexion = PI/2 is level.
 */
export function gunPose(p: GunPose, id: GunId, aim: number, pitch = 0): void {
  const k = Math.max(0, Math.min(1, aim));
  const up = Math.max(-0.7, Math.min(0.9, pitch)) * k;
  const L = (a: number, b: number) => a + (b - a) * k;
  if (id === "flaregun" || id === "pistol") {
    // one hand: hanging by the side, or arm straight out
    p.shR = L(0.25, 1.5 + up);
    p.elbowR = L(0.45, 0.05);
    p.armOutR = L(0.12, -0.05);
    p.twistR = 0;
    return;
  }
  p.shR = L(0.55, 1.25 + up);
  p.elbowR = L(0.6, 0.3);
  p.armOutR = L(-0.05, -0.32);
  p.twistR = 0;
  // the left hand under the fore-end
  p.shL = L(0.95, 1.4 + up);
  p.elbowL = L(0.75, 0.45);
  p.armOutL = L(-0.45, -0.55);
  p.twistL = 0;
  p.torsoYaw = L(0, 0.12);
  p.headPitch = L(p.headPitch, -up * 0.6 + 0.08);
}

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
export function pvpStrength(kind: "punch" | "haymaker" | "shove" | "throw" | "shot", wi: number): number {
  const id = weaponAt(wi);
  if (kind === "shove") return 1;
  if (kind === "shot") return id === "flaregun" ? 2 : 3; // guns (src/player/guns.ts): always a knockdown
  if (!id) return kind === "haymaker" ? 2 : 1;
  const w = WEAPONS[id];
  return Math.max(1, Math.min(3, w.strength + (kind === "haymaker" ? 1 : 0)));
}

// ---------------------------------------------------------------- held weapon on the wire + throw animation

/**
 * Held weapon in WireState.flags bits WEAPON_SHIFT..+3 (src/net/protocol.ts): 1..15 = WEAPON_IDS index + 1,
 * 0 = empty-handed; bit THROW_BIT = it's mid-throw (wind-up + release). (Older builds packed the throw into
 * indices 14..15; the 4 bits are now all weapons.)
 */
export const WEAPON_SHIFT = 16;
export const WEAPON_BITS = 0xf << WEAPON_SHIFT;
export const THROW_BIT = 1 << 24;
export function weaponToBits(id: WeaponId | null, throwing: boolean): number {
  if (!id) return 0;
  return ((weaponIndex(id) & 15) << WEAPON_SHIFT) | (throwing && WEAPONS[id].throwable ? THROW_BIT : 0);
}
export function weaponFromBits(flags: number): { id: WeaponId | null; throwing: boolean } {
  const id = weaponAt((flags & WEAPON_BITS) >>> WEAPON_SHIFT);
  return { id, throwing: !!id && (flags & THROW_BIT) !== 0 && WEAPONS[id].throwable };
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
