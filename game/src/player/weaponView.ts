/**
 * Render side of the improvised weapons (src/combat/weapons.ts, src/sim/crime.ts): little procedural
 * meshes for every weapon, the one in the local avatar's right hand (forward kinematics over the
 * avatar's smoothed pose, same chain as src/player/carry.ts), weapons lying about in the world, empty
 * cans, shovelling driveways, busking spots, and thrown snowballs / bottles (simple ballistic arcs).
 */
import * as THREE from "three";
import { WEAPONS, type WeaponId } from "../combat/weapons";
import { lootWeaponModel } from "../loot/models"; // (loot)
import { HIP_H, type Look, type Pose } from "../npc/rig";
import type { Avatar } from "./avatar";
import type { World } from "../types";
import { SnowPuffs } from "../fx/snowPuff";
import { PROJ_G, THROW_DRAG, throwVelocity } from "./throwArc";
import { propPhysicsRegistry } from "../world/propPhysics";
import type { Knockable } from "../world/props";

// keep in sync with src/npc/rig.ts
const UARM = 0.29,
  FARM = 0.27,
  SHOULDER_X = 0.2;

const _e = new THREE.Euler();
const _t = new THREE.Matrix4();
const _s = new THREE.Vector3();
const R0 = new THREE.Matrix4(),
  R = new THREE.Matrix4(),
  Pm = new THREE.Matrix4(),
  Tm = new THREE.Matrix4();
const Sm = new THREE.Matrix4(),
  Em = new THREE.Matrix4();
function loc(
  out: THREE.Matrix4,
  parent: THREE.Matrix4,
  tx: number,
  ty: number,
  tz: number,
  rx: number,
  ry: number,
  rz: number,
  order: THREE.EulerOrder,
): THREE.Matrix4 {
  _e.set(rx, ry, rz, order);
  _t.makeRotationFromEuler(_e);
  _t.elements[12] = tx;
  _t.elements[13] = ty;
  _t.elements[14] = tz;
  return out.multiplyMatrices(parent, _t);
}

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

export interface WeaponModel {
  obj: THREE.Group;
  /** the point held in the fist (model coords) */
  grip: THREE.Vector3;
  /** direction (model coords) that sticks out of the fist */
  axis: THREE.Vector3;
  /** how it lies in the world: leaning upright, flat on the snow, standing (chair) */
  rest: "lean" | "flat" | "stand";
  /** (guns) direction in the forearm frame the axis points along (default: out of the fist, forward-down) */
  hold?: THREE.Vector3;
  /** (guns) muzzle point (model coords) */
  muzzle?: THREE.Vector3;
  /** (guns) held in both hands: the barrel is laid from the right hand through the left (placeHeld) */
  twoHand?: boolean;
}

/** (guns) the barrel lies along the forearm (the arm pose aims it: src/combat/weapons.ts gunPose) */
const ALONG_FOREARM = new THREE.Vector3(0, -1, 0);

