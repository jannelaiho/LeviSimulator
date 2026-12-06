/**
 * Improvised weapons: "anything is a weapon". Pure data shared by the sim (src/sim/crime.ts), the
 * render / input side (src/player/crime.ts, src/player/weaponView.ts), the NPC hit resolution
 * (src/npc/fight.ts via AttackMod) and the multiplayer wire (index on the wire = WEAPON_IDS index + 1,
 * 0 = bare fists). No three.js, no DOM.
 */

import { LOOT_WEAPON_IDS, LOOT_WEAPONS, LOOT_WIRE, isLootWeapon } from "../loot/defs"; // (loot)

// guns (src/player/guns.ts) go last: wire indices 11..13 (THROW_BASE moves to 14, so mid-throw codes stay in 4 bits)
export const WEAPON_IDS = [
  "pole",
  "ski",
  "shovel",
  "bottle",
  "fish",
  "chicken",
  "baguette",
  "snowball",
  "chair",
  "sign",
  "rifle",
  "shotgun",
  "flaregun",
  "pistol",
  ...LOOT_WEAPON_IDS,
] as const; // (loot) found weapons after the guns: never on the wire themselves (LOOT_WIRE)
/** (loot) wire indices 1..WIRE_WEAPONS (up to the pistol): the 4-bit flags field and the server's WEAPON_MAX */
const WIRE_WEAPONS = 14;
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
    name: "Ski pole",
    a: "a ski pole",
    dmg: 1.3,
    reach: 2.3,
    speed: 0.9,
    push: 1.3,
    dur: 8,
    strength: 1,
    throwable: false,
    hit: ["THWACK!", "POKE!", "SWISH-THWACK!", "*pole noises*"],
    breakText: "The ski pole bends into a perfect L. Modern art.",
    snd: "clack",
    pitch: 1.2,
    heat: 2,
    blood: 0.8,
  },
  ski: {
    name: "Lost ski",
    a: "a lost ski",
    dmg: 2.1,
    reach: 2.6,
    speed: 1.35,
    push: 2.8,
    dur: 6,
    strength: 2,
    throwable: false,
    hit: ["SKI-BONK!", "THWONK!", "WHAP!", "SLALOM'D!"],
    breakText: "The ski snaps in two. The binding flies off into the dark.",
    snd: "clatter",
    pitch: 1,
    heat: 4,
    blood: 1.2,
  },
  shovel: {
    name: "Snow shovel",
    a: "a snow shovel",
    dmg: 2.4,
    reach: 2.2,
    speed: 1.3,
    push: 2.6,
    dur: 10,
    strength: 2,
    throwable: false,
    hit: ["BOINNG!", "CLANG!", "*shovel noise*", "PLONK!"],
    breakText: "The shovel blade flies off. You are now holding a stick.",
    snd: "clunk",
    pitch: 0.9,
    heat: 5,
    blood: 1.2,
  },
  bottle: {
    name: "Empty bottle",
    a: "an empty bottle",
    dmg: 1.9,
    reach: 1.6,
    speed: 0.9,
    push: 1.4,
    dur: 1,
    strength: 2,
    throwable: true,
    hit: ["KLIRR!"],
    breakText: "The bottle shatters. Pantti money: gone.",
    snd: "glass",
    pitch: 1,
    heat: 6,
    blood: 1.4,
  },
  fish: {
    name: "Frozen fish",
    a: "a frozen fish",
    dmg: 1.2,
    reach: 1.8,
    speed: 0.8,
    push: 1.1,
    dur: 12,
    strength: 1,
    throwable: false,
    hit: ["*fish slap*", "SLAP!", "FLOP!", "*wet thud*"],
    breakText: "The fish finally thaws and flops out of your hand. It looks relieved.",
    snd: "splash",
    pitch: 1.7,
    heat: 2,
    blood: 0.6,
  },
  chicken: {
    name: "Rubber chicken",
    a: "a rubber chicken",
    dmg: 0.45,
    reach: 1.7,
    speed: 0.7,
    push: 0.7,
    dur: 99,
    strength: 1,
    throwable: false,
    hit: ["SQUEEEAK!", "*honk*", "BWAAK!", "SQUONK!"],
    snd: "beep",
    pitch: 0.55,
    heat: 0,
    blood: 0,
  },
  baguette: {
    name: "Baguette",
    a: "a frozen baguette",
    dmg: 0.8,
    reach: 1.9,
    speed: 0.8,
    push: 1,
    dur: 4,
    strength: 1,
    throwable: false,
    hit: ["CRUNCH!", "*crumbs*", "BAGUETTE'D!", "CROÛTE!"],
    breakText: "The baguette explodes into croutons. The birds are delighted.",
    snd: "thump",
    pitch: 1.4,
    heat: 1,
    blood: 0.3,
  },
  snowball: {
    name: "Snowball",
    a: "a snowball",
    dmg: 0.35,
    reach: 1.5,
    speed: 0.8,
    push: 0.9,
    dur: 1,
    strength: 1,
    throwable: true,
    throwOnly: true,
    hit: ["SPLOFF!", "*poof*", "SNOWBALL'D!", "PAF!"],
    snd: "thump",
    pitch: 1.6,
    heat: 0,
    blood: 0,
  },
  chair: {
    name: "Terrace chair",
    a: "a terrace chair",
    dmg: 2.9,
    reach: 2,
    speed: 1.55,
    push: 3.6,
    dur: 3,
    strength: 3,
    throwable: false,
    hit: ["KRASH!", "CHAIR'D!", "WRESTLEMANIA!", "KA-RUNCH!"],
    breakText: "The chair explodes into kindling. Very wrestling. Much splinters.",
    snd: "clatter",
    pitch: 0.8,
    heat: 8,
    blood: 1.5,
  },
  sign: {
    name: "Street sign",
    a: "a bent street sign",
    dmg: 2.2,
    reach: 2.6,
    speed: 1.45,
    push: 3,
    dur: 5,
    strength: 2,
    throwable: false,
    hit: ["BONG!", "STOP!", "YIELD!", "*metal gong*"],
    breakText: 'The sign folds in half. It now says "ST".',
    snd: "clunk",
    pitch: 1.3,
    heat: 6,
    blood: 1.1,
  },
  // guns: LMB / F fires (src/player/guns.ts); these melee numbers are only a fallback
  rifle: {
    name: "Hunting rifle",
    a: "a bolt-action hunting rifle",
    dmg: 1.8,
    reach: 2.1,
    speed: 1.3,
    push: 2.2,
    dur: 999,
    strength: 3,
    throwable: false,
    hit: ["*rifle butt*"],
    snd: "clunk",
    pitch: 0.8,
    heat: 20,
    blood: 1,
  },
  shotgun: {
    name: "Shotgun",
    a: "a pump shotgun",
    dmg: 1.8,
    reach: 2,
    speed: 1.3,
    push: 2.2,
    dur: 999,
    strength: 3,
    throwable: false,
    hit: ["*shotgun butt*"],
    snd: "clunk",
    pitch: 0.8,
    heat: 20,
    blood: 1,
  },
  flaregun: {
    name: "Flare pistol",
    a: "an orange flare pistol",
    dmg: 0.6,
    reach: 1.6,
    speed: 0.8,
    push: 0.8,
    dur: 999,
    strength: 1,
    throwable: false,
    hit: ["*plastic bonk*"],
    snd: "clack",
    pitch: 1.3,
    heat: 6,
    blood: 0.3,
  },
  pistol: {
    name: "Pistol",
    a: "a black 9 mm pistol",
    dmg: 1.2,
    reach: 1.6,
    speed: 1,
    push: 1.4,
    dur: 999,
    strength: 2,
    throwable: false,
    hit: ["*pistol whip*"],
    snd: "clunk",
    pitch: 1.1,
    heat: 20,
    blood: 1,
  },
  ...LOOT_WEAPONS, // (loot) hockey stick, frying pan, frozen pike, firewood, cone, ice auger, tin mug, ice chunk, slingshot (+ its pebbles)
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
  /** (shoot) share of the kick that comes back by itself, and over how long (s) */
  recoilBack: number;
  recoilT: number;
  /** (shoot) extra spread (rad) per m/s the shooter moves, and its cap */
  bloom: number;
  bloomMax: number;
  /** (shoot) spread through the scope (rifle only; 0 = no scope) */
  spreadScope: number;
  /** (shoot) shoulder-view FOV multiplier while aimed */
  aimFov: number;
  /** (shoot) rounds loaded when full (0 = loads itself, the flare pistol), seconds to reload, one round at a time? */
  mag: number;
  reloadT: number;
  reloadEach: boolean;
}

