export const GUN_IDS = ["rifle", "shotgun", "flaregun", "pistol"] as const;
export type GunId = (typeof GUN_IDS)[number];

export interface WeaponDef {
  name: string;
  a: string;
  dmg: number;
  reach: number;
  speed: number;
  push: number;
  dur: number;
  strength: number;
  throwable: boolean;
  throwOnly?: boolean;
  hit: string[];
  breakText?: string;
  snd: string;
  pitch: number;
  heat: number;
  blood: number;
}
