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
} as const;
const PART_COUNT = 28;
/** Instances per character for each part (limbs come in pairs). Props are rare: fraction of capacity. */
const PER_CHAR = [1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 0.3, 0.2, 0.4, 0.1, 0.05, 0.05, 0.1, 0.05, 0.05, 1, 1, 2, 1];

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
}

export function newPose(): Pose {
  return {
    rootPitch: 0, rootRoll: 0, rootY: 0, rootYaw: 0, rootX: 0, rootZ: 0, crouch: 0, pelvisYaw: 0,
    torsoPitch: 0, torsoRoll: 0, torsoYaw: 0, headPitch: 0, headYaw: 0,
    hipL: 0, hipR: 0, legOutL: 0.03, legOutR: 0.03, kneeL: 0.05, kneeR: 0.05, footPitch: 0,
    shL: 0, shR: 0, armOutL: 0.12, armOutR: 0.12, elbowL: 0.15, elbowR: 0.15, twistL: 0, twistR: 0,
    poleL: -1.2, poleR: -1.2, skiYawL: 0, skiYawR: 0,
    skis: 0, poles: false, board: false, sled: false, cup: false,
    badge: false, akja: false, shovel: false, phone: false, flag: false, counter: false, expr: 0,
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
const INST = 0, FIXED = 1, ACC = 2, TWO = 3;
/** pseudo feature index: clothing detail, hidden on bare (sauna) characters (iParams.w) */
const CLOTH = 31;
/** vertex animation: 1 = eye blink, 2 = sway (scarf tail, braids, ponytail), 3 = pom-pom wobble */
const BLINK = 1, SWAY = 2, WOBBLE = 3;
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
/** Capsule along -y from 0 to -len. */
function limb(r: number, len: number, rTop = r, seg = 10, src = INST): THREE.BufferGeometry {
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
  return prep(new THREE.LatheGeometry(pts, seg), WHITE, src);
}

function torsoGeo(): THREE.BufferGeometry {
  // Puffy jacket: a lathe profile with quilted bulges, flattened front-to-back. Quilt seams are
  // darker vertex rings; the shoulder yoke takes the accent colour on two-tone jackets.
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
      if (y > -0.06 && y < 0.5) r += 0.01 * Math.abs(Math.sin(((y + 0.06) / 0.095) * Math.PI)); // quilting
      pts.push(new THREE.Vector2(r, y));
    }
  }
  pts.push(new THREE.Vector2(prof[prof.length - 1][0], prof[prof.length - 1][1]));
  const body = prep(new THREE.LatheGeometry(pts, 16));
  body.scale(1.12, 1, 0.74);
  {
    const pos = body.getAttribute("position");
    const col = body.getAttribute("color") as THREE.BufferAttribute;
    const tone = body.getAttribute("npcTone") as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      let c = 1;
      if (y > -0.06 && y < 0.5 && Math.abs(Math.sin(((y + 0.06) / 0.095) * Math.PI)) < 0.3) c = 0.8; // seam
      if (y > 0.405) tone.setX(i, TWO); // yoke
      col.setXYZ(i, c, c, c);
    }
  }
  // hood rolled up at the back of the neck
  const hood = prep(new THREE.SphereGeometry(1, 10, 6), 0xe8e8e8, INST, CLOTH).scale(0.12, 0.075, 0.07).translate(0, 0.55, 0.1);
  // zip + pull
  const zip = fixed(roundBox(0.016, 0.56, 0.02), 0x2e2e2e, CLOTH).translate(0, 0.25, -0.143);
  const pull = fixed(roundBox(0.02, 0.035, 0.012), 0xc8c8c8, CLOTH).translate(0, 0.47, -0.15);
  // hem band
  const hem = prep(new THREE.CylinderGeometry(0.168, 0.168, 0.04, 14, 1, true), 0xb0b0b0, TWO, CLOTH).scale(1.12, 1, 0.74).translate(0, -0.1, 0);
  // pockets: chest + two hand pockets with zips
  const chest = prep(roundBox(0.085, 0.075, 0.02), 0xcccccc, INST, FEAT.POCKETS).translate(-0.085, 0.36, -0.134);
  const chestZip = fixed(roundBox(0.07, 0.008, 0.024), 0x2e2e2e, FEAT.POCKETS).translate(-0.085, 0.39, -0.134);
  const pocketL = prep(roundBox(0.09, 0.075, 0.02), 0xcccccc, INST, FEAT.POCKETS).rotateY(0.35).translate(-0.105, 0.08, -0.112);
  const pocketR = prep(roundBox(0.09, 0.075, 0.02), 0xcccccc, INST, FEAT.POCKETS).rotateY(-0.35).translate(0.105, 0.08, -0.112);
  const flapL = fixed(roundBox(0.085, 0.008, 0.024), 0x2e2e2e, FEAT.POCKETS).rotateY(0.35).translate(-0.105, 0.115, -0.112);
  const flapR = fixed(roundBox(0.085, 0.008, 0.024), 0x2e2e2e, FEAT.POCKETS).rotateY(-0.35).translate(0.105, 0.115, -0.112);
  // reflective strip
  const refl = fixed(new THREE.CylinderGeometry(0.176, 0.176, 0.03, 14, 1, true), 0xe8eef6, FEAT.REFLECT).scale(1.13, 1, 0.76).translate(0, 0.13, 0);
  // fur-trimmed hood ruff
  const fur = fixed(new THREE.TorusGeometry(0.1, 0.034, 5, 12), 0xc9b9a0, FEAT.FUR_TRIM).rotateX(Math.PI / 2 - 0.45).translate(0, 0.575, 0.035);
  // backpack + shoulder straps
  const pack = prep(roundBox(0.26, 0.32, 0.12), WHITE, ACC, FEAT.BACKPACK).translate(0, 0.27, 0.185);
  const lid = prep(roundBox(0.265, 0.06, 0.135), 0xb0b0b0, ACC, FEAT.BACKPACK).translate(0, 0.44, 0.18);
  const packPocket = prep(roundBox(0.16, 0.12, 0.03), 0xa8a8a8, ACC, FEAT.BACKPACK).translate(0, 0.2, 0.255);
  const strapL = fixed(roundBox(0.035, 0.022, 0.3), 0x202020, FEAT.BACKPACK).rotateX(-0.2).translate(-0.085, 0.5, 0.0);
  const strapR = fixed(roundBox(0.035, 0.022, 0.3), 0x202020, FEAT.BACKPACK).rotateX(-0.2).translate(0.085, 0.5, 0.0);
  const strapFL = fixed(roundBox(0.035, 0.3, 0.02), 0x202020, FEAT.BACKPACK).rotateX(0.12).translate(-0.085, 0.33, -0.14);
  const strapFR = fixed(roundBox(0.035, 0.3, 0.02), 0x202020, FEAT.BACKPACK).rotateX(0.12).translate(0.085, 0.33, -0.14);
  // lift-pass holder on the left hip, on a retractable cord
  const holder = fixed(roundBox(0.06, 0.08, 0.008), 0x1f6fd0, FEAT.PASS).rotateY(-0.95).translate(-0.17, 0.06, -0.075);
  const card = fixed(roundBox(0.048, 0.064, 0.01), 0xf6f6f0, FEAT.PASS).rotateY(-0.95).translate(-0.173, 0.06, -0.078);
  const cord = fixed(roundBox(0.006, 0.08, 0.006), 0x202020, FEAT.PASS).translate(-0.17, 0.13, -0.07);
  return merge(body, hood, zip, pull, hem, chest, chestZip, pocketL, pocketR, flapL, flapR, refl, fur, pack, lid, packPocket, strapL, strapR, strapFL, strapFR, holder, card, cord);
}

