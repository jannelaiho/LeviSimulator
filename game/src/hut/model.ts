import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import { GeoBag, type MatClass } from "../interiors/geo";
import { BLOCK, BODY_D, BODY_W, DOOR_X, HUT_AT, HUT_YAW } from "./place";
import { firewood } from "./props";

const WALL_H = 2;
const COURSES = 8;
const COURSE_H = WALL_H / COURSES;
const ROOF_BACK = -2.3;
const ROOF_FRONT = 3.2;
const ROOF_HALF = 2.95;
const RIDGE_Y = 3.15;
const EAVE_Y = 1.86;
const SINK = 0.35;
const TIMBER = ["#7d7468", "#726a60", "#878074", "#6b645b"] as const;
const END = "#a3937c";
const RED = "#7b3a2d";
const TRIM = "#b9b2a4";
const SNOW = "#eef3fa";
const IRON = "#2f3034";

let mats: Record<MatClass, THREE.Material> | null = null;
function hutMats(): Record<MatClass, THREE.Material> {
  if (mats) return mats;
  const solid = artMaterial("things", new THREE.MeshLambertMaterial({ vertexColors: true }));
  const glow = new THREE.MeshBasicMaterial({ vertexColors: true });
  mats = { solid, glow, glass: glow, additive: glow, shade: glow };
  return mats;
}

function logAlongX(b: GeoBag, x: number, y: number, z: number, long: number, colour: string): void {
  b.cyl(x + long / 2, y, z, 0.15, long, colour, 6, "solid", 0.94, 0, Math.PI / 2);
  for (const s of [-1, 1]) b.box(x + (s * long) / 2, y - 0.09, z, 0.02, 0.18, 0.18, END);
}

function logAlongZ(b: GeoBag, x: number, y: number, z: number, long: number, colour: string): void {
  b.cyl(x, y, z - long / 2, 0.15, long, colour, 6, "solid", 0.94, Math.PI / 2);
  for (const s of [-1, 1]) b.box(x, y - 0.09, z + (s * long) / 2, 0.18, 0.18, 0.02, END);
}

function walls(b: GeoBag): void {
  b.box(0, -SINK, 0, BODY_W - 0.1, SINK + 0.1, BODY_D - 0.1, "#6d6a66");
  for (let i = 0; i < COURSES; i++) {
    const y = 0.14 + i * COURSE_H;
    const colour = TIMBER[(i * 3) % TIMBER.length];
    logAlongX(b, 0, y, -BODY_D / 2, BODY_W + 0.55, colour);
    logAlongX(b, 0, y, BODY_D / 2, BODY_W + 0.55, TIMBER[(i * 3 + 1) % TIMBER.length]);
    for (const s of [-1, 1]) logAlongZ(b, (s * BODY_W) / 2, y + COURSE_H / 2, 0, BODY_D + 0.55, TIMBER[(i + s + 4) % TIMBER.length]);
  }
  for (const z of [-BODY_D / 2, BODY_D / 2]) {
    const rows = 5;
    for (let i = 0; i < rows; i++)
      b.box(0, WALL_H + i * 0.2, z, (BODY_W + 0.1) * (1 - (i + 0.4) / (rows + 0.6)), 0.2, 0.12, TIMBER[(i * 2 + 1) % TIMBER.length]);
  }
}

function doorAndWindow(b: GeoBag): void {
  const z = BODY_D / 2 + 0.17;
  b.box(DOOR_X, 0.12, z, 1.06, 1.78, 0.06, TRIM);
  for (let i = 0; i < 4; i++) b.box(DOOR_X - 0.33 + i * 0.22, 0.14, z + 0.03, 0.21, 1.68, 0.05, i % 2 ? RED : "#84402f");
  for (const y of [0.45, 1.4]) b.box(DOOR_X, y, z + 0.06, 0.84, 0.07, 0.03, IRON);
  b.box(DOOR_X + 0.32, 0.95, z + 0.08, 0.035, 0.18, 0.05, "#a58a5c");
  b.box(DOOR_X, 0, z + 0.3, 1.2, 0.13, 0.5, "#8a8276");
  b.box(0.95, 0.88, z, 0.86, 0.76, 0.05, TRIM);
  b.box(0.95, 0.95, z + 0.02, 0.7, 0.62, 0.02, "#1c2530");
  windowBars(b, z);
}

function windowBars(b: GeoBag, z: number): void {
  b.box(0.95, 0.95, z + 0.04, 0.04, 0.62, 0.03, TRIM);
  b.box(0.95, 1.24, z + 0.04, 0.7, 0.04, 0.03, TRIM);
}

function roof(b: GeoBag): void {
  const slope = Math.atan2(RIDGE_Y - EAVE_Y, ROOF_HALF);
  const long = Math.hypot(RIDGE_Y - EAVE_Y, ROOF_HALF);
  const mid = (ROOF_BACK + ROOF_FRONT) / 2;
  const deep = ROOF_FRONT - ROOF_BACK;
  for (const s of [-1, 1]) {
    const x = (s * ROOF_HALF) / 2;
    const y = (RIDGE_Y + EAVE_Y) / 2;
    b.boxC(x, y, mid, long, 0.09, deep, "#5b5047", "solid", 0, 0, -s * slope);
    b.boxC(x, y + 0.24, mid, long + 0.12, 0.36, deep + 0.1, SNOW, "solid", 0, 0, -s * slope);
    b.boxC(s * (ROOF_HALF + 0.02), EAVE_Y + 0.13, mid, 0.26, 0.24, deep - 0.1, SNOW, "solid", 0, 0, -s * (slope + 0.5));
    b.cyl(s * 2.1, -SINK, ROOF_FRONT - 0.3, 0.085, EAVE_Y + SINK + 0.35, TIMBER[0], 7);
    logAlongZ(b, s * 2.1, EAVE_Y + 0.3, mid, deep - 0.3, TIMBER[2]);
  }
  b.boxC(0, RIDGE_Y + 0.3, mid, 0.6, 0.26, deep + 0.08, SNOW);
  logAlongZ(b, 0, RIDGE_Y - 0.14, mid, deep + 0.05, TIMBER[1]);
  logAlongX(b, 0, EAVE_Y + 0.36, ROOF_FRONT - 0.3, 4.6, TIMBER[3]);
}

