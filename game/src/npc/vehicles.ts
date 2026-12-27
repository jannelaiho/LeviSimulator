import { calmMotion } from "../comfort/motion";
import { seatAt, seatUpOf } from "../player/vehicleSeat";
import { nightNow } from "../render/weather";
import { beamTexture } from "../render/beamTexture";
import * as THREE from "three";
import { quality } from "../render/quality";
import { groundShade } from "../drive/groundShade";
import {
  lampGlow,
  paintForVariant,
  pushLamps,
  shapeFoot,
  mergeParts,
  paintMaterial,
  roleClass,
  vehicleLighting,
  vehicleShape,
  VMAT,
  VMAT_ROWS,
  wheelGeos,
  type ShapeKind,
  type VPart,
} from "../drive/vehicleLook";
import { newMotion, stepMotion, type BodyMotion } from "../drive/bodyMotion";
import { vehicleAir } from "../fx/vehicleAir";
import { LAMP_ID, lampStateMaterial } from "../drive/lampState";
import type { BuildingData, World } from "../types";
import { pointInPolygon } from "../world/util";
import { carRidePose, sledRidePose, SLED_ANCHOR } from "../player/ridePose";
import { boxPush, PUSH_REACH_M } from "./boxPush";
import type { CarFoot, CarSpot } from "./steerClear";
import { type AllFields, withDecimals, lodFor, spawnHidden, unseen, type Body, type Ctx } from "./common";
import { makeLook } from "./look";
import { newPose, type Look } from "./rig";
import { copyCursor, RoadNet, type Cursor } from "./roads";
import { angDiff, clamp, hash01, Rng } from "./rng";
import {
  CORNER_BRAKE,
  Fleet,
  hourTraffic,
  nextCorner,
  LOOK_STEP_M,
  PULL_AWAY,
  waysFor,
  type Corner,
  type FleetEnv,
  type Near,
  type Slot,
} from "./trafficFleet";
import { trafficCrowdAt, trafficSpeedAt, wxCrowd } from "../weather/runtime";
import { wx } from "../weather/state";
import { TIME_SCALE } from "../sim/state";
import { dist2 } from "../sim/dist";
import { pushOutline, type Solid } from "../sim/vehicleOutline";
import { bodyFills, obbContact, type Body as CarBody } from "../sim/carPhysics";
import { inTree } from "../world/trunks";
import { Crossings, WAY_STEP_M, WAY_STEPS } from "./crossings";
import { TeamWay } from "./teamWay";
import { Trail } from "./trail";
import { groomLine, type GroomLine } from "./groomLine";
import { artMaterial } from "../art/hooks";

type VType = 0 | 1 | 2 | 3 | 4 | 5 | 6;
const CAP = [34, 8, 4, 10, 2, 6, 2];
const MAX_VEHICLES = 36;
const DRAWN_CAP = [34, 8, 1, 10, 1, 6, 2];
const MAX_GROOMERS = 5;
const GROOM_NOSE_M = 4;
const GROOM_HALF_M = 2.4;
/** seed of the shared traffic fleet: the same on every client */
const FLEET_SEED = 0x7eaf1c;
const SPAWN_R = 500;
const DESPAWN_R = 640;
const LEN = [4.4, 4.6, 12, 2.9, 8, 6.5, 5.2];
const TRAFFIC_WID = [1.8, 1.85, 2.55, 1.1, 2.5, 4.2, 2.0];
let FOOT: [number, number, number][] = [
  [0.9, 2.3, 2.26],
  [0.93, 2.38, 2.35],
  [1.28, 6.51, 6.13],
  [0.53, 1.5, 1.46],
  [1.3, 5.57, 3.99],
  [2.1, 3.28, 4.13],
  [0.99, 2.6, 2.55],
];
export interface SolidCar {
  speed?: number;
  x: number;
  z: number;
  yaw: number;
  kind: string;
  color: string;
}
const rowOf = (v: Vehicle): number => (v.type === 0 && v.style !== undefined ? STYLE_ROW[v.style] : v.type);
const footOf = (v: Vehicle): [number, number, number] => FOOT[rowOf(v)];
function sweep(
  ax: number,
  az: number,
  ayaw: number,
  fa: [number, number, number],
  bx: number,
  bz: number,
  byaw: number,
  fb: [number, number, number],
  side: number,
): number {
  const afx = -Math.sin(ayaw),
    afz = -Math.cos(ayaw),
    bfx = -Math.sin(byaw),
    bfz = -Math.cos(byaw);
  const aoff = (fa[1] - fa[2]) / 2,
    boff = (fb[1] - fb[2]) / 2;
  const cax = ax + afx * aoff,
    caz = az + afz * aoff,
    cbx = bx + bfx * boff,
    cbz = bz + bfz * boff;
  const ahl = (fa[1] + fa[2]) / 2,
    ahw = fa[0] + side,
    bhl = (fb[1] + fb[2]) / 2,
    bhw = fb[0];
  let lo = -1e9,
    hi = 1e9;
  for (let i = 0; i < 4; i++) {
    const nx = i === 0 ? afx : i === 1 ? -afz : i === 2 ? bfx : -bfz,
      nz = i === 0 ? afz : i === 1 ? afx : i === 2 ? bfz : bfx;
    const R =
      ahl * Math.abs(afx * nx + afz * nz) + ahw * Math.abs(-afz * nx + afx * nz) + bhl * Math.abs(bfx * nx + bfz * nz) + bhw * Math.abs(-bfz * nx + bfx * nz);
    const d0 = (cbx - cax) * nx + (cbz - caz) * nz;
    const k = afx * nx + afz * nz;
    if (Math.abs(k) < 1e-6) {
      if (Math.abs(d0) > R) return 40;
      continue;
    }
    const s0 = (d0 - R) / k,
      s1 = (d0 + R) / k;
    lo = Math.max(lo, Math.min(s0, s1));
    hi = Math.min(hi, Math.max(s0, s1));
    if (lo > hi) return 40;
  }
  if (hi < 0) return 40;
  return Math.min(40, Math.max(0, lo));
}
interface Placed {
  x: number;
  z: number;
  yaw: number;
}
const SWEEP_FAR_M = 50;
function freeBefore(v: Placed, foot: [number, number, number], o: Placed, other: [number, number, number], free: number): number {
  if (Math.abs(o.x - v.x) > SWEEP_FAR_M || Math.abs(o.z - v.z) > SWEEP_FAR_M) return free;
  return Math.min(free, sweep(v.x, v.z, v.yaw, foot, o.x, o.z, o.yaw, other, 0.3));
}
export interface PropVehicle {
  active: boolean;
  type: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  v: number;
  r: number;
  color: THREE.Color;
  braking?: boolean;
  hazard?: boolean;
  motion?: BodyMotion;
  honkT: number;
  /** the player's car never knocks it about (src/drive/crash.ts) */
  fixed: true;
  box: [number, number, number];
  /** A stretch of the other lane it needs to get past something: oncoming cars wait before it. */
  passing?: Pick<PropVehicle, "x" | "z" | "yaw" | "box"> | null;
  /** A bus that is about to stop, though it still rolls. */
  willStop?: boolean;
  /** Where the vehicle is that a bus stands nose to nose with, and for how many seconds: that one backs off. */
  readonly heldBy?: { x: number; z: number; for: number };
  /** Puts `out` where it will be that many metres on: cars let it cross their way. */
  readonly wayAt?: (metres: number, out: { x: number; z: number; yaw: number }) => void;
}
/** Every vehicle that is not one of the traffic is made here, so that all are the same kind of object to the browser: see `AllFields`. */
export function propVehicle(type: number, color: THREE.Color, box: [number, number, number], own: Partial<PropVehicle> = {}): PropVehicle {
  const prop: Required<{ [K in keyof PropVehicle]: unknown }> & PropVehicle = {
    active: false,
    type,
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    pitch: 0,
    v: 0,
    r: 2.5,
    color,
    box,
    honkT: 0,
    fixed: true,
    braking: false,
    hazard: false,
    motion: undefined,
    passing: undefined,
    heldBy: undefined,
    wayAt: undefined,
    willStop: undefined,
    ...own,
  };
  return withDecimals(prop, ["type"]);
}
const lampState = new THREE.Color();
/** What the lamp material reads from an instance's colour: brake lamps, left and right blinker. */
function lampsOf(braking: boolean, left: boolean, right: boolean, on: boolean, dark: number): THREE.Color {
  const amber = on ? BLINK_ON : BLINK_OFF;
  const unlit = 1 - (1 - BLINK_OFF) * dark;
  return lampState.setRGB(braking ? BRAKE_K : 1, left ? amber : unlit, right ? amber : unlit);
}
const BRAKE_K = 2.6;
const BLINK_ON = 1.9;
const BLINK_OFF = 0.3;
const BLINKS_PER_S = 1.5;
export interface RunLine {
  pts: Float32Array;
  n: number;
  cx: number;
  cz: number;
  rad: number;
}

const ROWS: [ShapeKind, number][] = [
  ["car", 10],
  ["taxi", 1],
  ["bus", 1],
  ["snowmobile", 1],
  ["plow", 1],
  ["snowcat", 1],
  ["police", 1],
  ["car", 8],
  ["car", 1],
  ["car", 11],
  ["car", 20],
  ["car", 21],
  ["car", 6],
  ["car", 7],
  ["pickup", 1],
  ["van", 1],
];
const STYLE_ROW = [7, 8, 0, 9, 10, 11, 12, 13, 14, 15];
const STYLE_SPAWN = [0.14, 0.26, 0.43, 0.58, 0.68, 0.76, 0.82, 0.86, 0.93, 1];
const NROWS = ROWS.length;
const BUS_ROW_CAP = 6;
const ROW_CAP = [...CAP.map((n, t) => (t === 2 ? BUS_ROW_CAP : n)), 12, 12, 12, 12, 12, 12, 12, 12, 12];
let TSHAPES: ReturnType<typeof vehicleShape>[] = [];
/** Where the driver of each row sits, null behind windows nobody can see through. */
let DRIVER_AT: (THREE.Vector3 | null)[] = [];
function driverSeat(kind: ShapeKind, { seatY: y, seatZ }: ReturnType<typeof vehicleShape>): THREE.Vector3 | null {
  if (y === undefined || (kind !== "car" && kind !== "taxi" && kind !== "pickup")) return null;
  const seatUp = seatUpOf(y);
  return seatAt({ x: 0, y: seatUp, z: 0, yaw: 0, kind, seatZ, seatUp }, 0, new THREE.Vector3());
}
function vehicleGeos(): THREE.BufferGeometry[][] {
  TSHAPES = ROWS.map(([k, v]) => vehicleShape(k, v));
  FOOT = TSHAPES.map((sh) => sh.foot!);
  DRIVER_AT = ROWS.map(([kind], i) => driverSeat(kind, TSHAPES[i]));
  return ROWS.map(([k, v]) => {
    const sh = vehicleShape(k, v);
    const groups: VPart[][] = [[], [], [], []];
    for (const p of sh.parts) {
      const c = roleClass(p.role);
      groups[c === "paint" ? 0 : c === "light" ? 2 : c === "glass" ? 3 : 1].push(p);
    }
    return groups.map((g, i) => mergeParts(i === 2 ? g.map((p) => withLampId(p, sh.W)) : g) ?? new THREE.BufferGeometry());
  });
}

const LOWEST_BEACON_M = 1.8;
/** The lamp material finds the brake lamps and blinkers by the number in `dirt`, which means nothing on a lamp. */
function withLampId(p: VPart, width: number): VPart {
  p.geo.computeBoundingBox();
  const { min, max } = p.geo.boundingBox!;
  const x = (min.x + max.x) / 2;
  const blinker = p.role === "amber" && Math.abs(x) > width / 4 && min.y < LOWEST_BEACON_M;
  const id = p.role === "tail" ? LAMP_ID.tail : blinker ? (x < 0 ? LAMP_ID.left : LAMP_ID.right) : LAMP_ID.steady;
  const geo = p.geo.clone();
  geo.setAttribute("dirt", new THREE.BufferAttribute(new Float32Array(geo.getAttribute("position").count).fill(id), 1));
  return { geo, role: p.role };
}

