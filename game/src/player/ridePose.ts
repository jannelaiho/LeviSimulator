import * as THREE from "three";
import { seatedPose, idlePose } from "../npc/anim";
import { SEAT_DEPTH } from "../npc/body/shader";
import type { Pose } from "../npc/rig";
import { FARM, HIP_H, HIP_X, SHIN, SHOULDER_X, SHOULDER_Y, THIGH, TORSO_Y, UARM } from "../npc/skeleton";
import { clamp } from "../math.ts";
import { STEERING_WHEEL, wheelTurn } from "../drive/steeringWheel";
import type { VehicleKind } from "../sim/driveTypes";
import { RIDE_SEATS } from "../sim/vehicle";

const HAND = FARM + 0.025;

const BAR_PIVOT = [0, 0.95, -0.3] as const;
const GRIP = [0.38, 1.0, -0.13] as const;
/** shorter people lean forward to reach the bar */
const FULL_REACH_SCALE = 1.04;
const SEAT_TOP = 0.91;
const BOARD_X = 0.34;
const BOARD_Y = 0.395;
const ANKLE_UP = 0.085;

const TOW_HOLD = { sh: 0.3, elbow: 2.1, out: 0.12 };

export const SLED_ANCHOR: readonly (readonly [number, number])[] = [
  [0.35, 0.3],
  [0.35, 0.82],
];

const V = new THREE.Vector3();
const D = new THREE.Vector3();
const U = new THREE.Vector3();
const Q = new THREE.Vector3();
const W = new THREE.Vector3();
const M = new THREE.Matrix4();
const EU = new THREE.Euler();
const POLE = new THREE.Vector3();

function legIK(t: Pose, s: number, ax: number, ay: number, az: number): void {
  const dx = ax - s * HIP_X,
    dy = ay,
    dz = az;
  const a = Math.atan2(dx, -dy);
  const y2 = -dx * Math.sin(a) + dy * Math.cos(a);
  const L = clamp(Math.hypot(y2, dz), 0.1, THIGH + SHIN - 0.002);
  const phi = Math.atan2(-dz, -y2);
  const b = Math.acos(clamp((THIGH * THIGH + L * L - SHIN * SHIN) / (2 * THIGH * L), -1, 1));
  const g = Math.acos(clamp((SHIN * SHIN + L * L - THIGH * THIGH) / (2 * SHIN * L), -1, 1));
  const hip = phi + b,
    knee = b + g;
  if (s < 0) {
    t.hipL = hip;
    t.kneeL = knee;
    t.legOutL = s * a;
  } else {
    t.hipR = hip;
    t.kneeR = knee;
    t.legOutR = s * a;
  }
}

/** Puts a hand at a place measured from the hips. `flare` turns the elbow, in radians, up and away from the body round the line from shoulder to hand. */
function armIK(t: Pose, s: number, tx: number, ty: number, tz: number, bulk: number, flare = 0): void {
  EU.set(-t.torsoPitch, t.torsoYaw, t.torsoRoll, "XZY");
  M.makeRotationFromEuler(EU).transpose();
  V.set(tx, ty - TORSO_Y, tz).applyMatrix4(M);
  chestArmIK(t, s, V.x, V.y, V.z, bulk, flare);
}

/** The same for a place that turns and leans with the chest, measured from the waist. */
export function chestArmIK(t: Pose, s: number, x: number, y: number, z: number, bulk: number, flare = 0): void {
  D.set(x, y, z);
  D.x -= s * SHOULDER_X * bulk;
  D.y -= SHOULDER_Y;
  const L = clamp(D.length(), 0.05, UARM + HAND - 0.002);
  D.normalize();
  const e = Math.PI - Math.acos(clamp((UARM * UARM + HAND * HAND - L * L) / (2 * UARM * HAND), -1, 1));
  const al = Math.acos(clamp((UARM * UARM + L * L - HAND * HAND) / (2 * UARM * L), -1, 1));
  POLE.set(s * 0.55, -0.7, 0.45);
  Q.copy(POLE).addScaledVector(D, -POLE.dot(D)).normalize();
  if (flare) Q.applyAxisAngle(D, -s * flare);
  U.copy(D).multiplyScalar(Math.cos(al)).addScaledVector(Q, Math.sin(al));
  const sh = Math.asin(clamp(-U.z, -1, 1));
  const a = Math.atan2(U.x, -U.y);
  W.copy(D).multiplyScalar(L).addScaledVector(U, -UARM);
  W.addScaledVector(U, -W.dot(U));
  let tau = 0;
  if (W.lengthSq() > 1e-8) {
    W.normalize();
    V.copy(W).applyAxisAngle(Z_AXIS, -a).applyAxisAngle(X_AXIS, -sh);
    tau = Math.atan2(-V.x, -V.z);
  }
  if (s < 0) {
    t.shL = sh;
    t.armOutL = s * a;
    t.twistL = s * tau;
    t.elbowL = e;
  } else {
    t.shR = sh;
    t.armOutR = s * a;
    t.twistR = s * tau;
    t.elbowR = e;
  }
}
const X_AXIS = new THREE.Vector3(1, 0, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);

