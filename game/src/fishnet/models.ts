import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import { GeoBag, type MatClass } from "../interiors/geo";
import { drawLump, lumpLow } from "../newyeartin/lump";
import { seedOfToken } from "../newyeartin/kept";
import { type FindId, isFind } from "./finds";
import type { NetPlace } from "./place";

type Draw = (b: GeoBag) => void;

const PLASTIC = { surface: "none" } as const;

/** Each stands on y = 0 with its front towards -z, about a hand wide. */
const DRAW: Record<FindId, Draw> = {
  boot(b) {
    b.box(0, 0, -0.03, 0.1, 0.03, 0.27, "#1c1f1d");
    b.box(0, 0.03, -0.04, 0.095, 0.07, 0.25, "#2f4a35");
    b.cyl(0, 0.08, 0.045, 0.055, 0.24, "#2f4a35", 9, "solid", 1.12);
    b.cyl(0, 0.31, 0.045, 0.063, 0.02, "#c9b458", 9);
    b.cyl(0, 0.322, 0.045, 0.05, 0.01, "#121412", 9);
  },
  ladle(b) {
    b.cyl(0.09, 0.0, 0, 0.055, 0.06, "#b87a48", 10, "solid", 1.25);
    b.cyl(0.09, 0.052, 0, 0.055, 0.01, "#4a2c18", 10);
    b.boxC(-0.06, 0.1, 0, 0.27, 0.02, 0.022, "#a8794a", "solid", 0, 0, -0.32);
  },
  phone(b) {
    b.box(0, 0, 0.03, 0.1, 0.03, 0.08, "#6b4a30");
    b.boxC(0, 0.13, 0, 0.075, 0.19, 0.03, "#23364f", "solid", 0.2);
    b.boxC(0, 0.17, -0.024, 0.055, 0.05, 0.006, "#b7e08a", "glow", 0.2);
    for (let r = 0; r < 4; r++)
      for (let c = -1; c <= 1; c++) b.boxC(c * 0.018, 0.125 - r * 0.02, -0.015 + r * 0.004, 0.012, 0.01, 0.01, "#d6dadd", "solid", 0.2);
    b.cyl(0.026, 0.21, 0.02, 0.006, 0.04, "#161a20", 6);
  },
  roomkey(b) {
    b.boxC(0, 0.14, 0, 0.12, 0.2, 0.02, "#7a4a28", "solid", 0.18);
    b.boxC(0, 0.15, -0.013, 0.075, 0.075, 0.006, "#d8b45a", "solid", 0.18);
    b.geo(new THREE.TorusGeometry(0.028, 0.007, 5, 12), 0.09, 0.035, -0.02, "#c9a04a");
    b.boxC(0.09, 0.012, -0.09, 0.012, 0.012, 0.1, "#c9a04a");
    b.boxC(0.075, 0.012, -0.13, 0.03, 0.012, 0.012, "#c9a04a");
  },
  ring(b) {
    b.box(0, 0, 0, 0.12, 0.07, 0.1, "#5a1f2a");
    b.box(0, 0.07, 0, 0.1, 0.008, 0.08, "#e6dccb");
    b.geo(new THREE.TorusGeometry(0.034, 0.008, 6, 16), 0, 0.108, 0, "#f0c040");
  },
  bottle(b) {
    b.cyl(0, 0, 0, 0.045, 0.17, "#4f7a4a", 10, "glass");
    b.cyl(0, 0.17, 0, 0.045, 0.05, "#4f7a4a", 10, "glass", 0.4);
    b.cyl(0, 0.22, 0, 0.018, 0.06, "#4f7a4a", 8, "glass");
    b.cyl(0, 0.27, 0, 0.016, 0.03, "#b08a5a", 7);
    b.cyl(-0.01, 0.015, 0, 0.018, 0.14, "#efe4c4", 7, "solid", 1, 0, -0.12);
  },
  skate(b) {
    b.box(0, 0.0, 0, 0.008, 0.035, 0.27, "#cfd8de");
    b.box(0, 0.035, 0.085, 0.03, 0.03, 0.05, "#e9e9e6");
    b.box(0, 0.035, -0.07, 0.03, 0.03, 0.05, "#e9e9e6");
    b.box(0, 0.065, -0.01, 0.085, 0.07, 0.26, "#17181b");
    b.boxC(0, 0.19, 0.075, 0.085, 0.16, 0.1, "#17181b", "solid", 0.14);
    b.boxC(0, 0.2, 0.02, 0.05, 0.13, 0.03, "#b9402c", "solid", 0.14);
    for (let i = 0; i < 4; i++) b.boxC(0, 0.15 + i * 0.03, 0.0 + i * 0.004, 0.06, 0.007, 0.006, "#f0ead8", "solid", 0.14);
  },
  teeth(b) {
    b.cyl(0, 0, 0, 0.06, 0.13, "#bcd8e4", 12, "glass", 1.1);
    b.as(PLASTIC, () => {
      for (let i = 0; i < 9; i++) {
        const a = -1.25 + (i / 8) * 2.5;
        const x = Math.sin(a) * 0.04;
        const z = 0.012 - Math.cos(a) * 0.04;
        b.sphere(x, 0.068, z, 0.013, "#d98a90", 6);
        b.box(x, 0.036, z, 0.011, 0.026, 0.011, "#f6f1e2");
      }
    });
  },
  gnome(b) {
    b.cyl(0, 0, 0, 0.075, 0.03, "#6f7f4a", 10);
    b.cyl(0, 0.03, 0, 0.065, 0.11, "#35598c", 10, "solid", 0.75);
    b.box(-0.03, 0.02, -0.055, 0.035, 0.03, 0.05, "#3a2a1e");
    b.box(0.03, 0.02, -0.055, 0.035, 0.03, 0.05, "#3a2a1e");
    b.sphere(0, 0.165, 0, 0.045, "#dca482", 9);
    b.sphere(0, 0.135, -0.03, 0.042, "#ece7da", 8, "solid", 1.25);
    b.sphere(0, 0.165, -0.047, 0.012, "#cf7f66", 6);
    b.cyl(0, 0.185, 0.005, 0.052, 0.13, "#a8322a", 10, "solid", 0.05);
  },
  clock(b) {
    b.cyl(-0.045, 0, 0, 0.008, 0.05, "#a9adb0", 6, "solid", 1, 0, -0.25);
    b.cyl(0.045, 0, 0, 0.008, 0.05, "#a9adb0", 6, "solid", 1, 0, 0.25);
    b.cyl(0, 0.105, 0.03, 0.08, 0.055, "#2f6f73", 16, "solid", 1, -Math.PI / 2);
    b.cyl(0, 0.105, -0.026, 0.068, 0.004, "#f3ecd8", 16, "solid", 1, -Math.PI / 2);
    b.boxC(-0.013, 0.09, -0.033, 0.034, 0.008, 0.004, "#1b1b1b", "solid", 0, 0, 0.75);
    b.boxC(-0.022, 0.12, -0.033, 0.055, 0.006, 0.004, "#1b1b1b", "solid", 0, 0, -0.6);
    b.sphere(-0.045, 0.195, 0, 0.032, "#c9a04a", 8, "solid", 0.7);
    b.sphere(0.045, 0.195, 0, 0.032, "#c9a04a", 8, "solid", 0.7);
  },
  bell(b) {
    b.boxC(0, 0.2, 0, 0.16, 0.03, 0.045, "#7a3b24");
    b.boxC(-0.07, 0.14, 0, 0.02, 0.13, 0.045, "#7a3b24", "solid", 0, 0, -0.2);
    b.boxC(0.07, 0.14, 0, 0.02, 0.13, 0.045, "#7a3b24", "solid", 0, 0, 0.2);
    b.cyl(0, 0.03, 0, 0.06, 0.13, "#b98a3c", 9, "solid", 0.6);
    b.sphere(0, 0.03, 0, 0.018, "#4a3a22", 6);
  },
  sign(b) {
    b.box(0, 0, 0.02, 0.02, 0.12, 0.02, "#8d9499");
    b.box(0, 0.08, 0, 0.27, 0.21, 0.012, "#e8c22e");
    b.box(0, 0.095, -0.008, 0.24, 0.18, 0.006, "#1b1b1b");
    b.box(0, 0.102, -0.012, 0.226, 0.166, 0.006, "#e8c22e");
    b.box(0, 0.125, -0.016, 0.19, 0.012, 0.006, "#1b1b1b");
    b.box(-0.05, 0.11, -0.016, 0.012, 0.03, 0.006, "#e8c22e");
    b.sphere(0, 0.232, -0.014, 0.016, "#1b1b1b", 7);
    b.boxC(0, 0.185, -0.016, 0.03, 0.06, 0.006, "#1b1b1b");
    b.boxC(-0.035, 0.215, -0.016, 0.055, 0.012, 0.006, "#1b1b1b", "solid", 0, 0, -0.6);
    b.boxC(0.035, 0.215, -0.016, 0.055, 0.012, 0.006, "#1b1b1b", "solid", 0, 0, 0.6);
  },
  accordion(b) {
    b.box(-0.115, 0, 0, 0.05, 0.2, 0.12, "#8c1f22");
    b.box(0.115, 0, 0, 0.05, 0.2, 0.12, "#8c1f22");
    for (let i = 0; i < 9; i++) b.box(-0.08 + i * 0.02, 0.008, 0, 0.012, i % 2 ? 0.184 : 0.17, i % 2 ? 0.108 : 0.092, i % 2 ? "#23201e" : "#cbb98f");
    b.box(0.13, 0.015, -0.063, 0.03, 0.17, 0.01, "#f3eedf");
    for (let i = 0; i < 6; i++) b.box(0.137, 0.028 + i * 0.026, -0.07, 0.016, 0.01, 0.008, "#17181b");
    for (let i = 0; i < 8; i++) b.sphere(-0.125 + (i % 2) * 0.02, 0.04 + Math.floor(i / 2) * 0.04, -0.062, 0.006, "#f3eedf", 5);
  },
  ski(b) {
    b.box(0, 0, 0, 1.36, 0.022, 0.075, "#2b6c8f");
    b.box(0, 0.022, 0, 0.9, 0.004, 0.022, "#efe4c4");
    b.boxC(0.74, 0.04, 0, 0.17, 0.02, 0.07, "#2b6c8f", "solid", 0, 0, 0.36);
    b.box(-0.06, 0.022, 0, 0.07, 0.035, 0.07, "#3a3d40");
    b.box(-0.24, 0.022, 0, 0.09, 0.045, 0.065, "#3a3d40");
  },
  photo(b) {
    b.boxC(0, 0.125, 0, 0.19, 0.24, 0.018, "#6b4326", "solid", 0.16);
    b.as(PLASTIC, () => {
      b.push(0, 0.125, -0.012);
      b.boxC(0, 0, 0, 0.15, 0.2, 0.006, "#d9c9a4", "solid", 0.16);
      b.boxC(0, -0.065, -0.013, 0.15, 0.07, 0.004, "#a89a7c", "solid", 0.16);
      b.boxC(-0.03, -0.035, -0.012, 0.042, 0.09, 0.005, "#f3ecdc", "solid", 0.16);
      b.boxC(0.03, -0.03, -0.012, 0.038, 0.1, 0.005, "#3a322a", "solid", 0.16);
      b.sphere(-0.03, 0.028, -0.004, 0.015, "#c9ab88", 7);
      b.sphere(0.03, 0.038, -0.002, 0.015, "#c9ab88", 7);
      b.boxC(0.055, -0.035, -0.018, 0.012, 0.085, 0.005, "#6c7350", "solid", 0.16);
      b.pop();
    });
  },
};

