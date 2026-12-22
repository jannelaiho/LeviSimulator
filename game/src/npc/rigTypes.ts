import type * as THREE from "three";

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
  knit?: boolean;
  gigging?: boolean;
}
