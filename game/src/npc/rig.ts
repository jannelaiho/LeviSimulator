/**
 * Procedural jointed human used for the player and every NPC.
 *
 * The body is ~18 parts (pelvis, puffy jacket, head, hats, two-segment arms and legs, gloves,
 * boots, plus props: skis, poles, snowboard, sledge, beer). Each part is ONE InstancedMesh shared by
 * every character in a CharacterBatch, so a whole crowd costs ~18 draw calls. A character is posed
 * by a small set of joint angles (Pose) and coloured per instance (Look).
 *
 * Local frame: character faces -z, +x is its right, origin at the feet.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export const PART = {
  Pelvis: 0,
  Torso: 1,
  Scarf: 2,
  Head: 3,
  Beanie: 4,
  Helmet: 5,
  Fur: 6,
  UArm: 7,
  FArm: 8,
  Glove: 9,
  Thigh: 10,
  Shin: 11,
  Boot: 12,
  Ski: 13,
  Pole: 14,
  Board: 15,
  Sled: 16,
  Cup: 17,
} as const;
const PART_COUNT = 18;
/** Instances per character for each part (limbs come in pairs). */
const PER_CHAR = [1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1];

// Body dimensions (metres, at scale 1)
export const HIP_H = 0.92;
const THIGH = 0.42;
const SHIN = 0.42;
const UARM = 0.29;
const FARM = 0.27;
const SHOULDER_X = 0.2;
const HIP_X = 0.1;
const NECK_Y = 0.6;

export interface Pose {
  /** whole-body lean, pivot at the feet (rad). pitch + = falls backwards, roll + = leans left */
  rootPitch: number;
  rootRoll: number;
  rootY: number;
  crouch: number;
  pelvisYaw: number;
  /** + = forward */
  torsoPitch: number;
  /** + = leans left */
  torsoRoll: number;
  torsoYaw: number;
  /** + = looks down */
  headPitch: number;
  headYaw: number;
  /** hip flexion, + = thigh forward */
  hipL: number;
  hipR: number;
  legOutL: number;
  legOutR: number;
  /** knee flexion, + = bent */
  kneeL: number;
  kneeR: number;
  /** feet/ski pitch relative to the body frame (+ = toes up) */
  footPitch: number;
  /** shoulder flexion, + = arm forward/up */
  shL: number;
  shR: number;
  armOutL: number;
  armOutR: number;
  elbowL: number;
  elbowR: number;
  /** pole angle relative to the forearm */
  poleL: number;
  poleR: number;
  /** ski yaw (+ = tip turns left) */
  skiYawL: number;
  skiYawR: number;
  /** 0 none, 1 on feet, 2 carried on the right shoulder, 3 scattered on the snow (crash) */
  skis: 0 | 1 | 2 | 3;
  poles: boolean;
  board: boolean;
  sled: boolean;
  cup: boolean;
}

export function newPose(): Pose {
  return {
    rootPitch: 0, rootRoll: 0, rootY: 0, crouch: 0, pelvisYaw: 0,
    torsoPitch: 0, torsoRoll: 0, torsoYaw: 0, headPitch: 0, headYaw: 0,
    hipL: 0, hipR: 0, legOutL: 0.03, legOutR: 0.03, kneeL: 0.05, kneeR: 0.05, footPitch: 0,
    shL: 0, shR: 0, armOutL: 0.12, armOutR: 0.12, elbowL: 0.15, elbowR: 0.15,
    poleL: -1.2, poleR: -1.2, skiYawL: 0, skiYawR: 0,
    skis: 0, poles: false, board: false, sled: false, cup: false,
  };
}
const DEFAULT = newPose();
export function resetPose(p: Pose): Pose {
  return Object.assign(p, DEFAULT);
}

export interface Look {
  jacket: THREE.Color;
  pants: THREE.Color;
  hat: THREE.Color;
  glove: THREE.Color;
  boot: THREE.Color;
  scarf: THREE.Color;
  skin: THREE.Color;
  gear: THREE.Color;
  /** 0 beanie, 1 ski helmet + goggles, 2 fur hat */
  hatType: 0 | 1 | 2;
  scale: number;
  /** jacket puffiness (x/z scale of the torso) */
  bulk: number;
}

