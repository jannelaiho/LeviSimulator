import * as THREE from "three";
import { WEAPONS, type WeaponId } from "../combat/weapons";
import { lootWeaponModel } from "../loot/models";
import type { Look, Pose } from "../npc/rig";
import { FARM, newArmFrame, newBodyFrame, placeArm, placeFigure } from "../npc/skeleton";
import type { Avatar } from "./avatar";
import type { World } from "../types";
import { PUFF_UP_M, SnowPuffs } from "../fx/snowPuff";
import { landingNormal, landingY, landsInSnow, thrownIntoSide } from "../world/landing";
import { PROJ_G, THROW_DRAG, throwVelocity } from "./throwArc";
import { propPhysicsRegistry } from "../world/propPhysics";
import type { Knockable } from "../world/props";
import type { WeaponModel } from "./weaponViewTypes";
export type { WeaponModel } from "./weaponViewTypes";

const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const BODY = newBodyFrame(),
  RIGHT = newArmFrame(),
  LEFT = newArmFrame();
const mats = new Map<string, THREE.Material>();
const mat = (c: string, o?: { opacity?: number; basic?: boolean }): THREE.Material => {
  const k = c + (o?.opacity ?? "") + (o?.basic ? "b" : "");
  let m = mats.get(k);
  if (!m) {
    m = o?.basic
      ? new THREE.MeshBasicMaterial({ color: c })
      : new THREE.MeshLambertMaterial({ color: c, transparent: o?.opacity !== undefined, opacity: o?.opacity ?? 1 });
    mats.set(k, m);
  }
  return m;
};
const mesh = (g: THREE.BufferGeometry, c: string, x = 0, y = 0, z = 0, o?: { opacity?: number; basic?: boolean }): THREE.Mesh => {
  const m = new THREE.Mesh(g, mat(c, o));
  m.position.set(x, y, z);
  return m;
};

const ALONG_FOREARM = new THREE.Vector3(0, -1, 0);

function poleModel(g: THREE.Group, Y: THREE.Vector3): WeaponModel {
  g.add(mesh(new THREE.CylinderGeometry(0.011, 0.011, 1.25, 6), "#8a8f96", 0, 0.625));
  g.add(mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.16, 6), "#1a1a1a", 0, 0.08));
  g.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.01, 10), "#e33", 0, 1.13));
  return { obj: g, grip: new THREE.Vector3(0, 0.07, 0), axis: Y, rest: "lean" };
}

function skiModel(g: THREE.Group, Y: THREE.Vector3): WeaponModel {
  g.add(mesh(new THREE.BoxGeometry(0.08, 1.6, 0.022), "#d8262a", 0, 0.8));
  const tip = mesh(new THREE.BoxGeometry(0.08, 0.16, 0.022), "#d8262a", 0, 1.66, 0.03);
  tip.rotation.x = -0.5;
  g.add(tip, mesh(new THREE.BoxGeometry(0.085, 0.3, 0.05), "#222", 0, 0.75, -0.03));
  return { obj: g, grip: new THREE.Vector3(0, 0.12, 0), axis: Y, rest: "lean" };
}

function shovelModel(g: THREE.Group, Y: THREE.Vector3): WeaponModel {
  g.add(mesh(new THREE.CylinderGeometry(0.016, 0.016, 1.05, 6), "#3b3b40", 0, 0.55));
  g.add(mesh(new THREE.BoxGeometry(0.13, 0.03, 0.03), "#222", 0, 0.03));
  g.add(mesh(new THREE.BoxGeometry(0.4, 0.44, 0.03), "#1f6fd8", 0, 1.28, 0.02));
  return { obj: g, grip: new THREE.Vector3(0, 0.05, 0), axis: Y, rest: "lean" };
}

function bottleModel(g: THREE.Group, Y: THREE.Vector3): WeaponModel {
  g.add(mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.18, 10), "#3a6b2a", 0, 0.2, 0, { opacity: 0.75 }));
  g.add(mesh(new THREE.CylinderGeometry(0.013, 0.02, 0.1, 8), "#3a6b2a", 0, 0.07, 0, { opacity: 0.75 }));
  g.add(mesh(new THREE.CylinderGeometry(0.037, 0.037, 0.07, 10), "#e9e2c8", 0, 0.2));
  return { obj: g, grip: new THREE.Vector3(0, 0.05, 0), axis: Y, rest: "flat" };
}

function fishModel(g: THREE.Group, Y: THREE.Vector3): WeaponModel {
  const body = mesh(new THREE.SphereGeometry(1, 10, 8), "#8fa3ad", 0, 0.24);
  body.scale.set(0.055, 0.2, 0.032);
  const tail = mesh(new THREE.ConeGeometry(0.06, 0.08, 4), "#7d8f99", 0, 0.05);
  tail.rotation.x = Math.PI;
  tail.scale.z = 0.3;
  g.add(body, tail, mesh(new THREE.SphereGeometry(0.008, 6, 4), "#111", 0.03, 0.38, 0.018));
  return { obj: g, grip: new THREE.Vector3(0, 0.03, 0), axis: Y, rest: "flat" };
}

