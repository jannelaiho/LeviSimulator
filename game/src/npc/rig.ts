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
import { CHARACTER_BODY_ENABLED } from "../flags";
import { BodyMeshes, BONE, bodyData } from "./body/mesh";
import type { Footing, GroundAt } from "./body/footing";
import type { FlightAt } from "./body/steps";
import { footingOf, moved, seated, unmoved, type Motion, type Spot } from "./body/motion";
import { boardOnSnow, footOnSnow, reach, snowPlane, xcSkiUnder, type LegAngles } from "./skiFeet";
import { EYES, FARM, HEAD_TOP, HIP_H, HIP_X, LEG, newArmFrame, newBodyFrame, placeArm, placeBody, placeRoot, MOUTH, SHIN, THIGH, UARM } from "./skeleton";
export { FEAT } from "./rigTypes";
export type { Look } from "./rigTypes";
const _cigTip = new THREE.Vector3(),
  _cigMouth = new THREE.Vector3();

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
  Badge: 18,
  Akja: 19,
  Shovel: 20,
  Phone: 21,
  Flag: 22,
  Counter: 23,
  LowBody: 24,
  LowHead: 25,
  LowLeg: 26,
  LowFull: 27,
  Cig: 28,
  Bottle: 29,
  Shot: 30,
  Mug: 31,
  Food: 32,
  Small: 33,
  Rocket: 34,
} as const;
const PART_COUNT = 35;
const SHARED_MESH: readonly (readonly number[])[] = [
  [PART.LowBody, PART.LowHead, PART.LowLeg, PART.LowFull],
  [PART.Beanie, PART.Helmet, PART.Fur],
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
const PER_CHAR = [
  1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 0.3, 0.2, 0.4, 0.1, 0.05, 0.05, 0.1, 0.05, 0.05, 1, 1, 2, 1, 0.1, 0.05, 0.05, 0.05, 0.05, 0.05, 0.05,
];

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
export type HandPose = Pose & { held?: number; heldL?: boolean; heldTilt?: number };
type AnimatedPose = SmokePose & HandPose & RestPose;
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
  return Object.assign(p, { cig: 0, cigPuff: 0, held: 0, heldL: false, heldTilt: 0, rest: 0, restArms: 0 });
}
const DEFAULT = newPose();
export function resetPose(p: Pose): Pose {
  return Object.assign(p, DEFAULT);
}

const MOUTHS = FEAT.SMILE | FEAT.MOUTH_O | FEAT.FLAT;
const DEFAULT_FEAT = FEAT.HAIR | FEAT.MITTEN | FEAT.SMILE | FEAT.LACES;
const DEFAULT_HAIR = new THREE.Color("#4a3426");

const WHITE = new THREE.Color(1, 1, 1);
const INST = 0,
  FIXED = 1,
  ACC = 2,
  TWO = 3;
const CLOTH = 31;
const BLINK = 1,
  SWAY = 2,
  WOBBLE = 3;
const FLUTTER = 4;
function bitIndex(f: number): number {
  return f ? Math.round(Math.log2(f)) : 0;
}
function prep(g: THREE.BufferGeometry, c: THREE.ColorRepresentation = WHITE, src = INST, feat = 0, anim = 0, pivot = 0): THREE.BufferGeometry {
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
  const t = new Float32Array(n * 4);
  const bare = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) bare[i * 4 + 3] = 1;
  g.setAttribute("npcBare", new THREE.BufferAttribute(bare, 4));
  g.setAttribute("npcMat", new THREE.BufferAttribute(new Float32Array(n).fill(-1), 1));
  g.setAttribute("npcBareN", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  const fb = feat === CLOTH ? CLOTH : bitIndex(feat);
  for (let i = 0; i < n; i++) {
    a[i * 3] = col.r;
    a[i * 3 + 1] = col.g;
    a[i * 3 + 2] = col.b;
    t[i * 4] = src;
    t[i * 4 + 1] = fb;
    t[i * 4 + 2] = anim;
    t[i * 4 + 3] = pivot;
  }
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
  g.setAttribute("npcTone", new THREE.BufferAttribute(t, 4));
  return g;
}
const fixed = (g: THREE.BufferGeometry, c: THREE.ColorRepresentation, feat = 0, anim = 0, pivot = 0) => prep(g, c, FIXED, feat, anim, pivot);
function merge(...gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const m = mergeGeometries(gs, false);
  if (!m) throw new Error("npc: geometry merge failed");
  return m;
}
interface Ring {
  y: number;
  w: number;
  d: number;
  p?: number;
  cx?: number;
  cz?: number;
}
function sel(t: number, p: number): [number, number] {
  const c = Math.cos(t),
    s = Math.sin(t);
  return [Math.sign(c) * Math.pow(Math.abs(c), 2 / p), Math.sign(s) * Math.pow(Math.abs(s), 2 / p)];
}
function loft(rings: Ring[], seg: number, botDy: number | null = 0, topDy: number | null = 0): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  for (const r of rings) {
    for (let j = 0; j < seg; j++) {
      const [x, z] = sel((j / seg) * Math.PI * 2, r.p ?? 2);
      pos.push(x * r.w + (r.cx ?? 0), r.y, z * r.d + (r.cz ?? 0));
    }
  }
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < seg; j++) {
      const a = i * seg + j,
        b = i * seg + ((j + 1) % seg),
        c = a + seg,
        d = b + seg;
      idx.push(a, c, b, b, c, d);
    }
  }
  if (botDy !== null) {
    const r0 = rings[0];
    const v = pos.length / 3;
    pos.push(r0.cx ?? 0, r0.y - botDy, r0.cz ?? 0);
    for (let j = 0; j < seg; j++) idx.push(v, j, (j + 1) % seg);
  }
  if (topDy !== null) {
    const rn = rings[rings.length - 1];
    const v = pos.length / 3;
    const o = (rings.length - 1) * seg;
    pos.push(rn.cx ?? 0, rn.y + topDy, rn.cz ?? 0);
    for (let j = 0; j < seg; j++) idx.push(v, o + ((j + 1) % seg), o + j);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
function limbRings(len: number, r: (t: number) => number, extTop: number, extBot: number, n: number): { rings: Ring[]; bot: number; top: number } {
  const rings: Ring[] = [];
  const cap = 3;
  const rb = r(1),
    rt = r(0);
  for (let k = 1; k < cap; k++) {
    const a = (k / cap) * (Math.PI / 2);
    rings.push({ y: -len - extBot * Math.cos(a), w: rb * Math.sin(a), d: rb * Math.sin(a) });
  }
  for (let i = 0; i <= n; i++) {
    const t = 1 - i / n;
    const rr = r(t);
    rings.push({ y: -len * t, w: rr, d: rr });
  }
  for (let k = cap - 1; k >= 1; k--) {
    const a = (k / cap) * (Math.PI / 2);
    rings.push({ y: extTop * Math.cos(a), w: rt * Math.sin(a), d: rt * Math.sin(a) });
  }
  const c1 = Math.cos(Math.PI / 2 / cap);
  return { rings, bot: extBot * (1 - c1), top: extTop * (1 - c1) };
}
function clothLimb(
  len: number,
  rc: (t: number) => number,
  rb: (t: number) => number,
  extTop: number,
  extBot: number,
  n: number,
  src = INST,
  sh?: (y: number) => number,
  seg = 12,
): THREE.BufferGeometry {
  const C = limbRings(len, rc, extTop, extBot, n);
  const B = limbRings(len, rb, extTop * 0.8, extBot * 0.8, n);
  const g = prep(loft(C.rings, seg, C.bot, C.top), WHITE, src);
  if (sh) shade(g, (_x, y) => sh(y));
  return setBare(g, loft(B.rings, seg, B.bot, B.top));
}
function setBare(g: THREE.BufferGeometry, bare: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = g.getAttribute("position");
  const q = bare.getAttribute("position");
  const col = g.getAttribute("color");
  const b = g.getAttribute("npcBare") as THREE.BufferAttribute;
  const bn = g.getAttribute("npcBareN") as THREE.BufferAttribute;
  const qn = bare.getAttribute("normal");
  for (let i = 0; i < p.count; i++) {
    const c = col.getX(i);
    b.setXYZW(i, q.getX(i) - p.getX(i), q.getY(i) - p.getY(i), q.getZ(i) - p.getZ(i), c > 0.05 ? 1 / c : 1);
    bn.setXYZ(i, qn.getX(i), qn.getY(i), qn.getZ(i));
  }
  return g;
}
function shade(g: THREE.BufferGeometry, f: (x: number, y: number, z: number) => number): THREE.BufferGeometry {
  const p = g.getAttribute("position");
  const col = g.getAttribute("color") as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const c = col.getX(i) * f(p.getX(i), p.getY(i), p.getZ(i));
    col.setXYZ(i, c, c, c);
  }
  return g;
}
/** Roughness for the vertices that don't have one yet (force = overwrite). */
function rough(g: THREE.BufferGeometry, r: number, force = false): THREE.BufferGeometry {
  const a = g.getAttribute("npcMat") as THREE.BufferAttribute;
  for (let i = 0; i < a.count; i++) if (force || a.getX(i) < 0) a.setX(i, r);
  return g;
}
const quilt = (y: number, period: number) => Math.abs(Math.cos((Math.PI * y) / period));
const quiltShade = (y: number, period: number) => 0.8 + 0.2 * Math.min(1, quilt(y, period) * 2.6);

