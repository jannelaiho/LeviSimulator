import type * as THREE from "three";
import type { GeoBag } from "./geo";
import { roundedBox, slab } from "./slab";
import type { Finish } from "./surfaces";

const PLAIN: Finish = { surface: "none" };
/** A rental shop buys its fleet a model at a time: topsheet, stripe. */
export const SKI_MODELS = [
  ["#e9e6dd", "#b5342b"],
  ["#23272c", "#d9a62e"],
  ["#2c5e93", "#e9e6dd"],
] as const;
export const BOARD_MODELS = [
  ["#c4472f", "#ecdcb4"],
  ["#27496b", "#7fb0c4"],
  ["#e2ddcf", "#33383c"],
  ["#4c6b4a", "#dba52f"],
] as const;
export const BOOT_SHELLS = ["#2a2d31", "#d9d6cd", "#a8382c", "#35608a"];

const BOARD_LEAN = 0.09;
const SKI_LEAN = 0.05;
let board: THREE.BufferGeometry | null = null;
let ski: THREE.BufferGeometry | null = null;

/** Leans on the wall behind it (+z) with its tail at `y`. */
export function leanBoard(b: GeoBag, x: number, y: number, z: number, [base, print]: readonly [string, string] | (typeof BOARD_MODELS)[number]): void {
  board ??= slab(roundedBox(0.27, 1.52, 0.135, 0.17, 4), 0.02);
  const up = (d: number) => y + d * Math.cos(BOARD_LEAN);
  const back = (d: number) => z + d * Math.sin(BOARD_LEAN);
  b.as(PLAIN, () => {
    b.geo(board!, x, y, z, base, "solid", 0, 1, 1, 1, BOARD_LEAN);
    b.geo(board!, x, up(0.14), back(0.14) - 0.004, print, "solid", 0, 0.45, 0.8, 0.2, BOARD_LEAN);
    for (const d of [0.44, 0.98]) {
      b.box(x, up(d), back(d) - 0.02, 0.24, 0.1, 0.03, "#1f2225", "solid", BOARD_LEAN);
      b.box(x + 0.05, up(d) - 0.02, back(d) - 0.055, 0.05, 0.14, 0.05, "#34383c", "solid", BOARD_LEAN);
    }
  });
}

export function leanSkis(b: GeoBag, x: number, y: number, z: number, long: number, [base, stripe]: (typeof SKI_MODELS)[number]): void {
  ski ??= slab(roundedBox(0.075, 1, 0.0375, 0.055, 3), 0.018);
  const up = (d: number) => y + d * Math.cos(SKI_LEAN);
  const back = (d: number) => z + d * Math.sin(SKI_LEAN);
  b.as(PLAIN, () => {
    for (const s of [-1, 1]) {
      const at = x + s * 0.042;
      b.geo(ski!, at, y, z, base, "solid", 0, 1, long, 1, SKI_LEAN);
      b.box(at, up(long * 0.68), back(long * 0.68) - 0.003, 0.05, long * 0.2, 0.012, stripe, "solid", SKI_LEAN);
      b.box(at, up(long * 0.36), back(long * 0.36) - 0.02, 0.055, 0.09, 0.04, "#1f2225", "solid", SKI_LEAN);
      b.box(at, up(long * 0.52), back(long * 0.52) - 0.02, 0.055, 0.07, 0.045, "#1f2225", "solid", SKI_LEAN);
    }
  });
}

/** Toe towards -z. */
export function skiBoot(b: GeoBag, x: number, y: number, z: number, shell: string): void {
  b.box(x, y, z, 0.095, 0.025, 0.28, "#17191b");
  b.box(x, y + 0.025, z, 0.105, 0.085, 0.27, shell);
  b.box(x, y + 0.1, z + 0.045, 0.11, 0.18, 0.15, shell, "solid", -0.16);
  b.box(x, y + 0.265, z + 0.03, 0.085, 0.035, 0.12, "#17191b", "solid", -0.16);
  for (const [up, out] of [
    [0.085, -0.075],
    [0.15, -0.032],
    [0.21, -0.043],
  ])
    b.box(x, y + up, z + out, 0.1, 0.012, 0.02, "#c0c4c8");
}
