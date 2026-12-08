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
import { box as roundBox } from "../world/mesh";
import { FLAG_GLSL, flagUniforms, updateFlagUniforms } from "../render/flagCloth";
import { carriedFlag, CARRIED_PHASE } from "../render/flagSim"; // (flagfix) carried flag: relative wind / near cloth
import { pushCigTip } from "./smokeTips"; // (bum2) NPC cigarettes: tip glow + puffs (src/npc/smoking.ts)
import { skiless } from "../crime/skiless";
const _cigTip = new THREE.Vector3(),
  _cigMouth = new THREE.Vector3(); // (bum2)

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
  Cig: 28, // (bum2) a smoker's cigarette (src/npc/smoking.ts)
  Bottle: 29,
  Shot: 30,
  Mug: 31,
  Food: 32,
  Small: 33,
  Rocket: 34,
} as const;
const PART_COUNT = 35;
/** Instances per character for each part (limbs come in pairs). Props are rare: fraction of capacity. */
const PER_CHAR = [
  1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 0.3, 0.2, 0.4, 0.1, 0.05, 0.05, 0.1, 0.05, 0.05, 1, 1, 2, 1, 0.1, 0.05, 0.05, 0.05, 0.05, 0.05, 0.05,
]; // (bum2) + Cig; hand-held things last

// Body dimensions (metres, at scale 1)
export const HIP_H = 0.92;
export const THIGH = 0.42;
export const SHIN = 0.42;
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
  /** ragdoll root (src/npc/ragdoll.ts): extra yaw and world-space x/z offset of the body frame (0 = none) */
  rootYaw: number;
  rootX: number;
  rootZ: number;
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
  /** (runanim) extra per-foot pitch on top of footPitch (+ = toes up): heel-to-toe roll, toe-off, swing foot (src/npc/anim.ts walkPose) */
  footL: number;
  footR: number;
  /** shoulder flexion, + = arm forward/up */
  shL: number;
  shR: number;
  armOutL: number;
  armOutR: number;
  elbowL: number;
  elbowR: number;
  /** upper-arm twist about its own axis (+ = the elbow bend swings the forearm in across the body) */
  twistL: number;
  twistR: number;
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
  /** a snowboard carried upright from the right shoulder */
  boardCarry: boolean;
  sled: boolean;
  cup: boolean;
  /** ski-patrol cross on the back */
  badge: boolean;
  /** rescue sled towed behind */
  akja: boolean;
  shovel: boolean;
  phone: boolean;
  flag: boolean;
  /** outdoor bar counter in front */
  counter: boolean;
  /** facial expression override: 0 = the look's default mouth, 1 = "O" (shouting / hurt / singing), 2 = grin */
  expr: number;
  /** (xc) cross-country gear: long poles, long narrow skis hinged at the toe (they stay flat while the heel lifts) */
  xc: boolean;
  /** (xc) extra ski pitch (+ = tip up) on top of footPitch, XC skis only (src/npc/xcAnim.ts) */
  xcSkiL: number;
  xcSkiR: number;
}
/**
 * (bum2) extra pose channels outside the Pose interface (so the Pose literals in other modules stay valid):
 * cig = cigarette in the left hand (0 none, 1 smouldering, ~2 mid-drag), cigPuff = 0..1 breathing smoke out.
 * newPose() / resetPose() set them to 0; src/npc/smoking.ts writes them.
 */
export type SmokePose = Pose & { cig?: number; cigPuff?: number };
/**
 * Extra pose channels for a thing held in one hand while it is handed over, eaten or drunk (src/hands): held = what
 * (src/hands/proto.ts VESSEL code, 0 = nothing), heldL = in the left hand, heldTilt = extra tilt of its top towards
 * the face (rad). Outside Pose for the same reason as SmokePose; newPose() / resetPose() clear them.
 */
export type HandPose = Pose & { held?: number; heldL?: boolean; heldTilt?: number };
type AnimatedPose = SmokePose & HandPose;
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
  "footL",
  "footR",
  "shL",
  "shR",
  "armOutL",
  "armOutR",
  "elbowL",
  "elbowR",
  "twistL",
  "twistR",
  "poleL",
  "poleR",
  "skiYawL",
  "skiYawR",
  "skis",
  "expr",
  "xcSkiL",
  "xcSkiR",
  "cig",
  "cigPuff",
  "held",
  "heldTilt",
] as const satisfies readonly NumericPoseKey[];

export function newPose(): Pose {
  const p: Pose = {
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
    footL: 0,
    footR: 0, // footL/R: (runanim)
    shL: 0,
    shR: 0,
    armOutL: 0.12,
    armOutR: 0.12,
    elbowL: 0.15,
    elbowR: 0.15,
    twistL: 0,
    twistR: 0,
    poleL: -1.2,
    poleR: -1.2,
    skiYawL: 0,
    skiYawR: 0,
    skis: 0,
    poles: false,
    board: false,
    boardCarry: false,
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
    xcSkiR: 0, // (xc)
  };
  return Object.assign(p, { cig: 0, cigPuff: 0, held: 0, heldL: false, heldTilt: 0 }); // SmokePose / HandPose channels, cleared by resetPose too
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
  // ---- optional detail (defaults used when missing, e.g. looks built by other modules)
  /** second colour: sleeves/yoke of two-tone jackets, beanie cuff/pom-pom, pant stripes, gaiters, backpack */
  accent?: THREE.Color;
  /** hair / eyebrows / beard */
  hair?: THREE.Color;
  /** FEAT bitmask */
  feat?: number;
  /** default mouth: FEAT.SMILE | FEAT.MOUTH_O | FEAT.FLAT */
  mouth?: number;
  /** forward stoop of older people (rad) */
  stoop?: number;
  /** limb thickness (build) */
  limb?: number;
  /** 0..1, de-syncs blinking and sway */
  seed?: number;
  /**
   * (sauna) undressed: shins in skin colour (look.pants = the towel round the hips), no scarf, and the
   * clothing details (zip, hood, hem, cuffs, soles) collapsed. See bareLook() in look.ts.
   */
  bare?: boolean;
  /** (coat) no hat (it's in the jacket sleeve at the coat check): hair on top instead. See shirtLook() in shirt.ts. */
  hatless?: boolean;
  /**
   * (coat) jacket off: the torso and arms take their fitted (bare) shape, in the jacket colours = a knit sweater
   * (no quilting, zip, hood, hem or cuffs); everything else stays dressed. See shirtLook() in shirt.ts.
   */
  knit?: boolean;
}

/**
 * Optional detail features. Each is a bit in Look.feat; the geometry for every feature is baked into
 * the part meshes and the vertex shader collapses the ones a character doesn't have, so all of this
 * stays one InstancedMesh per part.
 */
export const FEAT = {
  TWO_TONE: 1 << 0,
  BEARD: 1 << 1,
  MUSTACHE: 1 << 2,
  BRAIDS: 1 << 3,
  PONYTAIL: 1 << 4,
  HAIR: 1 << 5,
  SMILE: 1 << 6,
  MOUTH_O: 1 << 7,
  FLAT: 1 << 8,
  GOGGLES_UP: 1 << 9,
  POCKETS: 1 << 10,
  REFLECT: 1 << 11,
  FUR_TRIM: 1 << 12,
  BACKPACK: 1 << 13,
  PASS: 1 << 14,
  MITTEN: 1 << 15,
  GAITER: 1 << 16,
  BUCKLES: 1 << 17,
  STICKERS: 1 << 18,
  CAN: 1 << 19,
  STRIPE: 1 << 20,
  CARGO: 1 << 21,
  GLOVE: 1 << 22,
  LACES: 1 << 23,
  GLASS: 1 << 24,
} as const;
const MOUTHS = FEAT.SMILE | FEAT.MOUTH_O | FEAT.FLAT;
const DEFAULT_FEAT = FEAT.HAIR | FEAT.MITTEN | FEAT.SMILE | FEAT.LACES;
const DEFAULT_HAIR = new THREE.Color("#4a3426");

