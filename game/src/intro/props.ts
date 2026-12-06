// (intro3) The film's own props: shot glasses and a shot ski, a rifle / pistol / flare gun with a muzzle flash,
// a thrown bottle, a moose, a passenger jet and a runway. All procedural (no assets), plain Lambert / basic
// materials, a handful of meshes each (phone-friendly). Hand positions come from a copy of the game's arm
// chain (src/player/weaponView.ts handFrame), so props sit in the crowd rig's fists without depending on it.
import * as THREE from "three";
import { HIP_H, type Look, type Pose } from "../npc/rig";

// ------------------------------------------------------------------ the arm chain (copied, see header)

const UARM = 0.29,
  FARM = 0.27,
  SHOULDER_X = 0.2;
const _e = new THREE.Euler(),
  _t = new THREE.Matrix4(),
  _s = new THREE.Vector3();
const R0 = new THREE.Matrix4(),
  R = new THREE.Matrix4(),
  Pm = new THREE.Matrix4(),
  Tm = new THREE.Matrix4();
const Sm = new THREE.Matrix4(),
  Em = new THREE.Matrix4(),
  LSm = new THREE.Matrix4(),
  LEm = new THREE.Matrix4();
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

/** Both hands of a figure at (x, y, z) facing yaw in `pose` (world space). Also keeps the body frame for placeHeld. */
export class Hands {
  readonly r = new THREE.Vector3();
  readonly l = new THREE.Vector3();
  readonly fwd = new THREE.Vector3();
  readonly up = new THREE.Vector3();
  private sc = 1;
  set(x: number, y: number, z: number, yaw: number, pose: Pose, look: Look): this {
    const sc = (this.sc = look.scale ?? 1),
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
    loc(LSm, Tm, -SHOULDER_X * bulk, 0.48, 0, pose.shL, -(pose.twistL ?? 0), -pose.armOutL, "ZXY");
    loc(LEm, LSm, 0, -UARM, 0, pose.elbowL, 0, 0, "XYZ");
    this.r.set(0, -FARM - 0.03, -0.01).applyMatrix4(Em);
    this.l.set(0, -FARM - 0.03, -0.01).applyMatrix4(LEm);
    this.fwd.set(0, 0, -1).transformDirection(R);
    this.up.set(0, 1, 0).transformDirection(R);
    return this;
  }
  /**
   * A gun in the right fist (call right after set): two-handed ones laid from the right hand through the left,
   * one-handed ones along the forearm tipped towards the facing. Model axes: +Y along the barrel, -Z its top.
   */
  hold(o: THREE.Object3D, twoHand: boolean): void {
    const A = V1.set(0, -1, 0).transformDirection(Em);
    if (twoHand) {
      V2.copy(this.l).sub(this.r);
      const len = V2.length() / this.sc;
      if (len > 0.12 && len < 0.7 && V2.dot(this.fwd) > 0) A.copy(V2).normalize();
    } else A.addScaledVector(this.fwd, 0.8 * (1 - Math.max(0, A.dot(this.fwd)))).normalize();
    const U = V3.copy(this.up).addScaledVector(A, -this.up.dot(A));
    if (U.lengthSq() < 1e-4) U.copy(this.fwd).addScaledVector(A, -this.fwd.dot(A));
    U.normalize();
    const Z = V4.copy(U).negate();
    const X = V5.crossVectors(A, Z);
    o.matrixAutoUpdate = false;
    o.matrix
      .makeBasis(X, A, Z)
      .scale(_s.set(this.sc, this.sc, this.sc))
      .setPosition(this.r);
    o.matrixWorldNeedsUpdate = true;
    o.visible = true;
  }
}
const V1 = new THREE.Vector3(),
  V2 = new THREE.Vector3(),
  V3 = new THREE.Vector3(),
  V4 = new THREE.Vector3(),
  V5 = new THREE.Vector3();

// ------------------------------------------------------------------ poses (copied from the game: see each)

