import * as THREE from "three";
import { FEAT, type Look } from "../rigTypes";

/** What a jacket and trousers are made of: the codes are read by body/shader.ts. */
export const CLOTH = { shell: 0, workwear: 1, onePiece: 2, quilted: 3, puffer: 4, anorak: 5 } as const;
/** Hats drawn beyond Look.hatType (0 bobble hat, 1 helmet, 2 fur hat). */
export const HAT = { none: 3, plain: 4, cap: 5, headband: 6, hood: 7 } as const;

/** Where idle hands go. */
export const STANCE = { loose: 0, pockets: 1, hips: 2, clasped: 3, crossed: 4, onePocket: 5 } as const;

/** A person's build, face, clothes and bearing. Sizes are fractions of the average; 0 is average. */
export interface Cast {
  /** Which entry of KINDS this is, sent with a shared villager so that everyone draws the same person. */
  kind: number;
  belly: number;
  hem: number;
  flare: number;
  headWide: number;
  headLong: number;
  jaw: number;
  nose: number;
  noseDrop: number;
  ears: number;
  lid: number;
  brow: number;
  age: number;
  mouth: number;
  stubble: number;
  goggleTan: number;
  dirt: number;
  glasses: number;
  scarf: number;
  cloth: number;
  hat: number;
  slump: number;
  leanBack: number;
  wide: number;
  stance: number;
  shuffle: number;
  /** The colours it was dressed in: a uniform or costume put on later replaces the clothes, not the face. */
  jacketTint: number;
  hatTint: number;
}

const AVERAGE: Cast = {
  kind: 0,
  belly: 0,
  hem: 1,
  flare: 0,
  headWide: 0,
  headLong: 0,
  jaw: 0,
  nose: 0.15,
  noseDrop: 0,
  ears: 0,
  lid: 0.3,
  brow: 0,
  age: 0.2,
  mouth: -0.1,
  stubble: 0,
  goggleTan: 0,
  dirt: 0,
  glasses: 0,
  scarf: 1,
  cloth: CLOTH.shell,
  hat: -1,
  slump: 0,
  leanBack: 0,
  wide: 0,
  stance: 0,
  shuffle: 0,
  jacketTint: -1,
  hatTint: -1,
};

interface Role extends Partial<Cast> {
  jackets: string[];
  pants?: string[];
  hats: string[];
  accents?: string[];
  hair?: string[];
  bulk?: number;
  limb?: number;
  scale?: number;
  stoop?: number;
  furHat?: boolean;
  on?: number;
  off?: number;
}

