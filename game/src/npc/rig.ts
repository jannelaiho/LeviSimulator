import { copyPose } from "./copyPose";
import { loc } from "./localMatrix";
import * as THREE from "three";
import { artMaterial, artValue } from "../art/hooks";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { box as roundBox } from "../world/mesh";
import { FLAG_GLSL, flagUniforms, updateFlagUniforms } from "../render/flagCloth";
import { carriedFlag, CARRIED_PHASE } from "../render/flagSim";
import { CHEST_LOAD, LOADS, type LoadLook } from "./loads";
import { pushCigTip } from "./smokeTips";
import { skiless } from "../crime/skiless";
import { FEAT, type Look } from "./rigTypes";
import { BodyMeshes, BONE, bodyData } from "./body/mesh";
import type { Footing, GroundAt } from "./body/footing";
import type { FlightAt } from "./body/steps";
import { footingOf, moved, seated, unmoved, type Motion, type Spot } from "./body/motion";
import { boardOnSnow, footOnSnow, reach, snowPlane, xcSkiUnder, type LegAngles } from "./skiFeet";
import { EYES, FARM, HEAD_TOP, HIP_H, HIP_X, LEG, newArmFrame, newBodyFrame, placeArm, placeBody, placeRoot, MOUTH, SHIN, THIGH } from "./skeleton";
export { FEAT } from "./rigTypes";
export type { Look } from "./rigTypes";
const _cigTip = new THREE.Vector3(),
  _cigMouth = new THREE.Vector3();

export const PART = {
  Ski: 0,
  Pole: 1,
  Board: 2,
  Sled: 3,
  Cup: 4,
  Badge: 5,
  Akja: 6,
  Shovel: 7,
  Phone: 8,
  Flag: 9,
  Counter: 10,
  LowFull: 11,
  Cig: 12,
  Bottle: 13,
  Shot: 14,
  Mug: 15,
  Food: 16,
  Small: 17,
  Rocket: 18,
} as const;
const PART_COUNT = 19;
const SHARED_MESH: readonly (readonly number[])[] = [
  [PART.Ski, PART.Pole, PART.Board, PART.Sled],
  [
    PART.Cup,
    PART.Badge,
    PART.Akja,
    PART.Shovel,
    PART.Phone,
    PART.Flag,
    PART.Counter,
    PART.Cig,
    PART.Bottle,
    PART.Shot,
    PART.Mug,
    PART.Food,
    PART.Small,
    PART.Rocket,
  ],
];
const MESH_PARTS: number[][] = [];
const SLOT: number[] = [];
const SUB: number[] = [];
for (let p = 0; p < PART_COUNT; p++) {
  const group = SHARED_MESH.find((g) => g.includes(p));
  if (group && group[0] !== p) continue;
  const parts = group ? [...group] : [p];
  parts.forEach((q, i) => {
    SLOT[q] = MESH_PARTS.length;
    SUB[q] = i;
  });
  MESH_PARTS.push(parts);
}
const MESH_COUNT = MESH_PARTS.length;
const PER_CHAR = [2, 2, 0.3, 0.2, 0.4, 0.1, 0.05, 0.05, 0.1, 0.05, 0.05, 1, 0.1, 0.05, 0.05, 0.05, 0.05, 0.05, 0.05];

export { HIP_H, SHIN, THIGH };

export interface Pose {
  rootPitch: number;
  rootRoll: number;
  rootY: number;
  rootYaw: number;
  rootX: number;
  rootZ: number;
  crouch: number;
  pelvisYaw: number;
  torsoPitch: number;
  torsoRoll: number;
  torsoYaw: number;
  headPitch: number;
  headYaw: number;
  hipL: number;
  hipR: number;
  legOutL: number;
  legOutR: number;
  kneeL: number;
  kneeR: number;
  footPitch: number;
  footRoll: number;
  /** how far skis or a board are tipped on edge */
  edge: number;
  /** 1 when the legs bend by themselves to keep skis or a board on the snow */
  stand: number;
  footL: number;
  footR: number;
  /** How far a foot in the air has come on its way to the next step, 0 to 1; 0 for one that stands. */
  swingL: number;
  swingR: number;
  /** How far ahead of the hips, as they are now, that foot will stand. */
  plantL: number;
  plantR: number;
  shL: number;
  shR: number;
  armOutL: number;
  armOutR: number;
  elbowL: number;
  elbowR: number;
  twistL: number;
  twistR: number;
  /** 0 is an open hand, 1 a fist; poles, a shovel, a flag, a phone and whatever is drunk or eaten close it anyway */
  fistL: number;
  fistR: number;
  poleL: number;
  poleR: number;
  skiYawL: number;
  skiYawR: number;
  skis: 0 | 1 | 2 | 3;
  poles: boolean;
  board: boolean;
  boardCarry: boolean;
  boardLeft: boolean;
  /** Something else carries the body, so the feet leave the slope of the ground alone. */
  aloft: boolean;
  sled: boolean;
  cup: boolean;
  badge: boolean;
  akja: boolean;
  shovel: boolean;
  phone: boolean;
  flag: boolean;
  counter: boolean;
  expr: number;
  xc: boolean;
  xcSkiL: number;
  xcSkiR: number;
  /** 1 when cross-country skis lie on the snow however the body above them leans */
  xcStand: number;
  /** 1 under a car's roof, where a tall hat flattens; anything over 1 is how many metres lower that roof is */
  underRoof: number;
}
export type SmokePose = Pose & { cig?: number; cigPuff?: number };
/** How far the arms are free to rest, and where the idle pose left them: anything that moves an arm afterwards keeps it. */
export type RestPose = Pose & { rest?: number; restArms?: number };
/** `steady`: how far the body keeps to its pose, without idle sway, because a hand has to be at an exact place, 0 to 1. */
export type HandPose = Pose & { held?: number; heldL?: boolean; heldTilt?: number; steady?: number };
export type AnimatedPose = SmokePose & HandPose & RestPose;
export type BlendPose = Omit<AnimatedPose, "skis"> & { skis: number };
type NumericPoseKey = {
  [K in keyof BlendPose]-?: NonNullable<BlendPose[K]> extends number ? K : never;
}[keyof BlendPose];
export const NUMERIC_POSE_KEYS = [
  "rootPitch",
  "rootRoll",
  "rootY",
  "rootYaw",
  "rootX",
  "rootZ",
  "crouch",
  "pelvisYaw",
  "torsoPitch",
  "torsoRoll",
  "torsoYaw",
  "headPitch",
  "headYaw",
  "hipL",
  "hipR",
  "legOutL",
  "legOutR",
  "kneeL",
  "kneeR",
  "footPitch",
  "footRoll",
  "edge",
  "stand",
  "footL",
  "footR",
  "swingL",
  "swingR",
  "plantL",
  "plantR",
  "shL",
  "shR",
  "armOutL",
  "armOutR",
  "elbowL",
  "elbowR",
  "twistL",
  "twistR",
  "fistL",
  "fistR",
  "poleL",
  "poleR",
  "skiYawL",
  "skiYawR",
  "skis",
  "expr",
  "xcSkiL",
  "xcSkiR",
  "xcStand",
  "underRoof",
  "cig",
  "cigPuff",
  "held",
  "heldTilt",
  "steady",
  "rest",
  "restArms",
] as const satisfies readonly NumericPoseKey[];

export const NEUTRAL_POSE: Readonly<Pose> = {
  rootPitch: 0,
  rootRoll: 0,
  rootY: 0,
  rootYaw: 0,
  rootX: 0,
  rootZ: 0,
  crouch: 0,
  pelvisYaw: 0,
  torsoPitch: 0,
  torsoRoll: 0,
  torsoYaw: 0,
  headPitch: 0,
  headYaw: 0,
  hipL: 0,
  hipR: 0,
  legOutL: 0.03,
  legOutR: 0.03,
  kneeL: 0.05,
  kneeR: 0.05,
  footPitch: 0,
  footRoll: 0,
  edge: 0,
  stand: 0,
  footL: 0,
  footR: 0,
  swingL: 0,
  swingR: 0,
  plantL: 0,
  plantR: 0,
  shL: 0,
  shR: 0,
  armOutL: 0.12,
  armOutR: 0.12,
  elbowL: 0.15,
  elbowR: 0.15,
  twistL: 0,
  twistR: 0,
  fistL: 0,
  fistR: 0,
  poleL: -1.2,
  poleR: -1.2,
  skiYawL: 0,
  skiYawR: 0,
  skis: 0,
  poles: false,
  board: false,
  boardCarry: false,
  boardLeft: false,
  aloft: false,
  sled: false,
  cup: false,
  badge: false,
  akja: false,
  shovel: false,
  phone: false,
  flag: false,
  counter: false,
  expr: 0,
  xc: false,
  xcSkiL: 0,
  xcSkiR: 0,
  xcStand: 0,
  underRoof: 0,
};

