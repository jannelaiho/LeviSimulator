/**
 * Remote players: drawn with the shared NPC character rig (one CharacterBatch for everybody),
 * interpolated ~INTERP_MS behind the server clock from buffered snapshots, with a floating
 * nametag, chair / gondola / vehicle props and a drunk wobble.
 */
import * as THREE from "three";
import { bankSupport, skiBankSupport } from "../sim/snowBank"; // (banks)
import type { World } from "../types";
import { CharacterBatch, newPose, type HandPose, type Look, type Pose } from "../npc/rig";
import type { GateIn } from "../hands/timing";
import {
  buttPose,
  boardOnShoulder,
  boardPose,
  crashPose,
  drunkOverlay,
  equipmentBoardYaw,
  equipmentPose,
  gaitAir,
  gaitReset,
  gaitTrack,
  jumpPose,
  idlePose,
  locoPose,
  locoWeight,
  newGait,
  seatedPose,
  skiPose,
  skisOnShoulder,
} from "../npc/anim"; // (gait) shared Gait driver
import { F, MODES, rideDriver, rideSeat, ROOM_CAP, VEHICLES, wireToYaw, type WireLook, type WireState } from "./protocol";
import { xcFromWire } from "./protocol"; // (xc)
import { newXcAnim, xcAdvance, xcPose, type XcAnim } from "../npc/xcAnim"; // (xc)
import { toLook } from "./identity";
import { remoteEmote } from "../player/emotes";
import { remoteSkiPose } from "../player/shotskiPose"; // (shotski)
import { airPose, poleStroke } from "../player/avatar";
import { FallAnim, groundNormal, type FallInput } from "../npc/ragdoll";
import { THROW_TOTAL, gunPose, isGun, throwPose, weaponFromBits, type WeaponId } from "../combat/weapons";
import { RIDE_SEATS, seatOffset } from "../sim/vehicle"; // (remotecar) RIDE_SEATS
import { kickSledPose, sledRidePose } from "../player/ridePose"; // (sled)
import type { VehicleKind } from "../sim/driveTypes";
import { SinkSmoother, skiSinkAt, snowSinkAt, snowSoftness } from "../fx/snowDepth"; // (tracks) (gait) snowSoftness (deepski) skiSinkAt
import { benchPose } from "../player/sit"; // (sit)
import { remoteFightPose } from "../combat/remotePose"; // (fight2)
import { seatHeightAt } from "../world/seats"; // (sit)
import { climbFromWire, remoteClimbKind, remoteClimbPose } from "../player/climbPose"; // (climb)
import { bareLook } from "../npc/look";

/** A drivable vehicle's rendered transform (a remote driver's car, or the local player's car). */
export interface CarPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** signed forward speed m/s */
  speed: number;
  kind: VehicleKind;
  /** (remotecar) detailed see-through model: local z (+ = rear) of its front / rear seat backs (y is then the seat height base) */
  seatZ?: readonly [number, number];
}
const SEAT = { x: 0, y: 0, z: 0 };
/**
 * (remotecar) World position of a seat in a drawn vehicle: RIDE_SEATS (src/sim/vehicle.ts), or, in a detailed model with
 * seat backs (CarPose.seatZ), just in front of the seat back of that row. out.y = height offset above CarPose.y.
 */
export function carSeat(c: CarPose, seat: number, out: { x: number; y: number; z: number }): typeof out {
  seatOffset(c.kind, seat, c.x, c.z, c.yaw, out);
  if (c.seatZ) {
    const tbl = RIDE_SEATS[c.kind] ?? RIDE_SEATS.car;
    const r = tbl[Math.max(0, Math.min(tbl.length - 1, seat))][0];
    const f = -(seat < 2 ? c.seatZ[0] - 0.2 : c.seatZ[1] - 0.18); // hip forward of the seat back
    out.x = c.x + r * Math.cos(c.yaw) - f * Math.sin(c.yaw);
    out.z = c.z - r * Math.sin(c.yaw) - f * Math.cos(c.yaw);
    out.y = 0;
  }
  return out;
}
/** (remotecar) a detailed model drawn for a remote driver's vehicle (src/drive/remoteCars.ts) */
export interface RemoteCarView {
  /** root (ground) height it was placed at */
  y: number;
  /** see-through cabin: seat base height above the root, seat back z (as VShape.seatY / seatZ) */
  seatY?: number;
  seatZ?: readonly [number, number];
}
/** (remotecar) src/drive draws remote players' vehicles with the real models up close: returns null = not drawn (use the boxy prop) */
export const remoteCarModel: {
  fn:
    | ((id: number, kind: VehicleKind, color: number, x: number, z: number, yaw: number, speed: number, flags: number, dt: number) => RemoteCarView | null)
    | null;
  drop: ((id: number) => void) | null;
} = { fn: null, drop: null };
/** (remotecar) detailed models only this close (m); the boxy prop beyond (with a little hysteresis) */
const CAR_DETAIL_M = 150;
/** Sitting height above the vehicle origin. */
const seatLift = (kind: VehicleKind) => (kind === "snowmobile" || kind === "kicksled" ? 0.35 : 0.25);

/** (crash) src/drive/crash.ts styles remote players' car props (damage tint, rollover) from their wire flags. */
export const remoteCarLook: { fn: ((id: number, prop: THREE.Group, flags: number, dt: number) => void) | null } = { fn: null };
/** (ride) src/player/reindeerRide.ts poses remote reindeer riders (and draws the reindeer): returns the smoothing rate, null = not riding. on = could be riding (walk, no vehicle, outdoors, not knocked down); y = the ground under them */
/** (sled) a remote sledder: draws their sled (riding / carrying) and poses them; returns the smoothing rate or null (src/sledhill) */
export const remoteSled: {
  pose:
    | ((
        id: number,
        s: { x: number; z: number; yaw: number; speed: number; steer: number; vcol: number },
        mode: string,
        down: boolean,
        tp: Pose,
        y: number,
        time: number,
        dt: number,
      ) => number | null)
    | null;
} = { pose: null };
/**
 * A remote passenger of a vehicle this client runs on its own clock (the ski bus, src/bus/line.ts): moves the
 * sample onto that vehicle's seat in our copy, so a late or patchy sender is still drawn inside it.
 */
export const remoteSeat: { at: ((id: number, s: { x: number; z: number; yaw: number; vcol: number }) => void) | null } = { at: null };
export const remoteMount: {
  pose:
    | ((
        id: number,
        s: { x: number; z: number; yaw: number; speed: number; steer: number; vcol: number },
        on: boolean,
        tp: Pose,
        look: Look,
        y: number,
        time: number,
        dt: number,
      ) => number | null)
    | null;
} = { pose: null };