// ------------------------------------------------------------------ geometry
const WHITE = new THREE.Color(1, 1, 1);
/** colour source per vertex: instance colour, fixed (vertex colour only), accent colour, accent-if-two-tone */
const INST = 0,
  FIXED = 1,
  ACC = 2,
  TWO = 3;
/** pseudo feature index: clothing detail, hidden on bare (sauna) characters (iParams.w) */
const CLOTH = 31;
/** vertex animation: 1 = eye blink, 2 = sway (scarf tail, braids, ponytail), 3 = pom-pom wobble */
const BLINK = 1,
  SWAY = 2,
  WOBBLE = 3;
/** (flags) 4 = flag cloth flutter (render/flagCloth.ts) */
const FLUTTER = 4;
function bitIndex(f: number): number {
  return f ? Math.round(Math.log2(f)) : 0;
}
/**
 * Indexed geometry with a baked vertex colour and an `npcTone` attribute
 * (x: colour source, y: feature bit index (0 = always shown), z: animation, w: animation pivot height).
 */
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
  // npcBare: offset to the bare-skin (sauna) shape + colour multiplier for it; npcMat: roughness (-1 = part default)
  const bare = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) bare[i * 4 + 3] = 1;
  g.setAttribute("npcBare", new THREE.BufferAttribute(bare, 4));
  g.setAttribute("npcMat", new THREE.BufferAttribute(new Float32Array(n).fill(-1), 1));
  g.setAttribute("npcBareN", new THREE.BufferAttribute(new Float32Array(n * 3), 3)); // bare-shape normal (0 = use normal)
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
/** Fixed-colour helper. */
const fixed = (g: THREE.BufferGeometry, c: THREE.ColorRepresentation, feat = 0, anim = 0, pivot = 0) => prep(g, c, FIXED, feat, anim, pivot);
function merge(...gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const m = mergeGeometries(gs, false);
  if (!m) throw new Error("npc: geometry merge failed");
  return m;
}
// ---- shape helpers (rounded bodies instead of boxes)
/** A ring of a loft: superellipse half-width w (x) and half-depth d (z), exponent p (2 = ellipse, higher = boxier). */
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
/**
 * Smooth tube through superellipse rings (ascending y), capped at each end by a centre vertex pushed out by
 * botDy / topDy (null = open end). Indexed, shared seam, smooth normals: no hard box edges anywhere.
 */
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
/**
 * Rings of a rounded limb from y=0 (top joint) down to -len: radius r(t) (t 0 = top, 1 = bottom), with
 * rounded ends reaching extTop above / extBot below the joints so bent joints stay closed.
 */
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
/** Clothed limb with its bare-skin (sauna) shape stored as a per-vertex offset. */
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
/** Store the bare-skin shape (same vertex order) as an offset, and undo the clothing shade (seams) for it. */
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
/** Per-vertex grey shade (multiplies the instance colour): seams, quilting grooves, knit ribs. */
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
/** Puffer quilting: |cos| bulges between stitched seams every `period` metres. */
const quilt = (y: number, period: number) => Math.abs(Math.cos((Math.PI * y) / period));
const quiltShade = (y: number, period: number) => 0.8 + 0.2 * Math.min(1, quilt(y, period) * 2.6);

// ---- torso
/** clothed puffer (bulk 1) and bare (sauna) torso profiles: y, half-width, half-depth, squareness */
const TORSO_C: [number, number, number, number][] = [
  [-0.17, 0.156, 0.116, 2.3],
  [-0.15, 0.166, 0.126, 2.4],
  [-0.1, 0.168, 0.128, 2.4],
  [-0.04, 0.163, 0.123, 2.4],
  [0.04, 0.164, 0.124, 2.4],
  [0.12, 0.169, 0.128, 2.4],
  [0.2, 0.177, 0.132, 2.5],
  [0.28, 0.185, 0.135, 2.5],
  [0.35, 0.191, 0.136, 2.6],
  [0.41, 0.195, 0.132, 2.8],
  [0.46, 0.193, 0.124, 2.7],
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
/** puffer bulge at height y (0 outside the quilted zone) */
const torsoPuff = (y: number) => (y > -0.13 && y < 0.5 ? 0.007 * quilt(y + 0.13, Q_TORSO) : 0);
/** z of the clothed jacket surface at (x, y): front (side -1) or back (side 1) */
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
/** a detail box laid on the jacket front / back surface at (x, y), tilted with the surface */
function onJacket(g: THREE.BufferGeometry, x: number, y: number, side: -1 | 1, lift: number): THREE.BufferGeometry {
  const z0 = torsoZ(y, x, side),
    z1 = torsoZ(y, x + 0.01, side);
  return g.rotateY(-Math.atan2(z1 - z0, 0.01)).translate(x, y, z0 + side * lift);
}

function torsoGeo(): THREE.BufferGeometry {
  // Puffer jacket: superellipse rings (broad squared shoulders, chest, slight waist, flared hem) with
  // quilted baffles; the bare (sauna) torso is a separate ring table stored as a vertex offset.
  const ys = torsoYs();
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
    for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 0.43) tone.setX(i, TWO); // yoke
  }
  setBare(body, loft(ringsB, 22, 0.01, 0.004));
  // stand-up collar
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
  // hood rolled up at the back of the neck
  const hood = prep(new THREE.SphereGeometry(1, 12, 7), 0xe0e0e0, INST, CLOTH)
    .scale(0.12, 0.07, 0.065)
    .translate(0, 0.565, 0.095);
  // zip: a ribbon following the front surface + pull
  const zipPos: number[] = [];
  const zipIdx: number[] = [];
  const zys = ys.filter((y) => y > -0.16 && y < 0.56);
  zys.forEach((y, i) => {
    const z = torsoZ(y, 0, -1, 0.002);
    zipPos.push(-0.008, y, z, 0.008, y, z);
    if (i) zipIdx.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
  });
  const zipG = new THREE.BufferGeometry();
  zipG.setAttribute("position", new THREE.Float32BufferAttribute(zipPos, 3));
  zipG.setIndex(zipIdx);
  zipG.computeVertexNormals();
  const zip = fixed(zipG, 0x262626, CLOTH);
  const pull = fixed(roundBox(0.016, 0.03, 0.01), 0xb8b8b8, CLOTH).translate(0, 0.49, torsoZ(0.49, 0, -1, 0.008));
  // hem band (two-tone accent) and cuffs at the bottom of the jacket
  const hemRings: Ring[] = [-0.17, -0.155, -0.14].map((y) => {
    const [w, d, p] = torsoAt(TORSO_C, y);
    return { y, w: w + 0.004, d: d + 0.004, p };
  });
  const hem = prep(loft(hemRings, 22, null, null), 0xa8a8a8, TWO, CLOTH);
  // pockets: chest + two hand pockets with zips
  const chest = onJacket(prep(roundBox(0.085, 0.075, 0.014), 0xc8c8c8, INST, FEAT.POCKETS), -0.085, 0.34, -1, 0.004);
  const chestZip = onJacket(fixed(roundBox(0.07, 0.007, 0.016), 0x262626, FEAT.POCKETS), -0.085, 0.37, -1, 0.006);
  const pocketL = onJacket(prep(roundBox(0.09, 0.08, 0.014), 0xc8c8c8, INST, FEAT.POCKETS), -0.1, 0.06, -1, 0.003);
  const pocketR = onJacket(prep(roundBox(0.09, 0.08, 0.014), 0xc8c8c8, INST, FEAT.POCKETS), 0.1, 0.06, -1, 0.003);
  const flapL = onJacket(fixed(roundBox(0.085, 0.007, 0.016), 0x262626, FEAT.POCKETS), -0.1, 0.095, -1, 0.006);
  const flapR = onJacket(fixed(roundBox(0.085, 0.007, 0.016), 0x262626, FEAT.POCKETS), 0.1, 0.095, -1, 0.006);
  // reflective strip
  const reflRings: Ring[] = [0.115, 0.145].map((y) => {
    const [w, d, p] = torsoAt(TORSO_C, y);
    return { y, w: w + 0.009, d: d + 0.009, p };
  });
  const refl = rough(fixed(loft(reflRings, 22, null, null), 0xdde4ec, FEAT.REFLECT), 0.35);
  // fur-trimmed hood ruff
  const fur = rough(
    fixed(new THREE.TorusGeometry(0.095, 0.036, 6, 14), 0xb9a88e, FEAT.FUR_TRIM)
      .rotateX(Math.PI / 2 - 0.45)
      .translate(0, 0.58, 0.03),
    1,
  );
  // backpack + shoulder straps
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
  // lift-pass holder on the left hip, on a retractable cord
  const holder = fixed(roundBox(0.06, 0.08, 0.008), 0x2a5a9a, FEAT.PASS)
    .rotateY(-0.95)
    .translate(-0.17, 0.04, -0.075);
  const card = fixed(roundBox(0.048, 0.064, 0.01), 0xe8e8e0, FEAT.PASS)
    .rotateY(-0.95)
    .translate(-0.173, 0.04, -0.078);
  const cord = fixed(roundBox(0.006, 0.08, 0.006), 0x202020, FEAT.PASS).translate(-0.17, 0.11, -0.07);
  return merge(
    body,
    collar,
    hood,
    zip,
    pull,
    hem,
    chest,
    chestZip,
    pocketL,
    pocketR,
    flapL,
    flapR,
    refl,
    fur,
    pack,
    lid,
    packPocket,
    strapL,
    strapR,
    strapFL,
    strapFR,
    holder,
    card,
    cord,
  );
}

