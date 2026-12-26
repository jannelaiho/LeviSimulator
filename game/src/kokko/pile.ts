import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { artMaterial } from "../art/hooks";
import { hash01 } from "../npc/rng";
import { flameMaterial, flameQuad } from "../world/flame";
import type { Burn } from "./rules";

const WOODS = ["#7a5a3c", "#8d6a45", "#654a33", "#a08a6c"];
const PALLET = "#b08d5e";
const BIRCH = "#d9d2c4";
const SPRUCE = "#2f4a35";
const SKI = "#c23a2c";
const SAUSAGE = "#8a3b22";
const SEED = 0x6b;
const LEAN_LOGS = 22;
const TOP_M = 3.3;
const BASE_M = 1.7;
const CHAR = new THREE.Color("#2a2321");
const WOOD = new THREE.Color("#ffffff");
const LEFT_STANDING = 0.3;

const rnd = (i: number, k: number): number => hash01(i, k, SEED);

function tinted(geo: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute("uv");
  const c = new THREE.Color(hex);
  const n = g.getAttribute("position").count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return g;
}

/** Stands `out` metres from the middle at bearing `a` and leans in until its top is over the middle. */
function leaning(g: THREE.BufferGeometry, a: number, out: number, long: number): THREE.BufferGeometry {
  const lean = Math.asin(Math.min(0.9, (out - 0.12) / long));
  return g
    .translate(0, long / 2, 0)
    .rotateX(-lean)
    .translate(0, 0, out)
    .rotateY(a);
}

function pallet(): THREE.BufferGeometry[] {
  const slats = Array.from({ length: 5 }, (_, i) => new THREE.BoxGeometry(1.2, 0.025, 0.12).translate(0, 0.07, (i - 2) * 0.17));
  const beams = [-0.52, 0, 0.52].map((x) => new THREE.BoxGeometry(0.09, 0.1, 0.8).translate(x, 0, 0));
  return [...slats, ...beams];
}

function woodPile(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < LEAN_LOGS; i++) {
    const a = ((i + rnd(i, 1) * 0.6) / LEAN_LOGS) * Math.PI * 2;
    const long = TOP_M * (0.78 + 0.35 * rnd(i, 2));
    const r = 0.05 + 0.05 * rnd(i, 3);
    const log = new THREE.CylinderGeometry(r * 0.75, r, long, 6);
    parts.push(tinted(leaning(log, a, BASE_M * (0.8 + 0.2 * rnd(i, 4)), long), i % 5 === 0 ? BIRCH : WOODS[i % WOODS.length]));
  }
  for (let i = 0; i < 4; i++) {
    const place = (g: THREE.BufferGeometry) => leaning(g.rotateX(Math.PI / 2), i * 1.6 + 0.5, 1.45, 1.6);
    for (const g of pallet()) parts.push(tinted(place(g), PALLET));
  }
  for (let i = 0; i < 6; i++) {
    const branch = new THREE.ConeGeometry(0.34, 1.5, 6).scale(1, 1, 0.4);
    parts.push(tinted(leaning(branch, i * 1.05 + 0.2, 1.55, 1.5), SPRUCE));
  }
  for (const side of [-1, 1]) {
    const long = 2.1;
    parts.push(tinted(leaning(new THREE.BoxGeometry(0.075, long, 0.02), 0.95 + side * 0.09, 1.75, long), SKI));
  }
  return mergeGeometries(parts);
}

/** Five sticks pushed into the snow, each with a sausage over the edge of the fire. */
function sausageSticks(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    const a = (i - 2) * 0.26;
    const place = (g: THREE.BufferGeometry) => g.rotateX(-0.75).translate(0, 0, 2.75).rotateY(a);
    parts.push(tinted(place(new THREE.CylinderGeometry(0.01, 0.016, 1.5, 5).translate(0, 0.7, 0)), WOODS[0]));
    parts.push(tinted(place(new THREE.CapsuleGeometry(0.032, 0.13, 3, 7).translate(0, 1.46, 0)), SAUSAGE));
  }
  return mergeGeometries(parts);
}

const ASH_SIDES = 26;
const ASH_M = 3;

