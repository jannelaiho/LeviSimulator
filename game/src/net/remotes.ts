import { angleDiff } from "../math.ts";
import { derbyFromWire, JK, joinKindOf } from "../bus/wire";
import { ServerWall } from "../daily/clock";
import { CLOCKS_AGREE_MS } from "./client";
import { ROOT_KEYS } from "../player/poseKeys";
import { ArmTracks, easeBody } from "../npc/mixPose";
import * as THREE from "three";
import { VEHICLE_SPECS } from "../sim/vehicleBase";
import { bankSupport, skiBankSupport } from "../sim/snowBank";
import type { World } from "../types";
import { CharacterBatch, newPose, type HandPose, type Look, type Pose } from "../npc/rig";
import type { GateIn } from "../hands/timing";
import {
  BOARD_SKID_EDGE,
  BOARD_SKID_YAW,
  BOARD_STANCE_YAW,
  buttPose,
  boardNotOnYet,
  boardUnderArm,
  holdBoard,
  bootsOnly,
  freeHandBusy,
  boardPose,
  crashPose,
  drunkOverlay,
  equipmentBoardYaw,
  equipmentPose,
  gaitAir,
  gaitReset,
  gaitTrack,
  type Gait,
  jumpPose,
  onSnowGear,
  idlePose,
  locoPose,
  locoWeight,
  newGait,
  seatedPose,
  skiPose,
  skisOnShoulder,
  swapFooting,
  type Sway,
} from "../npc/anim";
import { F, MODES, rideDriver, rideSeat, ROOM_CAP, VEHICLES, wireToYaw, withPose, type WireLook, type WireState, aiTaxiOnWire } from "./protocol";
import { bathingOnWire, xcFromWire } from "./protocol";
import { newXcAnim, xcAdvance, xcPose, type XcAnim } from "../npc/xcAnim";
import { toLook } from "./identity";
import { prefs } from "../ui/prefs";
import { NAME_FADE, type NameBox, nameHeight, nameRank, newNameBox, PLATE_ROWS, placeName, thinNames } from "./nameCrowd";
import { titleOfLook } from "../titles/ladder";
import { COLD_EMOTE } from "../coldspot/pose";
import { sledFromWire } from "../sledhill/wire";
import type { RideSeat } from "../../../places/levi/content/tours/dims";
import { sitInRide, TOUR_SEAT_EMOTE } from "../../../places/levi/content/tours/pose";
import { emoteFromBits, isEmoting, remoteEmote, ridesTour, toolInHand } from "../player/emotes";
import { holdLoad, holdTool, loadOfEmote, loadPose } from "../player/loadPose";
import { riseAcross, riseAhead } from "../npc/skiFeet";
import { SkiSlope, type Flight } from "../npc/skiSlope";
import { remoteSkiPose } from "../player/shotskiPose";
import { airPose, poleStroke } from "../player/avatar";
import { FallAnim, groundNormal, type FallInput } from "../npc/ragdoll";
import { THROW_TOTAL, gunNeedsBothArms, gunPose, isGun, throwPose, weaponFromBits, type WeaponId } from "../combat/weapons";
import { towPose, ridePose } from "../player/ridePose";
import { drawTaxiDriver } from "../npc/taxiDriver";
import { calmMotion } from "../comfort/motion";
import { CAR_STAYS_S, carAt } from "../drive/carSeat";
import { ClimbIn, onRight } from "../player/climbIn";
import { CAR_LIFT, copySeated, leanWith, newSeated, seatAt, type Seated, seatUpOf } from "../player/vehicleSeat";
import type { VehicleKind } from "../sim/driveTypes";
import { type Outline, outlineOf } from "../sim/vehicleOutline";
import type { FlightAt } from "../npc/body/steps";
import { SinkSmoother, skiSinkAt, snowSinkAt, wadeAt } from "../fx/snowDepth";
import { benchPose, cabinRidePose } from "../player/sit";
import { Settle } from "../player/settle";
import { remoteFightPose } from "../combat/remotePose";
import { feetDrop } from "../world/drawnRoofs";
import { hurriesOnLift, riddenSince, SharedLift } from "../friendBodies/sharedLift";
import { heldTow, seatedCabin, seatedChair, towAt, type TowKind } from "../world/liftShapes";
import { seatHeightAt } from "../world/seats";
import { climbFromWire, onTopOfSomething, remoteClimbPose } from "../player/climbPose";
import { bareLook } from "../npc/look";
import { LOD } from "../npc/common";
import { outOfSight } from "../render/outOfSight";
import { SeatRuns } from "./seatRuns";

export interface CarPose extends Seated {
  speed: number;
}
const SEAT = { x: 0, y: 0, z: 0 };
export interface RemoteCarView {
  y: number;
  pitch: number;
  roll: number;
  seatY?: number;
  seatZ?: readonly [number, number];
  doors?: Seated["doors"];
}
export const remoteDoors: { swing: ((c: Seated, door: number, open: number) => void) | null } = { swing: null };
export const remoteCarModel: {
  fn:
    | ((
        id: number,
        kind: VehicleKind,
        color: number,
        x: number,
        z: number,
        yaw: number,
        speed: number,
        flags: number,
        dt: number,
        dist: number,
        frustum: THREE.Frustum | null,
      ) => RemoteCarView | null)
    | null;
  drop: ((id: number) => void) | null;
  leave: ((id: number) => void) | null;
} = { fn: null, drop: null, leave: null };
const readsCold = (flags: number): boolean => emoteFromBits(flags) === COLD_EMOTE;
const CAR_DETAIL_M = 150;
const CLIMB_SEEN_M = 60;
const taxiSeat = (cab: Seated, p: { x: number; z: number }): number => (onRight(cab, p) ? 3 : 2);
const CLIMB_ROOM_M = 0.25;
const GUESS_BODY_R = 0.3;
/** a car that scrapes along a wall is not stopped by it */
const GUESS_SCRAPE_M = 0.15;
const OFF_LIFT_EASE = 4;
const OFF_LIFT_JUMP_M = 15;
const bumps = (world: World, r: number, x: number, y: number, z: number): boolean => world.collide(CLEAR.set(x, y, z), r, y);
const onOwnFeet = (mode: string): boolean => mode === "walk" || mode === "ski" || mode === "crashed";
const GUESS_STEP_M = 0.4;
const CLIMB_RATE = 40;
const CLEAR = new THREE.Vector3();
export const carHex = (color: number): string => `#${(color & 0xffffff).toString(16).padStart(6, "0")}`;

const outlines = new Map<number, Outline>();
export function remoteOutline(kind: VehicleKind, color: number): Outline {
  if (kind !== "car") return outlineOf(kind, "");
  let o = outlines.get(color);
  if (!o) outlines.set(color, (o = outlineOf(kind, carHex(color))));
  return o;
}

export const remoteCarLook: {
  fn: ((id: number, prop: THREE.Group, flags: number, dt: number) => void) | null;
} = { fn: null };
export const remoteSled: {
  pose:
    | ((
        id: number,
        s: {
          x: number;
          z: number;
          yaw: number;
          speed: number;
          steer: number;
          vcol: number;
        },
        mode: string,
        down: boolean,
        tp: Pose,
        y: number,
        time: number,
        dt: number,
      ) => number | null)
    | null;
} = { pose: null };
export const remoteSeat: {
  at: ((id: number, s: { x: number; z: number; yaw: number; vcol: number }) => void) | null;
} = { at: null };
export const remoteMount: {
  pose:
    | ((
        id: number,
        s: {
          x: number;
          z: number;
          yaw: number;
          speed: number;
          steer: number;
          vcol: number;
        },
        on: boolean,
        tp: Pose,
        look: Look,
        y: number,
        time: number,
        dt: number,
      ) => number | null)
    | null;
} = { pose: null };
export const remoteFooting: { onVehicle?: (x: number, y: number, z: number) => boolean } = {};
export const remoteAboard: {
  rides: ((vcol: number) => boolean) | null;
  at: ((s: { x: number; y: number; z: number; yaw: number; vcol: number }) => void) | null;
} = { rides: null, at: null };

export const INTERP_MS = 120;
const MAX_EXTRAP_MS = 250;
const DELAY_MIN = 110;
const DELAY_MAX = 700;
/** milliseconds between a player's poses at the slowest, and how much later one may be before it counts as a start after standing still */
const POSE_GAP_MS = 220;
const MEAN_GAP_MS = 100;
const IDLE_SLACK_MS = 40;
/** a player far from everybody sends about every 500 ms (sendRule.ts); a longer silence is a stop */
const APART_GAP_MS = 900;
const APART_SLACK_MS = 60;
const JUMP_M = 40;
/** two poses further apart than this are a jump, not a movement */
const jumpM = (gapMs: number): number => JUMP_M * Math.max(1, gapMs / 200);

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

const FIN: FallInput = {
  vx: 0,
  vz: 0,
  air: 0,
  lieYaw: 0,
  back: null,
  getUp: -1,
  roll: true,
  skiFall: false,
  nx: 0,
  ny: 1,
  nz: 0,
};