export type ArmRow = [number, number, number, number, number, number, number, number];
/** src/combat/weapons.ts rifle aim rows at pitches -0.7, -0.35, 0, 0.45, 0.9 (shR elbowR armOutR twistR shL elbowL armOutL twistL) */
const RIFLE: ArmRow[] = [
  [0.837, 1.364, 0.198, 0.945, 0.978, 0.586, 0.052, 0.683],
  [0.904, 1.366, 0.097, 0.885, 1.111, 0.533, -0.048, 0.529],
  [1.075, 1.375, 0.136, 0.873, 1.31, 0.435, -0.204, 0.618],
  [1.236, 1.428, 0.07, 0.787, 1.603, 0.505, 0.016, 0.664],
  [1.386, 1.511, -0.024, 0.724, 1.936, 0.464, 0.114, 0.76],
];
const PISTOL: ArmRow[] = [
  [0.519, 1.052, 0.249, 0.648, 0.87, 1.067, 0.1, 1.713],
  [0.899, 0.805, 0.099, 0.535, 1.012, 1.014, 0.029, 1.432],
  [1.202, 0.626, -0.144, 0.505, 1.202, 0.94, -0.145, 1.336],
  [1.578, 0.495, 0.028, 0.569, 1.605, 0.924, -0.046, 1.336],
  [1.901, 0.295, 0.195, 0.409, 1.928, 0.77, 0.158, 1.171],
];
const PITCH = [-0.7, -0.35, 0, 0.45, 0.9];

/** Aim a long gun / a pistol at pitch pc (rad, + = up), as the game's gunPose does. */
export function gunPose(p: Pose, kind: "rifle" | "pistol", pc: number): void {
  const rows = kind === "rifle" ? RIFLE : PISTOL;
  const yaw = kind === "rifle" ? -0.5 : 0;
  const lean = kind === "rifle" ? [0.5, 0.35] : [0.3, 0.3];
  const c = Math.max(PITCH[0], Math.min(PITCH[4], pc));
  let i = 0;
  while (i < 3 && c > PITCH[i + 1]) i++;
  const k = (c - PITCH[i]) / (PITCH[i + 1] - PITCH[i]);
  const a = rows[i],
    b = rows[i + 1];
  const r = (j: number) => a[j] + (b[j] - a[j]) * k;
  p.shR = r(0);
  p.elbowR = r(1);
  p.armOutR = r(2);
  p.twistR = r(3);
  p.shL = r(4);
  p.elbowL = r(5);
  p.armOutL = r(6);
  p.twistL = r(7);
  p.torsoYaw = yaw;
  p.headYaw = -yaw;
  const ln = -pc * (pc < 0 ? lean[0] : lean[1]);
  p.torsoPitch += ln;
  p.headPitch = -pc - ln + 0.04;
  p.cup = false;
}

/** One-handed flare gun up at pitch `up` (src/combat/weapons.ts flaregun arm). */
export function flarePose(p: Pose, up: number): void {
  p.shR = 1.5 + up;
  p.elbowR = 0.05;
  p.armOutR = -0.05;
  p.twistR = 0;
  p.headPitch = -up * 0.8;
  p.cup = false;
}

/**
 * Fist fights, from src/interiors/fight.ts swingPose: guard, then a windup (u 0..1) and the follow-through
 * (after 0..1). kind 0 punch, 1 haymaker, 2 shove.
 */