function chickenModel(g: THREE.Group, Y: THREE.Vector3): WeaponModel {
  const body = mesh(new THREE.SphereGeometry(1, 10, 8), "#f5d21a", 0, 0.24);
  body.scale.set(0.07, 0.15, 0.07);
  g.add(body, mesh(new THREE.SphereGeometry(0.05, 10, 8), "#f5d21a", 0, 0.42));
  g.add(mesh(new THREE.BoxGeometry(0.012, 0.05, 0.06), "#e0201a", 0, 0.48));
  const beak = mesh(new THREE.ConeGeometry(0.018, 0.05, 6), "#f08a10", 0, 0.42, -0.06);
  beak.rotation.x = -Math.PI / 2;
  g.add(beak, mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.12, 5), "#f08a10", 0, 0.06));
  return { obj: g, grip: new THREE.Vector3(0, 0.02, 0), axis: Y, rest: "flat" };
}

function baguetteModel(g: THREE.Group, Y: THREE.Vector3): WeaponModel {
  g.add(mesh(new THREE.CapsuleGeometry(0.035, 0.58, 4, 8), "#d9a45a", 0, 0.33));
  for (let i = 0; i < 4; i++) {
    const cut = mesh(new THREE.BoxGeometry(0.05, 0.012, 0.01), "#f2d7a0", 0, 0.16 + i * 0.12, -0.034);
    cut.rotation.z = 0.5;
    g.add(cut);
  }
  return { obj: g, grip: new THREE.Vector3(0, 0.06, 0), axis: Y, rest: "flat" };
}

function snowballModel(g: THREE.Group, Y: THREE.Vector3): WeaponModel {
  g.add(mesh(new THREE.IcosahedronGeometry(0.075, 1), "#f4f8ff"));
  return { obj: g, grip: new THREE.Vector3(0, 0, 0), axis: Y, rest: "flat" };
}

function chairModel(g: THREE.Group): WeaponModel {
  const wood = "#8a5a32";
  g.add(mesh(new THREE.BoxGeometry(0.44, 0.04, 0.42), wood, 0, 0.45));
  for (const [x, z] of [
    [-0.19, -0.18],
    [0.19, -0.18],
    [-0.19, 0.18],
    [0.19, 0.18],
  ])
    g.add(mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.45, 5), "#333", x, 0.225, z));
  g.add(mesh(new THREE.BoxGeometry(0.44, 0.42, 0.035), wood, 0, 0.7, 0.2));
  return { obj: g, grip: new THREE.Vector3(0, 0.9, 0.2), axis: new THREE.Vector3(0, -1, -0.3).normalize(), rest: "stand" };
}

function rifleModel(g: THREE.Group, Y: THREE.Vector3): WeaponModel {
  const wood = "#6b4423",
    steel = "#2b2d31";
  const stock = mesh(new THREE.BoxGeometry(0.045, 0.3, 0.1), wood, 0, -0.17, 0.025);
  const butt = mesh(new THREE.BoxGeometry(0.05, 0.04, 0.13), "#1c1c1c", 0, -0.33, 0.03);
  const grip = mesh(new THREE.BoxGeometry(0.04, 0.08, 0.06), wood, 0, -0.03, 0.06);
  const fore = mesh(new THREE.BoxGeometry(0.045, 0.42, 0.05), wood, 0, 0.24, 0.012);
  const recv = mesh(new THREE.BoxGeometry(0.04, 0.22, 0.045), steel, 0, 0.08, -0.02);
  const barrel = mesh(new THREE.CylinderGeometry(0.009, 0.011, 0.56, 8), steel, 0, 0.63, -0.02);
  const scope = mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.3, 10), "#141414", 0, 0.12, -0.075);
  const bell = mesh(new THREE.CylinderGeometry(0.025, 0.019, 0.06, 10), "#141414", 0, 0.29, -0.075);
  const bolt = mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.06, 6), steel, 0.04, 0.02, -0.02);
  bolt.rotation.z = Math.PI / 2;
  g.add(stock, butt, grip, fore, recv, barrel, scope, bell, bolt);
  return {
    obj: g,
    grip: new THREE.Vector3(0, -0.03, 0.04),
    axis: Y,
    rest: "flat",
    hold: ALONG_FOREARM,
    muzzle: new THREE.Vector3(0, 0.91, -0.02),
    twoHand: true,
  };
}