function headGeo(): THREE.BufferGeometry {
  // Adult proportions (about 15.5 cm wide, 19.5 cm deep, 23 cm chin to crown); skin = instance colour,
  // hair / brows / beard = accent colour (the batch passes the hair colour). Features are small and
  // low-contrast: no bead eyes or blush discs.
  const skull = prep(new THREE.SphereGeometry(1, 16, 12))
    .scale(0.08, 0.1, 0.096)
    .translate(0, 0.132, 0.006);
  const jaw = prep(new THREE.SphereGeometry(1, 12, 8))
    .scale(0.064, 0.056, 0.07)
    .translate(0, 0.078, -0.018);
  const chin = prep(new THREE.SphereGeometry(0.026, 8, 6))
    .scale(1.15, 0.9, 0.9)
    .translate(0, 0.05, -0.062);
  const cheekL = prep(new THREE.SphereGeometry(0.021, 8, 6), 0xfff0ea)
    .scale(1, 0.85, 0.75)
    .translate(-0.04, 0.104, -0.06);
  const cheekR = cheekL.clone().translate(0.08, 0, 0);
  // nose: bridge + rounded tip + nostril wings, slightly warmer than the face
  const bridge = prep(new THREE.CylinderGeometry(0.008, 0.013, 0.042, 6), 0xfff0ea)
    .rotateX(-0.38)
    .translate(0, 0.118, -0.091);
  const tip = prep(new THREE.SphereGeometry(0.0125, 8, 6), 0xffe6de)
    .scale(1.1, 0.95, 1)
    .translate(0, 0.099, -0.1);
  const wingL = prep(new THREE.SphereGeometry(0.008, 6, 4), 0xf6dcd4).translate(-0.011, 0.096, -0.093);
  const wingR = wingL.clone().translate(0.022, 0, 0);
  // ears: flattened, tilted back a little
  const earL = prep(new THREE.SphereGeometry(1, 8, 6), 0xf6e2dc)
    .scale(0.011, 0.028, 0.017)
    .rotateX(0.18)
    .translate(-0.08, 0.118, 0.006);
  const earR = earL.clone().translate(0.16, 0, 0);
  // eyes: small whites + dark iris under a soft lid line (blinking collapses them)
  const eyes: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    eyes.push(
      fixed(new THREE.SphereGeometry(1, 8, 6), 0xe9e4df, 0, BLINK)
        .scale(0.0115, 0.0072, 0.006)
        .translate(sx * 0.03, 0.128, -0.0835),
    );
    eyes.push(
      fixed(new THREE.SphereGeometry(1, 7, 5), 0x2a2018, 0, BLINK)
        .scale(0.0058, 0.0062, 0.003)
        .translate(sx * 0.03, 0.128, -0.0893),
    );
    eyes.push(
      prep(new THREE.SphereGeometry(1, 8, 4, 0, Math.PI * 2, 0, Math.PI * 0.42), 0xe8d0c8)
        .scale(0.0125, 0.008, 0.0075)
        .translate(sx * 0.03, 0.1295, -0.083),
    );
  }
  const browL = prep(new THREE.CapsuleGeometry(0.0042, 0.026, 2, 5), WHITE, ACC)
    .rotateZ(Math.PI / 2 - 0.12)
    .translate(-0.031, 0.1445, -0.088);
  const browR = prep(new THREE.CapsuleGeometry(0.0042, 0.026, 2, 5), WHITE, ACC)
    .rotateZ(Math.PI / 2 + 0.12)
    .translate(0.031, 0.1445, -0.088);
  const neck = prep(new THREE.CylinderGeometry(0.05, 0.056, 0.11, 10)).translate(0, 0.01, 0.008);
  // mouths (one is enabled per character / expression): lip tones, not cartoon outlines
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
  // facial hair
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
  // hair showing under the hat (sides and back, down to the nape) + short sideburns
  const hair = shade(prep(new THREE.CylinderGeometry(0.1, 0.092, 0.11, 16, 2, true, -0.68 * Math.PI, 1.36 * Math.PI), WHITE, ACC, FEAT.HAIR), (_x, y) =>
    y < -0.02 ? 0.85 : 1,
  )
    .scale(0.86, 1, 1.04)
    .translate(0, 0.128, 0.008);
  const burnL = prep(new THREE.SphereGeometry(1, 6, 4), WHITE, ACC, FEAT.HAIR)
    .scale(0.008, 0.022, 0.012)
    .translate(-0.075, 0.13, -0.022);
  const burnR = burnL.clone().translate(0.15, 0, 0);
  // braids (two plaits) and a ponytail, swinging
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
    cheekL,
    cheekR,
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
  // knit beanie with ribbed cuff (vertical rib shading) and a pom-pom
  const dome = shade(
    prep(new THREE.SphereGeometry(0.113, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2)),
    (x, y, z) => 0.93 + 0.07 * Math.cos(Math.atan2(x, z) * 28) * (y < 0.06 ? 1 : 0.3),
  )
    .scale(0.97, 1.02, 1.03)
    .translate(0, 0.13, 0.004);
  const cuff = shade(prep(new THREE.CylinderGeometry(0.117, 0.119, 0.05, 36, 1), 0xd8d8d8, TWO), (x, _y, z) => 0.9 + 0.1 * Math.cos(Math.atan2(x, z) * 36))
    .scale(0.97, 1, 1.03)
    .translate(0, 0.135, 0.004);
  const stripe = prep(new THREE.CylinderGeometry(0.103, 0.109, 0.026, 18, 1, true), WHITE, ACC, FEAT.STRIPE)
    .scale(0.97, 1, 1.03)
    .translate(0, 0.19, 0.004);
  const pom = rough(prep(new THREE.IcosahedronGeometry(0.038, 2), WHITE, ACC, 0, WOBBLE, 0.248).translate(0, 0.25, 0.01), 1);
  // ski goggles pushed up on the forehead
  const gStrap = fixed(new THREE.CylinderGeometry(0.106, 0.11, 0.026, 18, 1, true), 0x1c1c1c, FEAT.GOGGLES_UP)
    .scale(0.97, 1, 1.03)
    .translate(0, 0.185, 0.004);
  const gFrame = fixed(roundBox(0.15, 0.052, 0.03), 0x161616, FEAT.GOGGLES_UP)
    .rotateX(-0.45)
    .translate(0, 0.188, -0.1);
  const gLens = rough(lensShade(fixed(roundBox(0.135, 0.04, 0.01), 0xc07a2a, FEAT.GOGGLES_UP)), 0.12, true)
    .rotateX(-0.45)
    .translate(0, 0.186, -0.116);
  const g = merge(dome, cuff, stripe, pom, gStrap, gFrame, gLens).translate(0, 0.04, 0); // sits above the brows
  return rough(g.scale(0.84, 1, 0.93), 0.95);
}
/** mirrored goggle lens: darker at the top, brighter band low (a fake sky reflection) */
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
  // ear pads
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
  // brand-free stickers: a star, a stripe, a dot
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
  // ushanka: fur crown, folded brim and ear flaps (rounded, with tie)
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
  // knitted wrap: a thick ring round the collar, a knot and two tails
  const ring = shade(prep(new THREE.TorusGeometry(0.074, 0.024, 8, 16)), (x, y) => 0.92 + 0.08 * Math.cos(Math.atan2(y, x) * 20))
    .rotateX(Math.PI / 2)
    .scale(1.05, 1.35, 1)
    .translate(0, 0.585, -0.005);
  const knot = prep(new THREE.SphereGeometry(0.03, 8, 6))
    .scale(1, 0.9, 0.8)
    .translate(0.04, 0.55, -0.095);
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
  const cuff = prep(new THREE.CylinderGeometry(0.058, 0.054, 0.065, 12), 0xb0b0b0, INST, CLOTH).translate(0, -FARM + 0.04, 0);
  // mitten with a thumb
  const mitt = prep(new THREE.SphereGeometry(0.05, 10, 8), WHITE, INST, FEAT.MITTEN)
    .scale(0.78, 1.3, 1.04)
    .translate(0, -FARM - 0.025, 0);
  const thumb = prep(new THREE.SphereGeometry(0.02, 7, 5), WHITE, INST, FEAT.MITTEN)
    .scale(0.9, 1.5, 0.9)
    .rotateX(-0.5)
    .translate(0.004, -FARM - 0.005, -0.045);
  // five-finger glove (= a bare hand on sauna characters)
  const palm = prep(new THREE.SphereGeometry(1, 10, 8), WHITE, INST, FEAT.GLOVE)
    .scale(0.022, 0.044, 0.042)
    .translate(0, -FARM - 0.012, 0);
  const fingers: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const l = 0.04 - Math.abs(i - 1.3) * 0.005;
    fingers.push(
      prep(new THREE.CapsuleGeometry(0.009, l, 2, 6), WHITE, INST, FEAT.GLOVE).translate(
        0,
        -FARM - 0.052 - l * 0.5 + Math.abs(i - 1.5) * 0.003,
        -0.024 + i * 0.016,
      ),
    );
  }
  const gThumb = prep(new THREE.CapsuleGeometry(0.0095, 0.03, 2, 6), WHITE, INST, FEAT.GLOVE)
    .rotateX(-0.7)
    .translate(0.006, -FARM - 0.008, -0.045);
  return rough(merge(cuff, mitt, thumb, palm, ...fingers, gThumb), 0.75);
}
/** foot / boot lofted heel -> toe: rings in the x-y plane along -z (s = distance forward of the ankle) */
function footLoft(rows: [number, number, number, number, number][]): THREE.BufferGeometry {
  // [s, half-width, half-height, centre height, squareness]
  const rings: Ring[] = rows.map(([s, w, h, cy, p]) => ({ y: s, w, d: h, cz: cy, p }));
  // built along +y then turned so +y -> -z (forward) and ring depth -> height
  return loft(rings, 14, 0.012, 0.012).rotateX(-Math.PI / 2);
}
function bootGeo(): THREE.BufferGeometry {
  // winter / ski boot: chunky lofted foot + shaft; bare = a foot and ankle (stored as the bare offset)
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
  // ski-boot buckles
  for (let i = 0; i < 3; i++)
    parts.push(
      rough(fixed(roundBox(0.1, 0.012, 0.022), 0xb8bcc2, FEAT.BUCKLES), 0.3)
        .rotateX(-0.2)
        .translate(0, 0.045 - i * 0.04, -0.072 - i * 0.012),
    );
  // laces on winter boots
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
  const deco = fixed(roundBox(0.087, 0.024, 0.3), 0xf0f0f0).translate(0, -0.117, -0.55);
  return merge(body, tip, tail, binding, deco);
}
function poleGeo(): THREE.BufferGeometry {
  const shaft = prep(new THREE.CylinderGeometry(0.009, 0.007, 1.12, 5), 0xb8bcc4).translate(0, -0.56, 0);
  const grip = prep(new THREE.CylinderGeometry(0.017, 0.015, 0.13, 6), 0x1a1a1a).translate(0, -0.02, 0);
  const basket = prep(new THREE.CylinderGeometry(0.045, 0.045, 0.01, 8), 0x222222).translate(0, -1.02, 0);
  return merge(shaft, grip, basket);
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
  return merge(deck, n1, n2, bL, bR);
}
function sledGeo(): THREE.BufferGeometry {
  // Finnish plastic "pulkka"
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
/** (bum2) cigarette along -z from the fingers: white paper, tan filter at the fingers (the glowing tip is a sprite, src/npc/smoking.ts) */
function cigGeo(): THREE.BufferGeometry {
  const paper = fixed(new THREE.CylinderGeometry(0.0055, 0.0055, 0.06, 5).rotateX(Math.PI / 2), 0xf4f2ec).translate(0, 0, -0.05);
  const filter = fixed(new THREE.CylinderGeometry(0.0058, 0.0058, 0.022, 5).rotateX(Math.PI / 2), 0xd09a52).translate(0, 0, -0.009);
  return merge(paper, filter);
}
function cupGeo(): THREE.BufferGeometry {
  // beer glass, or a can (accent-coloured, brand-free)
  const glass = fixed(new THREE.CylinderGeometry(0.036, 0.03, 0.12, 8), 0xe0a020, FEAT.GLASS).translate(0, 0.0, 0);
  const foam = fixed(new THREE.CylinderGeometry(0.037, 0.036, 0.025, 8), 0xfff8e8, FEAT.GLASS).translate(0, 0.07, 0);
  const can = prep(new THREE.CylinderGeometry(0.031, 0.031, 0.115, 8), WHITE, ACC, FEAT.CAN).translate(0, 0.0, 0);
  const lid = fixed(new THREE.CylinderGeometry(0.028, 0.031, 0.012, 8), 0xc8ccd2, FEAT.CAN).translate(0, 0.063, 0);
  const band = fixed(new THREE.CylinderGeometry(0.0315, 0.0315, 0.025, 8, 1, true), 0xf4f4f4, FEAT.CAN).translate(0, -0.01, 0);
  return merge(glass, foam, can, lid, band);
}

// ---- things held in a hand while handing them over / eating / drinking (src/hands). Origin at the grip, top up (+y).
/** glass bottle (tinted per kind by the instance colour) with a plain paper label */
function bottleGeo(): THREE.BufferGeometry {
  const body = prep(new THREE.CylinderGeometry(0.03, 0.03, 0.15, 8)).translate(0, 0.0, 0);
  const shoulder = prep(new THREE.CylinderGeometry(0.012, 0.03, 0.04, 8)).translate(0, 0.095, 0);
  const neck = prep(new THREE.CylinderGeometry(0.012, 0.012, 0.06, 6)).translate(0, 0.145, 0);
  const label = fixed(new THREE.CylinderGeometry(0.0305, 0.0305, 0.055, 8, 1, true), 0xe8e0c8).translate(0, -0.005, 0);
  return merge(body, shoulder, neck, label);
}
/** shot glass: the drink (instance colour) in a short clear glass */
function shotGeo(): THREE.BufferGeometry {
  const drink = prep(new THREE.CylinderGeometry(0.019, 0.016, 0.035, 8)).translate(0, -0.005, 0);
  const rim = fixed(new THREE.CylinderGeometry(0.021, 0.02, 0.022, 8, 1, true), 0xdfe8ee, FEAT.GLASS).translate(0, 0.022, 0);
  const foot = fixed(new THREE.CylinderGeometry(0.018, 0.018, 0.01, 8), 0xdfe8ee).translate(0, -0.027, 0);
  return merge(drink, rim, foot);
}
/** mug / thermos cup (instance colour) with a handle and a dark drink surface */
function mugGeo(): THREE.BufferGeometry {
  const cup = prep(new THREE.CylinderGeometry(0.038, 0.034, 0.09, 10)).translate(0, 0, 0);
  const top = fixed(new THREE.CylinderGeometry(0.033, 0.033, 0.004, 10), 0x3a2418).translate(0, 0.044, 0);
  const handle = prep(new THREE.TorusGeometry(0.022, 0.007, 4, 8, Math.PI))
    .rotateZ(-Math.PI / 2)
    .translate(0.038, 0, 0);
  return merge(cup, top, handle);
}
/** something to eat: a soft rounded lump, shaped (bun, sausage, a forkful) by the per-kind scale */
function foodGeo(): THREE.BufferGeometry {
  return prep(new THREE.SphereGeometry(0.05, 8, 6));
}
/** a small box (pack, note, card, gift, a lump of coal), sized by the per-kind scale */
function smallGeo(): THREE.BufferGeometry {
  return prep(new THREE.BoxGeometry(1, 1, 1));
}
/** a hand-held firework: red tube and pointed nose on a short launch stick */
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
  // ski-patrol rescue sled ("akja"), orange-red with a dark rim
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
  // (flags) subdivided along the fly so the flutter shader can wave it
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
/** cheap mid-distance body: rounded jacket torso + hanging arms (still one mesh) */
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
/** far impostor: whole figure, jacket-tinted body, darker legs */
function lowFullGeo(): THREE.BufferGeometry {
  const body = prep(new THREE.CapsuleGeometry(0.19, 0.36, 2, 6))
    .scale(1.1, 1, 0.72)
    .translate(0, 1.3, 0);
  const legL = prep(new THREE.CapsuleGeometry(0.085, 0.76, 1, 5), 0x404040).translate(-0.09, 0.48, 0);
  const legR = prep(new THREE.CapsuleGeometry(0.085, 0.76, 1, 5), 0x404040).translate(0.09, 0.48, 0);
  const head = prep(new THREE.SphereGeometry(0.1, 6, 5), 0x999999)
    .scale(0.85, 1.1, 1)
    .translate(0, 1.73, 0);
  return merge(body, legL, legR, head);
}

/** puffer sleeve (accent colour on two-tone jackets) over a bare upper arm; optional reflective band */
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
  return rough(merge(arm, band), 0.55);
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
  return rough(merge(arm, cuff), 0.55);
}
const thighR = (t: number) => 0.104 - 0.026 * t;
/** ski pants: side stripes (accent) and cargo pockets; a bare thigh under the sauna towel */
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
  // knee seam
  parts.push(prep(new THREE.CylinderGeometry(0.078, 0.078, 0.01, 12, 1, true), 0x9a9a9a, INST, CLOTH).translate(0, -THIGH + 0.03, 0));
  return rough(merge(...parts), 0.8);
}
/** lower leg: pants flaring over the boot; gaiters (accent); a bare calf and ankle */
function shinGeo(): THREE.BufferGeometry {
  const rc = (t: number) =>
    (t < 0.3 ? 0.076 + 0.004 * Math.sin((t / 0.3) * (Math.PI / 2)) : 0.08 - 0.008 * ((t - 0.3) / 0.5)) + (t > 0.8 ? ((t - 0.8) / 0.2) * 0.014 : 0);
  const rb = (t: number) => (t < 0.35 ? 0.05 + 0.009 * (t / 0.35) : 0.059 - 0.025 * ((t - 0.35) / 0.65));
  const leg = clothLimb(SHIN + 0.02, rc, rb, 0.05, 0.02, 10, INST, (y) => (y < -SHIN + 0.0 ? 0.75 : 1));
  const gaiter = prep(new THREE.CylinderGeometry(0.086, 0.092, 0.16, 12), WHITE, ACC, FEAT.GAITER).translate(0, -SHIN + 0.06, 0);
  const strap = fixed(new THREE.CylinderGeometry(0.094, 0.094, 0.012, 12, 1, true), 0x1a1a1a, FEAT.GAITER).translate(0, -SHIN + 0.01, 0);
  return rough(merge(leg, gaiter, strap), 0.8);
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
    cigGeo(), // (bum2)
    bottleGeo(),
    shotGeo(),
    mugGeo(),
    foodGeo(),
    smallGeo(),
    rocketGeo(),
  ];
  // part default roughness for whatever wasn't set (props: painted / plastic)
  for (const g of GEOS) rough(g, 0.6).computeBoundingSphere();
  return GEOS;
}