const GREY = ["#8f8d88", "#b9b6ae", "#d8d5cc", "#6b665f"];
export const ROLES = {
  liftMechanic: {
    belly: 1.1,
    hem: 0.74,
    headWide: 0.1,
    jaw: 0.4,
    nose: 0.7,
    noseDrop: 0.3,
    ears: 0.5,
    lid: 0.5,
    brow: 0.45,
    age: 0.8,
    mouth: -0.35,
    stubble: 0.8,
    dirt: 1,
    cloth: CLOTH.workwear,
    hat: HAT.plain,
    leanBack: 0.8,
    wide: 0.8,
    stance: STANCE.pockets,
    jackets: ["#1d2f4f", "#c4511a", "#20232a"],
    hats: ["#16181c", "#c4511a", "#3c4238"],
    hair: GREY,
    bulk: 1.16,
    limb: 1.1,
    on: FEAT.MUSTACHE | FEAT.REFLECT,
    off: FEAT.TWO_TONE | FEAT.STRIPE | FEAT.FUR_TRIM | FEAT.BACKPACK | FEAT.BEARD | FEAT.PASS,
  },
  pensioner: {
    belly: 0.35,
    hem: 2.5,
    flare: 0.7,
    headWide: 0.04,
    headLong: -0.08,
    jaw: 0.15,
    nose: 0.35,
    noseDrop: 0.8,
    ears: 0.7,
    lid: 0.35,
    brow: 0.15,
    age: 1,
    mouth: 0.15,
    glasses: 1,
    scarf: 1,
    cloth: CLOTH.quilted,
    hat: HAT.plain,
    slump: 1,
    shuffle: 0.8,
    stance: STANCE.clasped,
    jackets: ["#5e1f2c", "#4d5a45", "#5b4a63", "#8b8272"],
    pants: ["#26262a", "#4a4037"],
    hats: ["#d9d0bd", "#6d2f3a", "#7f8c8a"],
    hair: GREY,
    scale: 0.9,
    stoop: 0.22,
    limb: 0.92,
    off:
      FEAT.TWO_TONE |
      FEAT.STRIPE |
      FEAT.REFLECT |
      FEAT.BACKPACK |
      FEAT.POCKETS |
      FEAT.CARGO |
      FEAT.BEARD |
      FEAT.MUSTACHE |
      FEAT.PASS |
      FEAT.BRAIDS |
      FEAT.PONYTAIL,
  },
  oldRacer: {
    belly: 0.3,
    hem: 0.6,
    headLong: 0.1,
    headWide: -0.05,
    jaw: 0.35,
    nose: 0.5,
    noseDrop: 0.1,
    ears: 0.3,
    lid: 0.3,
    brow: 0.25,
    age: 0.75,
    mouth: 0.6,
    goggleTan: 1,
    cloth: CLOTH.onePiece,
    hat: HAT.headband,
    leanBack: 0.7,
    wide: 0.6,
    stance: STANCE.hips,
    jackets: ["#d8d4c6", "#1c2e6e", "#7a1840"],
    accents: ["#d61f69", "#e8c51c", "#12a0a0"],
    hats: ["#e8c51c", "#d61f69", "#ece8dc"],
    hair: ["#b9b6ae", "#8a7a5a", "#d8d5cc"],
    bulk: 1.0,
    on: FEAT.HAIR,
    off: FEAT.TWO_TONE | FEAT.STRIPE | FEAT.REFLECT | FEAT.FUR_TRIM | FEAT.POCKETS | FEAT.BACKPACK | FEAT.GOGGLES_UP | FEAT.BEARD,
  },
  teenager: {
    belly: -0.25,
    hem: 0.66,
    headWide: -0.09,
    headLong: 0.06,
    jaw: -0.35,
    nose: 0,
    noseDrop: -0.4,
    ears: 0.6,
    lid: 0.62,
    brow: -0.1,
    age: 0,
    mouth: -0.45,
    cloth: CLOTH.puffer,
    hat: HAT.hood,
    slump: 0.8,
    stance: STANCE.pockets,
    jackets: ["#17181b", "#8d9a80", "#b7a58c", "#3f4a6b"],
    pants: ["#8a8d92", "#1a1b1e", "#5c6f8a"],
    hats: ["#17181b"],
    hair: ["#c9a869", "#5a4030", "#1c1614"],
    bulk: 0.95,
    limb: 0.8,
    on: FEAT.HAIR | FEAT.LACES,
    off: FEAT.TWO_TONE | FEAT.STRIPE | FEAT.REFLECT | FEAT.FUR_TRIM | FEAT.BEARD | FEAT.MUSTACHE | FEAT.GAITER | FEAT.PASS | FEAT.BACKPACK,
  },
  tiredParent: {
    belly: 0.3,
    hem: 1.12,
    headLong: 0.08,
    jaw: 0.05,
    nose: 0.45,
    lid: 0.7,
    brow: -0.6,
    age: 0.5,
    mouth: -0.6,
    stubble: 0.5,
    hat: HAT.cap,
    slump: 0.6,
    stance: STANCE.onePocket,
    jackets: ["#6b7a80", "#7c3b2c", "#39423a", "#a39a86"],
    hats: ["#2a2f38", "#7c7463", "#8c2f28"],
    hair: ["#5a4030", "#8a6a45", "#2b2019"],
    pants: ["#26282e", "#3b4048", "#4a3d2f"],
    on: FEAT.HAIR | FEAT.POCKETS,
    off: FEAT.TWO_TONE | FEAT.STRIPE | FEAT.REFLECT | FEAT.BEARD,
  },
  sledGuide: {
    belly: 0.1,
    hem: 1.25,
    headWide: 0.06,
    jaw: 0.5,
    nose: 0.55,
    noseDrop: -0.1,
    lid: 0.75,
    brow: 0.3,
    age: 0.55,
    mouth: 0.25,
    dirt: 0.4,
    cloth: CLOTH.anorak,
    furHat: true,
    wide: 1,
    leanBack: 0.3,
    stance: STANCE.crossed,
    jackets: ["#3a4034", "#23262b", "#6a5a3c"],
    hats: ["#5b4636", "#2a2624"],
    pants: ["#1b1d20", "#2c2f2a"],
    bulk: 1.14,
    limb: 1.14,
    on: FEAT.BEARD | FEAT.MUSTACHE | FEAT.FUR_TRIM,
    off: FEAT.TWO_TONE | FEAT.STRIPE | FEAT.BACKPACK | FEAT.GAITER,
  },
  safariTourist: {
    belly: 0.35,
    hem: 1,
    nose: 0.2,
    lid: 0.12,
    brow: -0.3,
    age: 0.35,
    mouth: 0.5,
    cloth: CLOTH.workwear,
    hat: HAT.plain,
    wide: 1.2,
    scarf: 1,
    jackets: ["#1b2233", "#2a2b2e"],
    hats: ["#a8402c", "#d8d2c2", "#3d5a73", "#6c5a7c"],
    bulk: 1.24,
    limb: 1.3,
    off: FEAT.TWO_TONE | FEAT.STRIPE | FEAT.FUR_TRIM | FEAT.BACKPACK | FEAT.CARGO | FEAT.GAITER,
  },
  skiInstructor: {
    belly: -0.15,
    headLong: 0.07,
    jaw: 0.35,
    nose: 0.35,
    noseDrop: -0.2,
    lid: 0.5,
    brow: 0.15,
    age: 0.45,
    mouth: 0.35,
    goggleTan: 1,
    leanBack: 0.4,
    wide: 0.3,
    stance: STANCE.hips,
    hat: HAT.headband,
    jackets: ["#a31f24"],
    hats: ["#17181b", "#e6e2d6"],
    hair: ["#c9a869", "#6b4a2e", "#2b2019", "#8a7a5a"],
    pants: ["#17181b"],
    accents: ["#e6e2d6"],
    on: FEAT.HAIR | FEAT.PASS | FEAT.TWO_TONE | FEAT.POCKETS,
    off: FEAT.STRIPE | FEAT.REFLECT | FEAT.FUR_TRIM,
  },
  partyGoer: {
    belly: 0.05,
    hem: 0.68,
    headWide: -0.04,
    nose: 0.1,
    lid: 0.6,
    brow: -0.2,
    age: 0.3,
    mouth: -0.3,
    slump: 0.55,
    stance: STANCE.crossed,
    hat: HAT.none,
    jackets: ["#1d1a1c", "#7a2438", "#a98f6a", "#2c3b52"],
    hats: ["#17181b"],
    hair: ["#1c1614", "#8a3a22", "#c9a869", "#4a3426"],
    pants: ["#15161a", "#2f3a52"],
    limb: 0.86,
    on: FEAT.HAIR,
    off: FEAT.TWO_TONE | FEAT.STRIPE | FEAT.REFLECT | FEAT.FUR_TRIM | FEAT.BACKPACK | FEAT.GAITER | FEAT.PASS | FEAT.POCKETS | FEAT.CARGO,
  },
  dogWalker: {
    belly: 0.3,
    hem: 1.9,
    flare: 0.35,
    headWide: 0.06,
    jaw: 0.2,
    nose: 0.25,
    lid: 0.3,
    brow: 0.1,
    age: 0.65,
    mouth: 0.1,
    glasses: 1,
    cloth: CLOTH.puffer,
    hat: HAT.headband,
    stance: STANCE.onePocket,
    jackets: ["#7d6a86", "#2d4a4a", "#b08a4a", "#8a3f3a"],
    hats: ["#e0d8c6", "#4a4e57"],
    hair: ["#8f8d88", "#6b4a2e", "#7a3a1e"],
    pants: ["#1b1d22", "#33363d"],
    scale: 0.96,
    on: FEAT.HAIR,
    off: FEAT.TWO_TONE | FEAT.STRIPE | FEAT.REFLECT | FEAT.FUR_TRIM | FEAT.BEARD | FEAT.MUSTACHE | FEAT.PASS | FEAT.BACKPACK | FEAT.CARGO,
  },
  iceFisher: {
    belly: 0.7,
    hem: 1.55,
    headWide: 0.12,
    headLong: -0.05,
    jaw: 0.3,
    nose: 0.9,
    noseDrop: 0.4,
    ears: 0.2,
    lid: 0.45,
    brow: 0,
    age: 0.95,
    mouth: 0.2,
    stubble: 1,
    dirt: 0.6,
    cloth: CLOTH.anorak,
    furHat: true,
    slump: 0.4,
    shuffle: 0.4,
    stance: STANCE.clasped,
    jackets: ["#5a5f38", "#4c4338", "#2f4457"],
    hats: ["#6a5440", "#8b8272"],
    hair: GREY,
    pants: ["#24261f", "#2b2622"],
    bulk: 1.12,
    limb: 1.15,
    off: FEAT.TWO_TONE | FEAT.STRIPE | FEAT.REFLECT | FEAT.BACKPACK | FEAT.PASS | FEAT.GAITER | FEAT.CARGO,
  },
} satisfies Record<string, Role>;
export type RoleName = keyof typeof ROLES;

