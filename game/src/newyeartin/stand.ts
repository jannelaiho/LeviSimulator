import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import { canvas, GeoBag, type MatClass, tex } from "../interiors/geo";
import { clamp, smooth } from "../math.ts";
import { flameMesh } from "../world/flame";
import { type Cast, DIP_S, HOOK_S, melted, POUR_S, shapeOf, SPLASH_S, turnLeft } from "./cast";
import { lumpBlobs } from "./shapes";

/** Places in the stand's own frame: metres, the front towards +z, the visitor at `FEET` looking the other way. */
export const FEET = { x: 0, z: 1 } as const;
export const HOST_AT = { x: 1.25, z: -0.75 } as const;
export const FIRE = { x: 0.68, y: 0.5, z: 0 } as const;
export const BUCKET = { x: 0.2, y: 0.3, z: 0.18 } as const;
/** What the view turns to: the ladle and the bucket, then the shadow. */
export const WORK_AT = { x: 0.3, y: 0.75, z: 0.2 } as const;
export const SHEET_AT = { x: -1.2, y: 1.15, z: -0.6 } as const;
const CANDLE = { x: -0.42, y: 1.1, z: 0.42 } as const;
const HOOK = { x: -0.57, y: 1.12, z: 0.2 } as const;
const SHEET = { x: -1.36, y: 1.32, z: -0.92, w: 1.75, h: 1.5 } as const;
/** High and wide enough to be read across the square. */
const SIGN = { y: 2.62, w: 2.3, h: 0.86 } as const;
const TWIG_TOP = 1.62;
/** x, z and radius of what stops a walker; the sheet is a row of them. */
const SOLIDS = [
  [FIRE.x, FIRE.z, 0.2],
  [BUCKET.x, BUCKET.z, 0.18],
  [CANDLE.x, CANDLE.z, 0.1],
  [1.2, 0.35, 0.2],
  ...[-0.88, -0.44, 0, 0.44, 0.88].map((x) => [SHEET.x + x, SHEET.z, 0.2]),
] as const;

const LUMP_M = 0.077;
const SHADOW_K = (CANDLE.z - SHEET.z) / (CANDLE.z - HOOK.z);
const SHADOW_X = CANDLE.x + (HOOK.x - CANDLE.x) * SHADOW_K;
const SHADOW_Y = CANDLE.y + (HOOK.y - CANDLE.y) * SHADOW_K;
const LADLE_M = 0.72;

const BIRCH = "#ddd6c6";
const LOG = "#6f4b30";
const PINE = "#a87b52";
const SOOT = "#1b1715";
const STEEL = "#98a1a6";
const TIN = "#cdd3d8";
const WATER = "#22323d";

let shared: Record<MatClass, THREE.Material> | null = null;
function paint(): Record<MatClass, THREE.Material> {
  if (shared) return shared;
  const solid = artMaterial("things", new THREE.MeshLambertMaterial({ vertexColors: true }));
  shared = { solid, glow: solid, glass: solid, additive: solid, shade: solid };
  return shared;
}

/** A horseshoe lying flat, open towards +z. */
function horseshoe(b: GeoBag, x: number, y: number, z: number, r: number, turn = 0): void {
  for (let i = 0; i <= 8; i++) {
    const a = turn + Math.PI * (-0.25 + (i / 8) * 1.5);
    b.box(x + Math.cos(a) * r, y, z - Math.sin(a) * r, r * 0.6, r * 0.28, r * 0.42, TIN, "solid", 0, a + Math.PI / 2);
  }
}