/** metres: the seat of the trousers over a car rider's place */
const CAR_SEAT = 0.32;
/** metres: the roof of a car slopes down over its back seat */
export const BACK_ROOF_DROP = 0.04;
const HIGH_ROOFS: ReadonlySet<string> = new Set(["van", "police", "snowcat"]);

const BAR_FIST = 0.9;

/** Where a driver sits in the vehicle: metres from its middle line, under `seatY` and ahead of `seatZ`. */
export const DRIVER_PLACE = { x: RIDE_SEATS.car[0][0], under: 0.72, ahead: 0.2 } as const;
const TEN_TO_TWO = Math.PI / 6;

function holdWheel(t: Pose, s: number, turn: number, scale: number, pelvisY: number, bulk: number): void {
  const { x, up, ahead, r, tilt } = STEERING_WHEEL;
  const a = turn + (s > 0 ? TEN_TO_TWO : Math.PI - TEN_TO_TWO);
  const high = r * Math.sin(a);
  armIK(
    t,
    s,
    (x - DRIVER_PLACE.x + r * Math.cos(a)) / scale,
    (up + DRIVER_PLACE.under + high * Math.cos(tilt)) / scale - pelvisY,
    (DRIVER_PLACE.ahead - ahead - high * Math.sin(tilt)) / scale,
    bulk,
  );
}

/** In a car seat the shins reach forward to the pedals: hanging down, the feet came out through the floor. Tall people lean back under the roof. */
export function carRidePose(t: Pose, time: number, seed: number, seat: number, scale: number, kind: string | null, bulk = 1, steer = 0): Pose {
  seatedPose(t, time, seed, false);
  const tall = Math.max(0, scale - 1);
  t.underRoof = kind && HIGH_ROOFS.has(kind) ? 0 : seat < 2 ? 1 : 1 + BACK_ROOF_DROP;
  t.crouch = HIP_H - CAR_SEAT / scale - SEAT_DEPTH;
  t.torsoPitch = -0.28 - 2 * tall;
  t.headPitch = 0.26 + 2 * tall;
  t.hipL = t.hipR = 1.82;
  t.kneeL = t.kneeR = 0.3;
  t.footPitch = 0;
  if (seat === 0) {
    const pelvisY = HIP_H - t.crouch;
    const turn = wheelTurn(steer);
    holdWheel(t, -1, turn, scale, pelvisY, bulk);
    holdWheel(t, 1, turn, scale, pelvisY, bulk);
    t.fistL = t.fistR = BAR_FIST;
  }
  return t;
}

function holdBar(t: Pose, s: number, turn: number, scale: number, gripY: number, rootZ: number, bulk: number): void {
  const c = Math.cos(turn),
    sn = Math.sin(turn);
  const gx = s * GRIP[0] - BAR_PIVOT[0],
    gz = GRIP[2] - BAR_PIVOT[2];
  const x = BAR_PIVOT[0] + gx * c + gz * sn,
    z = BAR_PIVOT[2] - gx * sn + gz * c;
  armIK(t, s, x / scale, gripY, (z - rootZ) / scale, bulk);
}