/** The place in this list goes over the network: append, never reorder. */
export const KINDS = [
  "none",
  "bobbleHat",
  "plainHat",
  "kid",
  "liftMechanic",
  "pensioner",
  "oldRacer",
  "teenager",
  "tiredParent",
  "sledGuide",
  "safariTourist",
  "skiInstructor",
  "partyGoer",
  "dogWalker",
  "iceFisher",
] as const satisfies readonly (RoleName | "none" | "bobbleHat" | "plainHat" | "kid")[];
const CASTABLE: Partial<Record<string, readonly RoleName[]>> = {
  ski: ["oldRacer", "tiredParent", "teenager", "skiInstructor"],
  street: ["pensioner", "teenager", "tiredParent", "oldRacer", "safariTourist", "partyGoer", "dogWalker", "safariTourist"],
  local: ["liftMechanic", "sledGuide", "pensioner", "iceFisher", "dogWalker"],
};
const KID: Partial<Cast> = { age: 0, lid: 0.05, nose: -0.15, ears: 0.3, jaw: -0.3, headWide: 0.05 };

const hash = (seed: number, k: number): number => {
  const v = Math.sin(seed * 917.3 + k * 78.233) * 43758.5453;
  return v - Math.floor(v);
};
/** The seed as it arrives over the network, so that both ends work from the same number. */
const seedOf = (look: Look): number => Math.round((look.seed ?? 0.37) * 65535) / 65535;