const TORSO_C: [number, number, number, number][] = [
  [-0.17, 0.156, 0.116, 2.3],
  [-0.15, 0.166, 0.126, 2.4],
  [-0.1, 0.168, 0.128, 2.4],
  [-0.04, 0.163, 0.123, 2.4],
  [0.04, 0.164, 0.124, 2.4],
  [0.12, 0.169, 0.128, 2.4],
  [0.2, 0.184, 0.139, 2.5],
  [0.28, 0.195, 0.145, 2.5],
  [0.35, 0.205, 0.148, 2.6],
  [0.41, 0.21, 0.144, 2.8],
  [0.46, 0.205, 0.132, 2.7],
  [0.5, 0.18, 0.112, 2.5],
  [0.535, 0.152, 0.097, 2.3],
  [0.565, 0.115, 0.083, 2.2],
  [0.585, 0.076, 0.07, 2.1],
];
const TORSO_B: [number, number, number, number][] = [
  [-0.17, 0.138, 0.098, 2.2],
  [-0.15, 0.147, 0.104, 2.2],
  [-0.1, 0.149, 0.104, 2.2],
  [-0.04, 0.137, 0.098, 2.2],
  [0.04, 0.131, 0.096, 2.2],
  [0.12, 0.134, 0.099, 2.2],
  [0.2, 0.144, 0.104, 2.3],
  [0.28, 0.157, 0.109, 2.3],
  [0.35, 0.165, 0.107, 2.4],
  [0.41, 0.171, 0.099, 2.6],
  [0.46, 0.173, 0.089, 2.8],
  [0.5, 0.163, 0.079, 2.8],
  [0.535, 0.133, 0.068, 2.6],
  [0.565, 0.094, 0.058, 2.3],
  [0.585, 0.06, 0.05, 2.2],
];
const Q_TORSO = 0.088;
function torsoAt(tab: [number, number, number, number][], y: number): [number, number, number] {
  if (y <= tab[0][0]) return [tab[0][1], tab[0][2], tab[0][3]];
  for (let i = 0; i < tab.length - 1; i++) {
    const a = tab[i],
      b = tab[i + 1];
    if (y <= b[0]) {
      const t = (y - a[0]) / (b[0] - a[0]);
      return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t];
    }
  }
  const l = tab[tab.length - 1];
  return [l[1], l[2], l[3]];
}
const torsoPuff = (y: number) => (y > -0.13 && y < 0.5 ? 0.007 * quilt(y + 0.13, Q_TORSO) : 0);
function torsoZ(y: number, x: number, side: -1 | 1, off = 0): number {
  const [w, d, p] = torsoAt(TORSO_C, y);
  const pf = torsoPuff(y);
  const k = Math.min(0.999, Math.abs(x) / (w + pf));
  return side * ((d + pf) * Math.pow(1 - Math.pow(k, p), 1 / p) + off);
}
function torsoYs(): number[] {
  const ys: number[] = [];
  for (let y = -0.17; y < 0.5; y += 0.022) ys.push(y);
  ys.push(0.5, 0.52, 0.535, 0.552, 0.565, 0.577, 0.585);
  return ys;
}
function onJacket(g: THREE.BufferGeometry, x: number, y: number, side: -1 | 1, lift: number): THREE.BufferGeometry {
  const z0 = torsoZ(y, x, side),
    z1 = torsoZ(y, x + 0.01, side);
  return g.rotateY(-Math.atan2(z1 - z0, 0.01)).translate(x, y, z0 + side * lift);
}

function flameTongue(w: number, h: number, lean: number, bit: number = FEAT.FLAMES): THREE.BufferGeometry[] {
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
  return [fixed(outline, 0xffc21a, bit), fixed(heart, 0xe02a12, bit)];
}
function flameRow(
  xs: number[],
  hs: number[],
  w: number,
  place: (g: THREE.BufferGeometry, x: number, i: number) => THREE.BufferGeometry,
  bit: number = FEAT.FLAMES,
): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  xs.forEach((x, i) => {
    for (const g of flameTongue(w, hs[i], (i % 2 ? 1 : -1) * w * 0.35, bit)) out.push(place(g, x, i));
  });
  return out;
}

function torsoBody(ys: number[]): THREE.BufferGeometry {
  const ringsC: Ring[] = [];
  const ringsB: Ring[] = [];
  for (const y of ys) {
    const [w, d, p] = torsoAt(TORSO_C, y);
    const pf = torsoPuff(y);
    ringsC.push({ y, w: w + pf, d: d + pf, p });
    const [wb, db, pb] = torsoAt(TORSO_B, y);
    ringsB.push({ y, w: wb, d: db, p: pb });
  }
  const body = prep(loft(ringsC, 22, 0.01, 0.004));
  shade(body, (_x, y) => (y > -0.13 && y < 0.5 ? quiltShade(y + 0.13, Q_TORSO) : 1) * (y < -0.135 ? 0.86 : 1));
  {
    const tone = body.getAttribute("npcTone") as THREE.BufferAttribute;
    const pos = body.getAttribute("position");
    for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 0.43) tone.setX(i, TWO);
  }
  setBare(body, loft(ringsB, 22, 0.01, 0.004));
  return body;
}

function torsoCollar(): THREE.BufferGeometry[] {
  const collar = prep(
    loft(
      [
        { y: 0.545, w: 0.084, d: 0.078 },
        { y: 0.6, w: 0.08, d: 0.075 },
        { y: 0.655, w: 0.078, d: 0.074 },
        { y: 0.665, w: 0.072, d: 0.068 },
      ],
      14,
      null,
      null,
    ),
    0xd8d8d8,
    TWO,
    CLOTH,
  ).translate(0, 0, 0.004);
  const hood = prep(new THREE.SphereGeometry(1, 12, 7), 0xe0e0e0, INST, CLOTH)
    .scale(0.12, 0.07, 0.065)
    .translate(0, 0.565, 0.095);
  const piping = fixed(
    loft(
      [0.421, 0.432].map((y) => {
        const [w, d, p] = torsoAt(TORSO_C, y);
        const offset = torsoPuff(y) + 0.003;
        return { y, w: w + offset, d: d + offset, p };
      }),
      22,
      null,
      null,
    ),
    0xd6e0e6,
    CLOTH,
  );
  return [collar, hood, piping];
}

function torsoZip(ys: number[]): THREE.BufferGeometry[] {
  const zipPos: number[] = [];
  const zipIdx: number[] = [];
  const zys = ys.filter((y) => y > -0.16 && y < 0.56);
  zys.forEach((y, i) => {
    const z = torsoZ(y, 0, -1, 0.002);
    zipPos.push(-0.008, y, z, 0.008, y, z);
    if (i) zipIdx.push(i * 2 - 2, i * 2, i * 2 - 1, i * 2 - 1, i * 2, i * 2 + 1);
  });
  const zipG = new THREE.BufferGeometry();
  zipG.setAttribute("position", new THREE.Float32BufferAttribute(zipPos, 3));
  zipG.setIndex(zipIdx);
  zipG.computeVertexNormals();
  const zip = fixed(zipG, 0x262626, CLOTH);
  const zipTeeth: THREE.BufferGeometry[] = [];
  for (let y = -0.13; y < 0.53; y += 0.007) {
    const tooth = new THREE.BufferGeometry();
    tooth.setAttribute(
      "position",
      new THREE.Float32BufferAttribute([-0.003, y, torsoZ(y, 0, -1, 0.004), 0.003, y, torsoZ(y, 0, -1, 0.004), 0, y + 0.003, torsoZ(y, 0, -1, 0.004)], 3),
    );
    tooth.setIndex([0, 2, 1]);
    tooth.computeVertexNormals();
    zipTeeth.push(fixed(tooth, 0x777777, CLOTH));
  }
  const pull = fixed(roundBox(0.016, 0.03, 0.01), 0xb8b8b8, CLOTH).translate(0, 0.49, torsoZ(0.49, 0, -1, 0.008));
  return [zip, ...zipTeeth, pull];
}

