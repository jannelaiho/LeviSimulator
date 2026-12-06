/**
 * (loot) What can be found lying about (pure data, no three.js / DOM). Shared by the weapon table
 * (src/combat/weapons.ts appends LOOT_WEAPON_IDS / LOOT_WEAPONS), the throw physics (src/player/throwProps.ts),
 * the sim side (src/loot/sim.ts) and the world glue (src/loot/index.ts).
 *
 * Weapons found in the world are ordinary improvised weapons (crime.weapon): same swing, durability, heat and
 * throw code as the snow shovel. On the wire they ride as an existing look-alike (LOOT_WIRE): the 4-bit held
 * weapon field and the server's WEAPON_MAX stop at the pistol, so other players see e.g. a ski pole where you
 * hold a hockey stick, and their PvP knock strength comes from that look-alike (strengths match by design).
 */
import type { WeaponDef, WeaponId } from "../combat/weapons";
import type { ThrowDef } from "../player/throwProps";

export const LOOT_WEAPON_IDS = ["hockey", "pan", "pike", "log", "cone", "auger", "mug", "ice", "slingshot", "pebble"] as const;
export type LootWeaponId = (typeof LOOT_WEAPON_IDS)[number];
export const isLootWeapon = (id: unknown): id is LootWeaponId => typeof id === "string" && (LOOT_WEAPON_IDS as readonly string[]).includes(id);

type BaseWeaponId = "pole" | "ski" | "shovel" | "bottle" | "fish" | "chicken" | "baguette" | "snowball" | "chair" | "sign";
/** wire look-alike (held weapon bits, PvP hit / throw codes): same knock strength and throwability */
export const LOOT_WIRE: Record<LootWeaponId, BaseWeaponId> = {
  hockey: "pole",
  pan: "shovel",
  pike: "fish",
  log: "bottle",
  cone: "baguette",
  auger: "chair",
  mug: "snowball",
  ice: "snowball",
  slingshot: "baguette",
  pebble: "snowball",
};

