import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import { GeoBag, signTexture } from "../interiors/geo";
import { FEAT, type Look } from "../npc/rigTypes";

/** Metres in the hut's own frame: the hatch towards +z, the ground at 0. */
export const HUT_HALF_W = 1.1;
export const HUT_HALF_D = 0.9;
export const HATCH = { halfW: 0.88, low: 0.99, high: 2.12 } as const;
export const COUNTER = { back: 0.72, front: 1.08 } as const;
export const CLERK_AT = { y: 0.08, z: -0.1 } as const;

const WALL = 0.06;
const FOOT = -0.3;
const FRONT_TOP = 2.8;
const BACK_TOP = 2.35;
const SHELVES_Y = [1.22, 1.7] as const;
const ROCKETS_A_SHELF = 9;

const RED = "#8a1c1c";
const TRIM = "#e9dfca";
const PINE = "#a87b52";
const FELT = "#2e2a28";
const SNOW = "#eef2f6";
const LIT_WALL = "#b8844c";
const NOSE = "#c8141c";
const PAPERS = ["#f2c230", "#2f6fd0", "#f4ecd8", "#2f8d4a", "#b03a8c"] as const;

function sideWall(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(WALL, FRONT_TOP - FOOT, HUT_HALF_D * 2).translate(0, (FRONT_TOP + FOOT) / 2, 0);
  const at = g.getAttribute("position");
  for (let i = 0; i < at.count; i++) if (at.getY(i) > 1 && at.getZ(i) < 0) at.setY(i, BACK_TOP);
  g.computeVertexNormals();
  return g;
}

function rocket(b: GeoBag, x: number, y: number, z: number, paper: string, tall: number): void {
  b.box(x + 0.03, y, z, 0.012, tall + 0.1, 0.012, TRIM, "glow");
  b.cyl(x, y + 0.1, z, 0.036, tall, paper, 6, "glow");
  b.cyl(x, y + 0.1 + tall, z, 0.058, 0.1, NOSE, 6, "glow", 0.05);
}

function build(b: GeoBag): void {
  const front = HUT_HALF_D - WALL / 2;
  const post = HUT_HALF_W - HATCH.halfW;
  b.box(0, FOOT, -front, HUT_HALF_W * 2, BACK_TOP - FOOT, WALL, RED);
  b.box(0, FOOT, front, HUT_HALF_W * 2, HATCH.low - 0.04 - FOOT, WALL, RED);
  b.box(0, HATCH.high, front, HUT_HALF_W * 2, FRONT_TOP - HATCH.high, WALL, RED);
  const side = sideWall();
  for (const s of [-1, 1]) {
    b.geo(side, s * (HUT_HALF_W - WALL / 2), 0, 0, RED);
    b.box(s * (HUT_HALF_W - post / 2), HATCH.low - 0.04, front, post, HATCH.high - HATCH.low + 0.04, WALL, RED);
    b.box(s * HUT_HALF_W, FOOT, HUT_HALF_D, 0.09, FRONT_TOP - FOOT, 0.09, TRIM);
    b.box(s * HUT_HALF_W, FOOT, -HUT_HALF_D, 0.09, BACK_TOP - FOOT, 0.09, TRIM);
    b.box(s * HATCH.halfW, HATCH.low, HUT_HALF_D + 0.01, 0.06, HATCH.high - HATCH.low, 0.05, TRIM);
  }
  b.box(0, HATCH.high - 0.03, HUT_HALF_D + 0.01, HATCH.halfW * 2 + 0.06, 0.06, 0.05, TRIM);
  b.box(0, 0, 0, HUT_HALF_W * 2 - 0.1, CLERK_AT.y, HUT_HALF_D * 2 - 0.1, PINE);
  b.box(0, HATCH.low - 0.05, (COUNTER.back + COUNTER.front) / 2, HATCH.halfW * 2 + 0.16, 0.05, COUNTER.front - COUNTER.back, PINE);

  const pitch = Math.atan2(FRONT_TOP - BACK_TOP, HUT_HALF_D * 2);
  const roofY = (FRONT_TOP + BACK_TOP) / 2;
  const deep = (HUT_HALF_D * 2 + 0.4) / Math.cos(pitch);
  b.boxC(0, roofY + 0.05, 0, HUT_HALF_W * 2 + 0.36, 0.08, deep, FELT, "solid", -pitch);
  b.boxC(0, roofY + 0.18, 0, HUT_HALF_W * 2 + 0.3, 0.18, deep - 0.06, SNOW, "solid", -pitch);

  const back = -HUT_HALF_D + WALL;
  b.box(0, 0.9, back + 0.005, HUT_HALF_W * 2 - WALL * 2, BACK_TOP - 0.95, 0.01, LIT_WALL, "glow");
  for (const [row, y] of SHELVES_Y.entries()) {
    b.box(0, y - 0.03, back + 0.1, HUT_HALF_W * 2 - WALL * 2, 0.03, 0.18, PINE);
    for (let i = 0; i < ROCKETS_A_SHELF; i++)
      rocket(b, (i - (ROCKETS_A_SHELF - 1) / 2) * 0.21, y, back + 0.11, PAPERS[(i + row * 2) % PAPERS.length], row ? 0.16 : 0.2 - (i % 3) * 0.03);
  }

  b.box(-0.6, HATCH.low, 0.9, 0.36, 0.13, 0.22, TRIM);
  for (let i = 0; i < 3; i++) rocket(b, -0.7 + i * 0.1, HATCH.low + 0.05, 0.9, PAPERS[i], 0.2);
  b.box(0.62, HATCH.low, 0.86, 0.24, 0.12, 0.2, FELT);
}

export interface ClerkPlace {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** Behind the counter of a hut whose hatch looks towards (sin yaw, cos yaw), facing the customer. */
export const clerkPlace = (x: number, ground: number, z: number, yaw: number): ClerkPlace => ({
  x: x + Math.sin(yaw) * CLERK_AT.z,
  y: ground + CLERK_AT.y,
  z: z + Math.cos(yaw) * CLERK_AT.z,
  yaw: yaw + Math.PI,
});

export function dressClerk(l: Look): void {
  l.scale = 1;
  l.jacket = new THREE.Color("#e07a1c");
  l.hat = new THREE.Color("#24402b");
  l.hatType = 0;
  l.feat = (l.feat ?? 0) | FEAT.GOGGLES_UP | FEAT.MITTEN;
}

export class RocketHut {
  readonly group = new THREE.Group();
  private readonly lit = new THREE.MeshBasicMaterial({ vertexColors: true });

  constructor() {
    this.group.name = "rocket-hut";
    const solid = artMaterial("things", new THREE.MeshLambertMaterial({ vertexColors: true }));
    const bag = new GeoBag();
    build(bag);
    const made = bag.build({ solid, glow: this.lit, glass: solid, additive: solid, shade: solid });
    for (const m of made.children) m.castShadow = m.receiveShadow = (m as THREE.Mesh).material === solid;
    const board = new THREE.Mesh(
      new THREE.PlaneGeometry(HUT_HALF_W * 2, 0.55),
      artMaterial("signs", new THREE.MeshBasicMaterial({ map: signTexture("RAKETTI-RASSE", "#8a1c1c", "#ffd23a", 4) })),
    );
    board.position.set(0, 2.47, HUT_HALF_D + 0.05);
    this.group.add(made, board);
  }

  /** `power` from 0 in a power cut to 1. */
  light(power: number): void {
    this.lit.color.setScalar(0.12 + 0.88 * power);
  }
}