function shotgunModel(g: THREE.Group, Y: THREE.Vector3): WeaponModel {
  const wood = "#4a3020",
    steel = "#232427";
  const stock = mesh(new THREE.BoxGeometry(0.045, 0.28, 0.1), wood, 0, -0.16, 0.03);
  const grip = mesh(new THREE.BoxGeometry(0.04, 0.08, 0.06), wood, 0, -0.03, 0.06);
  const recv = mesh(new THREE.BoxGeometry(0.045, 0.2, 0.06), steel, 0, 0.08, -0.005);
  const barrel = mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.52, 8), steel, 0, 0.44, -0.02);
  const tube = mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.4, 8), steel, 0, 0.38, 0.012);
  const pump = mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.14, 8), "#3a2a1e", 0, 0.32, 0.012);
  g.add(stock, grip, recv, barrel, tube, pump);
  return {
    obj: g,
    grip: new THREE.Vector3(0, -0.03, 0.04),
    axis: Y,
    rest: "flat",
    hold: ALONG_FOREARM,
    muzzle: new THREE.Vector3(0, 0.7, -0.02),
    twoHand: true,
  };
}

function flaregunModel(g: THREE.Group, Y: THREE.Vector3): WeaponModel {
  const body = mesh(new THREE.BoxGeometry(0.035, 0.12, 0.05), "#ff6a10", 0, 0.05, -0.01);
  const barrel = mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.14, 10), "#ff7a1a", 0, 0.13, -0.02);
  const grip = mesh(new THREE.BoxGeometry(0.032, 0.05, 0.1), "#e85a08", 0, -0.0, 0.05);
  grip.rotation.x = -0.25;
  g.add(body, barrel, grip);
  return { obj: g, grip: new THREE.Vector3(0, 0, 0.03), axis: Y, rest: "flat", hold: ALONG_FOREARM, muzzle: new THREE.Vector3(0, 0.2, -0.02) };
}

function pistolModel(g: THREE.Group, Y: THREE.Vector3): WeaponModel {
  const slide = mesh(new THREE.BoxGeometry(0.03, 0.17, 0.045), "#1c1d20", 0, 0.08, -0.012);
  const frame = mesh(new THREE.BoxGeometry(0.028, 0.12, 0.03), "#25272b", 0, 0.05, 0.012);
  const grip = mesh(new THREE.BoxGeometry(0.03, 0.05, 0.11), "#2b2a28", 0, -0.0, 0.05);
  grip.rotation.x = -0.25;
  g.add(slide, frame, grip);
  return {
    obj: g,
    grip: new THREE.Vector3(0, 0, 0.03),
    axis: Y,
    rest: "flat",
    hold: new THREE.Vector3(0.174, -0.941, 0.291).normalize(),
    muzzle: new THREE.Vector3(0, 0.17, -0.012),
  };
}

function signModel(g: THREE.Group, Y: THREE.Vector3): WeaponModel {
  g.add(mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.45, 6), "#9aa0a6", 0, 0.72));
  const plate = mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.02, 8), "#d21a1a", 0, 1.55);
  plate.rotation.x = Math.PI / 2;
  g.add(plate, mesh(new THREE.BoxGeometry(0.3, 0.06, 0.005), "#fff", 0, 1.55, -0.012));
  return { obj: g, grip: new THREE.Vector3(0, 0.12, 0), axis: Y, rest: "lean" };
}

export function shareShapes(root: THREE.Object3D): void {
  root.traverse((o) => {
    const g = (o as THREE.Mesh).geometry;
    if (g) g.userData.shared = true;
  });
}

const built = new Map<WeaponId, WeaponModel>();

export function weaponModel(id: WeaponId): WeaponModel {
  let t = built.get(id);
  if (!t) {
    built.set(id, (t = buildWeapon(id)));
    shareShapes(t.obj);
  }
  return { ...t, obj: t.obj.clone() };
}

function buildWeapon(id: WeaponId): WeaponModel {
  const g = new THREE.Group();
  const Y = new THREE.Vector3(0, 1, 0);
  switch (id) {
    case "pole":
      return poleModel(g, Y);
    case "ski":
      return skiModel(g, Y);
    case "shovel":
      return shovelModel(g, Y);
    case "bottle":
      return bottleModel(g, Y);
    case "fish":
      return fishModel(g, Y);
    case "chicken":
      return chickenModel(g, Y);
    case "baguette":
      return baguetteModel(g, Y);
    case "snowball":
      return snowballModel(g, Y);
    case "chair":
      return chairModel(g);
    case "rifle":
      return rifleModel(g, Y);
    case "shotgun":
      return shotgunModel(g, Y);
    case "flaregun":
      return flaregunModel(g, Y);
    case "pistol":
      return pistolModel(g, Y);
    case "sign":
      return signModel(g, Y);
    default:
      return lootWeaponModel(id);
  }
}

const LEAN = 0.32;
const LEAN_DEEP_M = 0.12;
const FLAT_UP_M = 0.05;
/** In the bargain bin, above the ground. */
export const BIN_UP_M = 0.47;
const TILT = { lean: LEAN, flat: Math.PI / 2, stand: 0 } as const;
const BASE = { lean: -LEAN_DEEP_M, flat: FLAT_UP_M, stand: 0 } as const;