export function newPose(): Pose {
  const p: Pose = { ...NEUTRAL_POSE };
  const optional: Required<Omit<AnimatedPose, keyof Pose>> = { cig: 0, cigPuff: 0, held: 0, heldL: false, heldTilt: 0, steady: 0, rest: 0, restArms: 0 };
  return Object.assign(p, optional);
}
const DEFAULT = newPose();
export function resetPose(p: Pose): Pose {
  return copyPose(p, DEFAULT);
}

const MOUTHS = FEAT.SMILE | FEAT.MOUTH_O | FEAT.FLAT;
const DEFAULT_FEAT = FEAT.HAIR | FEAT.MITTEN | FEAT.SMILE | FEAT.LACES;

const WHITE = new THREE.Color(1, 1, 1);
const INST = 0,
  FIXED = 1,
  ACC = 2;
const FLUTTER = 4;
function bitIndex(f: number): number {
  return f ? Math.round(Math.log2(f)) : 0;
}
function prep(g: THREE.BufferGeometry, c: THREE.ColorRepresentation = WHITE, src = INST, feat = 0, anim = 0): THREE.BufferGeometry {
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
  const t = new Float32Array(n * 3);
  const fb = bitIndex(feat);
  for (let i = 0; i < n; i++) {
    a[i * 3] = col.r;
    a[i * 3 + 1] = col.g;
    a[i * 3 + 2] = col.b;
    t[i * 3] = src;
    t[i * 3 + 1] = fb;
    t[i * 3 + 2] = anim;
  }
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
  g.setAttribute("npcTone", new THREE.BufferAttribute(t, 3));
  return g;
}
const fixed = (g: THREE.BufferGeometry, c: THREE.ColorRepresentation, feat = 0) => prep(g, c, FIXED, feat);
function merge(...gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const m = mergeGeometries(gs, false);
  if (!m) throw new Error("npc: geometry merge failed");
  return m;
}
function flameTongue(w: number, h: number, lean: number): THREE.BufferGeometry[] {
  const shape = (k: number): THREE.Shape => {
    const s = new THREE.Shape();
    const a = (w / 2) * k;
    const t = h * k;
    s.moveTo(-a, 0);
    s.bezierCurveTo(-a * 1.1, t * 0.35, -a * 0.2 + lean * 0.3, t * 0.55, lean, t);
    s.bezierCurveTo(a * 0.1 + lean * 0.4, t * 0.62, a * 1.15, t * 0.32, a, 0);
    s.closePath();
    return s;
  };
  // flat, front face only: they are on every close character's mesh, so they must stay cheap
  const outline = new THREE.ShapeGeometry(shape(1), 4).translate(0, 0, 0.004);
  const heart = new THREE.ShapeGeometry(shape(0.62), 4).translate(0, h * 0.02, 0.006);
  return [fixed(outline, 0xffc21a, FEAT.GEAR_FLAMES), fixed(heart, 0xe02a12, FEAT.GEAR_FLAMES)];
}
function flameRow(
  xs: number[],
  hs: number[],
  w: number,
  place: (g: THREE.BufferGeometry, x: number, i: number) => THREE.BufferGeometry,
): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  xs.forEach((x, i) => {
    for (const g of flameTongue(w, hs[i], (i % 2 ? 1 : -1) * w * 0.35)) out.push(place(g, x, i));
  });
  return out;
}

function skiGeo(): THREE.BufferGeometry {
  const body = prep(roundBox(0.085, 0.022, 1.55)).translate(0, -0.117, -0.05);
  const tip = prep(roundBox(0.08, 0.02, 0.2))
    .rotateX(0.45)
    .translate(0, -0.08, -0.905);
  const tail = prep(roundBox(0.083, 0.02, 0.1))
    .rotateX(-0.25)
    .translate(0, -0.1, 0.765);
  const binding = fixed(roundBox(0.07, 0.03, 0.34), 0x333333).translate(0, -0.095, -0.05);
  const deco = fixed(roundBox(0.087, 0.024, 0.3), 0x2a3038).translate(0, -0.117, -0.55);
  const flames = flameRow([-0.02, 0.02, -0.02, 0.02], [0.3, 0.36, 0.3, 0.36], 0.036, (g, x, i) =>
    g.rotateX(-Math.PI / 2).translate(x, -0.1055, [0.72, 0.44, -0.25, -0.58][i]!),
  );
  return merge(body, tip, tail, binding, deco, ...flames);
}
function poleGeo(): THREE.BufferGeometry {
  const shaft = prep(new THREE.CylinderGeometry(0.009, 0.007, 1.12, 5), 0xb8bcc4).translate(0, -0.56, 0);
  const grip = prep(new THREE.CylinderGeometry(0.018, 0.014, 0.13, 8), 0x1a1a1a).translate(0, -0.02, 0);
  const pommel = prep(new THREE.SphereGeometry(0.019, 6, 4), 0x262626)
    .scale(1, 0.65, 1)
    .translate(0, 0.05, 0);
  const strap = prep(new THREE.TorusGeometry(0.023, 0.0035, 4, 8, Math.PI * 1.65), 0x242424)
    .rotateZ(-Math.PI * 0.15)
    .translate(0, 0.069, 0);
  const gripRibs = [-0.047, -0.02, 0.007].map((y) =>
    prep(new THREE.TorusGeometry(0.0155, 0.0015, 3, 8), 0x515151)
      .rotateX(Math.PI / 2)
      .translate(0, y, 0),
  );
  const basket = prep(new THREE.CylinderGeometry(0.045, 0.045, 0.01, 8), 0x222222).translate(0, -1.02, 0);
  const basketRim = prep(new THREE.TorusGeometry(0.044, 0.003, 4, 12), 0x303030)
    .rotateX(Math.PI / 2)
    .translate(0, -1.02, 0);
  const basketSpokes = [
    prep(roundBox(0.006, 0.008, 0.072), 0x303030).translate(0, -1.021, 0),
    prep(roundBox(0.006, 0.008, 0.072), 0x303030)
      .rotateY(Math.PI / 2)
      .translate(0, -1.021, 0),
  ];
  const tip = prep(new THREE.ConeGeometry(0.01, 0.045, 5), 0x333333)
    .rotateX(Math.PI)
    .translate(0, -1.09, 0);
  return merge(shaft, grip, pommel, strap, ...gripRibs, basket, basketRim, ...basketSpokes, tip);
}
function boardGeo(): THREE.BufferGeometry {
  const deck = prep(roundBox(1.22, 0.025, 0.27)).translate(0, 0.0125, 0);
  const n1 = prep(new THREE.CylinderGeometry(0.135, 0.135, 0.025, 12, 1, false, 0, Math.PI))
    .translate(0, 0.0125, 0)
    .rotateY(0)
    .translate(0.61, 0.04, 0);
  const n2 = prep(new THREE.CylinderGeometry(0.135, 0.135, 0.025, 12, 1, false, Math.PI, Math.PI)).translate(-0.61, 0.04, 0);
  n1.translate(0, -0.04, 0);
  n2.translate(0, -0.04, 0);
  const bL = prep(roundBox(0.15, 0.06, 0.24), 0x202020).translate(-0.25, 0.05, 0);
  const bR = prep(roundBox(0.15, 0.06, 0.24), 0x202020).translate(0.25, 0.05, 0);
  const flames = flameRow([-0.5, -0.38, -0.26, 0.26, 0.38, 0.5], [0.2, 0.26, 0.2, 0.2, 0.26, 0.2], 0.07, (g, x) =>
    g
      .rotateX(-Math.PI / 2)
      .rotateY(-Math.PI / 2)
      .translate(x, 0.0262, 0),
  );
  return merge(deck, n1, n2, bL, bR, ...flames);
}
function sledGeo(): THREE.BufferGeometry {
  const tub = prep(roundBox(0.44, 0.06, 0.78)).translate(0, 0.04, 0);
  const sideL = prep(roundBox(0.04, 0.12, 0.78)).translate(-0.22, 0.09, 0);
  const sideR = prep(roundBox(0.04, 0.12, 0.78)).translate(0.22, 0.09, 0);
  const back = prep(roundBox(0.44, 0.14, 0.04)).translate(0, 0.1, 0.38);
  const nose = prep(new THREE.CylinderGeometry(0.22, 0.22, 0.44, 10, 1, false, 0, Math.PI / 2))
    .rotateZ(Math.PI / 2)
    .translate(0, 0.2, -0.39);
  nose.scale(1, 0.6, 0.6);
  const rope = prep(new THREE.CylinderGeometry(0.008, 0.008, 1.0, 4), 0x222222)
    .rotateX(Math.PI / 2 - 0.5)
    .translate(0, 0.38, -0.85);
  return merge(tub, sideL, sideR, back, nose, rope);
}
function cigGeo(): THREE.BufferGeometry {
  const paper = fixed(new THREE.CylinderGeometry(0.0055, 0.0055, 0.06, 5).rotateX(Math.PI / 2), 0xf4f2ec).translate(0, 0, -0.05);
  const filter = fixed(new THREE.CylinderGeometry(0.0058, 0.0058, 0.022, 5).rotateX(Math.PI / 2), 0xd09a52).translate(0, 0, -0.009);
  return merge(paper, filter);
}
function cupGeo(): THREE.BufferGeometry {
  const glass = fixed(new THREE.CylinderGeometry(0.036, 0.03, 0.12, 8), 0xe0a020, FEAT.GLASS).translate(0, 0.0, 0);
  const foam = fixed(new THREE.CylinderGeometry(0.037, 0.036, 0.025, 8), 0xfff8e8, FEAT.GLASS).translate(0, 0.07, 0);
  const can = prep(new THREE.CylinderGeometry(0.031, 0.031, 0.115, 8), WHITE, ACC, FEAT.CAN).translate(0, 0.0, 0);
  const lid = fixed(new THREE.CylinderGeometry(0.028, 0.031, 0.012, 8), 0xc8ccd2, FEAT.CAN).translate(0, 0.063, 0);
  const band = fixed(new THREE.CylinderGeometry(0.0315, 0.0315, 0.025, 8, 1, true), 0xf4f4f4, FEAT.CAN).translate(0, -0.01, 0);
  return merge(glass, foam, can, lid, band);
}