/** Render delay behind the newest data (client sends 10 Hz, server batches 10 Hz). */
export const INTERP_MS = 120;
const MAX_EXTRAP_MS = 250;
/**
 * (mpsync) adaptive render delay per remote player: each sample needs (how late it arrived + the gap since the
 * previous one) of buffer to always have a next sample to interpolate to. We track the mean + deviation of that
 * (like an RTP jitter buffer, so a one-off hitch doesn't stick) and ease the delay toward mean + 2.5 dev
 * (the render clock briefly runs a little slow / fast instead of jumping).
 */
const DELAY_MIN = 110;
const DELAY_MAX = 700;
/** a gap longer than this means the sender was idle (unchanged states are not re-sent) */
const IDLE_GAP_MS = 260;

interface Sample {
  t: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  mode: (typeof MODES)[number];
  speed: number;
  intox: number;
  flags: number;
  steer: number;
  veh: number;
  vcol: number;
  interior: string;
}

const NUM_KEYS = [
  "rootPitch",
  "rootRoll",
  "rootY",
  "crouch",
  "pelvisYaw",
  "torsoPitch",
  "torsoRoll",
  "torsoYaw",
  "headPitch",
  "headYaw",
  "hipL",
  "hipR",
  "legOutL",
  "legOutR",
  "kneeL",
  "kneeR",
  "footPitch",
  "footL",
  "footR",
  "shL",
  "shR",
  "armOutL",
  "armOutR",
  "elbowL",
  "elbowR",
  "twistL",
  "twistR",
  "poleL",
  "poleR",
  "skiYawL",
  "skiYawR",
  "rootYaw",
  "rootX",
  "rootZ",
  "xcSkiL",
  "xcSkiR", // (xc)
] as const;
/** falls (src/npc/ragdoll.ts): body-frame fields the ragdoll drives directly */
const ROOT_KEYS = ["rootPitch", "rootRoll", "rootY", "rootYaw", "rootX", "rootZ"] as const;
const FIN: FallInput = { vx: 0, vz: 0, air: 0, lieYaw: 0, back: null, getUp: -1, roll: true, nx: 0, ny: 1, nz: 0 };

export function sampleFrom(t: number, s: WireState): Sample {
  return {
    t,
    x: s[0] / 100,
    y: s[1] / 100,
    z: s[2] / 100,
    yaw: wireToYaw(s[3]),
    mode: MODES[s[4]] ?? "walk",
    speed: s[5] / 100,
    intox: s[6],
    flags: s[7],
    steer: s[8] / 100,
    veh: s[9],
    vcol: s[10],
    interior: s[11],
  };
}

function lerpAngle(a: number, b: number, k: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}

// ---------------------------------------------------------------- props (shared geometry)
const BOX = new THREE.BoxGeometry(1, 1, 1);
const MAT_CHAIR = new THREE.MeshLambertMaterial({ color: "#c0392b" });
const MAT_METAL = new THREE.MeshLambertMaterial({ color: "#3a3d42" });
const MAT_GLASS = new THREE.MeshLambertMaterial({ color: "#9fc4e0", transparent: true, opacity: 0.25, depthWrite: false });
const MAT_DARK = new THREE.MeshLambertMaterial({ color: "#1a1d22" });

function box(mat: THREE.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(BOX, mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  return m;
}

function chairProp(): THREE.Group {
  const g = new THREE.Group();
  g.add(
    box(MAT_CHAIR, 1.2, 0.1, 0.55, 0, -0.02, 0),
    box(MAT_CHAIR, 1.2, 0.65, 0.08, 0, 0.33, 0.3),
    box(MAT_METAL, 0.07, 2.5, 0.07, 0, 1.3, 0.3),
    box(MAT_METAL, 1.2, 0.05, 0.05, 0, 0.45, -0.5),
  );
  return g;
}
function gondolaProp(): THREE.Group {
  const g = new THREE.Group();
  g.add(
    box(MAT_CHAIR, 1.9, 0.12, 1.9, 0, -0.9, 0),
    box(MAT_GLASS, 1.88, 1.85, 1.88, 0, 0.08, 0),
    box(MAT_METAL, 2, 0.15, 2, 0, 1.05, 0),
    box(MAT_METAL, 0.1, 1.5, 0.1, 0, 1.85, 0),
  );
  return g;
}
/** [length, height, width, cabin?] per VEHICLES kind */
const VDIM: Record<(typeof VEHICLES)[number], [number, number, number, boolean]> = {
  car: [4.3, 0.75, 1.8, true],
  van: [5, 1.4, 2, true],
  taxi: [4.6, 0.75, 1.8, true],
  pickup: [5.2, 0.9, 1.9, true],
  police: [5, 1.3, 2, true],
  snowmobile: [2.8, 0.55, 1.1, false],
  kicksled: [1.6, 0.12, 0.5, false],
  snowcat: [6, 1.6, 3.6, true],
};
function vehicleProp(kind: (typeof VEHICLES)[number], color: number): THREE.Group {
  const [L, H, W, cabin] = VDIM[kind];
  const g = new THREE.Group();
  const paint = new THREE.MeshLambertMaterial({ color });
  g.add(box(paint, W, H, L, 0, 0.3 + H / 2, 0));
  if (cabin) g.add(box(MAT_GLASS, W * 0.92, 0.7, L * 0.45, 0, 0.3 + H + 0.35, 0.1), box(paint, W * 0.94, 0.06, L * 0.46, 0, 0.3 + H + 0.72, 0.1));
  if (kind === "snowmobile") g.add(box(MAT_DARK, 1.4, 0.06, 0.25, 0, 0.03, -0.9), box(MAT_DARK, 0.5, 0.15, 1.6, 0, 0.1, 0.4));
  if (kind === "snowmobile") g.add(box(MAT_DARK, 0.84, 0.05, 0.05, 0, 1.0, -0.28), box(MAT_DARK, 0.05, 0.16, 0.05, 0, 0.92, -0.3)); // (sled) handlebar where src/player/ridePose.ts puts the hands
  if (kind === "car" || kind === "taxi" || kind === "pickup" || kind === "police" || kind === "van")
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(MAT_DARK, 0.25, 0.6, 0.6, (sx * W) / 2, 0.3, (sz * L) / 3));
  if (kind === "kicksled") g.add(box(MAT_METAL, 0.04, 1.0, 0.04, -0.2, 0.6, 0.6), box(MAT_METAL, 0.04, 1.0, 0.04, 0.2, 0.6, 0.6));
  return g;
}

