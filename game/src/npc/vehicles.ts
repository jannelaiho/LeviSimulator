/**
 * Traffic: cars, taxis, the ski bus and snowmobiles driving the road network on the right-hand lane,
 * with always-on headlights (and light pools on the snow at night). They brake for pedestrians,
 * the player, reindeer and each other.
 */
import * as THREE from "three";
import { quality } from "../render/quality";
import {
  lampGlow,
  paintForVariant,
  pushLamps,
  shapeFoot,
  skyNight,
  mergeParts,
  paintMaterial,
  placedWheelParts,
  roleClass,
  vehicleLighting,
  vehicleShape,
  VMAT,
  type ShapeKind,
  type VPart,
} from "../drive/vehicleLook";
import type { RoadKind, World } from "../types";
import { sledRidePose, SLED_ANCHOR } from "../player/ridePose"; // (sled)
import { lodFor, spawnHidden, unseen, type Body, type Ctx } from "./common"; // (popin) spawnHidden
import { makeLook } from "./look";
import { newPose, type Look } from "./rig";
import { RoadNet, type Cursor } from "./roads";
import { angDiff, clamp, Rng } from "./rng";
import { wxCrowd } from "../weather/runtime"; // (wx) (season) traffic follows the weather and the season
import { wx } from "../weather/state"; // (wx) slower traffic, ploughs out after a blizzard

type VType = 0 | 1 | 2 | 3 | 4 | 5 | 6; // car, taxi, bus, snowmobile, snowplough truck, piste groomer, police van
const CAP = [34, 8, 4, 10, 2, 6, 2];
const MAX_VEHICLES = 36;
const MAX_GROOMERS = 5;
const SPAWN_R = 500;
const DESPAWN_R = 640; // past the 600 m draw distance
const LEN = [4.4, 4.6, 12, 2.9, 8, 6.5, 5.2];
const TRAFFIC_WID = [1.8, 1.85, 2.55, 1.1, 2.5, 4.2, 2.0]; // (deer) widths, as sim/carPhysics NPC_WID
/**
 * (vehicles) Body footprints of the models in src/drive/vehicleLook.ts as [half width, front (local -z), rear (+z)]
 * from the model origin - the bus overhangs, the plough's blade sticks out ~5.6 m ahead. Used for spacing.
 */