/** A fresh mesh for weapon `id` (grip at `grip`, pointing along `axis`). */
export function weaponModel(id: WeaponId): WeaponModel {
  const g = new THREE.Group();
  const Y = new THREE.Vector3(0, 1, 0);
  switch (id) {
    case "pole": {
      g.add(mesh(new THREE.CylinderGeometry(0.011, 0.011, 1.25, 6), "#8a8f96", 0, 0.625));
      g.add(mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.16, 6), "#1a1a1a", 0, 0.08));
      g.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.01, 10), "#e33", 0, 1.13));
      return { obj: g, grip: new THREE.Vector3(0, 0.07, 0), axis: Y, rest: "lean" };
    }
    case "ski": {
      g.add(mesh(new THREE.BoxGeometry(0.08, 1.6, 0.022), "#d8262a", 0, 0.8));
      const tip = mesh(new THREE.BoxGeometry(0.08, 0.16, 0.022), "#d8262a", 0, 1.66, 0.03);
      tip.rotation.x = -0.5;
      g.add(tip, mesh(new THREE.BoxGeometry(0.085, 0.3, 0.05), "#222", 0, 0.75, -0.03));
      return { obj: g, grip: new THREE.Vector3(0, 0.12, 0), axis: Y, rest: "lean" };
    }
    case "shovel": {
      g.add(mesh(new THREE.CylinderGeometry(0.016, 0.016, 1.05, 6), "#3b3b40", 0, 0.55));
      g.add(mesh(new THREE.BoxGeometry(0.13, 0.03, 0.03), "#222", 0, 0.03));
      g.add(mesh(new THREE.BoxGeometry(0.4, 0.44, 0.03), "#1f6fd8", 0, 1.28, 0.02));
      return { obj: g, grip: new THREE.Vector3(0, 0.05, 0), axis: Y, rest: "lean" };
    }
    case "bottle": {
      g.add(mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.18, 10), "#3a6b2a", 0, 0.2, 0, { opacity: 0.75 }));
      g.add(mesh(new THREE.CylinderGeometry(0.013, 0.02, 0.1, 8), "#3a6b2a", 0, 0.07, 0, { opacity: 0.75 }));
      g.add(mesh(new THREE.CylinderGeometry(0.037, 0.037, 0.07, 10), "#e9e2c8", 0, 0.2));
      return { obj: g, grip: new THREE.Vector3(0, 0.05, 0), axis: Y, rest: "flat" };
    }
    case "fish": {
      const body = mesh(new THREE.SphereGeometry(1, 10, 8), "#8fa3ad", 0, 0.24);
      body.scale.set(0.055, 0.2, 0.032);
      const tail = mesh(new THREE.ConeGeometry(0.06, 0.08, 4), "#7d8f99", 0, 0.05);
      tail.rotation.x = Math.PI;
      tail.scale.z = 0.3;
      g.add(body, tail, mesh(new THREE.SphereGeometry(0.008, 6, 4), "#111", 0.03, 0.38, 0.018));
      return { obj: g, grip: new THREE.Vector3(0, 0.03, 0), axis: Y, rest: "flat" };
    }
    case "chicken": {
      const body = mesh(new THREE.SphereGeometry(1, 10, 8), "#f5d21a", 0, 0.24);
      body.scale.set(0.07, 0.15, 0.07);
      g.add(body, mesh(new THREE.SphereGeometry(0.05, 10, 8), "#f5d21a", 0, 0.42));
      g.add(mesh(new THREE.BoxGeometry(0.012, 0.05, 0.06), "#e0201a", 0, 0.48));
      const beak = mesh(new THREE.ConeGeometry(0.018, 0.05, 6), "#f08a10", 0, 0.42, -0.06);
      beak.rotation.x = -Math.PI / 2;
      g.add(beak, mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.12, 5), "#f08a10", 0, 0.06));
      return { obj: g, grip: new THREE.Vector3(0, 0.02, 0), axis: Y, rest: "flat" };
    }
    case "baguette": {
      g.add(mesh(new THREE.CapsuleGeometry(0.035, 0.58, 4, 8), "#d9a45a", 0, 0.33));
      for (let i = 0; i < 4; i++) {
        const cut = mesh(new THREE.BoxGeometry(0.05, 0.012, 0.01), "#f2d7a0", 0, 0.16 + i * 0.12, -0.034);
        cut.rotation.z = 0.5;
        g.add(cut);
      }
      return { obj: g, grip: new THREE.Vector3(0, 0.06, 0), axis: Y, rest: "flat" };
    }
    case "snowball": {
      g.add(mesh(new THREE.IcosahedronGeometry(0.075, 1), "#f4f8ff"));
      return { obj: g, grip: new THREE.Vector3(0, 0, 0), axis: Y, rest: "flat" };
    }
    case "chair": {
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
    // (guns) built along +Y (muzzle up), the top of the gun (sights / scope) towards -Z, grip at the trigger
    case "rifle": {
      const wood = "#6b4423",
        steel = "#2b2d31";
      const stock = mesh(new THREE.BoxGeometry(0.045, 0.36, 0.1), wood, 0, -0.2, 0.025);
      const butt = mesh(new THREE.BoxGeometry(0.05, 0.04, 0.13), "#1c1c1c", 0, -0.39, 0.03);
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
    case "shotgun": {
      const wood = "#4a3020",
        steel = "#232427";
      const stock = mesh(new THREE.BoxGeometry(0.045, 0.34, 0.1), wood, 0, -0.19, 0.03);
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
    case "flaregun": {
      const body = mesh(new THREE.BoxGeometry(0.035, 0.12, 0.05), "#ff6a10", 0, 0.05, -0.01);
      const barrel = mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.14, 10), "#ff7a1a", 0, 0.13, -0.02);
      const grip = mesh(new THREE.BoxGeometry(0.032, 0.05, 0.1), "#e85a08", 0, -0.0, 0.05);
      grip.rotation.x = -0.25;
      g.add(body, barrel, grip);
      return { obj: g, grip: new THREE.Vector3(0, 0, 0.03), axis: Y, rest: "flat", hold: ALONG_FOREARM, muzzle: new THREE.Vector3(0, 0.2, -0.02) };
    }
    case "pistol": {
      const slide = mesh(new THREE.BoxGeometry(0.03, 0.17, 0.045), "#1c1d20", 0, 0.08, -0.012);
      const frame = mesh(new THREE.BoxGeometry(0.028, 0.12, 0.03), "#25272b", 0, 0.05, 0.012);
      const grip = mesh(new THREE.BoxGeometry(0.03, 0.05, 0.11), "#2b2a28", 0, -0.0, 0.05);
      grip.rotation.x = -0.25;
      g.add(slide, frame, grip);
      // (the aimed pistol pose in src/combat/weapons.ts bends the wrist: this is the barrel in the forearm frame there)
      return {
        obj: g,
        grip: new THREE.Vector3(0, 0, 0.03),
        axis: Y,
        rest: "flat",
        hold: new THREE.Vector3(0.174, -0.941, 0.291).normalize(),
        muzzle: new THREE.Vector3(0, 0.17, -0.012),
      };
    }
    case "sign": {
      g.add(mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.45, 6), "#9aa0a6", 0, 0.72));
      const plate = mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.02, 8), "#d21a1a", 0, 1.55);
      plate.rotation.x = Math.PI / 2;
      g.add(plate, mesh(new THREE.BoxGeometry(0.3, 0.06, 0.005), "#fff", 0, 1.55, -0.012));
      return { obj: g, grip: new THREE.Vector3(0, 0.12, 0), axis: Y, rest: "lean" };
    }
    default:
      return lootWeaponModel(id); // (loot) found weapons (src/loot/models.ts)
  }
}