function furniture(): THREE.Group {
  const b = new GeoBag();
  b.cyl(FIRE.x, -0.05, FIRE.z, 0.17, FIRE.y + 0.04, PINE, 12, "solid", 0.94);
  b.cyl(FIRE.x, FIRE.y - 0.02, FIRE.z, 0.15, 0.02, SOOT, 12);
  for (const turn of [0, Math.PI / 3, -Math.PI / 3]) b.box(FIRE.x, FIRE.y - 0.3, FIRE.z, 0.33, 0.305, 0.022, SOOT, "solid", 0, turn);
  b.cyl(BUCKET.x, 0, BUCKET.z, 0.14, BUCKET.y, STEEL, 14, "solid", 1.2);
  b.cyl(BUCKET.x, BUCKET.y - 0.005, BUCKET.z, 0.152, 0.01, WATER, 14);
  for (const y of [0.05, 0.24]) b.cyl(BUCKET.x, y, BUCKET.z, 0.144 + y * 0.09, 0.012, "#7d868b", 14);
  b.rod([BUCKET.x - 0.17, BUCKET.y, BUCKET.z], [BUCKET.x - 0.2, BUCKET.y - 0.17, BUCKET.z + 0.05], 0.006, "#6b7277");

  b.cyl(CANDLE.x, -0.1, CANDLE.z, 0.05, CANDLE.y + 0.02, BIRCH, 8, "solid", 0.9);
  for (const [y, turn] of [
    [0.2, 0.4],
    [0.52, 2.1],
    [0.74, 4],
  ])
    b.box(CANDLE.x + Math.sin(turn) * 0.043, y, CANDLE.z + Math.cos(turn) * 0.043, 0.05, 0.02, 0.02, "#3a332c", "solid", 0, turn);
  b.cyl(CANDLE.x, CANDLE.y - 0.09, CANDLE.z, 0.075, 0.015, STEEL, 12);
  b.cyl(CANDLE.x, CANDLE.y - 0.08, CANDLE.z, 0.028, 0.07, "#f0e6cf", 8);
  b.rod([CANDLE.x, 0.86, CANDLE.z], [HOOK.x - 0.13, 1.3, HOOK.z + 0.05], 0.013, LOG, 5, "solid", 0.8);
  b.rod([HOOK.x - 0.13, 1.3, HOOK.z + 0.05], [HOOK.x - 0.08, TWIG_TOP - 0.02, HOOK.z + 0.01], 0.01, LOG, 5, "solid", 0.8);
  b.rod([HOOK.x - 0.08, TWIG_TOP - 0.02, HOOK.z + 0.01], [HOOK.x, TWIG_TOP, HOOK.z], 0.007, LOG);

  for (const side of [-1, 1]) {
    const x = SHEET.x + side * (SHEET.w / 2 + 0.05);
    b.rod([x, -0.2, SHEET.z - 0.03], [x + side * 0.02, SIGN.y + SIGN.h / 2 + 0.06, SHEET.z - 0.03], 0.035, BIRCH, 7);
    b.sphere(x, 0.03, SHEET.z - 0.03, 0.2, "#eef2f6", 8, "solid", 0.5);
  }
  b.rod([SHEET.x - SHEET.w / 2 - 0.16, 2.12, SHEET.z - 0.03], [SHEET.x + SHEET.w / 2 + 0.16, 2.12, SHEET.z - 0.03], 0.026, BIRCH, 7);
  for (const k of [-0.42, -0.14, 0.14, 0.42]) b.box(SHEET.x + SHEET.w * k, 2.05, SHEET.z, 0.03, 0.1, 0.02, LOG);
  b.box(SHEET.x, SIGN.y - SIGN.h / 2 - 0.03, SHEET.z - 0.01, SIGN.w + 0.06, SIGN.h + 0.06, 0.03, LOG);

  b.cyl(1.2, -0.05, 0.35, 0.18, 0.5, LOG, 10);
  b.cyl(1.2, 0.45, 0.35, 0.172, 0.012, "#c9a878", 10);
  for (const [x, z, turn] of [
    [1.13, 0.29, 0.4],
    [1.27, 0.31, 2.2],
    [1.19, 0.44, 4.1],
  ])
    horseshoe(b, x, 0.464, z, 0.034, turn);
  const g = b.build(paint());
  for (const m of g.children) m.castShadow = m.receiveShadow = true;
  return g;
}

function clothTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 220);
  const [x, y] = [((SHADOW_X - SHEET.x) / SHEET.w + 0.5) * 256, (0.5 - (SHADOW_Y - SHEET.y) / SHEET.h) * 220];
  const light = g.createRadialGradient(x, y, 8, x, y, 170);
  light.addColorStop(0, "#ffe6ae");
  light.addColorStop(0.45, "#efc27c");
  light.addColorStop(1, "#8f6a48");
  g.fillStyle = light;
  g.fillRect(0, 0, 256, 220);
  g.strokeStyle = "#7a553633";
  g.lineWidth = 3;
  for (const fold of [22, 61, 188, 236]) {
    g.beginPath();
    g.moveTo(fold, 0);
    g.quadraticCurveTo(fold + 7, 110, fold - 3, 220);
    g.stroke();
  }
  return tex(c);
}

function nameTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(512, 192);
  g.fillStyle = "#5a2430";
  g.fillRect(0, 0, 512, 192);
  g.strokeStyle = g.fillStyle = "#f7e6bd";
  g.lineWidth = 5;
  g.strokeRect(9, 9, 494, 174);
  g.lineWidth = 24;
  g.beginPath();
  g.arc(88, 88, 42, Math.PI * 0.78, Math.PI * 2.22);
  g.stroke();
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = 'bold 122px "Trebuchet MS", Arial, sans-serif';
  g.fillText("TINA", 322, 76, 320);
  g.font = 'bold 40px "Trebuchet MS", Arial, sans-serif';
  g.fillText("New Year's tin", 322, 153, 320);
  return tex(c);
}

/** Held at the origin and reaching along +z, the bowl at the far end. */
class Ladle {
  readonly group = new THREE.Group();
  private readonly shoe: THREE.Group;
  private readonly pool: THREE.Group;
  private readonly bowl = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly roll = new THREE.Quaternion();
  private static readonly AHEAD = new THREE.Vector3(0, 0, 1);

  constructor() {
    const b = new GeoBag();
    b.rod([0, 0, -0.1], [0, 0, 0.26], 0.017, "#a9763f", 7);
    b.rod([0, 0, 0.26], [0, 0, LADLE_M - 0.07], 0.008, "#4a4d50", 5);
    b.cyl(0, -0.055, LADLE_M, 0.05, 0.055, "#4a4d50", 12, "solid", 1.5);
    b.cyl(0, -0.002, LADLE_M, 0.068, 0.004, SOOT, 12);
    const shoe = new GeoBag();
    horseshoe(shoe, 0, 0, 0, 0.042);
    this.shoe = shoe.build(paint());
    this.shoe.position.set(0, 0.002, LADLE_M);
    const pool = new GeoBag();
    pool.cyl(0, 0, 0, 0.066, 0.006, "#eef2f5", 12);
    this.pool = pool.build(paint());
    this.pool.position.set(0, 0.002, LADLE_M);
    this.group.add(b.build(paint()), this.shoe, this.pool);
    this.group.visible = false;
  }

  /** From `hand` out over the fire, and at the tipping over the bucket; all in the stand's frame. */
  hold(hand: THREE.Vector3, c: Cast): THREE.Vector3 {
    const over = smooth(clamp(c.out / 0.45, 0, 1));
    const tip = smooth(clamp((c.out - 0.3) / 0.4, 0, 1));
    const { to, bowl, group, shoe, pool } = this;
    to.set(FIRE.x + (BUCKET.x - FIRE.x) * over, 0.86 - 0.16 * over + 0.1 * Math.sin(over * Math.PI), FIRE.z + (BUCKET.z - FIRE.z) * over)
      .sub(hand)
      .normalize();
    group.position.copy(hand);
    group.quaternion.setFromUnitVectors(Ladle.AHEAD, to).multiply(this.roll.setFromAxisAngle(Ladle.AHEAD, tip * 1.9));
    const m = melted(c);
    const left = 1 - tip;
    shoe.visible = m < 0.97 && left === 1;
    shoe.scale.set(1 + 0.25 * m, 1 - 0.85 * m, 1 + 0.25 * m);
    pool.visible = m > 0.05 && left > 0.03;
    const wide = Math.sqrt(m) * left;
    pool.scale.set(wide, 1, wide);
    return bowl.copy(to).multiplyScalar(LADLE_M).add(hand);
  }
}

export class TinStand {
  readonly group = new THREE.Group();
  readonly ladle = new Ladle();
  private readonly fire = flameMesh(0.13, 0.42, 0.37);
  private readonly candle = flameMesh(0.03, 0.14, -0.6);
  private readonly cloth: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly board: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly shade = new THREE.MeshBasicMaterial({ color: "#3a2517" });
  private readonly shadow = new THREE.Mesh(new THREE.BufferGeometry(), this.shade);
  private readonly lump = new THREE.Mesh(new THREE.BufferGeometry(), paint().solid);
  private readonly thread: THREE.Mesh;
  private readonly stream: THREE.Mesh;
  private readonly flat = new THREE.Matrix4();
  private readonly turn = new THREE.Matrix4();
  private seed = -1;

