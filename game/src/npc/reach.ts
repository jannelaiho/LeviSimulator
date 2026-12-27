import * as THREE from "three";
import { raised } from "./body/motion";
import type { Pose } from "./rig";
import { FARM, newBodyFrame, placeBody, placeRoot, RAISE_UP, RAISE_WIDE, raiseOut, SHOULDER_X, SHOULDER_Y, UARM } from "./skeleton";

/** From the wrist to the middle of a closed hand. */
export const PALM = 0.06;

const TURN = Math.PI * 2;
const wrap = (a: number): number => a - Math.round(a / TURN) * TURN;
/** An arm lifted sideways over the head and on goes past half a turn, without a leap to the other side of it. */
const lifted = (a: number): number => (a < -2.2 ? a + TURN : a);

/**
 * Bends an arm so that a point on the forearm's line, `past` metres beyond the wrist, is at x, y, z of the chest: metres
 * to the right of the spine, over its foot and behind it. Out of reach, the arm points there.
 * `twist` turns the elbow out; close to the shoulder a large one leaves the hand some centimetres short.
 */
export function reachChest(p: Pose, left: boolean, x: number, y: number, z: number, twist: number, bulk = 1, past = PALM): void {
  const side = left ? -1 : 1;
  const fore = FARM + past;
  let raise = 0;
  let swing = 0,
    elbow = 0,
    out = 0;
  for (let n = 0; n < 6; n++) {
    const tx = x * side - SHOULDER_X * bulk - raise * RAISE_WIDE,
      ty = y - SHOULDER_Y - raise * RAISE_UP,
      tz = z;
    const far = Math.min(UARM + fore - 0.005, Math.max(Math.abs(UARM - fore) + 0.02, Math.hypot(tx, ty, tz)));
    elbow = Math.acos((far * far - UARM * UARM - fore * fore) / (2 * UARM * fore));
    const hx = -fore * Math.sin(elbow) * Math.sin(twist),
      hy = -UARM - fore * Math.cos(elbow),
      hz = -fore * Math.sin(elbow) * Math.cos(twist);
    const across = Math.hypot(tx, ty);
    const spread = Math.acos(Math.max(-1, Math.min(1, hx / Math.max(1e-6, across))));
    out = lifted(wrap(Math.atan2(ty, tx) + spread));
    const down = -tx * Math.sin(out) + ty * Math.cos(out);
    swing = wrap(Math.atan2(tz, down) - Math.atan2(hz, hy));
    const lift = raised(swing);
    if (Math.abs(lift - raise) < 1e-3) break;
    raise = lift;
  }
  out += raiseOut(swing, raise);
  if (left) {
    p.shL = swing;
    p.elbowL = elbow;
    p.armOutL = out;
    p.twistL = twist;
  } else {
    p.shR = swing;
    p.elbowR = elbow;
    p.armOutR = out;
    p.twistR = twist;
  }
}

const frame = newBodyFrame();
const point = new THREE.Vector3();
const inverse = new THREE.Matrix4();

/** Turns a point beside the feet (metres to the right, up and behind) into one of the chest. Set the body first. */
export function floorToChest(p: Pose, at: THREE.Vector3): THREE.Vector3 {
  placeRoot(frame.root, 0, 0, 0, 0, p, 1);
  placeBody(frame, p, 0);
  return at.applyMatrix4(inverse.copy(frame.torso).invert());
}

/** reachChest for a point beside the feet, for things that stand on the floor. */
export function reachFloor(p: Pose, left: boolean, x: number, y: number, z: number, twist: number, bulk = 1, past = PALM): void {
  floorToChest(p, point.set(x, y, z));
  reachChest(p, left, point.x, point.y, point.z, twist, bulk, past);
}