// ---------------------------------------------------------------- nametag
function makeTag(nick: string, jacket: THREE.Color): { sprite: THREE.Sprite; redraw: (n: string) => void } {
  const cv = document.createElement("canvas");
  cv.width = 256;
  cv.height = 64;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.renderOrder = 999;
  sprite.center.set(0.5, 0);
  const redraw = (n: string) => {
    const g = cv.getContext("2d")!;
    g.clearRect(0, 0, 256, 64);
    g.font = "bold 30px system-ui, sans-serif";
    const w = Math.min(250, g.measureText(n).width + 52);
    const x0 = (256 - w) / 2;
    g.fillStyle = "rgba(10,14,24,0.62)";
    g.beginPath();
    g.roundRect(x0, 10, w, 44, 22);
    g.fill();
    g.fillStyle = `#${jacket.getHexString()}`;
    g.beginPath();
    g.arc(x0 + 22, 32, 8, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#fff";
    g.textBaseline = "middle";
    g.fillText(n, x0 + 38, 33, w - 44);
    tex.needsUpdate = true;
  };
  redraw(nick);
  return { sprite, redraw };
}

// ---------------------------------------------------------------- one remote player
/** (throw) pose overlay for a remote player who just threw what they carried (src/player/throwables.ts sets it) */
export const remoteToss: { pose: ((id: number, p: Pose) => number | null) | null } = { pose: null };
/** What a remote player is doing, for its hand actions (one object, refilled per player per frame). */
export interface RemoteHandGate extends GateIn {
  yaw: number;
  /** the whole body may turn to face someone (standing still on foot) */
  turn: boolean;
  /** an improvised weapon / gun in the right hand: the left hand does it */
  armed: boolean;
  /** carrying a drink (in the right hand) */
  cup: boolean;
}
/**
 * Hand actions of a remote player (src/hands): handing over, eating, drinking. Returns the smoothing rate, or null
 * when its hands are free.
 */
export const remoteHands: { pose: ((id: number, p: Pose, g: RemoteHandGate) => number | null) | null } = { pose: null };
const HAND_GATE: RemoteHandGate = {
  mode: "",
  speed: 0,
  grounded: true,
  fighting: false,
  down: false,
  busy: false,
  yaw: 0,
  turn: false,
  armed: false,
  cup: false,
};

export class RemotePlayer {
  look: Look;
  samples: Sample[] = [];
  cur: Sample | null = null;
  visible = false;
  readonly head = new THREE.Vector3();
  sceneGeneration = 0;
  private outsideScene = true;
  readonly group = new THREE.Group();
  private tag: { sprite: THREE.Sprite; redraw: (n: string) => void };
  private target: Pose = newPose();
  private pose: Pose = newPose();
  private lean = 0;
  private tuck = 0;
  /** (gait) walk cycle driven by the interpolated (smoothed) positions actually shown, not the wire speed */
  private gt = newGait(Math.random() * 6);
  /** (gait) shown height last frame and its smoothed rate (jump phase for remote players) */
  private gY = NaN;
  private gVy = 0;
  private prevMode = "";
  private equipmentT = 1;
  private equipmentOn = false;
  private prevButt = false;
  /** fall / knockdown ragdoll (same animation as the local player's), fed by the wire state */
  private fall: FallAnim | null = null;
  private fallKey = "";
  private upT = 0;
  private lastYaw = 0;
  private velX = 0;
  private velZ = 0;
  /** ground velocity of the player as drawn (m/s), from the interpolated positions */
  get velocityX(): number {
    return this.velX;
  }
  get velocityZ(): number {
    return this.velZ;
  }
  private lastX = NaN;
  private lastZ = NaN;
  private chair: THREE.Group | null = null;
  private gondola: THREE.Group | null = null;
  private vehicle: THREE.Group | null = null;
  private vehKey = "";
  /** (remotecar) their vehicle is drawn as a detailed model this frame */
  private detailed = false;
  private seed = Math.random() * 10;
  /** (tracks) smoothed visual sink into deep snow */
  private sink = new SinkSmoother();
  /** double-pole stroke phase 0..1 (F.pole), animated locally */
  private polePhase = 0;
  private xcAnim: XcAnim | null = null; // (xc) cross-country pose blend + free-running stroke phase
  /** improvised weapon in the right hand (flags bits 16..19), where the body was drawn this frame; at = seconds into a throw (-1 = none) */
  readonly held = { id: null as WeaponId | null, at: -1, far: false, x: 0, y: 0, z: 0, yaw: 0, aimYaw: 0 };
  /** the climb act they are drawn in (CA; a hang on a wall ladder is drawn as the ladder climb), -1 = none */
  get climbKind(): number {
    return remoteClimbKind(this.id);
  }
  /** (guns, src/player/guns.ts) shouldered until this performance.now()/1000 (set when they fire); aim pitch (rad) */
  aimUntil = 0;
  aimPitch = 0;
  aimYaw = 0;
  private throwT0 = -1;
  private throwSeen = false;
  /** the smoothed pose drawn this frame (for hand-held props: src/player/crime.ts) */
  get drawnPose(): Pose {
    return this.pose;
  }
  /** this player's car this frame (when driving), for passengers to sit in */
  car: CarPose | null = null;

  /** The latest interpolated state's visual outfit, including hot-tub clothing state. */
  get renderedLook(): Look {
    const s = this.cur;
    return s?.mode === "walk" && (s.flags & F.bathing) !== 0 ? bareLook(this.look) : this.look;
  }

  constructor(
    readonly id: number,
    public nick: string,
    look: WireLook,
  ) {
    this.look = toLook(look);
    this.tag = makeTag(nick, this.look.jacket);
    this.group.add(this.tag.sprite);
    this.group.name = `remote-${id}`;
  }

  rename(n: string): void {
    this.nick = n;
    this.tag.redraw(n);
  }

  /** the name tag over their head (other marks ride on it, so they move, scale and hide with it) */
  get tagSprite(): THREE.Sprite {
    return this.tag.sprite;
  }

  /** (mpsync) current render delay (ms behind the server clock); running mean / mean deviation of the per-sample need */
  delay = INTERP_MS;
  private needM = -1;
  private needD = 25; // prior: a little slack until real samples say otherwise
  /** (mpsync) raw (server receive) time of the newest sample, and the mean send interval */
  private lastRaw = -Infinity;
  private gapM = 100;

  /** `now` = current server-clock estimate (RemotePlayers.serverNow), to measure how late the sample arrived. */
  push(s: Sample, now?: number): void {
    const last = this.samples[this.samples.length - 1];
    if (last && s.t <= last.t) s.t = last.t + 1;
    const raw = s.t;
    const idle = !!last && raw - this.lastRaw > IDLE_GAP_MS;
    if (idle) {
      // (mpsync) the sender was standing still (nothing re-sent): hold the old pose until just before this sample
      // instead of creeping from the old one over the whole idle gap and then lurching
      this.samples.push({ ...last, t: s.t - 100 });
    } else if (last) {
      // (mpsync) de-jitter the timestamp: t is when the server got the state, so uplink jitter skews it (a 40 ms
      // wobble on a 100 ms step reads as a 40 % speed change). Senders send on a steady cadence: predict the
      // next time from the mean interval and only follow the measured time loosely (never later than it arrived).
      this.gapM += (Math.max(40, Math.min(220, raw - this.lastRaw)) - this.gapM) * 0.05;
      const pred = last.t + this.gapM;
      s.t = Math.max(last.t + 20, Math.min(raw, pred + (raw - pred) * 0.15));
    }
    if (last && now !== undefined) {
      const need = Math.min(DELAY_MAX, Math.max(0, now - s.t) + (idle ? this.gapM : s.t - last.t));
      if (this.needM < 0) this.needM = need;
      this.needD += (Math.abs(need - this.needM) - this.needD) * 0.06;
      this.needM += (need - this.needM) * 0.06;
    }
    this.lastRaw = raw;
    this.samples.push(s);
    if (this.samples.length > 40) this.samples.splice(0, this.samples.length - 40);
  }

  dispose(): void {
    remoteCarModel.drop?.(this.id); // (remotecar)
    this.group.removeFromParent();
    (this.tag.sprite.material as THREE.SpriteMaterial).map?.dispose();
    this.tag.sprite.material.dispose();
    this.vehicle?.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material !== MAT_GLASS && o.material !== MAT_DARK && o.material !== MAT_METAL) (o.material as THREE.Material).dispose();
    });
  }

  /** Interpolated state at server time t. */
  private sampleAt(t: number): Sample | null {
    const S = this.samples;
    if (!S.length) return null;
    // drop samples we no longer need (keep one before t)
    while (S.length > 2 && S[1].t < t - 1000) S.shift();
    let i = S.length - 1;
    while (i > 0 && S[i].t > t) i--;
    const a = S[i];
    const b = S[i + 1];
    const out = { ...a };
    if (b) {
      const k = Math.max(0, Math.min(1, (t - a.t) / Math.max(1, b.t - a.t)));
      if (Math.abs(b.x - a.x) + Math.abs(b.z - a.z) > 40) return k < 0.5 ? out : { ...b }; // teleport: no sliding
      out.x = a.x + (b.x - a.x) * k;
      out.y = a.y + (b.y - a.y) * k;
      out.z = a.z + (b.z - a.z) * k;
      out.yaw = lerpAngle(a.yaw, b.yaw, k);
      out.speed = a.speed + (b.speed - a.speed) * k;
      out.steer = a.steer + (b.steer - a.steer) * k;
    } else if (i > 0 && t > a.t && (a.mode === "ski" || a.mode === "drive" || a.mode === "lift")) {
      // short extrapolation when data is late
      const p = S[i - 1];
      const dt = Math.max(1, a.t - p.t);
      const e = Math.min(t - a.t, MAX_EXTRAP_MS) / dt;
      // (not across a mode change, nor for a sender that stopped: unchanged states are not re-sent)
      if (Math.abs(a.x - p.x) + Math.abs(a.z - p.z) < 40 && a.speed > 0.2 && a.mode === p.mode) {
        out.x += (a.x - p.x) * e;
        out.y += (a.y - p.y) * e;
        out.z += (a.z - p.z) * e;
      }
    }
    return out;
  }

  /** (mpsync) ease the render delay toward the jitter-buffer need; returns this player's render time. */
  renderTime(now: number, dt: number): number {
    const want = this.needM < 0 ? INTERP_MS : Math.max(DELAY_MIN, Math.min(DELAY_MAX, this.needM + 2.5 * this.needD + 10));
    const S = this.samples,
      n = S.length;
    if (n > 1 && S[n - 1].x === S[n - 2].x && S[n - 1].z === S[n - 2].z && S[n - 1].y === S[n - 2].y && now - Math.max(this.delay, want) >= S[n - 2].t) {
      this.delay = want; // standing still on screen either way: re-time instantly (invisible)
      return now - this.delay;
    }
    const d = want - this.delay;
    // up fast (render clock at >= 0.75x), down slowly (1.04x) so motion never visibly speeds up
    this.delay += d > 0 ? Math.min(d, dt * 250) : Math.max(d, -dt * 40);
    return now - this.delay;
  }

  /** Fill the batch (returns false if hidden). */
  update(
    t: number,
    dt: number,
    time: number,
    world: World,
    cam: THREE.Vector3,
    batch: CharacterBatch,
    hideAll: boolean,
    carOf?: (id: number) => CarPose | null,
  ): void {
    const s = this.sampleAt(t);
    this.car = null;
    // passenger: sit in the driver's (interpolated) car rather than at our own, older seat position
    let rideKind: VehicleKind | null = null;
    if (s && s.mode === "ride") {
      const c = carOf?.(rideDriver(s.vcol));
      if (c) {
        carSeat(c, rideSeat(s.vcol), SEAT); // (remotecar) the seat in the model drawn
        s.x = SEAT.x;
        s.z = SEAT.z;
        s.y = c.y + SEAT.y;
        s.yaw = c.yaw;
        s.speed = Math.abs(c.speed);
        rideKind = c.kind;
      }
    }
    if (s && s.mode === "walk" && s.veh === 0 && !s.interior) remoteSeat.at?.(this.id, s);
    this.cur = s;
    const hidden = !s || hideAll || s.mode === "inside" || !!s.interior;
    const outsideScene = !hidden;
    if (outsideScene !== this.outsideScene) {
      this.outsideScene = outsideScene;
      this.sceneGeneration++;
    }
    this.visible = !hidden;
    this.group.visible = !hidden;
    if (hidden || !s) return;

    const flags = s.flags;
    const grounded = (flags & F.grounded) !== 0;
    let y = s.y;
    if ((s.mode === "walk" || s.mode === "crashed" || (s.mode === "ski" && grounded)) && s.veh === 0) {
      const g = world.heightAt(s.x, s.z);
      // (banks) standing in / riding over a snowbank: same height rule as the sim (sim/snowBank.ts), derived locally
      const bk = world.snowBankAt?.(s.x, s.z) ?? 0;
      const gb = bk > 0.01 ? g + (s.mode === "ski" ? skiBankSupport(bk) : bankSupport(bk)) : g;
      y = s.y < g - 0.6 ? s.y : gb; // well below the ground = swimming in a hole in the lake ice (sim/ice.ts)
      if (s.mode === "walk" && !grounded && s.y > gb) y = s.y; // (gait) on-foot jumps show their height
      if (s.mode === "crashed" && !grounded && s.y > gb + 0.2) y = s.y; // (liftexit) falling off a chairlift: in the air
      if ((s.mode === "walk" || s.mode === "crashed") && climbFromWire(s.vcol)) y = s.y; // (climb) up on a car / roof / wall, or mid-climb: their height (climb3) or lying up there
    }
    const dist = cam.distanceTo(this.head.set(s.x, y, s.z));
    if (dist > 2500) {
      this.group.visible = false;
      return;
    }

    // ---- pose (same logic as the local Avatar, driven by wire state)
    const mode = s.mode;
    const drunk = s.intox / 100;
    const k = 1 - Math.exp(-8 * dt);
    this.lean += ((mode === "ski" ? s.steer * Math.min(1, s.speed / 12) * 0.6 : 0) - this.lean) * k;
    this.tuck += ((mode === "ski" && flags & F.tuck ? 1 : 0) - this.tuck) * k;
    // ground velocity from the interpolated positions (drives the fall slide / tumble)
    if (dt > 0) {
      const jx = s.x - this.lastX,
        jz = s.z - this.lastZ;
      if (Number.isFinite(jx + jz) && Math.hypot(jx, jz) < 5) {
        const kv = 1 - Math.exp(-10 * dt);
        this.velX += (jx / dt - this.velX) * kv;
        this.velZ += (jz / dt - this.velZ) * kv;
      } else this.velX = this.velZ = 0;
      this.lastX = s.x;
      this.lastZ = s.z;
    }
    const soft = (m: string) => m === "walk" || m === "ski" || m === "crashed";
    const butt = mode === "ski" && (flags & F.seated) !== 0;
    const hasSkis = (flags & F.hasSkis) !== 0;
    const previousMode = this.prevMode;
    const snap = mode !== previousMode && !(soft(mode) && soft(previousMode));
    const equipmentChange = hasSkis && ((mode === "ski" && !butt && previousMode === "walk") || (mode === "walk" && previousMode === "ski" && !this.prevButt));
    if (equipmentChange) {
      this.equipmentT = 0;
      this.equipmentOn = mode === "ski";
    }
    if (!hasSkis || (mode !== "walk" && mode !== "ski")) this.equipmentT = 1;
    this.prevMode = mode;
    this.prevButt = butt;
    const tp = this.target;
    let rate = 14;
    const seated = mode === "lift" && (flags & F.seated) !== 0;
    const gondola = seated && (flags & F.gondola) !== 0;
    if (mode !== "walk") {
      gaitReset(this.gt); // (gait) re-anchor when walking resumes (no speed spike)
      this.gY = NaN;
    }
    if (mode === "walk") {
      // (gait) phase from the distance the shown body covers, speed from its smoothed motion (spring in the driver):
      // no skating when the wire speed and the interpolated motion disagree, no jitter from packet timing, and a
      // blended idle <-> walk instead of a switch at 0.25 m/s
      const soft = Math.max(0, (snowSoftness(s.x, s.z) - 0.45) / 0.5);
      gaitTrack(this.gt, s.x, s.z, s.yaw, dt, soft, Number.isFinite(s.speed) ? s.speed + 1 : 12);
      locoPose(tp, this.gt, time, drunk > 0.4 ? 3 : 5, this.seed);
      // (gait) jump pose from the shown height's vertical speed (smoothed: samples arrive at ~20 Hz)
      if (dt > 0 && Number.isFinite(this.gY)) this.gVy += ((y - this.gY) / dt - this.gVy) * (1 - Math.exp(-14 * dt));
      gaitAir(this.gt, grounded, grounded ? this.gVy : Math.max(-12, Math.min(8, this.gVy)), dt);
      jumpPose(tp, this.gt);
      this.gY = y;
      if (hasSkis) {
        if (flags & F.board) boardOnShoulder(tp);
        else skisOnShoulder(tp);
      }
      drunkOverlay(tp, Math.max(0, drunk - 0.2) * 1.3, time, this.seed);
      // (runanim) the gait is already smooth in phase and speed: heavy smoothing would flatten a 3 Hz running
      // stride (~25% less swing) and lag it so the planted feet skate. Keep 22 only around the idle switch.
      rate = 22 + 400 * locoWeight(this.gt.speed) ** 4; // (gait) same as the local avatar
    } else if (mode === "ski" && flags & F.seated) {
      buttPose(tp, s.speed, s.steer, time);
      rate = 12;
    } else if (mode === "ski" && s.veh === 0 && xcFromWire(s.vcol)) {
      // (xc) cross-country skier: technique + stroke pace from the wire, the cycle runs on our clock
      const xw = xcFromWire(s.vcol)!;
      const an = (this.xcAnim ??= newXcAnim());
      const fx = -Math.sin(s.yaw),
        fz = -Math.cos(s.yaw);
      const pitch = Math.atan2(world.heightAt(s.x + fx, s.z + fz) - world.heightAt(s.x - fx, s.z - fz), 2);
      const tech = flags & F.plough ? 6 : flags & F.tuck ? 5 : xw.tech;
      xcPose(
        tp,
        an,
        {
          tech,
          phase: xcAdvance(an, tech, xw.period, dt),
          lean: this.lean * 0.6,
          slopePitch: pitch,
          speed: s.speed,
          time,
          seed: this.seed,
          sink: xw.sink,
          tired: 0,
        },
        dt,
      );
      drunkOverlay(tp, Math.max(0, drunk - 0.3), time, this.seed);
      rate = 40;
    } else if (mode === "ski") {
      const fx = -Math.sin(s.yaw),
        fz = -Math.cos(s.yaw);
      const pitch = Math.atan2(world.heightAt(s.x + fx, s.z + fz) - world.heightAt(s.x - fx, s.z - fz), 2);
      if (flags & F.board) boardPose(tp, this.lean, pitch, time, this.seed);
      else skiPose(tp, this.lean, this.tuck, flags & F.plough ? 1 : 0, pitch, time, this.seed);
      if (!(flags & F.board) && flags & F.pole && grounded) {
        // double-poling: the stroke runs on our own clock (only the on/off flag is on the wire)
        this.polePhase = (this.polePhase + dt * 1.45) % 1;
        poleStroke(tp, this.polePhase);
      } else this.polePhase = 0; // next stroke starts from the reach-forward (as locally)
      if (!grounded) airPose(tp, 0.6, time);
      drunkOverlay(tp, Math.max(0, drunk - 0.3), time, this.seed);
      rate = 12;
    } else if (mode === "crashed") {
      crashPose(tp, 0, time, 0.15); // replaced by the ragdoll below
    } else if (mode === "lift") {
      if (seated) {
        seatedPose(tp, time, this.seed, hasSkis && !gondola && !(flags & F.board));
        if (hasSkis && flags & F.board && !gondola) tp.board = true;
        tp.crouch = gondola ? 1.15 : 0.85;
      } else {
        if (flags & F.board && hasSkis) boardPose(tp, 0, 0, time, this.seed);
        else skiPose(tp, 0, 0, 0, 0, time, this.seed);
        if (!hasSkis) {
          tp.skis = 0;
          tp.poles = false;
          tp.board = false;
          tp.boardCarry = false;
        }
        tp.rootPitch = 0.12;
        tp.shR = 2.6;
        tp.elbowR = 0.5;
      }
      rate = 10;
    } else if (mode === "drive" && s.veh > 0 && VEHICLES[s.veh - 1] === "snowmobile") {
      sledRidePose(tp, { role: 0, scale: this.look.scale, bulk: this.look.bulk, speed: s.speed, steer: 0, time, seed: this.seed }); // (sled)
      rate = 14;
    } else if (mode === "drive" && s.veh > 0 && VEHICLES[s.veh - 1] === "kicksled") {
      kickSledPose(tp, s.speed, time); // (sled) standing on the runners, not sitting
      tp.rootY = -0.3; // (sled) feet on the runners (the driver seat is lifted 0.35 m for sitting)
      rate = 10;
    } else if (mode === "ride" && rideKind === "snowmobile") {
      sledRidePose(tp, { role: 1, scale: this.look.scale, bulk: this.look.bulk, speed: s.speed, steer: 0, time, seed: this.seed }); // (sled) behind the driver
      rate = 14;
    } else if (mode === "drive") {
      seatedPose(tp, time, this.seed, false);
      tp.crouch = 0.5;
      tp.shL = tp.shR = 0.45; // (remotecar) elbows bent, hands up on the wheel just ahead (was 0.9 / 0.7: arms straight out)
      tp.elbowL = tp.elbowR = 1.7;
    } else if (mode === "ride") {
      seatedPose(tp, time, this.seed, false);
      tp.crouch = 0.5;
      if (drunk > 0.4) {
        // drunk passenger: waving out of the window
        tp.shR = 2.4 + Math.sin(time * 5 + this.seed) * 0.4;
        tp.elbowR = 0.4;
        tp.headYaw = Math.sin(time * 1.3 + this.seed) * 0.5;
      }
    } else idlePose(tp, time, 5, this.seed);
    if (mode === "walk" && flags & F.seated) {
      // sitting on a bench or a chair (src/player/sit.ts): the seat's height above the ground they are drawn on
      benchPose(tp, time, this.seed, seatHeightAt(s.x, s.z, y), this.look.scale);
      rate = 9;
    }
    if (flags & F.cup && (mode === "walk" || mode === "ski" || mode === "lift")) {
      tp.cup = true; // carrying a drink
      tp.shR = 0.35;
      tp.elbowR = 1.5;
      tp.armOutR = 0.22;
    }

    // improvised weapon (src/combat/weapons.ts): carried in the right fist like the local avatar, or mid-throw
    const wb = weaponFromBits(flags);
    const armed = !!wb.id && (mode === "walk" || mode === "ski") && !(flags & F.down);
    if (armed && !wb.throwing && !(flags & F.cup)) {
      tp.shR = 0.45;
      tp.elbowR = 1.15;
      tp.armOutR = 0.25;
      // (guns) low ready, shouldered for a moment around each shot they fire
      if (isGun(wb.id)) {
        const aiming = performance.now() / 1000 < this.aimUntil;
        gunPose(tp, wb.id, aiming ? 1 : 0, this.aimPitch);
        if (aiming) {
          const bodyYaw = s.yaw + (flags & F.board && mode === "ski" && !butt ? Math.PI / 2 : 0);
          tp.torsoYaw += lerpAngle(bodyYaw, this.aimYaw, 1) - bodyYaw;
        }
      }
    }
    // a throw plays out in full on our clock once its first sample arrives (10 Hz updates would clip it)
    const now = performance.now() / 1000;
    if (armed && wb.throwing && !this.throwSeen) this.throwT0 = now;
    this.throwSeen = armed && wb.throwing;
    const ta = this.throwT0 >= 0 ? now - this.throwT0 : -1;
    if (ta >= 0 && ta < THROW_TOTAL && (mode === "walk" || mode === "ski") && !(flags & F.down)) {
      this.held.id = this.held.id ?? wb.id;
      this.held.at = ta;
    } else {
      this.throwT0 = -1;
      this.held.id = armed && !wb.throwing ? wb.id : null;
      this.held.at = -1;
    }

    // emotes (src/player/emotes.ts): on foot only
    if (mode === "walk") rate = remoteEmote(this.id, flags, tp, rate, (flags & F.cup) !== 0);
    if ((mode === "walk" || mode === "ski") && !(flags & F.down) && remoteSkiPose(this.id, tp, time)) rate = 14; // (shotski) gripping / tipping a shot ski
    const mounted = remoteMount.pose?.(this.id, s, mode === "walk" && s.veh === 0 && !s.interior && !(flags & F.down), tp, this.look, y, time, dt) ?? null; // (ride) astride a reindeer
    if (mounted != null) rate = mounted;
    if (mode === "walk" && s.veh === 0 && !s.interior && !(flags & F.down)) {
      // (climb) vault / hang / pull-up (src/player/climbPose.ts)
      const cr = remoteClimbPose(this.id, s.vcol, tp, time, dt, drunk, world, s.x, y, s.z);
      if (cr != null) rate = cr;
    }
    if (s.veh === 0 && !s.interior && (mode === "ski" || mode === "walk")) {
      // (sled) on / carrying a sled
      const sr = remoteSled.pose?.(this.id, s, mode, (flags & F.down) !== 0, tp, y, time, dt) ?? null;
      if (sr != null) rate = sr;
    }

    // brawling: knocked flat, or a swing in progress (arm overlay)
    const down = (mode === "walk" || mode === "ski") && (flags & F.down) !== 0;
    const fallen = mode === "crashed" || down;
    if (fallen) {
      // crashed / knocked down: the same ragdoll as the local player (src/npc/ragdoll.ts)
      const key = mode === "crashed" ? "c" : "d";
      if (!this.fall) this.fall = new FallAnim(this.lastYaw, this.seed * 0.137, null);
      if (key !== this.fallKey) this.fall.kick(Math.min(4, Math.hypot(this.velX, this.velZ) * 0.6 + 0.8));
      this.fallKey = key;
      this.upT = flags & F.gettingUp ? this.upT + dt : 0;
      FIN.vx = this.velX;
      FIN.vz = this.velZ;
      FIN.air = mode === "crashed" && !grounded ? Math.max(0, y - world.heightAt(s.x, s.z)) : 0; // (liftexit) flail on the way down
      FIN.lieYaw = s.yaw;
      FIN.back = !(flags & F.tuck);
      FIN.hands = down && (flags & F.plough) !== 0;
      FIN.roll = mode === "crashed";
      FIN.getUp = flags & F.gettingUp ? Math.min(1, this.upT / (mode === "crashed" ? 1.5 : 0.9)) : -1;
      if (mode === "crashed" && climbFromWire(s.vcol)?.on) {
        FIN.nx = FIN.nz = 0;
        FIN.ny = 1;
      } // (climb3) lying on a flat top, not the slope below it
      else groundNormal((x, z) => world.heightAt(x, z), s.x, s.z, FIN as { nx: number; ny: number; nz: number });
      this.fall.update(dt, FIN);
      this.fall.apply(tp, s.yaw, this.look.scale ?? 1, time);
      tp.skis = hasSkis && !(flags & F.board) && (mode === "crashed" || mode === "ski") ? 3 : 0;
      tp.board = false;
      tp.boardCarry = false;
      tp.poles = false;
      rate = 16;
    } else {
      this.fall = null;
      this.fallKey = "";
      this.lastYaw = s.yaw;
    }
    let fightOn = false;
    if (fallen) {
      /* posed above */
    } else if (mode === "walk" || mode === "ski") {
      const sw = (flags & F.swingA ? 1 : 0) | (flags & F.swingB ? 2 : 0);
      if (sw === 1) {
        tp.shR = 1.6;
        tp.elbowR = 0.15;
        tp.torsoYaw = -0.35;
        tp.shL = 1.2;
        tp.elbowL = 1.9;
        rate = 30;
      } else if (sw === 2) {
        tp.shR = 1.9;
        tp.armOutR = 0.9;
        tp.elbowR = 0.3;
        tp.torsoYaw = -0.8;
        tp.torsoPitch = 0.25;
        rate = 16;
      } else if (sw === 3) {
        tp.shL = tp.shR = 1.5;
        tp.elbowL = tp.elbowR = 0.2;
        tp.torsoPitch = 0.3;
        rate = 26;
      }
      const fr = remoteFightPose(this.id, flags, tp, time); // (fight2) the real move (kicks, the 1-2-3, guard) over the generic one
      if (fr != null) rate = fr;
      fightOn = fr != null || sw !== 0;
      if (this.held.at >= 0 && this.held.at < THROW_TOTAL) {
        throwPose(tp, this.held.at);
        rate = 24;
      }
      const tr = remoteToss.pose?.(this.id, tp); // (throw) they just threw something (src/player/throwables.ts)
      if (tr != null) rate = tr;
    }
    const tph = tp as HandPose;
    tph.held = 0;
    tph.heldTilt = 0;
    if (remoteHands.pose) {
      const g = HAND_GATE;
      g.mode = mode;
      g.speed = s.speed;
      g.grounded = grounded || mode === "lift";
      g.down = fallen;
      g.fighting = fightOn;
      g.busy =
        mounted != null ||
        (this.held.at >= 0 && this.held.at < THROW_TOTAL) ||
        (mode === "walk" && climbFromWire(s.vcol) != null) ||
        (mode === "walk" && ((flags >>> 20) & 15) !== 0);
      g.yaw = s.yaw;
      g.turn = mode === "walk" && s.speed < 0.4 && !(flags & F.seated);
      g.armed = armed;
      g.cup = (flags & F.cup) !== 0;
      const hr = remoteHands.pose(this.id, tp, g);
      if (hr != null) rate = Math.max(rate, hr);
    }
    const equipmentActive = this.equipmentT < 1;
    if (equipmentActive && !fallen && !butt && hasSkis && (mode === "walk" || mode === "ski")) {
      equipmentPose(tp, (flags & F.board) !== 0, this.equipmentOn, this.equipmentT);
      this.equipmentT = Math.min(1, this.equipmentT + dt / 0.82);
    }

    const cur = this.pose;
    const tgt = tp;
    const a = snap ? 1 : 1 - Math.exp(-rate * dt);
    for (const key of NUM_KEYS) cur[key] += (tgt[key] - cur[key]) * a;
    if (fallen) for (const key of ROOT_KEYS) cur[key] = tgt[key];
    this.pose.skis = tp.skis;
    this.pose.poles = tp.poles;
    this.pose.board = tp.board;
    this.pose.boardCarry = tp.boardCarry;
    this.pose.cup = tp.cup;
    this.pose.expr = tp.expr;
    this.pose.xc = tp.xc; // (xc)
    const ph = this.pose as HandPose;
    ph.held = tph.held;
    ph.heldL = tph.heldL;
    ph.heldTilt = tph.heldTilt;

    // ---- props
    if (seated && !gondola && !this.chair) this.group.add((this.chair = chairProp()));
    if (gondola && !this.gondola) this.group.add((this.gondola = gondolaProp()));
    if (this.chair) this.chair.visible = seated && !gondola;
    if (this.gondola) this.gondola.visible = gondola;
    // (remotecar) up close their vehicle is the real model (src/drive/remoteCars.ts); the boxy prop only far away
    let det: RemoteCarView | null = null;
    if (mode === "drive" && s.veh > 0 && remoteCarModel.fn && dist < (this.detailed ? CAR_DETAIL_M + 20 : CAR_DETAIL_M))
      det = remoteCarModel.fn(this.id, VEHICLES[s.veh - 1] ?? "car", s.vcol, s.x, s.z, s.yaw, s.speed, s.flags, dt);
    if (!det && this.detailed) remoteCarModel.drop?.(this.id);
    this.detailed = !!det;
    const vk = s.veh > 0 && !det ? `${s.veh}:${s.vcol}` : "";
    if (vk !== this.vehKey) {
      if (this.vehicle) {
        this.vehicle.removeFromParent();
        this.vehicle = null;
      }
      this.vehKey = vk;
      if (vk) this.group.add((this.vehicle = vehicleProp(VEHICLES[s.veh - 1] ?? "car", s.vcol)));
    }
    for (const prop of [this.chair, this.gondola, this.vehicle]) {
      if (!prop) continue;
      prop.position.set(s.x, y + (prop === this.gondola ? 0.2 : 0), s.z);
      prop.rotation.set(0, s.yaw, 0);
    }
    if (this.vehicle) remoteCarLook.fn?.(this.id, this.vehicle, mode === "drive" ? s.flags : 0, dt); // (crash) dents / rollover of their car
    let cy = y;
    let bx = s.x,
      bz = s.z;
    if (mode === "drive" && s.veh > 0) {
      const kind = VEHICLES[s.veh - 1] ?? "car";
      // (remotecar) in a detailed see-through model: seats at its seat base height (as src/drive ownPose) and seat backs
      const cyy = det ? det.y + (det.seatY !== undefined ? det.seatY - 0.97 : 0) : y;
      this.car = { x: s.x, y: cyy, z: s.z, yaw: s.yaw, speed: s.speed, kind, seatZ: det?.seatZ };
      // the driver sits in the driver's seat (left), leaving room for passengers
      carSeat(this.car, 0, SEAT); // (remotecar)
      bx = SEAT.x;
      bz = SEAT.z;
      cy = cyy + seatLift(kind) + SEAT.y;
    } else if (mode === "drive") cy = y + 0.25;
    else if (mode === "ride") cy = y + seatLift(rideKind ?? "car");

    const lod = dist < 70 ? 0 : dist < 260 ? 1 : 2;
    // (tracks) boots sink into deep powder (src/fx/snowDepth.ts); not seated, swimming or in the air
    const onSnow =
      mounted == null &&
      (mode === "walk" || mode === "crashed" || (mode === "ski" && grounded)) &&
      s.veh === 0 &&
      !seated &&
      y > world.heightAt(s.x, s.z) - 0.3; // (ride) not sunk into the reindeer
    const onSkis = mode === "ski" && !(flags & F.seated); // (deepski) skis float a few cm deep, on the visible snow relief
    cy -= this.sink.update(
      onSnow && (world.snowBankAt?.(bx, bz) ?? 0) <= 0.05 ? (onSkis ? skiSinkAt(bx, bz, s.yaw, !!xcFromWire(s.vcol)) : snowSinkAt(bx, bz)) : 0,
      dt,
    ); // (banks) no extra sink in a bank
    let poseYaw = s.yaw;
    if (flags & F.board && !butt) {
      const boardRiding = mode === "ski" || (mode === "lift" && !seated);
      if (equipmentActive) poseYaw += equipmentBoardYaw(this.equipmentOn, this.equipmentT);
      else if (boardRiding) poseYaw += Math.PI / 2;
    }
    if (!(mode === "drive" && s.flags & F.carFlip)) batch.add(bx, cy, bz, poseYaw, this.pose, this.renderedLook, lod, this.head);
    // A flipped driver is not drawn; keep tags and chat markers on the cabin rather than a stale pose.
    else this.head.set(bx, cy + 1.5, bz);
    this.held.far = lod > 0; // too far to see what's in the hand
    this.held.x = bx;
    this.held.y = cy;
    this.held.z = bz;
    this.held.yaw = poseYaw;
    this.held.aimYaw = s.yaw;

    // ---- nametag: roughly constant screen size, fades with distance
    const sp = this.tag.sprite;
    sp.position.copy(this.head);
    const h = Math.max(0.4, Math.min(14, dist * 0.055));
    sp.scale.set(h * 4, h, 1);
    const op = dist < 90 ? 1 : Math.max(0, 1 - (dist - 90) / 260);
    sp.material.opacity = op;
    sp.visible = op > 0.02;
  }
}