/** Place a weapon model lying / leaning at a world spot. */
export function restAt(m: WeaponModel, world: World, x: number, z: number, yaw: number): THREE.Group {
  const outer = new THREE.Group();
  outer.position.set(x, world.heightAt(x, z), z);
  outer.rotation.y = yaw;
  if (m.rest === "lean") {
    m.obj.rotation.x = 0.32; // stuck in the snowbank, leaning
    m.obj.position.y = -0.12;
  } else if (m.rest === "flat") {
    m.obj.rotation.x = Math.PI / 2;
    m.obj.position.y = 0.05;
  }
  outer.add(m.obj);
  return outer;
}

interface Projectile {
  w: WeaponId;
  obj: THREE.Group;
  p: THREE.Vector3;
  v: THREE.Vector3;
  age: number;
  /** tumble: axis (unit, world) and rate (rad/s) */
  spinAxis: THREE.Vector3;
  spinRate: number;
  /** quadratic air drag coefficient k (1/m): a = -k |v| v */
  drag: number;
  /** "fly": in the air · "slide": skidding on the snow · "rest": lying there (fades out) */
  phase: "fly" | "slide" | "rest";
  restT: number;
  /** another player's throw: just for show (their client resolves the hits) */
  ghost?: boolean;
}

export interface ProjectileHit {
  w: WeaponId;
  x: number;
  y: number;
  z: number;
  /** travel direction (unit, horizontal) */
  fx: number;
  fz: number;
  /** what it hit: soft snow, a hard surface (road, wall, a prop), or a body (hitTest said so) */
  surface?: "snow" | "hard" | "body";
  /** it broke / burst on impact (bottle shattered, snowball splatted) */
  broke?: boolean;
}

/** Glass shard (pooled) */
interface Shard {
  m: THREE.Mesh;
  v: THREE.Vector3;
  w: THREE.Vector3;
  t: number;
  rest: boolean;
}
const SHARDS = 40;
const SHARD_LIFE = 14;
/** quadratic drag k = rho Cd A / 2m (1/m): snowball ~0.15 kg, bottle ~0.35 kg tumbling */
const DRAG = THROW_DRAG;

const DIR = new THREE.Vector3(0, -0.55, -1).normalize();
const Q = new THREE.Quaternion();
const M = new THREE.Matrix4();
const V = new THREE.Vector3();
const N = new THREE.Vector3();
const P0 = new THREE.Vector3();
const NEAR: Knockable[] = [];