function bottleGeo(): THREE.BufferGeometry {
  const body = prep(new THREE.CylinderGeometry(0.03, 0.03, 0.15, 8)).translate(0, 0.0, 0);
  const shoulder = prep(new THREE.CylinderGeometry(0.012, 0.03, 0.04, 8)).translate(0, 0.095, 0);
  const neck = prep(new THREE.CylinderGeometry(0.012, 0.012, 0.06, 6)).translate(0, 0.145, 0);
  const label = fixed(new THREE.CylinderGeometry(0.0305, 0.0305, 0.055, 8, 1, true), 0xe8e0c8).translate(0, -0.005, 0);
  return merge(body, shoulder, neck, label);
}
function shotGeo(): THREE.BufferGeometry {
  const drink = prep(new THREE.CylinderGeometry(0.019, 0.016, 0.035, 8)).translate(0, -0.005, 0);
  const rim = fixed(new THREE.CylinderGeometry(0.021, 0.02, 0.022, 8, 1, true), 0xdfe8ee, FEAT.GLASS).translate(0, 0.022, 0);
  const foot = fixed(new THREE.CylinderGeometry(0.018, 0.018, 0.01, 8), 0xdfe8ee).translate(0, -0.027, 0);
  return merge(drink, rim, foot);
}
function mugGeo(): THREE.BufferGeometry {
  const cup = prep(new THREE.CylinderGeometry(0.038, 0.034, 0.09, 10)).translate(0, 0, 0);
  const top = fixed(new THREE.CylinderGeometry(0.033, 0.033, 0.004, 10), 0x3a2418).translate(0, 0.044, 0);
  const handle = prep(new THREE.TorusGeometry(0.022, 0.007, 4, 8, Math.PI))
    .rotateZ(-Math.PI / 2)
    .translate(0.038, 0, 0);
  return merge(cup, top, handle);
}
function foodGeo(): THREE.BufferGeometry {
  return prep(new THREE.SphereGeometry(0.05, 8, 6));
}
function smallGeo(): THREE.BufferGeometry {
  return prep(new THREE.BoxGeometry(1, 1, 1));
}
function rocketGeo(): THREE.BufferGeometry {
  const tube = prep(new THREE.CylinderGeometry(0.018, 0.018, 0.24, 6)).translate(0, 0.08, 0);
  const nose = fixed(new THREE.ConeGeometry(0.024, 0.07, 6), 0xdedede).translate(0, 0.235, 0);
  const stick = fixed(new THREE.BoxGeometry(0.006, 0.2, 0.006), 0xa8753f).translate(0, -0.14, 0);
  return merge(tube, nose, stick);
}

function badgeGeo(): THREE.BufferGeometry {
  return merge(prep(roundBox(0.2, 0.06, 0.02)).translate(0, 0.33, 0.142), prep(roundBox(0.06, 0.2, 0.02)).translate(0, 0.33, 0.142));
}
function akjaGeo(): THREE.BufferGeometry {
  const hull = prep(roundBox(0.62, 0.22, 2.1)).translate(0, 0.13, 0);
  const nose = prep(new THREE.CylinderGeometry(0.31, 0.31, 0.62, 8, 1, false, 0, Math.PI))
    .rotateZ(Math.PI / 2)
    .scale(1, 0.7, 0.8)
    .translate(0, 0.13, -1.05);
  const rimL = prep(roundBox(0.05, 0.05, 2.1), 0x333333).translate(-0.31, 0.25, 0);
  const rimR = rimL.clone().translate(0.62, 0, 0);
  const shaftL = prep(new THREE.CylinderGeometry(0.02, 0.02, 1.6, 4), 0x555555)
    .rotateX(Math.PI / 2 - 0.3)
    .translate(-0.3, 0.45, -1.8);
  const shaftR = shaftL.clone().translate(0.6, 0, 0);
  return merge(hull, nose, rimL, rimR, shaftL, shaftR);
}
function shovelGeo(): THREE.BufferGeometry {
  const shaft = prep(new THREE.CylinderGeometry(0.018, 0.018, 1.15, 5), 0x7a5a3a).translate(0, -0.525, 0);
  const blade = prep(roundBox(0.42, 0.36, 0.03))
    .rotateX(0.3)
    .translate(0, -1.15, -0.04);
  return merge(shaft, blade);
}
function phoneGeo(): THREE.BufferGeometry {
  const body = prep(roundBox(0.075, 0.15, 0.012), 0x111111).translate(0, -0.06, -0.03);
  const screen = fixed(roundBox(0.064, 0.13, 0.004), 0x8fc8ff).translate(0, -0.06, -0.023);
  return merge(body, screen);
}
function flagGeo(): THREE.BufferGeometry {
  const pole = prep(new THREE.CylinderGeometry(0.012, 0.012, 1.4, 5), 0xdddddd).translate(0, -0.6, 0);
  const cloth = prep(new THREE.BoxGeometry(0.015, 0.32, 0.48, 1, 2, 8), WHITE, INST, 0, FLUTTER).translate(0, -1.12, 0.25);
  return merge(pole, cloth);
}
function counterGeo(): THREE.BufferGeometry {
  const body = prep(roundBox(1.9, 1.0, 0.55), 0x6b4a2e).translate(0, 0.5, -0.75);
  const top = prep(roundBox(2.0, 0.06, 0.65), 0xeeeeee).translate(0, 1.03, -0.75);
  const taps = prep(roundBox(0.3, 0.25, 0.1), 0xc0c0c0).translate(0.4, 1.18, -0.75);
  const sign = prep(roundBox(1.9, 0.25, 0.04), 0xd02020).translate(0, 0.75, -1.04);
  return merge(body, top, taps, sign);
}
function lowFullGeo(): THREE.BufferGeometry {
  const body = prep(new THREE.CapsuleGeometry(0.19, 0.36, 2, 6))
    .scale(1.1, 1, 0.72)
    .translate(0, 1.3, 0);
  const legL = prep(new THREE.CapsuleGeometry(0.085, 0.76, 1, 5), 0x404040).translate(-0.09, 0.48, 0);
  const legR = prep(new THREE.CapsuleGeometry(0.085, 0.76, 1, 5), 0x404040).translate(0.09, 0.48, 0);
  const head = prep(new THREE.SphereGeometry(0.1, 6, 5), 0x999999)
    .scale(0.85 * 1.45, 1.1 * 1.45, 1.45)
    .translate(0, 1.78, 0);
  return merge(body, legL, legR, head);
}