// ------------------------------------------------------------------ geometry
const WHITE = new THREE.Color(1, 1, 1);
function prep(g: THREE.BufferGeometry, c: THREE.ColorRepresentation = WHITE): THREE.BufferGeometry {
  if (!g.index) {
    const n = g.getAttribute("position").count;
    const idx: number[] = [];
    for (let i = 0; i < n; i++) idx.push(i);
    g.setIndex(idx);
  }
  for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
  const col = new THREE.Color(c);
  const n = g.getAttribute("position").count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    a[i * 3] = col.r;
    a[i * 3 + 1] = col.g;
    a[i * 3 + 2] = col.b;
  }
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return g;
}
function merge(...gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const m = mergeGeometries(gs, false);
  if (!m) throw new Error("npc: geometry merge failed");
  return m;
}
/** Capsule along -y from 0 to -len. */
function limb(r: number, len: number, rTop = r, seg = 7): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const cap = 3;
  for (let i = 0; i <= cap; i++) {
    const a = (i / cap) * (Math.PI / 2);
    pts.push(new THREE.Vector2(Math.sin(a) * r, -len + r - Math.cos(a) * r));
  }
  for (let i = cap; i >= 0; i--) {
    const a = (i / cap) * (Math.PI / 2);
    pts.push(new THREE.Vector2(Math.sin(a) * rTop, -rTop + Math.cos(a) * rTop));
  }
  return prep(new THREE.LatheGeometry(pts, seg));
}

function torsoGeo(): THREE.BufferGeometry {
  // Puffy jacket: a lathe profile with quilted bulges, flattened front-to-back.
  const prof: [number, number][] = [
    [0.0, -0.12], [0.15, -0.115], [0.165, -0.08], [0.17, 0.0], [0.168, 0.1], [0.175, 0.2],
    [0.185, 0.3], [0.19, 0.4], [0.18, 0.47], [0.15, 0.53], [0.09, 0.575], [0.0, 0.585],
  ];
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i < prof.length - 1; i++) {
    const [r0, y0] = prof[i];
    const [r1, y1] = prof[i + 1];
    const steps = i === 0 || i >= prof.length - 3 ? 1 : 3;
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const y = y0 + (y1 - y0) * t;
      let r = r0 + (r1 - r0) * t;
      if (y > -0.06 && y < 0.5) r += 0.009 * Math.abs(Math.sin(((y + 0.06) / 0.095) * Math.PI)); // quilting
      pts.push(new THREE.Vector2(r, y));
    }
  }
  pts.push(new THREE.Vector2(prof[prof.length - 1][0], prof[prof.length - 1][1]));
  const body = prep(new THREE.LatheGeometry(pts, 11));
  body.scale(1.12, 1, 0.74);
  // hood rolled up at the back of the neck
  const hood = prep(new THREE.SphereGeometry(1, 10, 6)).scale(0.12, 0.075, 0.07).translate(0, 0.55, 0.1);
  // darker zip line down the front
  const zip = prep(new THREE.BoxGeometry(0.018, 0.56, 0.02), 0x555555).translate(0, 0.25, -0.143);
  // hem band
  const hem = prep(new THREE.CylinderGeometry(0.168, 0.168, 0.04, 14, 1, true), 0x888888).scale(1.12, 1, 0.74).translate(0, -0.1, 0);
  return merge(body, hood, zip, hem);
}

function headGeo(): THREE.BufferGeometry {
  const skull = prep(new THREE.SphereGeometry(0.105, 11, 8)).scale(0.95, 1.12, 1).translate(0, 0.11, 0);
  const nose = prep(new THREE.SphereGeometry(0.022, 6, 4)).scale(1, 1.2, 1.1).translate(0, 0.1, -0.103);
  const eyeL = prep(new THREE.SphereGeometry(0.013, 6, 4), 0x151515).translate(-0.036, 0.128, -0.093);
  const eyeR = prep(new THREE.SphereGeometry(0.013, 6, 4), 0x151515).translate(0.036, 0.128, -0.093);
  const neck = prep(new THREE.CylinderGeometry(0.045, 0.05, 0.08, 8)).translate(0, 0.0, 0);
  const cheeks = prep(new THREE.SphereGeometry(0.02, 5, 4), 0xffb0a0).scale(1.4, 1, 1).translate(-0.06, 0.085, -0.075);
  const cheeks2 = cheeks.clone().translate(0.12, 0, 0);
  return merge(skull, nose, eyeL, eyeR, neck, cheeks, cheeks2);
}