  constructor() {
    this.group.name = "new-years-tin";
    this.cloth = new THREE.Mesh(new THREE.PlaneGeometry(SHEET.w, SHEET.h), new THREE.MeshBasicMaterial({ map: clothTexture(), side: THREE.DoubleSide }));
    this.cloth.position.set(SHEET.x, SHEET.y, SHEET.z);
    this.board = new THREE.Mesh(new THREE.PlaneGeometry(SIGN.w, SIGN.h), artMaterial("signs", new THREE.MeshBasicMaterial({ map: nameTexture() })));
    this.board.position.set(SHEET.x, SIGN.y, SHEET.z + 0.016);
    this.fire.position.set(FIRE.x, FIRE.y, FIRE.z);
    this.candle.position.set(CANDLE.x, CANDLE.y - 0.015, CANDLE.z);
    const thread = new GeoBag();
    thread.cyl(0, 0, 0, 0.0025, 1, "#e8dcc0", 4);
    const stream = new GeoBag();
    stream.cyl(0, 0, 0, 0.011, 1, "#f4f7fa", 6, "solid", 0.6);
    this.thread = thread.build(paint()).children[0] as THREE.Mesh;
    this.stream = stream.build(paint()).children[0] as THREE.Mesh;
    this.thread.matrixAutoUpdate = this.stream.matrixAutoUpdate = true;
    this.shadow.matrixAutoUpdate = false;
    this.lump.castShadow = false;
    this.thread.visible = this.stream.visible = this.shadow.visible = this.lump.visible = false;
    this.group.add(furniture(), this.cloth, this.board, this.fire, this.candle, this.thread, this.stream, this.shadow, this.lump, this.ladle.group);
  }

  /** The stand's solids in the world as `setThinSolids` takes them, for a stand at `x`, `z` turned by `yaw`. */
  static solids(x: number, z: number, yaw: number): number[] {
    const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
    return SOLIDS.flatMap(([lx, lz, r]) => [x + lx * c + lz * s, z - lx * s + lz * c, r, 0, 0]);
  }

  private cool(seed: number): void {
    if (seed === this.seed) return;
    this.seed = seed;
    const b = new GeoBag();
    for (const q of lumpBlobs(shapeOf(seed), seed)) b.sphere(q.x, q.y, q.z, q.r, TIN, q.r < 0.08 ? 4 : 7, "solid", q.tall);
    const { geometry } = b.build(paint()).children[0] as THREE.Mesh;
    this.lump.geometry.dispose();
    this.lump.geometry = this.shadow.geometry = geometry;
    this.lump.scale.setScalar(LUMP_M);
  }

  /** `hand` is the caster's right hand in the stand's frame, or null when they are not seen. */
  show(c: Cast | null, hand: THREE.Vector3 | null): void {
    const { ladle, stream, lump, shadow, thread } = this;
    ladle.group.visible = !!c && !!hand && c.out < POUR_S + 0.2;
    stream.visible = false;
    lump.visible = shadow.visible = thread.visible = !!c && c.out >= DIP_S + 0.4;
    if (!c) return;
    if (ladle.group.visible) {
      const bowl = ladle.hold(hand!, c);
      if (c.out > SPLASH_S - 0.12 && c.out < SPLASH_S + 0.4) {
        stream.visible = true;
        stream.position.set(BUCKET.x, BUCKET.y, BUCKET.z);
        stream.scale.set(1, Math.max(0.05, bowl.y - 0.03 - BUCKET.y), 1);
      }
    }
    if (!lump.visible) return;
    this.cool(c.seed);
    const hung = hand ? smooth(clamp((c.out - (HOOK_S - 0.5)) / 0.5, 0, 1)) : 1;
    lump.position.set(HOOK.x, HOOK.y, HOOK.z);
    if (hung < 1) lump.position.lerp(hand!, 1 - hung);
    const a = turnLeft(c.out);
    lump.rotation.y = a;
    thread.visible = shadow.visible = hung === 1;
    if (hung < 1) return;
    thread.position.set(HOOK.x, HOOK.y, HOOK.z);
    thread.scale.y = TWIG_TOP - HOOK.y;
    const k = SHADOW_K * LUMP_M;
    this.flat.makeScale(k, k, 0.004).setPosition(SHADOW_X, SHADOW_Y, SHEET.z + 0.02);
    shadow.matrix.multiplyMatrices(this.flat, this.turn.makeRotationY(a));
    shadow.matrixWorldNeedsUpdate = true;
  }

  dispose(): void {
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    for (const m of [this.cloth.material, this.board.material]) {
      m.map?.dispose();
      m.dispose();
    }
    this.shade.dispose();
    this.group.removeFromParent();
  }
}