let GEOS: THREE.BufferGeometry[] | null = null;
function geometries(): THREE.BufferGeometry[] {
  if (GEOS) return GEOS;
  GEOS = artValue("peopleParts", [
    skiGeo(),
    poleGeo(),
    boardGeo(),
    sledGeo(),
    cupGeo(),
    badgeGeo(),
    akjaGeo(),
    shovelGeo(),
    phoneGeo(),
    flagGeo(),
    counterGeo(),
    lowFullGeo(),
    cigGeo(),
    bottleGeo(),
    shotGeo(),
    mugGeo(),
    foodGeo(),
    smallGeo(),
    rocketGeo(),
  ]);
  return GEOS;
}

const NPC_TIME = { value: 0 };

export function crowdMaterial(glow: { value: number }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0 });
  m.defines = { ...(m.defines ?? {}), STYLE_RIM: "" };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNpcGlow = glow;
    sh.uniforms.uFlagTime = flagUniforms.uFlagTime;
    sh.uniforms.uFlagWind = flagUniforms.uFlagWind;
    sh.uniforms.uFlagGusty = flagUniforms.uFlagGusty;
    sh.uniforms.uFlagPh = CARRIED_PHASE;
    sh.vertexShader = sh.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
attribute vec3 npcTone;
attribute vec4 instanceColor2;
attribute vec4 iParams;
varying vec3 vNpcP;
float npcBit(float m, float b) { return float((int(m) >> int(b)) & 1); }
uniform vec2 uFlagPh;
${FLAG_GLSL}`,
      )
      .replace(
        "#include <beginnormal_vertex>",
        `vec3 objectNormal = vec3(normal);
vec3 npcFlagP = vec3(position);
#ifdef USE_INSTANCING
if (npcTone.z > 3.5) {
  mat3 fm = mat3(modelMatrix) * mat3(instanceMatrix);
  // iParams.z = the wind the carrier feels (weather wind minus walking velocity, render/flagSim.ts
  // carriedFlag): whole degrees of its world xz heading + speed / 16. Negative: drawn as simulated cloth.
  float fenc = iParams.z;
  float fang = floor(fenc) * 0.0174533;
  vec3 wl = transpose(fm) * vec3(cos(fang), 0.0, sin(fang));
  vec2 dir = vec2(wl.z, wl.x);
  float dl = length(dir);
  float sc = max(length(fm[0]), 1e-3);
  dir = dl > 1e-4 ? dir / dl : vec2(1.0, 0.0);
  float ph = fract(iParams.y * 7.31);
  float S = flagSpeed(fract(fenc) * 16.0, ph) * dl / sc;
  vec3 P, N;
  flagClothPN(position.z, -position.y, position.x, dir, S, 0.49, ph, uFlagPh, P, N);
  npcFlagP = fenc < -0.5 ? vec3(0.0, -1.12, 0.01) : vec3(P.z, -P.y, P.x);
  objectNormal = vec3(N.z, -N.y, N.x) * (normal.x < 0.0 ? -1.0 : 1.0);
}
#endif`,
      )
      .replace(
        "#include <color_vertex>",
        `vColor = vec4(1.0);
vColor.rgb *= color;
vNpcP = position;
{
  vec3 ic = instanceColor.rgb;
  float src = mod(npcTone.x, 4.0);
  if (src > 0.5 && src < 1.5) ic = vec3(1.0);
  else if (src > 1.5) ic = instanceColor2.rgb;
  // dyed-fabric grade: take the edge off saturated / pure-white palette colours (looks from any module)
  if (src < 0.5 || src > 1.5) {
    float l = dot(ic, vec3(0.299, 0.587, 0.114));
    ic = mix(vec3(l), ic, 0.9) * 0.96;
  }
  vColor.rgb *= ic;
}`,
      )
      .replace(
        "#include <begin_vertex>",
        `vec3 transformed = npcFlagP;
{
  float fid = npcTone.y;
  float featureHidden = 0.0;
  if (fid > 23.5 && fid < 26.5) { // bits 24 (GLASS) and 26 (GEAR_FLAMES) ride in iParams.w as 4/8 and 2/8
    float k = floor(iParams.w * 8.0 + 0.5);
    float sel = fid < 24.5 ? 4.0 : 2.0;
    if (mod(floor(k / sel), 2.0) < 0.5) { transformed = vec3(0.0); featureHidden = 1.0; }
  }
  else if (fid > 0.5 && npcBit(iParams.x, fid) < 0.5) { transformed = vec3(0.0); featureHidden = 1.0; }
  if (featureHidden > 0.5 || floor(npcTone.x / 4.0 + 0.01) != instanceColor2.w) transformed = vec3(0.0);
}`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "void main() {",
        `uniform float uNpcGlow;
varying vec3 vNpcP;
float npcHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float npcNoise(vec3 p) {
  vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(npcHash(i), npcHash(i + vec3(1, 0, 0)), f.x), mix(npcHash(i + vec3(0, 1, 0)), npcHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(npcHash(i + vec3(0, 0, 1)), npcHash(i + vec3(1, 0, 1)), f.x), mix(npcHash(i + vec3(0, 1, 1)), npcHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
void main() {`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
{
  // subtle fabric / skin mottling, faded out where it would alias (far away)
  vec3 q = vNpcP * 34.0;
  float fade = clamp(1.6 - length(fwidth(q)), 0.0, 1.0);
  diffuseColor.rgb *= 1.0 + (npcNoise(q) + npcNoise(q * 2.7) * 0.5 - 0.75) * 0.11 * fade;
}`,
      )
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * uNpcGlow;");
  };
  m.customProgramCacheKey = () => "npc-crowd-5-pbr";
  artMaterial("people", m);
  return m;
}

const SPOT: Spot = { groundAt: () => 0, x: 0, y: 0, z: 0, yaw: 0, flightAt: null, scale: 1 };
let BLOB_GEO: THREE.BufferGeometry | null = null;
function blobMaterial(): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    uniforms: { uStrength: { value: 0.62 } },
    vertexShader: `varying vec2 vP;
varying float vA;
void main() {
  vP = position.xz;
  vA = length(instanceMatrix[1].xyz);
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  vA *= smoothstep(70.0, 35.0, -mv.z);
  mv.xyz += normalize(-mv.xyz) * 0.1;
  gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: `uniform float uStrength;
varying vec2 vP;
varying float vA;
void main() {
  float r = length(vP);
  float a = 1.0 - smoothstep(0.1, 1.0, r);
  gl_FragColor = vec4(0.0, 0.0, 0.0, a * a * vA * uStrength);
}`,
    transparent: true,
    depthWrite: false,
  });
  artMaterial("footShadows", m);
  return m;
}

const _e = new THREE.Euler();
const _t = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _held = new THREE.Vector3();
const _side = new THREE.Vector3();
const _along = new THREE.Vector3();
const _across = new THREE.Vector3();
const XC_POLE = 1.33;
const POLE_FIST = 0.95;
const VESSEL_FIST = 0.5;
/** Somebody with skis on the right shoulder has both poles in the left hand, unless that hand is busy (`freeHandBusy`). */
const carriesPoles = (p: Pose & HandPose & SmokePose): boolean => p.skis === 2 && !p.cig && !(p.held && p.heldL) && p.fistL < 0.05;
function fist(p: Pose & HandPose, left: boolean): number {
  const own = left ? p.fistL : p.fistR;
  if (p.poles || (left && carriesPoles(p)) || p.shovel || (!left && p.flag)) return Math.max(own, POLE_FIST);
  if ((!left && (p.cup || p.phone)) || (p.held && !!p.heldL === left && !LOADS[p.held])) return Math.max(own, VESSEL_FIST);
  return own;
}
const BODY_GRIP = FARM + 0.03;
/** Carried skis stand on edge, base to base, from the shoulder down to the hand in front; their bindings are behind the shoulder. */
const ON_SHOULDER = new THREE.Vector3(0.19, 0.545, 0.02);
const SKI_HAND = new THREE.Vector3(0.2, 0.47, -0.22);
const SKI_BASE = -0.13;
const SKI_REST = -0.4;
/** A carried snowboard lies along the hip on its edge, with the bindings outwards. */
const boardOnEdge = (side: number): THREE.Matrix4 =>
  new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0.1, -0.995), new THREE.Vector3(side, 0, 0), new THREE.Vector3(0, -0.995 * side, -0.1 * side));