export const LOOT_WEAPONS: Record<LootWeaponId, WeaponDef> = {
  hockey: {
    name: "Hockey stick",
    a: "a hockey stick",
    dmg: 1.6,
    reach: 2.5,
    speed: 1,
    push: 2,
    dur: 9,
    strength: 1,
    throwable: false,
    hit: ["SLAPSHOT!", "THWACK!", "TWO MINUTES FOR SLASHING!", "*stick noise*"],
    breakText: "The blade snaps off. You now own a very expensive broom handle.",
    snd: "clack",
    pitch: 0.9,
    heat: 4,
    blood: 0.9,
  },
  pan: {
    name: "Frying pan",
    a: "a cast-iron frying pan",
    dmg: 2,
    reach: 1.7,
    speed: 1.05,
    push: 2.4,
    dur: 20,
    strength: 2,
    throwable: false,
    hit: ["BOINNNG!", "DONG!", "*pan noise*", "CAST IRON'D!"],
    breakText: "The handle comes off. The pan keeps going without you.",
    snd: "clunk",
    pitch: 1.6,
    heat: 5,
    blood: 1,
  },
  pike: {
    name: "Frozen pike",
    a: "a frozen pike",
    dmg: 1.6,
    reach: 2,
    speed: 0.95,
    push: 1.7,
    dur: 10,
    strength: 1,
    throwable: false,
    hit: ["HAUKI!", "*pike slap*", "FLOP-THWACK!", "*frozen fish noises*"],
    breakText: "The pike thaws, slips out of your grip and gives you a look of deep disappointment.",
    snd: "splash",
    pitch: 1.3,
    heat: 3,
    blood: 0.7,
  },
  log: {
    name: "Firewood log",
    a: "a birch log",
    dmg: 2,
    reach: 1.7,
    speed: 1.15,
    push: 2.3,
    dur: 6,
    strength: 2,
    throwable: true,
    hit: ["KLONK!", "TIMBER!", "THUNK!", "*birch noise*"],
    breakText: "The log splits along the grain. Perfect kindling, at least.",
    snd: "thump",
    pitch: 0.8,
    heat: 5,
    blood: 1.1,
  },
  cone: {
    name: "Traffic cone",
    a: "a traffic cone",
    dmg: 0.7,
    reach: 1.9,
    speed: 0.8,
    push: 1.5,
    dur: 15,
    strength: 1,
    throwable: false,
    hit: ["BWOMP!", "CONED!", "ROADWORKS!", "*hollow plastic*"],
    breakText: "The cone splits down the side. It is now a hat. You do not wear it.",
    snd: "thump",
    pitch: 1.5,
    heat: 2,
    blood: 0.2,
  },
  auger: {
    name: "Ice auger",
    a: "an ice-fishing auger",
    dmg: 3.4,
    reach: 2.3,
    speed: 1.9,
    push: 4,
    dur: 8,
    strength: 3,
    throwable: false,
    hit: ["KRRRANG!", "DRILLED!", "*auger noise*", "THE ICEMAN COMETH!"],
    breakText: "The auger blade bends into a corkscrew. Wine, anyone?",
    snd: "clunk",
    pitch: 0.6,
    heat: 10,
    blood: 1.6,
  },
  mug: {
    name: "Tin mug",
    a: "a dented tin mug",
    dmg: 1,
    reach: 1.5,
    speed: 0.8,
    push: 1.2,
    dur: 1,
    strength: 1,
    throwable: true,
    throwOnly: true,
    hit: ["TONK!", "PING!", "*tin clang*", "PELTI!"],
    snd: "clack",
    pitch: 1.8,
    heat: 3,
    blood: 0.4,
  },
  ice: {
    name: "Ice chunk",
    a: "a chunk of lake ice",
    dmg: 1.2,
    reach: 1.5,
    speed: 0.8,
    push: 1.4,
    dur: 1,
    strength: 1,
    throwable: true,
    throwOnly: true,
    hit: ["KRSSH!", "BRAIN FREEZE!", "CRACK!", "*ice shatters*"],
    snd: "glass",
    pitch: 1.6,
    heat: 3,
    blood: 0.5,
  },
  slingshot: {
    // dur = pebbles left (src/loot/index.ts fires them; a swing is only the fallback indoors)
    name: "Slingshot",
    a: "a slingshot",
    dmg: 0.5,
    reach: 1.5,
    speed: 0.8,
    push: 0.6,
    dur: 15,
    strength: 1,
    throwable: false,
    hit: ["*twang*", "*wooden tap*"],
    breakText: "Out of pebbles. You fling the slingshot into a snowdrift in disgust.",
    snd: "clack",
    pitch: 1.4,
    heat: 2,
    blood: 0.3,
  },
  pebble: {
    name: "Pebble",
    a: "a pebble",
    dmg: 1,
    reach: 1.5,
    speed: 0.8,
    push: 1.1,
    dur: 1,
    strength: 1,
    throwable: true,
    throwOnly: true,
    hit: ["PTANG!", "OW!", "*tick*", "BULLSEYE!"],
    snd: "clack",
    pitch: 2,
    heat: 3,
    blood: 0.4,
  },
};

/** throw physics (src/player/throwProps.ts THROW) */
export const LOOT_THROW: Record<LootWeaponId, ThrowDef> = {
  hockey: { mass: 0.6, vmin: 8, vmax: 17, drag: 0.01, bounce: 0.3, mu: 0.4, big: false, elev: 0.3, spin: 6, charge: 0.7, snd: "wood" },
  pan: { mass: 1.4, vmin: 7, vmax: 14, drag: 0.02, bounce: 0.3, mu: 0.5, big: false, elev: 0.34, spin: 8, charge: 0.7, snd: "metal" },
  pike: { mass: 2.2, vmin: 7, vmax: 14, drag: 0.014, bounce: 0.15, mu: 0.6, big: false, elev: 0.34, spin: 7, charge: 0.7, snd: "soft" },
  log: { mass: 2.5, vmin: 6, vmax: 13, drag: 0.02, bounce: 0.2, mu: 0.6, big: false, elev: 0.36, spin: 7, charge: 0.8, snd: "wood" },
  cone: { mass: 0.9, vmin: 6, vmax: 12, drag: 0.05, bounce: 0.5, mu: 0.6, big: false, elev: 0.36, spin: 8, charge: 0.6, snd: "plastic" },
  auger: { mass: 6, vmin: 4, vmax: 8.5, drag: 0.025, bounce: 0.25, mu: 0.5, big: true, elev: 0.42, spin: 4, charge: 1, snd: "metal" },
  mug: { mass: 0.25, vmin: 10, vmax: 20, drag: 0.012, bounce: 0.4, mu: 0.4, big: false, elev: 0.28, spin: 12, charge: 0.55, snd: "can" },
  ice: { mass: 0.6, vmin: 9, vmax: 18, drag: 0.01, bounce: 0.1, mu: 0.3, big: false, elev: 0.28, spin: 6, charge: 0.6, breaks: "snow", snd: "glass" },
  slingshot: { mass: 0.2, vmin: 8, vmax: 15, drag: 0.02, bounce: 0.3, mu: 0.5, big: false, elev: 0.3, spin: 8, charge: 0.6, snd: "wood" },
  pebble: { mass: 0.05, vmin: 20, vmax: 29, drag: 0.004, bounce: 0.3, mu: 0.4, big: false, elev: 0.12, spin: 4, charge: 0.4, snd: "can" },
};
/** launch speed (m/s) for the simple throw (src/player/throwArc.ts throwSpeed) */
export const LOOT_THROW_SPEED: Partial<Record<LootWeaponId, number>> = { pebble: 29, mug: 16, ice: 15, log: 12 }; // (loot) pebble under the throw relay's 30 m/s cap (protocol.ts THROWN_SPEED_CM)
export const LOOT_THROW_DRAG: Partial<Record<LootWeaponId, number>> = { pebble: 0.003, mug: 0.011, ice: 0.01, log: 0.02 };