export const PIPE = { x: 1.45, y: 3.62, z: 0.75 } as const;

function pipe(b: GeoBag): void {
  b.cyl(PIPE.x, 2.3, PIPE.z, 0.1, PIPE.y - 2.3, IRON, 8);
  b.cyl(PIPE.x, PIPE.y - 0.03, PIPE.z, 0.17, 0.09, "#46474c", 8, "solid", 0.2);
}

function woodpile(b: GeoBag): void {
  const x = BODY_W / 2 + 0.3;
  for (const z of [-1.5, 0.9]) b.box(x + 0.5, -SINK, z, 0.08, 1.35 + SINK, 0.08, TIMBER[1]);
  b.boxC(x + 0.3, 1.45, -0.3, 0.95, 0.05, 2.7, "#5b5047", "solid", 0, 0, -0.3);
  b.boxC(x + 0.31, 1.58, -0.3, 0.97, 0.22, 2.72, SNOW, "solid", 0, 0, -0.3);
  for (let row = 0; row < 7; row++)
    for (let i = 0; i < 13; i++) {
      const z = -1.4 + (i + (row % 2 ? 0.5 : 0)) * 0.17;
      const colour = TIMBER[(row * 5 + i * 3) % TIMBER.length];
      b.cyl(x + 0.42, 0.08 + row * 0.15, z, 0.078, 0.5, (row + i) % 3 ? "#9a7a55" : colour, 5, "solid", 1, 0, Math.PI / 2);
      b.box(x + 0.425, 0.025 + row * 0.15, z, 0.008, 0.11, 0.11, (row * 3 + i) % 4 ? "#d2b58a" : "#c4a274");
    }
}

function yard(b: GeoBag): void {
  b.cyl(BLOCK.x, -SINK, BLOCK.z, 0.27, SINK + 0.46, "#7a5f43", 9, "solid", 0.92);
  b.cyl(BLOCK.x, 0.455, BLOCK.z, 0.235, 0.012, "#cbb088", 9);
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4;
    const r = 0.42 + (i % 4) * 0.14;
    b.boxC(BLOCK.x + Math.sin(a) * r, 0.02, BLOCK.z + Math.cos(a) * r, 0.12, 0.025, 0.05, "#d9bd93", "solid", 0, a);
  }
  b.push(BLOCK.x + 0.75, 0, BLOCK.z + 0.35, 0.5);
  firewood(b, 5, -0.2, -0.01, 0.2, 0.4);
  b.pop();
  b.box(-1.9, 0, BODY_D / 2 + 0.65, 0.06, 1, 0.02, "#9c8b6f", "solid", 0.2);
  b.box(-1.9, 0.95, BODY_D / 2 + 0.42, 0.3, 0.32, 0.03, "#8d9299", "solid", 0.2);
}

export interface HutModel {
  group: THREE.Group;
  lit: THREE.Object3D;
}

export function hutModel(y: number): HutModel {
  const group = new THREE.Group();
  group.name = "open-hut";
  group.position.set(HUT_AT.x, y, HUT_AT.z);
  group.rotation.y = HUT_YAW;
  const b = new GeoBag();
  walls(b);
  doorAndWindow(b);
  roof(b);
  pipe(b);
  woodpile(b);
  yard(b);
  const lit = new GeoBag();
  const z = BODY_D / 2 + 0.17;
  for (const sx of [-1, 1]) for (const y0 of [0.95, 1.28]) lit.box(0.95 + sx * 0.185, y0, z + 0.028, 0.33, 0.29, 0.02, y0 < 1 ? "#ffb35a" : "#ffc987", "glow");
  const glow = lit.build(hutMats());
  group.add(b.build(hutMats()), glow);
  return { group, lit: glow };
}

export function axeModel(): THREE.Group {
  const b = new GeoBag();
  b.cyl(0, -0.1, 0, 0.017, 0.72, "#b98d5c", 6);
  b.box(0, 0.5, 0.04, 0.035, 0.11, 0.17, "#4b4f55");
  b.box(0, 0.48, 0.135, 0.012, 0.15, 0.04, "#b7bec6");
  return b.build(hutMats());
}

/** A log standing on the block, in two halves so that it can fall open. */
export function logModel(): { group: THREE.Group; halves: [THREE.Object3D, THREE.Object3D] } {
  const group = new THREE.Group();
  const half = (s: number): THREE.Object3D => {
    const b = new GeoBag();
    b.box(s * 0.05, 0, 0, 0.1, 0.34, 0.15, "#8f7250");
    b.box(s * 0.05, 0.34, 0, 0.095, 0.006, 0.14, "#dcc096");
    b.box(s * 0.002, 0.01, 0, 0.004, 0.32, 0.14, "#dcc096");
    const g = b.build(hutMats());
    group.add(g);
    return g;
  };
  return { group, halves: [half(-1), half(1)] };
}