function headGeo(): THREE.BufferGeometry {
  // skin = instance colour, hair/brows/beard = accent colour (the batch passes the hair colour)
  const skull = prep(new THREE.SphereGeometry(0.105, 13, 9)).scale(0.95, 1.12, 1).translate(0, 0.11, 0);
  const jaw = prep(new THREE.SphereGeometry(0.075, 8, 5)).scale(1, 0.7, 0.95).translate(0, 0.065, -0.02);
  const nose = prep(new THREE.SphereGeometry(0.021, 7, 5), 0xffbcb0).scale(1, 1.2, 1.15).translate(0, 0.105, -0.105);
  const earL = prep(new THREE.SphereGeometry(0.022, 6, 4), 0xf0d8d0).scale(0.5, 1, 0.8).translate(-0.099, 0.11, 0.0);
  const earR = earL.clone().translate(0.198, 0, 0);
  const eyeL = fixed(new THREE.SphereGeometry(0.0145, 7, 5), 0x111111, 0, BLINK).scale(1, 1.15, 0.8).translate(-0.036, 0.128, -0.095);
  const eyeR = fixed(new THREE.SphereGeometry(0.0145, 7, 5), 0x111111, 0, BLINK).scale(1, 1.15, 0.8).translate(0.036, 0.128, -0.095);
  const glintL = fixed(new THREE.SphereGeometry(0.004, 4, 3), 0xffffff, 0, BLINK).translate(-0.032, 0.133, -0.106);
  const glintR = fixed(new THREE.SphereGeometry(0.004, 4, 3), 0xffffff, 0, BLINK).translate(0.04, 0.133, -0.106);
  const browL = prep(roundBox(0.036, 0.009, 0.012), WHITE, ACC).rotateZ(-0.14).translate(-0.037, 0.147, -0.097);
  const browR = prep(roundBox(0.036, 0.009, 0.012), WHITE, ACC).rotateZ(0.14).translate(0.037, 0.147, -0.097);
  const neck = prep(new THREE.CylinderGeometry(0.045, 0.05, 0.08, 8)).translate(0, 0.0, 0);
  const cheekL = prep(new THREE.SphereGeometry(0.021, 6, 4), 0xff9e92).scale(1.4, 1, 0.8).translate(-0.06, 0.088, -0.08);
  const cheekR = cheekL.clone().translate(0.12, 0, 0);
  // mouths (one is enabled per character / expression)
  const smile = fixed(new THREE.TorusGeometry(0.021, 0.0055, 4, 9, Math.PI), 0x5a1616, FEAT.SMILE).rotateZ(Math.PI).translate(0, 0.09, -0.1);
  const oMouth = fixed(new THREE.SphereGeometry(0.0145, 7, 5), 0x3a0c0c, FEAT.MOUTH_O).scale(0.9, 1.25, 0.5).translate(0, 0.074, -0.1);
  const flat = fixed(roundBox(0.032, 0.006, 0.008), 0x5a1616, FEAT.FLAT).translate(0, 0.077, -0.101);
  // facial hair
  const beard = prep(new THREE.SphereGeometry(0.112, 9, 4, Math.PI * 1.08, Math.PI * 0.84, Math.PI * 0.57, Math.PI * 0.36), WHITE, ACC, FEAT.BEARD)
    .scale(0.98, 1.12, 1.04).translate(0, 0.108, 0.002);
  const tache = merge(
    prep(new THREE.SphereGeometry(0.016, 6, 4), WHITE, ACC, FEAT.MUSTACHE).scale(1.7, 0.6, 0.7).rotateZ(0.25).translate(-0.019, 0.092, -0.106),
    prep(new THREE.SphereGeometry(0.016, 6, 4), WHITE, ACC, FEAT.MUSTACHE).scale(1.7, 0.6, 0.7).rotateZ(-0.25).translate(0.019, 0.092, -0.106),
  );
  // hair showing under the hat (sides and back)
  const hair = prep(new THREE.CylinderGeometry(0.106, 0.1, 0.08, 12, 1, true, -0.62 * Math.PI, 1.24 * Math.PI), WHITE, ACC, FEAT.HAIR)
    .scale(0.97, 1, 1.02).translate(0, 0.11, 0.004);
  // braids (two plaits) and a ponytail, swinging
  const braids: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      braids.push(prep(new THREE.IcosahedronGeometry(0.021 - i * 0.002, 0), WHITE, ACC, FEAT.BRAIDS, SWAY, 0.1).scale(1, 1.2, 1).translate(sx * 0.086, 0.07 - i * 0.036, 0.035));
    }
    braids.push(fixed(new THREE.IcosahedronGeometry(0.012, 0), 0xd03050, FEAT.BRAIDS, SWAY, 0.1).translate(sx * 0.086, -0.07, 0.035));
  }
  const pony = merge(
    prep(new THREE.SphereGeometry(0.03, 7, 5), WHITE, ACC, FEAT.PONYTAIL, SWAY, 0.13).scale(0.85, 2.3, 0.85).rotateX(0.45).translate(0, 0.04, 0.12),
    fixed(new THREE.CylinderGeometry(0.018, 0.018, 0.02, 6), 0xd03050, FEAT.PONYTAIL).rotateX(0.45).translate(0, 0.115, 0.1),
  );
  return merge(skull, jaw, nose, earL, earR, eyeL, eyeR, glintL, glintR, browL, browR, neck, cheekL, cheekR, smile, oMouth, flat, beard, tache, hair, ...braids, pony);
}