// ---------------------------------------------------------------- pocket things

export const POCKET_IDS = ["thermos", "sausage", "pulla", "headlamp", "binoculars", "firecrackers", "wallet", "skipass", "warmers", "sled"] as const;
export type PocketId = (typeof POCKET_IDS)[number];
export const isPocketId = (v: unknown): v is PocketId => typeof v === "string" && (POCKET_IDS as readonly string[]).includes(v);
/** how many small things fit in your pockets (each shows as an equipment-wheel slot) */
export const POCKET_MAX = 2;

export interface PocketDef {
  name: string;
  a: string;
  icon: string;
  /** uses (cups, packs…); 0 = not used up (a tool) */
  uses: number;
  /** wheel sub-line verb */
  verb: string;
  /** the pick-up line */
  found: string;
}

export const POCKET: Record<PocketId, PocketDef> = {
  thermos: { name: "Thermos", a: "a thermos of coffee", icon: "☕", uses: 2, verb: "a hot cup", found: "Someone's thermos, still warm. Finders, drinkers." },
  sausage: {
    name: "Grilled makkara",
    a: "a grilled makkara",
    icon: "🌭",
    uses: 1,
    verb: "eat it",
    found: "A makkara, grilled to a crisp and abandoned by the fire. Its loss.",
  },
  pulla: { name: "Pulla", a: "a cardamom pulla", icon: "🥐", uses: 1, verb: "eat it", found: "A cardamom bun in a paper bag. Only slightly sat on." },
  headlamp: { name: "Headlamp", a: "a headlamp", icon: "🔦", uses: 0, verb: "on / off", found: "A headlamp. Polar night just got a lot less polar." },
  binoculars: {
    name: "Binoculars",
    a: "a pair of binoculars",
    icon: "🔭",
    uses: 0,
    verb: "look through them",
    found: "Binoculars. For birdwatching. Definitely birdwatching.",
  },
  firecrackers: {
    name: "Firecrackers",
    a: "a string of firecrackers",
    icon: "🧨",
    uses: 3,
    verb: "light one",
    found: "Leftover New Year firecrackers. Technically illegal in December. Technically.",
  },
  wallet: {
    name: "Lost wallet",
    a: "a lost wallet",
    icon: "👛",
    uses: 1,
    verb: "keep the cash",
    found: "A wallet in the snow. There's an ID card inside. Its owner must be around somewhere…",
  },
  skipass: {
    name: "Lost ski pass",
    a: "a lost ski pass",
    icon: "🎫",
    uses: 1,
    verb: "use it",
    found: "A day pass, dropped in the snow. The photo looks nothing like you. Close enough.",
  },
  warmers: {
    name: "Hand warmers",
    a: "a pack of hand warmers",
    icon: "🧤",
    uses: 2,
    verb: "crack one",
    found: "Hand warmers. For when Lapland reminds you who's in charge.",
  },
  sled: {
    name: "Plastic sled",
    a: "a plastic sled",
    icon: "🛷",
    uses: 0,
    verb: "slide on it",
    found: "A kid's plastic sled. Slung over your back. Nobody needs to know.",
  },
};