const BOARDS: readonly (readonly FindId[])[] = [
  ["gnome", "bottle", "phone", "bell", "teeth"],
  ["ring", "clock", "sign", "ladle"],
  ["boot", "accordion", "roomkey", "skate"],
];
const SHELF_W = 1.5;
const BOARD_D = 0.24;
const BOARD_T = 0.028;
const BOARD_GAP = 0.38;
const TOP_Y = 1.86;
const PINE = "#b98d5c";

const LUMP_AT = { x: -0.56, z: -0.075 } as const;
/** With a lump on the board the ski lies this much nearer the wall, so that no shape of lump reaches into it. */
const SKI_BACK = 0.06;
const LUMP_M = 0.085;
const LUMP_FOOT = { w: 0.19, h: 0.016, d: 0.06 } as const;
const LUMP_SINKS = 0.003;
const TIN_INDOORS = "#8f9aa5";

/** New Year's tin on a strip of dark wood as wide as the widest lump, at the end of the top board, in front of where the ski lies. */
function keptLump(b: GeoBag, seed: number): void {
  b.push(LUMP_AT.x, TOP_Y + BOARD_T, LUMP_AT.z, 0.2);
  b.box(0, 0, 0, LUMP_FOOT.w, LUMP_FOOT.h, LUMP_FOOT.d, "#5b4634");
  b.push(0, LUMP_FOOT.h - LUMP_SINKS - lumpLow(seed) * LUMP_M, 0);
  drawLump(b, seed, LUMP_M, TIN_INDOORS);
  b.pop();
  b.pop();
}