export function swingPose(p: Pose, kind: number, u: number, after: number): void {
  p.crouch = Math.max(p.crouch, 0.1);
  if (kind < 0) {
    p.shL = 1.15;
    p.elbowL = 2.1;
    p.armOutL = 0.25;
    p.shR = 0.95;
    p.elbowR = 2.2;
    p.armOutR = 0.25;
    p.torsoPitch += 0.1;
    return;
  }
  p.expr = 1;
  p.shL = 1.1;
  p.elbowL = 2.0;
  p.armOutL = 0.2;
  if (kind === 0) {
    if (after <= 0) {
      p.shR = 0.6;
      p.elbowR = 2.3;
      p.armOutR = 0.3;
      p.torsoYaw = 0.3 * u;
    } else {
      const r = 1 - after * 0.7;
      p.shR = 1.55 * r + 0.6 * (1 - r);
      p.elbowR = 0.1 + 2 * (1 - r);
      p.armOutR = 0.05;
      p.torsoYaw = -0.45 * r;
      p.torsoPitch += 0.15 * r;
    }
  } else if (kind === 1) {
    if (after <= 0) {
      p.shR = -0.4 - 0.4 * u;
      p.elbowR = 1.2;
      p.armOutR = 1.3;
      p.torsoYaw = 0.8 * u;
      p.torsoPitch -= 0.15 * u;
      p.kneeL += 0.25;
      p.kneeR += 0.25;
    } else {
      const r = 1 - after;
      p.shR = 1.45;
      p.elbowR = 0.25;
      p.armOutR = 0.7 * r + 0.2;
      p.torsoYaw = -0.95 * (0.3 + 0.7 * r);
      p.torsoPitch += 0.35 * r;
    }
  } else {
    if (after <= 0) {
      p.shL = p.shR = 1.0;
      p.elbowL = p.elbowR = 1.9;
      p.armOutL = p.armOutR = 0.25;
      p.torsoPitch -= 0.05;
    } else {
      const r = 1 - after * 0.6;
      p.shL = p.shR = 1.5;
      p.elbowL = p.elbowR = 0.2 + (1 - r) * 1.5;
      p.armOutL = p.armOutR = 0.12;
      p.torsoPitch += 0.3 * r;
      p.hipL += 0.4 * r;
      p.kneeL += 0.3 * r;
    }
  }
}

/** Over the bouncer's shoulder, face down, kicking (src/interiors/fight.ts carriedPose). Call on a reset pose. */
export function carriedPose(p: Pose, t: number): void {
  p.rootPitch = -Math.PI / 2;
  p.rootY = 1.32;
  p.kneeL = 0.6 + Math.sin(t * 9) * 0.5;
  p.kneeR = 0.6 - Math.sin(t * 9) * 0.5;
  p.shL = p.shR = 2.9 + Math.sin(t * 7) * 0.3;
  p.armOutL = p.armOutR = 0.3;
  p.elbowL = p.elbowR = 0.4;
  p.expr = 1;
}

// ------------------------------------------------------------------ materials / textures

const lam = (color: THREE.ColorRepresentation, glow = 0.12) => {
  const c = new THREE.Color(color);
  return new THREE.MeshLambertMaterial({ color: c, emissive: c.clone().multiplyScalar(glow) });
};
let glowTex: THREE.Texture | null = null;
function glowDot(): THREE.Texture {
  if (glowTex) return glowTex;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.25, "rgba(255,255,255,0.7)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}
/** an additive glow sprite (lights, flashes, the flare) */
export function glowSprite(color: THREE.ColorRepresentation, size: number): THREE.Sprite {
  const m = new THREE.SpriteMaterial({ map: glowDot(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false });
  const s = new THREE.Sprite(m);
  s.scale.setScalar(size);
  s.renderOrder = 3;
  s.visible = false;
  return s;
}

// ------------------------------------------------------------------ drinks

export const DRINK = ["#2b1d16", "#5fc46a", "#d9961a", "#c8323a", "#e8e2c8", "#2b1d16"];

/** A shot glass with its liquid (origin = the glass's base). */
function shotGlass(liquid: string, glassMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  g.scale.setScalar(1.5); // read at a glance
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.019, 0.06, 8, 1, true).translate(0, 0.03, 0), glassMat);
  const fill = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.018, 0.042, 8).translate(0, 0.023, 0), lam(liquid, 0.35));
  fill.name = "fill";
  g.add(glass, fill);
  return g;
}