const LOOSE = ["belly", "headWide", "headLong", "jaw", "nose", "noseDrop", "ears", "lid", "brow", "age", "mouth"] as const;
function newCast(kind: number, look: Look): Cast {
  const name = KINDS[kind] ?? "none";
  const role: Role | null = name in ROLES ? ROLES[name as RoleName] : null;
  const c: Cast = { ...AVERAGE, kind };
  if (name === "kid") Object.assign(c, KID);
  if (name === "plainHat") c.hat = HAT.plain;
  if (role) {
    c.scarf = 0;
    for (const k of Object.keys(AVERAGE) as (keyof Cast)[]) if (role[k] !== undefined) c[k] = role[k];
  }
  const spread = role ? 0.55 : name === "none" ? 0.7 : 1;
  const seed = seedOf(look);
  LOOSE.forEach((k, i) => {
    c[k] += (hash(seed, 20 + i) - 0.5) * spread * (k.startsWith("head") ? 0.22 : k === "lid" || k === "age" ? 0.35 : 0.9);
  });
  c.lid = Math.min(0.85, Math.max(0.05, c.lid));
  c.age = Math.min(1, Math.max(0, c.age));
  if ((look.feat ?? 0) & (FEAT.BRAIDS | FEAT.PONYTAIL)) c.stubble = 0;
  return c;
}