function beanieGeo(): THREE.BufferGeometry {
  const dome = prep(new THREE.SphereGeometry(0.113, 12, 7, 0, Math.PI * 2, 0, Math.PI / 2)).scale(0.97, 1.25, 1.03).translate(0, 0.13, 0.004);
  const cuff = prep(new THREE.CylinderGeometry(0.115, 0.117, 0.045, 12), 0xd8d8d8).scale(0.97, 1, 1.03).translate(0, 0.135, 0.004);
  const pom = prep(new THREE.IcosahedronGeometry(0.042, 1), 0xf2f2f2).translate(0, 0.28, 0.01);
  return merge(dome, cuff, pom);
}
function helmetGeo(): THREE.BufferGeometry {
  const shell = prep(new THREE.SphereGeometry(0.128, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55)).scale(0.95, 1.05, 1.08).translate(0, 0.105, 0.01);
  const goggles = prep(new THREE.CylinderGeometry(0.118, 0.118, 0.06, 12, 1, true, Math.PI * 0.62, Math.PI * 0.76), 0x2a1a10)
    .scale(0.97, 1, 1.03)
    .translate(0, 0.115, 0.0);
  const lens = prep(new THREE.BoxGeometry(0.15, 0.048, 0.01), 0x8a4a10).translate(0, 0.115, -0.124);
  const strap = prep(new THREE.CylinderGeometry(0.121, 0.121, 0.025, 12, 1, true), 0x222222).scale(0.97, 1, 1.03).translate(0, 0.115, 0);
  return merge(shell, goggles, lens, strap);
}
function furGeo(): THREE.BufferGeometry {
  const crown = prep(new THREE.CylinderGeometry(0.12, 0.128, 0.12, 12)).translate(0, 0.2, 0);
  const brim = prep(new THREE.TorusGeometry(0.12, 0.03, 5, 12)).rotateX(Math.PI / 2).translate(0, 0.15, 0);
  const flapL = prep(new THREE.BoxGeometry(0.035, 0.11, 0.1)).translate(-0.115, 0.1, 0.0);
  const flapR = flapL.clone().translate(0.23, 0, 0);
  return merge(crown, brim, flapL, flapR);
}
function scarfGeo(): THREE.BufferGeometry {
  const ring = prep(new THREE.CylinderGeometry(0.07, 0.085, 0.09, 10)).translate(0, 0.58, -0.005);
  const tail = prep(new THREE.BoxGeometry(0.06, 0.2, 0.02)).rotateZ(0.15).translate(0.05, 0.47, -0.135);
  return merge(ring, tail);
}
function gloveGeo(): THREE.BufferGeometry {
  const mitt = prep(new THREE.SphereGeometry(0.05, 8, 6)).scale(0.9, 1.25, 1.05).translate(0, -FARM - 0.02, 0);
  const cuff = prep(new THREE.CylinderGeometry(0.058, 0.055, 0.06, 8)).translate(0, -FARM + 0.04, 0);
  return merge(mitt, cuff);
}
function bootGeo(): THREE.BufferGeometry {
  const shaft = prep(new THREE.CylinderGeometry(0.07, 0.075, 0.14, 8)).translate(0, 0.0, 0.005);
  const foot = prep(new THREE.BoxGeometry(0.11, 0.08, 0.26)).translate(0, -0.05, -0.05);
  const toe = prep(new THREE.SphereGeometry(0.055, 8, 5)).scale(1, 0.75, 1).translate(0, -0.05, -0.17);
  const sole = prep(new THREE.BoxGeometry(0.115, 0.025, 0.29), 0x303030).translate(0, -0.093, -0.06);
  return merge(shaft, foot, toe, sole);
}
function skiGeo(): THREE.BufferGeometry {
  const body = prep(new THREE.BoxGeometry(0.085, 0.022, 1.55)).translate(0, -0.117, -0.05);
  const tip = prep(new THREE.BoxGeometry(0.08, 0.02, 0.2)).rotateX(0.45).translate(0, -0.08, -0.905);
  const tail = prep(new THREE.BoxGeometry(0.083, 0.02, 0.1)).rotateX(-0.25).translate(0, -0.1, 0.765);
  const binding = prep(new THREE.BoxGeometry(0.07, 0.03, 0.34), 0x333333).translate(0, -0.095, -0.05);
  return merge(body, tip, tail, binding);
}
function poleGeo(): THREE.BufferGeometry {
  const shaft = prep(new THREE.CylinderGeometry(0.009, 0.007, 1.12, 5), 0xb8bcc4).translate(0, -0.56, 0);
  const grip = prep(new THREE.CylinderGeometry(0.017, 0.015, 0.13, 6), 0x1a1a1a).translate(0, -0.02, 0);
  const basket = prep(new THREE.CylinderGeometry(0.045, 0.045, 0.01, 8), 0x222222).translate(0, -1.02, 0);
  return merge(shaft, grip, basket);
}
function boardGeo(): THREE.BufferGeometry {
  const deck = prep(new THREE.BoxGeometry(1.22, 0.025, 0.27)).translate(0, 0.0125, 0);
  const n1 = prep(new THREE.CylinderGeometry(0.135, 0.135, 0.025, 12, 1, false, 0, Math.PI)).translate(0, 0.0125, 0).rotateY(0).translate(0.61, 0.04, 0);
  const n2 = prep(new THREE.CylinderGeometry(0.135, 0.135, 0.025, 12, 1, false, Math.PI, Math.PI)).translate(-0.61, 0.04, 0);
  n1.translate(0, -0.04, 0);
  n2.translate(0, -0.04, 0);
  const bL = prep(new THREE.BoxGeometry(0.15, 0.06, 0.24), 0x202020).translate(-0.25, 0.05, 0);
  const bR = prep(new THREE.BoxGeometry(0.15, 0.06, 0.24), 0x202020).translate(0.25, 0.05, 0);
  return merge(deck, n1, n2, bL, bR);
}
function sledGeo(): THREE.BufferGeometry {
  // Finnish plastic "pulkka"
  const tub = prep(new THREE.BoxGeometry(0.44, 0.06, 0.78)).translate(0, 0.04, 0);
  const sideL = prep(new THREE.BoxGeometry(0.04, 0.12, 0.78)).translate(-0.22, 0.09, 0);
  const sideR = prep(new THREE.BoxGeometry(0.04, 0.12, 0.78)).translate(0.22, 0.09, 0);
  const back = prep(new THREE.BoxGeometry(0.44, 0.14, 0.04)).translate(0, 0.1, 0.38);
  const nose = prep(new THREE.CylinderGeometry(0.22, 0.22, 0.44, 10, 1, false, 0, Math.PI / 2)).rotateZ(Math.PI / 2).translate(0, 0.2, -0.39);
  nose.scale(1, 0.6, 0.6);
  const rope = prep(new THREE.CylinderGeometry(0.008, 0.008, 1.0, 4), 0x222222).rotateX(Math.PI / 2 - 0.5).translate(0, 0.38, -0.85);
  return merge(tub, sideL, sideR, back, nose, rope);
}
function cupGeo(): THREE.BufferGeometry {
  const glass = prep(new THREE.CylinderGeometry(0.036, 0.03, 0.12, 8), 0xe0a020).translate(0, 0.0, 0);
  const foam = prep(new THREE.CylinderGeometry(0.037, 0.036, 0.025, 8), 0xfff8e8).translate(0, 0.07, 0);
  return merge(glass, foam);
}