export class Drinks {
  readonly group = new THREE.Group();
  readonly shots: THREE.Group[] = [];
  /** the shot ski: a ski with four glasses screwed on (origin = its middle, length along X) */
  readonly ski = new THREE.Group();
  readonly bottle: THREE.Group;
  constructor(parent: THREE.Object3D) {
    const glassMat = new THREE.MeshLambertMaterial({
      color: 0xdfeaf2,
      emissive: 0x334048,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    for (let i = 0; i < 6; i++) {
      const s = shotGlass(DRINK[i], glassMat);
      this.shots.push(s);
      this.group.add(s);
    }
    const board = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.025, 0.1), lam("#c8202a", 0.2));
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.027, 0.03), lam("#f4f1e8", 0.2));
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.025, 0.1).translate(0.1, 0, 0), lam("#c8202a", 0.2));
    tip.position.set(1.0, 0.03, 0);
    tip.rotation.z = 0.35;
    this.ski.add(board, stripe, tip);
    for (let i = 0; i < 4; i++) {
      const s = shotGlass(DRINK[(i + 1) % DRINK.length], glassMat);
      s.position.set(-0.75 + i * 0.5, 0.012, 0);
      this.ski.add(s);
    }
    this.group.add(this.ski);
    // a beer bottle (thrown in the brawl): brown glass, a label, neck along +Y
    this.bottle = new THREE.Group();
    const bm = lam("#5a3412", 0.25);
    this.bottle.add(
      new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.033, 0.15, 8).translate(0, 0.075, 0), bm),
      new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.031, 0.08, 8).translate(0, 0.19, 0), bm),
      new THREE.Mesh(new THREE.CylinderGeometry(0.0335, 0.0335, 0.06, 8).translate(0, 0.075, 0), lam("#e9dfc4", 0.2)),
    );
    this.group.add(this.bottle);
    this.hide();
    parent.add(this.group);
  }
  hide(): void {
    for (const s of this.shots) s.visible = false;
    this.ski.visible = false;
    this.bottle.visible = false;
  }
}

// ------------------------------------------------------------------ guns (model +Y = barrel, -Z = top, origin = right fist)

export class Guns {
  readonly rifle = new THREE.Group();
  readonly pistol = new THREE.Group();
  readonly flare = new THREE.Group();
  /** muzzle flash (world space, placed per frame) */
  readonly flash: THREE.Sprite;
  readonly flareBall: THREE.Sprite;
  readonly flareCore: THREE.Sprite;
  constructor(parent: THREE.Object3D) {
    const wood = lam("#6b4426", 0.15),
      metal = lam("#2a2c30", 0.1),
      orange = lam("#ff6a1a", 0.3);
    const box = (w: number, l: number, h: number, y: number, z: number, m: THREE.Material) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, l, h), m);
      b.position.set(0, y, z);
      return b;
    };
    // hunting rifle: stock behind the fist (to the shoulder), action, barrel, scope on top
    this.rifle.add(box(0.045, 0.36, 0.09, -0.16, 0.02, wood), box(0.04, 0.32, 0.05, 0.17, 0.0, wood), box(0.035, 0.12, 0.045, 0.02, -0.01, metal));
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.013, 0.5, 6), metal);
    barrel.position.set(0, 0.5, -0.02);
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.26, 8), metal);
    scope.position.set(0, 0.08, -0.07);
    this.rifle.add(barrel, scope);
    this.rifle.userData.muzzle = 0.76;
    // pistol: grip down from the fist, slide forward
    this.pistol.add(box(0.03, 0.17, 0.035, 0.07, -0.03, metal), box(0.028, 0.035, 0.1, 0.0, 0.03, metal));
    this.pistol.userData.muzzle = 0.17;
    // flare gun: fat orange barrel
    const fb = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.2, 8), orange);
    fb.position.set(0, 0.09, -0.03);
    this.flare.add(fb, box(0.03, 0.04, 0.1, 0.0, 0.03, orange));
    this.flare.userData.muzzle = 0.2;
    // a little over life size: they are a few pixels on a phone otherwise
    for (const [g, k] of [
      [this.rifle, 1.1],
      [this.pistol, 1.6],
      [this.flare, 1.4],
    ] as const) {
      const inner = new THREE.Group();
      inner.add(...g.children);
      inner.scale.setScalar(k);
      g.add(inner);
      g.userData.muzzle = (g.userData.muzzle as number) * k;
    }
    for (const g of [this.rifle, this.pistol, this.flare]) {
      g.matrixAutoUpdate = false;
      g.traverse((o) => ((o as THREE.Mesh).isMesh ? ((o as THREE.Mesh).castShadow = true) : 0));
      parent.add(g);
    }
    this.flash = glowSprite("#ffd27a", 0.7);
    this.flareBall = glowSprite("#ff3b22", 3.2);
    this.flareCore = glowSprite("#fff0e0", 0.7);
    parent.add(this.flash, this.flareBall, this.flareCore);
    this.hide();
  }
  /** the muzzle of a held gun (after Hands.hold), in world space */
  muzzle(g: THREE.Object3D, out: THREE.Vector3): THREE.Vector3 {
    return out.set(0, g.userData.muzzle as number, -0.02).applyMatrix4(g.matrix);
  }
  hide(): void {
    this.rifle.visible = this.pistol.visible = this.flare.visible = false;
    this.flash.visible = this.flareBall.visible = this.flareCore.visible = false;
  }
}