/** seconds, shared by every crowd material (blinking, sway) */
const NPC_TIME = { value: 0 };

/**
 * Lambert material with a "night glow" term so characters stay readable in the polar night, plus the
 * per-vertex detail system: colour source (instance / fixed / accent / accent-if-two-tone), optional
 * features collapsed per instance (iParams.x bitmask), blinking eyes and swinging scarf tails / pom-poms.
 */
export function crowdMaterial(glow: { value: number }): THREE.MeshStandardMaterial {
  // PBR with per-vertex roughness (nylon shells a little glossy, knit / fur matte, goggle lenses shiny)
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 });
  m.defines = { ...(m.defines ?? {}), STYLE_RIM: "" }; // (style) rim light against the sky (render/style.ts)
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNpcGlow = glow;
    sh.uniforms.uNpcTime = NPC_TIME;
    sh.uniforms.uFlagTime = flagUniforms.uFlagTime;
    sh.uniforms.uFlagWind = flagUniforms.uFlagWind;
    sh.uniforms.uFlagGusty = flagUniforms.uFlagGusty; // (flagfix)
    sh.uniforms.uFlagPh = CARRIED_PHASE; // (flagfix) integrated wave phase
    sh.vertexShader = sh.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
attribute vec4 npcTone;
attribute vec3 instanceColor2;
attribute vec4 iParams;
attribute vec4 npcBare;
attribute vec3 npcBareN;
attribute float npcMat;
varying float vNpcRough;
varying vec3 vNpcP;
uniform float uNpcTime;
float npcBit(float m, float b) { return mod(floor(m / exp2(b) + 0.001), 2.0); }
uniform vec2 uFlagPh; // (flagfix)
${FLAG_GLSL}`,
      )
      // (flags) carried flag cloth: hand frame has the pole along -y (raised arm), the cloth along +z
      .replace(
        "#include <beginnormal_vertex>",
        `vec3 objectNormal = vec3(normal);