/** Bare, sooty ground where the snow has melted, laid on the slope. */
function ash(rise: (dx: number, dz: number) => number): THREE.BufferGeometry {
  const at: number[] = [];
  const colors: number[] = [];
  const mid = new THREE.Color("#1d1917");
  const rim = new THREE.Color("#a8a199");
  const corner = (i: number, k: number) => {
    const a = ((i % ASH_SIDES) / ASH_SIDES) * Math.PI * 2;
    const r = k * ASH_M * (0.8 + 0.32 * rnd(i % ASH_SIDES, 7));
    const x = Math.sin(a) * r;
    const z = Math.cos(a) * r;
    at.push(x, rise(x, z) + (k < 1 ? 0.05 : 0.01), z);
    (k > 0.8 ? rim : mid).toArray(colors, colors.length);
  };
  for (let i = 0; i < ASH_SIDES; i++) {
    corner(i, 0);
    corner(i, 0.72);
    corner(i + 1, 0.72);
    corner(i, 0.72);
    corner(i, 1);
    corner(i + 1, 1);
    corner(i, 0.72);
    corner(i + 1, 1);
    corner(i + 1, 0.72);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

/** Flames as x, y, z, width, height: the tall one in the middle and lower ones licking round the wood. */
const TONGUES = [
  [0, 0.5, 0, 1.45, 5],
  [1, 0.15, 0.5, 0.8, 3],
  [-0.9, 0.15, 0.7, 0.85, 3.3],
  [0.3, 0.15, -1.1, 0.8, 3.1],
  [-0.6, 0.1, -0.8, 0.7, 2.6],
  [0.1, 0.05, 1.35, 0.7, 2.2],
] as const;

function blaze(): THREE.BufferGeometry {
  return mergeGeometries(
    TONGUES.map(([x, y, z, r, h], i) => {
      const g = flameQuad(r, h).translate(x, y, z);
      const n = g.getAttribute("position").count;
      const extra = new Float32Array(n * 4);
      for (let k = 0; k < n; k++) extra.set([x, y, z, 0.13 + i * 0.17], k * 4);
      g.setAttribute("aExtra", new THREE.BufferAttribute(extra, 4));
      return g;
    }),
  );
}

export class Pile {
  readonly group = new THREE.Group();
  private readonly wood: THREE.Mesh;
  private readonly ash: THREE.Mesh;
  private readonly sticks: THREE.Mesh;
  private readonly flames: THREE.Mesh;
  private readonly woodMat = artMaterial("things", new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  private readonly plainMat = artMaterial("things", new THREE.MeshLambertMaterial({ vertexColors: true }));

  constructor(rise: (dx: number, dz: number) => number) {
    this.group.name = "easter-bonfire";
    this.wood = new THREE.Mesh(woodPile(), this.woodMat);
    this.wood.castShadow = true;
    this.ash = new THREE.Mesh(ash(rise), this.plainMat);
    this.ash.receiveShadow = true;
    this.sticks = new THREE.Mesh(sausageSticks(), this.plainMat);
    this.flames = new THREE.Mesh(blaze(), flameMaterial());
    this.flames.renderOrder = 5;
    this.group.add(this.wood, this.ash, this.sticks, this.flames);
  }

  show({ heat, burnt }: Burn, grilling: boolean): void {
    const sunk = 1 - (1 - LEFT_STANDING) * burnt;
    this.wood.scale.set(1 + 0.12 * burnt, sunk, 1 + 0.12 * burnt);
    this.woodMat.color.lerpColors(WOOD, CHAR, Math.min(1, burnt * 2));
    this.ash.visible = burnt > 0;
    const melted = 0.55 + 0.45 * Math.min(1, burnt * 3);
    this.ash.scale.set(melted, 1, melted);
    this.sticks.visible = grilling;
    this.flames.visible = heat > 0;
    this.flames.scale.set(0.45 + 0.55 * heat, Math.max(0.1, heat), 0.45 + 0.55 * heat);
  }

  dispose(): void {
    for (const m of [this.wood, this.ash, this.sticks, this.flames]) m.geometry.dispose();
    this.woodMat.dispose();
    this.plainMat.dispose();
    this.group.removeFromParent();
  }
}
