import * as THREE from "three";
import { FEAT, type Look } from "../rigTypes";

/** What a jacket and trousers are made of: the codes are read by body/shader.ts. */
export const CLOTH = { shell: 0, workwear: 1, onePiece: 2, quilted: 3, puffer: 4, anorak: 5 } as const;
/** Hats drawn beyond Look.hatType (0 bobble hat, 1 helmet, 2 fur hat, 3 none). */
export const HAT = { plain: 4, cap: 5, headband: 6, hood: 7 } as const;

/** Where idle hands go. */
export const STANCE = { loose: 0, pockets: 1, hips: 2, clasped: 3, crossed: 4, onePocket: 5 } as const;

/** A person's build, face, clothes and bearing. Sizes are fractions of the average; 0 is average. */
export interface Cast {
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
    hat: -1,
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
} satisfies Record<string, Role>;
export type RoleName = keyof typeof ROLES;

const BY_OUTFIT: Record<string, RoleName[]> = {
  ski: ["oldRacer", "tiredParent", "teenager"],
  street: ["pensioner", "teenager", "tiredParent", "oldRacer"],
  local: ["liftMechanic", "sledGuide", "pensioner", "sledGuide"],
};

const hash = (seed: number, k: number): number => {
  const v = Math.sin(seed * 917.3 + k * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

const LOOSE = ["belly", "headWide", "headLong", "jaw", "nose", "noseDrop", "ears", "lid", "brow", "age", "mouth"] as const;
function individual(c: Cast, seed: number, spread: number): Cast {
  LOOSE.forEach((k, i) => {
    c[k] += (hash(seed, 20 + i) - 0.5) * spread * (k.startsWith("head") ? 0.22 : k === "lid" || k === "age" ? 0.35 : 0.9);
  });
  c.lid = Math.min(0.85, Math.max(0.1, c.lid));
  c.age = Math.min(1, Math.max(0, c.age));
  return c;
}

const tint = (c: THREE.Color): number => c.r + c.g * 2 + c.b * 4;
export const ownJacket = (c: Cast, look: Look): boolean => Math.abs(c.jacketTint - tint(look.jacket)) < 1e-6;
export const ownHat = (c: Cast, look: Look): boolean => c.hat >= 0 && look.hatType === 0 && Math.abs(c.hatTint - tint(look.hat)) < 1e-6;
function dress(look: Look): Look {
  look.cast!.jacketTint = tint(look.jacket);
  look.cast!.hatTint = tint(look.hat);
  return look;
}

/** Turns a rolled look into somebody: colours, clothes, build, face and bearing that belong together. */
export function castLook(look: Look, outfit: string, name?: RoleName): Look {
  const seed = look.seed ?? 0.37;
  const roles = BY_OUTFIT[outfit];
  if (outfit === "kid")
    return dress({ ...look, cast: individual({ ...AVERAGE, age: 0, lid: 0.05, nose: -0.15, ears: 0.3, jaw: -0.3, headWide: 0.05 }, seed, 0.6) });
  if (!name && !roles) return look;
  const plain = !name && hash(seed, 1) < 0.35;
  if (plain) return dress({ ...look, cast: individual({ ...AVERAGE, hat: hash(seed, 2) < 0.5 && look.hatType === 0 ? HAT.plain : -1 }, seed, 1) });
  const role: Role = ROLES[name ?? roles[Math.floor(hash(seed, 3) * roles.length)]];
  const pick = (from: string[], k: number) => new THREE.Color(from[Math.floor(hash(seed, k) * from.length)]);
  const cast = { ...AVERAGE, scarf: 0 };
  for (const k of Object.keys(AVERAGE) as (keyof Cast)[]) if (role[k] !== undefined) cast[k] = role[k];
  const feat = ((look.feat ?? 0) | (role.on ?? 0)) & ~(role.off ?? 0);
  const longHair = (feat & (FEAT.BRAIDS | FEAT.PONYTAIL)) !== 0;
  if (longHair) cast.stubble = 0;
  const helmet = look.hatType === 1 && !name;
  if (helmet) cast.hat = -1;
  const jacket = pick(role.jackets, 4);
  const suit = cast.cloth === CLOTH.workwear || cast.cloth === CLOTH.onePiece;
  return dress({
    ...look,
    cast: individual(cast, seed, 0.55),
    jacket,
    pants: suit ? jacket : role.pants ? pick(role.pants, 5) : look.pants,
    hat: helmet ? look.hat : cast.hat === HAT.hood ? jacket : pick(role.hats, 6),
    hatType: helmet ? 1 : role === ROLES.sledGuide ? 2 : 0,
    accent: role.accents ? pick(role.accents, 7) : look.accent,
    hair: role.hair ? pick(role.hair, 8) : look.hair,
    bulk: role.bulk ?? look.bulk,
    limb: role.limb ?? look.limb,
    scale: look.scale * (role.scale ?? 1),
    stoop: role.stoop ?? 0,
    feat: longHair ? feat & ~(FEAT.BEARD | FEAT.MUSTACHE) : feat,
  });
}

const own = new WeakMap<Look, Cast>();
/** Someone who was not cast, such as a player, still has a face of their own from their seed. */
export function castOf(look: Look): Cast {
  if (look.cast) return look.cast;
  let c = own.get(look);
  if (!c) own.set(look, (c = individual({ ...AVERAGE }, look.seed ?? 0.37, 0.7)));
  return c;
}