function torsoPockets(): THREE.BufferGeometry[] {
  const hemRings: Ring[] = [-0.17, -0.155, -0.14].map((y) => {
    const [w, d, p] = torsoAt(TORSO_C, y);
    return { y, w: w + 0.004, d: d + 0.004, p };
  });
  const hem = prep(loft(hemRings, 22, null, null), 0xa8a8a8, TWO, CLOTH);
  const chest = onJacket(prep(roundBox(0.085, 0.075, 0.014), 0xc8c8c8, INST, FEAT.POCKETS), -0.085, 0.34, -1, 0.004);
  const chestZip = onJacket(fixed(roundBox(0.07, 0.007, 0.016), 0x262626, FEAT.POCKETS), -0.085, 0.37, -1, 0.006);
  const pocketL = onJacket(prep(roundBox(0.09, 0.08, 0.014), 0xc8c8c8, INST, FEAT.POCKETS), -0.1, 0.06, -1, 0.003);
  const pocketR = onJacket(prep(roundBox(0.09, 0.08, 0.014), 0xc8c8c8, INST, FEAT.POCKETS), 0.1, 0.06, -1, 0.003);
  const flapL = onJacket(fixed(roundBox(0.085, 0.007, 0.016), 0x262626, FEAT.POCKETS), -0.1, 0.095, -1, 0.006);
  const flapR = onJacket(fixed(roundBox(0.085, 0.007, 0.016), 0x262626, FEAT.POCKETS), 0.1, 0.095, -1, 0.006);
  const reflRings: Ring[] = [0.115, 0.145].map((y) => {
    const [w, d, p] = torsoAt(TORSO_C, y);
    return { y, w: w + 0.009, d: d + 0.009, p };
  });
  const refl = rough(fixed(loft(reflRings, 22, null, null), 0xdde4ec, FEAT.REFLECT), 0.35);
  const fur = rough(
    fixed(new THREE.TorusGeometry(0.095, 0.036, 6, 14), 0xb9a88e, FEAT.FUR_TRIM)
      .rotateX(Math.PI / 2 - 0.45)
      .translate(0, 0.58, 0.03),
    1,
  );
  return [hem, chest, chestZip, pocketL, pocketR, flapL, flapR, refl, fur];
}

function torsoBackpack(): THREE.BufferGeometry[] {
  const bz = torsoZ(0.27, 0, 1);
  const pack = prep(roundBox(0.26, 0.34, 0.12), WHITE, ACC, FEAT.BACKPACK).translate(0, 0.27, bz + 0.06);
  const lid = prep(roundBox(0.265, 0.06, 0.135), 0xa8a8a8, ACC, FEAT.BACKPACK).translate(0, 0.45, bz + 0.055);
  const packPocket = prep(roundBox(0.16, 0.12, 0.03), 0x9a9a9a, ACC, FEAT.BACKPACK).translate(0, 0.2, bz + 0.13);
  const strapL = fixed(roundBox(0.035, 0.022, 0.26), 0x1c1c1c, FEAT.BACKPACK)
    .rotateX(-0.2)
    .translate(-0.085, 0.5, 0.0);
  const strapR = fixed(roundBox(0.035, 0.022, 0.26), 0x1c1c1c, FEAT.BACKPACK)
    .rotateX(-0.2)
    .translate(0.085, 0.5, 0.0);
  const strapFL = onJacket(fixed(roundBox(0.035, 0.3, 0.012), 0x1c1c1c, FEAT.BACKPACK), -0.085, 0.33, -1, 0.006);
  const strapFR = onJacket(fixed(roundBox(0.035, 0.3, 0.012), 0x1c1c1c, FEAT.BACKPACK), 0.085, 0.33, -1, 0.006);
  return [pack, lid, packPocket, strapL, strapR, strapFL, strapFR];
}

function torsoOveralls(ys: number[]): THREE.BufferGeometry[] {
  const fxs = [-0.175, -0.125, -0.075, -0.025, 0.025, 0.075, 0.125, 0.175];
  const fhs = [0.3, 0.46, 0.36, 0.56, 0.56, 0.36, 0.46, 0.3];
  const flamesF = flameRow(fxs, fhs, 0.066, (g, x) => onJacket(g.rotateY(Math.PI), x, -0.14, -1, 0.004));
  const flamesB = flameRow(fxs, fhs, 0.066, (g, x) => onJacket(g, x, -0.14, 1, 0.004));
  // a smooth one-piece skin over the quilted jacket shape, so the overalls do not read as a jacket on trousers
  const shellRings: Ring[] = ys
    .filter((y) => y < 0.5)
    .map((y) => {
      const [w, d, p] = torsoAt(TORSO_C, y);
      const pf = torsoPuff(y);
      return { y, w: w + pf + 0.004, d: d + pf + 0.004, p };
    });
  const overallShell = fixed(loft(shellRings, 22, 0.01, 0.004), 0x16110f, FEAT.FLAMES);
  const flamesB2 = flameRow([-0.15, -0.1, -0.05, 0, 0.05, 0.1, 0.15], [0.26, 0.34, 0.3, 0.38, 0.3, 0.34, 0.26], 0.05, (g, x) =>
    onJacket(g.rotateY(Math.PI), x, 0.08, -1, 0.006),
  );
  const flamesBB = flameRow([-0.15, -0.1, -0.05, 0, 0.05, 0.1, 0.15], [0.26, 0.34, 0.3, 0.38, 0.3, 0.34, 0.26], 0.05, (g, x) => onJacket(g, x, 0.08, 1, 0.006));
  return [overallShell, ...flamesF, ...flamesB, ...flamesB2, ...flamesBB];
}

function torsoPass(): THREE.BufferGeometry[] {
  const holder = fixed(roundBox(0.06, 0.08, 0.008), 0x2a5a9a, FEAT.PASS)
    .rotateY(-0.95)
    .translate(-0.17, 0.04, -0.075);
  const card = fixed(roundBox(0.048, 0.064, 0.01), 0xe8e8e0, FEAT.PASS)
    .rotateY(-0.95)
    .translate(-0.173, 0.04, -0.078);
  const cord = fixed(roundBox(0.006, 0.08, 0.006), 0x202020, FEAT.PASS).translate(-0.17, 0.11, -0.07);
  return [holder, card, cord];
}

function torsoGeo(): THREE.BufferGeometry {
  const ys = torsoYs();
  return merge(torsoBody(ys), ...torsoCollar(), ...torsoZip(ys), ...torsoPockets(), ...torsoBackpack(), ...torsoPass(), ...torsoOveralls(ys));
}