if (iParams.w > 0.5 && dot(npcBareN, npcBareN) > 0.25) objectNormal = npcBareN; // smooth skin, not quilting
vec3 npcFlagP = vec3(position);
#ifdef USE_INSTANCING
if (npcTone.z > 3.5) {
  mat3 fm = mat3(modelMatrix) * mat3(instanceMatrix);
  // (flagfix) iParams.z = the wind the carrier feels (weather wind minus walking velocity, render/flagSim.ts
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
if (iParams.w > 0.5) vColor.rgb *= npcBare.w;
vNpcRough = npcMat;
vNpcP = position;
{
  vec3 ic = instanceColor.rgb;
  float src = npcTone.x;
  if (src > 0.5 && src < 1.5) ic = vec3(1.0);
  else if (src > 1.5 && src < 2.5) ic = instanceColor2;
  else if (src > 2.5 && npcBit(iParams.x, 0.0) > 0.5) ic = instanceColor2;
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
if (iParams.w > 0.5) transformed += npcBare.xyz;
{
  float fid = npcTone.y;
  if (fid > 30.5) { if (iParams.w > 0.5) transformed = vec3(0.0); }
  else if (fid > 0.5 && npcBit(iParams.x, fid) < 0.5) transformed = vec3(0.0);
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
  m.customProgramCacheKey = () => "npc-crowd-4-pbr";
  return m;
}

// ------------------------------------------------------------------ contact shadows
/**
 * Soft contact shadow under each character: one instanced disc per batch (one extra draw call). The disc
 * is pulled ~10 cm toward the camera so it isn't swallowed by bumpy snow / slopes; opacity is packed into
 * the instance matrix's (unused) y scale.
 */
let BLOB_GEO: THREE.BufferGeometry | null = null;
function blobMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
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
}

// ------------------------------------------------------------------ batch
const _e = new THREE.Euler();
const _t = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _v = new THREE.Vector3(); // (xc)
const _v2 = new THREE.Vector3(); // (xc)
/** (xc) XC pole length vs the downhill pole (1.12 m -> ~1.5 m) */
const XC_POLE = 1.33;
const R0 = new THREE.Matrix4();
const CM = new THREE.Matrix4();
const R1 = new THREE.Matrix4();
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
const Ym = new THREE.Matrix4();
/** (coat) hatless: the beanie squashed onto the skull as hair (scale y, drop a bit, slightly smaller) */
const _hairM = new THREE.Matrix4().makeScale(1.0, 0.78, 1.0).setPosition(0, 0.012, 0.004);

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

/** How each held thing (src/hands/proto.ts VESSEL code) is drawn: part, colour, scale of the part. */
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
  held(PART.Cup, 0xffffff), // glass
  held(PART.Cup, 0xffffff), // can
  held(PART.Bottle, 0x5a3010), // beer bottle, brown
  held(PART.Bottle, 0x1f4a2a, 1.25, 1.3, 1.25), // sparkling, big and green
  held(PART.Shot, 0xd8d4c8), // shot
  held(PART.Mug, 0xe8e2d6), // mug
  held(PART.Bottle, 0x9aa3ab, 1.25, 1.05, 1.25), // thermos / flask, brushed steel
  held(PART.Food, 0xd08a40, 1.5, 0.85, 1.2), // bun / pastry
  held(PART.Food, 0xb0532e, 2.0, 0.5, 0.5), // makkara
  held(PART.Food, 0xd9b26a, 0.7, 0.55, 0.7), // a forkful / bite of a meal
  held(PART.Cig, 0xffffff), // cigarette
  held(PART.Small, 0xf2f2f0, 0.055, 0.085, 0.022), // cigarette pack
  held(PART.Small, 0x6f9a6a, 0.075, 0.04, 0.004), // banknote
  held(PART.Small, 0xb8282c, 0.09, 0.08, 0.09), // wrapped gift
  held(PART.Small, 0x3d7fd0, 0.086, 0.055, 0.004), // card (lift pass, rental slip)
  held(PART.Small, 0x1c1c1e, 0.05, 0.045, 0.05), // lump of coal
  held(PART.Rocket, 0xb8282c), // firework rocket
];