/** `words` is a shelf's list as a room layout carries it: find ids, and the seed of a kept tin lump. */
export function drawShelfOf(b: GeoBag, words: readonly string[]): void {
  drawShelf(b, words.filter(isFind), words.map(seedOfToken).find((seed) => seed !== null) ?? null);
}

/** Every find has its own place, so the gaps show what is still in the lake. */
export function drawShelf(b: GeoBag, finds: readonly FindId[], tin: number | null = null): void {
  const at = (id: FindId, x: number, y: number, z = 0) => {
    b.push(x, y + BOARD_T, z);
    DRAW[id](b);
    b.pop();
  };
  for (let i = 0; i <= BOARDS.length; i++) b.box(0, TOP_Y - i * BOARD_GAP, 0, SHELF_W, BOARD_T, BOARD_D, PINE);
  const foot = TOP_Y - BOARDS.length * BOARD_GAP;
  for (const side of [-1, 1]) b.box((side * SHELF_W) / 2, foot, 0, 0.03, TOP_Y - foot + BOARD_T, BOARD_D, PINE);
  if (finds.includes("ski")) at("ski", 0, TOP_Y, tin === null ? 0 : SKI_BACK);
  if (tin !== null) keptLump(b, tin);
  BOARDS.forEach((row, i) => {
    const y = TOP_Y - (i + 1) * BOARD_GAP;
    row.forEach((id, k) => {
      const show = id === "ring" && finds.includes("photo") ? "photo" : id;
      if (finds.includes(show)) at(show, ((k + 0.5) / row.length - 0.5) * SHELF_W, y);
    });
  });
}