function headGeo(): THREE.BufferGeometry {
  const skull = shade(prep(new THREE.SphereGeometry(1, 16, 12)), (x, y) => 0.985 + 0.015 * Math.sin(x * 30 + y * 18))
    .scale(0.08, 0.1, 0.096)
    .translate(0, 0.132, 0.006);
  const jaw = prep(new THREE.SphereGeometry(1, 12, 8))
    .scale(0.064, 0.056, 0.07)
    .translate(0, 0.078, -0.018);
  const chin = prep(new THREE.SphereGeometry(0.026, 8, 6))
    .scale(1.15, 0.9, 0.9)
    .translate(0, 0.05, -0.062);
  const bridge = prep(new THREE.CylinderGeometry(0.008, 0.013, 0.042, 6), 0xfff0ea)
    .rotateX(-0.38)
    .translate(0, 0.118, -0.091);
  const tip = prep(new THREE.SphereGeometry(0.009, 8, 5), 0xffe6de)
    .scale(1.05, 0.9, 0.85)
    .translate(0, 0.101, -0.095);
  const wingL = prep(new THREE.SphereGeometry(0.008, 6, 4), 0xf6dcd4).translate(-0.011, 0.096, -0.093);
  const wingR = wingL.clone().translate(0.022, 0, 0);
  const earL = prep(new THREE.SphereGeometry(1, 8, 6), 0xf6e2dc)
    .scale(0.011, 0.028, 0.017)
    .rotateX(0.18)
    .translate(-0.08, 0.118, 0.006);
  const earR = earL.clone().translate(0.16, 0, 0);
  const eyes: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    eyes.push(
      fixed(new THREE.SphereGeometry(1, 8, 6), 0xe9e4df, 0, BLINK)
        .scale(0.0115, 0.0072, 0.006)
        .translate(sx * 0.03, 0.128, -0.0835),
    );
    eyes.push(
      fixed(new THREE.SphereGeometry(1, 7, 5), 0x426069, 0, BLINK)
        .scale(0.0058, 0.0062, 0.003)
        .translate(sx * 0.03, 0.128, -0.0893),
    );
    eyes.push(
      fixed(new THREE.SphereGeometry(1, 6, 4), 0x161a21, 0, BLINK)
        .scale(0.0036, 0.0043, 0.0016)
        .translate(sx * 0.03, 0.128, -0.0916),
      fixed(new THREE.SphereGeometry(0.00145, 5, 3), WHITE, 0, BLINK).translate(sx * 0.03 - 0.0016, 0.13, -0.093),
    );
    eyes.push(
      prep(new THREE.SphereGeometry(1, 8, 4, 0, Math.PI * 2, 0, Math.PI * 0.42), 0xb98f83)
        .scale(0.013, 0.0032, 0.004)
        .translate(sx * 0.03, 0.136, -0.086),
    );
  }
  const browL = prep(new THREE.CapsuleGeometry(0.003, 0.024, 2, 5), WHITE, ACC)
    .rotateZ(Math.PI / 2 - 0.12)
    .translate(-0.031, 0.1445, -0.088);
  const browR = prep(new THREE.CapsuleGeometry(0.003, 0.024, 2, 5), WHITE, ACC)
    .rotateZ(Math.PI / 2 + 0.12)
    .translate(0.031, 0.1445, -0.088);
  const neck = prep(new THREE.CylinderGeometry(0.05, 0.056, 0.11, 10)).translate(0, 0.01, 0.008);
  const smile = fixed(new THREE.TorusGeometry(0.019, 0.0036, 4, 10, Math.PI * 0.75), 0x7a3a34, FEAT.SMILE)
    .rotateZ(Math.PI * 1.125)
    .scale(1, 0.7, 1)
    .translate(0, 0.084, -0.0855);
  const oMouth = fixed(new THREE.SphereGeometry(1, 8, 6), 0x3a1612, FEAT.MOUTH_O)
    .scale(0.011, 0.014, 0.006)
    .translate(0, 0.075, -0.086);
  const flat = fixed(new THREE.CapsuleGeometry(0.0034, 0.024, 2, 5), 0x8a4a42, FEAT.FLAT)
    .rotateZ(Math.PI / 2)
    .translate(0, 0.077, -0.0865);
  const beard = prep(new THREE.SphereGeometry(0.09, 12, 6, Math.PI * 1.06, Math.PI * 0.88, Math.PI * 0.55, Math.PI * 0.38), WHITE, ACC, FEAT.BEARD)
    .scale(0.86, 1.08, 0.96)
    .translate(0, 0.118, -0.006);
  const tache = merge(
    prep(new THREE.SphereGeometry(0.015, 7, 4), WHITE, ACC, FEAT.MUSTACHE)
      .scale(1.6, 0.55, 0.7)
      .rotateZ(0.28)
      .translate(-0.016, 0.089, -0.093),
    prep(new THREE.SphereGeometry(0.015, 7, 4), WHITE, ACC, FEAT.MUSTACHE)
      .scale(1.6, 0.55, 0.7)
      .rotateZ(-0.28)
      .translate(0.016, 0.089, -0.093),
  );
  const hair = merge(
    shade(prep(new THREE.SphereGeometry(0.084, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.52), WHITE, ACC, FEAT.HAIR), (_x, y) => (y < 0.02 ? 0.84 : 1))
      .scale(1, 0.84, 1.08)
      .translate(0, 0.168, 0.008),
    ...[-1, 1].map((sx) =>
      prep(new THREE.SphereGeometry(1, 8, 5), WHITE, ACC, FEAT.HAIR)
        .scale(0.013, 0.032, 0.016)
        .rotateZ(sx * -0.12)
        .translate(sx * 0.072, 0.12, -0.002),
    ),
    prep(new THREE.SphereGeometry(1, 9, 5), WHITE, ACC, FEAT.HAIR)
      .scale(0.046, 0.013, 0.018)
      .rotateZ(0.08)
      .translate(-0.018, 0.157, -0.058),
  );
  const burnL = prep(new THREE.SphereGeometry(1, 6, 4), WHITE, ACC, FEAT.HAIR)
    .scale(0.008, 0.022, 0.012)
    .translate(-0.075, 0.13, -0.022);
  const burnR = burnL.clone().translate(0.15, 0, 0);
  const braids: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      braids.push(
        prep(new THREE.SphereGeometry(0.018 - i * 0.0015, 7, 5), WHITE, ACC, FEAT.BRAIDS, SWAY, 0.1)
          .scale(1, 1.35, 1)
          .translate(sx * 0.072, 0.08 - i * 0.03, 0.03),
      );
    }
    braids.push(fixed(new THREE.SphereGeometry(0.009, 5, 4), 0x3a3a3a, FEAT.BRAIDS, SWAY, 0.1).translate(sx * 0.072, -0.07, 0.03));
  }
  const pony = merge(
    prep(new THREE.SphereGeometry(0.03, 8, 6), WHITE, ACC, FEAT.PONYTAIL, SWAY, 0.13)
      .scale(0.8, 2.3, 0.8)
      .rotateX(0.45)
      .translate(0, 0.05, 0.115),
    fixed(new THREE.CylinderGeometry(0.016, 0.016, 0.018, 6), 0x2a2a2a, FEAT.PONYTAIL)
      .rotateX(0.45)
      .translate(0, 0.12, 0.095),
  );
  const g = merge(
    skull,
    jaw,
    chin,
    bridge,
    tip,
    wingL,
    wingR,
    earL,
    earR,
    ...eyes,
    browL,
    browR,
    neck,
    smile,
    oMouth,
    flat,
    beard,
    tache,
    hair,
    burnL,
    burnR,
    ...braids,
    pony,
  );
  rough(g, 0.62);
  return g;
}