export class CharacterBatch {
  readonly group = new THREE.Group();
  readonly glow = { value: 0 };
  private meshes: THREE.InstancedMesh[] = [];
  private col2: THREE.InstancedBufferAttribute[] = [];
  private params: THREE.InstancedBufferAttribute[] = [];
  private counts = new Int32Array(PART_COUNT);
  // per-character detail state for put()
  private c2: THREE.Color = WHITE;
  private bits = 0;
  private seed = 0;
  private sway = 0.5;
  private bare = 0;
  private caps: number[] = [];
  /** contact shadows (see blobMaterial) */
  private blobs: THREE.InstancedMesh;
  private nBlob = 0;
  /** characters drawn in the last frame */
  drawn = 0;
  /**
   * (tracks) optional: metres to sink a standing character into the snow at (x, y, z) (src/fx/snowDepth.ts).
   * Seated characters (both thighs forward) are never sunk. null = off (interiors, venue windows).
   */
  sinkAt: ((x: number, y: number, z: number) => number) | null = null;

  constructor(
    readonly capacity: number,
    name = "characters",
  ) {
    this.group.name = name;
    const geos = geometries();
    const mat = crowdMaterial(this.glow);
    for (let p = 0; p < PART_COUNT; p++) {
      const cap = Math.max(8, Math.ceil(capacity * PER_CHAR[p]));
      // own copy of the (small) geometry so the per-instance detail attributes fit this batch's capacity
      const geo = geos[p].clone();
      const c2 = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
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
      im.name = name + "-" + p;
      this.meshes.push(im);
      this.caps.push(cap);
      this.group.add(im);
    }
    BLOB_GEO ??= new THREE.CircleGeometry(1, 18).rotateX(-Math.PI / 2);
    this.blobs = new THREE.InstancedMesh(BLOB_GEO, blobMaterial(), Math.max(8, capacity));
    this.blobs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.blobs.frustumCulled = false;
    this.blobs.count = 0;
    this.blobs.renderOrder = -1; // before other transparent things (snow, smoke)
    this.blobs.name = name + "-shadows";
    this.blobs.userData.noShadow = true;
    this.group.add(this.blobs);
  }

  /** contact shadow under a standing / walking / lying character (not seated or airborne) */
  private blob(x: number, y: number, z: number, yaw: number, pose: Pose, sc: number): void {
    if (this.nBlob >= this.blobs.instanceMatrix.count) return;
    if (pose.hipL + pose.hipR > 2.2) return;
    const a = Math.min(1, 1.15 - Math.max(0, pose.rootY) * 1.3);
    if (a < 0.05) return;
    // centre under the pelvis (lying characters spread the shadow along the body)
    const px = Pm.elements[12],
      pz = Pm.elements[14];
    const d = Math.hypot(px - x, pz - z);
    const r = 0.42 * sc + 0.45 * Math.min(1.2, d);
    const len = pose.skis === 1 ? 1.9 : 1.0;
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    const e = _t.elements;
    // column-major: x axis, y axis (|y| = opacity), z axis, translation
    e[0] = c * r;
    e[1] = 0;
    e[2] = -s * r;
    e[3] = 0;
    e[4] = 0;
    e[5] = a;
    e[6] = 0;
    e[7] = 0;
    e[8] = s * r * len;
    e[9] = 0;
    e[10] = c * r * len;
    e[11] = 0;
    e[12] = d > 0.05 ? (x + px) * 0.5 + (px - x) * 0.3 : x;
    e[13] = y + 0.02;
    e[14] = d > 0.05 ? (z + pz) * 0.5 + (pz - z) * 0.3 : z;
    e[15] = 1;
    _t.toArray(this.blobs.instanceMatrix.array as Float32Array, this.nBlob * 16);
    this.nBlob++;
  }