/** Right forearm frame (into Em) for a rig drawn at (x, y, z, yaw) with pose / look (same chain as rig.ts). */
function handFrame(x: number, y: number, z: number, yaw: number, pose: Pose, look: Look): void {
  const sc = look.scale ?? 1,
    bulk = look.bulk ?? 1,
    stoop = look.stoop ?? 0;
  _e.set(0, yaw, 0, "YXZ");
  R0.makeRotationFromEuler(_e);
  R0.scale(_s.set(sc, sc, sc));
  R0.elements[12] = x;
  R0.elements[13] = y + pose.rootY;
  R0.elements[14] = z;
  loc(R, R0, 0, 0, 0, pose.rootPitch, 0, pose.rootRoll, "XYZ");
  loc(Pm, R, 0, HIP_H - pose.crouch, 0, 0, pose.pelvisYaw, 0, "XYZ");
  loc(Tm, Pm, 0, 0.05, 0, -(pose.torsoPitch + stoop), pose.torsoYaw, pose.torsoRoll, "XZY");
  loc(Sm, Tm, SHOULDER_X * bulk, 0.48, 0, pose.shR, pose.twistR ?? 0, pose.armOutR, "ZXY");
  loc(Em, Sm, 0, -UARM, 0, pose.elbowR, 0, 0, "XYZ");
}

const LSm = new THREE.Matrix4(),
  LEm = new THREE.Matrix4();
const GA = new THREE.Vector3(),
  GU = new THREE.Vector3(),
  GX = new THREE.Vector3(),
  GZ = new THREE.Vector3(),
  GF = new THREE.Vector3(),
  GL = new THREE.Vector3(),
  GH = new THREE.Vector3();
/**
 * Holder matrix for what is in the right fist (call right after handFrame). Improvised weapons hang off the
 * forearm frame. Guns are laid along the aim with the sights up: two-handed guns from the right hand through
 * the left (so both hands stay on it whatever the pose), one-handed ones along the forearm, a relaxed wrist
 * tipping a hanging gun forward.
 */