function beanieGeo(): THREE.BufferGeometry {
  const domeGeo = prep(new THREE.SphereGeometry(0.113, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2));
  const dp = domeGeo.getAttribute("position");
  for (let i = 0; i < dp.count; i++) {
    const h = dp.getY(i) / 0.113;
    dp.setZ(i, dp.getZ(i) + 0.012 * h * h);
    dp.setY(i, dp.getY(i) * (1 + 0.14 * h));
  }
  domeGeo.computeVertexNormals();
  const dome = shade(domeGeo, (x, y, z) => 0.66 + 0.34 * Math.abs(Math.cos(Math.atan2(x, z) * 6)) * (0.75 + 0.25 * Math.cos(y * 150)))
    .scale(0.97, 1.02, 1.03)
    .translate(0, 0.13, 0.004);
  const cuff = shade(prep(new THREE.CylinderGeometry(0.117, 0.119, 0.05, 36, 1), 0xd8d8d8, TWO), (x, _y, z) => 0.81 + 0.19 * Math.cos(Math.atan2(x, z) * 18))
    .scale(0.97, 1, 1.03)
    .translate(0, 0.135, 0.004);
  const stripe = prep(new THREE.CylinderGeometry(0.103, 0.109, 0.026, 18, 1, true), WHITE, ACC, FEAT.STRIPE)
    .scale(0.97, 1, 1.03)
    .translate(0, 0.19, 0.004);
  const knit = new THREE.CylinderGeometry(0.119, 0.12, 0.009, 36, 1, true);
  const stitches = knit.getAttribute("position");
  for (let i = 0; i < stitches.count; i++) {
    stitches.setY(i, stitches.getY(i) + ((i % 37) % 2 ? 0.007 : -0.007));
  }
  knit.computeVertexNormals();
  const trim = prep(knit, WHITE, ACC, FEAT.STRIPE).scale(0.97, 1, 1.03).translate(0, 0.135, 0.004);
  const flameBand = fixed(new THREE.CylinderGeometry(0.121, 0.123, 0.045, 24, 1, true), 0xc4210f, FEAT.FLAMES)
    .scale(0.97, 1, 1.03)
    .translate(0, 0.135, 0.004);
  const hatFlames: THREE.BufferGeometry[] = [];
  [-1.5, -1, -0.5, 0, 0.5, 1, 1.5].forEach((a, i) => {
    for (const g of flameTongue(0.046, i % 2 ? 0.075 : 0.105, 0.012))
      hatFlames.push(
        g
          .rotateY(Math.PI)
          .translate(0, 0.158, -0.117)
          .applyMatrix4(new THREE.Matrix4().makeRotationY(a * 0.62)),
      );
  });
  const pom = rough(prep(new THREE.IcosahedronGeometry(0.038, 2), WHITE, ACC, 0, WOBBLE, 0.248).translate(0, 0.25, 0.01), 1);
  const gStrap = fixed(new THREE.CylinderGeometry(0.106, 0.11, 0.026, 18, 1, true), 0x1c1c1c, FEAT.GOGGLES_UP)
    .scale(0.97, 1, 1.03)
    .translate(0, 0.185, 0.004);
  const gFrame = fixed(roundBox(0.15, 0.052, 0.03), 0x161616, FEAT.GOGGLES_UP)
    .rotateX(-0.45)
    .translate(0, 0.188, -0.1);
  const gLens = rough(lensShade(fixed(roundBox(0.135, 0.04, 0.01), 0xc07a2a, FEAT.GOGGLES_UP)), 0.12, true)
    .rotateX(-0.45)
    .translate(0, 0.186, -0.116);
  const g = merge(dome, cuff, stripe, trim, pom, gStrap, gFrame, gLens, flameBand, ...hatFlames).translate(0, 0.04, 0);
  return rough(g.scale(0.84, 1, 0.93), 0.95);
}
function lensShade(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = g.getAttribute("position");
  const col = g.getAttribute("color") as THREE.BufferAttribute;
  let lo = Infinity,
    hi = -Infinity;
  for (let i = 0; i < p.count; i++) {
    lo = Math.min(lo, p.getY(i));
    hi = Math.max(hi, p.getY(i));
  }
  for (let i = 0; i < p.count; i++) {
    const t = (p.getY(i) - lo) / Math.max(1e-6, hi - lo);
    const k = 0.55 + 0.75 * (1 - t);
    col.setXYZ(i, Math.min(1, col.getX(i) * k), Math.min(1, col.getY(i) * k), Math.min(1, col.getZ(i) * k * 1.1));
  }
  return g;
}
function helmetGeo(): THREE.BufferGeometry {
  const shell = rough(
    prep(new THREE.SphereGeometry(0.128, 18, 9, 0, Math.PI * 2, 0, Math.PI * 0.55))
      .scale(0.95, 1.02, 1.08)
      .translate(0, 0.105, 0.01),
    0.38,
  );
  const padL = rough(
    prep(new THREE.SphereGeometry(1, 8, 6), 0x585858)
      .scale(0.018, 0.045, 0.045)
      .translate(-0.118, 0.085, 0.01),
    0.9,
  );
  const padR = padL.clone().translate(0.236, 0, 0);
  const vents = rough(prep(roundBox(0.02, 0.008, 0.15), 0x6a6a6a), 0.6).translate(-0.035, 0.232, 0.02);
  const vents2 = vents.clone().translate(0.07, 0, 0);
  const goggles = rough(fixed(new THREE.CylinderGeometry(0.123, 0.123, 0.064, 18, 1, true, Math.PI * 0.62, Math.PI * 0.76), 0x161616), 0.7)
    .scale(0.97, 1, 1.03)
    .translate(0, 0.115, 0.0);
  const lens = rough(lensShade(fixed(new THREE.CylinderGeometry(0.125, 0.125, 0.05, 18, 1, true, Math.PI * 0.68, Math.PI * 0.64), 0xc07a2a)), 0.1, true)
    .scale(0.97, 1, 1.03)
    .translate(0, 0.115, 0.0);
  const strap = rough(fixed(new THREE.CylinderGeometry(0.121, 0.121, 0.025, 14, 1, true), 0x1e1e1e), 0.9)
    .scale(0.97, 1, 1.03)
    .translate(0, 0.115, 0);
  const st1 = fixed(roundBox(0.035, 0.035, 0.01), 0xd8b020, FEAT.STICKERS)
    .rotateZ(0.6)
    .rotateY(-1.1)
    .translate(0.112, 0.17, 0.02);
  const st2 = fixed(roundBox(0.05, 0.016, 0.01), 0x3a9a60, FEAT.STICKERS)
    .rotateY(1.2)
    .translate(-0.11, 0.175, 0.04);
  const st3 = fixed(new THREE.CylinderGeometry(0.018, 0.018, 0.01, 8), 0xc04070, FEAT.STICKERS)
    .rotateX(Math.PI / 2 + 0.7)
    .translate(0, 0.2, 0.105);
  return rough(merge(shell, padL, padR, vents, vents2, goggles, lens, strap, st1, st2, st3).scale(0.9, 1, 0.97), 0.4);
}
function furGeo(): THREE.BufferGeometry {
  const crown = prep(new THREE.CylinderGeometry(0.112, 0.124, 0.12, 16, 2)).translate(0, 0.212, 0);
  const top = prep(new THREE.SphereGeometry(0.112, 16, 4, 0, Math.PI * 2, 0, Math.PI / 2))
    .scale(1, 0.25, 1)
    .translate(0, 0.272, 0);
  const brim = prep(new THREE.TorusGeometry(0.122, 0.034, 7, 18))
    .rotateX(Math.PI / 2)
    .translate(0, 0.165, 0);
  const flapL = prep(new THREE.SphereGeometry(1, 8, 8))
    .scale(0.026, 0.065, 0.055)
    .translate(-0.113, 0.1, 0.0);
  const flapR = flapL.clone().translate(0.226, 0, 0);
  const tie = fixed(new THREE.SphereGeometry(0.012, 5, 3), 0x303030).translate(0, 0.282, -0.04);
  return rough(merge(crown, top, brim, flapL, flapR, tie).scale(0.86, 1, 0.95), 1);
}
function scarfGeo(): THREE.BufferGeometry {
  const wrap = (r: number, tube: number, y: number, k: number) =>
    shade(prep(new THREE.TorusGeometry(r, tube, 8, 20)), (x, yy) => 0.86 + 0.14 * Math.abs(Math.cos(Math.atan2(yy, x) * k)))
      .rotateX(Math.PI / 2)
      .scale(1.05, 1.35, 1)
      .translate(0, y, -0.005);
  const ring = merge(wrap(0.076, 0.028, 0.578, 14), wrap(0.082, 0.02, 0.552, 18).rotateZ(0.05));
  const knot = prep(new THREE.SphereGeometry(0.036, 8, 6))
    .scale(1, 0.9, 0.8)
    .translate(0.04, 0.55, -0.098);
  const parts: THREE.BufferGeometry[] = [ring, knot];
  for (let i = 0; i < 4; i++) {
    const src = i % 2 ? TWO : INST;
    parts.push(
      prep(new THREE.SphereGeometry(1, 8, 5), WHITE, src, 0, SWAY, 0.57)
        .scale(0.031, 0.044, 0.01)
        .rotateZ(0.15)
        .translate(0.05 + i * 0.008, 0.52 - i * 0.052, -0.137 + i * 0.004),
    );
  }
  for (let i = 0; i < 3; i++) {
    const src = i % 2 ? TWO : INST;
    parts.push(
      prep(new THREE.SphereGeometry(1, 8, 5), WHITE, src, 0, SWAY, 0.57)
        .scale(0.029, 0.04, 0.01)
        .rotateZ(-0.1)
        .translate(0.0 - i * 0.006, 0.5 - i * 0.048, -0.126 + i * 0.004),
    );
  }
  return rough(merge(...parts), 0.95);
}
function gloveGeo(): THREE.BufferGeometry {
  const cuff = prep(new THREE.CylinderGeometry(0.066, 0.06, 0.075, 12), 0xb0b0b0, INST, CLOTH).translate(0, -FARM + 0.035, 0);
  const mitt = prep(new THREE.SphereGeometry(0.05, 10, 8), WHITE, INST, FEAT.MITTEN)
    .scale(0.92, 1.45, 1.18)
    .translate(0, -FARM - 0.03, 0);
  const thumb = prep(new THREE.SphereGeometry(0.02, 7, 5), WHITE, INST, FEAT.MITTEN)
    .scale(1.1, 1.7, 1.1)
    .rotateX(-0.5)
    .translate(0.004, -FARM - 0.008, -0.055);
  const palm = prep(new THREE.SphereGeometry(1, 10, 8), WHITE, INST, FEAT.GLOVE)
    .scale(0.027, 0.05, 0.048)
    .translate(0, -FARM - 0.014, 0);
  const fingers: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const l = 0.04 - Math.abs(i - 1.3) * 0.005;
    fingers.push(
      prep(new THREE.CapsuleGeometry(0.011, l * 1.15, 2, 6), WHITE, INST, FEAT.GLOVE).translate(
        0,
        -FARM - 0.058 - l * 0.55 + Math.abs(i - 1.5) * 0.003,
        -0.03 + i * 0.02,
      ),
    );
  }
  const gThumb = prep(new THREE.CapsuleGeometry(0.012, 0.034, 2, 6), WHITE, INST, FEAT.GLOVE)
    .rotateX(-0.7)
    .translate(0.006, -FARM - 0.01, -0.055);
  return rough(merge(cuff, mitt, thumb, palm, ...fingers, gThumb), 0.75);
}
function footLoft(rows: [number, number, number, number, number][]): THREE.BufferGeometry {
  const rings: Ring[] = rows.map(([s, w, h, cy, p]) => ({ y: s, w, d: h, cz: cy, p }));
  return loft(rings, 14, 0.012, 0.012).rotateX(-Math.PI / 2);
}
function bootGeo(): THREE.BufferGeometry {
  const shaftC = loft(
    [
      { y: -0.075, w: 0.066, d: 0.07 },
      { y: -0.02, w: 0.067, d: 0.071 },
      { y: 0.04, w: 0.069, d: 0.072 },
      { y: 0.075, w: 0.07, d: 0.072 },
    ],
    14,
    0.01,
    0.005,
  ).translate(0, 0, 0.008);
  const shaftB = loft(
    [
      { y: -0.075, w: 0.034, d: 0.042 },
      { y: -0.02, w: 0.032, d: 0.036 },
      { y: 0.04, w: 0.036, d: 0.04 },
      { y: 0.075, w: 0.04, d: 0.044 },
    ],
    14,
    0.01,
    0.005,
  ).translate(0, 0, 0.008);
  const shaft = setBare(prep(shaftC), shaftB);
  const footC = footLoft([
    [-0.085, 0.036, 0.034, -0.068, 2.4],
    [-0.075, 0.05, 0.044, -0.066, 2.6],
    [-0.05, 0.056, 0.05, -0.062, 2.8],
    [0.0, 0.057, 0.05, -0.062, 2.8],
    [0.06, 0.058, 0.046, -0.066, 2.8],
    [0.12, 0.058, 0.04, -0.07, 2.6],
    [0.165, 0.053, 0.034, -0.074, 2.4],
    [0.195, 0.04, 0.027, -0.077, 2.2],
    [0.21, 0.02, 0.016, -0.08, 2],
  ]);
  const footB = footLoft([
    [-0.07, 0.022, 0.022, -0.086, 2],
    [-0.06, 0.032, 0.03, -0.084, 2],
    [-0.04, 0.034, 0.034, -0.08, 2.2],
    [0.0, 0.036, 0.034, -0.08, 2.2],
    [0.06, 0.042, 0.026, -0.088, 2.2],
    [0.11, 0.045, 0.02, -0.093, 2.2],
    [0.145, 0.043, 0.016, -0.096, 2.2],
    [0.165, 0.034, 0.013, -0.098, 2],
    [0.175, 0.018, 0.008, -0.1, 2],
  ]);
  const foot = setBare(
    shade(prep(footC), (_x, y) => (y < -0.1 ? 0.7 : 1)),
    footB,
  );
  const sole = rough(fixed(roundBox(0.12, 0.022, 0.3), 0x262626, CLOTH), 0.95).translate(0, -0.097, -0.062);
  const parts = [shaft, foot, sole];
  for (let i = 0; i < 3; i++)
    parts.push(
      rough(fixed(roundBox(0.1, 0.012, 0.022), 0xb8bcc2, FEAT.BUCKLES), 0.3)
        .rotateX(-0.2)
        .translate(0, 0.045 - i * 0.04, -0.072 - i * 0.012),
    );
  for (let i = 0; i < 3; i++)
    parts.push(
      fixed(roundBox(0.06, 0.008, 0.012), 0xc8c0b0, FEAT.LACES)
        .rotateY(i % 2 ? 0.4 : -0.4)
        .translate(0, -0.008, -0.066 - i * 0.033),
    );
  return rough(merge(...parts), 0.5);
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
  const flames = flameRow(
    [-0.02, 0.02, -0.02, 0.02],
    [0.3, 0.36, 0.3, 0.36],
    0.036,
    (g, x, i) => g.rotateX(-Math.PI / 2).translate(x, -0.1055, [0.72, 0.44, -0.25, -0.58][i]!),
    FEAT.GEAR_FLAMES,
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
  const flames = flameRow(
    [-0.5, -0.38, -0.26, 0.26, 0.38, 0.5],
    [0.2, 0.26, 0.2, 0.2, 0.26, 0.2],
    0.07,
    (g, x) =>
      g
        .rotateX(-Math.PI / 2)
        .rotateY(-Math.PI / 2)
        .translate(x, 0.0262, 0),
    FEAT.GEAR_FLAMES,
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
  const shaft = prep(new THREE.CylinderGeometry(0.018, 0.018, 1.3, 5), 0x7a5a3a).translate(0, -0.45, 0);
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
function lowBodyGeo(): THREE.BufferGeometry {
  const rings: Ring[] = [-0.16, -0.05, 0.12, 0.3, 0.44, 0.52, 0.58].map((y) => {
    const [w, d] = torsoAt(TORSO_C, y);
    return { y, w: w + 0.004, d: d + 0.004, p: 2.4 };
  });
  const t = loft(rings, 8, 0.01, 0.0);
  const armL = new THREE.CapsuleGeometry(0.064, 0.42, 2, 6).translate(-0.215, 0.255, 0);
  const armR = new THREE.CapsuleGeometry(0.064, 0.42, 2, 6).translate(0.215, 0.255, 0);
  return merge(prep(t), prep(armL), prep(armR));
}
function lowHeadGeo(): THREE.BufferGeometry {
  const h = prep(new THREE.SphereGeometry(1, 8, 6))
    .scale(0.08, 0.1, 0.096)
    .translate(0, 0.128, 0);
  const hat = prep(new THREE.SphereGeometry(0.1, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), WHITE, ACC)
    .scale(0.9, 1.1, 1)
    .translate(0, 0.16, 0.004);
  return merge(h, hat);
}
function lowLegGeo(): THREE.BufferGeometry {
  return prep(new THREE.CapsuleGeometry(0.082, 0.78, 2, 6)).translate(0, -0.45, 0);
}
function lowFullGeo(): THREE.BufferGeometry {
  const body = prep(new THREE.CapsuleGeometry(0.19, 0.36, 2, 6))
    .scale(1.1, 1, 0.72)
    .translate(0, 1.3, 0);
  const legL = prep(new THREE.CapsuleGeometry(0.085, 0.76, 1, 5), 0x404040).translate(-0.09, 0.48, 0);
  const legR = prep(new THREE.CapsuleGeometry(0.085, 0.76, 1, 5), 0x404040).translate(0.09, 0.48, 0);
  const [size, up] = CHARACTER_BODY_ENABLED ? [1.45, 1.78] : [1, 1.73];
  const head = prep(new THREE.SphereGeometry(0.1, 6, 5), 0x999999)
    .scale(0.85 * size, 1.1 * size, size)
    .translate(0, up, 0);
  return merge(body, legL, legR, head);
}

function uArmGeo(): THREE.BufferGeometry {
  const arm = clothLimb(
    UARM,
    (t) => 0.075 - 0.013 * t + 0.005 * quilt(t * UARM, 0.075),
    (t) => 0.05 - 0.01 * t + 0.004 * Math.sin(Math.PI * t),
    0.05,
    0.045,
    12,
    TWO,
    (y) => (y < 0 && y > -UARM ? quiltShade(-y, 0.075) : 1),
  );
  const band = rough(fixed(new THREE.CylinderGeometry(0.074, 0.074, 0.028, 12, 1, true), 0xdde4ec, FEAT.REFLECT), 0.35).translate(0, -0.2, 0);
  const sleeve = fixed(new THREE.CylinderGeometry(0.081, 0.066, UARM - 0.02, 12, 1, true), 0x16110f, FEAT.FLAMES).translate(0, -UARM / 2, 0);
  const sleeveFlames = flameRow([0], [0.2], 0.06, (g) => g.rotateY(Math.PI).translate(0, -UARM + 0.03, -0.084));
  // A soft shoulder cap overlaps the torso slightly, so the padded sleeve grows out of the parka instead of hinging from a pinched seam.
  const cap = prep(new THREE.SphereGeometry(1, 10, 7), WHITE, INST, CLOTH)
    .scale(0.082, 0.088, 0.074)
    .translate(0, -0.012, 0.004);
  return rough(merge(arm, cap, band, sleeve, ...sleeveFlames), 0.55);
}
function fArmGeo(): THREE.BufferGeometry {
  const arm = clothLimb(
    FARM,
    (t) => 0.065 - 0.009 * t + 0.004 * quilt(t * FARM, 0.07),
    (t) => 0.041 - 0.011 * t + 0.003 * Math.sin(Math.PI * Math.min(1, t * 1.6)),
    0.045,
    0.03,
    10,
    TWO,
    (y) => (y < 0 && y > -FARM + 0.04 ? quiltShade(-y, 0.07) : 1),
  );
  const cuff = prep(new THREE.CylinderGeometry(0.062, 0.062, 0.035, 12, 1, true), 0x8a8a8a, TWO, CLOTH).translate(0, -FARM + 0.035, 0);
  const sleeve = fixed(new THREE.CylinderGeometry(0.07, 0.056, FARM - 0.05, 12, 1, true), 0x16110f, FEAT.FLAMES).translate(0, -FARM / 2 - 0.005, 0);
  const sleeveFlames = flameRow([0], [0.17], 0.05, (g) => g.rotateY(Math.PI).translate(0, -FARM + 0.06, -0.07));
  return rough(merge(arm, cuff, sleeve, ...sleeveFlames), 0.55);
}
const thighR = (t: number) => 0.104 - 0.026 * t;
function thighGeo(): THREE.BufferGeometry {
  const leg = clothLimb(
    THIGH,
    thighR,
    (t) => 0.086 - 0.03 * t,
    0.07,
    0.06,
    10,
    INST,
    (y) => (y > -0.06 ? 0.92 : 1),
  );
  const parts = [leg];
  const tilt = Math.atan2(thighR(0) - thighR(1), THIGH);
  for (const sx of [-1, 1])
    parts.push(
      prep(roundBox(0.01, 0.4, 0.028), WHITE, ACC, FEAT.STRIPE)
        .rotateZ(-sx * tilt)
        .translate(sx * (thighR(0.52) + 0.0015), -0.22, 0),
    );
  parts.push(
    prep(roundBox(0.08, 0.1, 0.02), 0xbcbcbc, INST, FEAT.CARGO)
      .rotateX(-tilt)
      .translate(0, -0.22, -thighR(0.52) - 0.004),
  );
  parts.push(
    fixed(roundBox(0.08, 0.008, 0.024), 0x262626, FEAT.CARGO)
      .rotateX(-tilt)
      .translate(0, -0.17, -thighR(0.4) - 0.006),
  );
  parts.push(prep(new THREE.CylinderGeometry(0.078, 0.078, 0.01, 12, 1, true), 0x9a9a9a, INST, CLOTH).translate(0, -THIGH + 0.03, 0));
  parts.push(
    ...flameRow([-0.04, 0.04], [0.3, 0.36], 0.06, (g, x) =>
      g
        .rotateY(Math.PI)
        .rotateX(-tilt)
        .translate(x, -THIGH + 0.06, -thighR(0.85) - 0.003),
    ),
    fixed(new THREE.CylinderGeometry(thighR(0.93) + 0.004, thighR(1) + 0.004, 0.04, 12, 1, true), 0xc4210f, FEAT.FLAMES).translate(0, -THIGH + 0.03, 0),
  );
  return rough(merge(...parts), 0.8);
}
function shinGeo(): THREE.BufferGeometry {
  const rc = (t: number) =>
    (t < 0.3 ? 0.076 + 0.004 * Math.sin((t / 0.3) * (Math.PI / 2)) : 0.08 - 0.008 * ((t - 0.3) / 0.5)) +
    (t > 0.8 ? ((t - 0.8) / 0.2) * 0.014 : 0) +
    (t > 0.62 ? 0.006 * Math.abs(Math.sin(((t - 0.62) / 0.38) * Math.PI * 3)) : 0);
  const rb = (t: number) => (t < 0.35 ? 0.05 + 0.009 * (t / 0.35) : 0.059 - 0.025 * ((t - 0.35) / 0.65));
  const leg = clothLimb(SHIN + 0.02, rc, rb, 0.05, 0.02, 16, INST, (y) =>
    y < -SHIN ? 0.75 : y > -0.07 ? 0.88 + 0.12 * Math.abs(Math.cos(y * 95)) : y < -0.27 ? 0.85 + 0.15 * Math.abs(Math.sin(y * 70)) : 1,
  );
  const gaiter = prep(new THREE.CylinderGeometry(0.086, 0.092, 0.16, 12), WHITE, ACC, FEAT.GAITER).translate(0, -SHIN + 0.06, 0);
  const strap = fixed(new THREE.CylinderGeometry(0.094, 0.094, 0.012, 12, 1, true), 0x1a1a1a, FEAT.GAITER).translate(0, -SHIN + 0.01, 0);
  const shinFlames = flameRow([-0.03, 0.03], [0.22, 0.28], 0.05, (g, x) => g.rotateY(Math.PI).translate(x, -SHIN + 0.1, -0.086));
  return rough(merge(leg, gaiter, strap, ...shinFlames), 0.8);
}
function pelvisGeo(): THREE.BufferGeometry {
  const rows: [number, number, number][] = [
    [-0.13, 0.08, 0.07],
    [-0.105, 0.135, 0.105],
    [-0.06, 0.158, 0.118],
    [0.0, 0.164, 0.121],
    [0.06, 0.16, 0.12],
    [0.11, 0.152, 0.114],
  ];
  const c = loft(
    rows.map(([y, w, d]) => ({ y, w, d, p: 2.3 })),
    16,
    0.01,
    0.005,
  );
  const b = loft(
    rows.map(([y, w, d]) => ({ y, w: w * 0.97, d: d * 0.96, p: 2.3 })),
    16,
    0.01,
    0.005,
  );
  return rough(setBare(prep(c), b), 0.8);
}

let GEOS: THREE.BufferGeometry[] | null = null;
function geometries(): THREE.BufferGeometry[] {
  if (GEOS) return GEOS;
  const pelvis = pelvisGeo();
  GEOS = [
    pelvis,
    torsoGeo(),
    scarfGeo(),
    headGeo(),
    beanieGeo(),
    helmetGeo(),
    furGeo(),
    uArmGeo(),
    fArmGeo(),
    gloveGeo(),
    thighGeo(),
    shinGeo(),
    bootGeo(),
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
    lowBodyGeo(),
    lowHeadGeo(),
    lowLegGeo(),
    lowFullGeo(),
    cigGeo(),
    bottleGeo(),
    shotGeo(),
    mugGeo(),
    foodGeo(),
    smallGeo(),
    rocketGeo(),
  ];
  GEOS = artValue("peopleParts", GEOS);
  for (const g of GEOS) rough(g, 0.6).computeBoundingSphere();
  return GEOS;
}

const NPC_TIME = { value: 0 };

export function crowdMaterial(glow: { value: number }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 });
  m.defines = { ...(m.defines ?? {}), STYLE_RIM: "" };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNpcGlow = glow;
    sh.uniforms.uNpcTime = NPC_TIME;
    sh.uniforms.uFlagTime = flagUniforms.uFlagTime;
    sh.uniforms.uFlagWind = flagUniforms.uFlagWind;
    sh.uniforms.uFlagGusty = flagUniforms.uFlagGusty;
    sh.uniforms.uFlagPh = CARRIED_PHASE;
    sh.vertexShader = sh.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
attribute vec4 npcTone;
attribute vec4 instanceColor2;
attribute vec4 iParams;
attribute vec4 npcBare;
attribute vec3 npcBareN;
attribute float npcMat;
varying float vNpcRough;
varying vec3 vNpcP;
uniform float uNpcTime;
float npcBit(float m, float b) { return float((int(m) >> int(b)) & 1); }
uniform vec2 uFlagPh;
${FLAG_GLSL}`,
      )
      .replace(
        "#include <beginnormal_vertex>",
        `vec3 objectNormal = vec3(normal);
if (iParams.w > 0.99 && dot(npcBareN, npcBareN) > 0.25) objectNormal = npcBareN; // smooth skin, not quilting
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
if (iParams.w > 0.99) vColor.rgb *= npcBare.w;
vNpcRough = npcMat;
vNpcP = position;
{
  vec3 ic = instanceColor.rgb;
  float src = mod(npcTone.x, 4.0);
  if (src > 0.5 && src < 1.5) ic = vec3(1.0);
  else if (src > 1.5 && src < 2.5) ic = instanceColor2.rgb;
  else if (src > 2.5 && npcBit(iParams.x, 0.0) > 0.5) ic = instanceColor2.rgb;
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
if (iParams.w > 0.99) transformed += npcBare.xyz;
{
  float fid = npcTone.y;
  float featureHidden = 0.0;
  if (fid > 30.5) { if (iParams.w > 0.99) { transformed = vec3(0.0); featureHidden = 1.0; } }
  else if (fid > 23.5 && fid < 26.5) { // bits 24..26 (GLASS, FLAMES, GEAR_FLAMES) ride in the fraction of iParams.w as 4/8, 1/8 and 2/8
    float k = floor(fract(iParams.w) * 8.0 + 0.5);
    float sel = fid < 24.5 ? 4.0 : fid < 25.5 ? 1.0 : 2.0;
    if (mod(floor(k / sel), 2.0) < 0.5) { transformed = vec3(0.0); featureHidden = 1.0; }
  }
  else if (fid > 0.5 && npcBit(iParams.x, fid) < 0.5) { transformed = vec3(0.0); featureHidden = 1.0; }
  float an = npcTone.z;
  if (an > 0.5 && an < 1.5) {
    float bl = step(0.955, fract(uNpcTime * 0.29 + iParams.y * 7.0));
    transformed.y = mix(transformed.y, 0.13, bl * 0.85);
  } else if (an > 1.5 && an < 3.5) {
    float wob = an > 2.5 ? 1.0 : 0.0;
    float ph = uNpcTime * mix(4.2, 7.5, wob) + iParams.y * 40.0;
    float amp = (0.35 + iParams.z) * mix(0.03, 0.018, wob) * clamp(abs(npcTone.w - transformed.y) * 9.0, 0.0, 1.0);
    transformed.x += sin(ph) * amp;
    transformed.z += (cos(ph * 0.83) * 0.6 + 0.4) * amp;
  }
  // Feature masks must win after sway/blink; otherwise a hidden braid is moved back into view.
  if (featureHidden > 0.5 || floor(npcTone.x / 4.0 + 0.01) != instanceColor2.w) transformed = vec3(0.0);
}`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "void main() {",
        `uniform float uNpcGlow;
varying float vNpcRough;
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
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vNpcRough;")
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
  private bare = 0;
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
  private body: BodyMeshes | null = null;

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
    const body = CHARACTER_BODY_ENABLED ? bodyData() : null;
    if (body) {
      this.body = new BodyMeshes(Math.max(1, capacity), name, body, { glow: this.glow, time: NPC_TIME });
      this.group.add(...this.body.meshes);
    }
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
    this.body?.begin();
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
    q[i * 4 + 3] = this.bare + (this.bits & FEAT.FLAMES ? 0.125 : 0) + (this.bits & FEAT.GEAR_FLAMES ? 0.25 : 0) + (this.bits & FEAT.GLASS ? 0.5 : 0);
  }
  private putLimb(part: number, m: THREE.Matrix4, c: THREE.Color, k: number): void {
    if (k === 1) return this.put(part, m, c);
    Ym.copy(m).scale(_s.set(k, 1, k));
    this.put(part, Ym, c);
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
    const sc = look.scale;
    let bits = (look.feat ?? DEFAULT_FEAT) & ~MOUTHS;
    bits |= pose.expr === 1 ? FEAT.MOUTH_O : pose.expr === 2 ? FEAT.SMILE : (look.mouth ?? FEAT.SMILE);
    if (!(bits & FEAT.CAN)) bits |= FEAT.GLASS;
    if (!(bits & FEAT.MITTEN)) bits |= FEAT.GLOVE;
    this.bits = bits;
    this.seed = look.seed ?? 0.37;
    this.sway = Math.min(1, Math.abs(pose.hipL - pose.hipR) * 0.8 + Math.abs(pose.rootRoll) + 0.15);
    this.c2 = look.accent ?? look.jacket;
    this.bare = look.bare ? 1 : 0;
    if (this.body && lod < 2) {
      const near = lod === 0 && (x - this.cam.x) ** 2 + (z - this.cam.z) ** 2 <= this.liteR2;
      this.addBody(this.body, x, y, z, yaw, ground, pose, look, head, lod === 1 ? 2 : near ? 0 : 1);
      return;
    }
    this.setRoot(x, y, z, yaw, pose, sc);
    if (lod >= 2) {
      this.addFar(pose, look, head);
      return;
    }
    if (lod === 1) {
      this.addMid(x, ground, z, yaw, pose, look, head);
      return;
    }
    const dx = x - this.cam.x,
      dz = z - this.cam.z;
    this.addNear(x, y, z, yaw, ground, pose, look, head, dx * dx + dz * dz > this.liteR2);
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

  private addMid(x: number, ground: number, z: number, yaw: number, pose: Pose, look: Look, head?: THREE.Vector3): void {
    const sc = look.scale;
    placeBody(BODY, pose, 0);
    this.blob(x, ground, z, yaw, pose, sc);
    Xm.copy(Tm).scale(_s.set(look.bulk, 1, look.bulk));
    this.put(PART.LowBody, Xm, look.jacket);
    this.put(PART.LowHead, Hm, look.skin, look.hat);
    if (head) head.set(0, HEAD_TOP, 0).applyMatrix4(Hm);
    for (let s = -1; s <= 1; s += 2) {
      const L = s < 0;
      const hip = (L ? pose.hipL : pose.hipR) - (L ? pose.kneeL : pose.kneeR) * 0.4;
      loc(Lm, Pm, s * HIP_X, 0.02, 0, hip, 0, s * (L ? pose.legOutL : pose.legOutR), "ZXY");
      this.put(PART.LowLeg, Lm, look.pants);
    }
    if (pose.akja) {
      loc(Xm, R0, 0, 0, 2.7, 0, 0, 0, "XYZ");
      this.put(PART.Akja, Xm, look.gear);
    }
    if (pose.board) {
      if (pose.stand > 0) this.ground(pose);
      this.put(PART.Board, pose.stand > 0 ? Dm : R, look.gear);
    } else if (pose.boardCarry) {
      this.carriedBoard(look, pose.boardLeft);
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

  private addBody(
    body: BodyMeshes,
    x: number,
    y: number,
    z: number,
    yaw: number,
    ground: number,
    src: Pose,
    look: Look,
    head: THREE.Vector3 | undefined,
    level: number,
  ): void {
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
      this.bodyArm(body, i, x, y, z, pose, look, m);
      this.bodyLeg(body, i, pose, look, m);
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

  private bodyArm(body: BodyMeshes, i: number, x: number, y: number, z: number, pose: Pose, look: Look, m: Motion | undefined): void {
    const L = i === 0;
    placeArm(ARM, Tm, pose, L, look.bulk, m);
    body.set(BONE.upperArm[i], Sm, look.limb);
    body.set(BONE.foreArm[i], Em, look.limb);
    loc(Xm, Em, 0, -FARM, 0, m ? (L ? m.wristL : m.wristR) : 0, 0, 0, "XYZ");
    body.set(BONE.hand[i], Xm);
    this.addHandGear(x, y, z, pose, look, L, BODY_GRIP);
  }

  private bodyLeg(body: BodyMeshes, i: number, pose: Pose, look: Look, m: Motion | undefined): void {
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
    body.set(BONE.thigh[i], Lm, look.limb);
    loc(Km, Lm, 0, -THIGH, 0, -BENT.knee, 0, 0, "XYZ");
    body.set(BONE.shin[i], Km, look.limb);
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
    body.set(BONE.foot[i], Am);
    this.addSki(pose, look, L);
  }

  private addNear(x: number, y: number, z: number, yaw: number, ground: number, pose: Pose, look: Look, head: THREE.Vector3 | undefined, lite: boolean): void {
    const sc = look.scale;
    const lk = look.limb ?? 1;
    placeBody(BODY, pose, look.stoop ?? 0);
    this.blob(x, ground, z, yaw, pose, sc);
    this.put(PART.Pelvis, Pm, look.pants);
    Xm.copy(Tm).scale(_s.set(look.bulk, 1, look.bulk));
    const knit = look.knit && !look.bare ? 1 : 0;
    if (knit) this.bare = 1;
    this.put(PART.Torso, Xm, look.jacket);
    if (knit) this.bare = 0;
    if (!look.bare && !knit) this.put(PART.Scarf, Tm, look.scarf);
    if (pose.badge) this.put(PART.Badge, Xm, WHITE);
    if (lite) this.put(PART.LowHead, Hm, look.skin, look.hair ?? DEFAULT_HAIR);
    else this.put(PART.Head, Hm, look.skin, look.hair ?? DEFAULT_HAIR);
    if (head) head.set(0, HEAD_TOP, 0).applyMatrix4(Hm);
    if (!look.hatless || look.bare) this.put(look.hatType === 0 ? PART.Beanie : look.hatType === 1 ? PART.Helmet : PART.Fur, Hm, look.hat);

    this.addArms(x, y, z, pose, look, knit, lk, lite);
    this.addLegs(pose, look, lk);
    this.addGear(pose, look);
  }

  private addArms(x: number, y: number, z: number, pose: Pose, look: Look, knit: number, lk: number, lite: boolean): void {
    for (let s = -1; s <= 1; s += 2) {
      const L = s < 0;
      placeArm(ARM, Tm, pose, L, look.bulk);
      if (knit) this.bare = 1;
      this.putLimb(PART.UArm, Sm, look.jacket, lk);
      this.putLimb(PART.FArm, Em, look.jacket, lk);
      if (knit) this.bare = 0;
      if (!lite) this.put(PART.Glove, Em, look.glove);
      this.addHandGear(x, y, z, pose, look, L, FARM);
    }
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

  private addLegs(pose: Pose, look: Look, lk: number): void {
    if (pose.xcStand > 0) this.ground(pose);
    for (let s = -1; s <= 1; s += 2) {
      const L = s < 0;
      const hip = L ? pose.hipL : pose.hipR;
      const knee = L ? pose.kneeL : pose.kneeR;
      const out = L ? pose.legOutL : pose.legOutR;
      loc(Lm, Pm, s * HIP_X, 0, 0, hip, 0, s * out, "ZXY");
      this.putLimb(PART.Thigh, Lm, look.pants, lk);
      loc(Km, Lm, 0, -THIGH, 0, -knee, 0, 0, "XYZ");
      this.putLimb(PART.Shin, Km, look.bare ? look.skin : look.pants, lk);
      {
        loc(
          Am,
          Km,
          0,
          -SHIN,
          0,
          -(hip - knee) + pose.footPitch + (L ? pose.footL : pose.footR),
          L ? pose.skiYawL : pose.skiYawR,
          pose.footRoll * pose.xcStand - s * out,
          "ZYX",
        );
        this.put(PART.Boot, Am, look.boot);
        this.addSki(pose, look, L);
      }
    }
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
      else loc(Ym, Em, 0, -hand - 0.02, 0, pitch, 0, 0, "XYZ");
      loc(Xm, Ym, at[0], at[1], at[2], 0, turn, 0, "XYZ");
      Xm.scale(_s.set(size[0], size[1], size[2]));
      this.put(PART.Small, Xm, col);
    }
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
    this.body?.end();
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
