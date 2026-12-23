import * as THREE from "three";
import type { Doorway } from "../drive/vehicleLook";
import type { VehicleKind } from "../sim/driveTypes";
import { RIDE_SEATS } from "../sim/vehicle";
import { KICKSLED_ANCHOR, SLED_ANCHOR } from "./ridePose";

/** Where a vehicle's model stands and how it lies on the snow, its angles as in its own "YXZ" rotation. */
export interface Placed {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch?: number;
  roll?: number;
}
/** A vehicle somebody sits in. */
export interface Seated extends Placed {
  kind: VehicleKind;
  /** A car's own seat rows; without them the seats of its kind count. */
  seatZ?: readonly [number, number];
  /** How far `y` is above where the model stands. */
  seatUp?: number;
  /** None on a vehicle that is open all round; undefined where there is no way in now. */
  doors?: readonly Doorway[];
}
type Spot = { x: number; y: number; z: number };

export const newSeated = (): Seated => ({ kind: "car", x: 0, y: 0, z: 0, yaw: 0 });

export function copySeated(c: Seated, out: Seated): void {
  out.kind = c.kind;
  out.x = c.x;
  out.y = c.y;
  out.z = c.z;
  out.yaw = c.yaw;
  out.pitch = c.pitch;
  out.roll = c.roll;
  out.seatZ = c.seatZ;
  out.seatUp = c.seatUp;
  out.doors = c.doors;
}

/** A figure in a car stands this much above the car's own `y`. */
export const CAR_LIFT = 0.25;

/** `seatUp` of a car whose shape has its driver's seat at `seatY`. */
export const seatUpOf = (seatY: number): number => seatY - 0.97;

const KICKSLED_PASSENGER_LIFT = 0.35;

const E = new THREE.Euler();
const V = new THREE.Vector3();
const TILTED = new THREE.Quaternion();
const UNTURN = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

export const isSled = (kind: VehicleKind | null | undefined): kind is "snowmobile" | "kicksled" => kind === "snowmobile" || kind === "kicksled";

const seatLift = (kind: VehicleKind, seat: number): number =>
  kind === "snowmobile" ? SLED_ANCHOR[seat > 0 ? 1 : 0][0] : seat > 0 ? KICKSLED_PASSENGER_LIFT : KICKSLED_ANCHOR[0];

/** Moves a point given in a tilted vehicle's own metres (right, up, back) out into the world. */
export function onTilted<T extends Spot>(c: Placed, right: number, up: number, back: number, out: T): T {
  V.set(right, up, back).applyEuler(E.set(c.pitch ?? 0, c.yaw, c.roll ?? 0, "YXZ"));
  out.x = c.x + V.x;
  out.y = c.y + V.y;
  out.z = c.z + V.z;
  return out;
}

/** Where the body of whoever sits in a vehicle is drawn from. */
export function seatAt<T extends Spot>(c: Seated, seat: number, out: T): T {
  const seats = RIDE_SEATS[c.kind] ?? RIDE_SEATS.car;
  const [right, ahead, up] = seats[Math.max(0, Math.min(seats.length - 1, seat))];
  if (isSled(c.kind)) return onTilted(c, right, up + seatLift(c.kind, seat), -ahead, out);
  const raised = c.seatUp ?? 0;
  const back = c.seatZ ? (seat < 2 ? c.seatZ[0] - 0.2 : c.seatZ[1] - 0.4) : -ahead;
  onTilted(c, right, raised + CAR_LIFT + (c.seatZ ? 0 : up), back, out);
  out.y -= raised;
  return out;
}

export function leanWith(c: Placed, pose: { rootPitch: number; rootRoll: number }): void {
  pose.rootPitch = c.pitch ?? 0;
  pose.rootRoll = c.roll ?? 0;
}

/** Seats a figure that is already turned by `turned` inside its own object. */
export function seatFigure(figure: THREE.Object3D, c: Seated, seat: number, turned: number): void {
  seatAt(c, seat, figure.position);
  TILTED.setFromEuler(E.set(c.pitch ?? 0, c.yaw, c.roll ?? 0, "YXZ"));
  figure.quaternion.copy(TILTED).multiply(UNTURN.setFromAxisAngle(UP, -turned));
}