const BOARD_ON_RIGHT = boardOnEdge(1);
const BOARD_ON_LEFT = boardOnEdge(-1);
const R0 = new THREE.Matrix4();
const CM = new THREE.Matrix4();
const BODY = newBodyFrame();
const { root: R, pelvis: Pm, torso: Tm, head: Hm } = BODY;
const ARM = newArmFrame();
const { upper: Sm, fore: Em } = ARM;
const Xm = new THREE.Matrix4();
const Lm = new THREE.Matrix4();
const Km = new THREE.Matrix4();
const Am = new THREE.Matrix4();
const Bm = new THREE.Matrix4();
const Gm = new THREE.Matrix4();
const Dm = new THREE.Matrix4();
const Fm = new THREE.Matrix4();
const BENT: LegAngles = { hip: 0, out: 0, knee: 0 };
const _p1 = new THREE.Vector3(),
  _p2 = new THREE.Vector3(),
  _s2 = new THREE.Vector3();
const _q1 = new THREE.Quaternion(),
  _q2 = new THREE.Quaternion();

function blendTo(out: THREE.Matrix4, goal: THREE.Matrix4, k: number): void {
  if (k > 0.999) {
    out.copy(goal);
    return;
  }
  out.decompose(_p1, _q1, _s2);
  goal.decompose(_p2, _q2, _s2);
  out.compose(_p1.lerp(_p2, k), _q1.slerp(_q2, k), _s2);
}
const Ym = new THREE.Matrix4();
const leftPalm = new THREE.Vector3();

interface HeldLook {
  part: number;
  col: THREE.Color;
  sx: number;
  sy: number;
  sz: number;
}
const held = (part: number, col: number, sx = 1, sy = 1, sz = 1): HeldLook => ({ part, col: new THREE.Color(col), sx, sy, sz });
const HELD_CAN = 2;
/** indexed by the VESSEL wire code (src/hands/proto.ts): append, never reorder */
const HELD: (HeldLook | undefined)[] = [
  undefined,
  held(PART.Cup, 0xffffff),
  held(PART.Cup, 0xffffff),
  held(PART.Bottle, 0x5a3010),
  held(PART.Bottle, 0x1f4a2a, 1.25, 1.3, 1.25),
  held(PART.Shot, 0xd8d4c8),
  held(PART.Mug, 0xe8e2d6),
  held(PART.Bottle, 0x9aa3ab, 1.25, 1.05, 1.25),
  held(PART.Food, 0xd08a40, 1.5, 0.85, 1.2),
  held(PART.Food, 0xb0532e, 2.0, 0.5, 0.5),
  held(PART.Food, 0xd9b26a, 0.7, 0.55, 0.7),
  held(PART.Cig, 0xffffff),
  held(PART.Small, 0xf2f2f0, 0.055, 0.085, 0.022),
  held(PART.Small, 0x6f9a6a, 0.075, 0.04, 0.004),
  held(PART.Small, 0xb8282c, 0.09, 0.08, 0.09),
  held(PART.Small, 0x3d7fd0, 0.086, 0.055, 0.004),
  held(PART.Small, 0x1c1c1e, 0.05, 0.045, 0.05),
  held(PART.Rocket, 0xb8282c),
];
/** Kept far from the wire's vessel codes above, which grow at the end of the list. */
export const HELD_TORCH = 100;
/** The codes from 101 on belong to the loads of npc/loads.ts. */
export const HELD_MIC = 121;
export const HELD_STICKS = 122;
export const HELD_CLOTH = 123;
export const HELD_SPOON = 124;
export const HELD_POLISH = 125;
export const HELD_POUR = 126;
const inBothHands = (code: number): boolean => code === HELD_STICKS || code === HELD_POLISH || code === HELD_POUR || !!LOADS[code]?.both;
const BOTTLE_CODE = 4;
const GLASS_TINT = new THREE.Color(0xdfe9ee);
const CLOTH_WHITE = new THREE.Color(0xe9e6dc);
const MIC_BLACK = new THREE.Color(0x1c1c20);
const MIC_GREY = new THREE.Color(0x6a6d73);
const STICK_WOOD = new THREE.Color(0xd9b27a);
const STICK_LONG = 0.4;
const TORCH_WOOD = new THREE.Color(0x6b4a2e);
const TORCH_LONG = 0.62;
/** The burning end of the torch drawn last. */
export const torchTip = new THREE.Vector3();

export type OnDrawn = (x: number, y: number, z: number, yaw: number, pose: Pose, look: Look) => void;

export class CharacterBatch {
  readonly group = new THREE.Group();
  readonly glow = { value: 0 };
  private meshes: THREE.InstancedMesh[] = [];
  private col2: THREE.InstancedBufferAttribute[] = [];
  private params: THREE.InstancedBufferAttribute[] = [];
  private counts = new Int32Array(MESH_COUNT);
  private c2: THREE.Color = WHITE;
  private bits = 0;
  private seed = 0;
  private sway = 0.5;
  private caps: number[] = [];
  private blobs: THREE.InstancedMesh;
  private nBlob = 0;
  drawn = 0;
  sinkAt: ((x: number, y: number, z: number) => number) | null = null;
  /** Set where people stand on open ground: feet and shadows then follow its slope. */
  groundAt: GroundAt | null = null;
  /** The stairs at a spot, for people who may climb them. */
  flightAt: FlightAt | null = null;
  /** Where the group itself stands in the world, for a batch that is moved as a whole. */
  readonly origin = new THREE.Vector3();
  readonly cam = new THREE.Vector3();
  liteR2 = Infinity;
  reserve = 0;
  /** Seen from the person's own eyes: the head is left out, but not out of the shadow. */
  headless = false;
  /** Hears of everybody drawn near enough to have a whole body, right after they are drawn. */
  onDrawn: OnDrawn | null = null;
  readonly eye = new THREE.Vector3();
  private appended = false;
  private readonly body: BodyMeshes;

  constructor(
    readonly capacity: number,
    name = "characters",
  ) {
    this.group.name = name;
    const geos = geometries();
    const mat = crowdMaterial(this.glow);
    const capOf = (p: number): number => Math.max(8, Math.ceil(capacity * PER_CHAR[p]));
    for (let s = 0; s < MESH_COUNT; s++) {
      const parts = MESH_PARTS[s];
      const cap = parts.reduce((n, p) => n + capOf(p), 0);
      const pieces = parts.map((p, i) => {
        const g = geos[p].clone();
        const tone = g.getAttribute("npcTone") as THREE.BufferAttribute;
        for (let v = 0; v < tone.count; v++) tone.setX(v, tone.getX(v) + 4 * i);
        return g;
      });
      const geo = pieces.length > 1 ? merge(...pieces) : pieces[0];
      geo.computeBoundingSphere();
      const c2 = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
      const pr = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
      c2.setUsage(THREE.DynamicDrawUsage);
      pr.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute("instanceColor2", c2);
      geo.setAttribute("iParams", pr);
      this.col2.push(c2);
      this.params.push(pr);
      const im = new THREE.InstancedMesh(geo, mat, cap);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
      im.instanceColor.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false;
      im.count = 0;
      im.name = name + "-" + s;
      this.meshes.push(im);
      this.caps.push(cap);
      this.group.add(im);
    }
    BLOB_GEO ??= new THREE.CircleGeometry(1, 18).rotateX(-Math.PI / 2);
    this.blobs = new THREE.InstancedMesh(BLOB_GEO, blobMaterial(), Math.max(8, capacity));
    this.blobs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.blobs.frustumCulled = false;
    this.blobs.count = 0;
    this.blobs.renderOrder = -1;
    this.blobs.name = name + "-shadows";
    this.blobs.userData.noShadow = true;
    this.group.add(this.blobs);
    this.body = new BodyMeshes(Math.max(1, capacity), name, bodyData(), { glow: this.glow, time: NPC_TIME });
    this.group.add(...this.body.meshes);
  }