const onFoot = (s: Sample): boolean => {
  if (s.mode !== "walk") return s.mode === "inside";
  const held = joinKindOf(s);
  return s.veh === 0 && (s.vcol === 0 || held === JK.torch || held === JK.sparkler);
};
/** Sat down or stood up between two poses: the move to or from the seat is drawn by `Settle`, not slid through here. */
const seatChange = (a: Sample, b: Sample): boolean =>
  ((a.flags ^ b.flags) & F.seated) !== 0 && a.mode === b.mode && a.interior === b.interior && onFoot(a) && onFoot(b);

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
    flags: withPose(s[7], s[12] ?? 0),
    steer: s[8] / 100,
    veh: s[9],
    vcol: s[10],
    interior: s[11],
  };
}

function lerpAngle(a: number, b: number, k: number): number {
  return a + angleDiff(a, b) * k;
}

const BOX = new THREE.BoxGeometry(1, 1, 1);
const MAT_METAL = new THREE.MeshLambertMaterial({ color: "#3a3d42" });
const MAT_GLASS = new THREE.MeshLambertMaterial({
  color: "#9fc4e0",
  transparent: true,
  opacity: 0.25,
  depthWrite: false,
});
const MAT_DARK = new THREE.MeshLambertMaterial({ color: "#1a1d22" });

function box(mat: THREE.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(BOX, mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  return m;
}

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
  if (kind === "snowmobile") g.add(box(MAT_DARK, 0.84, 0.05, 0.05, 0, 1.0, -0.28), box(MAT_DARK, 0.05, 0.16, 0.05, 0, 0.92, -0.3));
  if (kind === "car" || kind === "taxi" || kind === "pickup" || kind === "police" || kind === "van")
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(MAT_DARK, 0.25, 0.6, 0.6, (sx * W) / 2, 0.3, (sz * L) / 3));
  if (kind === "kicksled") g.add(box(MAT_METAL, 0.04, 1.0, 0.04, -0.2, 0.6, 0.6), box(MAT_METAL, 0.04, 1.0, 0.04, 0.2, 0.6, 0.6));
  return g;
}

interface Tag {
  sprite: THREE.Sprite;
  redraw: (n: string) => void;
  /** the part of the sprite's width that the plate fills */
  plate: number;
}

function makeTag(nick: string, jacket: THREE.Color): Tag {
  const cv = document.createElement("canvas");
  cv.width = 256;
  cv.height = 64;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.renderOrder = 999;
  sprite.center.set(0.5, 0);
  const tag: Tag = { sprite, plate: 1, redraw: () => {} };
  tag.redraw = (n: string) => {
    const g = cv.getContext("2d")!;
    g.clearRect(0, 0, 256, 64);
    g.font = "bold 30px system-ui, sans-serif";
    const w = Math.min(250, g.measureText(n).width + 52);
    tag.plate = w / 256;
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
  tag.redraw(nick);
  return tag;
}

function makeTitle(parent: THREE.Sprite): {
  sprite: THREE.Sprite;
  set: (ladder: string) => void;
} {
  const cv = document.createElement("canvas");
  cv.width = 256;
  cv.height = 40;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    }),
  );
  sprite.renderOrder = 999;
  sprite.center.set(0.5, 0);
  sprite.position.set(0, 1, 0);
  sprite.visible = false;
  parent.add(sprite);
  sprite.scale.set(1, 0.625, 1);
  const set = (ladder: string) => {
    sprite.visible = !!ladder;
    if (!sprite.visible) return;
    const g = cv.getContext("2d")!;
    g.clearRect(0, 0, 256, 40);
    g.font = "bold 17px system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineWidth = 3;
    g.strokeStyle = "rgba(10,14,24,0.8)";
    g.strokeText(ladder, 128, 31, 250);
    g.fillStyle = "#f4f1e8";
    g.fillText(ladder, 128, 31, 250);
    tex.needsUpdate = true;
  };
  return { sprite, set };
}

export const remoteToss: {
  pose: ((id: number, p: Pose) => number | null) | null;
} = { pose: null };
export interface RemoteHandGate extends GateIn {
  yaw: number;
  turn: boolean;
  armed: boolean;
  cup: boolean;
  sway?: Readonly<Sway> | null;
}
export const remoteHands: {
  pose: ((id: number, p: Pose, g: RemoteHandGate) => number | null) | null;
  hidesWeapon: ((id: number, weapon: WeaponId | null) => boolean) | null;
  weaponCarried: ((id: number) => number) | null;
} = { pose: null, hidesWeapon: null, weaponCarried: null };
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

class UpdFrame {
  s!: Sample;
  time = 0;
  /** the room's clock, ahead of the time they are drawn at */
  now = 0;
  dt = 0;
  world!: World;
  mode: Sample["mode"] = "walk";
  flags = 0;
  grounded = false;
  y = 0;
  dist = 0;
  far = false;
  offscreen = false;
  frustum: THREE.Frustum | null = null;
  /** Keeps a name the same size on the screen through a rifle scope. */
  nameScale = 1;
  drunk = 0;
  butt = false;
  hasSkis = false;
  snap = false;
  seated = false;
  gondola = false;
  rideKind: VehicleKind | null = null;
  rate = 14;
  armed = false;
  mounted: number | null = null;
  fallen = false;
  fightOn = false;
  /** a throw, a drink from the shot-ski or a sled's rope has the arms */
  armsUsed = false;
  onSled = false;
  equipmentActive = false;
  /** to the right, how far a lift chair is drawn from its rider; NaN: they sit in somebody else's */
  chairSide = 0;
}

const FRAME = new UpdFrame();
const SAT = newPose();
const ON_THE_WAY = {} as Sample;
const ON_THE_LIFT = {} as Sample;
const BODY_SEEN_M = 4;

const isAboard = (m: string): boolean => m === "drive" || m === "ride";
const isOnFoot = (m: string): boolean => m === "walk" || m === "ski";
const isSoftMode = (m: string): boolean => m === "walk" || m === "ski" || m === "crashed";