let outdoor: Record<MatClass, THREE.Material> | null = null;
function outdoorMats(): Record<MatClass, THREE.Material> {
  if (outdoor) return outdoor;
  const solid = artMaterial("things", new THREE.MeshLambertMaterial({ vertexColors: true }));
  const glass = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.5, depthWrite: false });
  outdoor = { solid, glow: new THREE.MeshBasicMaterial({ vertexColors: true }), glass, additive: glass, shade: glass };
  return outdoor;
}

export function findModel(id: FindId): THREE.Group {
  const b = new GeoBag();
  DRAW[id](b);
  return b.build(outdoorMats());
}

export function freeModel(g: THREE.Object3D): void {
  g.removeFromParent();
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) o.geometry.dispose();
  });
}

const HOLE_R = 0.34;
const WATER = "#0b1a24";
const SLUSH = "#b4c5d0";
const POLE = "#8c7a5e";

function spruceTwig(b: GeoBag, x: number, z: number, lean: number): void {
  b.cyl(x, 0, z, 0.014, 1.25, "#5a4330", 5, "solid", 0.6, 0, lean);
  for (let i = 0; i < 5; i++) {
    const y = 0.42 + i * 0.17;
    b.cyl(x - Math.sin(lean) * y, y, z, 0.2 - i * 0.033, 0.2, i % 2 ? "#2c4a34" : "#345a3e", 6, "solid", 0.12, 0, lean);
  }
}

function hole(b: GeoBag, z: number): void {
  b.cyl(0, 0.028, z, HOLE_R, 0.012, WATER, 14);
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2;
    b.sphere(Math.sin(a) * (HOLE_R + 0.09), 0.02, z + Math.cos(a) * (HOLE_R + 0.09), 0.1 + (i % 3) * 0.025, SLUSH, 6, "solid", 0.5);
  }
}

export interface NetSite {
  group: THREE.Group;
  down: THREE.Group;
  crate: THREE.Group;
}

/** Built along +z: the near hole at the origin, the far one a net's length away. */
export function netSite(place: NetPlace): NetSite {
  const length = Math.hypot(place.far.x - place.near.x, place.far.z - place.near.z);
  const group = new THREE.Group();
  group.name = "fishnet";
  group.position.set(place.near.x, place.y, place.near.z);
  group.rotation.y = place.yaw;

  const b = new GeoBag();
  hole(b, 0);
  hole(b, length);
  spruceTwig(b, 0.75, 0.1, 0.08);
  spruceTwig(b, -0.7, length + 0.2, -0.1);
  group.add(b.build(outdoorMats()));

  for (const z of [0, length]) {
    b.boxC(0, 0.1, z, 1.3, 0.05, 0.05, POLE, "solid", 0, 0.25);
    b.cyl(0.02, 0.02, z, 0.008, 0.1, "#d8d2c0", 5);
    b.sphere(0.13, 0.05, z + 0.05, 0.05, "#c8452f", 8);
  }
  const down = b.build(outdoorMats());

  const crate = [-1.05, -0.35] as const;
  for (const [x, z, w, d] of [
    [0, -0.2, 0.62, 0.03],
    [0, 0.2, 0.62, 0.03],
    [-0.3, 0, 0.03, 0.4],
    [0.3, 0, 0.03, 0.4],
  ])
    for (const y of [0.02, 0.14]) b.box(crate[0] + x, y, crate[1] + z, w, 0.09, d, "#3f6f8c");
  for (let i = 0; i < 7; i++)
    b.sphere(crate[0] - 0.2 + (i % 4) * 0.13, 0.17 + (i % 2) * 0.03, crate[1] + (i % 3) * 0.1 - 0.1, 0.11, "#cfd8d2", 7, "solid", 0.6);
  for (let i = 0; i < 4; i++) b.sphere(crate[0] - 0.18 + i * 0.12, 0.25, crate[1] - 0.06 + (i % 2) * 0.1, 0.035, "#c8452f", 7);
  const box = b.build(outdoorMats());
  group.add(down, box);
  return { group, down, crate: box };
}
