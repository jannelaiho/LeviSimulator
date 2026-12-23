import * as THREE from "three";
import type { Pose } from "../npc/rig";
import { FEAT, type Look } from "../npc/rigTypes";
import { NECK_Y, newArmFrame, newBodyFrame, placeArm, placeFigure, UARM } from "../npc/skeleton";

/** A drawn person that snow can stick to, in the space their snow is put in. */
export interface Wearer {
  readonly held: { x: number; y: number; z: number; yaw: number };
  readonly drawnPose: Pose;
  readonly renderedLook: Look;
  /** Seen from their own eyes: the head is not drawn. */
  readonly headless?: boolean;
}

/** Where the snow sits, measured from the part of the body it hit. */
export interface StuckAt {
  part: Part;
  at: THREE.Vector3;
  turn: THREE.Quaternion;
}

type Part = "torso" | "head" | "armL" | "armR";
/** Metres from the middle line of the part to its surface: sideways, forwards and backwards, then the lowest and highest place that takes snow. */
interface Surface {
  side: number;
  front: number;
  back: number;
  low: number;
  high: number;
}
const TORSO: Surface = { side: 0.19, front: 0.175, back: 0.2, low: -0.04, high: 0.46 };
const HEAD: Surface = { side: 0.235, front: 0.225, back: 0.27, low: 0.12, high: 0.3 };
const UPPER_ARM: Surface = { side: 0.085, front: 0.085, back: 0.085, low: -UARM, high: -0.04 };
const SURFACE: Record<Part, Surface> = { torso: TORSO, head: HEAD, armL: UPPER_ARM, armR: UPPER_ARM };
/** Below the hood the back is this much flatter. */
const HOOD = { from: 0.2, to: 0.3, depth: 0.04 };
const PACK = { back: 0.3, low: 0, high: 0.42 };
/** The chest slopes in from here up to its top, by this share. */
const CHEST = { from: 0.2, slope: 0.22 };
/** The widest place of the head, and how far its round top reaches above it. */
const CROWN = { from: 0.17, rise: 0.31 };
/** The patch of a small ball, whose upper edge the top of the head is cut to. */
const SMALL_PATCH = 0.24;
/** From this far round to the side the arm is in the way of the chest. */
const ARM_FROM = 0.8;

const BODY = newBodyFrame();
const ARM = newArmFrame();
const UP = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3(),
  _across = new THREE.Vector3(),
  _size = new THREE.Vector3(),
  _spare = new THREE.Vector3(),
  _turn = new THREE.Quaternion(),
  _m = new THREE.Matrix4();

function frameOf(w: Wearer, part: Part): THREE.Matrix4 {
  const { held, drawnPose, renderedLook } = w;
  const m = placeFigure(BODY, held.x, held.y, held.z, held.yaw, drawnPose, renderedLook);
  if (part === "torso" || part === "head") return BODY[part];
  placeArm(ARM, BODY.torso, m.pose, part === "armL", renderedLook.bulk, m);
  return ARM.upper;
}

/** How far up its own middle line the part is as high as `y`. */
function along(frame: THREE.Matrix4, y: number): number {
  const e = frame.elements;
  return (y - e[13]) / (Math.abs(e[5]) < 0.3 ? 0.3 * (Math.sign(e[5]) || 1) : e[5]);
}

/** Which side of the part (`dx`, `dz`) is on; of one that lies down it is the upper side, for the lower one is in the snow. */
function localSide(frame: THREE.Matrix4, dx: number, dz: number): THREE.Vector3 {
  const e = frame.elements;
  const upright = Math.abs(e[5]) / Math.hypot(e[4], e[5], e[6]);
  _dir.set(dx, 0, dz).normalize();
  _dir.y = Math.max(0, 1 - upright * 2) * 2;
  _dir.transformDirection(_m.copy(frame).invert());
  _dir.y = 0;
  return _dir.lengthSq() < 1e-6 ? _dir.set(0, 0, -1) : _dir.normalize();
}

/** The place on the drawn body nearest to a hit at height `y`, on the side that (`dx`, `dz`) points to, for a patch `size` metres high. */
export function stickTo(w: Wearer, y: number, dx: number, dz: number, size: number): StuckAt {
  const { bulk, feat = 0 } = w.renderedLook;
  let part: Part = "torso";
  let frame = frameOf(w, part);
  if (along(frame, y) > NECK_Y) frame = frameOf(w, (part = "head"));
  else {
    const side = localSide(frame, dx, dz).x;
    if (Math.abs(side) > ARM_FROM) frame = frameOf(w, (part = side < 0 ? "armL" : "armR"));
  }
  const { x, z } = localSide(frame, dx, dz);
  const s = SURFACE[part];
  const up = Math.min(part === "head" ? s.high - Math.max(0, size - SMALL_PATCH) / 2 : s.high, Math.max(s.low, along(frame, y)));
  let { side, front, back } = s;
  let lift = 0;
  if (part === "torso") {
    if (feat & FEAT.BACKPACK && up > PACK.low && up < PACK.high) back = PACK.back;
    else back -= HOOD.depth * Math.min(1, Math.max(0, (HOOD.to - up) / (HOOD.to - HOOD.from)));
    front *= 1 - CHEST.slope * Math.max(0, (up - CHEST.from) / (s.high - CHEST.from));
    side *= bulk;
    front *= bulk;
    back *= bulk;
  } else if (part === "head" && up > CROWN.from) {
    const rise = (up - CROWN.from) / CROWN.rise;
    const width = Math.sqrt(1 - rise * rise);
    lift = rise / CROWN.rise / (width * width);
    side *= width;
    front *= width;
    back *= width;
  }
  const b = z < 0 ? front : back;
  const k = 1 / Math.hypot(x / side, z / b);
  const at = new THREE.Vector3(x * k, up, z * k);
  _dir.set(at.x / (side * side), lift, at.z / (b * b)).normalize();
  _across.crossVectors(UP, _dir).normalize();
  _spare.crossVectors(_dir, _across);
  return { part, at, turn: new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(_across, _spare, _dir)) };
}

export function placeStuck(m: THREE.Object3D, w: Wearer, s: StuckAt): void {
  const frame = frameOf(w, s.part);
  frame.decompose(_spare, _turn, _size);
  m.position.copy(s.at).applyMatrix4(frame);
  m.quaternion.copy(_turn).multiply(s.turn);
  m.visible = !(w.headless && s.part === "head");
}