function beanieGeo(): THREE.BufferGeometry {
  const dome = prep(new THREE.SphereGeometry(0.113, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2)).scale(0.97, 1.25, 1.03).translate(0, 0.13, 0.004);
  const cuff = prep(new THREE.CylinderGeometry(0.115, 0.117, 0.045, 14), 0xe0e0e0, TWO).scale(0.97, 1, 1.03).translate(0, 0.135, 0.004);
  const stripe = prep(new THREE.CylinderGeometry(0.1, 0.106, 0.026, 14, 1, true), WHITE, ACC, FEAT.STRIPE).scale(0.97, 1, 1.03).translate(0, 0.196, 0.004);
  const pom = prep(new THREE.IcosahedronGeometry(0.042, 1), WHITE, ACC, 0, WOBBLE, 0.277).translate(0, 0.28, 0.01);
  // ski goggles pushed up on the forehead
  const gStrap = fixed(new THREE.CylinderGeometry(0.104, 0.108, 0.026, 14, 1, true), 0x202020, FEAT.GOGGLES_UP).scale(0.97, 1, 1.03).translate(0, 0.19, 0.004);
  const gFrame = fixed(roundBox(0.15, 0.052, 0.03), 0x1a1a1a, FEAT.GOGGLES_UP).rotateX(-0.45).translate(0, 0.192, -0.098);
  const gLens = fixed(roundBox(0.135, 0.04, 0.01), 0xe0902a, FEAT.GOGGLES_UP).rotateX(-0.45).translate(0, 0.19, -0.114);
  return merge(dome, cuff, stripe, pom, gStrap, gFrame, gLens).translate(0, 0.04, 0); // sits above the brows
}
function helmetGeo(): THREE.BufferGeometry {
  const shell = prep(new THREE.SphereGeometry(0.128, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55)).scale(0.95, 1.05, 1.08).translate(0, 0.105, 0.01);
  const vents = prep(roundBox(0.02, 0.012, 0.16), 0x9a9a9a).translate(-0.035, 0.238, 0.02);
  const vents2 = vents.clone().translate(0.07, 0, 0);
  const goggles = fixed(new THREE.CylinderGeometry(0.118, 0.118, 0.06, 12, 1, true, Math.PI * 0.62, Math.PI * 0.76), 0x1a1a1a)
    .scale(0.97, 1, 1.03)
    .translate(0, 0.115, 0.0);
  const lens = fixed(roundBox(0.15, 0.048, 0.01), 0xe0902a).translate(0, 0.115, -0.124);
  const strap = fixed(new THREE.CylinderGeometry(0.121, 0.121, 0.025, 12, 1, true), 0x222222).scale(0.97, 1, 1.03).translate(0, 0.115, 0);
  // brand-free stickers: a star, a stripe, a dot
  const st1 = fixed(roundBox(0.035, 0.035, 0.01), 0xffd400, FEAT.STICKERS).rotateZ(0.6).rotateY(-1.1).translate(0.112, 0.17, 0.02);
  const st2 = fixed(roundBox(0.05, 0.016, 0.01), 0x2ad06a, FEAT.STICKERS).rotateY(1.2).translate(-0.11, 0.175, 0.04);
  const st3 = fixed(new THREE.CylinderGeometry(0.018, 0.018, 0.01, 8), 0xff3c8a, FEAT.STICKERS).rotateX(Math.PI / 2 + 0.7).translate(0, 0.2, 0.105);
  return merge(shell, vents, vents2, goggles, lens, strap, st1, st2, st3);
}
function furGeo(): THREE.BufferGeometry {
  const crown = prep(new THREE.CylinderGeometry(0.12, 0.128, 0.12, 12)).translate(0, 0.215, 0);
  const brim = prep(new THREE.TorusGeometry(0.12, 0.03, 5, 12)).rotateX(Math.PI / 2).translate(0, 0.168, 0);
  const flapL = prep(roundBox(0.035, 0.11, 0.1)).translate(-0.115, 0.1, 0.0);
  const flapR = flapL.clone().translate(0.23, 0, 0);
  const tie = fixed(new THREE.SphereGeometry(0.012, 5, 3), 0x303030).translate(0, 0.262, -0.04);
  return merge(crown, brim, flapL, flapR, tie);
}
function scarfGeo(): THREE.BufferGeometry {
  const ring = prep(new THREE.CylinderGeometry(0.07, 0.085, 0.09, 10)).translate(0, 0.58, -0.005);
  const knot = prep(new THREE.SphereGeometry(0.03, 6, 4)).translate(0.04, 0.55, -0.1);
  // two tails, striped on two-tone scarves, swinging from the knot
  const parts: THREE.BufferGeometry[] = [ring, knot];
  for (let i = 0; i < 4; i++) {
    const src = i % 2 ? TWO : INST;
    parts.push(prep(roundBox(0.06, 0.055, 0.02), WHITE, src, 0, SWAY, 0.57).rotateZ(0.15).translate(0.05 + i * 0.008, 0.52 - i * 0.055, -0.135));
  }
  for (let i = 0; i < 3; i++) {
    const src = i % 2 ? TWO : INST;
    parts.push(prep(roundBox(0.055, 0.05, 0.02), WHITE, src, 0, SWAY, 0.57).rotateZ(-0.1).translate(0.0 - i * 0.006, 0.5 - i * 0.05, -0.122));
  }
  return merge(...parts);
}
function gloveGeo(): THREE.BufferGeometry {
  const cuff = prep(new THREE.CylinderGeometry(0.058, 0.055, 0.06, 8), 0xb8b8b8, INST, CLOTH).translate(0, -FARM + 0.04, 0);
  // mitten with a thumb
  const mitt = prep(new THREE.SphereGeometry(0.05, 8, 6), WHITE, INST, FEAT.MITTEN).scale(0.9, 1.25, 1.05).translate(0, -FARM - 0.02, 0);
  const thumb = prep(new THREE.SphereGeometry(0.022, 6, 4), WHITE, INST, FEAT.MITTEN).scale(0.9, 1.5, 0.9).rotateX(-0.5).translate(0, -FARM - 0.005, -0.045);
  // five-finger glove
  const palm = prep(roundBox(0.05, 0.07, 0.08), WHITE, INST, FEAT.GLOVE).translate(0, -FARM - 0.01, 0);
  const fingers: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    fingers.push(prep(new THREE.CylinderGeometry(0.011, 0.01, 0.06, 5), WHITE, INST, FEAT.GLOVE).translate(0, -FARM - 0.07 + Math.abs(i - 1.5) * 0.005, -0.027 + i * 0.018));
  }
  const gThumb = prep(new THREE.CylinderGeometry(0.012, 0.011, 0.05, 5), WHITE, INST, FEAT.GLOVE).rotateX(-0.7).translate(0, -FARM - 0.0, -0.05);
  return merge(cuff, mitt, thumb, palm, ...fingers, gThumb);
}
function bootGeo(): THREE.BufferGeometry {
  const shaft = prep(new THREE.CylinderGeometry(0.07, 0.075, 0.14, 8)).translate(0, 0.0, 0.005);
  const foot = prep(roundBox(0.11, 0.08, 0.26)).translate(0, -0.05, -0.05);
  const toe = prep(new THREE.SphereGeometry(0.055, 8, 5)).scale(1, 0.75, 1).translate(0, -0.05, -0.17);
  const sole = fixed(roundBox(0.115, 0.025, 0.29), 0x2a2a2a, CLOTH).translate(0, -0.093, -0.06);
  const parts = [shaft, foot, toe, sole];
  // ski-boot buckles
  for (let i = 0; i < 3; i++) parts.push(fixed(roundBox(0.1, 0.012, 0.022), 0xc8ccd2, FEAT.BUCKLES).rotateX(-0.2).translate(0, 0.045 - i * 0.04, -0.07 - i * 0.012));
  // laces on winter boots
  for (let i = 0; i < 3; i++) parts.push(fixed(roundBox(0.06, 0.008, 0.012), 0xd8d0c0, FEAT.LACES).rotateY(i % 2 ? 0.4 : -0.4).translate(0, -0.006, -0.06 - i * 0.035));
  return merge(...parts);
}
function skiGeo(): THREE.BufferGeometry {
  const body = prep(roundBox(0.085, 0.022, 1.55)).translate(0, -0.117, -0.05);
  const tip = prep(roundBox(0.08, 0.02, 0.2)).rotateX(0.45).translate(0, -0.08, -0.905);
  const tail = prep(roundBox(0.083, 0.02, 0.1)).rotateX(-0.25).translate(0, -0.1, 0.765);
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
  const n1 = prep(new THREE.CylinderGeometry(0.135, 0.135, 0.025, 12, 1, false, 0, Math.PI)).translate(0, 0.0125, 0).rotateY(0).translate(0.61, 0.04, 0);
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
  const nose = prep(new THREE.CylinderGeometry(0.22, 0.22, 0.44, 10, 1, false, 0, Math.PI / 2)).rotateZ(Math.PI / 2).translate(0, 0.2, -0.39);
  nose.scale(1, 0.6, 0.6);
  const rope = prep(new THREE.CylinderGeometry(0.008, 0.008, 1.0, 4), 0x222222).rotateX(Math.PI / 2 - 0.5).translate(0, 0.38, -0.85);
  return merge(tub, sideL, sideR, back, nose, rope);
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

function badgeGeo(): THREE.BufferGeometry {
  return merge(
    prep(roundBox(0.2, 0.06, 0.02)).translate(0, 0.33, 0.142),
    prep(roundBox(0.06, 0.2, 0.02)).translate(0, 0.33, 0.142),
  );
}
function akjaGeo(): THREE.BufferGeometry {
  // ski-patrol rescue sled ("akja"), orange-red with a dark rim
  const hull = prep(roundBox(0.62, 0.22, 2.1)).translate(0, 0.13, 0);
  const nose = prep(new THREE.CylinderGeometry(0.31, 0.31, 0.62, 8, 1, false, 0, Math.PI)).rotateZ(Math.PI / 2).scale(1, 0.7, 0.8).translate(0, 0.13, -1.05);
  const rimL = prep(roundBox(0.05, 0.05, 2.1), 0x333333).translate(-0.31, 0.25, 0);
  const rimR = rimL.clone().translate(0.62, 0, 0);
  const shaftL = prep(new THREE.CylinderGeometry(0.02, 0.02, 1.6, 4), 0x555555).rotateX(Math.PI / 2 - 0.3).translate(-0.3, 0.45, -1.8);
  const shaftR = shaftL.clone().translate(0.6, 0, 0);
  return merge(hull, nose, rimL, rimR, shaftL, shaftR);
}
function shovelGeo(): THREE.BufferGeometry {
  const shaft = prep(new THREE.CylinderGeometry(0.018, 0.018, 1.3, 5), 0x7a5a3a).translate(0, -0.45, 0);
  const blade = prep(roundBox(0.42, 0.36, 0.03)).rotateX(0.3).translate(0, -1.15, -0.04);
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
/** cheap mid-distance body: torso+arms block (jacket) */
function lowBodyGeo(): THREE.BufferGeometry {
  const t = prep(new THREE.CylinderGeometry(0.17, 0.16, 0.66, 6)).scale(1.15, 1, 0.75).translate(0, 0.28, 0);
  const arms = prep(roundBox(0.52, 0.5, 0.13)).translate(0, 0.3, 0);
  return merge(t, arms);
}
function lowHeadGeo(): THREE.BufferGeometry {
  const h = prep(new THREE.IcosahedronGeometry(0.11, 0)).scale(1, 1.1, 1).translate(0, 0.11, 0);
  const hat = prep(new THREE.CylinderGeometry(0.1, 0.115, 0.12, 6), WHITE, ACC).translate(0, 0.2, 0);
  return merge(h, hat);
}
function lowLegGeo(): THREE.BufferGeometry {
  return prep(roundBox(0.15, 0.9, 0.17)).translate(0, -0.45, 0);
}
/** far impostor: whole figure, jacket-tinted body, darker legs */
function lowFullGeo(): THREE.BufferGeometry {
  const body = prep(roundBox(0.44, 0.66, 0.28)).translate(0, 1.28, 0);
  const legs = prep(roundBox(0.34, 0.95, 0.22), 0x404040).translate(0, 0.48, 0);
  const head = prep(roundBox(0.22, 0.26, 0.22), 0x999999).translate(0, 1.74, 0);
  return merge(body, legs, head);
}

/** sleeves take the accent colour on two-tone jackets; optional reflective band */
function uArmGeo(): THREE.BufferGeometry {
  const arm = limb(0.064, UARM + 0.03, 0.07, 10, TWO);
  const band = fixed(new THREE.CylinderGeometry(0.068, 0.068, 0.028, 8, 1, true), 0xe8eef6, FEAT.REFLECT).translate(0, -0.2, 0);
  return merge(arm, band);
}
function fArmGeo(): THREE.BufferGeometry {
  const arm = limb(0.056, FARM, 0.062, 10, TWO);
  const cuff = prep(new THREE.CylinderGeometry(0.06, 0.06, 0.035, 8, 1, true), 0x9a9a9a, TWO, CLOTH).translate(0, -FARM + 0.035, 0);
  return merge(arm, cuff);
}
/** ski pants: side stripes (accent) and cargo pockets */
function thighGeo(): THREE.BufferGeometry {
  const leg = limb(0.074, THIGH + 0.05, 0.088);
  const parts = [leg];
  for (const sx of [-1, 1]) parts.push(prep(roundBox(0.012, 0.4, 0.03), WHITE, ACC, FEAT.STRIPE).translate(sx * 0.081, -0.22, 0));
  parts.push(prep(roundBox(0.08, 0.1, 0.03), 0xc4c4c4, INST, FEAT.CARGO).translate(0, -0.22, -0.078));
  parts.push(fixed(roundBox(0.08, 0.008, 0.034), 0x2a2a2a, FEAT.CARGO).translate(0, -0.17, -0.078));
  // knee seam
  parts.push(prep(new THREE.CylinderGeometry(0.077, 0.077, 0.012, 8, 1, true), 0xa0a0a0, INST, CLOTH).translate(0, -THIGH + 0.03, 0));
  return merge(...parts);
}
/** gaiters over the boots (accent) */
function shinGeo(): THREE.BufferGeometry {
  const leg = limb(0.066, SHIN + 0.02, 0.074);
  const gaiter = prep(new THREE.CylinderGeometry(0.078, 0.084, 0.16, 8), WHITE, ACC, FEAT.GAITER).translate(0, -SHIN + 0.06, 0);
  const strap = fixed(new THREE.CylinderGeometry(0.086, 0.086, 0.012, 8, 1, true), 0x1a1a1a, FEAT.GAITER).translate(0, -SHIN + 0.01, 0);
  return merge(leg, gaiter, strap);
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
  ];
  for (const g of GEOS) g.computeBoundingSphere();
  return GEOS;
}

/** seconds, shared by every crowd material (blinking, sway) */
const NPC_TIME = { value: 0 };

/**
 * Lambert material with a "night glow" term so characters stay readable in the polar night, plus the
 * per-vertex detail system: colour source (instance / fixed / accent / accent-if-two-tone), optional
 * features collapsed per instance (iParams.x bitmask), blinking eyes and swinging scarf tails / pom-poms.
 */
export function crowdMaterial(glow: { value: number }): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNpcGlow = glow;
    sh.uniforms.uNpcTime = NPC_TIME;
    sh.uniforms.uFlagTime = flagUniforms.uFlagTime;
    sh.uniforms.uFlagWind = flagUniforms.uFlagWind;
    sh.vertexShader = sh.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
attribute vec4 npcTone;
attribute vec3 instanceColor2;
attribute vec4 iParams;
uniform float uNpcTime;
float npcBit(float m, float b) { return mod(floor(m / exp2(b) + 0.001), 2.0); }
${FLAG_GLSL}`,
      )
      // (flags) carried flag cloth: hand frame has the pole along -y (raised arm), the cloth along +z
      .replace(
        "#include <beginnormal_vertex>",
        `vec3 objectNormal = vec3(normal);
vec3 npcFlagP = vec3(position);
#ifdef USE_INSTANCING
if (npcTone.z > 3.5) {
  mat3 fm = mat3(modelMatrix) * mat3(instanceMatrix);
  vec3 wl = transpose(fm) * vec3(uFlagWind.x, 0.0, uFlagWind.y);
  vec2 dir = vec2(wl.z, wl.x);
  float dl = length(dir);
  float sc = max(length(fm[0]), 1e-3);
  dir = dl > 1e-4 ? dir / dl : vec2(1.0, 0.0);
  float ph = fract(iParams.y * 7.31);
  // wind across the pole, but never quite still: the guide walks and waves it
  float S = max(flagSpeed(uFlagWind.z, ph) * dl / sc, 1.3);
  vec3 P, N;
  flagClothPN(position.z, -position.y, position.x, dir, S, 0.49, ph, P, N);
  npcFlagP = vec3(P.z, -P.y, P.x);
  objectNormal = vec3(N.z, -N.y, N.x) * (normal.x < 0.0 ? -1.0 : 1.0);
}
#endif`,
      )
      .replace(
        "#include <color_vertex>",
        `vColor = vec4(1.0);
vColor.rgb *= color;
{
  vec3 ic = instanceColor.rgb;
  float src = npcTone.x;
  if (src > 0.5 && src < 1.5) ic = vec3(1.0);
  else if (src > 1.5 && src < 2.5) ic = instanceColor2;
  else if (src > 2.5 && npcBit(iParams.x, 0.0) > 0.5) ic = instanceColor2;
  vColor.rgb *= ic;
}`,
      )
      .replace(
        "#include <begin_vertex>",
        `vec3 transformed = npcFlagP;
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
      .replace("void main() {", "uniform float uNpcGlow;\nvoid main() {")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * uNpcGlow;");
  };
  m.customProgramCacheKey = () => "npc-crowd-3-flag";
  return m;
}

// ------------------------------------------------------------------ batch
const _e = new THREE.Euler();
const _t = new THREE.Matrix4();
const _s = new THREE.Vector3();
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
  /** characters drawn in the last frame */
  drawn = 0;
  /**
   * (tracks) optional: metres to sink a standing character into the snow at (x, y, z) (src/fx/snowDepth.ts).
   * Seated characters (both thighs forward) are never sunk. null = off (interiors, venue windows).
   */
  sinkAt: ((x: number, y: number, z: number) => number) | null = null;

  constructor(readonly capacity: number, name = "characters") {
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
  }

  begin(): void {
    NPC_TIME.value = performance.now() / 1000;
    updateFlagUniforms();
    this.counts.fill(0);
    this.drawn = 0;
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
  add(x: number, y: number, z: number, yaw: number, pose: Pose, look: Look, lod = 0): void {
    if (this.drawn >= this.capacity) return;
    this.drawn++;
    if (this.sinkAt && pose.hipL + pose.hipR < 2.2) y -= this.sinkAt(x, y, z); // (tracks) boots in the powder
    this.curXZ.push(x, z);
    const sc = look.scale;
    // per-character detail: features, expression, accent colour, blink / sway phase
    let bits = (look.feat ?? DEFAULT_FEAT) & ~MOUTHS;
    bits |= pose.expr === 1 ? FEAT.MOUTH_O : pose.expr === 2 ? FEAT.SMILE : look.mouth ?? FEAT.SMILE;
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
      if (pose.akja) {
        loc(Xm, R0, 0, 0, 2.7, 0, 0, 0, "XYZ");
        this.put(PART.Akja, Xm, look.gear);
      }
      return;
    }
    if (lod === 1) {
      // mid: block body, simple head, straight legs
      loc(Pm, R, 0, HIP_H - pose.crouch, 0, 0, pose.pelvisYaw, 0, "XYZ");
      loc(Tm, Pm, 0, 0.05, 0, -pose.torsoPitch, pose.torsoYaw, pose.torsoRoll, "XZY");
      Xm.copy(Tm).scale(_s.set(look.bulk, 1, look.bulk));
      this.put(PART.LowBody, Xm, look.jacket);
      loc(Hm, Tm, 0, NECK_Y, 0, -pose.headPitch, pose.headYaw, 0, "YXZ");
      this.put(PART.LowHead, Hm, look.skin, look.hat);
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
      return;
    }

    // pelvis + torso + head
    loc(Pm, R, 0, HIP_H - pose.crouch, 0, 0, pose.pelvisYaw, 0, "XYZ");
    this.put(PART.Pelvis, Pm, look.pants);
    loc(Tm, Pm, 0, 0.05, 0, -(pose.torsoPitch + stoop), pose.torsoYaw, pose.torsoRoll, "XZY");
    Xm.copy(Tm).scale(_s.set(look.bulk, 1, look.bulk));
    this.put(PART.Torso, Xm, look.jacket);
    if (!look.bare) this.put(PART.Scarf, Tm, look.scarf);
    if (pose.badge) this.put(PART.Badge, Xm, WHITE);
    loc(Hm, Tm, 0, NECK_Y, 0, -(pose.headPitch - stoop * 0.8), pose.headYaw, 0, "YXZ");
    this.put(PART.Head, Hm, look.skin, look.hair ?? DEFAULT_HAIR);
    this.put(look.hatType === 0 ? PART.Beanie : look.hatType === 1 ? PART.Helmet : PART.Fur, Hm, look.hat);

    // arms
    {
      for (let s = -1; s <= 1; s += 2) {
        const L = s < 0;
        loc(Sm, Tm, s * SHOULDER_X * look.bulk, 0.48, 0, L ? pose.shL : pose.shR, s * (L ? pose.twistL : pose.twistR), s * (L ? pose.armOutL : pose.armOutR), "ZXY");
        this.putLimb(PART.UArm, Sm, look.jacket, lk);
        const elbow = L ? pose.elbowL : pose.elbowR;
        loc(Em, Sm, 0, -UARM, 0, elbow, 0, 0, "XYZ");
        this.putLimb(PART.FArm, Em, look.jacket, lk);
        this.put(PART.Glove, Em, look.glove);
        if (pose.poles) {
          loc(Xm, Em, 0, -FARM - 0.02, 0, L ? pose.poleL : pose.poleR, 0, 0, "XYZ");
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
          this.put(PART.Flag, Xm, look.gear);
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
      this.putLimb(PART.Thigh, Lm, look.pants, lk);
      loc(Km, Lm, 0, -THIGH, 0, -knee, 0, 0, "XYZ");
      this.putLimb(PART.Shin, Km, look.bare ? look.skin : look.pants, lk);
      {
        loc(Am, Km, 0, -SHIN, 0, -(hip - knee) + pose.footPitch, L ? pose.skiYawL : pose.skiYawR, -s * out, "ZYX");
        this.put(PART.Boot, Am, look.boot);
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
    if (pose.akja) {
      loc(Xm, R0, 0, 0, 2.7, 0, 0, 0, "XYZ");
      this.put(PART.Akja, Xm, look.gear);
    }
    // (pose.counter is drawn by addCounter at a fixed spot: it must not follow the bartender around)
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