export const GUNS: Record<GunId, GunDef> = {
  // (shoot) rifle range 150 -> 200 m (a scoped hare at 150 m), cycle 1.35 -> 1.2 s, recoil 0.07 -> 3°, pistol 0.3 -> 0.25 s, spread aimed 0.006 -> 0.005, recoil 1.5°
  rifle: {
    range: 200,
    pellets: 1,
    spreadAim: 0.002,
    spreadHip: 0.035,
    cycle: 1.2,
    dmg: 6,
    push: 4.6,
    recoil: 0.052,
    price: 160,
    box: 10,
    boxPrice: 15,
    ammoName: "rifle rounds",
    snd: 0,
    loud: 60,
    recoilBack: 0.8,
    recoilT: 0.3,
    bloom: 0.01,
    bloomMax: 0.04,
    spreadScope: 0.0005,
    aimFov: 0.75,
    mag: 5,
    reloadT: 0.5,
    reloadEach: true,
  }, // (shoot) 4 + 1 in the chamber
  shotgun: {
    range: 40,
    pellets: 9,
    spreadAim: 0.04,
    spreadHip: 0.07,
    cycle: 0.95,
    dmg: 1.1,
    push: 0.75,
    recoil: 0.1,
    price: 110,
    box: 10,
    boxPrice: 12,
    ammoName: "shells",
    snd: 1,
    loud: 50,
    recoilBack: 0.75,
    recoilT: 0.3,
    bloom: 0.006,
    bloomMax: 0.025,
    spreadScope: 0,
    aimFov: 0.8,
    mag: 5,
    reloadT: 0.5,
    reloadEach: true,
  },
  flaregun: {
    range: 25,
    pellets: 1,
    spreadAim: 0.01,
    spreadHip: 0.04,
    cycle: 2.2,
    dmg: 0.8,
    push: 1.4,
    recoil: 0.04,
    price: 20,
    box: 3,
    boxPrice: 6,
    ammoName: "flares",
    snd: 2,
    loud: 18,
    flare: true,
    recoilBack: 0.8,
    recoilT: 0.25,
    bloom: 0.006,
    bloomMax: 0.03,
    spreadScope: 0,
    aimFov: 0.85,
    mag: 0,
    reloadT: 0,
    reloadEach: false,
  },
  pistol: {
    range: 60,
    pellets: 1,
    spreadAim: 0.005,
    spreadHip: 0.03,
    cycle: 0.25,
    dmg: 3.2,
    push: 2.6,
    recoil: 0.026,
    price: 90,
    box: 15,
    boxPrice: 10,
    ammoName: "9 mm rounds",
    snd: 0,
    loud: 45,
    recoilBack: 0.85,
    recoilT: 0.15,
    bloom: 0.01,
    bloomMax: 0.04,
    spreadScope: 0,
    aimFov: 0.85,
    mag: 8,
    reloadT: 1.6,
    reloadEach: false,
  },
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
  torsoPitch: number;
  headPitch: number;
  headYaw: number;
}
/**
 * Arm keyframes [shR, elbowR, armOutR, twistR, shL, elbowL, armOutL, twistL], solved offline against the rig's
 * arm chain (src/npc/rig.ts) so the hands land on the gun: long guns have the butt in the right shoulder
 * pocket, the right hand on the grip and the left under the fore-end (src/player/weaponView.ts lays the
 * barrel from the right hand through the left); the pistol is held out in the right hand, the left cupping it.
 * AIM rows are at the pitches in GUN_PITCH (with the torso leaning part of the way, GUN_TORSO).
 */