// ------------------------------------------------------------------ the moose (procedural; the game's are private)

export class Moose {
  readonly root = new THREE.Group();
  private legs: THREE.Group[] = [];
  private head = new THREE.Group();
  constructor(parent: THREE.Object3D) {
    const fur = lam("#3b2a1f", 0.22),
      legC = lam("#8a7a66", 0.22),
      ant = lam("#cdb88e", 0.25),
      dark = lam("#1c130d", 0.1);
    const m = (g: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0) => {
      const o = new THREE.Mesh(g, mat);
      o.position.set(x, y, z);
      o.rotation.x = rx;
      o.castShadow = true;
      return o;
    };
    // forward = -Z, the withers at ~1.9 m
    this.root.add(
      m(new THREE.CapsuleGeometry(0.48, 1.3, 3, 8).rotateX(Math.PI / 2), fur, 0, 1.45, 0.05),
      m(new THREE.SphereGeometry(0.55, 8, 6).scale(0.9, 0.8, 1), fur, 0, 1.72, -0.55), // the hump
      m(new THREE.CylinderGeometry(0.22, 0.3, 0.8, 7), fur, 0, 1.85, -1.0, -0.9),
    );
    // head: long, roman nose, a dewlap, palm antlers
    this.head.position.set(0, 2.05, -1.3);
    this.head.add(
      m(new THREE.BoxGeometry(0.3, 0.32, 0.75).translate(0, -0.1, -0.3), fur, 0, 0, 0, 0.5),
      m(new THREE.BoxGeometry(0.24, 0.24, 0.2), dark, 0, -0.36, -0.6, 0.5),
      m(new THREE.BoxGeometry(0.06, 0.3, 0.12), fur, 0, -0.38, -0.1),
    );
    for (const s of [-1, 1]) {
      const palm = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.05, 0.36).translate(0.34, 0, 0), ant);
      palm.position.set(s * 0.12, 0.12, 0.05);
      palm.rotation.set(0, s > 0 ? -0.2 : Math.PI + 0.2, s * 0.35);
      for (let k = 0; k < 4; k++) {
        const tine = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 0.04), ant);
        tine.position.set(0.12 + k * 0.15, 0.08, -0.16 + (k % 2) * 0.05);
        palm.add(tine);
      }
      this.head.add(palm);
      const ear = m(new THREE.BoxGeometry(0.06, 0.2, 0.1), fur, s * 0.2, 0.08, 0.15);
      ear.rotation.z = s * 0.8;
      this.head.add(ear);
    }
    this.root.add(this.head);
    for (let k = 0; k < 4; k++) {
      const front = k < 2,
        side = k % 2 ? 1 : -1;
      const leg = new THREE.Group();
      leg.position.set(side * 0.28, 1.2, front ? -0.6 : 0.65);
      leg.add(m(new THREE.CylinderGeometry(0.09, 0.06, 1.2, 6).translate(0, -0.6, 0), legC, 0, 0, 0));
      this.legs.push(leg);
      this.root.add(leg);
    }
    this.root.visible = false;
    parent.add(this.root);
  }
  /** gallop phase (rad), gait 0..1, head toss 0..1 */
  place(x: number, y: number, z: number, yaw: number, phase: number, gait: number, toss: number): void {
    const r = this.root;
    r.visible = true;
    r.position.set(x, y + Math.abs(Math.sin(phase)) * 0.18 * gait, z);
    r.rotation.set(Math.sin(phase) * 0.06 * gait, yaw, 0, "YXZ");
    this.head.rotation.set(-0.25 * toss + Math.sin(phase + 1) * 0.1 * gait, 0, 0);
    for (let k = 0; k < 4; k++) {
      const front = k < 2,
        side = k % 2 ? 1 : -1;
      const ph = phase + (front ? 0 : Math.PI * 0.9) + (side > 0 ? 0.35 : 0);
      this.legs[k].rotation.set(Math.sin(ph) * 0.7 * gait, 0, 0);
    }
  }
  hide(): void {
    this.root.visible = false;
  }
}