export class RemotePlayer {
  look: Look;
  noTag = false;
  badge = false;
  akja = false;
  samples: Sample[] = [];
  cur: Sample | null = null;
  visible = false;
  readonly head = new THREE.Vector3();
  sceneGeneration = 0;
  private outsideScene = true;
  readonly group = new THREE.Group();
  private tag: Tag;
  private tagOpacity = 0;
  private nameShown = 1;
  readonly nameBox = newNameBox();
  talking = false;
  private title: {
    sprite: THREE.Sprite;
    set: (ladder: string) => void;
  };
  private target: Pose = newPose();
  private pose: Pose = newPose();
  private readonly armTracks = new ArmTracks();
  private lean = 0;
  private tuck = 0;
  private skid = 0;
  private gt = newGait(Math.random() * 6);
  get walkGait(): Gait {
    return this.gt;
  }
  private gY = NaN;
  private gVy = 0;
  private prevMode = "";
  private equipmentT = 1;
  private equipmentOn = false;
  /** What was last skied on: the wire does not say it once somebody walks. */
  private xcSkis = false;
  private prevButt = false;
  private fall: FallAnim | null = null;
  private fallKey = "";
  private upT = 0;
  private lastYaw = 0;
  private velX = 0;
  private velZ = 0;
  private velY = 0;
  private lastY = NaN;
  private readonly slope = new SkiSlope();
  private readonly flight: Flight = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0 };
  heardWithin(serverNow: number, ms: number): boolean {
    const last = this.samples[this.samples.length - 1];
    return !!last && serverNow - last.t < ms;
  }
  get velocityX(): number {
    return this.velX;
  }
  get velocityZ(): number {
    return this.velZ;
  }
  private lastX = NaN;
  private lastZ = NaN;
  private chair: THREE.Object3D | null = null;
  private gondola: THREE.Object3D | null = null;
  private tow: { kind: TowKind | null; mesh: THREE.Object3D | null } | null = null;
  private vehicle: THREE.Group | null = null;
  private vehKey = "";
  private detailed = false;
  private seed = Math.random() * 10;
  private sink = new SinkSmoother();
  private polePhase = 0;
  private xcAnim: XcAnim | null = null;
  readonly held = {
    id: null as WeaponId | null,
    at: -1,
    /** 0 as it stood on the ground, 1 as the hand carries it */
    carried: 1,
    far: false,
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    aimYaw: 0,
    thrownYaw: 0,
    thrownAt: -Infinity,
  };
  keepPosed = false;
  aimUntil = 0;
  aimPitch = 0;
  aimYaw = 0;
  private aimSeen = false;
  private shotAimed = false;
  /** a shot is heard at once, my own drawing of the player runs late: whether they aimed is read from the newest state, not the drawn one */
  shotHeard(yaw: number, pitch: number): void {
    this.aimUntil = performance.now() / 1000 + 1.6;
    this.aimYaw = yaw;
    this.aimPitch = pitch;
    this.shotAimed = weaponFromBits(this.samples.at(-1)?.flags ?? 0).aiming;
  }
  private throwT0 = -1;
  private throwSeen = false;
  get drawnPose(): Pose {
    return this.pose;
  }
  car: CarPose | null = null;
  private readonly climb = new ClimbIn();
  private readonly satPose: Pose = newPose();
  /** Where they last stood on their feet, and the car they last sat in. */
  private readonly stood = { x: Number.NaN, y: 0, z: 0, yaw: 0 };
  private readonly rode = { car: newSeated(), seat: 0 };
  private hasRode = false;
  /** Seconds a taxi's driver is still drawn: the car stands that much longer than its passenger sits in it. */
  private cabT = 0;
  private cabSeat = 2;
  muted = false;

  get renderedLook(): Look {
    const s = this.cur;
    return s && bathingOnWire(s.mode, s.flags) ? bareLook(this.look) : this.look;
  }

  constructor(
    readonly id: number,
    public nick: string,
    look: WireLook,
  ) {
    this.look = toLook(look);
    this.tag = makeTag(nick, this.look.jacket);
    this.title = makeTitle(this.tag.sprite);
    this.retitle(look);
    this.group.add(this.tag.sprite);
    this.group.name = `remote-${id}`;
  }

  retitle(look: WireLook): void {
    this.title.set(titleOfLook(look) ?? "");
  }

  rename(n: string): void {
    this.nick = n;
    this.tag.redraw(n);
  }

  get tagSprite(): THREE.Sprite {
    return this.tag.sprite;
  }

  delay = INTERP_MS;
  private poseGapMs = POSE_GAP_MS;
  private needM = -1;
  private needD = 25; // prior: a little slack until real samples say otherwise
  private lastRaw = -Infinity;
  private gapM = MEAN_GAP_MS;

  /** poses come every `meanMs`, at the slowest every `slowestMs` */
  setPace(meanMs = MEAN_GAP_MS, slowestMs = POSE_GAP_MS): void {
    if (this.poseGapMs === slowestMs) return;
    this.poseGapMs = slowestMs;
    this.gapM = meanMs;
  }

  /** the next pose starts from where it is shown now, not from the last pose (a skier is shown a little past it); `meanMs`: poses come this often from here on */
  settle(meanMs = this.gapM): void {
    this.gapM = meanMs;
    const last = this.samples[this.samples.length - 1];
    if (last && this.cur) this.samples = [{ ...this.cur, t: last.t }];
  }

  private slowGaps = 0;
  private quickGaps = 0;
  private apartNeed = 0;
  private catchUp = false;

  /** A real player's pose. Two long gaps in a row with movement across them are the slow rate; a single one is a stop and a start, or a hiccup. */
  hear(s: Sample, now: number): void {
    const last = this.samples[this.samples.length - 1];
    const gap = s.t - this.lastRaw;
    const quick = gap <= this.poseGapMs + IDLE_SLACK_MS;
    const slow =
      !!last &&
      !quick &&
      gap < APART_GAP_MS &&
      last.interior === s.interior &&
      Math.hypot(s.x - last.x, s.y - last.y, s.z - last.z) > Math.max(0.05, s.speed * 0.2);
    this.quickGaps = quick ? this.quickGaps + 1 : 0;
    if (!quick) this.slowGaps = slow ? this.slowGaps + 1 : 0;
    else if (this.quickGaps > 1) this.slowGaps = 0;
    if (slow && this.slowGaps > 1) this.apartNeed = Math.max(gap + Math.max(0, now - s.t) + APART_SLACK_MS, this.apartNeed * 0.99);
    else if (this.apartNeed && (!quick || this.quickGaps > 1)) {
      this.apartNeed = 0;
      this.catchUp = true;
    }
    this.push(s, now);
  }

  /** `guessed`: a sample made up here while poses are missing, which says nothing about how often they come */
  push(s: Sample, now?: number, guessed = false): void {
    const last = this.samples[this.samples.length - 1];
    if (last && s.t <= last.t) s.t = last.t + 1;
    const raw = s.t;
    const apart = this.apartNeed > 0;
    const idle = !!last && !apart && raw - this.lastRaw > this.poseGapMs + IDLE_SLACK_MS;
    if (idle) {
      this.samples.push({ ...last, t: s.t - 100 });
    } else if (last && !guessed && !apart) {
      // expect the next pose after the mean interval and only follow the measured time loosely (never later than it arrived).
      this.gapM += (Math.max(40, Math.min(this.poseGapMs, raw - this.lastRaw)) - this.gapM) * 0.05;
      const pred = last.t + this.gapM;
      s.t = Math.max(last.t + 20, Math.min(raw, pred + (raw - pred) * 0.15));
    }
    if (last && now !== undefined && !guessed && !apart) {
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
    remoteCarModel.drop?.(this.id);
    this.group.removeFromParent();
    (this.tag.sprite.material as THREE.SpriteMaterial).map?.dispose();
    this.tag.sprite.material.dispose();
    (this.title.sprite.material as THREE.SpriteMaterial).map?.dispose();
    this.title.sprite.material.dispose();
    this.vehicle?.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material !== MAT_GLASS && o.material !== MAT_DARK && o.material !== MAT_METAL) (o.material as THREE.Material).dispose();
    });
  }

  /** The last place that was sent, while the shown one is a guess past it. */
  private guessedFrom: Sample | null = null;

  /** A guess goes no further than the first wall: they may well have stopped there. */
  private stopAtWall(s: Sample, world: World): void {
    const from = this.guessedFrom;
    if (!from || s.mode === "lift") return;
    const dx = s.x - from.x;
    const dz = s.z - from.z;
    const d = Math.hypot(dx, dz);
    if (d < 1e-3) return;
    const spec = s.mode === "drive" ? VEHICLE_SPECS[VEHICLES[s.veh - 1] ?? "car"] : null;
    const r = spec ? spec.wid / 2 - GUESS_SCRAPE_M : GUESS_BODY_R;
    const nose = spec ? Math.max(0, spec.len - spec.wid) / 2 / d : 0;
    if (bumps(world, r, from.x, from.y, from.z)) return;
    const ahead = nose > 0 && !bumps(world, r, from.x + dx * nose, from.y, from.z + dz * nose);
    const n = Math.ceil(d / GUESS_STEP_M);
    for (let i = 1; i <= n; i++) {
      const f = i / n;
      const y = from.y + (s.y - from.y) * f;
      if (!bumps(world, r, from.x + dx * f, y, from.z + dz * f) && !(ahead && bumps(world, r, from.x + dx * (f + nose), y, from.z + dz * (f + nose)))) continue;
      const k = (i - 1) / n;
      s.x = from.x + dx * k;
      s.y = from.y + (s.y - from.y) * k;
      s.z = from.z + dz * k;
      return;
    }
  }

  private sampleAt(t: number): Sample | null {
    this.guessedFrom = null;
    const S = this.samples;
    if (!S.length) return null;
    while (S.length > 2 && S[1].t < t - 1000) S.shift();
    let i = S.length - 1;
    while (i > 0 && S[i].t > t) i--;
    const a = S[i];
    const b = S[i + 1];
    const out = { ...a };
    if (b && ((isAboard(a.mode) && isOnFoot(b.mode)) || (isOnFoot(a.mode) && isAboard(b.mode)))) return out;
    if (b) {
      const k = Math.max(0, Math.min(1, (t - a.t) / Math.max(1, b.t - a.t)));
      if (Math.abs(b.x - a.x) + Math.abs(b.z - a.z) > jumpM(b.t - a.t)) return k < 0.5 ? out : { ...b };
      if (t >= a.t && seatChange(a, b)) return { ...b };
      out.x = a.x + (b.x - a.x) * k;
      out.y = a.y + (b.y - a.y) * k;
      out.z = a.z + (b.z - a.z) * k;
      out.yaw = lerpAngle(a.yaw, b.yaw, k);
      out.speed = a.speed + (b.speed - a.speed) * k;
      out.steer = a.steer + (b.steer - a.steer) * k;
      if (a.mode === "ski" && b.mode === "ski") out.flags &= b.flags | ~F.grounded;
    } else if (i > 0 && t > a.t && (a.mode === "ski" || a.mode === "drive" || a.mode === "lift")) {
      const p = S[i - 1];
      const dt = Math.max(1, a.t - p.t);
      const e = Math.min(t - a.t, MAX_EXTRAP_MS) / dt;
      if (Math.abs(a.x - p.x) + Math.abs(a.z - p.z) < jumpM(dt) && a.speed > 0.2 && a.mode === p.mode) {
        out.x += (a.x - p.x) * e;
        out.y += (a.y - p.y) * e;
        out.z += (a.z - p.z) * e;
        this.guessedFrom = a;
      }
    }
    return out;
  }

  renderTime(now: number, dt: number): number {
    if (this.apartNeed && now - this.lastRaw > APART_GAP_MS) {
      // stopped while far away: drawn standing by now, so the delay can go back at once
      this.apartNeed = this.slowGaps = 0;
      this.delay = Math.min(this.delay, INTERP_MS);
    }
    const want = this.apartNeed
      ? Math.min(APART_GAP_MS, this.apartNeed)
      : this.needM < 0
        ? INTERP_MS
        : Math.max(DELAY_MIN, Math.min(DELAY_MAX, this.needM + 2.5 * this.needD + 10));
    const S = this.samples,
      n = S.length;
    if (n > 1 && S[n - 1].x === S[n - 2].x && S[n - 1].z === S[n - 2].z && S[n - 1].y === S[n - 2].y && now - Math.max(this.delay, want) >= S[n - 2].t) {
      this.delay = want;
      return now - this.delay;
    }
    const d = want - this.delay;
    if (d >= 0) this.catchUp = false;
    // up fast (render clock at >= 0.75x), down slowly (1.04x) so motion never visibly speeds up, but faster (1.2x) for one coming near from afar
    this.delay += d > 0 ? Math.min(d, dt * 250) : Math.max(d, -dt * (this.catchUp ? 200 : 40));
    return now - this.delay;
  }

  private host: CarPose | null = null;
  private seatInHost(s: Sample | null, carOf?: (id: number) => CarPose | null): VehicleKind | null {
    this.host = null;
    if (!s || s.mode !== "ride") return null;
    const c = carOf?.(rideDriver(s.vcol));
    if (!c) return null;
    this.host = c;
    seatAt(c, rideSeat(s.vcol), s);
    s.yaw = c.yaw;
    s.speed = Math.abs(c.speed);
    return c.kind;
  }

  /** Stays on past the edge of a roof, where the last samples still say grounded, until they are down. */
  private aloft = false;
  private readonly sitting = new Settle();
  private groundY(s: Sample, world: World, grounded: boolean): number {
    let y = s.y;
    if ((s.mode === "walk" || s.mode === "crashed" || (s.mode === "ski" && grounded)) && s.veh === 0) {
      const g = world.heightAt(s.x, s.z);
      const bk = world.snowBankAt?.(s.x, s.z) ?? 0;
      const gb = bk > 0.01 ? g + (s.mode === "ski" ? skiBankSupport(bk) : bankSupport(bk)) : g;
      y = s.y < g - 0.6 ? s.y : gb;
      if (s.mode === "walk" && !grounded && s.y > gb) y = s.y;
      if (s.mode === "crashed" && !grounded && s.y > gb + 0.2) y = s.y;
      const climb = s.mode === "ski" ? null : climbFromWire(s.vcol);
      if (climb || derbyFromWire(s.vcol) >= 0) y = s.y;
      if (s.y <= gb + 0.3 || (s.mode === "walk" && grounded && !climb)) this.aloft = false;
      if (climb?.on) this.aloft = true;
      else if (y !== s.y && s.y > gb + 0.3) this.aloft ||= onTopOfSomething(world, s.x, s.y, s.z) || !!remoteFooting.onVehicle?.(s.x, s.y, s.z);
      if (this.aloft) y = s.y;
    } else if (s.mode !== "ski") this.aloft = false;
    else if (s.veh === 0) {
      const g = world.heightAt(s.x, s.z);
      if (s.y > g - 0.6) y = Math.max(s.y, g);
    }
    return s.veh === 0 ? y - feetDrop(s.mode, s.x, y, s.z) : y;
  }

  private benchH = 0.48;
  /** The seat of the tour ride drawn under them, once the tours have told which it is. */
  rideSeat: RideSeat | null = null;
  /** How high the bench is that they have come to rest on, 0 when they sit on none. */
  get benchSat(): number {
    const c = this.cur;
    return c && c.mode === "walk" && c.flags & F.seated && !bathingOnWire(c.mode, c.flags) && !this.sitting.active ? this.benchH : 0;
  }
  /** The figure on its way to or from a bench; `cur` stays at the place that was sent. */
  private onTheWay(s: Sample, dt: number): Sample {
    const { sitting } = this;
    if (!onFoot(s) || s.flags & F.down || bathingOnWire(s.mode, s.flags)) {
      sitting.reset();
      return s;
    }
    if (!sitting.step(dt, (s.flags & F.seated) !== 0, s.x, s.z, s.yaw)) return s;
    const { at } = sitting;
    Object.assign(ON_THE_WAY, s);
    ON_THE_WAY.x = at.x;
    ON_THE_WAY.z = at.z;
    ON_THE_WAY.yaw = at.yaw;
    return ON_THE_WAY;
  }

  private readonly liftedAt = new THREE.Vector3();
  /** from their own place on the lift to where they were drawn on it, let go of gently once they are off */
  private readonly offLift = new THREE.Vector3();

  private hurriedAt = 0;

  private shareLift(fr: UpdFrame, lift: SharedLift): void {
    const { s, world } = fr;
    fr.chairSide = 0;
    const off = this.offLift;
    const moved = Math.hypot(s.x - this.liftedAt.x, s.z - this.liftedAt.z);
    this.liftedAt.set(s.x, 0, s.z);
    if (s.mode !== "lift") {
      this.hurriedAt = 0;
      if (moved > OFF_LIFT_JUMP_M || !onOwnFeet(s.mode)) off.set(0, 0, 0);
      if (off.lengthSq() < 1e-4) return;
      off.multiplyScalar(Math.exp(-OFF_LIFT_EASE * fr.dt));
      Object.assign(ON_THE_LIFT, s);
      ON_THE_LIFT.x += off.x;
      ON_THE_LIFT.z += off.z;
      const rise = world.heightAt(ON_THE_LIFT.x, ON_THE_LIFT.z) - world.heightAt(s.x, s.z);
      fr.y += fr.grounded ? rise : Math.max(rise, off.y);
      fr.s = ON_THE_LIFT;
      return;
    }
    const kind = s.flags & F.seated ? (s.flags & F.gondola ? "cabin" : "chair") : "tow";
    Object.assign(ON_THE_LIFT, s);
    ON_THE_LIFT.y = fr.y;
    this.hurriedAt = hurriesOnLift(this.samples, kind, this.hurriedAt);
    const hurries = this.hurriedAt > 0;
    const at = lift.place(this.id, kind, ON_THE_LIFT, fr.dt, world.heightAt, riddenSince(this.samples, s, fr.now, hurries), hurries);
    off.set(at.x - s.x, at.y - fr.y, at.z - s.z);
    ON_THE_LIFT.x = at.x;
    ON_THE_LIFT.z = at.z;
    ON_THE_LIFT.yaw = at.yaw;
    fr.s = ON_THE_LIFT;
    fr.y = at.y;
    fr.chairSide = at.hasChair ? at.chairSide : NaN;
  }

  private trackMotion(fr: UpdFrame): void {
    const { s, mode, flags, dt } = fr;
    const k = 1 - Math.exp(-8 * dt);
    this.lean += ((mode === "ski" ? s.steer * Math.min(1, s.speed / 12) * 0.6 : 0) - this.lean) * k;
    this.tuck += ((mode === "ski" && flags & F.tuck ? 1 : 0) - this.tuck) * k;
    const skidding = mode === "ski" && flags & F.board && flags & F.plough && s.speed > 1;
    this.skid += ((skidding ? 1 : 0) - this.skid) * k;
    if (dt > 0) {
      const jx = s.x - this.lastX,
        jz = s.z - this.lastZ;
      if (Number.isFinite(jx + jz) && Math.hypot(jx, jz) < 5) {
        const kv = 1 - Math.exp(-10 * dt);
        this.velX += (jx / dt - this.velX) * kv;
        this.velZ += (jz / dt - this.velZ) * kv;
        if (Number.isFinite(this.lastY)) this.velY += ((s.y - this.lastY) / dt - this.velY) * kv;
      } else this.velX = this.velY = this.velZ = 0;
      this.lastY = s.y;
      this.lastX = s.x;
      this.lastZ = s.z;
    }
    const butt = mode === "ski" && (flags & F.seated) !== 0;
    const hasSkis = (flags & F.hasSkis) !== 0;
    const previousMode = this.prevMode;
    fr.butt = butt;
    fr.hasSkis = hasSkis;
    fr.snap = mode !== previousMode && !(isSoftMode(mode) && isSoftMode(previousMode));
    // villagers' copies swap at once, as they do for their owner: they walk on meanwhile and would slide
    const equipmentChange =
      hasSkis && !this.noTag && ((mode === "ski" && !butt && previousMode === "walk") || (mode === "walk" && previousMode === "ski" && !this.prevButt));
    if (equipmentChange) {
      this.equipmentT = 0;
      this.equipmentOn = mode === "ski";
    }
    if (!hasSkis || (mode !== "walk" && mode !== "ski")) this.equipmentT = 1;
    this.prevMode = mode;
    this.prevButt = butt;
  }

  private stepClimb(fr: UpdFrame, previousMode: string): void {
    const { s, mode, dt, y, world } = fr;
    const { climb, stood, rode } = this;
    const aboard = isAboard(mode);
    const was = isAboard(previousMode);
    if (!aboard && !isOnFoot(mode)) climb.stop();
    if (aboard) {
      rode.seat = mode === "ride" ? rideSeat(s.vcol) : 0;
      if (!was) this.hasRode = false;
      if (mode === "ride" && this.host) this.rodeIn(this.host);
      else if (mode === "drive" && !was) this.rodeIn(carAt(VEHICLES[s.veh - 1] ?? "car", carHex(s.vcol), { x: s.x, y, z: s.z, yaw: s.yaw }));
    }
    const inCab = mode === "drive" && aiTaxiOnWire(VEHICLES[s.veh - 1] ?? "car", s.flags);
    if (inCab && !was) this.cabSeat = taxiSeat(rode.car, stood);
    else if (!aboard && was && this.cabT > 0) this.cabSeat = taxiSeat(rode.car, fr.s);
    if (inCab) this.cabT = CAR_STAYS_S;
    else this.cabT = isOnFoot(mode) ? Math.max(0, this.cabT - dt) : 0;
    if (this.cabT > 0) rode.seat = this.cabSeat;
    const turned = aboard !== was || (mode === "ride" && climb.intoOther(rode.seat));
    if (turned && this.hasRode && fr.dist < CLIMB_SEEN_M && !calmMotion() && (aboard || mode === "walk")) {
      const blocked = (x: number, z: number) => world.collide(CLEAR.set(x, y, z), CLIMB_ROOM_M);
      climb.start(rode.car, rode.car.doors, rode.seat, aboard ? stood : fr.s, !aboard, blocked);
    } else if (turned) climb.stop();
    if (!aboard) {
      stood.x = s.x;
      stood.y = y;
      stood.z = s.z;
      stood.yaw = s.yaw;
    }
    if (!climb.active) return;
    climb.step(dt, rode.car, aboard ? s.speed : 0, aboard ? null : stood);
    if (climb.active) remoteDoors.swing?.(rode.car, climb.door, climb.open);
  }

  private rodeIn(car: Seated | null): void {
    if (!car) return;
    this.hasRode = true;
    copySeated(car, this.rode.car);
  }

  private poseClimb(fr: UpdFrame): void {
    const { climb, rode, target, satPose } = this;
    if (!climb.moving) return;
    if (isAboard(fr.mode)) idlePose(target, fr.time, 5, this.seed);
    ridePose(satPose, rode.car.kind, rode.seat, fr.time, this.seed, this.look.scale, this.look.bulk);
    climb.pose(target, satPose, this.look.scale);
    target.boardCarry = false;
    fr.rate = CLIMB_RATE;
    fr.snap = false;
  }

  private poseByMode(fr: UpdFrame): void {
    const { s, mode, flags, time } = fr;
    const tp = this.target;
    fr.rate = 14;
    fr.seated = mode === "lift" && (flags & F.seated) !== 0;
    fr.gondola = fr.seated && (flags & F.gondola) !== 0;
    if (mode !== "walk") {
      gaitReset(this.gt);
      this.gY = NaN;
    }
    if (mode !== "ski") this.slope.onSnow(0, 0);
    if (mode === "walk") this.poseWalk(fr);
    else if (mode === "ski" && flags & F.seated) {
      buttPose(tp, s.speed, s.steer, time);
      fr.rate = 12;
    } else if (mode === "ski" && s.veh === 0 && xcFromWire(s.vcol)) this.poseCrossCountry(fr);
    else if (mode === "ski") this.poseSki(fr);
    else if (mode === "crashed") crashPose(tp, 0, time, 0.15);
    else if (mode === "lift") this.poseLift(fr);
    else this.poseVehicle(fr);
    if (flags & F.board && this.equipmentOn && this.equipmentT < 1 && fr.hasSkis && mode === "ski" && !fr.butt) boardNotOnYet(tp, this.equipmentT);
    const onBench = mode === "walk" && (flags & F.seated) !== 0;
    if (onBench && this.cur) this.benchH = seatHeightAt(this.cur.x, this.cur.z, fr.y);
    if (this.sitting.active) {
      this.sitting.pose(tp, benchPose(SAT, time, this.seed, this.benchH, this.look.scale));
      fr.rate = 30;
    } else if (onBench) {
      benchPose(tp, time, this.seed, this.benchH, this.look.scale);
      fr.rate = 9;
    }
    if (flags & F.cup && (mode === "walk" || mode === "ski" || mode === "lift")) {
      tp.cup = true;
      tp.shR = 0.35;
      tp.elbowR = 1.5;
      tp.armOutR = 0.22;
    }
  }

  private poseWalk(fr: UpdFrame): void {
    const { s, flags, time, dt, y, grounded, drunk, hasSkis } = fr;
    const tp = this.target;
    const soft = wadeAt(s.x, s.z);
    gaitTrack(this.gt, s.x, s.z, s.yaw, dt, soft, Number.isFinite(s.speed) ? s.speed + (this.sitting.active ? 0.5 : 1) : 12, y);
    locoPose(tp, this.gt, time, drunk > 0.4 ? 3 : 5, this.seed);
    if (dt > 0 && Number.isFinite(this.gY)) this.gVy += ((y - this.gY) / dt - this.gVy) * (1 - Math.exp(-14 * dt));
    gaitAir(this.gt, grounded, grounded ? this.gVy : Math.max(-12, Math.min(8, this.gVy)), dt);
    jumpPose(tp, this.gt);
    this.gY = y;
    if (hasSkis) {
      if (flags & F.board) boardUnderArm(tp);
      else skisOnShoulder(tp);
    }
    drunkOverlay(tp, Math.max(0, drunk - 0.2) * 1.3, time, this.seed);
    fr.rate = 22 + 400 * locoWeight(this.gt.speed) ** 4;
  }

  private poseCrossCountry(fr: UpdFrame): void {
    const { s, flags, time, dt, drunk } = fr;
    this.xcSkis = true;
    const xw = xcFromWire(s.vcol)!;
    const an = (this.xcAnim ??= newXcAnim());
    this.trackSlope(fr);
    const tech = flags & F.plough ? 6 : flags & F.tuck ? 5 : xw.tech;
    xcPose(
      this.target,
      an,
      {
        tech,
        phase: xcAdvance(an, tech, xw.period, dt),
        lean: -this.lean * 0.6,
        slopePitch: this.slope.ahead,
        across: this.slope.across,
        speed: s.speed,
        time,
        seed: this.seed,
        sink: xw.sink,
        tired: 0,
      },
      dt,
    );
    drunkOverlay(this.target, Math.max(0, drunk - 0.3), time, this.seed);
    fr.rate = 40;
  }

  private trackSlope(fr: UpdFrame): void {
    const { s, y, dt, world, grounded } = fr;
    const { flight, slope } = this;
    if (grounded) {
      slope.onSnow(riseAhead(world.heightAt, s.x, s.z, s.yaw), riseAcross(world.heightAt, s.x, s.z, s.yaw));
      return;
    }
    if (flight.x === s.x && flight.y === y && flight.z === s.z) return;
    flight.x = s.x;
    flight.y = y;
    flight.z = s.z;
    flight.vx = this.velX;
    flight.vy = this.velY;
    flight.vz = this.velZ;
    flight.yaw = s.yaw;
    slope.inAir(world.heightAt, flight, dt);
  }

  private poseSki(fr: UpdFrame): void {
    const { s, flags, time, dt, grounded, drunk } = fr;
    const tp = this.target;
    this.xcSkis = false;
    this.trackSlope(fr);
    const { ahead: pitch, across } = this.slope;
    if (flags & F.board)
      boardPose(tp, this.lean + (BOARD_SKID_EDGE - this.lean) * this.skid, pitch, time, this.seed, this.tuck, s.speed, across, this.skid * BOARD_SKID_YAW);
    else skiPose(tp, -this.lean, this.tuck, flags & F.plough ? 1 : 0, pitch, time, this.seed, s.speed, across);
    if (!(flags & F.board) && flags & F.pole && grounded) {
      // double-poling: the stroke runs on our own clock (only the on/off flag is on the wire)
      this.polePhase = (this.polePhase + dt * 1.45) % 1;
      poleStroke(tp, this.polePhase);
    } else this.polePhase = 0;
    if (!grounded) airPose(tp, 0.6, time);
    drunkOverlay(tp, Math.max(0, drunk - 0.3), time, this.seed);
    fr.rate = 12;
  }

  private poseLift(fr: UpdFrame): void {
    const { s, world, flags, time, hasSkis, seated, gondola } = fr;
    const tp = this.target;
    if (gondola) cabinRidePose(tp, time, this.seed, this.look.scale);
    else if (seated) {
      seatedPose(tp, time, this.seed, hasSkis && !(flags & F.board));
      if (hasSkis && flags & F.board) tp.board = true;
      tp.crouch = 0.85;
    } else {
      const pitch = riseAhead(world.heightAt, s.x, s.z, s.yaw),
        across = riseAcross(world.heightAt, s.x, s.z, s.yaw);
      if (flags & F.board && hasSkis) boardPose(tp, 0, pitch, time, this.seed, 0, undefined, across);
      else skiPose(tp, 0, 0, 0, pitch, time, this.seed, undefined, across);
      if (!hasSkis) {
        bootsOnly(tp);
        tp.skis = 0;
        tp.poles = false;
        tp.board = false;
        tp.boardCarry = false;
      }
      if (this.tow?.kind !== null) towPose(tp);
    }
    fr.rate = 10;
  }

  private poseVehicle(fr: UpdFrame): void {
    const { s, mode, time, drunk, rideKind } = fr;
    const tp = this.target;
    if (mode === "drive" || mode === "ride") {
      const kind = (mode === "drive" ? VEHICLES[s.veh - 1] : rideKind) ?? "car";
      const seat = mode === "ride" ? rideSeat(s.vcol) : this.cabT > 0 ? this.cabSeat : 0;
      ridePose(tp, kind, seat, time, this.seed, this.look.scale, this.look.bulk, s.speed);
      if (kind === "kicksled" && mode === "drive") fr.rate = 10;
      if (drunk > 0.4 && mode === "ride" && kind !== "snowmobile") {
        tp.shR = 2.4 + Math.sin(time * 5 + this.seed) * 0.4;
        tp.elbowR = 0.4;
        tp.headYaw = Math.sin(time * 1.3 + this.seed) * 0.5;
      }
    } else idlePose(tp, time, 5, this.seed);
  }

  private poseWeapon(fr: UpdFrame): void {
    const { s, mode, flags, butt } = fr;
    const tp = this.target;
    const wb = weaponFromBits(flags);
    const armed = !!wb.id && (mode === "walk" || mode === "ski") && !(flags & F.down);
    fr.armed = armed;
    if (armed && !wb.throwing && !(flags & F.cup)) {
      tp.fistR = 0.85;
      tp.shR = 0.45;
      tp.elbowR = 1.15;
      tp.armOutR = 0.25;
      if (isGun(wb.id)) {
        freeHandBusy(tp);
        if (this.shotAimed && this.aimSeen && !wb.aiming) this.aimUntil = 0;
        this.aimSeen = wb.aiming;
        const shooting = performance.now() / 1000 < this.aimUntil;
        const aiming = shooting || wb.aiming;
        gunPose(tp, wb.id, aiming ? 1 : 0, shooting ? this.aimPitch : 0);
        if (gunNeedsBothArms(wb.id, aiming ? 1 : 0)) tp.boardCarry = false;
        if (aiming) {
          const bodyYaw = s.yaw + (flags & F.board && mode === "ski" && !butt ? BOARD_STANCE_YAW : 0);
          tp.torsoYaw += lerpAngle(bodyYaw, wb.aiming ? s.yaw : this.aimYaw, 1) - bodyYaw;
        }
      }
    }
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
  }

  private poseFeatures(fr: UpdFrame): void {
    const { s, mode, flags, time, dt, world, y, drunk } = fr;
    const tp: HandPose = this.target;
    fr.armsUsed = false;
    fr.onSled = false;
    tp.shovel = false;
    tp.steady = 0;
    if (mode === "walk" || readsCold(flags)) fr.rate = remoteEmote(this.id, flags, tp, fr.rate, (flags & F.cup) !== 0, undefined, this.look);
    if (this.rideSeat && mode === "walk" && emoteFromBits(flags) === TOUR_SEAT_EMOTE) sitInRide(tp, this.rideSeat, this.look);
    const skiRate = (mode === "walk" || mode === "ski") && !(flags & F.down) ? remoteSkiPose(this.id, tp, time, this.look.scale, this.look.bulk) : null;
    if (skiRate !== null) {
      fr.rate = skiRate;
      fr.armsUsed = true;
    }
    const mounted = remoteMount.pose?.(this.id, s, mode === "walk" && s.veh === 0 && !s.interior && !(flags & F.down), tp, this.look, y, time, dt) ?? null;
    fr.mounted = mounted;
    if (mounted != null) fr.rate = mounted;
    if (mode === "walk" && s.veh === 0 && !s.interior && !(flags & F.down)) {
      const cr = remoteClimbPose(this.id, s.vcol, tp, time, dt, drunk, world, s.x, y, s.z);
      if (cr != null) fr.rate = cr;
    }
    if (s.veh === 0 && !s.interior && (mode === "ski" || mode === "walk")) {
      const sr = remoteSled.pose?.(this.id, s, mode, (flags & F.down) !== 0, tp, y, time, dt) ?? null;
      if (sr != null) {
        fr.rate = sr;
        fr.armsUsed = true;
        fr.onSled = mode === "ski" && sledFromWire(s.vcol) != null;
      }
    }
  }

  private poseFall(fr: UpdFrame): void {
    const { s, mode, flags, time, dt, world, y, grounded, hasSkis } = fr;
    const tp = this.target;
    const down = (mode === "walk" || mode === "ski") && (flags & F.down) !== 0;
    const fallen = mode === "crashed" || down;
    fr.fallen = fallen;
    if (!fallen) {
      this.fall = null;
      this.fallKey = "";
      this.lastYaw = s.yaw;
      return;
    }
    const key = mode === "crashed" ? "c" : "d";
    if (!this.fall) this.fall = new FallAnim(this.lastYaw, this.seed * 0.137, null);
    if (key !== this.fallKey) this.fall.kick(Math.min(4, Math.hypot(this.velX, this.velZ) * 0.6 + 0.8));
    this.fallKey = key;
    this.upT = flags & F.gettingUp ? this.upT + dt : 0;
    FIN.vx = this.velX;
    FIN.vz = this.velZ;
    FIN.air = mode === "crashed" && !grounded ? Math.max(0, y - world.heightAt(s.x, s.z)) : 0;
    FIN.lieYaw = s.yaw;
    FIN.back = !(flags & F.tuck);
    FIN.hands = down && (flags & F.plough) !== 0;
    FIN.skiFall = mode === "crashed" && hasSkis && !(flags & F.board);
    FIN.roll = mode === "crashed";
    FIN.getUp = flags & F.gettingUp ? Math.min(1, this.upT / (mode === "crashed" ? 1.5 : 0.9)) : -1;
    if (mode === "crashed" && climbFromWire(s.vcol)?.on) {
      FIN.nx = FIN.nz = 0;
      FIN.ny = 1;
    } else groundNormal((x, z) => world.heightAt(x, z), s.x, s.z, FIN as { nx: number; ny: number; nz: number });
    this.fall.update(dt, FIN);
    this.fall.apply(tp, s.yaw, this.look.scale ?? 1, time);
    tp.skis = hasSkis && !(flags & F.board) && (mode === "crashed" || mode === "ski") ? 3 : 0;
    tp.board = false;
    tp.boardCarry = false;
    tp.poles = false;
    fr.rate = 16;
  }

  private poseMelee(fr: UpdFrame): void {
    const { mode, flags, time } = fr;
    const tp = this.target;
    fr.fightOn = false;
    if (fr.fallen || (mode !== "walk" && mode !== "ski")) return;
    const sw = (flags & F.swingA ? 1 : 0) | (flags & F.swingB ? 2 : 0);
    if (sw === 1) {
      tp.shR = 1.6;
      tp.elbowR = 0.15;
      tp.torsoYaw = -0.35;
      tp.shL = 1.2;
      tp.elbowL = 1.9;
      fr.rate = 30;
    } else if (sw === 2) {
      tp.shR = 1.9;
      tp.armOutR = 0.9;
      tp.elbowR = 0.3;
      tp.torsoYaw = -0.8;
      tp.torsoPitch = 0.25;
      fr.rate = 16;
    } else if (sw === 3) {
      tp.shL = tp.shR = 1.5;
      tp.elbowL = tp.elbowR = 0.2;
      tp.torsoPitch = 0.3;
      fr.rate = 26;
    }
    const f2 = remoteFightPose(this.id, flags, tp, time);
    if (f2 != null) fr.rate = f2;
    fr.fightOn = f2 != null || sw !== 0;
    if (this.held.at >= 0 && this.held.at < THROW_TOTAL) {
      throwPose(tp, this.held.at);
      fr.rate = 24;
    }
    const tr = remoteToss.pose?.(this.id, tp);
    if (tr != null) {
      fr.rate = tr;
      fr.armsUsed = true;
    }
  }

  private poseHands(fr: UpdFrame): void {
    const { s, mode, flags, dt, world, grounded, hasSkis, butt } = fr;
    const tp = this.target;
    const tph = tp as HandPose;
    tph.held = 0;
    tph.heldTilt = 0;
    const throwing = this.held.at >= 0 && this.held.at < THROW_TOTAL;
    const climbing = mode === "walk" && climbFromWire(s.vcol) != null;
    let handling = false;
    if (remoteHands.pose) {
      const g = HAND_GATE;
      g.mode = mode;
      g.speed = s.speed;
      g.grounded = grounded || mode === "lift";
      g.down = fr.fallen;
      g.fighting = fr.fightOn;
      g.busy = fr.mounted != null || throwing || climbing || (mode === "walk" && isEmoting(flags)) || readsCold(flags);
      g.yaw = s.yaw;
      g.turn = mode === "walk" && s.speed < 0.4 && !(flags & F.seated);
      g.armed = fr.armed;
      g.cup = (flags & F.cup) !== 0;
      const hr = remoteHands.pose(this.id, tp, g);
      handling = hr != null;
      if (hr != null) fr.rate = Math.max(fr.rate, hr);
      if (remoteHands.hidesWeapon?.(this.id, this.held.id)) this.held.id = null;
    }
    this.held.carried = remoteHands.weaponCarried?.(this.id) ?? 1;
    const tool = mode === "walk" && !fr.fallen && !fr.armsUsed ? toolInHand(this.id) : 0;
    if (tool) holdTool(tp, tool);
    const handsFree = !fr.fallen && !fr.fightOn && !fr.armsUsed && !fr.armed && !throwing && !climbing && fr.mounted == null;
    const load = mode === "walk" && handsFree && !(flags & F.seated) ? loadOfEmote(emoteFromBits(flags)) : null;
    if (load) holdLoad(tp, loadPose(tp, load, this.look.bulk));
    const emoting = mode === "walk" && isEmoting(flags) && !loadOfEmote(emoteFromBits(flags));
    if (fr.fightOn || climbing || (emoting && !tp.boardLeft)) tp.boardCarry = false;
    holdBoard(tp, fr.armed || throwing || (flags & F.cup) !== 0 || (handling && !tph.heldL), !!load || (handling && !!tph.heldL));
    if (handling || fr.fightOn || fr.armsUsed || throwing || climbing || fr.mounted != null || isEmoting(flags)) freeHandBusy(tp);
    const equipmentActive = this.equipmentT < 1;
    fr.equipmentActive = equipmentActive;
    if (equipmentActive && !fr.fallen && !butt && hasSkis && (mode === "walk" || mode === "ski")) {
      const { slope } = this;
      if (mode === "walk") slope.onSnow(riseAhead(world.heightAt, s.x, s.z, s.yaw), riseAcross(world.heightAt, s.x, s.z, s.yaw));
      equipmentPose(tp, (flags & F.board) !== 0, this.equipmentOn, this.equipmentT, slope.ahead, slope.across, !this.equipmentOn && this.xcSkis);
      this.equipmentT = Math.min(1, this.equipmentT + dt / 0.82);
    }
  }

  private blendPose(fr: UpdFrame): void {
    const tp = this.target;
    const tph = tp as HandPose;
    const cur = this.pose;
    const a = fr.snap ? 1 : 1 - Math.exp(-fr.rate * fr.dt);
    easeBody(cur, tp, a, this.armTracks);
    if (fr.fallen) for (const key of ROOT_KEYS) cur[key] = tp[key];
    swapFooting(cur, tp);
    this.pose.skis = tp.skis;
    this.pose.poles = tp.poles;
    this.pose.shovel = tp.shovel;
    this.pose.board = tp.board;
    this.pose.boardCarry = tp.boardCarry;
    this.pose.boardLeft = tp.boardLeft;
    this.pose.aloft = tp.aloft;
    this.pose.cup = tp.cup;
    this.pose.expr = tp.expr;
    this.pose.xc = tp.xc;
    const ph = this.pose as HandPose;
    ph.held = tph.held;
    ph.heldL = tph.heldL;
    ph.heldTilt = tph.heldTilt;
  }

  /** The wire says that somebody is towed, not by which lift: the nearest drag lift is the one. */
  private syncTow(fr: UpdFrame): void {
    const { s, mode, seated, world } = fr;
    if (mode !== "lift" || seated) {
      this.tow?.mesh?.removeFromParent();
      this.tow = null;
      return;
    }
    if (this.tow) return;
    const kind = towAt(world.features.lifts, s.x, s.z);
    const mesh = kind && heldTow(kind);
    if (mesh) this.group.add(mesh);
    this.tow = { kind, mesh };
  }

  private syncProps(fr: UpdFrame): RemoteCarView | null {
    const { s, mode, dt, y, dist, seated, gondola, chairSide } = fr;
    const ownChair = !Number.isNaN(chairSide);
    if (seated && !gondola && !this.chair) this.group.add((this.chair = seatedChair()));
    if (gondola && !this.gondola) this.group.add((this.gondola = seatedCabin()));
    if (this.chair) this.chair.visible = seated && !gondola && ownChair;
    this.syncTow(fr);
    if (this.gondola) this.gondola.visible = gondola && ownChair;
    let det: RemoteCarView | null = null;
    if (mode === "drive" && s.veh > 0 && remoteCarModel.fn && dist < (this.detailed ? CAR_DETAIL_M + 20 : CAR_DETAIL_M))
      det = remoteCarModel.fn(this.id, VEHICLES[s.veh - 1] ?? "car", s.vcol, s.x, s.z, s.yaw, s.speed, s.flags, dt, dist, fr.frustum);
    if (!det && this.detailed) (isOnFoot(mode) ? remoteCarModel.leave : remoteCarModel.drop)?.(this.id);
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
    for (const prop of [this.chair, this.gondola, this.vehicle, this.tow?.mesh]) {
      if (!prop) continue;
      prop.position.set(s.x, y, s.z);
      prop.rotation.set(0, s.yaw, 0);
      if (chairSide && (prop === this.chair || prop === this.gondola)) prop.translateX(chairSide);
    }
    if (this.vehicle) remoteCarLook.fn?.(this.id, this.vehicle, mode === "drive" ? s.flags : 0, dt);
    return det;
  }

  private placeBody(fr: UpdFrame, det: RemoteCarView | null, batch: CharacterBatch): void {
    const { s, mode, flags, dt, world, y, dist, grounded, butt, seated, mounted } = fr;
    let cy = y;
    let bx = s.x,
      bz = s.z;
    if (mode === "drive" && s.veh > 0) {
      const kind = VEHICLES[s.veh - 1] ?? "car";
      const seatUp = det?.seatY !== undefined ? seatUpOf(det.seatY) : 0;
      this.car = {
        x: s.x,
        y: (det?.y ?? y) + seatUp,
        z: s.z,
        yaw: s.yaw,
        pitch: det?.pitch,
        roll: det?.roll,
        speed: s.speed,
        kind,
        seatZ: det?.seatZ,
        seatUp,
        doors: det?.doors,
      };
      seatAt(this.car, this.cabT > 0 ? this.cabSeat : 0, SEAT);
      cy = SEAT.y;
      leanWith(this.car, this.pose);
      bx = SEAT.x;
      bz = SEAT.z;
    } else if (mode === "ride" && this.host) leanWith(this.host, this.pose);
    else if (mode === "drive" || mode === "ride") cy = y + CAR_LIFT;

    const lod = dist < 70 ? 0 : dist < 260 ? 1 : 2;
    const onSnow =
      mounted == null &&
      !fr.onSled &&
      !(mode === "walk" && ridesTour(flags)) &&
      (mode === "walk" || mode === "crashed" || (mode === "ski" && grounded)) &&
      s.veh === 0 &&
      !seated &&
      derbyFromWire(s.vcol) < 0 &&
      y > world.heightAt(s.x, s.z) - 0.3;
    const comingOff = mode === "walk" && onSnowGear(this.pose);
    const onSkis = (mode === "ski" && !(flags & F.seated)) || comingOff;
    cy -= this.sink.update(
      onSnow && (world.snowBankAt?.(bx, bz) ?? 0) <= 0.05
        ? onSkis
          ? skiSinkAt(bx, bz, s.yaw, comingOff ? this.pose.xc : !!xcFromWire(s.vcol))
          : snowSinkAt(bx, bz)
        : 0,
      dt,
    );
    let poseYaw = s.yaw;
    const { climb } = this;
    if (this.car) this.rodeIn(this.car);
    if (climb.moving) {
      if (!isAboard(mode)) this.stood.y = cy;
      const car = this.car ?? this.host ?? this.rode.car;
      const at = climb.place(car, isAboard(mode) ? null : this.stood);
      bx = at.x;
      cy = at.y;
      bz = at.z;
      poseYaw = at.yaw;
      this.pose.rootPitch = (car.pitch ?? 0) * climb.k;
      this.pose.rootRoll = (car.roll ?? 0) * climb.k;
    }
    if (flags & F.board && !butt) {
      const boardRiding = mode === "ski" || (mode === "lift" && !seated);
      if (fr.equipmentActive) poseYaw += equipmentBoardYaw(this.equipmentOn, this.equipmentT);
      else if (boardRiding) poseYaw += BOARD_STANCE_YAW + this.skid * BOARD_SKID_YAW;
    }
    this.pose.badge = this.badge;
    this.pose.akja = this.akja;
    if (!fr.far && !fr.offscreen && !(mode === "drive" && s.flags & F.carFlip)) {
      const { groundAt } = batch;
      if (mode === "drive" || mode === "ride" || climb.moving) batch.groundAt = null;
      batch.add(bx, cy, bz, poseYaw, this.pose, this.renderedLook, lod, this.head);
      if (this.cabT > 0 && dist < CAR_DETAIL_M) drawTaxiDriver(batch, this.car ?? this.rode.car, fr.time, lod);
      batch.groundAt = groundAt;
    } else this.head.set(bx, cy + 1.5, bz);
    this.held.far = lod > 0;
    this.held.x = bx;
    this.held.y = cy;
    this.held.z = bz;
    this.held.yaw = poseYaw;
    this.held.aimYaw = s.yaw;

    const sp = this.tag.sprite;
    sp.position.copy(this.head);
    const h = nameHeight(dist, 0.4, 0.055, 14) * fr.nameScale;
    sp.scale.set(h * 4, h, 1);
    const op = dist < 90 ? 1 : Math.max(0, 1 - (dist - 90) / 260);
    this.tagOpacity = op;
    this.showTag();
  }

  private showTag(): void {
    const sp = this.tag.sprite;
    const op = this.tagOpacity * this.nameShown;
    sp.material.opacity = op;
    this.title.sprite.material.opacity = op;
    sp.visible = !this.noTag && !this.muted && op > 0.02;
  }

  /** false when there is no name to show or it is behind the camera */
  boxName(view: THREE.Matrix4, projection: THREE.Matrix4, dist: number): boolean {
    if (!this.group.visible || this.noTag || this.muted || this.tagOpacity <= 0.02) return false;
    const sp = this.tag.sprite;
    const b = this.nameBox;
    const rows = this.title.sprite.visible ? 1.5 : PLATE_ROWS;
    if (!placeName(b, sp.position, sp.scale.x, sp.scale.y, this.tag.plate, rows, view, projection)) return false;
    b.keep = this.talking;
    b.rank = nameRank(dist, b.shown, this.talking);
    return true;
  }

  fadeName(dt: number): void {
    const to = this.nameBox.shown ? 1 : 0;
    this.nameShown += (to - this.nameShown) * (1 - Math.exp(-NAME_FADE * dt));
    this.showTag();
  }

  update(
    t: number,
    dt: number,
    time: number,
    world: World,
    cam: THREE.Vector3,
    batch: CharacterBatch,
    hideAll: boolean,
    frustum: THREE.Frustum | null,
    lift: SharedLift | null = null,
    carOf?: (id: number) => CarPose | null,
  ): void {
    const s = this.sampleAt(t);
    if (s) this.stopAtWall(s, world);
    this.car = null;
    const rideKind = this.seatInHost(s, carOf);
    if (s && s.mode === "walk" && s.veh === 0 && !s.interior) {
      remoteSeat.at?.(this.id, s);
      remoteAboard.at?.(s);
    }
    this.cur = s;
    const hidden = !s || hideAll || s.mode === "inside" || !!s.interior;
    const outsideScene = !hidden;
    if (outsideScene !== this.outsideScene) {
      this.outsideScene = outsideScene;
      this.sceneGeneration++;
    }
    this.visible = !hidden;
    this.group.visible = !hidden;
    if (!s || s.mode === "inside" || s.interior || (hidden && !this.keepPosed)) {
      this.sitting.reset();
      this.offLift.set(0, 0, 0);
      this.cabT = 0;
      return;
    }

    const fr = FRAME;
    const drawn = this.onTheWay(s, dt);
    fr.s = drawn;
    fr.time = time;
    fr.now = t + this.delay;
    fr.dt = dt;
    fr.world = world;
    fr.rideKind = rideKind;
    fr.mode = s.mode;
    fr.flags = s.flags;
    fr.grounded = (s.flags & F.grounded) !== 0;
    fr.y = this.groundY(drawn, world, fr.grounded);
    if (lift) this.shareLift(fr, lift);
    else fr.chairSide = 0;
    const { x, z } = fr.s;
    this.held.x = x;
    this.held.z = z;
    fr.dist = cam.distanceTo(this.head.set(x, fr.y, z));
    fr.far = hidden || fr.dist > 2500;
    fr.frustum = frustum;
    fr.offscreen = !!frustum && outOfSight(frustum, x, fr.y + 1, z, BODY_SEEN_M, fr.dist);
    if (fr.far) {
      this.group.visible = false;
      this.cabT = 0;
      if (!this.keepPosed) return;
    }

    fr.drunk = s.intox / 100;
    const previousMode = this.prevMode;
    this.trackMotion(fr);
    this.stepClimb(fr, previousMode);
    this.poseByMode(fr);
    this.poseWeapon(fr);
    this.poseFeatures(fr);
    this.poseFall(fr);
    this.poseMelee(fr);
    this.poseHands(fr);
    this.poseClimb(fr);
    this.blendPose(fr);
    const det = this.syncProps(fr);
    this.placeBody(fr, det, batch);
  }
}