type Rim = ReturnType<typeof vehicleShape>["rim"];
const RIMS: readonly Rim[] = ["alloy", "steel", "truck"];
const WHEEL_CAP = 200;
/** One wheel a metre in radius and a metre wide for each kind of rim; every wheel in traffic is one of these, scaled. */
function unitWheel(rim: Rim): THREE.BufferGeometry {
  const { tyre, rim: disc } = wheelGeos(UNIT_WHEEL.r, UNIT_WHEEL.w, 1, rim);
  return mergeParts([
    { geo: tyre, role: "tyre" },
    { geo: disc, role: "rim" },
  ])!.scale(1 / UNIT_WHEEL.w, 1 / UNIT_WHEEL.r, 1 / UNIT_WHEEL.r);
}
const UNIT_WHEEL = { r: 0.34, w: 0.22 };

export interface TrafficCar {
  readonly active: boolean;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly v: number;
  readonly type: number;
}

export interface NpcTrafficCar {
  active: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  v: number;
  r: number;
  type: number;
  style?: number;
  color?: { getHexString(): string };
  wreck?: NpcWreck | null;
  look?: Look | null;
  /** The driver has climbed out. */
  empty?: boolean;
  fixed?: boolean;
  box?: [number, number, number];
}

interface Vehicle extends Body, NpcTrafficCar {
  active: boolean;
  type: VType;
  cur: Cursor;
  v: number;
  vmax: number;
  yaw: number;
  pitch: number;
  color: THREE.Color;
  look: Look | null;
  honkT: number;
  stopT: number;
  braking?: boolean;
  style?: number;
  run: number;
  s: number;
  wreck?: NpcWreck | null;
  /** the shared fleet slot this car draws (its cursor is the slot's), or -1 (unset: never part of the fleet) */
  slot?: number;
  motion?: BodyMotion;
  /** -1 blinks left, 1 right */
  blink?: -1 | 0 | 1;
  /** The next corner: how far off it is, and the speed to take it at. */
  cornerM?: number;
  cornerV?: number;
  lookT?: number;
  /** Metres to the right of its lane, to get past something that stands in it, and when to look again. */
  aside?: number;
  asideTo?: number;
  clearT?: number;
  own?: Cursor;
  /** Decides where it turns while it has no slot in the shared fleet. */
  turns?: Rng;
  /** Seconds it has stood behind other vehicles. */
  queueT?: number;
  /** Seconds left in which it threads its way out of a jam. */
  threadT?: number;
  trail?: Trail;
  /** Metres it has backed along its trail. */
  backed?: number;
  /** Seconds left in which it stays back and lets a bus by. */
  letByT?: number;
  /** Seconds left of being asked for room by a car that has to back off in front of it. */
  askedT?: number;
  stoodT?: number;
  /** Metres it may drive before the way of a car that goes first, and which car that is: its place in the list, -1 for none. */
  crossM?: number;
  crossBy?: number;
  /** Metres to what is ahead in its own lane, more when that drives on. */
  roomM?: number;
  /** The car it waits for, as `crossBy`. */
  by?: number;
  /** Seconds left in which it goes past cars that wait for it. */
  pastT?: number;
  /** The car that goes past it to undo a ring of cars that wait for each other. */
  passedBy?: Vehicle | null;
  /** Seconds until it may back off again: until then the bus may steer round it. */
  restT?: number;
}
function isNpcVehicle(car: NpcTrafficCar): car is Vehicle {
  return "cur" in car;
}

export interface NpcWreck {
  vx: number;
  vz: number;
  spin: number;
  hold: number;
  towed: boolean;
  dmg: number;
}

const BEACON: Record<number, [number, number, number]> = { 4: [3.0, -2.6, 0], 5: [3.55, -0.2, 0], 6: [2.42, -1.0, 0] };

const PAINTS = [
  "#f2f2f2",
  "#111214",
  "#8a9099",
  "#b8bec6",
  "#2a3f66",
  "#e8e8e8",
  "#c9c9c9",
  "#1f2a36",
  "#5d636b",
  "#f4f4f0",
  "#7a1820",
  "#3a4a3a",
  "#3c4f78",
  "#2a2c30",
].map((h) => new THREE.Color(h));
const tmp = [0, 0, 0, 0];
const scout: Cursor = { r: 0, i: 0, dir: 1, t: 0 };
const scoutRng = new Rng(1);
const corner: Corner = { m: 0, turn: 0, v: 0 };
const HERD_LOOK_M = 40;
const HERD_STEP_M = 1;
const HERD_SIDE_M = 1.8;
const HERD_TURN_M = 3;
/** Slowing for the herd starts early enough for this, in m/s²; a car can brake at 6. */
const HERD_BRAKE = 4.5;
const HERD_LAND_M = 40;
/** Who waits at a gate never counts as standing for the village bus, which would swing round it. */
const GATE_STOP_S = 10;
/** A car's lane this near the middle of the team's way crosses it, or, where it lies aslant to it, this near. */
const CROSS_M = 1.1;
const CROSS_ASLANT_M = 2.2;
const ASLANT_COS = 0.9;
/** With its nose this near, a car clears the way sooner by driving on. */
const CROSSING_M = 0.5;
const WARNED_M = 70;
const WARNED_V = 6;

function freeAt(ox: number, oz: number, vx: number, vz: number, fx: number, fz: number, half: number, w: number, free: number): number {
  const rx = ox - vx,
    rz = oz - vz;
  const along = rx * fx + rz * fz;
  if (along < 0 || along > 40) return free;
  if (Math.abs(rx * -fz + rz * fx) < w) return Math.min(free, along - half);
  return free;
}

function freeOnLine(pts: ArrayLike<number>, n: number, vx: number, vz: number, fx: number, fz: number, half: number, w: number, free: number): number {
  for (let i = 0; i < n; i += 2) free = freeAt(pts[i], pts[i + 1], vx, vz, fx, fz, half, w, free);
  return free;
}
function besideOrAhead(ox: number, oz: number, half: number, x: number, z: number, fx: number, fz: number): boolean {
  const rx = ox - x,
    rz = oz - z;
  const along = rx * fx + rz * fz,
    right = rz * fx - rx * fz;
  return right > 0.3 && right < 3.6 && along > -half - 0.6 && along < half + 3.5;
}
const SLED_YAW = 2.2;
const CLEAR_EVERY_S = 0.25;
const CLEAR_AT_M = [0, 3, 6, 10];
const ASIDE_M = 1.8;
const ASIDE_STEP_M = 0.3;
const TRACK_ASIDE_M = 4;
const ASIDE_MS = 2;
const PROBE = { x: 0, z: 0, yaw: 0 };
/** Who has stood this long behind other vehicles looks along its own bend instead of straight ahead. */
const JAMMED_S = 4;
const THREAD_S = 6;
const THREAD_V = 3;
/** Two that have stood inside each other this long may drive apart within so many metres. */
const PART_AFTER_S = 12;
const PART_M = 7;
const THREAD_MIN_M = 5;
/** Only one car at a time threads its way out within this far. */
const THREAD_ALONE_M = 25;
const THREAD_LOOK_M = 10;
/** The road straight ahead is open this far: it drives on as usual. */
const THREADED_M = 5;
const THREAD_SIDE_M = 0.35;
/** `drive` stops a car 2.2 m short of what is ahead, one that threads its way stops 0.5 m short. */
const THREAD_CLOSER_M = 1.7;
const BACK_V = 1.4;
const BEHIND_M = 1;
const SAME_CAR_M = 1;
const FOLLOWS_RAD = 1.3;
/** A friend may be driving: only the middle of their vehicle is known. */
const FRIEND_HALF_M = 3;
/** How long a car that has backed off waits for the bus to pull away. */
const LET_BY_S = 7;
const ASKED_S = 0.3;
/** It backs on for this long once the bus is free, to leave it some room. */
const BACK_ON_S = 2;
const BACK_AGAIN_S = 30;
const MAX_COACHES = 4;
const CROSS_EVERY_S = 0.2;
const WAY_V = 4;
const RING_AFTER_S = 3;
const GO_PAST_S = 4;
const WAY: Placed[] = Array.from({ length: THREAD_LOOK_M + 1 }, () => ({ x: 0, z: 0, yaw: 0 }));
const CAR_BOX: CarBody = { x: 0, z: 0, yaw: 0, vx: 0, vz: 0, w: 0, m: 1, len: 1, wid: 1 };
const COACH_BOX: CarBody = { ...CAR_BOX };
let SOLID_WORLD: World;
const inSolid = (pos: { x: number; y: number; z: number }, r: number): boolean => SOLID_WORLD.collide(pos as THREE.Vector3, r);
const offRoad: Solid = (pos, r) => {
  const tree = inTree(pos, r);
  return inSolid(pos, r) || tree;
};
const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const P = new THREE.Vector3();
const ONE = new THREE.Vector3(1, 1, 1);
const Mb = new THREE.Matrix4();
const _bm = new THREE.Matrix4();
const _bs = new THREE.Vector3();
const BEACON_CAP = 48;
const WHEEL_M = new THREE.Matrix4();
const WHEEL_Q = new THREE.Quaternion();
const WHEEL_E = new THREE.Euler();
const WHEEL_AT = new THREE.Vector3();
const WHEEL_S = new THREE.Vector3();
const BODY_MATRIX = new THREE.Matrix4();
/** The body tips about a line this high above the road. */
const TIP_Y = 0.35;
const LONG_SOFTNESS = 0.6;
const LOOK_EVERY_S = 0.3;
const LOOK_FAR_M = 40;
const ROUND_ANGLE = 0.12;
const DRIVER_SEEN_M = 60;
const BLUE_ON = new THREE.Color(0.3, 0.5, 4),
  BLUE_OFF = new THREE.Color(0.05, 0.08, 0.4);
const ORANGE_ON = new THREE.Color(4, 1.6, 0.1),
  ORANGE_OFF = new THREE.Color(0.4, 0.15, 0.02);

const PASS_M = 0.65;
const BODY_M = 0.3;
const LONG_PASS_M = 0.95;
const LONG_NOSE_M = 5;
/** No vehicle further off than this is any reason to step aside. */
const REACH_FAR_M = 56;
const tooFarToReach = (v: { x: number; z: number }, px: number, pz: number): boolean => Math.abs(v.x - px) > REACH_FAR_M || Math.abs(v.z - pz) > REACH_FAR_M;
/** How far out from the middle of their road, `room` at most, a walker steps for a car: 0 when that would put them in its way. */
function sideReach(
  v: { x: number; z: number; yaw: number; v: number },
  foot: readonly number[],
  side: number,
  room: number,
  x: number,
  z: number,
  nx: number,
  nz: number,
  px: number,
  pz: number,
  dx: number,
  dz: number,
): number {
  const ax = v.x - px,
    az = v.z - pz;
  const long = foot[1] > LONG_NOSE_M;
  const pass = long ? LONG_PASS_M : PASS_M;
  const along = ax * dx + az * dz;
  const gone = ax * Math.sin(v.yaw) + az * Math.cos(v.yaw) < 0;
  const closing = (gone && long ? 0 : Math.abs(v.v) * (long ? 3.5 : 1.6)) + 3 + foot[1];
  if (Math.abs(along) > closing) return 0;
  const heading = Math.abs(-Math.sin(v.yaw) * dx - Math.cos(v.yaw) * dz);
  if (heading < 0.8) return 0;
  const out = (v.x - x) * nx + (v.z - z) * nz;
  if (out <= 0 || out - foot[0] - pass >= side) return 0;
  const clears = out + foot[0] + BODY_M <= room;
  return clears || side >= out ? Math.min(out + foot[0] + pass, room) : 0;
}

const CROSSING_STEP_M = 0.5;
/** Whether a piece of road runs through a house. It asks the map alone, which is the same for every player. */
function houseCrossings(houses: readonly BuildingData[]): (ax: number, az: number, bx: number, bz: number) => boolean {
  const boxes = houses.map(({ points }) => new THREE.Box2().setFromPoints(points.map(([x, z]) => new THREE.Vector2(x, z))));
  return (ax, az, bx, bz) => {
    const n = Math.ceil(dist2(bx - ax, bz - az) / CROSSING_STEP_M);
    for (let h = 0; h < boxes.length; h++) {
      const { min, max } = boxes[h];
      if (Math.max(ax, bx) < min.x || Math.min(ax, bx) > max.x || Math.max(az, bz) < min.y || Math.min(az, bz) > max.y) continue;
      for (let i = 0; i <= n; i++) if (pointInPolygon(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n, houses[h].points)) return true;
    }
    return false;
  };
}

export type RoadShut = (x: number, z: number, yaw: number) => boolean;

/** `turn` is radians a second to the left; forward is (-sin yaw, -cos yaw). */
export function drivePosed(v: { x: number; z: number; yaw: number; v: number }, turn: number, dt: number): void {
  v.yaw += turn * dt;
  v.x -= Math.sin(v.yaw) * v.v * dt;
  v.z -= Math.cos(v.yaw) * v.v * dt;
}

