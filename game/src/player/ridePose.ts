/**
 * (sled) Riding poses for open vehicles, shared by the local player (src/player/avatar.ts), remote players
 * (src/net/remotes.ts) and NPC traffic riders (src/npc/vehicles.ts).
 *
 * Snowmobile: straddling the seat facing forward, feet on the running boards, torso forward, both hands on the
 * handlebar grips (which turn with the steering), leaning into turns and bouncing a little with speed. The
 * passenger sits behind with both hands on the driver's waist. Arms and legs are placed with two-bone IK
 * against the snowmobile model (src/drive/vehicleLook.ts snowmobileShape) using the rig's own joint layout
 * (src/npc/rig.ts: HIP_H, THIGH / SHIN, UARM / FARM, shoulder and hip offsets, Euler orders), so the hands land
 * on the grips whatever the rider's size.
 *
 * Kick sled: standing on the runners with both hands on the handlebar, a kick now and then.
 *
 * Placement: callers put the character root at SLED_ANCHOR[role] in the sled's frame (x right, y up, forward = -z,
 * same yaw as the sled), or pass wherever they did put it (rootY / rootZ): the pose adapts to that.
 */
import * as THREE from "three";
import { seatedPose, idlePose } from "../npc/anim";
import { HIP_H, type Pose } from "../npc/rig";

// rig body dimensions (src/npc/rig.ts, metres at scale 1)
const THIGH = 0.42;
const SHIN = 0.42;
const UARM = 0.29;
const HAND = 0.295; // elbow -> palm centre (FARM 0.27 + the mitten)
const SHOULDER_X = 0.2;
const SHOULDER_Y = 0.48;
const TORSO_Y = 0.05;
const HIP_X = 0.1;

// snowmobile model (src/drive/vehicleLook.ts snowmobileShape), sled frame
const BAR_PIVOT = [0, 0.95, -0.3] as const; // the handlebar steering group pivot (rotation.y = -steer * 0.5)
const GRIP = [0.36, 1.0, -0.28] as const; // right grip centre (left mirrored)
const SEAT_TOP = 0.91;
const BOARD_X = 0.34; // running boards: x ±0.26..0.46, top y 0.395, z -0.22..0.92
const BOARD_Y = 0.395;
const ANKLE_UP = 0.085; // ankle joint above the sole

/** Where callers put the character root on a snowmobile: [y, z] in the sled frame (0 driver, 1 passenger). */
export const SLED_ANCHOR: readonly (readonly [number, number])[] = [
  [0.35, 0.3],
  [0.35, 0.82],
];

export interface RideOpts {
  /** 0 driver, 1 passenger */
  role: number;
  /** where the character root sits in the sled frame (default SLED_ANCHOR[role]) */
  rootY?: number;
  rootZ?: number;
  /** look.scale / look.bulk */
  scale: number;
  bulk: number;
  /** m/s and steering -1..1 (+ = right, as VehicleState.steer) */
  speed: number;
  steer: number;
  time: number;
  seed?: number;
}