function placeHeld(h: Holder, pose: Pose, look: Look, aimAt: THREE.Vector3 | null = null, aimK = 0): void {
  const mat = h.holder.matrix;
  mat.copy(Em).multiply(M.makeTranslation(0, -FARM - 0.03, -0.01));
  h.holder.matrixWorldNeedsUpdate = true;
  if (!h.m.hold) return;
  GH.setFromMatrixPosition(mat);
  GA.copy(h.m.hold).transformDirection(Em);
  GF.set(0, 0, -1).transformDirection(R);
  if (h.m.twoHand) {
    const bulk = look.bulk ?? 1;
    loc(LSm, Tm, -SHOULDER_X * bulk, 0.48, 0, pose.shL, -(pose.twistL ?? 0), -pose.armOutL, "ZXY");
    loc(LEm, LSm, 0, -UARM, 0, pose.elbowL, 0, 0, "XYZ");
    GL.set(0, -FARM - 0.03, 0)
      .applyMatrix4(LEm)
      .sub(GH);
    const sc = look.scale ?? 1;
    const len = GL.length() / sc;
    // (only when the left hand is plausibly on the fore-end: other poses keep the forearm hold)
    if (len > 0.12 && len < 0.6 && GL.dot(GF) > 0) GA.copy(GL).normalize();
  } else {
    GA.addScaledVector(GF, 0.8 * (1 - Math.max(0, GA.dot(GF)))).normalize();
    // (shoot) a one-handed gun aimed: the wrist lays the barrel on the aim point (at most ~50° off the forearm)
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
  GU.set(0, 1, 0).transformDirection(R);
  GU.addScaledVector(GA, -GU.dot(GA));
  if (GU.lengthSq() < 1e-4) GU.copy(GF).addScaledVector(GA, -GF.dot(GA));
  GU.normalize();
  // model axes: +Y along the barrel, -Z the top of the gun
  GZ.copy(GU).negate();
  GX.crossVectors(GA, GZ);
  const sc = look.scale ?? 1;
  mat
    .makeBasis(GX, GA, GZ)
    .scale(_s.set(sc, sc, sc))
    .setPosition(GH);
}

interface Holder {
  id: WeaponId;
  m: WeaponModel;
  holder: THREE.Group;
}

export class WeaponView {
  readonly group = new THREE.Group();
  private held: Holder | null = null;
  /** weapons in other players' hands, by player id */
  private others = new Map<number, Holder>();
  private projectiles: Projectile[] = [];
  /** weapons in hands inside an interior (its own scene: add this group to InteriorSystem.scene), by figure id (-1 = local) */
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

  /** (shoot) src/player/guns.ts: where a one-handed gun in the right hand is aimed (null = nowhere) and how much (0..1) */
  aimAt: THREE.Vector3 | null = null;
  aimK = 0;

  /** Weapon in the right hand (null = none), drawn every frame. */
  updateHeld(id: WeaponId | null, visible: boolean, yaw: number): void {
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
    const av = this.avatar as unknown as { pose: Pose; look: Look };
    placeHeld(this.held, av.pose, av.look, this.aimAt, this.aimK); // (shoot) aimAt / aimK
  }

  /** (guns) World position of the held gun's muzzle this frame (null: nothing with a muzzle in hand / hidden). */
  muzzlePos(out: THREE.Vector3): THREE.Vector3 | null {
    const h = this.held;
    if (!h || !h.m.muzzle || !h.holder.visible) return null;
    h.m.obj.updateMatrix();
    return out.copy(h.m.muzzle).applyMatrix4(h.m.obj.matrix).applyMatrix4(h.holder.matrix);
  }
  /** (shoot) Hide the gun in the right hand for this frame (the scope view is from inside the head). */
  hideHeld(): void {
    if (this.held) this.held.holder.visible = false;
  }

  /** (shoot) World direction of the held gun's barrel (model +Y) this frame (null: no gun in hand / hidden). */
  barrelDir(out: THREE.Vector3): THREE.Vector3 | null {
    const h = this.held;
    if (!h || !h.m.muzzle || !h.holder.visible) return null;
    h.m.obj.updateMatrix();
    return out.set(0, 1, 0).transformDirection(h.m.obj.matrix).transformDirection(h.holder.matrix);
  }
  /** (guns) muzzle of the gun in another player's hand (after updateOther this frame) */
  otherMuzzle(pid: number, out: THREE.Vector3): THREE.Vector3 | null {
    const h = this.others.get(pid);
    if (!h || !h.m.muzzle || !h.holder.visible) return null;
    h.m.obj.updateMatrix();
    return out.copy(h.m.muzzle).applyMatrix4(h.m.obj.matrix).applyMatrix4(h.holder.matrix);
  }

  /** World position of the right hand (after updateHeld / rightHand). */
  handPos(out: THREE.Vector3, yaw: number): THREE.Vector3 {
    this.rightHand(yaw);
    return out.set(0, -FARM - 0.03, 0).applyMatrix4(Em);
  }

  private rightHand(yaw: number): void {
    const av = this.avatar as unknown as { pose: Pose; look: Look; root: THREE.Group };
    handFrame(av.root.position.x, av.root.position.y, av.root.position.z, yaw, av.pose, av.look);
  }

  /** Weapon in an indoor figure's right hand (id null hides it). Call pruneIndoor with the ids drawn afterwards. */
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
    // grip to the origin, axis along DIR (guns: model axes as they are, placeHeld lays the holder along the aim)
    if (m.hold) Q.identity();
    else Q.setFromUnitVectors(m.axis, DIR);
    m.obj.quaternion.copy(Q);
    m.obj.position.copy(m.grip).applyQuaternion(Q).multiplyScalar(-1);
    holder.add(m.obj);
    parent.add(holder);
    return { id, m, holder };
  }

  /**
   * Another player's weapon (src/net/remotes.ts RemotePlayer.held): id null hides it. Returns the hand position
   * in `out` when drawn. Call pruneOthers with the ids seen this frame afterwards.
   */
  updateOther(pid: number, id: WeaponId | null, x: number, y: number, z: number, yaw: number, pose: Pose, look: Look, out?: THREE.Vector3): boolean {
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
    out?.set(0, -FARM - 0.03, 0).applyMatrix4(Em);
    return true;
  }

  pruneOthers(seen: Set<number>): void {
    for (const [pid, o] of this.others) {
      if (seen.has(pid)) continue;
      this.group.remove(o.holder);
      this.others.delete(pid);
    }
  }

  // ------------------------------------------------------------------ thrown things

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

  /** A bottle shatters at (x, y, z) moving along v (a hard surface with normal n): shards spray off it. */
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
      // momentum carries on along the surface, a fraction reflects off it, plus a random spray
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

  /** Throw `w` from `from` towards (tx, ty, tz) (or straight ahead along yaw when no target). */
  throwFrom(w: WeaponId, from: THREE.Vector3, yaw: number, target: THREE.Vector3 | null, ghost = false): void {
    this.fx();
    const m = weaponModel(w);
    m.obj.position.copy(m.grip).multiplyScalar(-1);
    const obj = new THREE.Group();
    obj.add(m.obj);
    obj.position.copy(from);
    this.group.add(obj);
    const k = DRAG[w] ?? 0.01;
    const v = throwVelocity(w, from, yaw, target, new THREE.Vector3()); // (shared with the aim arc, src/player/throwArc.ts)
    // an overarm throw: the thing tumbles end over end about the horizontal axis across the throw
    // (a snowball barely spins; a bottle flips ~2 turns a second)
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
      // posts (signs, lamps, heaters) are tall but thin; the rest are under ~1.2 m
      const top = k.kind === "lamp" ? 5 : k.kind === "sign" || k.kind === "heater" ? 2.4 : 1.2;
      if (y < g + top) return true;
    }
    return false;
  }

  /**
   * Fly the projectiles (ballistic with quadratic drag, sub-stepped). hitTest returns true when something
   * was hit at that point (the caller resolves NPC / player hits). Returns the impacts of this frame
   * (ground / wall / prop / body). Snowballs burst on anything; bottles break on hard ground, walls,
   * props and people but land, skid and lie in soft snow.
   */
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
        // skidding on the snow surface: downhill pull, sliding friction, stays on the terrain
        this.world.normalAt(pr.p.x, pr.p.z, N);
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
        if (this.world.collide(V, 0.05)) {
          pr.p.x = V.x;
          pr.p.z = V.z;
          pr.v.x *= -0.2;
          pr.v.z *= -0.2;
        }
        pr.p.y = this.world.heightAt(pr.p.x, pr.p.z) + 0.04;
        if (ns < 0.1 && Math.hypot(N.x, N.z) < 0.25) pr.phase = "rest";
        else if (ns > 0.2) pr.obj.rotation.y += (pr.v.x * N.z - pr.v.z * N.x) * dt * 0.5; // a little yaw while skidding
      } else {
        // fly: sub-step so fast throws don't tunnel through people / walls
        const steps = Math.max(1, Math.ceil((pr.v.length() * dt) / 0.2));
        const h = dt / steps;
        for (let s = 0; s < steps && !done && pr.phase === "fly"; s++) {
          const sp = pr.v.length();
          pr.v.multiplyScalar(1 / (1 + pr.drag * sp * h)); // implicit quadratic drag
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
          const g = this.world.heightAt(pr.p.x, pr.p.z);
          V.set(pr.p.x, 0, pr.p.z);
          const wall = pr.p.y < g + 8 && this.world.collide(V, 0.08);
          const prop = !wall && this.hitProp(pr.p.x, pr.p.y, pr.p.z);
          if (wall || prop) {
            // hard surface: back to the last free point; normal = pushed-out direction (walls) or reversed travel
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
            const road = this.world.isOnRoad(pr.p.x, pr.p.z);
            hit.surface = road ? "hard" : "snow";
            this.world.normalAt(pr.p.x, pr.p.z, N);
            const vn = pr.v.dot(N);
            if (pr.w === "snowball" || (road && -vn > 2)) {
              // a snowball bursts wherever it lands; glass breaks on packed / icy road
              hit.broke = true;
              if (pr.w === "bottle") this.shatter(pr.p.x, g + 0.03, pr.p.z, pr.v, N);
              else this.fx().spawn(pr.p.x, pr.p.z, road ? 0.35 : 0.5, hit.fx, hit.fz);
              out.push(hit);
              done = true;
              break;
            }
            // soft snow: it digs in (most of the normal speed is absorbed), keeps some speed along the surface
            hit.broke = false;
            out.push(hit);
            this.fx().spawn(pr.p.x, pr.p.z, 0.25, hit.fx, hit.fz);
            pr.v.addScaledVector(N, -vn);
            pr.v.multiplyScalar(0.35);
            pr.p.y = g + 0.04;
            pr.phase = "slide";
            // lie on its side, pointing the way it travelled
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
          // glass on ice: a small skittering bounce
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

/** Short "+€" / "−€" popup texts near the money counter. */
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