/** a few pings, which go out every 4 s */
const CAUGHT_UP_MS = 10_000;

export class RemotePlayers {
  readonly root = new THREE.Group();
  readonly map = new Map<number, RemotePlayer>();
  readonly list: RemotePlayer[] = [];
  readonly seats = new SeatRuns();
  readonly lift = new SharedLift();
  /** puts my own ride on the lift before the friends' */
  placeMe: ((lift: SharedLift, selfId: number, dt: number) => void) | null = null;
  private batch = new CharacterBatch(ROOM_CAP + 4, "remote-players");
  private offset: number | null = null;
  private readonly wall = new ServerWall();
  private caughtUpAt = -Infinity;
  private caughtUpWall = 0;
  private camPos = new THREE.Vector3();
  private view = new THREE.Matrix4();
  private frustum = new THREE.Frustum();
  private selfId = 0;
  private readonly names: NameBox[] = [];
  onDrawn?: (dt: number) => void;
  localCar: (() => CarPose | null) | null = null;
  private carOf = (id: number): CarPose | null => (id === this.selfId ? (this.localCar?.() ?? null) : (this.map.get(id)?.car ?? null));

  constructor(
    scene: THREE.Scene,
    private world: World,
  ) {
    this.root.name = "remote-players";
    this.root.add(this.batch.group);
    this.batch.groundAt = (x, z) => this.world.heightAt(x, z);
    scene.add(this.root);
  }

