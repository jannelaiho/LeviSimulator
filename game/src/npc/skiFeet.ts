import * as THREE from "three";
import { clamp } from "../math.ts";
import type { Pose } from "./rig";
import { HIP_X, SHIN, THIGH } from "./skeleton";

/** Ankle above the snow under a ski, and above the underside of a board. */
const SKI_ANKLE = 0.1;
const BOARD_ANKLE = 0.108;
const BINDING_X = 0.25;
const SKI_STANCE = 0.12;
const LEG_MIN = 0.3;
const LEG_MAX = THIGH + SHIN - 0.004;

/** Angles of one leg in the pelvis: swing and lean of the thigh, bend of the knee. */
export interface LegAngles {
  hip: number;
  out: number;
  knee: number;
}

const right = new THREE.Vector3();
const up = new THREE.Vector3();
const back = new THREE.Vector3();
const m = new THREE.Matrix4();
const e = new THREE.Euler();
const v = new THREE.Vector3();
const inv = new THREE.Matrix4();

function turned(out: THREE.Matrix4, x: number, y: number, z: number, rx: number, ry: number, rz: number): void {
  m.makeRotationFromEuler(e.set(rx, ry, rz, "YXZ"));
  m.elements[12] = x;
  m.elements[13] = y;
  m.elements[14] = z;
  out.multiply(m);
}

/** The snow under somebody: `upright` is their frame without any lean, `root` where they stand. `footPitch` is the rise ahead, `footRoll` the rise to the right. */
export function snowPlane(out: THREE.Matrix4, upright: THREE.Matrix4, root: THREE.Matrix4, pose: Pose): void {
  const ahead = Math.tan(pose.footPitch),
    side = Math.tan(pose.footRoll);
  up.set(-side, 1, ahead).normalize();
  back.set(0, -ahead, 1).normalize();
  right.crossVectors(up, back);
  m.makeBasis(right, up, back);
  out.copy(upright);
  for (let i = 12; i < 15; i++) out.elements[i] = root.elements[i];
  out.multiply(m);
}

export function boardOnSnow(out: THREE.Matrix4, snow: THREE.Matrix4, pose: Pose): void {
  out.copy(snow);
  turned(out, 0, Math.abs(Math.sin(pose.edge)) * 0.1, 0, pose.edge, 0, 0);
}

/** Where a foot belongs: on its own ski, or in its binding when `ground` is the board. */
export function footOnSnow(out: THREE.Matrix4, ground: THREE.Matrix4, pose: Pose, left: boolean): void {
  const side = left ? -1 : 1;
  const yaw = left ? pose.skiYawL : pose.skiYawR;
  out.copy(ground);
  if (pose.board) {
    turned(out, side * BINDING_X, BOARD_ANKLE, 0, 0, yaw, 0);
    return;
  }
  const spread = left ? pose.legOutL : pose.legOutR;
  const inside = Math.max(0, side * -pose.edge);
  turned(out, side * (SKI_STANCE + spread * 0.7), Math.abs(Math.sin(pose.edge)) * 0.03, 0.04 - inside * 0.2, 0, yaw, pose.edge);
  turned(out, 0, SKI_ANKLE, 0, 0, 0, 0);
}

const sole = new THREE.Vector3();
const mount = new THREE.Vector3();
const XC_SCALE = new THREE.Vector3(0.62, 1, 1.27);

/** A cross-country ski hangs from the toe of the boot, so the heel can lift while the ski keeps to the snow. */
export function xcSkiUnder(out: THREE.Matrix4, boot: THREE.Matrix4, root: THREE.Matrix4, pose: Pose, left: boolean): void {
  sole.set(0, -0.1, -0.16).applyMatrix4(boot);
  out.copy(root);
  const pitch = pose.footPitch + (left ? pose.xcSkiL : pose.xcSkiR);
  turned(out, 0, 0, 0, pitch, left ? pose.skiYawL : pose.skiYawR, pose.footRoll * pose.stand);
  out.scale(XC_SCALE).setPosition(0, 0, 0);
  mount.set(0, -0.1, -0.16 / XC_SCALE.z).applyMatrix4(out);
  out.setPosition(sole.x - mount.x, sole.y - mount.y, sole.z - mount.z);
}

/** Bends a leg so that it reaches from the hip to the foot. */
export function reach(out: LegAngles, pelvis: THREE.Matrix4, foot: THREE.Matrix4, left: boolean): LegAngles {
  v.setFromMatrixPosition(foot).applyMatrix4(inv.copy(pelvis).invert());
  v.x -= left ? -HIP_X : HIP_X;
  const down = Math.hypot(v.x, v.y);
  const len = clamp(Math.hypot(down, v.z), LEG_MIN, LEG_MAX);
  out.knee = 2 * Math.acos(len / (THIGH + SHIN));
  out.hip = Math.atan2(-v.z, down) + out.knee / 2;
  out.out = Math.atan2(v.x, -v.y);
  return out;
}

/** How the snow rises to the right of somebody who looks along `yaw`, in radians. */
export function riseAcross(heightAt: (x: number, z: number) => number, x: number, z: number, yaw: number): number {
  const rx = Math.cos(yaw) * 0.5,
    rz = -Math.sin(yaw) * 0.5;
  return Math.atan(heightAt(x + rx, z + rz) - heightAt(x - rx, z - rz));
}

/** How sharply the snow must break under somebody, in radians, before their skis stay on what lies behind the edge, and when they do so fully. */
const EDGE_FROM = 0.25;
const EDGE_FULL = 0.6;

/** How the snow rises ahead of somebody who looks along `yaw`, in radians. Over a sharp edge a ski is stiff: it keeps the angle of the snow behind until they are past it. */
export function riseAhead(heightAt: (x: number, z: number) => number, x: number, z: number, yaw: number): number {
  const fx = -Math.sin(yaw),
    fz = -Math.cos(yaw);
  const here = heightAt(x, z),
    front = heightAt(x + fx, z + fz),
    rear = heightAt(x - fx, z - fz);
  const behind = Math.atan(here - rear),
    whole = Math.atan2(front - rear, 2);
  const edge = clamp((behind - Math.atan(front - here) - EDGE_FROM) / (EDGE_FULL - EDGE_FROM), 0, 1);
  return whole + (behind - whole) * edge;
}
