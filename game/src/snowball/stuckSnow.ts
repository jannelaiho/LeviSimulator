import * as THREE from "three";
import type { Pose } from "../npc/rig";
import type { Look } from "../npc/rigTypes";
import { FARM, NECK_Y, newArmFrame, newBodyFrame, placeArm, placeFigure, UARM } from "../npc/skeleton";

/** A drawn person that snow can stick to: another player, as this screen shows them. */
export interface Wearer {
  readonly held: { x: number; y: number; z: number; yaw: number };
  readonly drawnPose: Pose;
  readonly renderedLook: Look;
}

/** Where the snow sits, measured from the part of the body it hit. */
export interface StuckAt {
  part: Part;
  at: THREE.Vector3;
  turn: THREE.Quaternion;
}

type Part = "torso" | "head" | "armL" | "armR";
/** Metres from the middle line of the part to its surface: sideways, forwards and backwards, then the lowest and highest place that takes snow. */
const SURFACE: Record<Part, { side: number; front: number; back: number; low: number; high: number }> = {
  torso: { side: 0.19, front: 0.175, back: 0.2, low: -0.04, high: 0.46 },
  head: { side: 0.235, front: 0.225, back: 0.27, low: 0.06, high: 0.27 },
  armL: { side: 0.085, front: 0.085, back: 0.085, low: -UARM - FARM * 0.4, high: -0.04 },
  armR: { side: 0.085, front: 0.085, back: 0.085, low: -UARM - FARM * 0.4, high: -0.04 },
};
/** From this far round to the side the arm is in the way of the chest. */
const ARM_FROM = 0.8;

const BODY = newBodyFrame();
const ARM = newArmFrame();
const OUT = new THREE.Vector3(0, 0, 1);
const _dir = new THREE.Vector3(),
  _size = new THREE.Vector3(),
  _spare = new THREE.Vector3(),
  _turn = new THREE.Quaternion(),
  _inv = new THREE.Matrix4();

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

/** The place on the drawn body nearest to a hit at height `y`, on the side that (`dx`, `dz`) points to. */
export function stickTo(w: Wearer, y: number, dx: number, dz: number): StuckAt {
  let part: Part = "torso";
  let frame = frameOf(w, part);
  if (along(frame, y) > NECK_Y) frame = frameOf(w, (part = "head"));
  else {
    const side = localSide(frame, dx, dz).x;
    if (Math.abs(side) > ARM_FROM) frame = frameOf(w, (part = side < 0 ? "armL" : "armR"));
  }
  const { x, z } = localSide(frame, dx, dz);
  const s = SURFACE[part];
  const bulk = part === "torso" ? w.renderedLook.bulk : 1;
  const a = s.side * bulk,
    b = (z < 0 ? s.front : s.back) * bulk;
  const k = 1 / Math.hypot(x / a, z / b);
  const up = Math.min(s.high, Math.max(s.low, along(frame, y)));
  return {
    part,
    at: new THREE.Vector3(x * k, up, z * k),
    turn: new THREE.Quaternion().setFromUnitVectors(OUT, _dir.set(x / (a * a), 0, z / (b * b)).normalize()),
  };
}

function localSide(frame: THREE.Matrix4, dx: number, dz: number): THREE.Vector3 {
  _dir.set(dx, 0, dz).transformDirection(_inv.copy(frame).invert());
  _dir.y = 0;
  return _dir.lengthSq() < 1e-6 ? _dir.set(0, 0, -1) : _dir.normalize();
}

export function placeStuck(m: THREE.Object3D, w: Wearer, s: StuckAt): void {
  const frame = frameOf(w, s.part);
  frame.decompose(_spare, _turn, _size);
  m.position.copy(s.at).applyMatrix4(frame);
  m.quaternion.copy(_turn).multiply(s.turn);
}