type ArmRow = readonly [number, number, number, number, number, number, number, number];
const GUN_PITCH = [-0.7, -0.35, 0, 0.45, 0.9] as const;
const GUN_ARMS: Record<"rifle" | "shotgun" | "pistol", { low: ArmRow | null; aim: readonly ArmRow[]; yaw: number; lean: readonly [number, number] }> = {
  rifle: {
    low: [0.604, 1.459, 0.467, 0.908, 0.77, 0.727, 0.149, 1.083],
    aim: [
      [0.837, 1.364, 0.198, 0.945, 0.978, 0.586, 0.052, 0.683],
      [0.904, 1.366, 0.097, 0.885, 1.111, 0.533, -0.048, 0.529],
      [1.075, 1.375, 0.136, 0.873, 1.31, 0.435, -0.204, 0.618],
      [1.236, 1.428, 0.07, 0.787, 1.603, 0.505, 0.016, 0.664],
      [1.386, 1.511, -0.024, 0.724, 1.936, 0.464, 0.114, 0.76],
    ],
    yaw: -0.5,
    lean: [0.5, 0.35],
  },
  shotgun: {
    low: [0.608, 1.465, 0.477, 0.91, 0.804, 0.374, 0.06, 0.974],
    aim: [
      [0.711, 1.515, 0.197, 0.836, 1.056, 0.35, -0.001, 0.605],
      [0.948, 1.518, 0.327, 0.84, 1.316, 0.087, -0.331, 0.345],
      [0.921, 1.534, 0.089, 0.774, 1.456, 0.054, -0.921, 0.308],
      [1.132, 1.577, 0.093, 0.708, 1.769, 0.135, 0.222, 0.528],
      [1.289, 1.654, 0.03, 0.635, 2.016, 0.281, 0.062, 0.9],
    ],
    yaw: -0.5,
    lean: [0.5, 0.35],
  },
  pistol: {
    low: null,
    aim: [
      [0.519, 1.052, 0.249, 0.648, 0.87, 1.067, 0.1, 1.713],
      [0.899, 0.805, 0.099, 0.535, 1.012, 1.014, 0.029, 1.432],
      [1.202, 0.626, -0.144, 0.505, 1.202, 0.94, -0.145, 1.336],
      [1.578, 0.495, 0.028, 0.569, 1.605, 0.924, -0.046, 1.336],
      [1.901, 0.295, 0.195, 0.409, 1.928, 0.77, 0.158, 1.171],
    ],
    yaw: 0,
    lean: [0.3, 0.3],
  },
};
const ARM_KEYS = ["shR", "elbowR", "armOutR", "twistR", "shL", "elbowL", "armOutL", "twistL"] as const;
const _row = [0, 0, 0, 0, 0, 0, 0, 0];