// ---------------------------------------------------------------- all remote players
export class RemotePlayers {
  readonly root = new THREE.Group();
  readonly map = new Map<number, RemotePlayer>();
  private batch = new CharacterBatch(ROOM_CAP + 4, "remote-players");
  /** local clock (performance.now) minus server clock, min-filtered */
  private offset: number | null = null;
  private camPos = new THREE.Vector3();
  private selfId = 0;
  /** after every remote was posed + drawn this frame (hand-held weapons: src/player/crime.ts) */
  onDrawn?: (dt: number) => void;
  /** The local player's car (when driving), so remote passengers can be drawn in it. Set by Net. */
  localCar: (() => CarPose | null) | null = null;
  private carOf = (id: number): CarPose | null => (id === this.selfId ? (this.localCar?.() ?? null) : (this.map.get(id)?.car ?? null));

  constructor(
    scene: THREE.Scene,
    private world: World,
  ) {
    this.root.name = "remote-players";
    this.root.add(this.batch.group);
    scene.add(this.root);
  }

  add(id: number, nick: string, look: WireLook): RemotePlayer {
    this.remove(id);
    const r = new RemotePlayer(id, nick, look);
    this.map.set(id, r);
    this.root.add(r.group);
    return r;
  }

  remove(id: number): void {
    const r = this.map.get(id);
    if (!r) return;
    r.dispose();
    this.map.delete(id);
  }