let GEOS: THREE.BufferGeometry[] | null = null;
function geometries(): THREE.BufferGeometry[] {
  if (GEOS) return GEOS;
  const pelvis = merge(
    prep(new THREE.SphereGeometry(1, 12, 8)).scale(0.16, 0.12, 0.12).translate(0, 0.0, 0),
    prep(new THREE.CylinderGeometry(0.15, 0.16, 0.1, 12)).scale(1, 1, 0.75).translate(0, 0.06, 0),
  );
  GEOS = [
    pelvis,
    torsoGeo(),
    scarfGeo(),
    headGeo(),
    beanieGeo(),
    helmetGeo(),
    furGeo(),
    limb(0.064, UARM + 0.03, 0.07),
    limb(0.056, FARM, 0.062),
    gloveGeo(),
    limb(0.074, THIGH + 0.05, 0.088),
    limb(0.066, SHIN + 0.02, 0.074),
    bootGeo(),
    skiGeo(),
    poleGeo(),
    boardGeo(),
    sledGeo(),
    cupGeo(),
  ];
  for (const g of GEOS) g.computeBoundingSphere();
  return GEOS;
}

/** Lambert material with a "night glow" term so characters stay readable in the polar night. */
export function crowdMaterial(glow: { value: number }): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNpcGlow = glow;
    sh.fragmentShader = sh.fragmentShader
      .replace("void main() {", "uniform float uNpcGlow;\nvoid main() {")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * uNpcGlow;");
  };
  m.customProgramCacheKey = () => "npc-crowd";
  return m;
}