  private blob(x: number, y: number, z: number, yaw: number, pose: Pose, sc: number, on?: Footing): void {
    if (this.nBlob >= this.blobs.instanceMatrix.count) return;
    if (pose.hipL + pose.hipR > 2.2) return;
    const a = Math.min(1, 1.15 - Math.max(0, pose.rootY) * 1.3);
    if (a < 0.05) return;
    const px = Pm.elements[12],
      pz = Pm.elements[14];
    const d = Math.hypot(px - x, pz - z);
    const r = 0.42 * sc + 0.45 * Math.min(1.2, d);
    const len = pose.skis === 1 ? 1.9 : 1.0;
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    const right = on?.right ?? 0,
      ahead = on?.ahead ?? 0;
    const e = _t.elements;
    e[0] = c * r;
    e[1] = right * r;
    e[2] = -s * r;
    e[3] = 0;
    e[4] = 0;
    e[5] = a;
    e[6] = 0;
    e[7] = 0;
    e[8] = s * r * len;
    e[9] = -ahead * r * len;
    e[10] = c * r * len;
    e[11] = 0;
    e[12] = d > 0.05 ? (x + px) * 0.5 + (px - x) * 0.3 : x;
    e[14] = d > 0.05 ? (z + pz) * 0.5 + (pz - z) * 0.3 : z;
    const ox = e[12] - x,
      oz = e[14] - z;
    e[13] = y + 0.02 + (c * ox - s * oz) * right - (s * ox + c * oz) * ahead;
    e[15] = 1;
    _t.toArray(this.blobs.instanceMatrix.array as Float32Array, this.nBlob * 16);
    this.nBlob++;
  }

  countOf(part: number): number {
    const slot = SLOT[part];
    const w = this.col2[slot].array;
    let n = 0;
    for (let i = 0; i < this.counts[slot]; i++) if (w[i * 4 + 3] === SUB[part]) n++;
    return n;
  }

  resume(): boolean {
    if (this.appended) return false;
    this.appended = true;
    return true;
  }

  begin(): void {
    this.appended = false;
    NPC_TIME.value = performance.now() / 1000;
    updateFlagUniforms();
    this.counts.fill(0);
    this.drawn = 0;
    this.nBlob = 0;
    this.body.begin();
    const t = this.prevXZ;
    this.prevXZ = this.curXZ;
    this.curXZ = t;
    t.length = 0;
  }

  private curXZ: number[] = [];
  private prevXZ: number[] = [];
  drawnNear(x: number, z: number, r: number): boolean {
    const r2 = r * r;
    for (const a of [this.curXZ, this.prevXZ]) for (let i = 0; i < a.length; i += 2) if ((a[i] - x) ** 2 + (a[i + 1] - z) ** 2 < r2) return true;
    return false;
  }

  private put(part: number, m: THREE.Matrix4, c: THREE.Color, c2: THREE.Color = this.c2): void {
    const slot = SLOT[part];
    const i = this.counts[slot];
    if (i >= this.caps[slot]) return;
    this.counts[slot] = i + 1;
    const im = this.meshes[slot];
    m.toArray(im.instanceMatrix.array as Float32Array, i * 16);
    const a = im.instanceColor!.array as Float32Array;
    a[i * 3] = c.r;
    a[i * 3 + 1] = c.g;
    a[i * 3 + 2] = c.b;
    const b = this.col2[slot].array as Float32Array;
    b[i * 4] = c2.r;
    b[i * 4 + 1] = c2.g;
    b[i * 4 + 2] = c2.b;
    b[i * 4 + 3] = SUB[part];
    const q = this.params[slot].array as Float32Array;
    q[i * 4] = this.bits & 0xffffff; // a float holds 24 bits exactly: higher bits would round the low ones, so they travel in w

    q[i * 4 + 1] = this.seed;
    q[i * 4 + 2] = this.sway;
    q[i * 4 + 3] = (this.bits & FEAT.GEAR_FLAMES ? 0.25 : 0) + (this.bits & FEAT.GLASS ? 0.5 : 0);
  }

  add(x: number, y: number, z: number, yaw: number, pose: Pose, look: Look, lod = 0, head?: THREE.Vector3): void {
    if (this.drawn >= (this.appended ? this.capacity : this.capacity - this.reserve)) return;
    if (skiless.has(look)) {
      pose.skis = 0;
      pose.board = false;
      pose.boardCarry = false;
      pose.poles = false;
    }
    look = look.drawnAs ?? look;
    this.drawn++;
    const ground = y;
    if (this.sinkAt && pose.hipL + pose.hipR < 2.2) y -= this.sinkAt(x, y, z);
    this.curXZ.push(x, z);
    let bits = (look.feat ?? DEFAULT_FEAT) & ~MOUTHS;
    bits |= pose.expr === 1 ? FEAT.MOUTH_O : pose.expr === 2 ? FEAT.SMILE : (look.mouth ?? FEAT.SMILE);
    if (!(bits & FEAT.CAN)) bits |= FEAT.GLASS;
    if (!(bits & FEAT.MITTEN)) bits |= FEAT.GLOVE;
    this.bits = bits;
    this.seed = look.seed ?? 0.37;
    this.sway = Math.min(1, Math.abs(pose.hipL - pose.hipR) * 0.8 + Math.abs(pose.rootRoll) + 0.15);
    this.c2 = look.accent ?? look.jacket;
    if (lod < 2) {
      const near = lod === 0 && (x - this.cam.x) ** 2 + (z - this.cam.z) ** 2 <= this.liteR2;
      this.addBody(x, y, z, yaw, ground, pose, look, head, lod === 1 ? 2 : near ? 0 : 1);
      return;
    }
    this.setRoot(x, y, z, yaw, pose, look.scale);
    this.addFar(pose, look, head);
  }

  private setRoot(x: number, y: number, z: number, yaw: number, pose: Pose, sc: number): void {
    _e.set(0, yaw, 0, "YXZ");
    R0.makeRotationFromEuler(_e);
    R0.scale(_s.set(sc, sc, sc));
    R0.elements[12] = x;
    R0.elements[13] = pose.rootYaw || pose.rootX || pose.rootZ ? y : y + pose.rootY;
    R0.elements[14] = z;
    placeRoot(R, x, y, z, yaw, pose, sc);
  }

  private addFar(pose: Pose, look: Look, head?: THREE.Vector3): void {
    loc(Xm, R, 0, Math.min(0, HIP_H * 0.4 - pose.crouch * 0.6), 0, -pose.torsoPitch * 0.5, 0, 0, "XYZ");
    this.put(PART.LowFull, Xm, look.jacket);
    if (head) head.set(0, 1.87, 0).applyMatrix4(Xm);
    if (pose.akja) {
      loc(Xm, R0, 0, 0, 2.7, 0, 0, 0, "XYZ");
      this.put(PART.Akja, Xm, look.gear);
    }
  }

  private spotAt(groundAt: GroundAt, x: number, y: number, z: number, yaw: number, scale: number): Spot {
    SPOT.groundAt = groundAt;
    SPOT.x = x + this.origin.x;
    SPOT.y = y + this.origin.y;
    SPOT.z = z + this.origin.z;
    SPOT.yaw = yaw;
    SPOT.flightAt = this.flightAt;
    SPOT.scale = scale;
    return SPOT;
  }