export class Vehicles {
  private shut: RoadShut | null = null;

  /** Takes off every car that `shut` is true for, and lets none appear there until the road is opened with null. */
  closeRoad(shut: RoadShut | null): void {
    this.shut = shut;
    if (!shut) return;
    for (const car of this.list) {
      if (!car.active || !shut(car.x, car.z, car.yaw)) continue;
      if (car.slot! >= 0) {
        if (this.fleet) this.fleet.slots[car.slot!].held = false;
        this.detach(car);
      }
      car.active = false;
      car.wreck = null;
    }
  }

  roomAhead(v: PropVehicle, reach: number): number {
    let free = reach;
    for (const o of this.list) if (o.active) free = Math.min(free, this.roomTo(v, o, footOf(o), reach));
    for (const o of this.groomers) if (o.active) free = Math.min(free, this.roomTo(v, o, FOOT[5], reach));
    if (this.police) free = Math.min(free, this.roomTo(v, this.police, FOOT[6], reach));
    for (const o of this.props) if (o !== v && o.active) free = Math.min(free, this.roomTo(v, o, o.box, reach));
    return free;
  }

  private roomTo(v: PropVehicle, o: NpcTrafficCar, foot: [number, number, number], reach: number): number {
    if (Math.abs(o.x - v.x) > reach + 10 || Math.abs(o.z - v.z) > reach + 10) return reach;
    if (o.v > 0.3 && Math.abs(angDiff(v.yaw, o.yaw)) > 2.4) return reach;
    return sweep(v.x, v.z, v.yaw, v.box, o.x, o.z, o.yaw, foot, 0.3);
  }

  activeTrafficCars(out: NpcTrafficCar[] = []): NpcTrafficCar[] {
    // cut only at the end: a list emptied first gives its memory back, and needs new memory in every frame
    let n = 0;
    for (const car of this.list) if (car.active) out[n++] = car;
    for (const car of this.groomers) if (car.active) out[n++] = car;
    if (this.police) out[n++] = this.police;
    for (const car of this.props) if (car.active) out[n++] = car;
    out.length = n;
    return out;
  }

  crashTrafficCar(car: NpcTrafficCar, vx: number, vz: number, spin: number, hold: number, towed: boolean, dmg: number): boolean {
    if (!isNpcVehicle(car)) return false;
    this.crashCar(car, vx, vz, spin, hold, towed, dmg);
    return true;
  }
  readonly group = new THREE.Group();
  readonly net: RoadNet;
  private snowNet: RoadNet;
  private list: Vehicle[] = [];
  private meshes: THREE.InstancedMesh[][] = [];
  readonly beams: THREE.InstancedMesh;
  private beamMat: THREE.MeshBasicMaterial;
  private readonly lampMat: THREE.MeshBasicMaterial;
  private rng: Rng;
  private near: number[] = [];
  private snowNear: number[] = [];
  private nearX = 1e9;
  private nearZ = 1e9;
  private riderPose = newPose();
  private groomers: Vehicle[] = [];
  private runs: RunLine[] = [];
  private beacons: THREE.InstancedMesh;
  private readonly wheels: THREE.InstancedMesh[] = [];
  private readonly rowCount = new Int32Array(NROWS);
  private readonly all: Vehicle[] = [];
  private readonly wheelCount = RIMS.map(() => 0);
  private readonly driverPose = newPose();
  private extras: { t: VType; m: THREE.Matrix4; color: THREE.Color; prop?: PropVehicle }[] = [];
  private extraPool: THREE.Matrix4[] = [];
  /** drivable / parked cars traffic must not drive into (set every frame by src/drive via npcBridge) */
  solids: readonly SolidCar[] = [];
  readonly props: PropVehicle[] = [];
  police: Vehicle | null = null;
  private posed: Vehicle | null = null;
  private posedTurn = 0;
  onHonk: ((x: number, y: number, z: number, text: string) => void) | null = null;
  clock: (() => number) | null = null;
  /** game time (minutes) at fleet clock t0, the same on every client; null = from the local world time */
  gameAt: ((t0: number) => number) | null = null;
  readonly others: number[] = [];
  readonly fixed: number[] = [];
  readonly herd: number[] = [];
  /** Where a lane is shut for a while, as x and z: the village buses, which others make room for, drive on. */
  readonly gates: number[] = [];
  /** Who drives across it waits; a car in its own lane passes beside it. */
  readonly team = new TeamWay();
  /** x, z pairs: places drivers have been warned about, where they slow down */
  readonly warned: number[] = [];
  private readonly crossings = new Crossings(MAX_VEHICLES + MAX_COACHES);
  private crossT = 0;
  private gapBy = -1;
  private fleet: Fleet | null = null;
  private fleetT = 0;
  private readonly nearPlayer: Near = { x: 0, z: 0, reach: SPAWN_R };
  private readonly lookRng = new Rng(1);
  private readonly typeCount = [0, 0, 0, 0, 0, 0, 0];
  private readonly fleetEnv: FleetEnv = {
    level: (t0) => {
      const g = this.gameAt ? this.gameAt(t0) : wx.now - (this.fleetT - t0) * TIME_SCALE;
      return hourTraffic(g / 60) * trafficCrowdAt(g);
    },
    speed: (t0) => trafficSpeedAt(this.gameAt ? this.gameAt(t0) : wx.now - (this.fleetT - t0) * TIME_SCALE),
  };

  restartFleet(): void {
    this.fleet?.restart();
  }

  dropFleet(): void {
    for (const v of this.list) this.detach(v);
    this.fleet = null;
  }
  private readonly endTrip = (sl: Slot) => {
    for (const v of this.list) if (v.active && v.slot === sl.k) this.detach(v);
  };

