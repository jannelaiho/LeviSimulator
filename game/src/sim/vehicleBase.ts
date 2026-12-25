import { type Outline, outlineOf } from "./vehicleOutline";
import type { DriveState, VehicleKind, VehicleState } from "./driveTypes";
import type { SimState } from "./types";

export interface VehicleSpec {
  name: string;
  len: number;
  wid: number;
  maxV: number;
  accel: number;
  brake: number;
  maxRev: number;
  steer: number;
  wheelbase: number;
  grip: number;
  offroad: "stuck" | "ok" | "slow" | "tank";
  licence: boolean;
  enclosed: boolean;
}

export const VEHICLE_SPECS: Record<VehicleKind, VehicleSpec> = {
  car: {
    name: "Volvoo 245 Polar Estate",
    len: 4.4,
    wid: 1.8,
    maxV: 36,
    accel: 3.6,
    brake: 3.4,
    maxRev: 6,
    steer: 0.55,
    wheelbase: 2.7,
    grip: 3.2,
    offroad: "stuck",
    licence: true,
    enclosed: true,
  },
  van: {
    name: "Fordson Transitti",
    len: 4.8,
    wid: 1.9,
    maxV: 31,
    accel: 2.8,
    brake: 3.0,
    maxRev: 5,
    steer: 0.5,
    wheelbase: 3.1,
    grip: 2.8,
    offroad: "stuck",
    licence: true,
    enclosed: true,
  },
  taxi: {
    name: "Mersedes E-Taksi",
    len: 4.6,
    wid: 1.85,
    maxV: 38,
    accel: 3.9,
    brake: 3.6,
    maxRev: 6,
    steer: 0.55,
    wheelbase: 2.9,
    grip: 3.3,
    offroad: "stuck",
    licence: true,
    enclosed: true,
  },
  pickup: {
    name: "Toyoda Hilux-ish",
    len: 5.2,
    wid: 1.9,
    maxV: 34,
    accel: 3.4,
    brake: 3.4,
    maxRev: 6,
    steer: 0.5,
    wheelbase: 3.1,
    grip: 3.6,
    offroad: "slow",
    licence: true,
    enclosed: true,
  },
  police: {
    name: "Poliisi van",
    len: 5.0,
    wid: 1.95,
    maxV: 40,
    accel: 4.0,
    brake: 4.0,
    maxRev: 6,
    steer: 0.5,
    wheelbase: 3.2,
    grip: 3.6,
    offroad: "stuck",
    licence: true,
    enclosed: true,
  },
  snowmobile: {
    name: "Linksi 600 snowmobile",
    len: 2.9,
    wid: 1.1,
    maxV: 17,
    accel: 4.2,
    brake: 4.5,
    maxRev: 3,
    steer: 0.6,
    wheelbase: 1.7,
    grip: 4.5,
    offroad: "ok",
    licence: true,
    enclosed: false,
  },
  kicksled: {
    name: "Potkukelkka (kick sled)",
    len: 2.0,
    wid: 0.6,
    maxV: 7,
    accel: 1.5,
    brake: 2.5,
    maxRev: 0.6,
    steer: 0.5,
    wheelbase: 1.4,
    grip: 6,
    offroad: "slow",
    licence: false,
    enclosed: false,
  },
  snowcat: {
    name: "PisteBullie 600 groomer",
    len: 6.5,
    wid: 4.2,
    maxV: 6.5,
    accel: 1.6,
    brake: 4,
    maxRev: 3,
    steer: 0.0,
    wheelbase: 3.5,
    grip: 9,
    offroad: "tank",
    licence: true,
    enclosed: true,
  },
};

export const VEHICLE_PAD_M = 0.35;

export function newDriveState(): DriveState {
  return {
    vehicles: [],
    current: -1,
    nextId: 1,
    taken: [],
    skis: null,
    licenceBanDay: 0,
    heat: 0,
    police: null,
    taxi: null,
    chaser: null,
    trail: [],
    trailT: 0,
    policeCd: 20,
    msgCd: 0,
    rentalNagged: false,
    seeded: false,
    drunkWarned: false,
  };
}

export function driveOf(s: SimState): DriveState {
  const st = s as SimState & { drive?: DriveState };
  if (!st.drive) st.drive = newDriveState();
  return st.drive;
}

/** Still sliding or tumbling. A vehicle that came to rest on its side can keep `loose`, so that alone says nothing. */
export const isMoving = (v: VehicleState): boolean => !v.flip?.rest && (Math.abs(v.speed) > 0.1 || !!v.loose || !!v.rolling || !!v.air || !!v.flip);

export function pushOffVehicle(
  q: Pick<VehicleState, "kind" | "x" | "z" | "yaw"> & { color?: string },
  pos: { x: number; z: number },
  pad: number,
  outline: Outline = outlineOf(q.kind, q.color ?? ""),
): boolean {
  const [half, nose, tail] = outline;
  const dx = pos.x - q.x,
    dz = pos.z - q.z;
  const fx = -Math.sin(q.yaw),
    fz = -Math.cos(q.yaw);
  const lf = dx * fx + dz * fz - (nose - tail) / 2;
  const lr = dx * Math.cos(q.yaw) - dz * Math.sin(q.yaw);
  const front = (nose + tail) / 2 + pad - Math.abs(lf),
    side = half + pad - Math.abs(lr);
  if (front <= 0 || side <= 0) return false;
  if (front < side) {
    const push = front * Math.sign(lf || 1);
    pos.x += fx * push;
    pos.z += fz * push;
  } else {
    const push = side * Math.sign(lr || 1);
    pos.x += Math.cos(q.yaw) * push;
    pos.z += -Math.sin(q.yaw) * push;
  }
  return true;
}