export function restAt(m: WeaponModel, world: World, x: number, z: number, yaw: number): THREE.Group {
  const outer = new THREE.Group();
  outer.position.set(x, world.heightAt(x, z), z);
  outer.rotation.y = yaw;
  m.obj.rotation.x = TILT[m.rest];
  m.obj.position.y = BASE[m.rest];
  outer.add(m.obj);
  return outer;
}

interface Projectile {
  w: WeaponId;
  obj: THREE.Group;
  p: THREE.Vector3;
  v: THREE.Vector3;
  age: number;
  spinAxis: THREE.Vector3;
  spinRate: number;
  drag: number;
  phase: "fly" | "slide" | "rest";
  restT: number;
  ghost?: boolean;
}

export interface ProjectileHit {
  w: WeaponId;
  x: number;
  y: number;
  z: number;
  fx: number;
  fz: number;
  surface?: "snow" | "hard" | "body";
  broke?: boolean;
}

interface Shard {
  m: THREE.Mesh;
  v: THREE.Vector3;
  w: THREE.Vector3;
  t: number;
  rest: boolean;
}
const SHARDS = 40;
const SHARD_LIFE = 14;
const DRAG = THROW_DRAG;
const OFF_THE_EDGE_M = 0.4;

const DIR = new THREE.Vector3(0, -0.55, -1).normalize();
const Q = new THREE.Quaternion();
const M = new THREE.Matrix4();
const V = new THREE.Vector3();
const N = new THREE.Vector3();
const P0 = new THREE.Vector3();
const NEAR: Knockable[] = [];

function handFrame(x: number, y: number, z: number, yaw: number, pose: Pose, look: Look): void {
  const m = placeFigure(BODY, x, y, z, yaw, pose, look);
  placeArm(RIGHT, BODY.torso, m.pose, false, look.bulk ?? 1, m);
  placeArm(LEFT, BODY.torso, m.pose, true, look.bulk ?? 1, m);
}

const GA = new THREE.Vector3(),
  GU = new THREE.Vector3(),
  GX = new THREE.Vector3(),
  GZ = new THREE.Vector3(),
  GF = new THREE.Vector3(),
  GL = new THREE.Vector3(),
  GH = new THREE.Vector3();
function placeHeld(h: Holder, pose: Pose, look: Look, aimAt: THREE.Vector3 | null = null, aimK = 0): void {
  const mat = h.holder.matrix;
  mat.copy(RIGHT.fore).multiply(M.makeTranslation(0, -FARM - 0.03, -0.01));
  h.holder.matrixWorldNeedsUpdate = true;
  if (!h.m.hold) return;
  GH.setFromMatrixPosition(mat);
  GA.copy(h.m.hold).transformDirection(RIGHT.fore);
  GF.set(0, 0, -1).transformDirection(BODY.root);
  if (h.m.twoHand) {
    GL.set(0, -FARM - 0.03, 0)
      .applyMatrix4(LEFT.fore)
      .sub(GH);
    const sc = look.scale ?? 1;
    const len = GL.length() / sc;
    if (len > 0.12 && len < 0.6 && GL.dot(GF) > 0) GA.copy(GL).normalize();
  } else {
    GA.addScaledVector(GF, 0.8 * (1 - Math.max(0, GA.dot(GF)))).normalize();
    if (aimAt && aimK > 0) {
      GX.copy(aimAt).sub(GH);
      if (GX.lengthSq() > 1) {
        GX.normalize();
        const ang = Math.acos(Math.max(-1, Math.min(1, GA.dot(GX))));
        const t = Math.min(1, ang > 0.87 ? 0.87 / ang : 1) * Math.min(1, aimK);
        if (ang > 1e-4) GA.lerp(GX, t).normalize();
      }
    }
  }
  GU.set(0, 1, 0).transformDirection(BODY.root);
  GU.addScaledVector(GA, -GU.dot(GA));
  if (GU.lengthSq() < 1e-4) GU.copy(GF).addScaledVector(GA, -GF.dot(GA));
  GU.normalize();
  GZ.copy(GU).negate();
  GX.crossVectors(GA, GZ);
  const sc = look.scale ?? 1;
  mat
    .makeBasis(GX, GA, GZ)
    .scale(_s.set(sc, sc, sc))
    .setPosition(GH);
}

