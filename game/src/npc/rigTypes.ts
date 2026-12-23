import type * as THREE from "three";
import type { Cast } from "./body/cast";

export interface Look {
  jacket: THREE.Color;
  pants: THREE.Color;
  hat: THREE.Color;
  glove: THREE.Color;
  boot: THREE.Color;
  scarf: THREE.Color;
  skin: THREE.Color;
  gear: THREE.Color;
  hatType: 0 | 1 | 2;
  scale: number;
  bulk: number;
  accent?: THREE.Color;
  hair?: THREE.Color;
  feat?: number;
  mouth?: number;
  stoop?: number;
  limb?: number;
  seed?: number;
  bare?: boolean;
  hatless?: boolean;
  /** Drawn with the Blender-made racer, for the comparison only. */
  pictured?: boolean;
  knit?: boolean;
  cast?: Cast;
  /** Drawn instead on this screen only, by an art style; never sent to other players. */
  drawnAs?: Look;
}

export const FEAT = {
  TWO_TONE: 1 << 0,
  BEARD: 1 << 1,
  MUSTACHE: 1 << 2,
  BRAIDS: 1 << 3,
  PONYTAIL: 1 << 4,
  HAIR: 1 << 5,
  SMILE: 1 << 6,
  MOUTH_O: 1 << 7,
  FLAT: 1 << 8,
  GOGGLES_UP: 1 << 9,
  POCKETS: 1 << 10,
  REFLECT: 1 << 11,
  FUR_TRIM: 1 << 12,
  BACKPACK: 1 << 13,
  PASS: 1 << 14,
  MITTEN: 1 << 15,
  GAITER: 1 << 16,
  BUCKLES: 1 << 17,
  STICKERS: 1 << 18,
  CAN: 1 << 19,
  STRIPE: 1 << 20,
  CARGO: 1 << 21,
  GLOVE: 1 << 22,
  LACES: 1 << 23,
  GLASS: 1 << 24,
  /** hot-rod flame decals; local-only, set from the look (the wire feat holds 24 bits) and carried to the shader in the fraction of iParams.w */
  FLAMES: 1 << 25,
  GEAR_FLAMES: 1 << 26,
} as const;