  private addBody(x: number, y: number, z: number, yaw: number, ground: number, src: Pose, look: Look, head: THREE.Vector3 | undefined, level: number): void {
    const body = this.body;
    const spot = this.groundAt ? this.spotAt(this.groundAt, x, ground, z, yaw, look.scale) : undefined;
    const m = level < 2 ? moved(body.motions, src, look, NPC_TIME.value, spot) : undefined;
    if (!m) unmoved(src);
    const pose = m?.pose ?? src;
    this.setRoot(x, y, z, yaw, pose, look.scale);
    placeBody(BODY, pose, look.stoop ?? 0, m);
    if (pose.stand > 0 || pose.xcStand > 0) this.ground(pose);
    this.blob(x, ground, z, yaw, pose, look.scale, m && spot ? footingOf(body.motions, look) : undefined);
    if (head) head.set(0, HEAD_TOP, 0).applyMatrix4(Hm);
    if (this.headless) this.eye.copy(EYES).applyMatrix4(Hm);
    body.set(BONE.pelvis, Pm, look.bulk);
    body.set(BONE.torso, Tm, look.bulk);
    body.set(BONE.head, Hm);
    for (let i = 0; i < 2; i++) {
      this.bodyArm(i, x, y, z, pose, look, m);
      this.bodyLeg(i, pose, look, m);
    }
    body.commit(
      level,
      look,
      this.bits,
      pose.expr,
      (this.bits & FEAT.FLAMES) !== 0,
      this.sway,
      seated(pose),
      pose.underRoof,
      fist(pose, true),
      fist(pose, false),
      this.headless,
      m,
    );
    if (pose.badge) {
      loc(Xm, Tm, 0, 0, -0.012, 0, 0, 0, "XYZ");
      this.put(PART.Badge, Xm, WHITE);
    }
    this.addGear(pose, look);
    this.onDrawn?.(x, y, z, yaw, src, look);
  }

  private ground(pose: Pose): void {
    snowPlane(Gm, R0, R, pose);
    if (pose.board) boardOnSnow(Dm, Gm, pose);
  }

  private bodyArm(i: number, x: number, y: number, z: number, pose: Pose, look: Look, m: Motion | undefined): void {
    const L = i === 0;
    placeArm(ARM, Tm, pose, L, look.bulk, m);
    this.body.set(BONE.upperArm[i], Sm, look.limb);
    this.body.set(BONE.foreArm[i], Em, look.limb);
    loc(Xm, Em, 0, -FARM, 0, m ? (L ? m.wristL : m.wristR) : 0, 0, 0, "XYZ");
    this.body.set(BONE.hand[i], Xm);
    if (L) leftPalm.set(0, -BODY_GRIP, 0).applyMatrix4(Em);
    this.addHandGear(x, y, z, pose, look, L, BODY_GRIP);
  }

  private bodyLeg(i: number, pose: Pose, look: Look, m: Motion | undefined): void {
    const L = i === 0;
    const side = L ? -1 : 1;
    const hip = L ? pose.hipL : pose.hipR;
    const knee = L ? pose.kneeL : pose.kneeR;
    const out = side * (L ? pose.legOutL : pose.legOutR);
    const back = m ? m.hipX / LEG : 0;
    const swing = out - (m?.hipRoll ?? 0) - back;
    const stand = pose.skis === 1 || pose.board ? pose.stand : 0;
    BENT.hip = hip;
    BENT.knee = knee;
    BENT.out = swing;
    if (stand > 0) {
      footOnSnow(Fm, pose.board ? Dm : Gm, pose, L);
      reach(BENT, Pm, Fm, L);
      BENT.hip = hip + (BENT.hip - hip) * stand;
      BENT.knee = knee + (BENT.knee - knee) * stand;
      BENT.out = swing + (BENT.out - swing) * stand;
    }
    loc(Lm, Pm, side * HIP_X, 0, 0, BENT.hip, 0, BENT.out, "ZXY");
    this.body.set(BONE.thigh[i], Lm, look.limb);
    loc(Km, Lm, 0, -THIGH, 0, -BENT.knee, 0, 0, "XYZ");
    this.body.set(BONE.shin[i], Km, look.limb);
    loc(
      Am,
      Km,
      0,
      -SHIN,
      0,
      -(BENT.hip - BENT.knee) + pose.footPitch + (L ? pose.footL : pose.footR),
      L ? pose.skiYawL : pose.skiYawR,
      back - out + (m?.footRoll ?? 0) + pose.footRoll * pose.xcStand,
      "ZYX",
    );
    if (stand > 0) blendTo(Am, Fm, stand);
    this.body.set(BONE.foot[i], Am);
    this.addSki(pose, look, L);
  }

  private addHandGear(x: number, y: number, z: number, pose: Pose, look: Look, L: boolean, hand: number): void {
    const elbow = L ? pose.elbowL : pose.elbowR;
    if (pose.poles) {
      loc(Xm, Em, 0, -hand - 0.02, 0, L ? pose.poleL : pose.poleR, 0, 0, "XYZ");
      if (pose.xc) Xm.scale(_s.set(1, XC_POLE, 1));
      this.put(PART.Pole, Xm, look.gear);
    }
    if (L && carriesPoles(pose)) this.carriedPoles(pose, look, hand);
    if (!L && pose.shovel) {
      loc(Xm, Em, 0, -hand - 0.02, 0, pose.poleR, 0, 0, "XYZ");
      this.put(PART.Shovel, Xm, look.gear);
    }
    if (!L && pose.phone) {
      loc(Xm, Em, 0, -hand - 0.04, -0.03, 0, 0, 0, "XYZ");
      this.put(PART.Phone, Xm, WHITE);
    }
    if (!L && pose.flag) {
      loc(Xm, Em, 0, -hand - 0.02, 0, 0, 0, 0, "XYZ");
      const sw = this.sway;
      this.sway = carriedFlag(this.group, Xm, x, y, z, this.seed, look.gear);
      this.put(PART.Flag, Xm, look.gear);
      this.sway = sw;
    }
    if (L && (pose as SmokePose).cig) {
      loc(Xm, Em, 0, -hand - 0.03, -0.015, 0, 0, 0, "XYZ");
      this.put(PART.Cig, Xm, WHITE);
      _cigTip.set(0, 0, -0.08).applyMatrix4(Xm);
      _cigMouth.copy(MOUTH).applyMatrix4(Hm);
      pushCigTip(_cigTip.x, _cigTip.y, _cigTip.z, (pose as SmokePose).cig!, _cigMouth.x, _cigMouth.y, _cigMouth.z, (pose as SmokePose).cigPuff ?? 0);
    }
    if (!L && pose.cup) {
      loc(Xm, Em, 0, -hand - 0.03, -0.04, pose.torsoPitch - pose.shR - elbow, 0, 0, "XYZ");
      this.put(PART.Cup, Xm, WHITE);
    }
    const hp = pose as HandPose;
    if (hp.held && (!!hp.heldL === L || inBothHands(hp.held)))
      this.held(hp.held, pose.torsoPitch - (L ? pose.shL : pose.shR) - elbow + (L && hp.held === HELD_POUR ? 0 : (hp.heldTilt ?? 0)), hand, L);
  }

  private addSki(pose: Pose, look: Look, L: boolean): void {
    if (pose.skis !== 1) return;
    if (pose.xc) {
      loc(Xm, R, 0, 0, 0, pose.footPitch, 0, 0, "XYZ");
      if (pose.xcStand > 0) blendTo(Xm, Gm, pose.xcStand);
      xcSkiUnder(Ym, Am, Xm, pose, L);
      this.put(PART.Ski, Ym, look.gear);
    } else this.put(PART.Ski, Am, look.gear);
  }

  private addGear(pose: Pose, look: Look): void {
    if (pose.skis === 2) {
      this.carriedSkis(look);
    } else if (pose.skis === 3) {
      loc(Xm, R0, -1.3, 0.1, 0.9, 0, 1.1, 0.2, "XYZ");
      this.put(PART.Ski, Xm, look.gear);
      loc(Xm, R0, 1.1, 0.1, -1.7, 0, -0.6, -0.15, "XYZ");
      this.put(PART.Ski, Xm, look.gear);
    }
    if (pose.board) {
      Xm.copy(R);
      if (pose.stand > 0) blendTo(Xm, Dm, pose.stand);
      this.put(PART.Board, Xm, look.gear);
    } else if (pose.boardCarry) {
      this.carriedBoard(look, pose.boardLeft);
    }
    if (pose.sled) {
      loc(Xm, R0, 0, 0, 1.75, 0, 0, 0, "XYZ");
      this.put(PART.Sled, Xm, look.gear);
    }
    if (pose.akja) {
      loc(Xm, R0, 0, 0, 2.7, 0, 0, 0, "XYZ");
      this.put(PART.Akja, Xm, look.gear);
    }
    // (pose.counter is drawn by addCounter at a fixed spot: it must not follow the bartender around)
  }