/** Where a thing stands or leans that a hand reaches for. */
export interface Stood {
  w: WeaponId;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

const SHAFT_M = 1.1;
const S_REST = new THREE.Quaternion(),
  S_HELD = new THREE.Quaternion(),
  S_ON = new THREE.Vector3(),
  S_POINT = new THREE.Vector3(),
  S_HAND = new THREE.Vector3(),
  S_AT = new THREE.Vector3(),
  S_SIZE = new THREE.Vector3(),
  S_M = new THREE.Matrix4(),
  S_E = new THREE.Euler();

/** Between standing on the ground and being held: the hand takes the thing where it is and slides to the grip. Without `stood` it stands under the hand. */
export function placeBetween(h: Holder, k: number, stood: Stood | null, footY: number, yaw: number): void {
  const mat = h.holder.matrix;
  const { obj, grip, rest } = h.m;
  S_HAND.setFromMatrixPosition(mat);
  obj.updateMatrix();
  S_M.multiplyMatrices(mat, obj.matrix).decompose(S_AT, S_HELD, S_SIZE);
  S_REST.setFromEuler(S_E.set(TILT[rest], stood ? stood.yaw : yaw + Math.PI, 0, "YXZ"));
  const baseY = (stood ? stood.y : footY) + BASE[rest];
  S_ON.copy(grip);
  if (rest === "lean") S_ON.y = Math.min(SHAFT_M, Math.max(grip.y, (S_HAND.y - baseY) / Math.cos(LEAN)));
  if (stood)
    S_POINT.copy(S_ON)
      .applyQuaternion(S_REST)
      .add(S_AT.set(stood.x, baseY, stood.z))
      .lerp(S_HAND, k);
  else S_POINT.copy(S_HAND);
  S_REST.slerp(S_HELD, k);
  S_SIZE.setScalar(1 + (S_SIZE.x - 1) * k);
  S_ON.lerp(grip, k).multiply(S_SIZE).applyQuaternion(S_REST);
  S_AT.copy(S_POINT).sub(S_ON);
  mat.compose(S_AT, S_REST, S_SIZE).multiply(S_M.copy(obj.matrix).invert());
}

export interface Holder {
  id: WeaponId;
  m: WeaponModel;
  holder: THREE.Group;
}

export class WeaponView {
  get heldItem(): Holder | null {
    return this.held;
  }
  readonly group = new THREE.Group();
  private held: Holder | null = null;
  private others = new Map<number, Holder>();
  private projectiles: Projectile[] = [];
  readonly indoor = new THREE.Group();
  private indoorHeld = new Map<number, Holder>();

  constructor(
    scene: THREE.Scene,
    private world: World,
    private avatar: Avatar,
  ) {
    this.group.name = "weapons";
    scene.add(this.group);
  }

  aimAt: THREE.Vector3 | null = null;
  aimK = 0;

  /** Where the thing in my hand stood, or where it is being stood. */
  stood: Stood | null = null;

  updateHeld(id: WeaponId | null, visible: boolean, yaw: number, carried = 1): void {
    if (this.held && this.held.id !== id) {
      this.group.remove(this.held.holder);
      this.held = null;
    }
    if (!id) return;
    if (!this.held) this.held = this.makeHolder(id);
    const h = this.held.holder;
    h.visible = visible && this.avatar.root.visible;
    if (!h.visible) return;
    this.rightHand(yaw);
    const av = this.avatar;
    placeHeld(this.held, av.pose, av.look, this.aimAt, this.aimK);
    if (carried < 1 && this.stood?.w === id) placeBetween(this.held, carried, this.stood, av.root.position.y, yaw);
  }

  muzzlePos(out: THREE.Vector3): THREE.Vector3 | null {
    const h = this.held;
    if (!h || !h.m.muzzle || !h.holder.visible) return null;
    h.m.obj.updateMatrix();
    return out.copy(h.m.muzzle).applyMatrix4(h.m.obj.matrix).applyMatrix4(h.holder.matrix);
  }
  hideHeld(): void {
    if (this.held) this.held.holder.visible = false;
  }

  barrelDir(out: THREE.Vector3): THREE.Vector3 | null {
    const h = this.held;
    if (!h || !h.m.muzzle || !h.holder.visible) return null;
    h.m.obj.updateMatrix();
    return out.set(0, 1, 0).transformDirection(h.m.obj.matrix).transformDirection(h.holder.matrix);
  }
  otherMuzzle(pid: number, out: THREE.Vector3): THREE.Vector3 | null {
    const h = this.others.get(pid);
    if (!h || !h.m.muzzle || !h.holder.visible) return null;
    h.m.obj.updateMatrix();
    return out.copy(h.m.muzzle).applyMatrix4(h.m.obj.matrix).applyMatrix4(h.holder.matrix);
  }

  handPos(out: THREE.Vector3, yaw: number): THREE.Vector3 {
    this.rightHand(yaw);
    return out.set(0, -FARM - 0.03, 0).applyMatrix4(RIGHT.fore);
  }

  handOf(out: THREE.Vector3, x: number, y: number, z: number, yaw: number, pose: Pose, look: Look): THREE.Vector3 {
    handFrame(x, y, z, yaw, pose, look);
    return out.set(0, -FARM - 0.03, 0).applyMatrix4(RIGHT.fore);
  }

  private rightHand(yaw: number): void {
    const av = this.avatar;
    handFrame(av.root.position.x, av.root.position.y, av.root.position.z, yaw, av.pose, av.look);
  }