export function sledRidePose(t: Pose, time: number, seed: number, seat: number, scale: number, speed: number, steer = 0, bulk = 1): Pose {
  seatedPose(t, time, seed, false);
  const role = seat > 0 ? 1 : 0;
  const [rootY, rootZ] = SLED_ANCHOR[role];
  const sc = scale > 0.2 ? scale : 1;
  const spd = Math.min(1, Math.abs(speed) / 12);
  const turned = clamp(steer, -1, 1);
  const bounce = (Math.sin(time * 13 + seed * 5) * 0.6 + Math.sin(time * 7.3 + seed)) * 0.012 * spd;
  const pelvisY = (SEAT_TOP + 0.1 + bounce - rootY) / sc;
  t.crouch = HIP_H - pelvisY;
  const lean = -turned * (0.06 + 0.16 * spd);
  t.rootPitch = t.rootRoll = 0;
  t.pelvisYaw = 0;
  t.torsoYaw = 0;
  t.footPitch = 0;
  t.footL = t.footR = 0;
  if (role === 0) {
    t.torsoPitch = 0.3 + 0.12 * spd + Math.max(0, FULL_REACH_SCALE - sc) * 1.2;
    t.torsoRoll = lean;
    t.headPitch = -t.torsoPitch * 0.75;
    t.headYaw = turned * 0.25;
  } else {
    t.torsoPitch = 0.16 + 0.06 * spd;
    t.torsoRoll = lean * 0.7;
    t.headPitch = -0.05;
    t.headYaw = Math.sin(time * 0.4 + seed * 3) * 0.35;
  }
  const footX = BOARD_X / sc;
  const footY = (BOARD_Y + ANKLE_UP - rootY) / sc - pelvisY;
  const footZ = ((role === 0 ? rootZ - 0.08 : Math.min(0.85, rootZ + 0.05)) - rootZ) / sc;
  legIK(t, -1, -footX, footY, footZ);
  legIK(t, 1, footX, footY, footZ);
  if (role === 0) {
    t.fistL = t.fistR = BAR_FIST;
    const turn = -turned * 0.5;
    const gripY = (GRIP[1] - rootY) / sc - pelvisY;
    holdBar(t, -1, turn, sc, gripY, rootZ, bulk);
    holdBar(t, 1, turn, sc, gripY, rootZ, bulk);
  } else {
    const handX = 0.2 / sc;
    const handY = (SEAT_TOP + 0.3 - rootY) / sc - pelvisY;
    const handZ = (SLED_ANCHOR[0][1] + 0.1 - rootZ) / sc;
    armIK(t, -1, -handX, handY, handZ, bulk);
    armIK(t, 1, handX, handY, handZ, bulk);
  }
  t.skis = 0;
  t.poles = false;
  return t;
}

/** Where whoever pushes a kick sled stands, up and back from the middle of the sled. */
export const KICKSLED_ANCHOR = [0.05, 0.65] as const;
const KICKSLED_GRIP = [0.27, 1.02, 0] as const;
const KICKSLED_PAD_Z = 1.03;
const KICKSLED_PAD_TOP = 0.09;

export function kickSledPose(t: Pose, speed: number, time: number, scale: number, bulk: number): Pose {
  idlePose(t, time, 5, 0);
  const sc = scale > 0.2 ? scale : 1;
  const [rootY, rootZ] = KICKSLED_ANCHOR;
  t.torsoPitch = 0.5;
  t.headPitch = -0.35;
  t.crouch = 0.06;
  const pelvisY = HIP_H - t.crouch;
  const kick = Math.min(1, Math.abs(speed) / 3);
  const footY = (KICKSLED_PAD_TOP - rootY) / sc + ANKLE_UP - pelvisY;
  const footZ = (KICKSLED_PAD_Z - rootZ) / sc;
  legIK(t, -1, -0.1 / sc, footY, footZ);
  legIK(t, 1, (0.1 + 0.12 * kick) / sc, footY + 0.12 * kick * Math.max(0, Math.cos(time * 4.8)), footZ + (0.2 * Math.sin(time * 4.8) - 0.12) * kick);
  const gripX = KICKSLED_GRIP[0] / sc;
  const gripY = (KICKSLED_GRIP[1] - rootY) / sc - pelvisY;
  const gripZ = (KICKSLED_GRIP[2] - rootZ) / sc;
  armIK(t, -1, -gripX, gripY, gripZ, bulk);
  armIK(t, 1, gripX, gripY, gripZ, bulk);
  t.fistL = t.fistR = BAR_FIST;
  t.skis = 0;
  t.poles = false;
  return t;
}
/** How somebody rides in or on any vehicle. */
export function ridePose(t: Pose, kind: VehicleKind, seat: number, time: number, seed: number, scale: number, bulk: number, speed = 0, steer = 0): Pose {
  if (kind === "snowmobile") return sledRidePose(t, time, seed, seat, scale, speed, steer, bulk);
  if (kind !== "kicksled") return carRidePose(t, time, seed, seat, scale, kind, bulk, steer);
  if (seat === 0) return kickSledPose(t, speed, time, scale, bulk);
  seatedPose(t, time, seed, false);
  t.crouch = 0.5;
  return t;
}
export { legIK as rideLegIK, armIK as rideArmIK };

/** Pulled uphill by a stick that `heldTow` puts beside the right hand; `left` mirrors the hold. */
export function towPose(t: Pose, left = false): void {
  t.rootPitch = 0.12;
  if (left) {
    t.shL = TOW_HOLD.sh;
    t.elbowL = TOW_HOLD.elbow;
    t.armOutL = TOW_HOLD.out;
    t.poleL = 0;
    t.fistL = BAR_FIST;
  } else {
    t.shR = TOW_HOLD.sh;
    t.elbowR = TOW_HOLD.elbow;
    t.armOutR = TOW_HOLD.out;
    t.poleR = 0;
    t.fistR = BAR_FIST;
  }
}