  set flightAt(at: FlightAt | null) {
    this.batch.flightAt = at;
  }

  add(id: number, nick: string, look: WireLook): RemotePlayer {
    this.remove(id);
    const r = new RemotePlayer(id, nick, look);
    this.map.set(id, r);
    this.list.push(r);
    this.root.add(r.group);
    return r;
  }

  remove(id: number): void {
    const r = this.map.get(id);
    if (!r) return;
    r.dispose();
    this.seats.forget(id);
    this.map.delete(id);
    this.list.splice(this.list.indexOf(r), 1);
  }

  clear(): void {
    for (const id of [...this.map.keys()]) this.remove(id);
    this.offset = null;
  }

  clock(serverMs: number, fresh = false): void {
    // a sleep shows in at least the device clock, and what waited meanwhile is read late
    const since = performance.now() - this.caughtUpAt;
    const awake = since < CAUGHT_UP_MS && Math.abs(Date.now() - this.caughtUpWall - since) < CLOCKS_AGREE_MS;
    this.wall.heard(serverMs, Date.now(), fresh || awake);
    const off = performance.now() - serverMs;
    if (this.offset === null || off < this.offset) this.offset = off;
    else this.offset += (off - this.offset) * 0.01;
  }

  /** The server has just answered this page, so nothing it sent earlier is still waiting to be read. */
  caughtUp(): void {
    this.caughtUpAt = performance.now();
    this.caughtUpWall = Date.now();
  }