// ------------------------------------------------------------------ batch
const _e = new THREE.Euler();
const _t = new THREE.Matrix4();
const _s = new THREE.Vector3();
const R0 = new THREE.Matrix4();
const R = new THREE.Matrix4();
const Pm = new THREE.Matrix4();
const Tm = new THREE.Matrix4();
const Hm = new THREE.Matrix4();
const Sm = new THREE.Matrix4();
const Em = new THREE.Matrix4();
const Xm = new THREE.Matrix4();
const Lm = new THREE.Matrix4();
const Km = new THREE.Matrix4();
const Am = new THREE.Matrix4();
const Bm = new THREE.Matrix4();

function loc(out: THREE.Matrix4, parent: THREE.Matrix4, tx: number, ty: number, tz: number, rx: number, ry: number, rz: number, order: THREE.EulerOrder): THREE.Matrix4 {
  _e.set(rx, ry, rz, order);
  _t.makeRotationFromEuler(_e);
  _t.elements[12] = tx;
  _t.elements[13] = ty;
  _t.elements[14] = tz;
  return out.multiplyMatrices(parent, _t);
}

export class CharacterBatch {
  readonly group = new THREE.Group();
  readonly glow = { value: 0 };
  private meshes: THREE.InstancedMesh[] = [];
  private counts = new Int32Array(PART_COUNT);
  private caps: number[] = [];
  /** characters drawn in the last frame */
  drawn = 0;

  constructor(readonly capacity: number, name = "characters") {
    this.group.name = name;
    const geos = geometries();
    const mat = crowdMaterial(this.glow);
    for (let p = 0; p < PART_COUNT; p++) {
      const cap = capacity * PER_CHAR[p];
      const im = new THREE.InstancedMesh(geos[p], mat, cap);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
      im.instanceColor.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false;
      im.count = 0;
      im.name = name + "-" + p;
      this.meshes.push(im);
      this.caps.push(cap);
      this.group.add(im);
    }
  }

  begin(): void {
    this.counts.fill(0);
    this.drawn = 0;
  }

  private put(part: number, m: THREE.Matrix4, c: THREE.Color): void {
    const i = this.counts[part];
    if (i >= this.caps[part]) return;
    this.counts[part] = i + 1;
    const im = this.meshes[part];
    m.toArray(im.instanceMatrix.array as Float32Array, i * 16);
    const a = im.instanceColor!.array as Float32Array;
    a[i * 3] = c.r;
    a[i * 3 + 1] = c.g;
    a[i * 3 + 2] = c.b;
  }