let FOOT: [number, number, number][] = [
  [0.9, 2.3, 2.26],
  [0.93, 2.38, 2.35],
  [1.28, 6.51, 6.13],
  [0.53, 1.5, 1.46],
  [1.3, 5.57, 3.99],
  [2.1, 3.28, 4.13],
  [0.99, 2.6, 2.55],
]; // per row, from the models (vehicleGeos)
/** (vehicles) a drivable car in the world (the player's, parked ones) as traffic sees it */
export interface SolidCar {
  x: number;
  z: number;
  yaw: number;
  kind: string;
  color: string;
}
const rowOf = (v: Vehicle): number => (v.type === 0 && v.style !== undefined ? STYLE_ROW[v.style] : v.type);
const footOf = (v: Vehicle): [number, number, number] => FOOT[rowOf(v)];
/**
 * (vehicles) Distance (m, 0..40, 40 = never) box A can move along its heading before it overlaps box B - an exact
 * separating-axis test on the swept interval. Boxes: position, yaw (forward (-sin, -cos)), footprint [hw, front, rear];
 * A gets `side` extra half width. 0 = touching now. B behind A (moving away) = 40.
 */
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
  // axes: A forward, A right, B forward, B right
  const axes = [afx, afz, -afz, afx, bfx, bfz, -bfz, bfx];
  for (let i = 0; i < 8; i += 2) {
    const nx = axes[i],
      nz = axes[i + 1];
    const R =
      ahl * Math.abs(afx * nx + afz * nz) + ahw * Math.abs(-afz * nx + afx * nz) + bhl * Math.abs(bfx * nx + bfz * nz) + bhw * Math.abs(-bfz * nx + bfx * nz);
    const d0 = (cbx - cax) * nx + (cbz - caz) * nz;
    const k = afx * nx + afz * nz; // how moving A along its heading shifts it on this axis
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
/**
 * (busfix) A scripted vehicle owned by another system (the events tour bus, src/events/bus.ts). Its owner moves it;
 * while it is in Vehicles.props it is drawn with the traffic models, solid for walkers / skiers (pushOut) and for
 * the player's car (src/drive/crash.ts via npcBridge.npcCars), runs people over (src/drive/impacts.ts), and
 * traffic queues behind it (gapAhead). Same field names as a traffic Vehicle.
 */
export interface PropVehicle {
  active: boolean;
  type: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  /** signed speed along its heading (m/s) */
  v: number;
  r: number;
  color: THREE.Color;
  braking?: boolean;
  /** hazard blinkers on */
  hazard?: boolean;
  /** raise it to sound the horn (src/audio trafficSounds) */
  honkT: number;
  /** the player's car never knocks it about (src/drive/crash.ts) */
  fixed: true;
  /** body box [half width, front, rear] from the origin */
  box: [number, number, number];
}
/**
 * (busfix) Push a circle (radius r) out of a vehicle's body box, through the nearest face. Returns true when it
 * pushed. `v` = the vehicle's forward speed: a walker shoved by the nose of a moving vehicle is also eased towards
 * the nearer side, so a slow-moving bus slides them off its corner instead of bulldozing them down the road.
 */
function boxPush(
  p: { x: number; z: number; vx?: number; vz?: number },
  x: number,
  z: number,
  yaw: number,
  f: [number, number, number],
  r: number,
  v = 0,
): boolean {
  const dx = p.x - x,
    dz = p.z - z;
  if (Math.abs(dx) > 9 || Math.abs(dz) > 9) return false;
  const fx = -Math.sin(yaw),
    fz = -Math.cos(yaw),
    rx = Math.cos(yaw),
    rz = -Math.sin(yaw);
  const off = (f[1] - f[2]) / 2; // box centre is off the model origin when nose / tail differ
  const lf = dx * fx + dz * fz - off,
    lr = dx * rx + dz * rz;
  const hl = (f[1] + f[2]) / 2 + r,
    hw = f[0] + r;
  if (Math.abs(lf) >= hl || Math.abs(lr) >= hw) return false;
  let nx: number, nz: number, k: number;
  if (hl - Math.abs(lf) < hw - Math.abs(lr)) {
    k = (hl - Math.abs(lf)) * Math.sign(lf || 1);
    nx = fx;
    nz = fz;
    if (v > 0.2 && lf > 0) {
      const side = Math.sign(lr || 1) * Math.min(Math.abs(k) * 0.8, hw - Math.abs(lr));
      p.x += rx * side;
      p.z += rz * side;
    }
  } else {
    k = (hw - Math.abs(lr)) * Math.sign(lr || 1);
    nx = rx;
    nz = rz;
  }
  p.x += nx * k;
  p.z += nz * k;
  if (p.vx !== undefined && p.vz !== undefined) {
    const sx = nx * Math.sign(k),
      sz = nz * Math.sign(k);
    const vn = p.vx * sx + p.vz * sz;
    if (vn < 0) {
      p.vx -= sx * vn;
      p.vz -= sz * vn;
    }
  }
  return true;
}
/** (vehicles) per-instance lamp tint: braking lifts the red tail lenses (heads / ambers are already saturated in red) */
const LAMP = new THREE.Color(1, 1, 1);
const BRAKE = new THREE.Color(2.6, 1, 1);
/** a piste centreline, ordered downhill (x,z pairs, 4 m apart) */
export interface RunLine {
  pts: Float32Array;
  n: number;
  cx: number;
  cz: number;
  rad: number;
}

/**
 * (vehicles) [paint (tinted), fixed (untinted), lights (unlit), see-through glass] per type, built from the
 * shared shapes in src/drive/vehicleLook.ts; vehicles face -z.
 */
/**
 * (vehicles) Instanced rows: the 7 vehicle types (row = type), then more looks for plain cars (type 0, by v.style):
 * [shape, look variant] - car variants are style + 8 x extras (src/drive/vehicleLook CAR_STYLES).
 */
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
/** traffic car style (0-7 CAR_STYLES, 8 pickup, 9 delivery van) -> row; the estate is row 0 */
const STYLE_ROW = [7, 8, 0, 9, 10, 11, 12, 13, 14, 15];
/** cumulative spawn weights of the styles on the roads */
const STYLE_SPAWN = [0.14, 0.26, 0.43, 0.58, 0.68, 0.76, 0.82, 0.86, 0.93, 1];
const NROWS = ROWS.length;
const ROW_CAP = [...CAP, 12, 12, 12, 12, 12, 12, 12, 12, 12];
let TSHAPES: ReturnType<typeof vehicleShape>[] = [];
function vehicleGeos(): THREE.BufferGeometry[][] {
  TSHAPES = ROWS.map(([k, v]) => vehicleShape(k, v));
  FOOT = TSHAPES.map((sh) => sh.foot!);
  return ROWS.map(([k, v]) => {
    const sh = vehicleShape(k, v);
    const parts = [...sh.parts, ...placedWheelParts(sh, 1)];
    const groups: VPart[][] = [[], [], [], []];
    for (const p of parts) {
      const c = roleClass(p.role);
      groups[c === "paint" ? 0 : c === "light" ? 2 : c === "glass" ? 3 : 1].push(p); // chrome / rims / tinted glass: matte (one draw less)
    }
    return groups.map((g) => mergeParts(g) ?? new THREE.BufferGeometry());
  });
}

function beamTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 128;
  const g = c.getContext("2d")!;
  const img = g.createImageData(64, 128);
  for (let y = 0; y < 128; y++)
    for (let x = 0; x < 64; x++) {
      const v = y / 127; // 0 = far end, 1 = at the car
      const spread = 0.25 + 0.75 * (1 - v);
      const u = (Math.abs(x / 63 - 0.5) * 2) / spread;
      const a = Math.max(0, 1 - u * u) * Math.pow(Math.sin(v * Math.PI * 0.95), 0.8) * (0.25 + 0.75 * v);
      const i = (y * 64 + x) * 4;
      img.data[i] = 255;
      img.data[i + 1] = 240;
      img.data[i + 2] = 205;
      img.data[i + 3] = Math.round(a * 255);
    }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** (deer) what reindeer see of a traffic vehicle */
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
  look?: unknown;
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
  /** (vehicles) slowing down this frame: brake lights */
  braking?: boolean;
  /** (vehicles) plain cars: body style (STYLE_ROW); the paint matches it (paintForVariant) so a hijacked car keeps its look */
  style?: number;
  /** groomers: run index and position (climbing = decreasing s) */
  run: number;
  s: number;
  /** (crash) hit by the player: sliding / spinning to a stop, hazard lights on (src/drive/crash.ts) */
  wreck?: NpcWreck | null;
}
function isNpcVehicle(car: NpcTrafficCar): car is Vehicle {
  return "cur" in car;
}

/** (crash) A traffic car after a collision. `hold` s parked with hazards, then it drives on (or, `towed`, waits to vanish unseen). */
export interface NpcWreck {
  vx: number;
  vz: number;
  spin: number;
  hold: number;
  towed: boolean;
  /** 0..1 how bent it is (render tilts it a little) */
  dmg: number;
}

/** beacon height / offset per type (only 4, 5, 6 have beacons) */
const BEACON: Record<number, [number, number, number]> = { 4: [3.0, -2.6, 0], 5: [3.55, -0.2, 0], 6: [2.42, -1.0, 0] };