  updateIndoor(fig: number, id: WeaponId | null, x: number, y: number, z: number, yaw: number, pose: Pose, look: Look): void {
    let o = this.indoorHeld.get(fig);
    if (o && o.id !== id) {
      this.indoor.remove(o.holder);
      this.indoorHeld.delete(fig);
      o = undefined;
    }
    if (!id) return;
    if (!o) this.indoorHeld.set(fig, (o = this.makeHolder(id, this.indoor)));
    handFrame(x, y, z, yaw, pose, look);
    o.holder.visible = true;
    placeHeld(o, pose, look);
  }

  pruneIndoor(seen: Set<number>): void {
    for (const [fig, o] of this.indoorHeld) {
      if (seen.has(fig)) continue;
      this.indoor.remove(o.holder);
      this.indoorHeld.delete(fig);
    }
  }

  private makeHolder(id: WeaponId, parent: THREE.Group = this.group): Holder {
    const m = weaponModel(id);
    const holder = new THREE.Group();
    holder.matrixAutoUpdate = false;
    if (m.hold) Q.identity();
    else Q.setFromUnitVectors(m.axis, DIR);
    m.obj.quaternion.copy(Q);
    m.obj.position.copy(m.grip).applyQuaternion(Q).multiplyScalar(-1);
    holder.add(m.obj);
    parent.add(holder);
    return { id, m, holder };
  }

  updateOther(
    pid: number,
    id: WeaponId | null,
    x: number,
    y: number,
    z: number,
    yaw: number,
    pose: Pose,
    look: Look,
    out?: THREE.Vector3,
    carried = 1,
  ): boolean {
    let o = this.others.get(pid);
    if (o && o.id !== id) {
      this.group.remove(o.holder);
      this.others.delete(pid);
      o = undefined;
    }
    if (!id) return false;
    if (!o) this.others.set(pid, (o = this.makeHolder(id)));
    handFrame(x, y, z, yaw, pose, look);
    o.holder.visible = true;
    placeHeld(o, pose, look);
    if (carried < 1) placeBetween(o, carried, null, y, yaw);
    out?.set(0, -FARM - 0.03, 0).applyMatrix4(RIGHT.fore);
    return true;
  }

  pruneOthers(seen: Set<number>): void {
    for (const [pid, o] of this.others) {
      if (seen.has(pid)) continue;
      this.group.remove(o.holder);
      this.others.delete(pid);
    }
  }

  private puffs: SnowPuffs | null = null;
  private shards: Shard[] = [];
  private shardNext = 0;

  private fx(): SnowPuffs {
    if (!this.puffs) {
      this.puffs = new SnowPuffs(this.group, (x, z) => this.world.heightAt(x, z));
      const geo = new THREE.TetrahedronGeometry(0.028, 0);
      geo.scale(1, 0.25, 1.6);
      const m = new THREE.MeshLambertMaterial({ color: "#3a6b2a", transparent: true, opacity: 0.8 });
      for (let i = 0; i < SHARDS; i++) {
        const s = new THREE.Mesh(geo, m);
        s.visible = false;
        this.group.add(s);
        this.shards.push({ m: s, v: new THREE.Vector3(), w: new THREE.Vector3(), t: 0, rest: true });
      }
    }
    return this.puffs;
  }

  private shatter(x: number, y: number, z: number, v: THREE.Vector3, n: THREE.Vector3): void {
    this.fx();
    const sp = v.length();
    const count = 10 + Math.floor(Math.random() * 5);
    for (let i = 0; i < count; i++) {
      const s = this.shards[this.shardNext++ % SHARDS];
      s.m.position.set(x, y, z);
      s.m.visible = true;
      s.t = 0;
      s.rest = false;
      const vn = v.dot(n);
      s.v
        .copy(v)
        .addScaledVector(n, -vn * (1 + 0.25 * Math.random()))
        .multiplyScalar(0.25 + Math.random() * 0.3);
      s.v.x += (Math.random() - 0.5) * (1.5 + sp * 0.15);
      s.v.y += Math.random() * (1 + sp * 0.12);
      s.v.z += (Math.random() - 0.5) * (1.5 + sp * 0.15);
      s.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(30);
      s.m.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    }
  }

  throwFrom(w: WeaponId, from: THREE.Vector3, yaw: number, target: THREE.Vector3 | null, ghost = false): void {
    this.fx();
    const m = weaponModel(w);
    m.obj.position.copy(m.grip).multiplyScalar(-1);
    const obj = new THREE.Group();
    obj.add(m.obj);
    obj.position.copy(from);
    this.group.add(obj);
    const k = DRAG[w] ?? 0.01;
    const v = throwVelocity(w, from, yaw, target, new THREE.Vector3());
    const hl = Math.hypot(v.x, v.z) || 1;
    const spinAxis = new THREE.Vector3(-v.z / hl, 0, v.x / hl);
    const spinRate = w === "snowball" ? 3 + Math.random() * 3 : 10 + Math.random() * 5;
    obj.rotation.set(-0.6, Math.atan2(-v.x, -v.z), 0, "YXZ");
    this.projectiles.push({ w, obj, p: obj.position, v, age: 0, ghost, spinAxis, spinRate, drag: k, phase: "fly", restT: 0 });
  }