  clear(): void {
    for (const id of [...this.map.keys()]) this.remove(id);
    this.offset = null;
  }

  /** Feed the server clock so the render time can trail it. */
  clock(serverMs: number): void {
    const off = performance.now() - serverMs;
    if (this.offset === null || off < this.offset) this.offset = off;
    else this.offset += (off - this.offset) * 0.01; // slow drift up (clock skew, route changes)
  }

  serverNow(): number {
    return performance.now() - (this.offset ?? 0);
  }

  ingest(serverMs: number, list: unknown[][], selfId: number): void {
    this.clock(serverMs);
    this.selfId = selfId;
    for (const e of list) {
      const id = e[0] as number;
      if (id === selfId) continue;
      const r = this.map.get(id);
      if (!r) continue;
      r.push(sampleFrom(serverMs - (e[1] as number), e.slice(2) as WireState), this.serverNow());
    }
  }

  update(dt: number, time: number, camera: THREE.Camera, hour: number, hideAll: boolean): void {
    camera.getWorldPosition(this.camPos);
    const h = ((hour % 24) + 24) % 24;
    const dark = Math.min(1, Math.max(0, Math.abs(h - 12) / 2.5 - 0.3));
    this.batch.glow.value = 0.08 + 0.25 * dark;
    const now = this.serverNow();
    this.batch.begin();
    // drivers first, then passengers (they sit in the drivers' cars of this frame)
    const riders: RemotePlayer[] = [];
    for (const r of this.map.values()) {
      if (r.samples[r.samples.length - 1]?.mode === "ride") riders.push(r);
      else r.update(r.renderTime(now, dt), dt, time, this.world, this.camPos, this.batch, hideAll);
    }
    for (const r of riders) r.update(r.renderTime(now, dt), dt, time, this.world, this.camPos, this.batch, hideAll, this.carOf);
    this.batch.end();
    this.onDrawn?.(dt);
  }
}