// ------------------------------------------------------------------ the jet (parody livery) and a runway

function liveryTex(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 64;
  const g = c.getContext("2d")!;
  g.clearRect(0, 0, 512, 64);
  g.fillStyle = "#1b3c78";
  g.font = "bold 46px Arial, sans-serif";
  g.textBaseline = "middle";
  g.fillText("KAAMOS AIR", 14, 34);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

export class Jet {
  readonly root = new THREE.Group();
  readonly gear = new THREE.Group();
  /** landing lights (front), nav lights and the beacon */
  private lights: THREE.Sprite[] = [];
  private beacon: THREE.Sprite;
  constructor(parent: THREE.Object3D) {
    const white = lam("#eef1f5", 0.18),
      blue = lam("#1b3c78", 0.2),
      grey = lam("#9aa2ab", 0.15),
      dark = lam("#20242a", 0.05),
      win = lam("#1a2230", 0.4);
    const add = (g: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, to: THREE.Object3D = this.root) => {
      const o = new THREE.Mesh(g, mat);
      o.position.set(x, y, z);
      o.rotation.set(rx, ry, rz);
      o.castShadow = true;
      to.add(o);
      return o;
    };
    // fuselage along -Z (nose forward), 37 m
    add(new THREE.CylinderGeometry(2, 2, 26, 14, 1, true), white, 0, 0, 0, Math.PI / 2);
    add(new THREE.SphereGeometry(2, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 2.6, 1), white, 0, 0, -13, -Math.PI / 2);
    add(new THREE.CylinderGeometry(2, 0.45, 9, 14, 1, true), white, 0, 0.6, 17.4, Math.PI / 2 - 0.12);
    // windows: a dark band each side, the cheatline under it, the name
    for (const s of [-1, 1]) {
      add(new THREE.BoxGeometry(0.05, 0.32, 23), win, s * 1.975, 0.55, -1);
      add(new THREE.BoxGeometry(0.05, 0.22, 27), blue, s * 1.96, -0.1, 0);
    }
    const name = new THREE.MeshBasicMaterial({ map: liveryTex(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    for (const s of [-1, 1]) {
      const q = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.1), name);
      q.position.set(s * 2.03, 1.25, -4);
      q.rotation.y = (s * Math.PI) / 2; // reads nose-wards from either side
      this.root.add(q);
    }
    // cockpit windows
    add(new THREE.BoxGeometry(2.2, 0.45, 0.9), win, 0, 0.9, -14.2, -0.5);
    // wings: swept, a little dihedral; engines under them
    for (const s of [-1, 1]) {
      add(new THREE.BoxGeometry(16, 0.38, 4.6), grey, s * 9.5, -0.9, 1.6, 0, -s * 0.42, s * 0.08);
      add(new THREE.BoxGeometry(0.4, 1.6, 1.4), grey, s * 17.4, -0.2, 5.0, 0, -s * 0.42, 0); // winglet
      add(new THREE.CylinderGeometry(1.05, 0.9, 4.2, 12), white, s * 6.2, -2.1, -1.6, Math.PI / 2);
      add(new THREE.CylinderGeometry(0.85, 0.85, 0.1, 12), dark, s * 6.2, -2.1, -3.72, Math.PI / 2);
      add(new THREE.BoxGeometry(0.3, 1.0, 2.2), grey, s * 6.2, -1.3, -0.6);
      add(new THREE.BoxGeometry(6, 0.25, 2.6), grey, s * 3.6, 1.0, 17.2, 0, -s * 0.5, 0); // stabiliser
    }
    // the fin in the livery blue, a white reindeer-ish chevron
    add(new THREE.BoxGeometry(0.4, 6.5, 4.8), blue, 0, 4.6, 18.2, -0.45);
    add(new THREE.BoxGeometry(0.42, 1.2, 2.2), white, 0, 4.8, 18.0, -0.45, 0, 0);
    // landing gear (the group: shown on approach and on the runway)
    for (const [x, z] of [
      [-2.8, 1.8],
      [2.8, 1.8],
      [0, -11.5],
    ] as const) {
      add(new THREE.CylinderGeometry(0.16, 0.16, 2.1, 6), grey, x, -2.6, z, 0, 0, 0, this.gear);
      for (const dx of x === 0 ? [-0.25, 0.25] : [-0.38, 0.38])
        add(new THREE.CylinderGeometry(0.55, 0.55, 0.36, 12), dark, x + dx, -3.55, z, 0, 0, Math.PI / 2, this.gear);
    }
    this.root.add(this.gear);
    // lights
    for (const s of [-1, 1]) {
      const l = glowSprite("#fff6dc", 5);
      l.position.set(s * 3.4, -1.0, -1.2);
      this.lights.push(l);
      const n = glowSprite(s < 0 ? "#ff2a2a" : "#2aff5a", 1.6);
      n.position.set(s * 17.4, 0.6, 5.0);
      this.lights.push(n);
      this.root.add(l, n);
    }
    this.beacon = glowSprite("#ff3030", 1.6);
    this.beacon.position.set(0, -2.1, 2);
    this.root.add(this.beacon);
    this.root.visible = false;
    parent.add(this.root);
  }
  /** nose-down pitch (rad, + = nose up), t = for the beacon blink; lights 0..1 */
  place(x: number, y: number, z: number, yaw: number, pitch: number, roll: number, t: number, lights: number): void {
    const r = this.root;
    r.visible = true;
    r.position.set(x, y, z);
    r.rotation.set(pitch, yaw, roll, "YXZ");
    for (const l of this.lights) {
      l.visible = lights > 0.01;
      (l.material as THREE.SpriteMaterial).opacity = lights;
    }
    this.beacon.visible = Math.sin(t * 7) > 0.6;
  }
  hide(): void {
    this.root.visible = false;
  }
}

/** A ploughed strip with edge lights and a dashed centre line, laid on flat ground (a frozen lake). */
export class Runway {
  readonly root = new THREE.Group();
  constructor(parent: THREE.Object3D, len: number, wid: number) {
    const strip = new THREE.Mesh(
      new THREE.PlaneGeometry(wid, len).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ color: 0x8a9099, emissive: 0x15181c }),
    );
    strip.receiveShadow = true;
    strip.renderOrder = -1;
    this.root.add(strip);
    const dashMat = new THREE.MeshBasicMaterial({ color: 0xe9edf2 });
    const n = Math.floor(len / 50);
    const dash = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.9, 24).rotateX(-Math.PI / 2), dashMat, n);
    const m = new THREE.Matrix4();
    for (let i = 0; i < n; i++) dash.setMatrixAt(i, m.makeTranslation(0, 0.03, -len / 2 + 25 + i * 50));
    this.root.add(dash);
    const lightMat = new THREE.MeshBasicMaterial({ color: 0xffe9b0 });
    const k = Math.floor(len / 40);
    const lights = new THREE.InstancedMesh(new THREE.BoxGeometry(0.35, 0.35, 0.35), lightMat, k * 2);
    for (let i = 0; i < k; i++)
      for (const s of [0, 1]) lights.setMatrixAt(i * 2 + s, m.makeTranslation((s ? 1 : -1) * (wid / 2 + 1), 0.3, -len / 2 + 20 + i * 40));
    this.root.add(lights);
    this.root.visible = false;
    parent.add(this.root);
  }
  place(x: number, y: number, z: number, yaw: number): void {
    this.root.visible = true;
    this.root.position.set(x, y + 0.04, z);
    this.root.rotation.set(0, yaw, 0);
  }
  hide(): void {
    this.root.visible = false;
  }
}

export function disposePropTextures(): void {
  glowTex?.dispose();
  glowTex = null;
}