  private hitProp(x: number, y: number, z: number): boolean {
    const pp = propPhysicsRegistry.current;
    if (!pp) return false;
    const g = this.world.heightAt(x, z);
    if (y > g + 2.6) return false;
    for (const k of pp.near(x, z, 0.05, NEAR)) {
      const top = k.kind === "lamp" ? 5 : k.kind === "sign" || k.kind === "heater" ? 2.4 : 1.2;
      if (y < g + top) return true;
    }
    return false;
  }

  updateProjectiles(dt: number, hitTest: (h: ProjectileHit) => boolean): ProjectileHit[] {
    const out: ProjectileHit[] = [];
    if (!(dt > 0)) return out;
    this.updateShards(dt);
    this.puffs?.update(dt);
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.age += dt;
      let done = false;
      if (pr.phase === "rest") {
        pr.restT += dt;
        if (pr.restT > 20) done = true;
      } else if (pr.phase === "slide") {
        landingNormal(this.world, pr.p.x, pr.p.z, pr.p.y, N);
        pr.v.x += N.x * PROJ_G * dt;
        pr.v.z += N.z * PROJ_G * dt;
        const sp = Math.hypot(pr.v.x, pr.v.z);
        const ns = Math.max(0, sp - 0.3 * PROJ_G * N.y * dt);
        if (sp > 1e-5) {
          pr.v.x *= ns / sp;
          pr.v.z *= ns / sp;
        }
        pr.p.x += pr.v.x * dt;
        pr.p.z += pr.v.z * dt;
        V.set(pr.p.x, 0, pr.p.z);
        if (thrownIntoSide(this.world, V, 0.05, pr.p.y)) {
          pr.p.x = V.x;
          pr.p.z = V.z;
          pr.v.x *= -0.2;
          pr.v.z *= -0.2;
        }
        const y = landingY(this.world, pr.p.x, pr.p.z, pr.p.y) + 0.04;
        if (y < pr.p.y - OFF_THE_EDGE_M) {
          pr.phase = "fly";
          continue;
        }
        pr.p.y = y;
        if (ns < 0.1 && Math.hypot(N.x, N.z) < 0.25) pr.phase = "rest";
        else if (ns > 0.2) pr.obj.rotation.y += (pr.v.x * N.z - pr.v.z * N.x) * dt * 0.5;
      } else {
        // fly: sub-step so fast throws don't tunnel through people / walls
        const steps = Math.max(1, Math.ceil((pr.v.length() * dt) / 0.2));
        const h = dt / steps;
        for (let s = 0; s < steps && !done && pr.phase === "fly"; s++) {
          const sp = pr.v.length();
          pr.v.multiplyScalar(1 / (1 + pr.drag * sp * h));
          pr.v.y -= PROJ_G * h;
          P0.copy(pr.p);
          pr.p.addScaledVector(pr.v, h);
          Q.setFromAxisAngle(pr.spinAxis, pr.spinRate * h);
          pr.obj.quaternion.premultiply(Q);
          const hl = Math.hypot(pr.v.x, pr.v.z) || 1;
          const hit: ProjectileHit = { w: pr.w, x: pr.p.x, y: pr.p.y, z: pr.p.z, fx: pr.v.x / hl, fz: pr.v.z / hl };
          if (pr.age > 6) {
            done = true;
            break;
          }
          if (!pr.ghost && hitTest(hit)) {
            hit.surface = "body";
            hit.broke = true;
            if (pr.w === "bottle") this.shatter(pr.p.x, pr.p.y, pr.p.z, pr.v, N.set(-hit.fx, 0, -hit.fz));
            else this.fx().spawn(pr.p.x, pr.p.z, 0.35, hit.fx, hit.fz, pr.p.y);
            out.push(hit);
            done = true;
            break;
          }
          const g = landingY(this.world, pr.p.x, pr.p.z, P0.y);
          V.set(pr.p.x, 0, pr.p.z);
          const wall = pr.p.y < this.world.heightAt(pr.p.x, pr.p.z) + 8 && thrownIntoSide(this.world, V, 0.08, Math.max(P0.y, pr.p.y));
          const prop = !wall && this.hitProp(pr.p.x, pr.p.y, pr.p.z);
          if (wall || prop) {
            if (wall) N.set(V.x - pr.p.x, 0, V.z - pr.p.z);
            else N.set(-pr.v.x, 0, -pr.v.z);
            if (N.lengthSq() < 1e-8) N.set(-pr.v.x, 0, -pr.v.z);
            N.normalize();
            pr.p.copy(P0);
            hit.x = pr.p.x;
            hit.y = pr.p.y;
            hit.z = pr.p.z;
            hit.surface = "hard";
            hit.broke = true;
            if (pr.w === "bottle") this.shatter(pr.p.x, pr.p.y, pr.p.z, pr.v, N);
            else this.fx().spawn(pr.p.x, pr.p.z, 0.3, N.x, N.z, pr.p.y);
            out.push(hit);
            done = true;
            break;
          }
          if (pr.p.y <= g) {
            pr.p.y = g;
            hit.y = g;
            const road = !landsInSnow(this.world, pr.p.x, pr.p.z, P0.y);
            hit.surface = road ? "hard" : "snow";
            landingNormal(this.world, pr.p.x, pr.p.z, P0.y, N);
            const vn = pr.v.dot(N);
            if (pr.w === "snowball" || (road && -vn > 2)) {
              hit.broke = true;
              if (pr.w === "bottle") this.shatter(pr.p.x, g + 0.03, pr.p.z, pr.v, N);
              else this.fx().spawn(pr.p.x, pr.p.z, road ? 0.35 : 0.5, hit.fx, hit.fz, g + PUFF_UP_M);
              out.push(hit);
              done = true;
              break;
            }
            hit.broke = false;
            out.push(hit);
            this.fx().spawn(pr.p.x, pr.p.z, 0.25, hit.fx, hit.fz, g + PUFF_UP_M);
            pr.v.addScaledVector(N, -vn);
            pr.v.multiplyScalar(0.35);
            pr.p.y = g + 0.04;
            pr.phase = "slide";
            pr.obj.quaternion.identity();
            pr.obj.rotation.set(Math.PI / 2, Math.atan2(-pr.v.x, -pr.v.z), 0, "YXZ");
          }
        }
      }
      if (done) {
        this.group.remove(pr.obj);
        this.projectiles.splice(i, 1);
      }
    }
    return out;
  }

