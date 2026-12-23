import * as THREE from "three";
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
type Spot = { x: number; y: number; z: number };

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

/** Where the body of whoever rides a snowmobile or kick sled is drawn from. */
export function sledSeat<T extends Spot>(c: Placed & { kind: VehicleKind }, seat: number, out: T): T {
  const seats = RIDE_SEATS[c.kind];
  const [right, ahead, up] = seats[Math.max(0, Math.min(seats.length - 1, seat))];
  return onTilted(c, right, up + seatLift(c.kind, seat), -ahead, out);
}

export function leanWith(c: Placed, pose: { rootPitch: number; rootRoll: number }): void {
  pose.rootPitch = c.pitch ?? 0;
  pose.rootRoll = c.roll ?? 0;
}

/** Seats a figure that is already turned by `turned` inside its own object. */
export function seatOnSled(figure: THREE.Object3D, c: Placed & { kind: VehicleKind }, seat: number, turned: number): void {
  sledSeat(c, seat, figure.position);
  TILTED.setFromEuler(E.set(c.pitch ?? 0, c.yaw, c.roll ?? 0, "YXZ"));
  figure.quaternion.copy(TILTED).multiply(UNTURN.setFromAxisAngle(UP, -turned));
}