  constructor(
    private world: World,
    seed: number,
  ) {
    this.rng = new Rng(seed);
    this.group.name = "vehicles";
    const throughHouse = houseCrossings(world.features.buildings ?? []);
    this.net = new RoadNet(world.features.roads, ["main", "street"], throughHouse);
    this.snowNet = new RoadNet(world.features.roads, ["track"], throughHouse);
    const geos = vehicleGeos();
    this.lampMat = lampStateMaterial(VMAT.light);
    const mats = [paintMaterial(0xffffff, true), VMAT_ROWS.matte, this.lampMat, VMAT_ROWS.glass];
    for (let t = 0; t < NROWS; t++) {
      const row: THREE.InstancedMesh[] = [];
      for (let k = 0; k < 4; k++) {
        const im = new THREE.InstancedMesh(geos[t][k], mats[k], ROW_CAP[t]);
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        if (k === 0 || k === 2) im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(ROW_CAP[t] * 3), 3);
        im.frustumCulled = false;
        im.count = 0;
        row.push(im);
        this.group.add(im);
      }
      this.meshes.push(row);
    }
    for (const rim of RIMS) {
      const im = new THREE.InstancedMesh(unitWheel(rim), VMAT_ROWS.matte, WHEEL_CAP);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false;
      im.count = 0;
      im.name = `wheels-${rim}`;
      this.wheels.push(im);
      this.group.add(im);
    }
    this.beamMat = new THREE.MeshBasicMaterial({
      map: beamTexture(),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    artMaterial("lampPools", this.beamMat);
    const bg = new THREE.PlaneGeometry(5, 18).rotateX(-Math.PI / 2).translate(0, 0.2, -11);
    this.beams = new THREE.InstancedMesh(bg, this.beamMat, MAX_VEHICLES + MAX_GROOMERS + 3);
    this.beams.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.beams.frustumCulled = false;
    this.beams.count = 0;
    this.beams.renderOrder = 2;
    this.group.add(this.beams);
    this.group.add(lampGlow.points, groundShade.mesh);
    this.beacons = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.16, 0.22, 8), new THREE.MeshBasicMaterial({ toneMapped: false }), BEACON_CAP);
    this.beacons.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(BEACON_CAP * 3), 3);
    this.beacons.frustumCulled = false;
    this.beacons.count = 0;
    this.group.add(this.beacons);
    for (let i = 0; i < MAX_GROOMERS; i++) this.groomers.push(this.blankV());
    for (let i = 0; i < MAX_VEHICLES; i++) this.list.push(this.blankV());
  }

  private blankV(): Vehicle {
    const own: Cursor = { r: 0, i: 0, dir: 1, t: 0 };
    return withDecimals(
      {
        active: false,
        x: 0,
        y: 0,
        z: 0,
        r: 1.6,
        h: 1.8,
        role: "driver",
        type: 0,
        cur: own,
        v: 0,
        vmax: 10,
        yaw: 0,
        pitch: 0,
        color: PAINTS[0],
        look: null,
        honkT: 0,
        stopT: 0,
        run: 0,
        s: 0,
        slot: -1,
        own,
        turns: new Rng(1),
        queueT: 0,
        threadT: 0,
        trail: new Trail(),
        backed: 0,
        letByT: 0,
        askedT: 0,
        restT: 0,
        stoodT: 0,
        crossM: Infinity,
        crossBy: -1,
        roomM: 40,
        pastT: 0,
        by: -1,
        passedBy: null,
        style: undefined,
        empty: false,
        wreck: null,
        motion: undefined,
        braking: false,
        blink: 0,
        cornerM: 0,
        cornerV: undefined,
        lookT: 0,
        aside: 0,
        asideTo: 0,
        clearT: 0,
        fight: undefined,
        friends: undefined,
        drunk: undefined,
        gait: undefined,
        gaitUnit: undefined,
        noTalk: undefined,
        onTalk: undefined,
        holdTalk: undefined,
        react: undefined,
        adopt: undefined,
        fixed: undefined,
        box: undefined,
        kind: undefined,
      } satisfies AllFields<Vehicle>,
      ["type", "run", "slot", "crossBy", "by", "blink"],
    );
  }

  /** Answers the vehicle, which lives until the next call. */
  pose(
    spot: { x: number; z: number; yaw: number } | null,
    as?: { kind?: string; speed?: number; turn?: number },
  ): { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number } | null {
    this.posedTurn = as?.turn ?? 0;
    if (!spot) {
      this.posed = null;
      return null;
    }
    const kind = as?.kind ?? "car";
    const row = ROWS.findIndex(([k]) => k === kind);
    if (row < 0) throw new Error(`no traffic of the kind ${kind}; there is ${[...new Set(ROWS.map(([k]) => k))].join(", ")}`);
    const v = Object.assign(this.blankV(), spot, { active: true, v: as?.speed ?? 0 });
    if (row < LEN.length) v.type = row as VType;
    else v.style = STYLE_ROW.indexOf(row);
    if (as) this.dress(v, new Rng(1));
    this.settlePosed(v);
    this.posed = v;
    return v;
  }

  private settlePosed(v: Vehicle): void {
    const half = LEN[v.type] / 2;
    const fx = -Math.sin(v.yaw) * half,
      fz = -Math.cos(v.yaw) * half;
    const fy = this.world.heightAt(v.x + fx, v.z + fz),
      by = this.world.heightAt(v.x - fx, v.z - fz);
    v.y = (fy + by) / 2;
    v.pitch = Math.atan2(fy - by, half * 2);
  }

  private stepPosed(v: Vehicle, dt: number): void {
    if (!v.v) return;
    drivePosed(v, this.posedTurn, dt);
    this.settlePosed(v);
  }

  setRuns(runs: RunLine[]): void {
    this.runs = runs;
  }

  drawExtra(t: VType, x: number, y: number, z: number, yaw: number, pitch: number, color: THREE.Color): THREE.Matrix4 {
    const m = this.extraPool[this.extras.length] ?? (this.extraPool[this.extras.length] = new THREE.Matrix4());
    E.set(pitch, yaw, 0, "YXZ");
    Q.setFromEuler(E);
    P.set(x, y, z);
    m.compose(P, Q, ONE);
    this.extras.push({ t, m, color });
    return m;
  }

  crashCar(v: Vehicle, vx: number, vz: number, spin: number, hold: number, towed: boolean, dmg: number): void {
    if (v.slot! >= 0 && this.fleet) {
      const sl = this.fleet.slots[v.slot!];
      sl.wrecked = sl.trip;
      sl.held = false;
      this.detach(v);
    }
    this.forgetTrail(v);
    const w = v.wreck;
    if (w) {
      w.vx += vx;
      w.vz += vz;
      w.spin += spin;
      w.hold = Math.max(w.hold, hold);
      w.towed ||= towed;
      w.dmg = Math.min(1, w.dmg + dmg);
    } else v.wreck = { vx, vz, spin, hold, towed, dmg: Math.min(1, dmg) };
    v.v = 0;
  }

  private stepWreck(v: Vehicle, c: Ctx, dt: number): boolean {
    const w = v.wreck!;
    const hs = dist2(w.vx, w.vz);
    const mu = this.world.isOnRoad(v.x, v.z) ? 0.35 : 0.6;
    const hfx = -Math.sin(v.yaw),
      hfz = -Math.cos(v.yaw),
      hrx = Math.cos(v.yaw),
      hrz = -Math.sin(v.yaw);
    let vl = w.vx * hfx + w.vz * hfz,
      vs = w.vx * hrx + w.vz * hrz;
    const dl = mu * 9.81 * 0.8 * dt,
      ds = mu * 9.81 * dt;
    vl = Math.abs(vl) <= dl ? 0 : vl - Math.sign(vl) * dl;
    vs = Math.abs(vs) <= ds ? 0 : vs - Math.sign(vs) * ds;
    w.vx = hfx * vl + hrx * vs;
    w.vz = hfz * vl + hrz * vs;
    v.x += w.vx * dt;
    v.z += w.vz * dt;
    v.yaw += w.spin * dt;
    const dw = ((mu * 9.81 * 1.6) / (LEN[v.type] / 2)) * dt;
    w.spin = Math.abs(w.spin) <= dw ? 0 : w.spin - Math.sign(w.spin) * dw;
    v.v = 0;
    const fx = -Math.sin(v.yaw),
      fz = -Math.cos(v.yaw);
    const half = LEN[v.type] / 2;
    const fy = this.world.heightAt(v.x + fx * half, v.z + fz * half),
      by = this.world.heightAt(v.x - fx * half, v.z - fz * half);
    v.y = (fy + by) / 2;
    v.pitch = Math.atan2(fy - by, half * 2);
    if (hs < 0.2) w.hold -= dt;
    if (w.hold <= 0) {
      if (w.towed) {
        if (unseen(c, v.x, v.y, v.z, 600)) {
          v.active = false;
          v.wreck = null;
          return true;
        }
      } else {
        v.wreck = null;
        v.v = 0;
      }
    }
    c.bodies.push(v);
    return false;
  }

  get groomerCount(): number {
    return this.groomers.filter((g) => g.active).length;
  }

  private readonly groomLines = new Map<number, GroomLine>();
  private groomLineOf(run: number): GroomLine {
    let line = this.groomLines.get(run);
    if (!line) {
      SOLID_WORLD = this.world;
      this.groomLines.set(run, (line = groomLine(this.runs[run], Math.cos(run) * 4, offRoad)));
    }
    return line;
  }

  /** Of two piste machines that have each other ahead, one goes first. */
  private goesFirst(g: Vehicle, o: Vehicle): boolean {
    const metAhead = (g.x - o.x) * -Math.sin(o.yaw) + (g.z - o.z) * -Math.cos(o.yaw) > 0;
    return metAhead && this.groomers.indexOf(g) < this.groomers.indexOf(o);
  }

  private updateGroomers(c: Ctx): void {
    const h = ((c.hour % 24) + 24) % 24;
    const on = (h >= 17 || h < 8 || wx.kind === "powder") && this.runs.length > 0;
    const target = on ? Math.round(MAX_GROOMERS * c.budget) : 0;
    const standing = c.obstacles.length;
    let n = 0;
    for (const g of this.groomers) if (g.active) n++;
    const dt = c.dt;
    for (const g of this.groomers) {
      if (!g.active) {
        if (n >= target) continue;
        for (let tries = 0; tries < 8; tries++) {
          const ri = this.rng.int(this.runs.length);
          const run = this.runs[ri];
          if (dist2(run.cx - c.px, run.cz - c.pz) > 700 + run.rad) continue;
          const line = this.groomLineOf(ri);
          if (line.to - line.from < 40) continue;
          const gs = line.from + (line.to - line.from) * this.rng.range(0.3, 1);
          const gf = clamp(gs / 4, 0, run.n - 1.001),
            gi = Math.floor(gf),
            gt = gf - gi,
            rp = line.pts;
          const sx = rp[gi * 2] + (rp[gi * 2 + 2] - rp[gi * 2]) * gt,
            sz = rp[gi * 2 + 1] + (rp[gi * 2 + 3] - rp[gi * 2 + 1]) * gt;
          if (!c.fill && !spawnHidden(c, sx, this.world.heightAt(sx, sz), sz, 900, 150, 4)) continue;
          g.run = ri;
          g.s = gs;
          g.type = 5;
          g.color = new THREE.Color(this.rng.chance(0.7) ? "#c8141e" : "#f0f0f0");
          g.active = true;
          g.vmax = g.v = this.rng.range(2, 3.2);
          g.yaw = Math.atan2(rp[gi * 2 + 2] - rp[gi * 2], rp[gi * 2 + 3] - rp[gi * 2 + 1]);
          g.role = null;
          g.r = 3;
          g.x = sx;
          g.z = sz;
          g.y = this.world.heightAt(sx, sz);
          n++;
          break;
        }
        continue;
      }
      const run = this.runs[g.run];
      const line = this.groomLineOf(g.run);
      const wayX = -Math.sin(g.yaw),
        wayZ = -Math.cos(g.yaw);
      let free = freeOnLine(c.obstacles, standing, g.x, g.z, wayX, wayZ, GROOM_NOSE_M, GROOM_HALF_M, 40);
      free = freeOnLine(this.fixed, this.fixed.length, g.x, g.z, wayX, wayZ, GROOM_NOSE_M, GROOM_HALF_M, free);
      for (const o of this.groomers)
        if (o !== g && o.active && !this.goesFirst(g, o)) free = freeAt(o.x, o.z, g.x, g.z, wayX, wayZ, GROOM_NOSE_M * 2, GROOM_HALF_M * 2, free);
      g.v += clamp(clamp(free - 2, 0, g.vmax) - g.v, -4 * dt, dt);
      g.s = Math.max(line.from, g.s - g.v * dt);
      const gone = g.s <= line.from || n > target;
      if ((gone && (c.fill || unseen(c, g.x, g.y, g.z, 900))) || dist2(run.cx - c.px, run.cz - c.pz) > 800 + run.rad) {
        g.active = false;
        n--;
        continue;
      }
      let f = g.s / 4;
      f = clamp(f, 0, run.n - 1.001);
      const i = Math.floor(f),
        t = f - i;
      const p = line.pts;
      const x = p[i * 2] + (p[i * 2 + 2] - p[i * 2]) * t,
        z = p[i * 2 + 1] + (p[i * 2 + 3] - p[i * 2 + 1]) * t;
      const yaw = Math.atan2(p[i * 2 + 2] - p[i * 2], p[i * 2 + 3] - p[i * 2 + 1]);
      g.x = x;
      g.z = z;
      g.yaw += angDiff(g.yaw, yaw) * Math.min(1, dt * 1.5);
      const fx = -Math.sin(g.yaw),
        fz = -Math.cos(g.yaw);
      const fy = this.world.heightAt(g.x + fx * 2.5, g.z + fz * 2.5),
        by = this.world.heightAt(g.x - fx * 2.5, g.z - fz * 2.5);
      g.y = Math.max(fy, by) - 0.2;
      g.pitch = Math.atan2(fy - by, 5);
      c.bodies.push(g);
      c.obstacles.push(g.x, g.z);
    }
  }

  get activeCount(): number {
    return this.list.filter((v) => v.active).length;
  }

  trafficAt(x: number, z: number, r: number): TrafficCar | null {
    for (const v of this.list) {
      if (!v.active || v.wreck || v.v < 2) continue;
      const dx = x - v.x,
        dz = z - v.z;
      if (Math.abs(dx) > 9 || Math.abs(dz) > 9) continue;
      const fx = -Math.sin(v.yaw),
        fz = -Math.cos(v.yaw);
      const along = dx * fx + dz * fz,
        side = Math.abs(dx * -fz + dz * fx);
      if (along > 0 && along < LEN[v.type] / 2 + r && side < TRAFFIC_WID[v.type] / 2 + r * 0.6) return v;
    }
    return null;
  }
  busNear(x: number, z: number, r: number): TrafficCar | null {
    let best: TrafficCar | null = null,
      bd = r;
    for (const l of [this.list, this.props] as TrafficCar[][])
      for (const v of l) {
        if (!v.active || v.type !== 2 || Math.abs(v.x - x) > r || Math.abs(v.z - z) > r) continue;
        if ((v as { willStop?: boolean }).willStop && Math.abs(v.v) >= 0.5) continue;
        const d = dist2(v.x - x, v.z - z);
        if (d < bd) (bd = d), (best = v);
      }
    return best;
  }
  static dims(type: number): [number, number] {
    return [LEN[type] ?? 4.4, TRAFFIC_WID[type] ?? 1.8];
  }

  private lane(v: Vehicle, at = v.cur): number {
    if (v.type === 3) return 0.8;
    const least = footOf(v)[0] + 0.5,
      beside = this.net.beside(at) / 4;
    return beside < Infinity ? Math.max(footOf(v)[0] + 0.12, beside) : Math.max(1.4, least, this.net.roads[at.r].width / 4);
  }

  footprint(c: NpcTrafficCar): [number, number, number] {
    return c.box ?? footOf(c as Vehicle);
  }
  /** The shape of a body that is a vehicle in traffic or a groomer, null for anything else. */
  carFoot(b: Body): [number, number, number] | null {
    return "vmax" in b && "slot" in b ? footOf(b as Vehicle) : null;
  }
  kindFootprint(kind: string, color: string): [number, number, number] {
    return shapeFoot(kind, color);
  }

  pushOut(p: { x: number; z: number; vx?: number; vz?: number }, r = 0.4): boolean {
    let pushed = false;
    for (const v of this.list) if (v.active && boxPush(p, v.x, v.z, v.yaw, footOf(v), r, v.type === 3 ? 0 : v.v)) pushed = true;
    for (const v of this.groomers) if (v.active && boxPush(p, v.x, v.z, v.yaw, footOf(v), r, v.v)) pushed = true;
    for (const q of this.props) if (q.active && boxPush(p, q.x, q.z, q.yaw, q.box, r, q.v)) pushed = true;
    return pushed;
  }

  /** Out of the way of a vehicle that stands; one that moves hits. */
  keepOut(p: { x: number; z: number }, r: number): void {
    for (const v of this.list)
      if (v.active && v.v < 1 && Math.abs(v.x - p.x) <= PUSH_REACH_M && Math.abs(v.z - p.z) <= PUSH_REACH_M) boxPush(p, v.x, v.z, v.yaw, footOf(v), r);
    for (const v of this.props) if (v.active && v.v < 1) boxPush(p, v.x, v.z, v.yaw, v.box, r);
  }

  around(x: number, z: number, r: number, cars: CarSpot[], feet: CarFoot[]): void {
    let n = 0;
    for (const v of this.list) if (v.active && Math.abs(v.x - x) < r && Math.abs(v.z - z) < r) (cars[n] = v), (feet[n++] = footOf(v));
    for (const v of this.props) if (v.active && Math.abs(v.x - x) < r && Math.abs(v.z - z) < r) (cars[n] = v), (feet[n++] = v.box);
    cars.length = feet.length = n;
  }

  reachPast(side: number, room: number, x: number, z: number, nx: number, nz: number, px: number, pz: number, dx: number, dz: number): number {
    let reach = 0;
    for (const v of this.list)
      if (v.active && v.type !== 3 && !tooFarToReach(v, px, pz)) reach = Math.max(reach, sideReach(v, footOf(v), side, room, x, z, nx, nz, px, pz, dx, dz));
    for (const v of this.props)
      if (v.active && !tooFarToReach(v, px, pz)) reach = Math.max(reach, sideReach(v, v.box, side, room, x, z, nx, nz, px, pz, dx, dz));
    return reach;
  }

  private herdWithin(x: number, z: number, r: number): boolean {
    for (let i = 0; i < this.herd.length; i += 2) if (dist2(this.herd[i] - x, this.herd[i + 1] - z) < r) return true;
    for (let i = 0; i < this.gates.length; i += 2) if (dist2(this.gates[i] - x, this.gates[i + 1] - z) < r) return true;
    return false;
  }

  private warnedAt(x: number, z: number): boolean {
    for (let i = 0; i < this.warned.length; i += 2) if (dist2(this.warned[i] - x, this.warned[i + 1] - z) < WARNED_M) return true;
    return false;
  }

  /** Looks for the herd along the way the car is about to take, around corners too. */
  private herdOnRoute(v: Vehicle, net: RoadNet, half: number, free: number): number {
    if (!this.herdWithin(v.x, v.z, HERD_LOOK_M + 10)) return free;
    copyCursor(scout, v.cur);
    scoutRng.copy(this.turnsOf(v));
    for (let d = HERD_STEP_M; d - half < free && d <= HERD_LOOK_M; d += HERD_STEP_M) {
      net.advance(scout, HERD_STEP_M, scoutRng, waysFor(v.type));
      net.sample(scout, tmp);
      const lane = this.lane(v, scout);
      // a car cuts its corners
      const side = tmp[3] * Math.cos(v.yaw) + tmp[2] * Math.sin(v.yaw) > -0.95 ? HERD_TURN_M : HERD_SIDE_M;
      if (this.herdWithin(tmp[0] - tmp[3] * lane, tmp[1] + tmp[2] * lane, side)) return d - half;
    }
    return free;
  }

  /** Metres to where the car's way crosses that of the runaway team. */
  private teamOnRoute(v: Vehicle, net: RoadNet, half: number, free: number): number {
    if (this.team.empty || this.team.near(v.x, v.z, HERD_LOOK_M + 10) === Infinity) return free;
    copyCursor(scout, v.cur);
    scoutRng.copy(this.turnsOf(v));
    for (let d = HERD_STEP_M; d - half < free && d <= HERD_LOOK_M; d += HERD_STEP_M) {
      net.advance(scout, HERD_STEP_M, scoutRng, waysFor(v.type));
      net.sample(scout, tmp);
      const lane = this.lane(v, scout);
      const away = this.team.near(tmp[0] - tmp[3] * lane, tmp[1] + tmp[2] * lane, CROSS_ASLANT_M);
      if (away === Infinity) continue;
      const { alongX, alongZ } = this.team.out;
      if (away < CROSS_M || Math.abs(tmp[2] * alongX + tmp[3] * alongZ) < ASLANT_COS) return d - half < CROSSING_M ? free : d - half;
    }
    return free;
  }

  private turnsOf(v: Vehicle): Rng {
    return v.slot! >= 0 && this.fleet ? this.fleet.slots[v.slot!].rng : (v.turns ?? this.rng);
  }

  private clearAt(x: number, z: number, r: number, but?: Vehicle): boolean {
    if (this.herdWithin(x, z, r + 6)) return false;
    for (const o of this.list) if (o !== but && o.active && dist2(o.x - x, o.z - z) < r + footOf(o)[1] + 3) return false;
    if (this.police && dist2(this.police.x - x, this.police.z - z) < r + 6) return false;
    for (const o of this.solids) if (dist2(o.x - x, o.z - z) < r + 6) return false;
    for (const o of this.props) if (o.active && dist2(o.x - x, o.z - z) < r + o.box[1] + 3) return false;
    return true;
  }

  laneTaken(x: number, z: number, fx: number, fz: number): boolean {
    for (const o of this.list) if (o.active && besideOrAhead(o.x, o.z, footOf(o)[1], x, z, fx, fz)) return true;
    for (const o of this.props) if (o.active && besideOrAhead(o.x, o.z, o.box[1], x, z, fx, fz)) return true;
    for (const o of this.solids) if (besideOrAhead(o.x, o.z, shapeFoot(o.kind, o.color)[1], x, z, fx, fz)) return true;
    return false;
  }

  private gapAhead(v: Vehicle): number {
    const F = footOf(v);
    let free = 40;
    const kv = this.keyOf(v);
    this.gapBy = -1;
    for (let k = 0; k < this.list.length; k++) {
      const o = this.list[k];
      if (o === v || !o.active || Math.abs(o.x - v.x) > SWEEP_FAR_M || Math.abs(o.z - v.z) > SWEEP_FAR_M) continue;
      const moving = !o.wreck && o.v > 0.3;
      if (moving && Math.abs(angDiff(v.yaw, o.yaw)) > 2.4) continue;
      const g = sweep(v.x, v.z, v.yaw, F, o.x, o.z, o.yaw, footOf(o), 0.3);
      if (g >= free) continue;
      if (!o.wreck) {
        const g2 = sweep(o.x, o.z, o.yaw, footOf(o), v.x, v.z, v.yaw, F, 0.3);
        if (g2 < 40) {
          const ahead = (v.x - o.x) * -Math.sin(o.yaw) + (v.z - o.z) * -Math.cos(o.yaw) > (o.x - v.x) * -Math.sin(v.yaw) + (o.z - v.z) * -Math.cos(v.yaw);
          if (g < g2 - 0.5 || (Math.abs(g - g2) <= 0.5 && (g + g2 < 0.5 ? ahead : this.keyOf(o) > kv))) continue;
        }
      }
      free = g;
      this.gapBy = k;
    }
    const cars = free;
    for (const o of this.groomers) if (o.active) free = freeBefore(v, F, o, FOOT[5], free);
    if (this.police) free = freeBefore(v, F, this.police, FOOT[6], free);
    for (const o of this.solids)
      if (Math.abs(o.x - v.x) < SWEEP_FAR_M && Math.abs(o.z - v.z) < SWEEP_FAR_M) free = freeBefore(v, F, o, shapeFoot(o.kind, o.color), free);
    for (const o of this.props) {
      if (!o.active) continue;
      const q = o.passing;
      if (q || o.v < 0.3 || Math.abs(angDiff(v.yaw, o.yaw)) <= 2.4) free = freeBefore(v, F, o, o.box, free);
      if (q && Math.abs(angDiff(v.yaw, q.yaw)) > 1.8) free = freeBefore(v, F, q, q.box, free);
    }
    if (free < cars) this.gapBy = -1;
    return free;
  }

  /** Whether a car that has stood for a while may leave its place in the jam, one at a time. */
  private threads(v: Vehicle, gap: number, dt: number): boolean {
    if (v.threadT! > 0) {
      v.threadT = gap > THREADED_M ? 0 : v.threadT! - dt;
      if (v.v > 0.5) v.threadT = Math.max(v.threadT, THREAD_S / 2);
      if (v.threadT <= 0) v.queueT = 0;
      return v.threadT > 0;
    }
    v.queueT = v.v < 0.3 && gap < 2.5 ? v.queueT! + dt : 0;
    if (v.queueT < JAMMED_S || v.type === 3) return false;
    for (const o of this.list) if (o !== v && o.active && o.threadT! > 0 && dist2(o.x - v.x, o.z - v.z) < THREAD_ALONE_M) return false;
    if (this.gapOnWay(v) < THREAD_MIN_M) return false;
    v.threadT = THREAD_S;
    return true;
  }

  private holdsBus(v: Vehicle): boolean {
    for (const o of this.props) {
      const by = o.heldBy;
      if (o.active && by && by.for > JAMMED_S && dist2(by.x - v.x, by.z - v.z) < SAME_CAR_M && !this.isFollowedBy(v, o)) return true;
    }
    return false;
  }

  /** Backing off would not let such a bus by. On a bend it is turned well away from the car and off its trail. */
  private isFollowedBy(v: Vehicle, bus: PropVehicle): boolean {
    const behind = (bus.x - v.x) * Math.sin(v.yaw) + (bus.z - v.z) * Math.cos(v.yaw);
    return behind > 0 && Math.abs(angDiff(v.yaw, bus.yaw)) < FOLLOWS_RAD;
  }

  /** Who stands nose to nose with a bus backs off along its own trail and lets it by. True while it does. */
  private backsOff(v: Vehicle, c: Ctx, dt: number): boolean {
    const trail = v.trail!;
    v.restT = Math.max(0, v.restT! - dt);
    if (v.letByT! > 0 && v.letByT! <= dt) v.restT = BACK_AGAIN_S;
    v.letByT = Math.max(0, v.letByT! - dt);
    v.askedT = Math.max(0, v.askedT! - dt);
    let room = 0;
    if (v.v < 0.3 && v.threadT! <= 0) {
      const held = v.restT === 0 && this.holdsBus(v) && this.gapOnWay(v) < THREAD_MIN_M;
      if (held || v.askedT > 0 || v.letByT > LET_BY_S - BACK_ON_S) room = Math.min(this.roomBehind(v, c), trail.long - v.backed!);
      if (room > 0.05) v.letByT = held ? LET_BY_S : Math.max(v.letByT, LET_BY_S / 2);
    }
    if (v.letByT <= 0) return false;
    v.v = room > 0.05 ? -Math.min(BACK_V, room * 2) : 0;
    v.braking = v.v === 0;
    v.stopT = v.queueT = 0;
    v.by = -1;
    this.followTrail(v, dt);
    c.bodies.push(v);
    return true;
  }

  private followTrail(v: Vehicle, dt: number): void {
    v.backed = Math.max(0, v.backed! - v.v * dt);
    if (v.v) v.trail!.at(v.backed, v);
    this.stand(v);
  }

  /** Puts it on the ground, nose and tail. */
  private stand(v: Vehicle): void {
    const half = LEN[v.type] / 2,
      fx = -Math.sin(v.yaw) * half,
      fz = -Math.cos(v.yaw) * half;
    const fy = this.world.heightAt(v.x + fx, v.z + fz),
      by = this.world.heightAt(v.x - fx, v.z - fz);
    v.y = (fy + by) / 2;
    v.pitch = Math.atan2(fy - by, half * 2);
  }

  /** It has been put somewhere else: it cannot back off the way it came. */
  private forgetTrail(v: Vehicle): void {
    v.trail?.clear();
    v.backed = v.queueT = v.threadT = v.letByT = v.askedT = v.restT = v.stoodT = 0;
    v.crossM = Infinity;
    v.roomM = 40;
    v.pastT = 0;
    v.by = -1;
    v.passedBy = null;
  }

  /** Metres it can back along its trail. A car that stands in the way there backs off too. */
  private roomBehind(v: Vehicle, c: Ctx): number {
    const foot = footOf(v);
    for (let m = 0; m <= THREAD_LOOK_M; m++) v.trail!.at(v.backed! + m, WAY[m]);
    const tail = foot[2];
    let people = 40;
    for (let m = 0; m <= THREAD_LOOK_M; m++) {
      const { x, z, yaw } = WAY[m];
      const bx = Math.sin(yaw),
        bz = Math.cos(yaw);
      let near = freeAt(c.px, c.pz, x, z, bx, bz, tail, 1.8, 40);
      near = freeOnLine(c.obstacles, c.obstacles.length, x, z, bx, bz, tail, 1.5, near);
      near = freeOnLine(this.others, this.others.length, x, z, bx, bz, tail + FRIEND_HALF_M, 1.8, near);
      near = freeOnLine(this.fixed, this.fixed.length, x, z, bx, bz, tail, 1.8, near);
      near = freeOnLine(this.herd, this.herd.length, x, z, bx, bz, tail, 1.8, near);
      people = Math.min(people, m + near);
    }
    let free = this.vehicleOnWay(foot, 40);
    for (const o of this.list) {
      if (o === v || !o.active || o.type === 3) continue;
      const to = this.freeOnWay(foot, o, footOf(o), 40);
      if (to < BEHIND_M + THREAD_CLOSER_M && (o.x - v.x) * Math.sin(v.yaw) + (o.z - v.z) * Math.cos(v.yaw) > 0) o.askedT = ASKED_S;
      free = Math.min(free, to);
    }
    return Math.min(free - THREAD_CLOSER_M, people - BEHIND_M);
  }

  /** Metres to the first vehicle that stands in the car's own way, round the bend it is about to take. */
  private gapOnWay(v: Vehicle, past = false): number {
    const patient = v.queueT! > PART_AFTER_S;
    WAY[0].x = v.x;
    WAY[0].z = v.z;
    WAY[0].yaw = v.yaw;
    for (let m = 1; m <= THREAD_LOOK_M; m++) {
      if (m <= v.backed!) {
        v.trail!.at(v.backed! - m, WAY[m]);
        continue;
      }
      this.scoutTo(v, v.type === 3 ? this.snowNet : this.net, m - v.backed!);
      const lane = this.lane(v, scout) + (v.aside ?? 0);
      WAY[m].x = tmp[0] - tmp[3] * lane;
      WAY[m].z = tmp[1] + tmp[2] * lane;
      WAY[m].yaw = Math.atan2(WAY[m - 1].x - WAY[m].x, WAY[m - 1].z - WAY[m].z);
    }
    const foot = footOf(v);
    let free = 40;
    for (const o of this.list) if (o !== v && o.active && !(past && o.passedBy === v)) free = this.freeOnWay(foot, o, footOf(o), free, patient);
    return this.vehicleOnWay(foot, free, patient);
  }

  private vehicleOnWay(foot: [number, number, number], free: number, patient = false): number {
    for (const o of this.groomers) if (o.active) free = this.freeOnWay(foot, o, FOOT[5], free);
    if (this.police) free = this.freeOnWay(foot, this.police, FOOT[6], free);
    for (const o of this.solids) free = this.freeOnWay(foot, o, shapeFoot(o.kind, o.color), free);
    for (const o of this.props) {
      if (!o.active) continue;
      free = this.freeOnWay(foot, o, o.box, free, patient);
      if (o.passing) free = this.freeOnWay(foot, o.passing, o.passing.box, free);
    }
    return free;
  }

  private freeOnWay(foot: [number, number, number], o: Placed, other: [number, number, number], free: number, patient = false): number {
    if (Math.abs(o.x - WAY[0].x) > THREAD_LOOK_M * 2 || Math.abs(o.z - WAY[0].z) > THREAD_LOOK_M * 2) return free;
    let away = 0;
    for (let m = 0; m <= THREAD_LOOK_M && m < free; m++) {
      const { x, z, yaw } = WAY[m];
      if (sweep(x, z, yaw, foot, o.x, o.z, o.yaw, other, THREAD_SIDE_M) > 0) {
        away = Infinity;
        continue;
      }
      const d = dist2(o.x - x, o.z - z);
      // those that touch already may still part
      if (away === Infinity || (d < away && (!patient || m > PART_M))) return Math.max(0, m - 1) + THREAD_CLOSER_M;
      away = d;
    }
    return free;
  }

  private sledBendV(net: RoadNet, v: Vehicle): number {
    const c = v.cur,
      road = net.roads[c.r],
      p = road.pts;
    const a = c.i,
      b = c.i + c.dir,
      nx = b + c.dir;
    const bendV = (turn: number) => clamp(11 - 5 * turn, 3.5, 12);
    let lim = 12;
    if (road.node[b] < 0 && nx >= 0 && nx < road.n) {
      const ux = p[b * 2] - p[a * 2],
        uz = p[b * 2 + 1] - p[a * 2 + 1],
        wx = p[nx * 2] - p[b * 2],
        wz = p[nx * 2 + 1] - p[b * 2 + 1];
      const turn = Math.acos(clamp((ux * wx + uz * wz) / (dist2(ux, uz) * dist2(wx, wz) || 1), -1, 1));
      const left = Math.max(0, net.segLen(c) - c.t);
      lim = Math.sqrt(bendV(turn) ** 2 + 2 * 2.5 * left);
    }
    net.sample(c, tmp);
    const err = Math.abs(angDiff(v.yaw, Math.atan2(-tmp[2], -tmp[3])));
    return Math.min(lim, bendV(err));
  }

  private spawn(v: Vehicle, c: Ctx, initial: boolean): boolean {
    const r = this.rng;
    const roll = r.next();
    const plows = this.list.filter((q) => q.active && q.type === 4).length;
    const type: VType = roll < 0.06 ? 2 : roll < 0.2 ? 1 : roll < 0.28 ? 3 : roll < 0.31 && plows < 1 ? 4 : 0;
    const net = type === 3 ? this.snowNet : this.net;
    const list = type === 3 ? this.snowNear : this.near;
    if (!list.length) return false;
    if (type !== 3 && type === 2 && this.list.some((q) => q.active && q.type === 2)) return false;
    let typeCount = 0;
    for (const q of this.list) if (q.active && q.type === type) typeCount++;
    if (typeCount >= CAP[type]) return false;
    for (let tries = 0; tries < 8; tries++) {
      const s = list[r.int(list.length)];
      const road = net.roads[net.segR[s]];
      if (type !== 3 && road.kind !== "main" && (type === 4 || r.chance(0.5))) continue;
      const cur = net.cursorAt(s, r);
      net.sample(cur, tmp);
      const d = dist2(tmp[0] - c.px, tmp[1] - c.pz);
      if (d > SPAWN_R || (!initial && (d < 150 || !spawnHidden(c, tmp[0], this.world.heightAt(tmp[0], tmp[1]), tmp[1], 600, 150)))) continue;
      if (this.shut?.(tmp[0], tmp[1], Math.atan2(-tmp[2], -tmp[3]))) continue;
      const su = r.next();
      const style = type === 0 ? STYLE_SPAWN.findIndex((q) => su < q) : undefined;
      const sf = FOOT[type === 0 ? STYLE_ROW[style!] : type];
      if (!this.clearAt(tmp[0] - tmp[3] * 2, tmp[1] + tmp[2] * 2, sf[1] + sf[2])) continue; // never on top of another
      v.type = type;
      v.style = style;
      v.cur = cur;
      v.vmax = type === 3 ? r.range(7, 10.5) : road.kind === "main" ? r.range(11, 15) : r.range(6, 9);
      if (type === 2) v.vmax *= 0.8;
      if (type === 4) v.vmax = 7;
      v.v = v.vmax * 0.8;
      v.turns?.reset(Math.floor(r.next() * 4294967296));
      this.dress(v, r);
      v.x = tmp[0] - tmp[3] * 2;
      v.z = tmp[1] + tmp[2] * 2;
      v.y = this.world.heightAt(v.x, v.z);
      v.yaw = Math.atan2(-tmp[2], -tmp[3]);
      v.r = type === 2 || type === 4 ? 2.5 : type === 3 ? 1.0 : 1.6;
      v.honkT = 0;
      v.stopT = 0;
      this.forgetTrail(v);
      v.active = true;
      return true;
    }
    return false;
  }

  update(c: Ctx): void {
    if (dist2(c.px - this.nearX, c.pz - this.nearZ) > 50) {
      this.nearX = c.px;
      this.nearZ = c.pz;
      this.net.segmentsNear(c.px, c.pz, SPAWN_R, this.near);
      this.snowNet.segmentsNear(c.px, c.pz, SPAWN_R, this.snowNear);
    }
    const h = ((c.hour % 24) + 24) % 24;
    const traffic = h < 5 ? 0.25 : h < 7 ? 0.4 : h < 22 ? 1 : 0.6;
    const roadDensity = clamp(this.near.length / 60, 0, 1);
    const target = Math.min(MAX_VEHICLES, Math.round(MAX_VEHICLES * traffic * roadDensity * c.budget * wxCrowd("traffic")));
    this.updateGroomers(c);
    this.lookAcross(c.dt);
    if (this.clock) {
      this.updateShared(c, this.clock());
      return;
    }
    let active = this.activeCount;
    const initial = !!c.fill && active < target;
    for (let k = 0; k < (initial ? MAX_VEHICLES : 1) && active < target; k++) {
      const v = this.list.find((q) => !q.active);
      if (!v) break;
      if (this.spawn(v, c, initial)) active++;
    }
    for (const v of this.list) {
      if (!v.active) continue;
      const d = dist2(v.x - c.px, v.z - c.pz);
      if (d > DESPAWN_R || (active > target + 3 && d > 250 && unseen(c, v.x, v.y, v.z, 600))) {
        v.active = false;
        active--;
        continue;
      }
      if (v.wreck) {
        if (this.stepWreck(v, c, c.dt)) active--;
        continue;
      }
      this.drive(v, c, d, v.vmax * wx.traffic);
    }
  }

  private drive(v: Vehicle, c: Ctx, d: number, cap: number): void {
    const dt = c.dt;
    const obs = c.obstacles;
    const net = v.type === 3 ? this.snowNet : this.net;
    const fx = -Math.sin(v.yaw),
      fz = -Math.cos(v.yaw);
    const half = LEN[v.type] / 2;
    if (v.type !== 3 && this.backsOff(v, c, dt)) return;
    let free = 40;
    free = freeOnLine(obs, obs.length, v.x, v.z, fx, fz, half, 1.5, free);
    free = freeOnLine(this.others, this.others.length, v.x, v.z, fx, fz, half, 1.8, free);
    free = freeOnLine(this.fixed, this.fixed.length, v.x, v.z, fx, fz, half, 1.8, free);
    const inFront = freeOnLine(this.herd, this.herd.length, v.x, v.z, fx, fz, half, 1.8, 40);
    const noseOnRoute = half - v.backed!;
    const herd = this.teamOnRoute(
      v,
      net,
      noseOnRoute,
      this.herdOnRoute(v, net, noseOnRoute, freeOnLine(this.gates, this.gates.length, v.x, v.z, fx, fz, half, 1.8, inFront)),
    );
    free = Math.min(free, herd);
    free = freeAt(c.px, c.pz, v.x, v.z, fx, fz, half, 1.8, free);
    const besidesCars = free;
    const gap = this.gapAhead(v);
    const threads = this.threads(v, gap, dt);
    free = Math.min(free, threads ? this.gapOnWay(v) : gap);
    if (v.type === 3 && v.v < 2.5 && (c.pmode === "walk" || c.pmode === "ski") && dist2(c.px - v.x, c.pz - v.z) < 3.2) free = 0;
    v.roomM = free + v.v * 2;
    const past = this.goesPast(v, dt);
    if (past) free = Math.min(besidesCars, this.gapOnWay(v, true));
    else {
      v.by = (v.crossM ?? Infinity) < free ? v.crossBy : this.gapBy;
      free = Math.min(free, v.crossM ?? Infinity);
    }
    v.crossM = Math.max(0, (v.crossM ?? Infinity) - v.v * dt);
    v.stoodT = v.v < 0.3 ? (v.stoodT ?? 0) + dt : 0;
    let want = Math.min(cap, Math.max(0, (free - 2.2) * 0.9));
    if (threads || past) want = Math.min(want, THREAD_V);
    if (herd < 40) want = Math.min(want, Math.sqrt(2 * HERD_BRAKE * Math.max(0, herd - 2.2)));
    if (this.warnedAt(v.x, v.z)) want = Math.min(want, WARNED_V);
    if (v.type === 3) want = Math.min(want, this.sledBendV(net, v));
    let easing = false;
    if (v.cornerV !== undefined) {
      v.cornerM = Math.max(0, v.cornerM! - v.v * dt);
      const limit = Math.sqrt(v.cornerV ** 2 + 2 * CORNER_BRAKE * v.cornerM);
      easing = limit <= want && limit < v.v + 0.1 && v.v > v.cornerV + 0.5;
      want = Math.min(want, limit);
    }
    const acc = want < v.v ? 6 : PULL_AWAY;
    v.braking = easing || want < v.v - 0.4 || (v.v < 0.3 && want < 0.3);
    v.v += clamp(want - v.v, -acc * dt, acc * dt);
    if (v.v < 0.3 && free < 10) {
      v.stopT = this.gates.length || herd < HERD_LOOK_M ? Math.min(v.stopT + dt, GATE_STOP_S) : v.stopT + dt;
      if (v.stopT > 6 && v.honkT <= 0 && this.onHonk && d < 60) {
        v.honkT = 12;
        this.onHonk(
          v.x,
          v.y + 2,
          v.z,
          v.type === 4 ? "Out of the way, I'm ploughing here!" : this.rng.pick(["TÖÖT!", "Poro! Again!", "*honk honk*", "Liiku nyt! (Move it!)", "Perkele…"]),
        );
      }
    } else v.stopT = 0;
    v.honkT -= dt;
    if (v.backed! > 0) {
      this.followTrail(v, dt);
      c.bodies.push(v);
      return;
    }
    if (v.slot! >= 0 && this.fleet) this.fleet.move(this.fleet.slots[v.slot!], v.v * dt);
    else net.advance(v.cur, v.v * dt, this.turnsOf(v), waysFor(v.type));
    net.sample(v.cur, tmp);
    this.keepClear(v, net, dt);
    net.sampleShort(v.cur, footOf(v)[1] + (v.type === 3 ? 1.5 : 0), tmp);
    const lane = this.lane(v) + (v.aside ?? 0);
    const tx = tmp[0] - tmp[3] * lane,
      tz = tmp[1] + tmp[2] * lane;
    const k = 1 - Math.exp(-(v.type === 3 ? 3.5 : 6) * dt);
    let mx = (tx - v.x) * k,
      mz = (tz - v.z) * k;
    if (v.type === 3) {
      const ml = dist2(mx, mz),
        mmax = Math.max(1, v.v) * 1.1 * dt;
      if (ml > mmax) {
        mx *= mmax / ml;
        mz *= mmax / ml;
      }
    }
    v.x += mx;
    v.z += mz;
    if (dist2(mx, mz) > 0.001) {
      const dy = angDiff(v.yaw, this.noseAt(v, net) ?? Math.atan2(-mx, -mz)) * Math.min(1, dt * 5);
      v.yaw += v.type === 3 ? clamp(dy, -SLED_YAW * dt, SLED_YAW * dt) : dy;
    }
    if (v.type !== 3) v.trail!.add(v);
    this.stand(v);
    this.lookAhead(v, net, dt);
    c.bodies.push(v);
  }

  /** Cars that all wait for each other in a ring would stand for ever: one of them goes, past the car in its way. */
  private goesPast(v: Vehicle, dt: number): boolean {
    if (v.pastT! > 0) {
      v.pastT = v.pastT! - dt;
      return v.pastT > 0;
    }
    if (v.stoodT! < RING_AFTER_S) return false;
    let best = v,
      most = -1,
      o = v;
    for (let n = 0; n < MAX_VEHICLES; n++) {
      const by = o.by! < 0 ? null : this.list[o.by!];
      if (!by || !by.active || by.stoodT! < RING_AFTER_S || by.pastT! > 0) return false;
      const turned = Math.abs(angDiff(o.yaw, by.yaw));
      if (turned > most) (best = o), (most = turned);
      o = by;
      if (o === v) break;
    }
    if (o !== v || best !== v) return false;
    v.pastT = GO_PAST_S;
    for (const q of this.list) if (q.passedBy === v) q.passedBy = null;
    for (o = this.list[v.by!]; o !== v; o = this.list[o.by!]) o.passedBy = v;
    return true;
  }

  private lookAcross(dt: number): void {
    this.crossT -= dt;
    if (this.crossT > 0) return;
    this.crossT = CROSS_EVERY_S;
    const { crossings, list } = this;
    for (let k = 0; k < list.length; k++) {
      const v = list[k];
      if (!v.active || v.type === 3) {
        crossings.leave(k);
        continue;
      }
      const foot = footOf(v);
      crossings.enter(k, foot, v.v, v.stoodT!, v.roomM!, false);
      this.markWay(v, k, foot);
    }
    this.markCoaches();
    crossings.settle();
    for (let k = 0; k < list.length; k++) {
      list[k].crossM = crossings.free[k];
      list[k].crossBy = crossings.by[k];
    }
  }

  private markCoaches(): void {
    const { crossings, props } = this;
    let k = MAX_VEHICLES;
    for (const q of props) {
      if (!q.wayAt || k === MAX_VEHICLES + MAX_COACHES) continue;
      if (!q.active) {
        crossings.leave(k++);
        continue;
      }
      crossings.enter(k, q.box, q.v, q.v < 0.3 ? Infinity : 0, Infinity, true);
      crossings.mark(k, 0, q.x, q.z, q.yaw, q.box);
      for (let step = 1; step < WAY_STEPS; step++) {
        q.wayAt(step * WAY_STEP_M, PROBE);
        crossings.mark(k, step, PROBE.x, PROBE.z, PROBE.yaw, q.box);
      }
      k++;
    }
  }

  private markWay(v: Vehicle, k: number, foot: [number, number, number]): void {
    let { x, z, yaw } = v;
    this.crossings.mark(k, 0, x, z, yaw, foot);
    const stays = !!v.wreck || v.backed! > 0 || v.letByT! > 0;
    const follow = 1 - Math.exp((-6 * WAY_STEP_M) / Math.max(WAY_V, v.v));
    if (!stays) {
      copyCursor(scout, v.cur);
      scoutRng.copy(this.turnsOf(v));
    }
    for (let step = 1; step < WAY_STEPS; step++) {
      if (!stays) {
        this.net.advance(scout, WAY_STEP_M, scoutRng, waysFor(v.type));
        this.net.sample(scout, tmp);
        const lane = this.lane(v, scout) + (v.aside ?? 0);
        const mx = (tmp[0] - tmp[3] * lane - x) * follow,
          mz = (tmp[1] + tmp[2] * lane - z) * follow;
        x += mx;
        z += mz;
        if (dist2(mx, mz) > 0.3) yaw = Math.atan2(-mx, -mz);
      }
      this.crossings.mark(k, step, x, z, yaw, foot);
    }
  }

  /** Where the road goes `m` metres on, in `scout` and `tmp`. */
  private scoutTo(v: Vehicle, net: RoadNet, m: number): void {
    copyCursor(scout, v.cur);
    scoutRng.copy(this.turnsOf(v));
    net.advance(scout, m, scoutRng, waysFor(v.type));
    net.sample(scout, tmp);
  }

  /** Which way a long vehicle points to keep its nose on the road round a corner; null for a short one, which follows its middle. */
  private noseAt(v: Vehicle, net: RoadNet): number | null {
    const nose = footOf(v)[1];
    if (nose < LONG_NOSE_M) return null;
    this.scoutTo(v, net, nose);
    const lane = this.lane(v, scout) + (v.aside ?? 0);
    const dx = tmp[0] - tmp[3] * lane - v.x,
      dz = tmp[1] + tmp[2] * lane - v.z;
    return dist2(dx, dz) > nose * 0.6 ? Math.atan2(-dx, -dz) : null;
  }

  /** Steers past a wall, a post or a badly parked car that reaches into its lane. */
  private keepClear(v: Vehicle, net: RoadNet, dt: number): void {
    v.clearT = (v.clearT ?? 0) - dt;
    if (v.clearT <= 0) {
      v.clearT = CLEAR_EVERY_S;
      SOLID_WORLD = this.world;
      const most = v.type === 3 ? TRACK_ASIDE_M : ASIDE_M;
      let best = 0,
        bestM = this.clearFor(v, net, 0);
      for (let by = ASIDE_STEP_M; bestM < CLEAR_AT_M.length && by <= most; by += ASIDE_STEP_M)
        for (const side of [-by, by]) {
          const m = this.clearFor(v, net, side);
          if (m > bestM) (bestM = m), (best = side);
        }
      v.asideTo = best;
    }
    v.aside = (v.aside ?? 0) + clamp((v.asideTo ?? 0) - (v.aside ?? 0), -ASIDE_MS * dt, ASIDE_MS * dt);
  }

  /** How many of the places ahead it fits in, nearest first, `aside` metres to the right of its lane. */
  private clearFor(v: Vehicle, net: RoadNet, aside: number): number {
    const foot = footOf(v);
    const long = foot[1] > LONG_NOSE_M;
    for (let i = 0; i < CLEAR_AT_M.length; i++) {
      this.scoutTo(v, net, CLEAR_AT_M[i]);
      let lane = this.lane(v, scout) + aside;
      PROBE.x = tmp[0] - tmp[3] * lane;
      PROBE.z = tmp[1] + tmp[2] * lane;
      PROBE.yaw = Math.atan2(-tmp[2], -tmp[3]);
      if (long) {
        this.scoutTo(v, net, CLEAR_AT_M[i] + foot[1]);
        lane = this.lane(v, scout) + aside;
        PROBE.yaw = Math.atan2(PROBE.x - tmp[0] + tmp[3] * lane, PROBE.z - tmp[1] - tmp[2] * lane);
      }
      if (pushOutline(PROBE, foot, v.type === 3 ? offRoad : inSolid)) return i;
    }
    return CLEAR_AT_M.length;
  }

  /** Slows down for the next corner, and blinks when it leaves its road there, until it has come round. */
  private lookAhead(v: Vehicle, net: RoadNet, dt: number): void {
    v.lookT = (v.lookT ?? 0) - dt;
    if (v.type === 3 || v.lookT > 0) return;
    v.lookT = LOOK_EVERY_S;
    net.sample(v.cur, tmp);
    if (v.cornerV !== undefined && Math.abs(angDiff(v.yaw, Math.atan2(-tmp[2], -tmp[3]))) > ROUND_ANGLE) return;
    const expected = v.cornerV === undefined ? null : v.cornerM!;
    v.blink = 0;
    v.cornerV = undefined;
    copyCursor(scout, v.cur);
    scoutRng.copy(this.turnsOf(v));
    if (!nextCorner(net, scout, scoutRng, LOOK_FAR_M, corner, waysFor(v.type))) return;
    // a look finds the corner to within one step only: counting down from the first find brakes evenly
    v.cornerM = expected !== null && Math.abs(corner.m - expected) <= LOOK_STEP_M ? expected : corner.m;
    v.cornerV = corner.v;
    if (scout.r !== v.cur.r) v.blink = corner.turn > 0 ? -1 : 1;
  }

  private updateShared(c: Ctx, t: number): void {
    const f = (this.fleet ??= new Fleet(this.net, this.snowNet, FLEET_SEED));
    this.fleetT = t;
    this.nearPlayer.x = c.px;
    this.nearPlayer.z = c.pz;
    f.tick(t, this.fleetEnv, this.endTrip, this.nearPlayer);
    const tc = this.typeCount;
    tc.fill(0);
    let free: Vehicle | null = null;
    for (const v of this.list) {
      if (!v.active) {
        free ??= v;
        continue;
      }
      const d = dist2(v.x - c.px, v.z - c.pz);
      if (v.slot! >= 0) {
        if (d > DESPAWN_R || ((d > SPAWN_R || this.inCoach(v)) && unseen(c, v.x, v.y, v.z, 600))) {
          f.slots[v.slot!].held = false;
          this.detach(v);
          v.active = false;
          free ??= v;
          continue;
        }
      } else if (d > DESPAWN_R || (d > 80 && unseen(c, v.x, v.y, v.z, 600))) {
        v.active = false;
        v.wreck = null;
        free ??= v;
        continue;
      }
      tc[v.type]++;
      if (v.wreck) {
        if (this.stepWreck(v, c, c.dt)) free ??= v;
        continue;
      }
      let cap = v.vmax * wx.traffic;
      if (v.slot! >= 0) {
        const sl = f.slots[v.slot!];
        const late = f.due(sl, t) - sl.s;
        if (late > 12 && !this.herdWithin(v.x, v.z, 300) && unseen(c, v.x, v.y, v.z, 600) && !this.landsAtHerd(sl, late) && this.landsClear(v, sl, late)) {
          f.move(sl, late);
          this.putOn(v, sl);
        }
        cap = clamp(sl.vs + (f.due(sl, t) - sl.s) * 0.8, 0, sl.vs * 1.5);
      }
      this.drive(v, c, d, cap);
    }
    // nearest first, so a full pool always draws the cars closest to the player
    for (let adopt = c.fill ? MAX_VEHICLES : 2; free && adopt > 0; adopt--) {
      let best: Slot | null = null,
        bd = SPAWN_R;
      for (const sl of f.slots) {
        if (!sl.on || sl.held || sl.wrecked === sl.trip || tc[sl.type] >= DRAWN_CAP[sl.type]) continue;
        if (Math.abs(sl.x - c.px) > bd || Math.abs(sl.z - c.pz) > bd) continue;
        const d = dist2(sl.x - c.px, sl.z - c.pz);
        if (d >= bd || hash01(FLEET_SEED, sl.k, 2) > c.budget) continue;
        if (!c.fill && (d < 150 || !spawnHidden(c, sl.x, this.world.heightAt(sl.x, sl.z), sl.z, 600, 150))) continue;
        if (this.shut?.(sl.x, sl.z, Math.atan2(-sl.dx, -sl.dz))) continue;
        // never on top of another car (two trips can start at one spot, a car can be parked there)
        if (!this.clearAt(sl.x, sl.z, 3)) continue;
        best = sl;
        bd = d;
      }
      if (!best) break;
      this.adopt(free, best);
      tc[best.type]++;
      free = null;
      for (const q of this.list)
        if (!q.active) {
          free = q;
          break;
        }
    }
  }

  private landsClear(v: Vehicle, sl: Slot, late: number): boolean {
    this.fleet!.landing(sl, late, tmp);
    return this.clearAt(tmp[0], tmp[1], footOf(v)[1], v);
  }

  /** A ski bus put on its timetable's place can land on a car. */
  private inCoach(v: Vehicle): boolean {
    for (const q of this.props) {
      if (!q.active || Math.abs(q.x - v.x) > 12 || Math.abs(q.z - v.z) > 12) continue;
      CAR_BOX.yaw = v.yaw;
      COACH_BOX.yaw = q.yaw;
      if (obbContact(bodyFills(CAR_BOX, v.x, v.z, footOf(v)), bodyFills(COACH_BOX, q.x, q.z, q.box))) return true;
    }
    return false;
  }

  private landsAtHerd(sl: Slot, late: number): boolean {
    if (!this.herd.length && !this.gates.length) return false;
    this.fleet!.landing(sl, late, tmp);
    return this.herdWithin(tmp[0], tmp[1], HERD_LAND_M);
  }

  private adopt(v: Vehicle, sl: Slot): void {
    v.type = sl.type as VType;
    v.style = v.type === 0 ? STYLE_SPAWN.findIndex((q) => sl.look < q) : undefined;
    v.vmax = sl.vmax;
    v.v = sl.vs;
    v.slot = sl.k;
    v.cur = sl.cur;
    sl.held = true;
    this.lookRng.reset(Math.floor(sl.look2 * 4294967296));
    this.dress(v, this.lookRng);
    v.r = v.type === 2 || v.type === 4 ? 2.5 : v.type === 3 ? 1.0 : 1.6;
    v.honkT = 0;
    v.stopT = 0;
    v.wreck = null;
    v.active = true;
    this.putOn(v, sl);
  }

  private putOn(v: Vehicle, sl: Slot): void {
    this.forgetTrail(v);
    this.fleet!.place(sl);
    const lane = this.lane(v);
    v.x = sl.x - sl.dz * lane;
    v.z = sl.z + sl.dx * lane;
    v.y = this.world.heightAt(v.x, v.z);
    v.yaw = Math.atan2(-sl.dx, -sl.dz);
  }

  private detach(v: Vehicle): void {
    if (!(v.slot! >= 0) || !v.own) return;
    const c = v.cur;
    v.turns?.copy(this.turnsOf(v));
    copyCursor(v.own, c);
    v.cur = v.own;
    v.slot = -1;
  }

  sharedCars(): { slot: number; trip: number; type: number; color: string; x: number; z: number; v: number; lag: number }[] {
    const f = this.fleet;
    if (!f) return [];
    return this.list
      .filter((v) => v.active && v.slot! >= 0)
      .map((v) => {
        const sl = f.slots[v.slot!];
        return { slot: sl.k, trip: sl.trip, type: v.type, color: v.color.getHexString(), x: v.x, z: v.z, v: v.v, lag: f.due(sl, this.fleetT) - sl.s };
      });
  }

  /** Who goes first when two cars would meet: the fleet slot (the same on every client), else the pool index. */
  private keyOf(v: Vehicle): number {
    return v.slot! >= 0 ? v.slot! : 1e6 + this.list.indexOf(v);
  }

  private dress(v: Vehicle, r: Rng): void {
    v.color =
      v.type === 1
        ? PAINTS[r.chance(0.5) ? 1 : 0]
        : v.type === 2
          ? new THREE.Color(r.chance(0.5) ? "#1f5fbf" : "#e7e7e7")
          : v.type === 4
            ? new THREE.Color("#ff7a00")
            : v.type === 3
              ? new THREE.Color(r.pick(["#d01818", "#1a1a1a", "#f2c400", "#1e7d32", "#1747a6"]))
              : r.pick(PAINTS);
    if (v.type === 0 && v.style! < 8) v.color = new THREE.Color(paintForVariant("#" + v.color.getHexString(), ROWS[STYLE_ROW[v.style!]][1]));
    v.look = DRIVER_AT[rowOf(v)] || v.type === 3 ? makeLook(r, "local") : null;
    if (v.look && v.type === 3) v.look.hatType = 1;
    v.empty = false;
    v.motion = undefined;
    v.blink = 0;
    v.lookT = 0;
    v.cornerV = undefined;
    v.aside = v.asideTo = v.clearT = 0;
  }

  /** Moves the body on its springs and turns the wheels; answers where the body is drawn. `at` is where the vehicle stands. */
  private moveBody(q: { v: number; yaw: number; motion?: BodyMotion }, row: number, at: THREE.Matrix4, dt: number): THREE.Matrix4 {
    const shape = TSHAPES[row];
    if (!shape.wheels.length) return at;
    const { r, z } = shape.wheels[0];
    const m = (q.motion ??= newMotion(q.v, q.yaw));
    stepMotion(m, q.v, q.yaw, dt, r, Math.abs(z) * 2, shape.rim === "truck" ? LONG_SOFTNESS : 1);
    this.addWheels(shape, at, m);
    E.set(m.dive, 0, m.lean, "YXZ");
    Mb.makeRotationFromEuler(E);
    return BODY_MATRIX.copy(at)
      .multiply(_bm.makeTranslation(0, TIP_Y, 0))
      .multiply(Mb)
      .multiply(_bm.makeTranslation(0, -TIP_Y, 0));
  }

  private addWheels(shape: (typeof TSHAPES)[number], at: THREE.Matrix4, m: BodyMotion | null): void {
    const k = RIMS.indexOf(shape.rim);
    for (const w of shape.wheels) {
      const i = this.wheelCount[k];
      if (i >= WHEEL_CAP) return;
      this.wheelCount[k]++;
      // on the left the rim's face has to look the other way, so there the wheel also rolls the other way
      const left = w.x < 0;
      WHEEL_E.set((m?.spin ?? 0) * (left ? -1 : 1), (w.front ? (m?.steer ?? 0) : 0) + (left ? Math.PI : 0), 0, "YXZ");
      WHEEL_M.compose(WHEEL_AT.set(w.x, w.r, w.z), WHEEL_Q.setFromEuler(WHEEL_E), WHEEL_S.set(w.w, w.r, w.r)).premultiply(at);
      this.wheels[k].setMatrixAt(i, WHEEL_M);
    }
  }

  private drawDriver(c: Ctx, v: Vehicle, row: number, body: THREE.Matrix4): void {
    const seat = DRIVER_AT[row];
    if (!v.look || v.empty || !seat) return;
    const lod = lodFor(c, v.x, v.y, v.z, DRIVER_SEEN_M);
    if (lod < 0) return;
    const pose = this.driverPose;
    carRidePose(pose, c.time, v.look.seed ?? 0, 0, v.look.scale, ROWS[row][0], v.look.bulk);
    const m = v.motion;
    pose.headYaw += (m?.steer ?? 0) * 1.2;
    pose.rootPitch = v.pitch + (m?.dive ?? 0);
    pose.rootRoll = m?.lean ?? 0;
    P.copy(seat).applyMatrix4(body);
    c.batch.add(P.x, P.y, P.z, v.yaw, pose, v.look, lod);
  }

  render(c: Ctx): void {
    this.wheelCount.fill(0);
    this.lampMat.color.copy(VMAT.light.color);
    const blinkOn = (c.time * BLINKS_PER_S) % 1 < 0.5;
    const counts = this.rowCount.fill(0);
    let nb = 0;
    let nbc = 0;
    const flash = Math.floor(c.time * (calmMotion() ? 1 : 5)) % 2;
    const beacon = (m: THREE.Matrix4, t: number, i: number) => {
      const b = BEACON[t];
      if (!b || nbc >= BEACON_CAP) return;
      const on = (flash + i) % 2 === 0;
      Mb.makeTranslation(t === 6 ? (i ? 0.5 : -0.5) : 0, b[0], b[1]).scale(_bs.set(on ? 1.15 : 0.8, 1, on ? 1.15 : 0.8));
      Mb.premultiply(m);
      this.beacons.setMatrixAt(nbc, Mb);
      this.beacons.setColorAt(nbc++, t === 6 ? (on ? BLUE_ON : BLUE_OFF) : on ? ORANGE_ON : ORANGE_OFF);
    };
    const h = ((c.hour % 24) + 24) % 24;
    const dark = nightNow(h);
    vehicleLighting(dark);
    this.beamMat.opacity = 0.55 * dark;
    lampGlow.on = !quality.spec.bloom && dark > 0.2;
    const { all } = this;
    let among = 0;
    for (const v of this.list) all[among++] = v;
    for (const v of this.groomers) all[among++] = v;
    if (this.police) all[among++] = this.police;
    if (this.posed) {
      this.stepPosed(this.posed, c.dt);
      all[among++] = this.posed;
    }
    all.length = among;
    for (const v of all) {
      if (!v.active) continue;
      if (lodFor(c, v.x, v.y, v.z, v.type === 5 ? 900 : 600) < 0 && dist2(v.x - c.cam.x, v.z - c.cam.z) > 40) continue;
      const t = v.type;
      const tip = v.wreck ? v.wreck.dmg * 0.05 : 0;
      E.set(v.pitch, v.yaw, tip, "YXZ");
      Q.setFromEuler(E);
      P.set(v.x, v.y, v.z);
      M.compose(P, Q, ONE);
      const row = rowOf(v);
      const i = counts[row]++;
      if (i >= ROW_CAP[row]) continue;
      const body = this.moveBody(v, row, M, c.dt);
      for (let k = 0; k < 4; k++) this.meshes[row][k].setMatrixAt(i, body);
      this.meshes[row][0].setColorAt(i, v.color);
      this.meshes[row][2].setColorAt(i, lampsOf(!!v.braking && !v.wreck, !!v.wreck || v.blink === -1, !!v.wreck || v.blink === 1, blinkOn, dark));
      this.drawDriver(c, v, row, body);
      if (!v.wreck) vehicleAir.run(ROWS[row][0], v.x, v.y, v.z, v.yaw, v.v, t === 3 || t === 5, c.dt);
      pushLamps(TSHAPES[row], body, true, dark);
      groundShade.add(M, TSHAPES[row].L, TSHAPES[row].W);
      if (dark > 0 && nb < MAX_VEHICLES + MAX_GROOMERS + 3) {
        Mb.copy(M);
        if (t === 2 || t === 4) Mb.multiply(_bm.makeTranslation(0, 0, -3.8));
        if (t === 5) Mb.multiply(_bm.makeTranslation(0, 0, -1.5).scale(_bs.set(1.6, 1, 1.3)));
        this.beams.setMatrixAt(nb++, Mb);
      }
      beacon(M, t, 0);
      if (t === 6) beacon(M, t, 1);
      if (t === 3 && v.look) {
        sledRidePose(this.riderPose, c.time, v.color.r * 7, 0, v.look.scale, v.wreck ? 0 : v.v, 0, v.look.bulk);
        P.set(0, SLED_ANCHOR[0][0], SLED_ANCHOR[0][1]).applyMatrix4(M);
        this.riderPose.rootPitch = v.pitch;
        this.riderPose.rootRoll = tip;
        c.batch.add(P.x, P.y, P.z, v.yaw, this.riderPose, v.look, 0);
      }
    }
    for (const q of this.props) {
      if (!q.active || (lodFor(c, q.x, q.y, q.z, 600) < 0 && dist2(q.x - c.cam.x, q.z - c.cam.z) > 40)) continue;
      this.drawExtra(q.type as VType, q.x, q.y, q.z, q.yaw, q.pitch, q.color);
      this.extras[this.extras.length - 1].prop = q;
    }
    for (const e of this.extras) {
      const i = counts[e.t]++;
      if (i >= ROW_CAP[e.t]) continue;
      const { prop } = e;
      const body = prop ? this.moveBody(prop, e.t, e.m, c.dt) : e.m;
      if (!prop) this.addWheels(TSHAPES[e.t], e.m, null);
      for (let k = 0; k < 4; k++) this.meshes[e.t][k].setMatrixAt(i, body);
      this.meshes[e.t][0].setColorAt(i, e.color);
      this.meshes[e.t][2].setColorAt(i, lampsOf(!!prop?.braking, !!prop?.hazard, !!prop?.hazard, blinkOn, dark));
      pushLamps(TSHAPES[e.t], body, true, dark);
      groundShade.add(e.m, TSHAPES[e.t].L, TSHAPES[e.t].W);
      if (e.t === 6) {
        beacon(e.m, 6, 0);
        beacon(e.m, 6, 1);
      }
    }
    this.extras.length = 0;
    lampGlow.flush();
    groundShade.flush();
    this.beacons.count = nbc;
    this.beacons.visible = nbc > 0;
    this.beacons.instanceMatrix.needsUpdate = true;
    if (this.beacons.instanceColor) this.beacons.instanceColor.needsUpdate = true;
    for (let t = 0; t < NROWS; t++)
      for (let k = 0; k < 4; k++) {
        const im = this.meshes[t][k];
        im.count = Math.min(counts[t], ROW_CAP[t]);
        im.visible = im.count > 0;
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      }
    for (let k = 0; k < this.wheels.length; k++) {
      const im = this.wheels[k];
      im.count = this.wheelCount[k];
      im.visible = im.count > 0;
      im.instanceMatrix.needsUpdate = true;
    }
    this.beams.count = nb;
    this.beams.visible = nb > 0;
    this.beams.instanceMatrix.needsUpdate = true;
  }
}
