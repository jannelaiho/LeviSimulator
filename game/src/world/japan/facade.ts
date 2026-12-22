import * as THREE from "three";
import type { MeshBuilder } from "../mesh";
import { board, extrude, WallFrame } from "../buildingTrim";
import type { GableInfo } from "../roofs";

const TIMBER = new THREE.Color("#33241b");
const RAIL = new THREE.Color("#47331f");
const BOARDS = new THREE.Color("#2b2019");
const SNOW_TOP = new THREE.Color("#eef3fa");
const SNOW_CURL = new THREE.Color("#dfe6ef");
const SNOW_UNDER = new THREE.Color("#a9b8cc");
const PENT = [BOARDS, TIMBER, SNOW_UNDER, SNOW_CURL, SNOW_TOP, SNOW_TOP];

/** A small roof under each upper floor, carrying its own snow. */
export function pentRoof(B: MeshBuilder, F: WallFrame, s0: number, s1: number, y: number, dep: number, snow: number, caps = 3): void {
  extrude(
    B,
    F,
    s0,
    s1,
    [0, y - 0.12, dep, y - 0.42, dep, y - 0.3, dep + 0.2, y - 0.3 + snow * 0.3, dep + 0.16, y - 0.3 + snow * 0.8, dep * 0.8, y - 0.2 + snow, 0, y + snow],
    PENT,
    caps,
    SNOW_CURL,
  );
}

export function railing(B: MeshBuilder, F: WallFrame, s0: number, s1: number, y: number, dep: number): void {
  for (const h of [0.36, 0.86]) board(B, F, s0, s1, y + h, y + h + 0.08, dep, RAIL);
  const n = Math.max(1, Math.round((s1 - s0) / 0.42));
  for (let i = 0; i <= n; i++) {
    const s = s0 + ((s1 - s0 - 0.05) * i) / n;
    board(B, F, s, s + 0.05, y, y + 0.9, dep - 0.02, RAIL);
  }
}

export function shojiFrame(B: MeshBuilder, F: WallFrame, x0: number, x1: number, y0: number, y1: number, ground: boolean): void {
  const f = 0.13;
  board(B, F, x0 - f, x0, y0 - f, y1 + f, 0.07, TIMBER, 1);
  board(B, F, x1, x1 + f, y0 - f, y1 + f, 0.07, TIMBER, 2);
  extrude(B, F, x0 - f - 0.08, x1 + f + 0.08, [0, y0 - f - 0.05, 0.16, y0 - f - 0.05, 0.16, y0 - f + 0.05, 0, y0 - f + 0.05], TIMBER, 3);
  extrude(B, F, x0 - f, x1 + f, [0, y1, 0.09, y1, 0.09, y1 + f, 0, y1 + f], TIMBER, 3);
  if (ground) for (let s = x0 + 0.13; s < x1 - 0.05; s += 0.26) board(B, F, s - 0.025, s + 0.025, y0, y1, 0.075, TIMBER);
}

export function gableFrame(B: MeshBuilder, g: GableInfo): void {
  const ux = g.nz,
    uz = -g.nx;
  const F = new WallFrame().set(g.x - ux * g.half, g.z - uz * g.half, g.x + ux * g.half, g.z + uz * g.half);
  const beam = (h: number, tall: number) => {
    const w = g.half * (1 - (h + tall) / g.rise) - 0.05;
    if (w > 0.2) board(B, F, g.half - w, g.half + w, g.y + h, g.y + h + tall, 0.07, TIMBER);
  };
  beam(0, 0.22);
  for (let h = 1.9; h < g.rise - 0.8; h += 1.9) beam(h, 0.17);
  const posts = Math.max(1, Math.round(g.half / 1.5));
  for (let i = -posts + 1; i < posts; i++) {
    const s = (i / posts) * g.half;
    board(B, F, g.half + s - 0.08, g.half + s + 0.08, g.y, g.y + g.rise * (1 - (Math.abs(s) + 0.1) / g.half), 0.055, TIMBER);
  }
}
