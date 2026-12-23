import * as THREE from "three";

/** Goods in the hands, as codes of `HandPose.held`: kept far from the wire's vessel codes, which grow from the bottom. */
export const LOAD = { pizzas: 101, groceries: 102, groceriesLeft: 103, skiBag: 104 } as const;
/** The tools of an activity, drawn like the goods. */
export const TOOL = { auger: 105, molkkyStick: 106, fishingRod: 107 } as const;
export type Load = "pizzas" | "groceries" | "skiBag";

export interface LoadPiece {
  size: readonly [number, number, number];
  at: readonly [number, number, number];
  turn: number;
  col: THREE.Color;
  /** hanging upright from the hand, in front of the chest or standing at the feet */
  on: "hand" | "chest" | "feet";
}
export interface LoadLook {
  both: boolean;
  pieces: readonly LoadPiece[];
}

const piece = (col: number, size: LoadPiece["size"], at: LoadPiece["at"], turn = 0, on: LoadPiece["on"] = "hand"): LoadPiece => ({
  size,
  at,
  turn,
  on,
  col: new THREE.Color(col),
});

const BUCKET = 0xc23a2a;

const BAG: LoadLook["pieces"] = [
  piece(0xe9e4d4, [0.14, 0.13, 0.012], [0, -0.05, 0]),
  piece(0xe9e4d4, [0.17, 0.32, 0.29], [0, -0.27, 0]),
  piece(0x2c5c8f, [0.176, 0.09, 0.296], [0, -0.26, 0]),
];

export const LOADS: Readonly<Record<number, LoadLook>> = {
  [LOAD.pizzas]: {
    both: false,
    pieces: [
      piece(0xd2ab72, [0.36, 0.042, 0.36], [0, 0, 0], 0.03, "chest"),
      piece(0xdbb880, [0.36, 0.042, 0.36], [0.012, 0.046, 0.008], -0.05, "chest"),
      piece(0xd2ab72, [0.36, 0.042, 0.36], [-0.008, 0.092, -0.004], 0.07, "chest"),
    ],
  },
  [LOAD.groceries]: { both: true, pieces: BAG },
  [LOAD.groceriesLeft]: { both: false, pieces: BAG },
  [LOAD.skiBag]: {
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
  [TOOL.auger]: {
    both: false,
    pieces: [
      piece(0xc8281e, [0.07, 0.04, 0.07], [0, -0.01, 0]),
      piece(0x9aa4ae, [0.026, 1.0, 0.026], [0, -0.53, 0], 0.6),
      piece(0x9aa4ae, [0.09, 0.22, 0.02], [0, -1.02, 0], 0.4),
      piece(0x9aa4ae, [0.09, 0.22, 0.02], [0, -1.02, 0], 1.97),
    ],
  },
  [TOOL.molkkyStick]: { both: false, pieces: [piece(0xd8b878, [0.24, 0.055, 0.055], [0, 0, 0])] },
  [TOOL.fishingRod]: {
    both: false,
    pieces: [
      piece(0xb08a5a, [0.032, 0.032, 0.13], [0, 0.02, 0]),
      piece(0xe8e8e0, [0.013, 0.013, 0.34], [0, 0.03, -0.23]),
      piece(BUCKET, [0.3, 0.42, 0.173], [0, 0.21, 0], 0, "feet"),
      piece(BUCKET, [0.3, 0.42, 0.173], [0, 0.21, 0], Math.PI / 3, "feet"),
      piece(BUCKET, [0.3, 0.42, 0.173], [0, 0.21, 0], -Math.PI / 3, "feet"),
    ],
  },
};

/** The chest-high goods: up and forward from the waist, in the torso's own frame. */
export const CHEST_LOAD = { y: 0.16, z: -0.37 } as const;