const tint = (c: THREE.Color): number => c.r + c.g * 2 + c.b * 4;
export const ownJacket = (c: Cast, look: Look): boolean => Math.abs(c.jacketTint - tint(look.jacket)) < 1e-6;
export const ownHat = (c: Cast, look: Look): boolean => c.hat >= 0 && look.hatType === 0 && Math.abs(c.hatTint - tint(look.hat)) < 1e-6;
function dress(look: Look, kind: number): Look {
  const cast = newCast(kind, look);
  cast.jacketTint = tint(look.jacket);
  cast.hatTint = tint(look.hat);
  return { ...look, cast };
}

/** The same look with some of the person changed, in the clothes it wears now. */
export const recast = (look: Look, changes: Partial<Cast>): Look => ({
  ...look,
  cast: { ...castOf(look), ...changes, jacketTint: tint(look.jacket), hatTint: tint(look.hat) },
});

/** Turns a rolled look into somebody: colours, clothes, build, face and bearing that belong together. */
export function castLook(look: Look, outfit: string, name?: RoleName): Look {
  const seed = seedOf(look);
  const roles = CASTABLE[outfit];
  if (!name && !roles) return outfit === "kid" ? dress(look, KINDS.indexOf("kid")) : look;
  if (!name && hash(seed, 1) < 0.35) return dress(look, KINDS.indexOf(hash(seed, 2) < 0.5 ? "plainHat" : "bobbleHat"));
  const chosen = name ?? roles![Math.floor(hash(seed, 3) * roles!.length)];
  const role: Role = ROLES[chosen];
  const pick = (from: string[], k: number) => new THREE.Color(from[Math.floor(hash(seed, k) * from.length)]);
  const feat = ((look.feat ?? 0) | (role.on ?? 0)) & ~(role.off ?? 0);
  const longHair = (feat & (FEAT.BRAIDS | FEAT.PONYTAIL)) !== 0;
  const helmet = look.hatType === 1 && !name;
  const jacket = pick(role.jackets, 4);
  const suit = role.cloth === CLOTH.workwear || role.cloth === CLOTH.onePiece;
  return dress(
    {
      ...look,
      jacket,
      pants: suit ? jacket.clone() : role.pants ? pick(role.pants, 5) : look.pants,
      hat: helmet ? look.hat : role.hat === HAT.hood ? jacket.clone() : pick(role.hats, 6),
      hatType: helmet ? 1 : role.furHat ? 2 : 0,
      accent: role.accents ? pick(role.accents, 7) : look.accent,
      hair: role.hair ? pick(role.hair, 8) : look.hair,
      bulk: role.bulk ?? look.bulk,
      limb: role.limb ?? look.limb,
      scale: look.scale * (role.scale ?? 1),
      stoop: role.stoop ?? 0,
      feat: longHair ? feat & ~(FEAT.BEARD | FEAT.MUSTACHE) : feat,
    },
    KINDS.indexOf(chosen),
  );
}

/** Seven bits for the network: the kind of person, and whether they still wear their own jacket and hat. */
export function castToBits(look: Look): number {
  const c = look.cast;
  return c ? c.kind | (ownJacket(c, look) ? 32 : 0) | (ownHat(c, look) ? 64 : 0) : 0;
}
export function castFromBits(look: Look, bits: number): Cast | undefined {
  const kind = bits & 31;
  if (kind === 0 || kind >= KINDS.length) return undefined;
  const c = newCast(kind, look);
  if (bits & 32) c.jacketTint = tint(look.jacket);
  if (bits & 64) c.hatTint = tint(look.hat);
  return c;
}

const own = new WeakMap<Look, Cast>();
/** Someone who was not cast, such as a player, still has a face of their own from their seed. */
export function castOf(look: Look): Cast {
  if (look.cast) return look.cast;
  let c = own.get(look);
  if (!c) own.set(look, (c = newCast(0, look)));
  return c;
}