  clockKnown(): boolean {
    return this.offset !== null;
  }

  serverDate(): number {
    return this.wall.at(Date.now());
  }

  serverNow(): number {
    return performance.now() - (this.offset ?? 0);
  }

  ingest(serverMs: number, list: unknown[][], selfId: number): void {
    this.clock(serverMs);
    this.selfId = selfId;
    for (const e of list) {
      const id = e[0] as number;
      const r = id === selfId ? null : this.map.get(id);
      if (r === undefined) continue;
      const at = serverMs - (e[1] as number);
      const state = e.slice(2) as WireState;
      this.seats.hear(id, selfId, at, state);
      r?.hear(sampleFrom(at, state), this.serverNow());
    }
  }

  update(dt: number, time: number, camera: THREE.Camera, hour: number, hideAll: boolean): void {
    camera.getWorldPosition(this.camPos);
    this.frustum.setFromProjectionMatrix(this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const h = ((hour % 24) + 24) % 24;
    const dark = Math.min(1, Math.max(0, Math.abs(h - 12) / 2.5 - 0.3));
    this.batch.glow.value = 0.08 + 0.25 * dark;
    const now = this.serverNow();
    this.batch.cam.copy(this.camPos);
    this.batch.liteR2 = LOD.full ** 2;
    this.batch.begin();
    FRAME.nameScale = Math.min(1, 1 / (camera.projectionMatrix.elements[5] * Math.tan((prefs.fov * Math.PI) / 360)));
    this.lift.begin(dt);
    this.placeMe?.(this.lift, this.selfId, dt);
    const riders: RemotePlayer[] = [];
    for (const r of this.map.values()) {
      const last = r.samples[r.samples.length - 1];
      if (last?.mode === "ride" || (last && remoteAboard.rides?.(last.vcol))) riders.push(r);
      else r.update(r.renderTime(now, dt), dt, time, this.world, this.camPos, this.batch, hideAll, this.frustum, this.lift);
    }
    for (const r of riders) r.update(r.renderTime(now, dt), dt, time, this.world, this.camPos, this.batch, hideAll, this.frustum, this.lift, this.carOf);
    this.batch.end();
    let named = 0;
    for (const r of this.list)
      if (r.boxName(camera.matrixWorldInverse, camera.projectionMatrix, this.camPos.distanceTo(r.head))) this.names[named++] = r.nameBox;
    thinNames(this.names, named);
    for (const r of this.list) r.fadeName(dt);
    this.onDrawn?.(dt);
  }
}