const V = new THREE.Vector3();
const D = new THREE.Vector3();
const U = new THREE.Vector3();
const Q = new THREE.Vector3();
const W = new THREE.Vector3();
const M = new THREE.Matrix4();
const EU = new THREE.Euler();
const POLE = new THREE.Vector3();

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Leg s (-1 left, 1 right): hip / knee / legOut so the ankle reaches `a` (pelvis frame, rig units). */
function legIK(t: Pose, s: number, ax: number, ay: number, az: number): void {
  const dx = ax - s * HIP_X,
    dy = ay,
    dz = az;
  const a = Math.atan2(dx, -dy); // abduction: the leg's bend plane contains the target
  const y2 = -dx * Math.sin(a) + dy * Math.cos(a);
  const L = clamp(Math.hypot(y2, dz), 0.1, THIGH + SHIN - 0.002);
  const phi = Math.atan2(-dz, -y2); // forward angle of the target from straight down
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

/**
 * Arm s: shoulder flexion / abduction / twist + elbow so the palm reaches the target (pelvis frame, rig units).
 * Rig: shoulder Euler (sh, s*twist, s*armOut, "ZXY") on the torso, elbow = Rx(elbow), upper arm / forearm along -y.
 */
function armIK(t: Pose, s: number, tx: number, ty: number, tz: number, bulk: number): void {
  // target into the torso frame: torso = pelvis + (0, TORSO_Y, 0), Euler(-torsoPitch, torsoYaw, torsoRoll, "XZY")
  EU.set(-t.torsoPitch, t.torsoYaw, t.torsoRoll, "XZY");
  M.makeRotationFromEuler(EU).transpose();
  D.set(tx, ty - TORSO_Y, tz).applyMatrix4(M);
  D.x -= s * SHOULDER_X * bulk;
  D.y -= SHOULDER_Y;
  const L = clamp(D.length(), 0.05, UARM + HAND - 0.002);
  D.normalize();
  const e = Math.PI - Math.acos(clamp((UARM * UARM + HAND * HAND - L * L) / (2 * UARM * HAND), -1, 1));
  const al = Math.acos(clamp((UARM * UARM + L * L - HAND * HAND) / (2 * UARM * L), -1, 1));
  // elbows out, down and a little back
  POLE.set(s * 0.55, -0.7, 0.45);
  Q.copy(POLE).addScaledVector(D, -POLE.dot(D)).normalize();
  U.copy(D).multiplyScalar(Math.cos(al)).addScaledVector(Q, Math.sin(al)); // upper arm direction
  const sh = Math.asin(clamp(-U.z, -1, 1));
  const a = Math.atan2(U.x, -U.y);
  // forearm direction -> bend direction w (perpendicular to the upper arm), expressed in the upper arm frame
  W.copy(D).multiplyScalar(L).addScaledVector(U, -UARM);
  W.addScaledVector(U, -W.dot(U));
  let tau = 0;
  if (W.lengthSq() > 1e-8) {
    W.normalize();
    // undo Rz(a) then Rx(sh): w_local = (-sin tau, 0, -cos tau)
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

/** Snowmobile rider (driver or passenger). Overwrites the whole pose. */
export function sledRidePose(t: Pose, o: RideOpts): Pose {
  seatedPose(t, o.time, o.seed ?? 0, false);
  const role = o.role > 0 ? 1 : 0;
  const rootY = o.rootY ?? SLED_ANCHOR[role][0];
  const rootZ = o.rootZ ?? SLED_ANCHOR[role][1];
  const sc = o.scale > 0.2 ? o.scale : 1;
  const spd = Math.min(1, Math.abs(o.speed) / 12);
  const steer = clamp(o.steer, -1, 1);
  const seed = o.seed ?? 0;
  // sled frame -> root frame (rig units)
  const rx = (x: number) => x / sc,
    ry = (y: number) => (y - rootY) / sc,
    rz = (z: number) => (z - rootZ) / sc;
  // pelvis on the seat (hip joint ~0.1 m above the cushion), a little bounce over the bumps at speed
  const bounce = (Math.sin(o.time * 13 + seed * 5) * 0.6 + Math.sin(o.time * 7.3 + seed)) * 0.012 * spd;
  const pelvisY = ry(SEAT_TOP + 0.1 + bounce);
  t.crouch = HIP_H - pelvisY;
  // lean into the turn (+ torsoRoll = left; steer + = right), more with speed
  const lean = -steer * (0.06 + 0.16 * spd);
  t.rootPitch = t.rootRoll = 0;
  t.pelvisYaw = 0;
  t.torsoYaw = 0;
  t.footPitch = 0;
  t.footL = t.footR = 0;
  if (role === 0) {
    t.torsoPitch = 0.3 + 0.12 * spd;
    t.torsoRoll = lean;
    t.headPitch = -t.torsoPitch * 0.75;
    t.headYaw = steer * 0.25;
  } else {
    t.torsoPitch = 0.16 + 0.06 * spd;
    t.torsoRoll = lean * 0.7;
    t.headPitch = -0.05;
    t.headYaw = Math.sin(o.time * 0.4 + seed * 3) * 0.35; // looking round the driver
  }
  // feet on the running boards, a bit ahead of the hips (passenger: further back)
  const footZ = role === 0 ? rootZ - 0.08 : Math.min(0.85, rootZ + 0.05);
  for (const s of [-1, 1]) legIK(t, s, rx(s * BOARD_X), ry(BOARD_Y + ANKLE_UP) - pelvisY, rz(footZ));
  // hands
  if (role === 0) {
    const th = -steer * 0.5; // handlebar yaw (src/drive/index.ts place(): frontWheels rotation.y)
    const c = Math.cos(th),
      sn = Math.sin(th);
    for (const s of [-1, 1]) {
      const gx = s * GRIP[0] - BAR_PIVOT[0],
        gz = GRIP[2] - BAR_PIVOT[2];
      const x = BAR_PIVOT[0] + gx * c + gz * sn,
        z = BAR_PIVOT[2] - gx * sn + gz * c;
      armIK(t, s, rx(x), ry(GRIP[1]) - pelvisY, rz(z), o.bulk);
    }
  } else {
    // hands round the driver's waist (the driver's pelvis sits at SLED_ANCHOR[0])
    const dz = SLED_ANCHOR[0][1];
    for (const s of [-1, 1]) armIK(t, s, rx(s * 0.2), ry(SEAT_TOP + 0.3) - pelvisY, rz(dz + 0.1), o.bulk);
  }
  t.skis = 0;
  t.poles = false;
  return t;
}

/** Kick sled: standing on the runners, both hands on the handlebar, a kick now and then. Overwrites the pose. */
export function kickSledPose(t: Pose, speed: number, time: number): Pose {
  idlePose(t, time, 5, 0);
  t.torsoPitch = 0.3;
  t.shL = t.shR = 1.1;
  t.elbowL = t.elbowR = 0.5;
  const kick = Math.max(0, Math.sin(time * 2.4)) * Math.min(1, Math.abs(speed) / 3);
  t.hipR = -0.5 * kick;
  t.kneeR = 0.4 * kick;
  t.skis = 0;
  t.poles = false;
  return t;
}
export { legIK as rideLegIK, armIK as rideArmIK }; // (ride) reused by the reindeer rider (src/player/reindeerRidePose.ts)
