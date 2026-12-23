import * as THREE from "three";

/** Goods in the hands, as codes of `HandPose.held`: kept far from the wire's vessel codes, which grow from the bottom. */
export const LOAD = { pizzas: 101, groceries: 102, groceriesLeft: 103, skiBag: 104 } as const;
export type Load = "pizzas" | "groceries" | "skiBag";

export interface LoadPiece {
  size: readonly [number, number, number];
  at: readonly [number, number, number];
  turn: number;
  col: THREE.Color;
}
export interface LoadLook {
  /** true: in front of the chest, false: hanging from the hand */
  chest: boolean;
  both: boolean;
  pieces: readonly LoadPiece[];
}

const piece = (col: number, size: LoadPiece["size"], at: LoadPiece["at"], turn = 0): LoadPiece => ({ size, at, turn, col: new THREE.Color(col) });

const BAG: LoadLook["pieces"] = [
  piece(0xe9e4d4, [0.14, 0.13, 0.012], [0, -0.05, 0]),
  piece(0xe9e4d4, [0.17, 0.32, 0.29], [0, -0.27, 0]),
  piece(0x2c5c8f, [0.176, 0.09, 0.296], [0, -0.26, 0]),
];

export const LOADS: Readonly<Record<number, LoadLook>> = {
  [LOAD.pizzas]: {
    chest: true,
    both: false,
    pieces: [
      piece(0xd2ab72, [0.36, 0.042, 0.36], [0, 0, 0], 0.03),
      piece(0xdbb880, [0.36, 0.042, 0.36], [0.012, 0.046, 0.008], -0.05),
      piece(0xd2ab72, [0.36, 0.042, 0.36], [-0.008, 0.092, -0.004], 0.07),
    ],
  },
  [LOAD.groceries]: { chest: false, both: true, pieces: BAG },
  [LOAD.groceriesLeft]: { chest: false, both: false, pieces: BAG },
  [LOAD.skiBag]: {
    chest: false,
    both: false,
    pieces: [
      piece(0x1d1f24, [0.03, 0.1, 0.24], [0, -0.03, 0]),
      piece(0x2b3a4f, [0.15, 0.2, 1.16], [0, -0.17, -0.02]),
      piece(0x2b3a4f, [0.12, 0.13, 0.26], [0, -0.19, -0.73]),
      piece(0x2b3a4f, [0.13, 0.16, 0.2], [0, -0.18, 0.66]),
      piece(0xb5472e, [0.156, 0.206, 0.09], [0, -0.17, -0.5]),
      piece(0xb5472e, [0.156, 0.206, 0.09], [0, -0.17, 0.4]),
    ],
  },
};

/** The chest-high goods: up and forward from the waist, in the torso's own frame. */
export const CHEST_LOAD = { y: 0.16, z: -0.37 } as const;