  begin(): void {
    NPC_TIME.value = performance.now() / 1000;
    updateFlagUniforms();
    this.counts.fill(0);
    this.drawn = 0;
    this.nBlob = 0;
    const t = this.prevXZ;
    this.prevXZ = this.curXZ;
    this.curXZ = t;
    t.length = 0;
  }

  /** where characters were drawn this frame and the last (x, z pairs): "is someone really standing there?" */
  private curXZ: number[] = [];
  private prevXZ: number[] = [];
  drawnNear(x: number, z: number, r: number): boolean {
    const r2 = r * r;
    for (const a of [this.curXZ, this.prevXZ]) for (let i = 0; i < a.length; i += 2) if ((a[i] - x) ** 2 + (a[i + 1] - z) ** 2 < r2) return true;
    return false;
  }

  private put(part: number, m: THREE.Matrix4, c: THREE.Color, c2: THREE.Color = this.c2): void {
    const i = this.counts[part];
    if (i >= this.caps[part]) return;
    this.counts[part] = i + 1;
    const im = this.meshes[part];
    m.toArray(im.instanceMatrix.array as Float32Array, i * 16);
    const a = im.instanceColor!.array as Float32Array;
    a[i * 3] = c.r;
    a[i * 3 + 1] = c.g;
    a[i * 3 + 2] = c.b;
    const b = this.col2[part].array as Float32Array;
    b[i * 3] = c2.r;
    b[i * 3 + 1] = c2.g;
    b[i * 3 + 2] = c2.b;
    const q = this.params[part].array as Float32Array;
    q[i * 4] = this.bits;
    q[i * 4 + 1] = this.seed;
    q[i * 4 + 2] = this.sway;
    q[i * 4 + 3] = this.bare;
  }
  /** limb with the character's build applied (thickness only) */
  private putLimb(part: number, m: THREE.Matrix4, c: THREE.Color, k: number): void {
    if (k === 1) return this.put(part, m, c);
    Ym.copy(m).scale(_s.set(k, 1, k));
    this.put(part, Ym, c);
  }