/** who loses wallets (the owner you can return it to: an NPC with this role) */
export const WALLET_OWNERS: readonly { role: string; label: string; name: string }[] = [
  { role: "instructor", label: "ski instructor", name: "Marjatta" },
  { role: "tourist", label: "tourist", name: "Dieter" },
  { role: "local", label: "local", name: "Pentti" },
  { role: "skier", label: "skier", name: "Aino" },
  { role: "liftop", label: "lift attendant", name: "Jussi" },
  { role: "partier", label: "party animal", name: "Jani" },
];

// ---------------------------------------------------------------- what turns up where

/** everything a loot spot can hold: a weapon (crime.weapon), a pocket thing, a bufo card pack, a flare pistol + 1 flare */
export type LootKind = LootWeaponId | "pole" | "shovel" | PocketId | "cards" | "flare";

export type SpotCat = "fire" | "cabin" | "bar" | "lift" | "top" | "ice" | "road" | "rental" | "roof" | "forest" | "door";

/** per category: chance a spot is stocked on a given day, and what it holds (weights) */
export const CAT: Record<SpotCat, { p: number; items: [LootKind, number][] }> = {
  fire: {
    p: 0.65,
    items: [
      ["log", 5],
      ["sausage", 4],
      ["mug", 3],
      ["thermos", 2],
      ["pulla", 2],
      ["warmers", 1],
    ],
  },
  cabin: {
    p: 0.55,
    items: [
      ["log", 5],
      ["pan", 3],
      ["thermos", 1],
      ["warmers", 1],
      ["headlamp", 1],
      ["mug", 1],
      ["firecrackers", 1],
    ],
  },
  bar: {
    p: 0.6,
    items: [
      ["mug", 2],
      ["firecrackers", 2],
      ["wallet", 2],
      ["hockey", 2],
      ["pulla", 1],
      ["cone", 1],
      ["ice", 1],
    ],
  },
  lift: {
    p: 0.55,
    items: [
      ["pole", 3],
      ["skipass", 2],
      ["warmers", 2],
      ["thermos", 2],
      ["headlamp", 1],
      ["hockey", 1],
      ["wallet", 1],
    ],
  },
  top: {
    p: 0.5,
    items: [
      ["binoculars", 3],
      ["thermos", 2],
      ["warmers", 1],
      ["flare", 1],
      ["headlamp", 1],
    ],
  },
  ice: {
    p: 0.7,
    items: [
      ["pike", 4],
      ["ice", 4],
      ["auger", 2],
      ["mug", 1],
      ["thermos", 1],
    ],
  },
  road: {
    p: 0.5,
    items: [
      ["cone", 6],
      ["ice", 2],
      ["wallet", 1],
      ["shovel", 1],
    ],
  },
  rental: {
    p: 0.7,
    items: [
      ["pole", 2],
      ["hockey", 2],
      ["sled", 2],
      ["headlamp", 1],
      ["skipass", 1],
      ["warmers", 1],
    ],
  },
  roof: {
    p: 0.55,
    items: [
      ["cards", 2],
      ["firecrackers", 2],
      ["binoculars", 1],
      ["slingshot", 1],
      ["wallet", 1],
    ],
  },
  forest: {
    p: 0.55,
    items: [
      ["log", 3],
      ["thermos", 2],
      ["cards", 1],
      ["slingshot", 1],
      ["headlamp", 1],
      ["binoculars", 1],
    ],
  },
  door: {
    p: 0.5,
    items: [
      ["pulla", 2],
      ["sled", 2],
      ["hockey", 1],
      ["firecrackers", 1],
      ["thermos", 1],
    ],
  },
};

/** Display name / article for any loot kind ("a frozen pike"). */
export function lootName(k: LootKind, weapons: Record<WeaponId, WeaponDef>): { name: string; a: string } {
  if (k === "cards") return { name: "Bufo card pack", a: "a sealed bufo card pack" };
  if (k === "flare") return { name: "Flare pistol", a: "an orange flare pistol (one flare)" };
  if (k in POCKET) return POCKET[k as PocketId];
  const w = weapons[k as WeaponId];
  return { name: w.name, a: w.a };
}