  private carriedSkis(look: Look): void {
    const shoulder = _v.copy(ON_SHOULDER);
    shoulder.x *= look.bulk;
    shoulder.applyMatrix4(Tm);
    const usual = _v2.copy(SKI_HAND);
    usual.x *= look.bulk;
    usual.applyMatrix4(Tm);
    const hand = _held.set(0, -BODY_GRIP, 0).applyMatrix4(Em);
    const holds = Math.max(0, 1 - hand.distanceTo(usual) / (0.25 * look.scale));
    const back = usual.lerp(hand, holds).sub(shoulder).normalize().negate();
    const edge = _held.setFromMatrixColumn(Tm, 1).normalize();
    edge.addScaledVector(back, -edge.dot(back)).normalize();
    const side = _side.crossVectors(back, edge);
    Bm.makeBasis(edge, side, back).scale(_s.setScalar(look.scale));
    Bm.setPosition(shoulder.addScaledVector(side, -SKI_BASE * look.scale).addScaledVector(back, -SKI_REST * look.scale));
    this.put(PART.Ski, Bm, look.gear);
    loc(Xm, Bm, 0, 2 * SKI_BASE, 0, 0, 0, Math.PI, "XYZ");
    this.put(PART.Ski, Xm, look.gear);
  }

  private carriedBoard(look: Look, left: boolean): void {
    const side = left ? -1 : 1;
    loc(Xm, Tm, side * 0.205 * look.bulk, 0.075, -0.02, 0, 0, side * 0.06, "XYZ");
    Xm.multiply(left ? BOARD_ON_LEFT : BOARD_ON_RIGHT);
    this.put(PART.Board, Xm, look.gear);
  }

  private carriedPoles(pose: Pose, look: Look, hand: number): void {
    const level = pose.torsoPitch - pose.shL - pose.elbowL - 1.15 + 0.4 * pose.shL;
    for (let i = 0; i < 2; i++) {
      loc(Ym, Em, i * 0.022 - 0.011, -hand - 0.02, 0, level + i * 0.05, 0, 0, "XYZ");
      loc(Xm, Ym, 0, 0.4, 0, 0, 0, 0, "XYZ");
      this.put(PART.Pole, Xm, look.gear);
    }
  }

  private torch(pitch: number, hand: number): void {
    loc(Ym, Em, 0, -hand - 0.02, 0, pitch, 0, 0, "XYZ");
    loc(Xm, Ym, 0, TORCH_LONG * 0.3, 0, 0, 0, 0, "XYZ");
    torchTip.set(0, TORCH_LONG * 0.5, 0).applyMatrix4(Xm);
    Xm.scale(_s.set(0.045, TORCH_LONG, 0.045));
    this.put(PART.Small, Xm, TORCH_WOOD);
  }

  private mic(pitch: number, hand: number): void {
    loc(Ym, Em, 0, -hand - 0.055, -0.015, pitch, 0, 0, "XYZ");
    loc(Xm, Ym, 0, 0.03, 0, 0, 0, 0, "XYZ");
    Xm.scale(_s.set(0.03, 0.2, 0.03));
    this.put(PART.Small, Xm, MIC_BLACK);
    loc(Xm, Ym, 0, 0.145, 0, 0, 0, 0, "XYZ");
    Xm.scale(_s.set(0.052, 0.062, 0.052));
    this.put(PART.Small, Xm, MIC_GREY);
  }

  private stick(hand: number): void {
    loc(Xm, Em, 0, -hand - 0.3 + STICK_LONG / 2, 0, 0, 0, 0, "XYZ");
    Xm.scale(_s.set(0.018, STICK_LONG, 0.018));
    this.put(PART.Small, Xm, STICK_WOOD);
  }

  private load(l: LoadLook, pitch: number, hand: number): void {
    for (const { size, at, turn, col, on } of l.pieces) {
      if (on === "chest") loc(Ym, Tm, 0, CHEST_LOAD.y, CHEST_LOAD.z, 0, 0, 0, "XYZ");
      else if (on === "feet") Ym.copy(R);
      else if (on === "brace") this.brace(hand);
      else if (on === "palms") this.throughPalms(hand);
      else loc(Ym, Em, 0, -hand - 0.02, 0, pitch, 0, 0, "XYZ");
      loc(Xm, Ym, at[0], at[1], at[2], 0, turn, 0, "XYZ");
      Xm.scale(_s.set(size[0], size[1], size[2]));
      this.put(PART.Small, Xm, col);
    }
  }

  /** Upright from the left palm, its crank towards the right hand. */
  private brace(hand: number): void {
    _held.set(0, -hand, 0).applyMatrix4(Em).sub(leftPalm);
    const across = _side.setFromMatrixColumn(R, 0).dot(_held);
    const back = _side.setFromMatrixColumn(R, 2).dot(_held);
    loc(Ym, R, 0, 0, 0, 0, Math.atan2(across, back), 0, "XYZ");
    Ym.setPosition(leftPalm);
  }

  private throughPalms(hand: number): void {
    _held.set(0, -hand, 0).applyMatrix4(Em);
    const size = _side.setFromMatrixColumn(R, 0).length();
    _along.subVectors(_held, leftPalm).normalize();
    _across.crossVectors(_side, _along).normalize();
    _side.crossVectors(_along, _across);
    Ym.makeBasis(_side, _along, _across).scale(_s.setScalar(size)).setPosition(_held);
  }

  private cloth(pitch: number, hand: number): void {
    loc(Xm, Em, 0, -hand - 0.075, -0.02, pitch, 0.4, 0, "XYZ");
    Xm.scale(_s.set(0.13, 0.022, 0.15));
    this.put(PART.Small, Xm, CLOTH_WHITE);
  }

  private emptyGlass(pitch: number, hand: number): void {
    loc(Xm, Em, 0, -hand - 0.05, -0.04, pitch, 0, 0, "XYZ");
    Xm.scale(_s.set(1.5, 1.7, 1.5));
    this.put(PART.Shot, Xm, GLASS_TINT);
  }

  private held(code: number, pitch: number, hand: number, left: boolean): void {
    if (code === HELD_TORCH) return this.torch(pitch, hand);
    if (code === HELD_MIC) return this.mic(pitch, hand);
    if (code === HELD_STICKS || code === HELD_SPOON) return this.stick(hand);
    if (code === HELD_POLISH || code === HELD_POUR) {
      if (left) return this.emptyGlass(pitch, hand);
      if (code === HELD_POUR) return this.held(BOTTLE_CODE, pitch, hand, false);
    }
    if (code === HELD_CLOTH || code === HELD_POLISH) return this.cloth(pitch, hand);
    if (LOADS[code]) return this.load(LOADS[code], pitch, hand);
    const h = HELD[code];
    if (!h) return;
    loc(Xm, Em, 0, -hand - 0.03, -0.04, pitch, 0, 0, "XYZ");
    if (h.sx !== 1 || h.sy !== 1 || h.sz !== 1) Xm.scale(_s.set(h.sx, h.sy, h.sz));
    if (h.part === PART.Cup) {
      const b0 = this.bits;
      if (code === HELD_CAN) this.bits = (b0 & ~FEAT.GLASS) | FEAT.CAN;
      this.put(PART.Cup, Xm, WHITE);
      this.bits = b0;
      return;
    }
    this.put(h.part, Xm, h.col);
  }

  addCounter(x: number, y: number, z: number, yaw: number): void {
    _e.set(0, yaw, 0, "YXZ");
    CM.makeRotationFromEuler(_e);
    CM.elements[12] = x;
    CM.elements[13] = y;
    CM.elements[14] = z;
    this.put(PART.Counter, CM, WHITE);
  }

  end(): void {
    this.body.end();
    const b = this.blobs;
    b.count = this.nBlob;
    b.visible = this.nBlob > 0;
    if (this.nBlob > 0) {
      b.instanceMatrix.clearUpdateRanges();
      b.instanceMatrix.addUpdateRange(0, this.nBlob * 16);
      b.instanceMatrix.needsUpdate = true;
    }
    for (let p = 0; p < MESH_COUNT; p++) {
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
        for (const at of [this.col2[p], this.params[p]]) {
          at.clearUpdateRanges();
          at.addUpdateRange(0, n * at.itemSize);
          at.needsUpdate = true;
        }
      }
    }
  }
}