  /** Draw one character. lod 0 = full jointed body, 1 = low-poly blocks (mid range), 2 = single far figure. */
  add(x: number, y: number, z: number, yaw: number, pose: Pose, look: Look, lod = 0, head?: THREE.Vector3): void {
    if (this.drawn >= this.capacity) return;
    if (skiless.has(look)) {
      pose.skis = 0;
      pose.board = false;
      pose.boardCarry = false;
      pose.poles = false;
    }
    this.drawn++;
    const ground = y; // contact shadow stays on the snow surface
    if (this.sinkAt && pose.hipL + pose.hipR < 2.2) y -= this.sinkAt(x, y, z); // (tracks) boots in the powder
    this.curXZ.push(x, z);
    const sc = look.scale;
    // per-character detail: features, expression, accent colour, blink / sway phase
    let bits = (look.feat ?? DEFAULT_FEAT) & ~MOUTHS;
    bits |= pose.expr === 1 ? FEAT.MOUTH_O : pose.expr === 2 ? FEAT.SMILE : (look.mouth ?? FEAT.SMILE);
    if (!(bits & FEAT.CAN)) bits |= FEAT.GLASS;
    if (!(bits & FEAT.MITTEN)) bits |= FEAT.GLOVE;
    this.bits = bits;
    this.seed = look.seed ?? 0.37;
    this.sway = Math.min(1, Math.abs(pose.hipL - pose.hipR) * 0.8 + Math.abs(pose.rootRoll) + 0.15);
    this.c2 = look.accent ?? look.jacket;
    this.bare = look.bare ? 1 : 0;
    const stoop = look.stoop ?? 0;
    const lk = look.limb ?? 1;
    // root frames: R0 without body lean (props lying on the snow), R with lean
    _e.set(0, yaw, 0, "YXZ");
    R0.makeRotationFromEuler(_e);
    R0.scale(_s.set(sc, sc, sc));
    R0.elements[12] = x;
    R0.elements[13] = y + pose.rootY;
    R0.elements[14] = z;
    if (pose.rootYaw || pose.rootX || pose.rootZ) {
      // ragdoll (src/npc/ragdoll.ts): the body frame has its own yaw / offset; props on the snow stay put
      R0.elements[13] = y;
      _e.set(0, yaw + pose.rootYaw, 0, "YXZ");
      R1.makeRotationFromEuler(_e);
      R1.scale(_s.set(sc, sc, sc));
      R1.elements[12] = x + pose.rootX;
      R1.elements[13] = y + pose.rootY;
      R1.elements[14] = z + pose.rootZ;
      loc(R, R1, 0, 0, 0, pose.rootPitch, 0, pose.rootRoll, "XYZ");
    } else loc(R, R0, 0, 0, 0, pose.rootPitch, 0, pose.rootRoll, "XYZ");

    if (lod >= 2) {
      // far: one low-poly figure
      loc(Xm, R, 0, Math.min(0, HIP_H * 0.4 - pose.crouch * 0.6), 0, -pose.torsoPitch * 0.5, 0, 0, "XYZ");
      this.put(PART.LowFull, Xm, look.jacket);
      if (head) head.set(0, 1.87, 0).applyMatrix4(Xm);
      if (pose.akja) {
        loc(Xm, R0, 0, 0, 2.7, 0, 0, 0, "XYZ");
        this.put(PART.Akja, Xm, look.gear);
      }
      return;
    }
    if (lod === 1) {
      // mid: block body, simple head, straight legs
      loc(Pm, R, 0, HIP_H - pose.crouch, 0, 0, pose.pelvisYaw, 0, "XYZ");
      this.blob(x, ground, z, yaw, pose, sc);
      loc(Tm, Pm, 0, 0.05, 0, -pose.torsoPitch, pose.torsoYaw, pose.torsoRoll, "XZY");
      Xm.copy(Tm).scale(_s.set(look.bulk, 1, look.bulk));
      this.put(PART.LowBody, Xm, look.jacket);
      loc(Hm, Tm, 0, NECK_Y, 0, -pose.headPitch, pose.headYaw, 0, "YXZ");
      this.put(PART.LowHead, Hm, look.skin, look.hat);
      if (head) head.set(0, 0.34, 0).applyMatrix4(Hm);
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
      if (pose.board) this.put(PART.Board, R, look.gear);
      else if (pose.boardCarry) {
        loc(Xm, R, 0.2, 0.9, 0.05, 0, 0, 1.25, "XYZ");
        this.put(PART.Board, Xm, look.gear);
      }
      return;
    }

    // pelvis + torso + head
    loc(Pm, R, 0, HIP_H - pose.crouch, 0, 0, pose.pelvisYaw, 0, "XYZ");
    this.blob(x, ground, z, yaw, pose, sc);
    this.put(PART.Pelvis, Pm, look.pants);
    loc(Tm, Pm, 0, 0.05, 0, -(pose.torsoPitch + stoop), pose.torsoYaw, pose.torsoRoll, "XZY");
    Xm.copy(Tm).scale(_s.set(look.bulk, 1, look.bulk));
    const knit = look.knit && !look.bare ? 1 : 0; // (coat) fitted torso / sleeves
    if (knit) this.bare = 1;
    this.put(PART.Torso, Xm, look.jacket);
    if (knit) this.bare = 0;
    if (!look.bare && !knit) this.put(PART.Scarf, Tm, look.scarf); // (coat) !knit: the scarf goes in the sleeve too
    if (pose.badge) this.put(PART.Badge, Xm, WHITE);
    loc(Hm, Tm, 0, NECK_Y, 0, -(pose.headPitch - stoop * 0.8), pose.headYaw, 0, "YXZ");
    this.put(PART.Head, Hm, look.skin, look.hair ?? DEFAULT_HAIR);
    if (head) head.set(0, 0.34, 0).applyMatrix4(Hm);
    if (!look.hatless || look.bare) this.put(look.hatType === 0 ? PART.Beanie : look.hatType === 1 ? PART.Helmet : PART.Fur, Hm, look.hat);
    else if ((look.feat ?? DEFAULT_FEAT) & FEAT.HAIR) {
      // (coat) hat in the sleeve: the beanie shape, flattened and in the hair colour = hair on top (+ a little bun)
      const hc = look.hair ?? DEFAULT_HAIR;
      Ym.copy(Hm).multiply(_hairM);
      this.put(PART.Beanie, Ym, hc, hc);
    }

    // arms
    {
      for (let s = -1; s <= 1; s += 2) {
        const L = s < 0;
        loc(
          Sm,
          Tm,
          s * SHOULDER_X * look.bulk,
          0.48,
          0,
          L ? pose.shL : pose.shR,
          s * (L ? pose.twistL : pose.twistR),
          s * (L ? pose.armOutL : pose.armOutR),
          "ZXY",
        );
        if (knit) this.bare = 1; // (coat)
        this.putLimb(PART.UArm, Sm, look.jacket, lk);
        const elbow = L ? pose.elbowL : pose.elbowR;
        loc(Em, Sm, 0, -UARM, 0, elbow, 0, 0, "XYZ");
        this.putLimb(PART.FArm, Em, look.jacket, lk);
        if (knit) this.bare = 0;
        this.put(PART.Glove, Em, look.glove);
        if (pose.poles) {
          loc(Xm, Em, 0, -FARM - 0.02, 0, L ? pose.poleL : pose.poleR, 0, 0, "XYZ");
          if (pose.xc) Xm.scale(_s.set(1, XC_POLE, 1)); // (xc) poles up to the armpits
          this.put(PART.Pole, Xm, look.gear);
        }
        if (!L && pose.shovel) {
          loc(Xm, Em, 0, -FARM - 0.02, 0, pose.poleR, 0, 0, "XYZ");
          this.put(PART.Shovel, Xm, look.gear);
        }
        if (!L && pose.phone) {
          loc(Xm, Em, 0, -FARM - 0.04, -0.03, 0, 0, 0, "XYZ");
          this.put(PART.Phone, Xm, WHITE);
        }
        if (!L && pose.flag) {
          loc(Xm, Em, 0, -FARM - 0.02, 0, 0, 0, 0, "XYZ");
          const sw = this.sway; // (flagfix) the flag part's iParams.z carries its wind instead (render/flagSim.ts)
          this.sway = carriedFlag(this.group, Xm, x, y, z, this.seed, look.gear);
          this.put(PART.Flag, Xm, look.gear);
          this.sway = sw;
        }
        if (L && (pose as SmokePose).cig) {
          // (bum2) between the fingers of the left hand; the tip / mouth go to the smoke renderer
          loc(Xm, Em, 0, -FARM - 0.03, -0.015, 0, 0, 0, "XYZ");
          this.put(PART.Cig, Xm, WHITE);
          _cigTip.set(0, 0, -0.08).applyMatrix4(Xm);
          _cigMouth.set(0, 0.1, -0.12).applyMatrix4(Hm);
          pushCigTip(_cigTip.x, _cigTip.y, _cigTip.z, (pose as SmokePose).cig!, _cigMouth.x, _cigMouth.y, _cigMouth.z, (pose as SmokePose).cigPuff ?? 0);
        }
        if (!L && pose.cup) {
          loc(Xm, Em, 0, -FARM - 0.03, -0.04, pose.torsoPitch - pose.shR - elbow, 0, 0, "XYZ");
          this.put(PART.Cup, Xm, WHITE);
        }
        const hp = pose as HandPose;
        if (hp.held && !!hp.heldL === L) this.held(hp.held, pose.torsoPitch - (L ? pose.shL : pose.shR) - elbow + (hp.heldTilt ?? 0));
      }
    }

    // legs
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
        loc(Am, Km, 0, -SHIN, 0, -(hip - knee) + pose.footPitch + (L ? pose.footL : pose.footR), L ? pose.skiYawL : pose.skiYawR, -s * out, "ZYX");
        this.put(PART.Boot, Am, look.boot);
        if (pose.skis === 1 && pose.xc)
          this.xcSki(Am, R, L ? pose.skiYawL : pose.skiYawR, pose.footPitch + (L ? pose.xcSkiL : pose.xcSkiR), look.gear); // (xc)
        else if (pose.skis === 1) this.put(PART.Ski, Am, look.gear);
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
    } else if (pose.boardCarry) {
      loc(Xm, Tm, 0.15 * look.bulk, 0.57, 0.04, 0.08, 0.05, 1.25, "XYZ");
      this.put(PART.Board, Xm, look.gear);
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

  /**
   * A thing in the hand (HandPose.held, src/hands/proto.ts VESSEL), from the forearm frame Em: kept upright like the
   * cup (pitch = the arm's pitch undone, plus the tilt towards the mouth).
   */
  private held(code: number, pitch: number): void {
    const h = HELD[code];
    if (!h) return;
    loc(Xm, Em, 0, -FARM - 0.03, -0.04, pitch, 0, 0, "XYZ");
    if (h.sx !== 1 || h.sy !== 1 || h.sz !== 1) Xm.scale(_s.set(h.sx, h.sy, h.sz));
    if (h.part === PART.Cup) {
      // the cup part carries both a glass and a can: a glass is whichever the look carries (as its usual cup), a
      // can is always the can
      const b0 = this.bits;
      if (code === HELD_CAN) this.bits = (b0 & ~FEAT.GLASS) | FEAT.CAN;
      this.put(PART.Cup, Xm, WHITE);
      this.bits = b0;
      return;
    }
    this.put(h.part, Xm, h.col);
  }

  /** (xc) A cross-country ski: long and narrow, hinged at the boot toe and kept level with the body frame (the heel
   *  lifts off it in a kick), pitched only by `pitch` (slope + tip lift). boot = boot frame, root = body frame. */
  private xcSki(boot: THREE.Matrix4, root: THREE.Matrix4, yaw: number, pitch: number, c: THREE.Color): void {
    _v.set(0, -0.1, -0.16).applyMatrix4(boot); // toe of the boot sole (the binding pivot)
    loc(Ym, root, 0, 0, 0, pitch, yaw, 0, "YXZ");
    Ym.elements[12] = Ym.elements[13] = Ym.elements[14] = 0;
    Ym.scale(_s.set(0.62, 1, 1.27));
    _v2.set(0, -0.1, -0.16 / 1.27).applyMatrix4(Ym); // the same point on the scaled ski (binding a bit behind the middle)
    Ym.elements[12] = _v.x - _v2.x;
    Ym.elements[13] = _v.y - _v2.y;
    Ym.elements[14] = _v.z - _v2.z;
    this.put(PART.Ski, Ym, c);
  }

  /** A fixed outdoor bar counter (world position / facing), independent of whoever stands behind it. */
  addCounter(x: number, y: number, z: number, yaw: number): void {
    _e.set(0, yaw, 0, "YXZ");
    CM.makeRotationFromEuler(_e);
    CM.elements[12] = x;
    CM.elements[13] = y;
    CM.elements[14] = z;
    this.put(PART.Counter, CM, WHITE);
  }

  end(): void {
    const b = this.blobs;
    b.count = this.nBlob;
    b.visible = this.nBlob > 0;
    if (this.nBlob > 0) {
      b.instanceMatrix.clearUpdateRanges();
      b.instanceMatrix.addUpdateRange(0, this.nBlob * 16);
      b.instanceMatrix.needsUpdate = true;
    }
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
        for (const at of [this.col2[p], this.params[p]]) {
          at.clearUpdateRanges();
          at.addUpdateRange(0, n * at.itemSize);
          at.needsUpdate = true;
        }
      }
    }
  }
}