  private updateShards(dt: number): void {
    for (const s of this.shards) {
      if (!s.m.visible) continue;
      s.t += dt;
      if (s.t > SHARD_LIFE) {
        s.m.visible = false;
        continue;
      }
      if (s.rest) continue;
      const p = s.m.position;
      s.v.y -= PROJ_G * dt;
      p.addScaledVector(s.v, dt);
      s.m.rotation.x += s.w.x * dt;
      s.m.rotation.y += s.w.y * dt;
      s.m.rotation.z += s.w.z * dt;
      const g = this.world.heightAt(p.x, p.z) + 0.004;
      if (p.y <= g) {
        p.y = g;
        if (s.v.y < -1.2) {
          s.v.y *= -0.25;
          s.v.x *= 0.6;
          s.v.z *= 0.6;
          s.w.multiplyScalar(0.5);
        } else {
          s.v.y = 0;
          const sp = Math.hypot(s.v.x, s.v.z);
          const ns = Math.max(0, sp - 0.35 * PROJ_G * dt);
          if (sp > 1e-5) {
            s.v.x *= ns / sp;
            s.v.z *= ns / sp;
          }
          if (ns < 0.05) {
            s.rest = true;
            s.m.rotation.x = 0;
            s.m.rotation.z = 0;
          }
        }
      }
    }
  }

  get flying(): number {
    return this.projectiles.filter((p) => p.phase === "fly").length;
  }
}

export class MoneyPopups {
  private root: HTMLDivElement;
  constructor(parent: HTMLElement) {
    if (!document.getElementById("money-pop-css")) {
      const st = document.createElement("style");
      st.id = "money-pop-css";
      st.textContent = `.money-pops{position:fixed;right:18px;top:64px;z-index:40;pointer-events:none;display:flex;flex-direction:column;align-items:flex-end;gap:2px}
.money-pop{font:700 24px/1.1 var(--f-display);color:var(--good);text-shadow:var(--outline);font-variant-numeric:tabular-nums;animation:mpop 1.8s ease-out forwards}
.money-pop.neg{color:var(--bad)}
@keyframes mpop{0%{transform:translateY(10px) scale(.7);opacity:0}15%{transform:translateY(0) scale(1.15);opacity:1}30%{transform:scale(1)}100%{transform:translateY(-26px);opacity:0}}`;
      document.head.append(st);
    }
    this.root = document.createElement("div");
    this.root.className = "money-pops";
    parent.append(this.root);
  }
  show(amount: number): void {
    if (Math.abs(amount) < 0.01) return;
    const e = document.createElement("div");
    e.className = `money-pop${amount < 0 ? " neg" : ""}`;
    const abs = Math.abs(amount);
    e.textContent = `${amount < 0 ? "−" : "+"}€${abs < 10 && abs % 1 ? abs.toFixed(2) : Math.round(abs)}`;
    this.root.append(e);
    while (this.root.children.length > 5) this.root.firstElementChild!.remove();
    setTimeout(() => e.remove(), 1900);
  }
}

export { WEAPONS };