  /** Draw one character. lod 0 = full, 1 = no arms/feet details (far away). */
  add(x: number, y: number, z: number, yaw: number, pose: Pose, look: Look, lod = 0): void {
    if (this.drawn >= this.capacity) return;
    this.drawn++;
    const sc = look.scale;
    // root frames: R0 without body lean (props lying on the snow), R with lean
    _e.set(0, yaw, 0, "YXZ");
    R0.makeRotationFromEuler(_e);
    R0.scale(_s.set(sc, sc, sc));
    R0.elements[12] = x;
    R0.elements[13] = y + pose.rootY;
    R0.elements[14] = z;
    loc(R, R0, 0, 0, 0, pose.rootPitch, 0, pose.rootRoll, "XYZ");

    // pelvis + torso + head
    loc(Pm, R, 0, HIP_H - pose.crouch, 0, 0, pose.pelvisYaw, 0, "XYZ");
    this.put(PART.Pelvis, Pm, look.pants);
    loc(Tm, Pm, 0, 0.05, 0, -pose.torsoPitch, pose.torsoYaw, pose.torsoRoll, "XZY");
    Xm.copy(Tm).scale(_s.set(look.bulk, 1, look.bulk));
    this.put(PART.Torso, Xm, look.jacket);
    if (lod === 0) this.put(PART.Scarf, Tm, look.scarf);
    loc(Hm, Tm, 0, NECK_Y, 0, -pose.headPitch, pose.headYaw, 0, "YXZ");
    this.put(PART.Head, Hm, look.skin);
    this.put(look.hatType === 0 ? PART.Beanie : look.hatType === 1 ? PART.Helmet : PART.Fur, Hm, look.hat);

    // arms
    if (lod === 0) {
      for (let s = -1; s <= 1; s += 2) {
        const L = s < 0;
        loc(Sm, Tm, s * SHOULDER_X * look.bulk, 0.48, 0, L ? pose.shL : pose.shR, 0, s * (L ? pose.armOutL : pose.armOutR), "ZXY");
        this.put(PART.UArm, Sm, look.jacket);
        const elbow = L ? pose.elbowL : pose.elbowR;
        loc(Em, Sm, 0, -UARM, 0, elbow, 0, 0, "XYZ");
        this.put(PART.FArm, Em, look.jacket);
        this.put(PART.Glove, Em, look.glove);
        if (pose.poles) {
          loc(Xm, Em, 0, -FARM - 0.02, 0, L ? pose.poleL : pose.poleR, 0, 0, "XYZ");
          this.put(PART.Pole, Xm, look.gear);
        }
        if (!L && pose.cup) {
          loc(Xm, Em, 0, -FARM - 0.03, -0.04, pose.torsoPitch - pose.shR - elbow, 0, 0, "XYZ");
          this.put(PART.Cup, Xm, WHITE);
        }
      }
    }

    // legs
    for (let s = -1; s <= 1; s += 2) {
      const L = s < 0;
      const hip = L ? pose.hipL : pose.hipR;
      const knee = L ? pose.kneeL : pose.kneeR;
      const out = L ? pose.legOutL : pose.legOutR;
      loc(Lm, Pm, s * HIP_X, 0, 0, hip, 0, s * out, "ZXY");
      this.put(PART.Thigh, Lm, look.pants);
      loc(Km, Lm, 0, -THIGH, 0, -knee, 0, 0, "XYZ");
      this.put(PART.Shin, Km, look.pants);
      if (lod === 0 || pose.skis === 1) {
        loc(Am, Km, 0, -SHIN, 0, -(hip - knee) + pose.footPitch, L ? pose.skiYawL : pose.skiYawR, -s * out, "ZYX");
        if (lod === 0) this.put(PART.Boot, Am, look.boot);
        if (pose.skis === 1) this.put(PART.Ski, Am, look.gear);
      }
    }

    // props
    if (pose.skis === 2) {
      loc(Bm, Tm, 0.15 * look.bulk, 0.66, 0.02, 0.3, 0.1, 0.25, "XYZ");
      this.put(PART.Ski, Bm, look.gear);
      loc(Xm, Bm, 0.07, 0, 0, 0, 0, 0, "XYZ");
      this.put(PART.Ski, Xm, look.gear);
    } else if (pose.skis === 3) {
      loc(Xm, R0, -1.3, 0.1, 0.9, 0, 1.1, 0.2, "XYZ");
      this.put(PART.Ski, Xm, look.gear);
      loc(Xm, R0, 1.1, 0.1, -1.7, 0, -0.6, -0.15, "XYZ");
      this.put(PART.Ski, Xm, look.gear);
    }
    if (pose.board) {
      loc(Xm, R, 0, 0.0, 0, 0, 0, 0, "XYZ");
      this.put(PART.Board, Xm, look.gear);
    }
    if (pose.sled) {
      loc(Xm, R0, 0, 0, 1.75, 0, 0, 0, "XYZ");
      this.put(PART.Sled, Xm, look.gear);
    }
  }

  end(): void {
    for (let p = 0; p < PART_COUNT; p++) {
      const im = this.meshes[p];
      const n = this.counts[p];
      im.count = n;
      im.visible = n > 0;
      if (n > 0) {
        im.instanceMatrix.clearUpdateRanges();
        im.instanceMatrix.addUpdateRange(0, n * 16);
        im.instanceMatrix.needsUpdate = true;
        im.instanceColor!.clearUpdateRanges();
        im.instanceColor!.addUpdateRange(0, n * 3);
        im.instanceColor!.needsUpdate = true;
      }
    }
  }
}