// (vehicles) winter palette: mostly white / silver / grey / black / dark blue, the odd red or green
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
/** (sledturn) most a traffic snowmobile's heading turns per second */
const SLED_YAW = 2.2;
const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const P = new THREE.Vector3();
const ONE = new THREE.Vector3(1, 1, 1);
const Mb = new THREE.Matrix4();
/** (popin) scratch for render(): beam / beacon offsets */
const _bm = new THREE.Matrix4();
const _bs = new THREE.Vector3();
/** beacon instances: 16 roof beacons + (crash) 4 hazard blinkers per wrecked car */
const BEACON_CAP = 48;
const HAZ_SCALE = new THREE.Vector3(0.9, 0.55, 0.35);
const BLUE_ON = new THREE.Color(0.3, 0.5, 4),
  BLUE_OFF = new THREE.Color(0.05, 0.08, 0.4);
const ORANGE_ON = new THREE.Color(4, 1.6, 0.1),
  ORANGE_OFF = new THREE.Color(0.4, 0.15, 0.02);

export class Vehicles {
  activeTrafficCars(): NpcTrafficCar[] {
    const out: NpcTrafficCar[] = [];
    for (const car of this.list) if (car.active) out.push(car);
    for (const car of this.groomers) if (car.active) out.push(car);
    if (this.police) out.push(this.police);
    for (const car of this.props) if (car.active) out.push(car);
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
  private beams: THREE.InstancedMesh;
  private beamMat: THREE.MeshBasicMaterial;
  private rng: Rng;
  private near: number[] = [];
  private snowNear: number[] = [];
  private nearX = 1e9;
  private nearZ = 1e9;
  private riderPose = newPose();
  private groomers: Vehicle[] = [];
  private runs: RunLine[] = [];
  private beacons: THREE.InstancedMesh;
  private extras: { t: VType; m: THREE.Matrix4; color: THREE.Color; lamp?: THREE.Color }[] = []; // (busfix) lamp: brake lights
  private extraPool: THREE.Matrix4[] = [];
  /** (vehicles) drivable / parked cars traffic must not drive into (set every frame by src/drive via npcBridge) */
  solids: readonly SolidCar[] = [];
  /** (busfix) scripted vehicles other systems drive (see PropVehicle); their owners add / remove them */
  readonly props: PropVehicle[] = [];
  /** the police van (one at most) */
  police: Vehicle | null = null;
  private policeLeaving = false;
  /** the police vans are driven by src/npc/police.ts (this.police is just the lead van to draw) */
  policeExternal = false;
  /** the van is on its way to the player (not driving off) */
  get policeChasing(): boolean {
    return !!this.police && !this.policeLeaving;
  }
  private sirenT = 0;
  /** called when the police van reaches the player */
  onArrest: (() => void) | null = null;
  /** honk / driver comments */
  onHonk: ((x: number, y: number, z: number, text: string) => void) | null = null;

  constructor(
    private world: World,
    seed: number,
  ) {
    this.rng = new Rng(seed);
    this.group.name = "vehicles";
    this.net = new RoadNet(world.features.roads, ["main", "street"]);
    this.snowNet = new RoadNet(world.features.roads, ["track"]);
    const geos = vehicleGeos();
    const mats = [paintMaterial(0xffffff, true), VMAT.matte, VMAT.light, VMAT.glass]; // (vehicles) glass = see-through
    for (let t = 0; t < NROWS; t++) {
      const row: THREE.InstancedMesh[] = [];
      for (let k = 0; k < 4; k++) {
        const im = new THREE.InstancedMesh(geos[t][k], mats[k], ROW_CAP[t]);
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        if (k === 0 || k === 2) im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(ROW_CAP[t] * 3), 3); // (vehicles) k 2: brake lights
        im.frustumCulled = false;
        im.count = 0;
        row.push(im);
        this.group.add(im);
      }
      this.meshes.push(row);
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
    const bg = new THREE.PlaneGeometry(5, 18).rotateX(-Math.PI / 2).translate(0, 0.2, -11);
    this.beams = new THREE.InstancedMesh(bg, this.beamMat, MAX_VEHICLES + MAX_GROOMERS + 2);
    this.beams.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.beams.frustumCulled = false;
    this.beams.count = 0;
    this.beams.renderOrder = 2;
    this.group.add(this.beams);
    this.group.add(lampGlow.points); // (vehicles) low-tier lamp halos
    this.beacons = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.16, 0.22, 8), new THREE.MeshBasicMaterial({ toneMapped: false }), BEACON_CAP);
    this.beacons.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(BEACON_CAP * 3), 3);
    this.beacons.frustumCulled = false;
    this.beacons.count = 0;
    this.group.add(this.beacons);
    for (let i = 0; i < MAX_GROOMERS; i++) this.groomers.push(this.blankV());
    for (let i = 0; i < MAX_VEHICLES; i++) this.list.push(this.blankV());
  }

  private blankV(): Vehicle {
    return {
      active: false,
      x: 0,
      y: 0,
      z: 0,
      r: 1.6,
      h: 1.8,
      role: "driver",
      type: 0,
      cur: { r: 0, i: 0, dir: 1, t: 0 },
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
    };
  }

  setRuns(runs: RunLine[]): void {
    this.runs = runs;
  }

  /** Draw an extra vehicle this frame (e.g. the reindeer herder's snowmobile). */
  drawExtra(t: VType, x: number, y: number, z: number, yaw: number, pitch: number, color: THREE.Color): THREE.Matrix4 {
    const m = this.extraPool[this.extras.length] ?? (this.extraPool[this.extras.length] = new THREE.Matrix4());
    E.set(pitch, yaw, 0, "YXZ");
    Q.setFromEuler(E);
    P.set(x, y, z);
    m.compose(P, Q, ONE);
    this.extras.push({ t, m, color });
    return m;
  }

  /**
   * (crash) The player hit this traffic car: it gets velocity (vx, vz) and a spin, slides to a stop, sits there
   * with hazards for `hold` seconds, then drives on — or, if `towed`, stays until nobody is looking and vanishes.
   */
  crashCar(v: Vehicle, vx: number, vz: number, spin: number, hold: number, towed: boolean, dmg: number): void {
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

  /** (crash) slide / spin / wait. Returns true when the car is gone (towed away). */
  private stepWreck(v: Vehicle, c: Ctx, dt: number): boolean {
    const w = v.wreck!;
    const hs = Math.hypot(w.vx, w.vz);
    // (crash) tyre friction: rolling along its length is easy, sliding sideways is not; snow off the road stops it sooner
    const mu = this.world.isOnRoad(v.x, v.z) ? 0.35 : 0.6;
    const hfx = -Math.sin(v.yaw),
      hfz = -Math.cos(v.yaw),
      hrx = Math.cos(v.yaw),
      hrz = -Math.sin(v.yaw);
    let vl = w.vx * hfx + w.vz * hfz,
      vs = w.vx * hrx + w.vz * hrz;
    const dl = mu * 9.81 * 0.8 * dt,
      ds = mu * 9.81 * dt; // its driver stands on the brake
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
        v.wreck = null; // back to the lane and off it goes
        v.v = 0;
      }
    }
    c.bodies.push(v);
    return false;
  }

  get groomerCount(): number {
    return this.groomers.filter((g) => g.active).length;
  }

  /** Send the police van towards (x, z). */
  callPolice(c: Ctx): void {
    if (this.police) {
      this.policeLeaving = false;
      return;
    }
    const v = this.blankV();
    const a = this.rng.next() * Math.PI * 2;
    // come in from a road ~120 m away if there is one, else from the open snow
    const cur = this.net.nearest(c.px + Math.cos(a) * 120, c.pz + Math.sin(a) * 120, 80);
    if (cur) {
      this.net.sample(cur, tmp);
      v.x = tmp[0];
      v.z = tmp[1];
    } else {
      v.x = c.px + Math.cos(a) * 120;
      v.z = c.pz + Math.sin(a) * 120;
    }
    v.type = 6;
    v.color = new THREE.Color("#f4f6f8");
    v.active = true;
    v.vmax = 7.5;
    v.r = 2;
    v.role = null;
    v.y = this.world.heightAt(v.x, v.z);
    this.police = v;
    this.policeLeaving = false;
  }
  dismissPolice(): void {
    if (this.police) this.policeLeaving = true;
  }

  private updatePolice(c: Ctx): void {
    const v = this.police;
    if (!v || this.policeExternal) return;
    const dt = c.dt;
    const dx = c.px - v.x,
      dz = c.pz - v.z;
    const d = Math.hypot(dx, dz);
    if (this.policeLeaving) {
      v.v = Math.min(v.vmax * 1.4, v.v + 3 * dt);
      v.yaw += angDiff(v.yaw, Math.atan2(dx, dz)) * Math.min(1, dt * 2);
      if (d > 220) this.police = null;
    } else {
      v.yaw += angDiff(v.yaw, Math.atan2(-dx, -dz)) * Math.min(1, dt * 2.5);
      const want = d > 6 ? v.vmax : 0;
      v.v += clamp(want - v.v, -8 * dt, 3 * dt);
      if (d < 4.5 && c.pmode !== "inside") {
        this.onArrest?.();
        this.policeLeaving = true;
      }
      this.sirenT -= dt;
      if (this.sirenT <= 0 && d < 120) {
        this.sirenT = 3;
        c.say("NII-NAU NII-NAU!", v.x, v.y + 3.2, v.z, true);
      }
    }
    if (!this.police) return;
    v.x += -Math.sin(v.yaw) * v.v * dt;
    v.z += -Math.cos(v.yaw) * v.v * dt;
    const fx = -Math.sin(v.yaw),
      fz = -Math.cos(v.yaw);
    const fy = this.world.heightAt(v.x + fx * 2.5, v.z + fz * 2.5),
      by = this.world.heightAt(v.x - fx * 2.5, v.z - fz * 2.5);
    v.y = (fy + by) / 2;
    v.pitch = Math.atan2(fy - by, 5);
  }

  /** Snowcats crawl up the pistes in the evening and night, grooming. */
  private updateGroomers(c: Ctx): void {
    const h = ((c.hour % 24) + 24) % 24;
    const on = (h >= 17 || h < 8 || wx.kind === "powder") && this.runs.length > 0; // (wx) groomers out on the fresh-powder morning
    const target = on ? Math.round(MAX_GROOMERS * c.budget) : 0;
    let n = 0;
    for (const g of this.groomers) if (g.active) n++;
    const dt = c.dt;
    for (const g of this.groomers) {
      if (!g.active) {
        if (n >= target) continue;
        // spawn near the bottom half of a run close to the player
        for (let tries = 0; tries < 8; tries++) {
          const ri = this.rng.int(this.runs.length);
          const run = this.runs[ri];
          if (Math.hypot(run.cx - c.px, run.cz - c.pz) > 700 + run.rad) continue;
          const gs = (run.n - 1) * 4 * this.rng.range(0.3, 1);
          // (popin) a snowcat (lit, drawn to 900 m) starts its climb out of sight, not on the slope in plain view
          const gf = clamp(gs / 4, 0, run.n - 1.001),
            gi = Math.floor(gf),
            gt = gf - gi,
            rp = run.pts;
          const sx = rp[gi * 2] + (rp[gi * 2 + 2] - rp[gi * 2]) * gt + Math.cos(ri) * 4,
            sz = rp[gi * 2 + 1] + (rp[gi * 2 + 3] - rp[gi * 2 + 1]) * gt;
          if (!c.fill && !spawnHidden(c, sx, this.world.heightAt(sx, sz), sz, 900, 150, 4)) continue;
          g.run = ri;
          g.s = gs;
          g.type = 5;
          g.color = new THREE.Color(this.rng.chance(0.7) ? "#c8141e" : "#f0f0f0");
          g.active = true;
          g.v = this.rng.range(2, 3.2);
          g.role = null;
          g.r = 3;
          g.x = sx; // (popin) where it starts (was the run centre for its first frame: a one-frame flash there)
          g.z = sz;
          g.y = this.world.heightAt(sx, sz);
          n++;
          break;
        }
        continue;
      }
      const run = this.runs[g.run];
      g.s -= g.v * dt;
      // (popin) done / surplus snowcats leave only out of sight (far away: always)
      const gone = g.s <= 0 || n > target;
      if ((gone && (c.fill || unseen(c, g.x, g.y, g.z, 900))) || Math.hypot(run.cx - c.px, run.cz - c.pz) > 800 + run.rad) {
        g.active = false;
        n--;
        continue;
      }
      let f = g.s / 4;
      f = clamp(f, 0, run.n - 1.001);
      const i = Math.floor(f),
        t = f - i;
      const p = run.pts;
      const x = p[i * 2] + (p[i * 2 + 2] - p[i * 2]) * t,
        z = p[i * 2 + 1] + (p[i * 2 + 3] - p[i * 2 + 1]) * t;
      // climbing: facing up the run (towards decreasing s)
      const yaw = Math.atan2(p[i * 2 + 2] - p[i * 2], p[i * 2 + 3] - p[i * 2 + 1]);
      g.x = x + Math.cos(g.run) * 4;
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

  /** (deer) A moving traffic vehicle whose front half overlaps a body of radius r at (x, z) (src/npc/reindeer.ts). The live object. */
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
  /** (npcsit) the nearest ski bus / tour coach (type 2, traffic or scripted) within r of (x, z), for people waiting at a shelter */
  busNear(x: number, z: number, r: number): TrafficCar | null {
    let best: TrafficCar | null = null,
      bd = r;
    for (const l of [this.list, this.props] as TrafficCar[][])
      for (const v of l) {
        if (!v.active || v.type !== 2 || Math.abs(v.x - x) > r || Math.abs(v.z - z) > r) continue;
        if ((v as { willStop?: boolean }).willStop && Math.abs(v.v) >= 0.5) continue; // (join) the ski bus line (src/bus/line.ts) about to stop: noticed once it stands
        const d = Math.hypot(v.x - x, v.z - z);
        if (d < bd) (bd = d), (best = v);
      }
    return best;
  }
  /** (deer) length / width of a traffic vehicle type */
  static dims(type: number): [number, number] {
    return [LEN[type] ?? 4.4, TRAFFIC_WID[type] ?? 1.8];
  }

  private lane(v: Vehicle): number {
    const road = (v.type === 3 ? this.snowNet : this.net).roads[v.cur.r];
    // (vehicles) wide enough that two oncoming vehicles' bodies clear each other (bus / plough keep further right)
    return v.type === 3 ? 0.8 : Math.max(1.4, road.width / 4, footOf(v)[0] + 0.5);
  }

  /** (vehicles) body footprint [half width, front, rear] of a traffic vehicle (tests / overlap scans) */
  footprint(v: Vehicle): [number, number, number] {
    return footOf(v);
  }
  /** (vehicles) same for a drivable / parked vehicle kind in a paint colour */
  kindFootprint(kind: string, color: string): [number, number, number] {
    return shapeFoot(kind, color);
  }

  /**
   * (sled) Traffic snowmobiles are solid: push a walker / skier (the player, via NpcSystem.pushPlayer) out of the
   * sled's body box (the model footprint) instead of only the round body (r 1.0 left the nose / tail and a
   * fast-moving sled walk-through-able). Hard push like the poliisi vans (src/npc/police.ts pushOut).
   * Returns true when it pushed. Being run over by one is src/drive/impacts.ts traffic().
   */
  pushOut(p: { x: number; z: number; vx?: number; vz?: number }, r = 0.4): boolean {
    let pushed = false;
    for (const v of this.list) {
      if (!v.active || v.type !== 3) continue;
      const dx = p.x - v.x,
        dz = p.z - v.z;
      if (Math.abs(dx) > 4 || Math.abs(dz) > 4) continue;
      const f = footOf(v);
      const fx = -Math.sin(v.yaw),
        fz = -Math.cos(v.yaw),
        rx = Math.cos(v.yaw),
        rz = -Math.sin(v.yaw);
      const off = (f[1] - f[2]) / 2; // box centre is off the model origin when nose / tail differ
      const lf = dx * fx + dz * fz - off,
        lr = dx * rx + dz * rz;
      const hl = (f[1] + f[2]) / 2 + r,
        hw = f[0] + r;
      if (Math.abs(lf) >= hl || Math.abs(lr) >= hw) continue;
      let nx: number, nz: number, k: number;
      if (hl - Math.abs(lf) < hw - Math.abs(lr)) {
        k = (hl - Math.abs(lf)) * Math.sign(lf || 1);
        nx = fx;
        nz = fz;
      } else {
        k = (hw - Math.abs(lr)) * Math.sign(lr || 1);
        nx = rx;
        nz = rz;
      }
      p.x += nx * k;
      p.z += nz * k;
      if (p.vx !== undefined && p.vz !== undefined) {
        const sx = nx * Math.sign(k),
          sz = nz * Math.sign(k);
        const vn = p.vx * sx + p.vz * sz;
        if (vn < 0) {
          p.vx -= sx * vn;
          p.vz -= sz * vn;
        }
      }
      pushed = true;
    }
    for (const q of this.props) if (q.active && boxPush(p, q.x, q.z, q.yaw, q.box, r, q.v)) pushed = true; // (busfix) the tour bus is solid
    return pushed;
  }

  /** (vehicles) nothing (traffic, police, drivable cars) within `r` m of (x, z) */
  private clearAt(x: number, z: number, r: number): boolean {
    for (const o of this.list) if (o.active && Math.hypot(o.x - x, o.z - z) < r + footOf(o)[1] + 3) return false;
    if (this.police && Math.hypot(this.police.x - x, this.police.z - z) < r + 6) return false;
    for (const o of this.solids) if (Math.hypot(o.x - x, o.z - z) < r + 6) return false;
    for (const o of this.props) if (o.active && Math.hypot(o.x - x, o.z - z) < r + o.box[1] + 3) return false; // (busfix)
    return true;
  }

  /**
   * (vehicles) Free road (m) ahead of v: how far it can move along its heading before its footprint (plus a little
   * side clearance) touches another vehicle's (exact swept-box test, see sweep()). Pairs that would hit each other
   * (crossing, merging, side by side, already touching) don't both wait: the one nearer the conflict - or, when
   * they already touch, the one in front - goes first. Oncoming traffic only counts when it has stopped (wrecks,
   * jams); it has its own lane (lane()).
   */
  private gapAhead(v: Vehicle): number {
    const F = footOf(v);
    let free = 40;
    const ix = this.list.indexOf(v);
    for (const o of this.list) {
      if (o === v || !o.active || Math.abs(o.x - v.x) > 50 || Math.abs(o.z - v.z) > 50) continue;
      const moving = !o.wreck && o.v > 0.3;
      if (moving && Math.abs(angDiff(v.yaw, o.yaw)) > 2.4) continue; // oncoming, in its own lane
      const g = sweep(v.x, v.z, v.yaw, F, o.x, o.z, o.yaw, footOf(o), 0.3);
      if (g >= free) continue;
      if (!o.wreck) {
        const g2 = sweep(o.x, o.z, o.yaw, footOf(o), v.x, v.z, v.yaw, F, 0.3);
        if (g2 < 40) {
          // both would hit: the one further from the conflict waits; touching already -> the one behind waits
          const ahead = (v.x - o.x) * -Math.sin(o.yaw) + (v.z - o.z) * -Math.cos(o.yaw) > (o.x - v.x) * -Math.sin(v.yaw) + (o.z - v.z) * -Math.cos(v.yaw);
          if (g < g2 - 0.5 || (Math.abs(g - g2) <= 0.5 && (g + g2 < 0.5 ? ahead : this.list.indexOf(o) > ix))) continue;
        }
      }
      free = g;
    }
    const obstacle = (x: number, z: number, yaw: number, f: [number, number, number]) => {
      if (Math.abs(x - v.x) > 50 || Math.abs(z - v.z) > 50) return;
      free = Math.min(free, sweep(v.x, v.z, v.yaw, F, x, z, yaw, f, 0.3));
    };
    for (const o of this.groomers) if (o.active) obstacle(o.x, o.z, o.yaw, FOOT[5]);
    if (this.police) obstacle(this.police.x, this.police.z, this.police.yaw, FOOT[6]);
    for (const o of this.solids) if (Math.abs(o.x - v.x) < 50 && Math.abs(o.z - v.z) < 50) obstacle(o.x, o.z, o.yaw, shapeFoot(o.kind, o.color));
    // (busfix) scripted vehicles: queue behind them; one coming the other way (in its own lane) only counts once it has stopped
    for (const o of this.props) if (o.active && (o.v < 0.3 || Math.abs(angDiff(v.yaw, o.yaw)) <= 2.4)) obstacle(o.x, o.z, o.yaw, o.box);
    return free;
  }

  /**
   * (sledturn) Speed a trail snowmobile can carry into what is ahead: the next bend of its own trail (braking at
   * ~2.5 m/s² from there), and right now while its heading still lags the trail (just past a junction turn).
   */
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
      const turn = Math.acos(clamp((ux * wx + uz * wz) / (Math.hypot(ux, uz) * Math.hypot(wx, wz) || 1), -1, 1));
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
      if (type !== 3 && road.kind !== "main" && (type === 4 || r.chance(0.5))) continue; // prefer main roads
      const cur = net.cursorAt(s, r);
      net.sample(cur, tmp);
      const d = Math.hypot(tmp[0] - c.px, tmp[1] - c.pz);
      // (popin) out of sight now and over the next few seconds of camera travel: no car on the road ahead out of nowhere
      if (d > SPAWN_R || (!initial && (d < 150 || !spawnHidden(c, tmp[0], this.world.heightAt(tmp[0], tmp[1]), tmp[1], 600, 150)))) continue;
      const su = r.next();
      const style = type === 0 ? STYLE_SPAWN.findIndex((q) => su < q) : undefined; // (vehicles) car variety
      const sf = FOOT[type === 0 ? STYLE_ROW[style!] : type];
      if (!this.clearAt(tmp[0] - tmp[3] * 2, tmp[1] + tmp[2] * 2, sf[1] + sf[2])) continue; // (vehicles) never on top of another
      v.type = type;
      v.style = style;
      v.cur = cur;
      v.vmax =
        type === 3
          ? r.range(7, 10.5)
          : // (sledturn) trail sleds 25–38 km/h (were up to 43)
            road.kind === "main"
            ? r.range(11, 15)
            : r.range(6, 9);
      if (type === 2) v.vmax *= 0.8;
      if (type === 4) v.vmax = 7;
      v.v = v.vmax * 0.8;
      v.color =
        type === 1
          ? PAINTS[r.chance(0.5) ? 1 : 0]
          : type === 2
            ? new THREE.Color(r.chance(0.5) ? "#1f5fbf" : "#e7e7e7")
            : type === 4
              ? new THREE.Color("#ff7a00")
              : type === 3
                ? new THREE.Color(r.pick(["#d01818", "#1a1a1a", "#f2c400", "#1e7d32", "#1747a6"]))
                : r.pick(PAINTS);
      if (type === 0 && style! < 8) v.color = new THREE.Color(paintForVariant("#" + v.color.getHexString(), ROWS[STYLE_ROW[style!]][1])); // (vehicles) look rides on the paint
      v.look = type === 3 ? makeLook(r, "local") : null;
      if (v.look) v.look.hatType = 1;
      v.x = tmp[0] - tmp[3] * 2;
      v.z = tmp[1] + tmp[2] * 2;
      v.y = this.world.heightAt(v.x, v.z);
      v.yaw = Math.atan2(-tmp[2], -tmp[3]);
      v.r = type === 2 || type === 4 ? 2.5 : type === 3 ? 1.0 : 1.6;
      v.honkT = 0;
      v.stopT = 0;
      v.active = true;
      return true;
    }
    return false;
  }

  update(c: Ctx): void {
    if (Math.hypot(c.px - this.nearX, c.pz - this.nearZ) > 50) {
      this.nearX = c.px;
      this.nearZ = c.pz;
      this.net.segmentsNear(c.px, c.pz, SPAWN_R, this.near);
      this.snowNet.segmentsNear(c.px, c.pz, SPAWN_R, this.snowNear);
    }
    const h = ((c.hour % 24) + 24) % 24;
    const traffic = h < 5 ? 0.25 : h < 7 ? 0.4 : h < 22 ? 1 : 0.6;
    const roadDensity = clamp(this.near.length / 60, 0, 1);
    const target = Math.min(MAX_VEHICLES, Math.round(MAX_VEHICLES * traffic * roadDensity * c.budget * wxCrowd("traffic"))); // (wx) (season)
    this.updateGroomers(c);
    this.updatePolice(c);
    let active = this.activeCount;
    const initial = !!c.fill && active < target; // (popin) fill anywhere only after a camera cut (was: whenever none were active)
    for (let k = 0; k < (initial ? MAX_VEHICLES : 1) && active < target; k++) {
      const v = this.list.find((q) => !q.active);
      if (!v) break;
      if (this.spawn(v, c, initial)) active++;
    }
    const dt = c.dt;
    const obs = c.obstacles;
    for (const v of this.list) {
      if (!v.active) continue;
      const d = Math.hypot(v.x - c.px, v.z - c.pz);
      if (d > DESPAWN_R || (active > target + 3 && d > 250 && unseen(c, v.x, v.y, v.z, 600))) {
        v.active = false;
        active--;
        continue;
      }
      if (v.wreck) {
        if (this.stepWreck(v, c, dt)) active--;
        continue;
      }
      const net = v.type === 3 ? this.snowNet : this.net;
      // brake for anything in our lane ahead
      const fx = -Math.sin(v.yaw),
        fz = -Math.cos(v.yaw);
      const half = LEN[v.type] / 2;
      let free = 40;
      const check = (ox: number, oz: number, w: number) => {
        const rx = ox - v.x,
          rz = oz - v.z;
        const along = rx * fx + rz * fz;
        if (along < 0 || along > 40) return;
        const side = Math.abs(rx * -fz + rz * fx);
        if (side < w) free = Math.min(free, along - half);
      };
      for (let i = 0; i < obs.length; i += 2) check(obs[i], obs[i + 1], 1.5);
      check(c.px, c.pz, 1.8);
      // (vehicles) other vehicles: swept footprint test (was: one point per car, which missed cars on curves /
      // merging and anything crossing, so cars drove into each other)
      free = Math.min(free, this.gapAhead(v));
      // (sled) a snowmobile that has slowed / stopped for you waits while you stand right beside it (the rider
      // glares at you instead of revving off), so you can walk up and hijack it like a stopped car
      if (v.type === 3 && v.v < 2.5 && (c.pmode === "walk" || c.pmode === "ski") && Math.hypot(c.px - v.x, c.pz - v.z) < 3.2) free = 0;
      let want = Math.min(v.vmax * wx.traffic, Math.max(0, (free - 2.2) * 0.9)); // (wx) slower in a blizzard
      if (v.type === 3) want = Math.min(want, this.sledBendV(net, v)); // (sledturn) ease off for bends
      const acc = want < v.v ? 6 : 2;
      v.braking = want < v.v - 0.4 || (v.v < 0.3 && want < 0.3); // (vehicles) brake lights (held while stopped)
      v.v += clamp(want - v.v, -acc * dt, acc * dt);
      if (v.v < 0.3 && free < 10) {
        v.stopT += dt;
        if (v.stopT > 6 && v.honkT <= 0 && this.onHonk && d < 60) {
          v.honkT = 12;
          this.onHonk(
            v.x,
            v.y + 2,
            v.z,
            v.type === 4 ? "Out of the way, I'm plowing here!" : this.rng.pick(["TÖÖT!", "Poro! Again!", "*honk honk*", "Liiku nyt! (Move it!)", "Perkele…"]),
          );
        }
      } else v.stopT = 0;
      v.honkT -= dt;
      net.advance(v.cur, v.v * dt, this.rng, (k: RoadKind) => (k === "main" ? 2 : k === "street" ? 0.8 : 1));
      net.sample(v.cur, tmp);
      const lane = this.lane(v);
      const tx = tmp[0] - tmp[3] * lane,
        tz = tmp[1] + tmp[2] * lane;
      const k = 1 - Math.exp(-(v.type === 3 ? 3.5 : 6) * dt); // (sledturn) sleds round the trail's corners off a bit more
      let mx = (tx - v.x) * k,
        mz = (tz - v.z) * k;
      if (v.type === 3) {
        // (sledturn) no sprinting to catch up with the trail after cutting a corner
        const ml = Math.hypot(mx, mz),
          mmax = Math.max(1, v.v) * 1.1 * dt;
        if (ml > mmax) {
          mx *= mmax / ml;
          mz *= mmax / ml;
        }
      }
      v.x += mx;
      v.z += mz;
      if (Math.hypot(mx, mz) > 0.001) {
        const dy = angDiff(v.yaw, Math.atan2(-mx, -mz)) * Math.min(1, dt * 5);
        v.yaw += v.type === 3 ? clamp(dy, -SLED_YAW * dt, SLED_YAW * dt) : dy; // (sledturn) no snapping round
      }
      const fy = this.world.heightAt(v.x + fx * half, v.z + fz * half);
      const by = this.world.heightAt(v.x - fx * half, v.z - fz * half);
      v.y = (fy + by) / 2;
      v.pitch = Math.atan2(fy - by, half * 2);
      c.bodies.push(v);
    }
  }

  render(c: Ctx): void {
    const counts = new Array<number>(NROWS).fill(0); // (vehicles) per instanced row
    let nb = 0;
    let nbc = 0;
    const flash = Math.floor(c.time * 5) % 2;
    const beacon = (m: THREE.Matrix4, t: number, i: number) => {
      const b = BEACON[t];
      if (!b || nbc >= BEACON_CAP) return;
      const on = (flash + i) % 2 === 0;
      Mb.makeTranslation(t === 6 ? (i ? 0.5 : -0.5) : 0, b[0], b[1]).scale(_bs.set(on ? 1.15 : 0.8, 1, on ? 1.15 : 0.8)); // (popin) no per-frame Vector3
      Mb.premultiply(m);
      this.beacons.setMatrixAt(nbc, Mb);
      this.beacons.setColorAt(nbc++, t === 6 ? (on ? BLUE_ON : BLUE_OFF) : on ? ORANGE_ON : ORANGE_OFF);
    };
    const h = ((c.hour % 24) + 24) % 24;
    const dark = skyNight(h); // (vehicles) same day/night curve as the sky
    vehicleLighting(dark); // (vehicles) reflections fade / lamps bloom at night
    this.beamMat.opacity = 0.55 * dark;
    lampGlow.on = !quality.spec.bloom && dark > 0.2; // (vehicles) halos only once it is actually dark
    const all = this.police ? [...this.list, ...this.groomers, this.police] : [...this.list, ...this.groomers];
    for (const v of all) {
      if (!v.active) continue;
      if (lodFor(c, v.x, v.y, v.z, v.type === 5 ? 900 : 600) < 0 && Math.hypot(v.x - c.cam.x, v.z - c.cam.z) > 40) continue;
      const t = v.type;
      E.set(v.pitch, v.yaw, v.wreck ? v.wreck.dmg * 0.05 : 0, "YXZ"); // (crash) a wrecked car sits a bit crooked
      Q.setFromEuler(E);
      P.set(v.x, v.y, v.z);
      M.compose(P, Q, ONE);
      const row = rowOf(v); // (vehicles) car styles have their own rows
      const i = counts[row]++;
      if (i >= ROW_CAP[row]) continue;
      for (let k = 0; k < 4; k++) this.meshes[row][k].setMatrixAt(i, M);
      this.meshes[row][0].setColorAt(i, v.color);
      this.meshes[row][2].setColorAt(i, v.braking && !v.wreck ? BRAKE : LAMP); // (vehicles)
      pushLamps(TSHAPES[row], M, true, dark);
      if (v.wreck) {
        // (crash) hazard lights: four orange blinkers at the corners
        const on = Math.floor(c.time * 2.4) % 2 === 0;
        const hl = LEN[t] / 2 + 0.02;
        for (const [sx, sz] of [
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ] as const) {
          if (nbc >= BEACON_CAP) break;
          Mb.makeTranslation(sx * 0.72, 0.8, sz * hl).scale(HAZ_SCALE);
          Mb.premultiply(M);
          this.beacons.setMatrixAt(nbc, Mb);
          this.beacons.setColorAt(nbc++, on ? ORANGE_ON : ORANGE_OFF);
        }
      }
      if (dark > 0 && nb < MAX_VEHICLES + MAX_GROOMERS + 2) {
        Mb.copy(M);
        if (t === 2 || t === 4) Mb.multiply(_bm.makeTranslation(0, 0, -3.8)); // (popin) scratch matrices, no per-frame allocation
        if (t === 5) Mb.multiply(_bm.makeTranslation(0, 0, -1.5).scale(_bs.set(1.6, 1, 1.3)));
        this.beams.setMatrixAt(nb++, Mb);
      }
      beacon(M, t, 0);
      if (t === 6) beacon(M, t, 1);
      if (t === 3 && v.look) {
        // (sled) astride, feet on the boards, hands on the grips (src/player/ridePose.ts); the rider's root at the seat anchor
        sledRidePose(this.riderPose, {
          role: 0,
          scale: v.look.scale,
          bulk: v.look.bulk,
          speed: v.wreck ? 0 : v.v,
          steer: 0,
          time: c.time,
          seed: v.color.r * 7,
        });
        P.set(0, SLED_ANCHOR[0][0], SLED_ANCHOR[0][1]).applyMatrix4(M);
        c.batch.add(P.x, P.y, P.z, v.yaw, this.riderPose, v.look, 0);
      }
    }
    // (busfix) scripted vehicles: drawn like drawExtra ones, with brake lights and hazard blinkers
    for (const q of this.props) {
      if (!q.active || (lodFor(c, q.x, q.y, q.z, 600) < 0 && Math.hypot(q.x - c.cam.x, q.z - c.cam.z) > 40)) continue;
      const m = this.drawExtra(q.type as VType, q.x, q.y, q.z, q.yaw, q.pitch, q.color);
      if (q.braking) this.extras[this.extras.length - 1].lamp = BRAKE;
      if (q.hazard) {
        const on = Math.floor(c.time * 2.4) % 2 === 0;
        for (const [sx, sz] of [
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ] as const) {
          if (nbc >= BEACON_CAP) break;
          Mb.makeTranslation(sx * (q.box[0] - 0.2), 0.95, sz < 0 ? -q.box[1] + 0.1 : q.box[2] - 0.1).scale(HAZ_SCALE);
          Mb.premultiply(m);
          this.beacons.setMatrixAt(nbc, Mb);
          this.beacons.setColorAt(nbc++, on ? ORANGE_ON : ORANGE_OFF);
        }
      }
    }
    for (const e of this.extras) {
      const i = counts[e.t]++;
      if (i >= CAP[e.t]) continue;
      for (let k = 0; k < 4; k++) this.meshes[e.t][k].setMatrixAt(i, e.m);
      this.meshes[e.t][0].setColorAt(i, e.color);
      this.meshes[e.t][2].setColorAt(i, e.lamp ?? LAMP);
      pushLamps(TSHAPES[e.t], e.m, true, dark); // (vehicles) halos for drawExtra cars too
      if (e.t === 6) {
        beacon(e.m, 6, 0);
        beacon(e.m, 6, 1);
      }
    }
    this.extras.length = 0;
    lampGlow.flush();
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
    this.beams.count = nb;
    this.beams.visible = nb > 0;
    this.beams.instanceMatrix.needsUpdate = true;
  }
}