/**
 * Holding a gun: low ready (aim 0) .. shouldered and pointing where you look (aim 1). pitch = aim elevation
 * (rad, + = up). Long guns and the pistol use the solved keyframes above; the flare gun is held out one-handed.
 */
export function gunPose(p: GunPose, id: GunId, aim: number, pitch = 0): void {
  const k = Math.max(0, Math.min(1, aim));
  const pc = Math.max(-0.7, Math.min(0.9, pitch));
  const L = (a: number, b: number) => a + (b - a) * k;
  if (id === "flaregun") {
    // one hand: hanging by the side, or arm straight out
    const up = pc * k;
    p.shR = L(0.25, 1.5 + up);
    p.elbowR = L(0.45, 0.05);
    p.armOutR = L(0.12, -0.05);
    p.twistR = 0;
    p.headPitch = L(p.headPitch, -pc * 0.8);
    return;
  }
  const g = GUN_ARMS[id];
  let i = 0;
  while (i < GUN_PITCH.length - 2 && pc > GUN_PITCH[i + 1]) i++;
  const f = (pc - GUN_PITCH[i]) / (GUN_PITCH[i + 1] - GUN_PITCH[i]);
  const a = g.aim[i],
    b = g.aim[i + 1];
  for (let j = 0; j < 8; j++) _row[j] = a[j] + (b[j] - a[j]) * f;
  const lean = -pc * (pc < 0 ? g.lean[0] : g.lean[1]);
  for (let j = 0; j < 8; j++) {
    const key = ARM_KEYS[j];
    // (the pistol's low ready is the right arm hanging, the gun pointed at the snow; the left arm keeps swinging)
    const lo = g.low ? g.low[j] : j < 4 ? [0.25, 0.45, 0.12, 0][j] : p[key];
    p[key] = lo + (_row[j] - lo) * k;
  }
  const yaw = L(g.low ? g.yaw * 0.6 : 0, g.yaw);
  p.torsoYaw = yaw;
  p.torsoPitch = L(p.torsoPitch, lean);
  // look along the barrel (cheek on the stock), facing forward over the bladed shoulders
  p.headYaw = L(p.headYaw, -yaw);
  p.headPitch = L(p.headPitch, -pc - lean + (g.low ? 0.12 : 0.04));
}

// (loot) a found weapon goes on the wire as its look-alike (src/loot/defs.ts LOOT_WIRE); decoding stops at the pistol
// (loot) weaponIndex / weaponAt use the full index (found weapons 15..24); src/net turns it into the wire-safe
// look-alike + extension (protocol.ts weaponWire / weaponFull). weaponWireIndex = the look-alike itself.
export const weaponIndex = (id: WeaponId | null | undefined): number => (id ? WEAPON_IDS.indexOf(id) + 1 : 0);
export const weaponWireIndex = (id: WeaponId | null | undefined): number => (id ? WEAPON_IDS.indexOf(isLootWeapon(id) ? LOOT_WIRE[id] : id) + 1 : 0);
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
/** (loot) a found weapon also sets bits 25..28 (its number after the pistol); bits 16..19 keep the look-alike for older clients */
const LOOT_EXT_SHIFT = 25;
export function weaponToBits(id: WeaponId | null, throwing: boolean): number {
  if (!id) return 0;
  const ext = isLootWeapon(id) ? (WEAPON_IDS.indexOf(id) + 1 - WIRE_WEAPONS) << LOOT_EXT_SHIFT : 0; // (loot)
  return ((weaponWireIndex(id) & 15) << WEAPON_SHIFT) | ext | (throwing && WEAPONS[id].throwable ? THROW_BIT : 0);
}
export function weaponFromBits(flags: number): { id: WeaponId | null; throwing: boolean } {
  const base = weaponAt((flags & WEAPON_BITS) >>> WEAPON_SHIFT);
  // (loot) the found weapon itself when the extension is set and agrees with the look-alike (else the look-alike)
  const ext = (flags >>> LOOT_EXT_SHIFT) & 15;
  const full = ext ? weaponAt(WIRE_WEAPONS + ext) : null;
  const id = full && isLootWeapon(full) && LOOT_WIRE[full] === base ? full : base && base !== WEAPON_IDS[WIRE_WEAPONS] ? base : null;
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
