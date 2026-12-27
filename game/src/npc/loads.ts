import * as THREE from "three";

/** Goods in the hands, as codes of `HandPose.held`: kept far from the wire's vessel codes, which grow from the bottom. */
export const LOAD = { pizzas: 101, groceries: 102, groceriesLeft: 103, skiBag: 104 } as const;
/** The tools of an activity, drawn like the goods. */
export const TOOL = { auger: 105, molkkyStick: 106, fishingRod: 107, fishnet: 108, mallet: 109, axe: 110 } as const;
export type Load = "pizzas" | "groceries" | "skiBag";

export interface LoadPiece {
  size: readonly [number, number, number];
  at: readonly [number, number, number];
  turn: number;
  col: THREE.Color;
  /** hanging upright from the hand, in front of the chest, standing at the feet, upright under the left palm and turned to the right hand, or up the line from the left palm through the right one, from there */
  on: "hand" | "chest" | "feet" | "brace" | "palms";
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

/** An ice drill's crank, a bend in the shaft: metres from the shaft to the grip, and from the pad down to the bend's top, the grip and the bend's foot. The gap beside the shaft lets the forearm through. */
export const BRACE = { r: 0.17, top: 0.12, grip: 0.31, foot: 0.42 } as const;
const STEEL = 0x9aa4ae;
const RED = 0xc8281e;
const brace = (col: number, size: LoadPiece["size"], at: LoadPiece["at"], turn = 0): LoadPiece => piece(col, size, at, turn, "brace");

/** metres along the handle from the right hand to the axe's head */
export const AXE_HEAD = 0.36;

const BUCKET = 0xc23a2a;
const MESH = 0x52736a;
const FLOAT = 0xc8452f;

const BAG: LoadLook["pieces"] = [
  piece(0xe9e4d4, [0.14, 0.13, 0.012], [0, -0.05, 0]),
  piece(0xe9e4d4, [0.17, 0.32, 0.29], [0, -0.27, 0]),
  piece(0x2c5c8f, [0.176, 0.09, 0.296], [0, -0.26, 0]),
];

/** gathered in the hand, spreading into open mesh on its way down to the water */
const NET: LoadLook["pieces"] = [
  piece(MESH, [0.03, 0.13, 0.03], [0, -0.02, 0], 0.4),
  piece(MESH, [0.055, 0.09, 0.035], [0, -0.12, 0], 0.4),
  ...[-0.075, -0.025, 0.025, 0.075].map((x) => piece(MESH, [0.009, 0.95, 0.009], [x, -0.63, 0])),
  ...Array.from({ length: 11 }, (_, i) => piece(MESH, [0.16, 0.009, 0.009], [0, -0.18 - i * 0.075, 0])),
  piece(FLOAT, [0.05, 0.075, 0.05], [0.08, -0.24, 0], 0.5),
  piece(FLOAT, [0.05, 0.075, 0.05], [0.08, -0.54, 0], 0.2),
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
      brace(RED, [0.07, 0.04, 0.07], [0, -0.03, 0]),
      brace(STEEL, [0.026, BRACE.top, 0.026], [0, -BRACE.top / 2, 0]),
      brace(STEEL, [0.026, 0.026, BRACE.r + 0.026], [0, -BRACE.top, BRACE.r / 2]),
      brace(RED, [0.036, BRACE.foot - BRACE.top, 0.036], [0, -(BRACE.top + BRACE.foot) / 2, BRACE.r]),
      brace(STEEL, [0.026, 0.026, BRACE.r + 0.026], [0, -BRACE.foot, BRACE.r / 2]),
      brace(STEEL, [0.026, 1.05 - BRACE.foot, 0.026], [0, -(1.05 + BRACE.foot) / 2, 0]),
      brace(STEEL, [0.09, 0.22, 0.02], [0, -1.04, 0], 0.4),
      brace(STEEL, [0.09, 0.22, 0.02], [0, -1.04, 0], 1.97),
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
  [TOOL.fishnet]: { both: true, pieces: NET },
  [TOOL.mallet]: {
    both: false,
    pieces: [
      piece(0xc79a5c, [0.032, 0.4, 0.032], [0, 0.13, 0]),
      piece(0x24262a, [0.085, 0.09, 0.17], [0, 0.34, 0]),
      piece(0xd9822b, [0.09, 0.095, 0.03], [0, 0.34, 0]),
    ],
  },
  [TOOL.axe]: {
    both: false,
    pieces: [
      piece(0xb98d5c, [0.032, 0.72, 0.032], [0, AXE_HEAD - 0.25, 0], 0, "palms"),
      piece(0x4b4f55, [0.036, 0.11, 0.17], [0, AXE_HEAD, -0.04], 0, "palms"),
      piece(0xb7bec6, [0.014, 0.15, 0.04], [0, AXE_HEAD, -0.135], 0, "palms"),
    ],
  },
};

/** The chest-high goods: up and forward from the waist, in the torso's own frame. */
export const CHEST_LOAD = { y: 0.16, z: -0.37 } as const;
