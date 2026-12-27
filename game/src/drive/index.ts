import { nightNow } from "../render/weather";
import * as THREE from "three";
import { vehicleBankRide } from "../sim/snowBank";
import type { World } from "../types";
import type { NpcSystem } from "../npc";
import type { ActionKind } from "../player/actionKind";
import { theftIsMeant } from "../player/actions";
import type { Avatar } from "../player/avatar";
import type { CameraRig } from "../player/cameraRig";
import { OffEaves } from "../player/offEaves";
import { swayRoom } from "../player/swayRoom";
import { hourOfDay, type Command, type SimState } from "../sim";
import type { RideState, VehicleKind, VehicleState } from "../sim/driveTypes";
import {
  CHASE_AFTER_S,
  CHASE_MS,
  currentVehicle,
  driveOf,
  licenceBanned,
  notYetStolen,
  propSnow,
  registerImpact,
  skiLabel,
  VEHICLE_SPECS,
  visibilityLoss,
} from "../sim/vehicle";
import { NO_OFFERS, type Net, type RideOffer } from "../net";
import { remoteCarModel, remoteDoors, type CarPose } from "../net/remotes";
import { NearList } from "./nearList";
import { PROP_KIND } from "./propKinds";
import { followRide, SEAT_WAIT_S, SeatPatience } from "../net/resume";
import { drawnWhole, RemoteCars, viewZoom } from "./remoteCars";
import { quality } from "../render/quality";
import { propsRegistry, type Takeable } from "../world/props";
import { calmMotion, swayOn } from "../comfort/motion";
import { flashBeacons } from "./beacons";
import { horn, siren, stealSound } from "./audio";
import { wantedOf } from "../sim/wanted";
import { Cockpit, cabinOf } from "./cockpit";
import { chaseHeight, chaseLook, ChaseBoom, chaseTight, keepOutside, NEAR_LOOK_H } from "./chaseCamera";
import { drivingFov, rollsOver } from "./fov";
import { DriveHud } from "./hud";
import { disposeModel, fitModelDetail, makeVehicleModel, setModelLights, setModelSnow, syncWheels, type VehicleModel } from "./models";
import { CarPuffs } from "./puffs";
import { type Runner, Runners } from "./runner";
import { vehicleLighting } from "./vehicleLook";
import { groundShade } from "./groundShade";
import { kindToTake, npcBodies, npcCars, npcCarsToTake, NPC_REFUSALS, removeNpcCar, setNpcSolids, type NpcCar } from "./npcBridge";
import { applyDamageLook, looksSound } from "./crash";
import { vehicleAir } from "../fx/vehicleAir";
import { stepMotion } from "./bodyMotion";
import { applySink } from "./sink";
import { Roost } from "../fx/roost";
import { carTraits } from "../sim/snowCar";
import { lakeAt } from "../sim/iceField";
import { DRIVER_PLACE } from "../player/ridePose";
import { ClimbIn, onRight } from "../player/climbIn";
import { CharacterBatch } from "../npc/rig";
import { drawTaxiDriver } from "../npc/taxiDriver";
import { copySeated, newSeated, type Seated, seatFigure, seatUpOf } from "../player/vehicleSeat";
import { carAt, doorsOf } from "./carSeat";
import { freeRideSeat, keepSeat } from "./rideSeats";
import { untouched } from "./untouched";
import { climbBusy } from "../sim/climb";
import { dist2 } from "../sim/dist";
import { TOUCH } from "../ui/device";
import { prefs } from "../ui/prefs";
import { escapeHtml as esc } from "../ui/escapeHtml";

export interface DriveDeps {
  scene: THREE.Scene;
  world: World;
  npcs: NpcSystem;
  hudRoot: HTMLElement;
  camera: THREE.PerspectiveCamera;
  rig: CameraRig;
  avatar: Avatar;
}

type Target =
  | { t: "exit" }
  | { t: "taxi"; fee: number }
  | { t: "own"; v: VehicleState }
  | { t: "prop"; p: Takeable; kind: VehicleKind }
  | { t: "npc"; c: NpcCar; kind: VehicleKind | null }
  | { t: "steal"; p: Takeable }
  | { t: "return"; p: Takeable }
  | { t: "skisOff"; label: string }
  | { t: "ride"; o: RideOffer; seat: number };

const PROP_DIMS: Record<string, [number, number]> = {
  mound: [4.6, 2.0],
  car: [4.4, 1.8],
  van: [4.8, 1.8],
  pickup: [5.2, 1.9],
  snowmobile: [2.9, 1.1],
  kicksled: [2.0, 0.6],
};
const DRIVER_SHOUTS = [
  "HEI! Se on mun auto!",
  "PERKELE! My car!",
  "Mun mummon auto! (My grandma's car!)",
  "Fine, take it. It's leased anyway.",
  "At least bring it back with fuel!",
  "Okei… I'll take the bus I guess.",
  "Hullu turisti! (Crazy tourist!)",
];
const SLED_RIDER_SHOUTS = [
  "HEI! Mun moottorikelkka! (My snowmobile!)",
  "The deposit is in MY name!",
  "Perkele! I was going to the ice-fishing hole!",
  "You don't even have a helmet!",
  "Fine. I'll ski. Like an animal.",
];
const STEP_OUT = 4;
const RIDE_STEP_OUT = 4.2;
const STUCK_S = 2;
const SLED_THROWN_SHOUTS = [
  "*face-first into the powder* …PERKELE!",
  "Mmmf! (There's snow in my everything!)",
  "I'm calling the poliisi! As soon as I find my phone!",
];
const TAXI_DRIVER_SHOUTS = ["My TAXI?! Who drives the drunk people home now?!", "Taksi on varattu! (The taxi is taken!)", "Meter's still running, you know!"];
const DODGE_LINES = ["Hullu!", "Whoa!", "Varo! (Watch out!)", "Perkele!", "*dives into snowbank*", "Get off the pavement!"];
/** rad/s: how a car tips to the driver's side as somebody gets in */
const CLIMB_IN_ROCK = 0.35;
const CLIMB_ROOM_M = 0.25;
/** metres: a car drawn this close to where one was is that car */
const SAME_CAR_M = 1.5;
const TILTED = new THREE.Euler();
const V3 = new THREE.Vector3();
const V3b = new THREE.Vector3();
const E = new THREE.Euler();

function sledOnSkis(t: Target): boolean {
  return t.t === "own" ? t.v.kind === "snowmobile" : t.t === "prop" || t.t === "npc" ? t.kind === "snowmobile" : false;
}

function boxDist(px: number, pz: number, x: number, z: number, yaw: number, len: number, wid: number): number {
  const dx = px - x,
    dz = pz - z;
  const lf = dx * -Math.sin(yaw) + dz * -Math.cos(yaw);
  const lr = dx * Math.cos(yaw) - dz * Math.sin(yaw);
  const ox = Math.max(0, Math.abs(lf) - len / 2),
    oz = Math.max(0, Math.abs(lr) - wid / 2);
  return Math.hypot(ox, oz);
}

interface Fleer {
  r: Runner;
  x: number;
  z: number;
  dx: number;
  dz: number;
  t: number;
}
interface Taking {
  c: NpcCar;
  kind: VehicleKind;
  firstId: number;
  commands: readonly Command[];
  queued: Command;
}
type DriveState = ReturnType<typeof driveOf>;
type Vehicle = NonNullable<ReturnType<typeof currentVehicle>>;
type Player = SimState["player"];

/** metres from a car's middle: clear of whoever takes the seat, and of the door */
const PULLED_OUT = { side: 1.8, beside: 0.9, back: 1.3 };
const dirtOn = (v: VehicleState): number => Math.max(v.snow ?? 0, v.screen ?? 0, VEHICLE_SPECS[v.kind].enclosed ? (v.frost ?? 0) : 0);

export class DriveSystem {
  readonly group = new THREE.Group();
  readonly remoteCars: RemoteCars;
  private hud: DriveHud;
  private models = new Map<number, VehicleModel>();
  private police: VehicleModel | null = null;
  private taxi: VehicleModel | null = null;
  private readonly cab = newSeated();
  /** Behind the driver, on the side the player gets in or out. */
  cabSeat = 2;
  private cabby: CharacterBatch | null = null;
  private cabbyT = 0;
  private readonly runners: Runners;
  private chaser: Runner | null = null;
  private chaserKey = -1;
  private chaserShoutT = 0;
  private fleers: Fleer[] = [];
  private taking: Taking | null = null;
  private readonly puffs: CarPuffs;
  private roost: Roost;
  private hidden = new Set<number>();
  private hiddenNext = new Set<number>();
  /** Loose cars far away that nobody has moved: the village's own, plainer mesh shows them. */
  private readonly asParked = new Set<number>();
  private liveIds = new Set<number>();
  readonly netTaken = new Set<number>();
  /** parked cars that the room says stand away from their own place, and that my game has not put up yet */
  readonly heardAway = new Set<number>();
  private hood = false;
  private rockedBy = -1;
  /** The camera is at the driver's own eyes. */
  private atWheel = false;
  private cockpit: Cockpit | null = null;
  private cockpitIn: THREE.Object3D | null = null;
  private tumbling = false;
  private readonly eye = new THREE.Vector3();
  private eyeSet = false;
  private wasDriving = false;
  turnLag = 0;
  private camYaw = 0;
  private camPitch = 0.18;
  private orbit = 0;
  private zoom = 1;
  private idle = 0;
  private camPos = new THREE.Vector3();
  private camInit = false;
  private boom = new ChaseBoom();
  private readonly offEaves = new OffEaves();
  private sirenT = 0;
  private readonly nearCars: NpcCar[] = [];
  private readonly blockCars: NpcCar[] = [];
  private bubbleT = 0;
  private dodgeT = 0;
  private time = 0;
  private lastTarget: Target | null = null;
  private lastTargetT = -1;
  private brush: THREE.Group | null = null;
  peopleHandled = false;
  trafficHandled = false;
  shake = 0;
  private net: Net | null = null;
  private cmds: Command[] | null = null;
  private rideCam: VehicleModel | null = null;
  private rideCamKind = "";
  private rideLostT = 0;
  private rideOutSent = false;
  private readonly patience = new SeatPatience();
  private ownPose: CarPose | null = null;
  private readonly climbIn = new ClimbIn();
  /** Where the player last stood on their feet, and the car and seat they last sat in. */
  private readonly stood = { x: Number.NaN, y: 0, z: 0, yaw: 0 };
  private readonly rode = { car: newSeated(), seat: 0 };
  private hasRode = false;
  private leftCab = false;
  private wasAboard = false;
  private rider: { av: THREE.Object3D; r: RideState; pyaw: number } | null = null;

  constructor(private d: DriveDeps) {
    this.group.name = "drive";
    d.scene.add(this.group);
    this.runners = new Runners(d.npcs);
    this.hud = new DriveHud(d.hudRoot);
    this.roost = new Roost(this.group);
    this.remoteCars = new RemoteCars(
      this.group,
      (m, x, z, yaw, kind, steer, speed, dt) => this.place(m, x, z, yaw, kind, steer, speed, dt),
      (x, z) => !d.world.isOnRoad(x, z) && !d.world.pisteAt(x, z),
    );
    this.puffs = new CarPuffs(this.group);
  }

  queueDrive(cmd: Extract<Command, { type: "drive" }>["cmd"]): void {
    this.cmds?.push({ type: "drive", cmd });
  }

  connectNet(net: Net, commands: Command[]): void {
    this.net = net;
    this.cmds = commands;
    net.setLocalCar(() => this.ownPose);
    net.afterRemotes = () => this.seatRider();
    remoteCarModel.fn = (id, kind, color, x, z, yaw, speed, flags, dt, dist, frustum) =>
      this.remoteCars.draw(id, kind, color, x, z, yaw, speed, flags, dt, dist, frustum);
    remoteCarModel.drop = (id) => this.remoteCars.drop(id);
    remoteCarModel.leave = (id) => this.remoteCars.leave(id);
    remoteDoors.swing = (c, door, open) => this.swingDoor(c, door, open);
  }

  private readonly nearTakeables = new NearList<Takeable>(6);
  private takeables(): readonly Takeable[] {
    return propsRegistry.current?.takeables() ?? [];
  }

  private isTaken(d: DriveState, id: number): boolean {
    return d.taken.includes(id) || this.netTaken.has(id) || this.heardAway.has(id);
  }

  private findTarget(s: SimState): Target | null {
    if (this.lastTargetT === this.time) return this.lastTarget;
    this.lastTargetT = this.time;
    this.lastTarget = this.computeTarget(s);
    return this.lastTarget;
  }

  private computeTarget(s: SimState): Target | null {
    if (climbBusy(s)) return null;
    const p = s.player;
    const d = driveOf(s);
    if (p.mode === "drive") return d.current >= 0 ? { t: "exit" } : null;
    if ((p.mode !== "walk" && p.mode !== "ski") || wantedOf(s).bust) return null;
    const t = d.taxi;
    if (t && t.phase === "waiting" && dist2(t.x - p.x, t.z - p.z) < 8) return { t: "taxi", fee: t.fee };
    let bestRack: Takeable | null = null;
    let br = 1.4;
    let bestVeh: Target | null = null;
    let bv = 1.7;
    for (const it of this.nearTakeables.about(this.takeables(), p.x, p.z)) {
      if (Math.abs(it.x - p.x) > 6 || Math.abs(it.z - p.z) > 6) continue;
      if (it.kind === "skis" || it.kind === "board") {
        const dist = dist2(it.x - p.x, it.z - p.z);
        if (dist < br && (d.skis || !this.isTaken(d, it.id))) {
          br = dist;
          bestRack = it;
        }
        continue;
      }
      if (this.isTaken(d, it.id)) continue;
      const kind = PROP_KIND[it.kind];
      if (!kind) continue;
      const [len, wid] = PROP_DIMS[it.kind];
      const dist = boxDist(p.x, p.z, it.x, it.z, it.yaw + Math.PI, len, wid);
      if (dist < bv) {
        bv = dist;
        bestVeh = { t: "prop", p: it, kind };
      }
    }
    for (const v of d.vehicles) {
      const sp = VEHICLE_SPECS[v.kind];
      const dist = boxDist(p.x, p.z, v.x, v.z, v.yaw, sp.len, sp.wid);
      if (dist < bv + 0.3) {
        bv = dist - 0.3;
        bestVeh = { t: "own", v };
      }
    }
    for (const c of npcCarsToTake(this.d.npcs, this.nearCars)) {
      if (Math.abs(c.v) > 2.2) continue;
      const dist = dist2(c.x - p.x, c.z - p.z) - c.r;
      if (dist < bv + 0.6) {
        bv = dist;
        bestVeh = { t: "npc", c, kind: kindToTake(this.d.npcs, c) };
      }
    }
    let bestRide: Target | null = null;
    let brd = 1.8;
    for (const o of this.net?.rideOffers(p.x, p.z, 10) ?? NO_OFFERS) {
      const sp = VEHICLE_SPECS[o.car.kind];
      const dist = boxDist(p.x, p.z, o.car.x, o.car.z, o.car.yaw, sp.len, sp.wid);
      if (dist >= brd) continue;
      brd = dist;
      bestRide = { t: "ride", o, seat: freeRideSeat(o.car.kind, o.used) };
    }
    const ghostProp = bestRide?.t === "ride" && bestVeh?.t === "prop" && Math.hypot(bestVeh.p.x - bestRide.o.car.x, bestVeh.p.z - bestRide.o.car.z) < 4;
    if (bestRide && (!bestVeh || ghostProp || brd < bv + 0.3)) {
      const door = this.d.world.venueNear(p.x, p.z, 2.5);
      if (!door || Math.hypot(door.door[0] - p.x, door.door[1] - p.z) > brd) return bestRide;
    }
    if (bestRack) {
      const door = this.d.world.venueNear(p.x, p.z, 2.5);
      if (door) {
        const dd = Math.hypot(door.door[0] - p.x, door.door[1] - p.z);
        const fx = -Math.sin(p.yaw),
          fz = -Math.cos(p.yaw);
        const facing = ((bestRack.x - p.x) * fx + (bestRack.z - p.z) * fz) / (br || 1);
        if (br >= dd || facing < 0.3) bestRack = null;
      }
    }
    if (bestRack && (!bestVeh || br < bv + 0.5)) {
      if (d.skis) return { t: "return", p: bestRack };
      if (!s.stats.hasSkis) return { t: "steal", p: bestRack };
    }
    if (bestVeh) {
      if (p.mode === "ski" && !sledOnSkis(bestVeh)) {
        const label = bestVeh.t === "own" ? bestVeh.v.name : bestVeh.t === "prop" ? VEHICLE_SPECS[bestVeh.kind].name : "vehicle";
        return { t: "skisOff", label };
      }
      return bestVeh;
    }
    return null;
  }

  prompt(s: SimState): string | null {
    const e = this.eLabel(s),
      b = this.brushLabel(s),
      i = this.info(s);
    const parts = [e ? `<b>E</b> ${e}` : "", b ? `<b>Hold E</b> ${b}` : "", i?.text ?? ""].filter(Boolean);
    return parts.length ? parts.join(" · ") : e === null && !i ? null : "";
  }

  eLabel(s: SimState): string | null {
    if (s.blackout) return null;
    const d = driveOf(s);
    const p = s.player;
    if (p.mode === "drive") {
      if (d.ride && d.current < 0) return Math.abs(d.ride.speed) < RIDE_STEP_OUT ? "Get out" : `Jump out (${Math.round(Math.abs(d.ride.speed) * 3.6)} km/h!)`;
      const v = d.current >= 0 ? currentVehicle(s) : null;
      if (!v) return null;
      if (v.flip?.rest) return "Crawl out";
      if (v.stuckT > STUCK_S) return "Abandon the vehicle";
      return Math.abs(v.speed) < STEP_OUT ? "Get out" : `Bail out (${Math.round(Math.abs(v.speed) * 3.6)} km/h!)`;
    }
    const t = this.findTarget(s);
    if (!t) return null;
    switch (t.t) {
      case "taxi":
        return `Get in the taxi (€${t.fee})`;
      case "own": {
        if (t.v.buried) return "";
        if (t.v.flip) return "";
        if (t.v.kind === "kicksled") return "Take the kick sled (potkukelkka)";
        if (notYetStolen(t.v)) return stealLabel(s, t.v.kind, dirtOn(t.v), t.v.damage >= 100);
        if (dirtOn(t.v) > 0.15) return `Get ${t.v.kind === "snowmobile" ? "on" : "in"} the ${esc(t.v.name)} anyway`;
        return `Drive the ${esc(t.v.name)}${t.v.damage >= 100 ? " (wrecked)" : ""}`;
      }
      case "prop": {
        if (t.p.kind === "mound") return "";
        if (t.kind === "kicksled") return "Borrow the kick sled (potkukelkka)";
        return stealLabel(s, t.kind, propSnow(t.p.id, t.p.kind));
      }
      case "npc":
        if (!t.kind) return null;
        if (t.kind === "police") return "Steal the poliisi van";
        return `Hijack the ${t.kind === "taxi" ? "taxi" : t.kind === "snowmobile" ? "snowmobile" : t.kind === "snowcat" ? "piste groomer" : "car"} (rude!)`;
      case "steal": {
        const m = skiLabel(t.p.id, t.p.kind === "board");
        return `Steal ${t.p.kind === "board" ? "the snowboard" : "the skis"} (${esc(m.label)})`;
      }
      case "return":
        return `Return the stolen ${esc(driveOf(s).skis?.label ?? "skis")} (karma)`;
      case "skisOff":
        return TOUCH ? `Skis off (then again: ${esc(t.label)})` : `Skis off (then <b>E</b> again for the ${esc(t.label)})`;
      case "ride": {
        const what = rideName(t.o.car.kind);
        if (!t.seat) return `${esc(t.o.nick)}'s ${what} is full`;
        if (Math.abs(t.o.car.speed) > 3) return `${esc(t.o.nick)}'s ${what} is moving`;
        return `Hop in with ${esc(t.o.nick)}${t.o.car.kind === "kicksled" ? " (sit on the kick sled)" : t.o.car.kind === "snowmobile" ? " (ride on the back)" : ""}`;
      }
      case "exit":
        return null;
    }
  }

  targetAt(s: SimState): { x: number; z: number; r: number } | null {
    const p = s.player;
    if (p.mode !== "walk" && p.mode !== "ski") return null;
    const t = this.findTarget(s);
    const box = (x: number, z: number, yaw: number, len: number, wid: number) => ({
      x,
      z,
      r: Math.max(0, Math.hypot(x - p.x, z - p.z) - boxDist(p.x, p.z, x, z, yaw, len, wid)),
    });
    switch (t?.t) {
      case "taxi": {
        const x = driveOf(s).taxi;
        return x ? { x: x.x, z: x.z, r: 1 } : null;
      }
      case "own": {
        const sp = VEHICLE_SPECS[t.v.kind];
        return box(t.v.x, t.v.z, t.v.yaw, sp.len, sp.wid);
      }
      case "prop": {
        const dims = PROP_DIMS[t.p.kind];
        return dims ? box(t.p.x, t.p.z, t.p.yaw + Math.PI, dims[0], dims[1]) : { x: t.p.x, z: t.p.z, r: 0 };
      }
      case "npc":
        return { x: t.c.x, z: t.c.z, r: t.c.r };
      case "ride": {
        const sp = VEHICLE_SPECS[t.o.car.kind];
        return box(t.o.car.x, t.o.car.z, t.o.car.yaw, sp.len, sp.wid);
      }
      case "steal":
      case "return":
        return { x: t.p.x, z: t.p.z, r: 0 };
      default:
        return null;
    }
  }

  eKind(s: SimState): ActionKind | null {
    if (s.blackout) return null;
    if (s.player.mode === "drive") {
      const { ride, current } = driveOf(s);
      if (ride && current < 0) return Math.abs(ride.speed) < RIDE_STEP_OUT ? "leave" : "bail";
      const v = current >= 0 ? currentVehicle(s) : null;
      if (!v || v.flip?.rest) return null;
      if (v.stuckT > STUCK_S) return "danger";
      return Math.abs(v.speed) < STEP_OUT ? "leave" : "bail";
    }
    const t = this.findTarget(s);
    if (t?.t === "taxi") return "taxi";
    if (t?.t === "skisOff") return "skisOff";
    if (t?.t === "own") {
      const theirs = notYetStolen(t.v);
      if (t.v.buried || t.v.flip) return theirs ? "unearth" : null;
      if (theirs) return "theft";
      return t.v.kind !== "kicksled" && dirtOn(t.v) > 0.15 ? "danger" : null;
    }
    if (t?.t === "prop") return t.p.kind === "mound" ? "unearth" : t.kind === "kicksled" ? null : "theft";
    return t?.t === "steal" || (t?.t === "npc" && t.kind) ? "theft" : null;
  }

  brushLabel(s: SimState): string | null {
    const p = s.player;
    if (s.blackout || (p.mode !== "walk" && p.mode !== "ski")) return null;
    const t = this.findTarget(s);
    if (t?.t === "own") {
      if (t.v.flip?.rest)
        return `Push the ${esc(t.v.name)} back onto its wheels${(driveOf(s).pushHelpers ?? 0) > 0 ? ` (${driveOf(s).pushHelpers} helping)` : ""}`;
      if (t.v.buried) return `Dig out ${esc(t.v.name)}`;
      return t.v.kind !== "kicksled" && dirtOn(t.v) > 0.15 ? "Brush off the snow" : null;
    }
    if (t?.t === "prop") {
      if (t.p.kind === "mound") return "Dig out the snowed-in car";
      return propSnow(t.p.id, t.p.kind) > 0.15 && t.kind !== "kicksled" ? "Brush off the snow" : null;
    }
    return null;
  }

  longBrush(s: SimState): boolean {
    const t = this.findTarget(s);
    return !(t?.t === "own" && t.v.flip?.rest) && this.brushLabel(s) !== null;
  }

  usesB(s: SimState): boolean {
    const m = s.player.mode;
    return (m === "walk" || m === "ski") && !!this.findTarget(s);
  }

  startBrush(s: SimState, commands: Command[]): void {
    const t = this.findTarget(s);
    if ((t?.t === "prop" || (t?.t === "own" && notYetStolen(t.v))) && this.brushLabel(s) !== null) theftIsMeant();
    if (t?.t === "prop")
      commands.push({
        type: "drive",
        cmd: { a: "claimProp", propId: t.p.id, kind: t.kind, x: t.p.x, z: t.p.z, yaw: t.p.yaw + Math.PI, color: t.p.color, mound: t.p.kind === "mound" },
      });
  }

  driving(s: SimState): VehicleState | null {
    const d = driveOf(s);
    return s.player.mode === "drive" && d.current >= 0 ? (currentVehicle(s) ?? null) : null;
  }

  hornNow(s: SimState): void {
    const v = this.driving(s);
    if (v) this.honk(v);
  }

  info(s: SimState): { text: string; only?: boolean; standing?: boolean } | null {
    const d = driveOf(s);
    const p = s.player;
    if (p.mode !== "drive" || s.blackout) return null;
    if (d.ride && d.current < 0) return { text: `Riding with ${esc(d.ride.nick)}`, standing: true };
    const v = d.current >= 0 ? currentVehicle(s) : null;
    if (!v) return { text: "" };
    if (d.police && d.police.phase === "chase") return { text: "<b>POLIISI!</b> Pull over: stop the vehicle (<b>S</b>)", only: true };
    if (v.flip) return { text: "" };
    if (v.stuckT > 2) return { text: "Stuck! <b>S</b> reverse" };
    return { text: "" };
  }

  onKey(code: string, s: SimState, commands: Command[]): boolean {
    const p = s.player;
    if (p.mode === "drive") {
      const v = currentVehicle(s);
      if (code === "KeyV") {
        this.hood = !this.hood;
        return true;
      }
      if (code === "KeyR" && v) {
        this.honk(v);
        return true;
      }
      if (code === "KeyE") return this.eRun(s, commands);
      return code === "KeyC" || code === "KeyF" || code === "KeyG" || code === "KeyQ";
    }
    if (code === "KeyB" && (p.mode === "walk" || p.mode === "ski")) {
      this.startBrush(s, commands);
      return true;
    }
    if (code === "KeyE") return this.eRun(s, commands);
    return false;
  }

  eRun(s: SimState, commands: Command[]): boolean {
    const p = s.player;
    const d = driveOf(s);
    const push = (cmd: Extract<Command, { type: "drive" }>["cmd"]) => commands.push({ type: "drive", cmd });
    if (p.mode === "drive") {
      if (d.current >= 0) push({ a: "exit" });
      else if (d.ride) push({ a: "hopOut" });
      else return false;
      return true;
    }
    if (p.mode !== "walk" && p.mode !== "ski") return false;
    const t = this.findTarget(s);
    if (!t) return false;
    switch (t.t) {
      case "taxi":
        push({ a: "boardTaxi" });
        return true;
      case "own":
        push({ a: "enterOwn", id: t.v.id });
        return true;
      case "prop":
        if (t.p.kind === "mound") {
          push({ a: "claimProp", propId: t.p.id, kind: t.kind, x: t.p.x, z: t.p.z, yaw: t.p.yaw + Math.PI, color: t.p.color, mound: true });
          return true;
        }
        push({ a: "enterProp", propId: t.p.id, kind: t.kind, x: t.p.x, z: t.p.z, yaw: t.p.yaw + Math.PI, color: t.p.color });
        return true;
      case "npc": {
        if (!t.kind) {
          const line = NPC_REFUSALS[t.c.type];
          if (line) this.d.npcs.say(line, t.c.x, t.c.y + 2.6, t.c.z);
          return true;
        }
        if (p.mode !== "walk" && !(p.mode === "ski" && t.kind === "snowmobile")) return true;
        const color = t.kind === "taxi" ? "#" + (t.c.color?.getHexString() ?? "111214") : "#" + (t.c.color?.getHexString() ?? "c9ccd1");
        push({ a: "enterNpc", kind: t.kind, x: t.c.x, z: t.c.z, yaw: t.c.yaw, color });
        this.taking = { c: t.c, kind: t.kind, firstId: d.nextId, commands, queued: commands[commands.length - 1] };
        return true;
      }
      case "steal":
        push({ a: "stealSkis", itemId: t.p.id, board: t.p.kind === "board", x: t.p.x, z: t.p.z });
        stealSound();
        return true;
      case "return":
        push({ a: "returnSkis", x: t.p.x, z: t.p.z });
        return true;
      case "skisOff":
        commands.push({ type: "toggleSkis" });
        return true;
      case "ride": {
        const c = t.o.car;
        if (t.seat && Math.abs(c.speed) <= 3)
          push({ a: "hopIn", driver: t.o.id, nick: t.o.nick, kind: c.kind, seat: t.seat, x: c.x, y: c.y, z: c.z, yaw: c.yaw });
        return true;
      }
      default:
        return false;
    }
  }

  private finishTaking(d: DriveState): void {
    const t = this.taking;
    if (!t || t.commands.includes(t.queued)) return;
    this.taking = null;
    let entered = false;
    for (const v of d.vehicles) if (v.id >= t.firstId && v.kind === t.kind && v.entered) entered = true;
    if (!entered) return;
    if (t.kind === "police") return this.d.npcs.police.steal(t.c);
    removeNpcCar(t.c);
    if (t.kind === "snowmobile") {
      if (t.c.look) this.evictRider(t.c, undefined, onRight(t.c, this.stood) ? -1 : 1);
    } else this.evictDriver(t.c, t.kind === "taxi" ? TAXI_DRIVER_SHOUTS : DRIVER_SHOUTS, VEHICLE_SPECS[t.kind].wid / 2 + PULLED_OUT.beside);
  }

  private evictDriver(c: NpcCar, lines: string[], out: number = PULLED_OUT.side): void {
    const r = this.runners.add(c.look ?? undefined);
    const rx = Math.cos(c.yaw),
      rz = -Math.sin(c.yaw);
    const x = c.x - rx * out + Math.sin(c.yaw) * PULLED_OUT.back,
      z = c.z - rz * out + Math.cos(c.yaw) * PULLED_OUT.back;
    const a = Math.random() * 0.8 - 0.4;
    this.fleers.push({ r, x, z, dx: -rx * Math.cos(a) + rz * Math.sin(a), dz: -rz * Math.cos(a) - rx * Math.sin(a), t: 0 });
    this.d.npcs.say(lines[Math.floor(Math.random() * lines.length)], x, this.d.world.heightAt(x, z) + 2.1, z);
  }

  /** `side`: 1 throws them off to the right, -1 to the left. */
  private evictRider(c: NpcCar, thrown?: boolean, side = -1): void {
    const rolling = thrown ?? Math.abs(c.v) > 0.6;
    const before = this.fleers.length;
    this.evictDriver(c, rolling ? SLED_THROWN_SHOUTS : SLED_RIDER_SHOUTS);
    c.look = null;
    const f = this.fleers[before];
    if (!f) return;
    const rx = Math.cos(c.yaw),
      rz = -Math.sin(c.yaw);
    f.x = c.x + rx * side * (rolling ? 1.6 : 1.0);
    f.z = c.z + rz * side * (rolling ? 1.6 : 1.0);
    f.dx *= -side;
    f.dz *= -side;
    if (rolling) {
      f.t = -0.9;
      const y = this.d.world.heightAt(f.x, f.z);
      this.d.npcs.pow("FLUMPH!", f.x, y + 0.8, f.z, false);
    }
  }

  throwSledRider(c: NpcCar): void {
    if (c.type !== 3 || !c.look) return;
    this.evictRider(c, true);
  }

  readonly honkListeners: ((v: VehicleState) => void)[] = [];

  private honk(v: VehicleState): void {
    for (const l of this.honkListeners) l(v);
    horn(v.kind);
    const y = v.y + (v.kind === "snowcat" ? 4 : 2.2);
    this.d.npcs.say(v.kind === "kicksled" ? "*ring ring*" : v.kind === "snowcat" ? "BWAAAAMP" : "TÖÖÖT!", v.x, y, v.z);
    const fx = -Math.sin(v.yaw),
      fz = -Math.cos(v.yaw);
    let replied = false;
    for (const b of npcBodies(this.d.npcs)) {
      if (b.r > 1.2) continue;
      const dx = b.x - v.x,
        dz = b.z - v.z;
      const along = dx * fx + dz * fz;
      const side = dx * -fz + dz * fx;
      if (along < 0 || along > 16 || Math.abs(side) > 4) continue;
      const push = (Math.sign(side) || 1) * 1.6;
      b.x += -fz * push;
      b.z += fx * push;
      if (!replied && Math.random() < 0.5) {
        replied = true;
        this.d.npcs.say(DODGE_LINES[Math.floor(Math.random() * DODGE_LINES.length)], b.x, b.y + b.h + 0.3, b.z);
      }
    }
  }

  update(s: SimState, pos: THREE.Vector3, dt: number, time: number, paused: boolean, avatar: THREE.Object3D): void {
    this.time = time;
    const d = driveOf(s);
    this.finishTaking(d);
    const p = s.player;
    const h = ((hourOfDay(s) % 24) + 24) % 24;
    const dark = nightNow(h);
    vehicleLighting(dark);
    this.remoteCars.dark = dark;
    this.remoteCars.time = time;
    this.remoteCars.zoom = viewZoom(this.d.camera.fov, this.d.camera.zoom);
    this.remoteCars.sweep(dt, this.standsAt);
    setNpcSolids(this.d.npcs, d.vehicles);

    this.syncTakeables(d);

    this.updateRide(s, dt, paused);

    const cur = p.mode === "drive" ? currentVehicle(s) : null;
    this.updateVehicles(d, cur, pos, dt, time, paused, dark);
    this.updatePolice(d, p, dt, time, paused, dark);
    this.updateTaxi(d, p, pos, dt, dark);
    this.updateChaser(d, p, dt, paused);
    this.updateFleers(dt, paused);
    this.roost.update(paused ? 0 : dt);
    this.puffs.update(dt);
    this.placeAvatar(d, p, cur, pos, avatar);
    this.updateBrushing(d, p, pos, dt, time, paused, avatar);
    const vis = cur && VEHICLE_SPECS[cur.kind].enclosed ? cur : null;
    this.hud.setVisibility(!!cur, this.atWheel, cur?.screen ?? 0, vis ? (vis.frost ?? 0) : 0, time, driveOf(s).leanOut ?? 0, !!this.cockpit);

    if (!paused && cur) this.pushNpcs(s, cur, dt);
    this.hud.update(s);
  }

  private syncTakeables(d: DriveState): void {
    const props = propsRegistry.current;
    if (props) {
      const want = this.hiddenNext;
      want.clear();
      for (const id of d.taken) want.add(id);
      for (const id of this.netTaken) want.add(id);
      for (const id of this.heardAway) want.add(id);
      this.findUntouched(d, props.takeables());
      for (const id of want) props.setTakeableHidden(id, true, this.asParked.has(id));
      for (const id of this.hidden) if (!want.has(id)) props.setTakeableHidden(id, false);
      this.hiddenNext = this.hidden;
      this.hidden = want;
    }
  }

  private findUntouched(d: DriveState, homes: readonly Takeable[]): void {
    const { asParked, remoteCars } = this;
    const { x, z } = this.d.camera.position;
    const tier = quality.tier === "low" ? "medium" : quality.tier;
    for (const id of asParked) if (!d.taken.includes(id)) asParked.delete(id);
    for (const v of d.vehicles) {
      const far = v.propId >= 0 && drawnWhole(Math.hypot(v.x - x, v.z - z), asParked.has(v.propId), tier, remoteCars.zoom);
      if (far && untouched(v, d, homes[v.propId]) && !this.netTaken.has(v.propId) && !this.models.get(v.id)?.doors?.moving) asParked.add(v.propId);
      else asParked.delete(v.propId);
    }
  }

  get fromDriversEyes(): boolean {
    return this.atWheel;
  }

  /** Decides who is seen from inside this frame, before anybody is drawn. `cameraAway`: somebody else has the camera, such as a phone held out for a selfie. */
  chooseView(s: SimState, cameraAway: boolean): void {
    const v = s.player.mode === "drive" ? currentVehicle(s) : null;
    this.tumbling = rollsOver(v?.flip, this.tumbling);
    this.atWheel = this.hood && !!v && !this.tumbling && !cameraAway;
    if (!this.atWheel) this.eyeSet = false;
  }

  private furnish(m: VehicleModel, v: Vehicle, dark: number): void {
    if (!this.hood) return this.leaveCockpit();
    if (this.cockpitIn !== m.root) {
      this.leaveCockpit();
      this.cockpitIn = m.root;
      const cabin = cabinOf(m.shape, v.kind);
      if (cabin) {
        this.cockpit = new Cockpit(cabin, v.kind, this.hud.screen, m.paint);
        m.root.add(this.cockpit.group);
      }
    }
    if (!this.cockpit) return;
    this.cockpit.group.visible = this.atWheel;
    if (this.atWheel) this.cockpit.update(v.steer, v.speed, dark, Math.max(v.screen ?? 0, v.frost ?? 0) >= 0.03);
  }

  /** Follows the player through the door of a car. `feet` is where they are drawn when they are not in one. */
  climb(s: SimState, dt: number, feet: THREE.Vector3 | null): ClimbIn | null {
    const { climbIn: way, stood } = this;
    const d = driveOf(s);
    const p = s.player;
    const v = p.mode === "drive" ? currentVehicle(s) : null;
    const ride = p.mode === "drive" && !v ? d.ride : null;
    const cab = p.mode === "drive" && !v && !ride && d.taxi?.phase === "riding" && this.taxi ? this.cab : null;
    const aboard = !!v || !!ride || !!cab;
    const was = this.wasAboard;
    this.wasAboard = aboard;
    const { rode } = this;
    if (aboard) {
      const fresh = v ? (was ? this.ownPose : null) : ride && this.net?.rideCar(ride.driver);
      const car = cab ?? fresh ?? (v ? carAt(v.kind, v.color, v) : ride);
      this.hasRode = !!car;
      if (car) copySeated(car, rode.car);
      rode.seat = ride?.seat ?? 0;
      this.leftCab = !!cab;
    }
    if (aboard !== was || (ride && way.intoOther(rode.seat))) {
      if (this.leftCab) rode.seat = this.cabSeat = onRight(rode.car, aboard ? stood : p) ? 3 : 2;
      const seen = this.hasRode && !calmMotion() && !this.d.avatar.headless && !v?.flip && (aboard || p.mode === "walk");
      const blocked = (x: number, z: number) => this.d.world.collide(V3.set(x, p.y, z), CLIMB_ROOM_M);
      if (!seen || !way.start(rode.car, rode.car.doors, rode.seat, aboard ? stood : p, !aboard, blocked)) way.stop();
    }
    if (feet && !aboard) {
      stood.x = feet.x;
      stood.y = feet.y;
      stood.z = feet.z;
      stood.yaw = p.yaw + this.turnLag;
      if (p.mode !== "walk" && p.mode !== "ski") way.stop();
    }
    if (!way.active) return null;
    if (this.d.avatar.headless) way.stop();
    way.step(dt, rode.car, v?.speed ?? ride?.speed ?? 0, aboard ? null : stood);
    if (way.active) this.swingDoor(rode.car, way.door, way.open);
    return way;
  }

  private readonly standsAt = (x: number, z: number): boolean => {
    for (const { root } of this.models.values()) if (Math.hypot(root.position.x - x, root.position.z - z) < SAME_CAR_M) return true;
    return false;
  };

  private swingDoor(c: Seated, door: number, open: number): void {
    if (door < 0) return;
    let best: VehicleModel | null = null;
    let near = SAME_CAR_M;
    if (this.taxi && Math.hypot(this.cab.x - c.x, this.cab.z - c.z) < near) {
      this.taxi.doors?.swing(door, open);
      return;
    }
    for (const m of this.models.values()) {
      const dist = Math.hypot(m.root.position.x - c.x, m.root.position.z - c.z);
      if (dist >= near || !m.doors) continue;
      near = dist;
      best = m;
    }
    best = this.remoteCars.at(c.x, c.z, near) ?? best;
    best?.doors?.swing(door, open);
  }

  private leaveCockpit(): void {
    this.cockpitIn = null;
    this.cockpit?.dispose();
    this.cockpit = null;
  }

  private lookFromWheel(cam: THREE.PerspectiveCamera, m: VehicleModel, dt: number): void {
    const calm = calmMotion();
    this.d.avatar.root.updateMatrixWorld();
    m.root.updateMatrixWorld();
    m.root.worldToLocal(this.d.avatar.eyesAt(V3));
    if (this.eyeSet) this.eye.lerp(V3, 1 - Math.exp(-(calm ? EYE_RATE_CALM : EYE_RATE) * dt));
    else this.eye.copy(V3);
    this.eyeSet = true;
    m.root.localToWorld(cam.position.copy(this.eye));
    this.orbit = THREE.MathUtils.clamp(this.orbit, -NECK_TURN, NECK_TURN);
    const r = m.root.rotation;
    cam.quaternion.setFromEuler(LEAN.set(r.x, r.y, calm ? 0 : r.z, r.order));
    cam.rotateY(this.orbit);
    cam.rotateX(-(this.camPitch - LEVEL_PITCH) * EYE_PITCH - (this.cockpit ? 0 : SLED_GAZE));
    this.camInit = false;
  }

  private updateVehicles(d: DriveState, cur: Vehicle | null, pos: THREE.Vector3, dt: number, time: number, paused: boolean, dark: number): void {
    const w = this.d.world;
    for (const v of d.vehicles) {
      let m = this.models.get(v.id);
      if (!m) {
        m = makeVehicleModel(v.kind, v.color, v.propId);
        this.models.set(v.id, m);
        this.group.add(m.root);
      }
      m.root.visible = !this.asParked.has(v.propId);
      if (!m.root.visible) {
        m.root.position.set(v.x, v.y, v.z);
        continue;
      }
      const isCur = v === cur;
      if (isCur !== (this.rockedBy === v.id)) {
        m.motion.leanV += isCur ? CLIMB_IN_ROCK : -CLIMB_IN_ROCK;
        this.rockedBy = isCur ? v.id : -1;
      }
      if (isCur) this.furnish(m, v, dark);
      m.body.visible = !(isCur && this.atWheel && this.cockpit);
      this.place(
        m,
        isCur ? pos.x : v.x,
        isCur ? pos.z : v.z,
        isCur ? v.yaw + this.turnLag : v.yaw,
        v.kind,
        v.steer,
        isCur ? v.speed : 0,
        dt,
        isCur ? (v.wspin ?? 0) : 0,
        carTraits(v)?.drive ?? 2,
      );
      m.tail.color.setHex(v.braking && isCur ? 0xff1a10 : isCur ? 0xb01010 : 0x5a0a0a);
      if ((v.alarm ?? 0) > 0 && Math.floor(v.alarm! * 2.5) % 2 === 0) m.tail.color.setHex(0xff6a18);
      setModelLights(m, isCur, dark, isCur && this.atWheel);
      setModelSnow(m, v.snow ?? 0, v.screen ?? 0, !!v.buried);
      if (isCur && this.atWheel && m.screenSnow) m.screenSnow.visible = false;
      if (m.beam) {
        m.beam.visible = isCur && dark > 0.05;
        const loss = visibilityLoss(v);
        (m.beam.material as THREE.MeshBasicMaterial).opacity = 0.5 * dark * (1 - 0.75 * loss);
        m.beam.scale.set(1, 1, 1 - 0.55 * (v.snow ?? 0));
      }
      if (!paused && isCur && Math.abs(v.speed) > 11 && (v.snow ?? 0) > 0.05 && Math.random() < dt * 3 * Math.abs(v.speed) * (v.snow ?? 0)) {
        V3.set((Math.random() - 0.5) * 1.4, 1.6, 0.4 + Math.random() * 1.4);
        m.root.localToWorld(V3);
        this.puffs.blownOff(V3, v.vx, v.vz);
      }
      flashBeacons(m.blue, v.kind, isCur, time);
      if (v.damage >= 50 && !paused) this.smoke(m, v.damage, dt);
      fitModelDetail(m, looksSound(m, v));
      applyDamageLook(m, v, isCur ? pos.y : v.y, paused ? 0 : dt);
      m.doors?.update(m.body, m.paint);
      applySink(m, v, paused ? 0 : dt, (at, vx, vy, vz, life) => this.puffs.snow(at, vx, vy, vz, life));
      if (!v.flip && !v.air) this.shadeUnder(m, v.kind, v.sink ?? 0);
      const at = m.root.position;
      if (isCur && !v.flip && !v.air) vehicleAir.run(v.kind, at.x, at.y, at.z, v.yaw, v.speed, !w.isOnRoad(v.x, v.z), dt);
      if (!paused && isCur && !v.flip && !v.air && carTraits(v))
        this.roost.emit(v, dt, w, w.isOnRoad(v.x, v.z), !!w.features.lakes?.length && !!lakeAt(w.features, v.x, v.z));
    }
    if (this.models.size !== d.vehicles.length) {
      const live = this.liveIds;
      live.clear();
      for (const v of d.vehicles) live.add(v.id);
      for (const [id, m] of this.models)
        if (!live.has(id)) {
          disposeModel(m);
          this.models.delete(id);
        }
    }
  }

  private updatePolice(d: DriveState, p: Player, dt: number, time: number, paused: boolean, dark: number): void {
    const w = this.d.world;
    if (d.police) {
      if (!this.police) {
        this.police = makeVehicleModel("police", "#f4f6f8");
        this.group.add(this.police.root);
      }
      const c = d.police;
      fitModelDetail(this.police, true);
      this.place(this.police, c.x, c.z, c.yaw, "police", 0, c.speed, dt);
      this.shadeUnder(this.police, "police");
      vehicleAir.run("police", c.x, this.police.root.position.y, c.z, c.yaw, c.speed, false, dt);
      setModelLights(this.police, true, dark);
      flashBeacons(this.police.blue, "police", true, time);
      if (this.police.beam) {
        this.police.beam.visible = dark > 0.05;
        (this.police.beam.material as THREE.MeshBasicMaterial).opacity = 0.5 * dark;
      }
      if (c.phase === "chase" && !paused) {
        const dist = Math.hypot(c.x - p.x, c.z - p.z);
        this.sirenT -= dt;
        if (this.sirenT <= 0) {
          this.sirenT = 1.0;
          siren(Math.max(0, 1 - dist / 250));
        }
        this.bubbleT -= dt;
        if (this.bubbleT <= 0 && dist < 120) {
          this.bubbleT = 3.5;
          this.d.npcs.say(Math.random() < 0.5 ? "NII-NAU NII-NAU!" : "POLIISI! Pysähdy!", c.x, w.heightAt(c.x, c.z) + 3.2, c.z);
        }
      }
    } else if (this.police) {
      disposeModel(this.police);
      this.police = null;
    }
  }

  private updateTaxi(d: DriveState, p: Player, pos: THREE.Vector3, dt: number, dark: number): void {
    if (d.taxi) {
      if (!this.taxi) {
        this.taxi = makeVehicleModel("taxi", "#111214");
        setModelSnow(this.taxi, 0, 0, false);
        this.group.add(this.taxi.root);
      }
      const t = d.taxi;
      const riding = t.phase === "riding" && p.mode === "drive";
      this.place(this.taxi, riding ? pos.x : t.x, riding ? pos.z : t.z, riding ? t.yaw + this.turnLag : t.yaw, "taxi", 0, t.speed, dt);
      setModelLights(this.taxi, true, dark);
      this.shadeUnder(this.taxi, "taxi");
      const { x, y, z } = this.taxi.root.position;
      this.seatCabby(this.taxi, dt, dark);
      vehicleAir.run("taxi", x, y, z, t.yaw, t.speed, false, dt);
      if (this.taxi.beam) {
        this.taxi.beam.visible = dark > 0.05;
        (this.taxi.beam.material as THREE.MeshBasicMaterial).opacity = 0.5 * dark;
      }
    } else if (this.taxi) {
      disposeModel(this.taxi);
      this.taxi = null;
      if (this.cabby) this.cabby.group.visible = false;
    }
  }

  private seatCabby(m: VehicleModel, dt: number, dark: number): void {
    const { cab } = this;
    const { position, rotation } = m.root;
    const seatY = m.shape?.seatY;
    cab.kind = "taxi";
    cab.seatUp = seatY === undefined ? 0 : seatUpOf(seatY);
    cab.seatZ = seatY === undefined ? undefined : m.shape?.seatZ;
    cab.doors = m.shape?.doors;
    cab.x = position.x;
    cab.y = position.y + cab.seatUp;
    cab.z = position.z;
    cab.yaw = rotation.y;
    cab.pitch = rotation.x + m.motion.dive;
    cab.roll = rotation.z + m.motion.lean;
    fitModelDetail(m, true);
    m.doors?.update(m.body, m.paint);
    if (!this.cabby) {
      this.cabby = new CharacterBatch(1, "taxi-driver");
      this.group.add(this.cabby.group);
    }
    const { cabby } = this;
    this.cabbyT += dt;
    cabby.group.visible = true;
    cabby.glow.value = 0.1 + 0.25 * dark;
    cabby.begin();
    drawTaxiDriver(cabby, cab, this.cabbyT);
    cabby.end();
  }

  private updateChaser(d: DriveState, p: Player, dt: number, paused: boolean): void {
    const w = this.d.world;
    if (d.chaser) {
      const c = d.chaser;
      if (!this.chaser || this.chaserKey !== c.itemId) {
        if (this.chaser) this.runners.remove(this.chaser);
        this.chaser = this.runners.add();
        this.chaserKey = c.itemId;
        this.chaserShoutT = 4;
        this.d.npcs.say(c.shout, c.x, w.heightAt(c.x, c.z) + 2.1, c.z);
      }
      const waiting = c.t < CHASE_AFTER_S;
      this.chaser.x = c.x;
      this.chaser.y = w.heightAt(c.x, c.z);
      this.chaser.z = c.z;
      this.chaser.yaw = Math.atan2(-(p.x - c.x), -(p.z - c.z));
      this.chaser.speed = waiting ? 0 : CHASE_MS;
      this.chaser.armsUp = waiting;
      this.chaserShoutT -= dt;
      if (this.chaserShoutT <= 0 && !paused) {
        this.chaserShoutT = 4.5;
        const lines = ["SEIS! VARAS!", "Give them BACK!", "I know where your hotel is!", "Those are WAXED for tomorrow!", "Poliisi! Poliiisiii!"];
        this.d.npcs.say(lines[Math.floor(Math.random() * lines.length)], c.x, w.heightAt(c.x, c.z) + 2.1, c.z);
      }
    } else if (this.chaser) {
      this.runners.remove(this.chaser);
      this.chaser = null;
      this.chaserKey = -1;
    }
  }

  private updateFleers(dt: number, paused: boolean): void {
    const w = this.d.world;
    for (let i = this.fleers.length - 1; i >= 0; i--) {
      const f = this.fleers[i];
      if (!paused) f.t += dt;
      const sp = f.t < 0.6 ? 0 : 4.5;
      f.x += f.dx * sp * dt;
      f.z += f.dz * sp * dt;
      f.r.x = f.x;
      f.r.y = w.heightAt(f.x, f.z);
      f.r.z = f.z;
      f.r.yaw = Math.atan2(-f.dx, -f.dz);
      f.r.speed = sp;
      f.r.armsUp = f.t > 0.6 && f.t < 2.5;
      if (f.t > 9) {
        this.runners.remove(f.r);
        this.fleers.splice(i, 1);
      }
    }
  }

  private placeAvatar(d: DriveState, p: Player, cur: Vehicle | null, pos: THREE.Vector3, avatar: THREE.Object3D): void {
    const om = cur ? this.models.get(cur.id) : undefined;
    const seatY = om?.shape?.seatY;
    const seatUp = seatY !== undefined ? seatUpOf(seatY) : cur && VEHICLE_SPECS[cur.kind].enclosed ? -0.15 : 0;
    const inCab = this.atWheel && !!this.cockpit;
    this.ownPose =
      cur && om
        ? {
            x: om.root.position.x,
            y: om.root.position.y + seatUp,
            seatUp,
            z: om.root.position.z,
            yaw: cur.yaw + this.turnLag,
            pitch: om.root.rotation.x + (inCab ? 0 : om.motion.dive),
            roll: om.root.rotation.z + (inCab ? 0 : om.motion.lean),
            speed: cur.speed,
            kind: cur.kind,
            seatZ: om.shape?.seatZ,
            doors: doorsOf(cur.kind, om.shape, !!cur.flip),
          }
        : null;

    const way = this.climbIn;
    this.rider = null;
    if (p.mode === "drive" && d.ride && d.current < 0) {
      avatar.visible = true;
      avatar.rotation.y = d.ride.yaw - p.yaw;
      this.rider = { av: avatar, r: d.ride, pyaw: p.yaw };
      this.seatRider();
    } else if (p.mode === "drive") {
      if (cur && om && this.atWheel && this.cockpit) {
        const { seat } = this.cockpit.cabin;
        avatar.position.set(DRIVER_PLACE.x, seat.y - DRIVER_PLACE.under, seat.z - DRIVER_PLACE.ahead);
        om.root.updateMatrixWorld();
        om.root.localToWorld(avatar.position);
        avatar.quaternion.copy(om.root.quaternion);
        avatar.rotateY(-(p.yaw + this.turnLag));
        avatar.visible = true;
      } else {
        const cab = !cur && d.taxi?.phase === "riding" && this.taxi ? this.cab : null;
        if (cab) {
          avatar.visible = true;
          seatFigure(avatar, cab, this.cabSeat, p.yaw + this.turnLag);
          if (way.moving) this.placeClimbing(avatar, cab, p);
          return;
        }
        const hidden = !cur || (VEHICLE_SPECS[cur.kind].enclosed && ((seatY === undefined && !way.active) || !!cur.flip));
        if (hidden) avatar.visible = false;
        else if (this.ownPose) {
          if (seatY !== undefined || way.active) avatar.visible = true;
          seatFigure(avatar, this.ownPose, 0, p.yaw + this.turnLag);
        }
      }
    }
    if (way.moving && (cur || p.mode !== "drive")) this.placeClimbing(avatar, (cur && this.ownPose) || this.rode.car, p);
  }

  private placeClimbing(avatar: THREE.Object3D, c: Seated, p: Player): void {
    const at = this.climbIn.place(c, p.mode === "drive" ? null : this.stood);
    avatar.position.set(at.x, at.y, at.z);
    this.climbIn.turn(c, p.yaw + this.turnLag, avatar.quaternion, TILTED);
    avatar.visible = true;
  }

  private updateBrushing(d: DriveState, p: Player, pos: THREE.Vector3, dt: number, time: number, paused: boolean, avatar: THREE.Object3D): void {
    const bv = (d.brushing ?? -1) >= 0 ? d.vehicles.find((q) => q.id === d.brushing) : undefined;
    const bm = bv ? this.models.get(bv.id) : undefined;
    if (bv && bm && p.mode !== "drive") {
      if (!this.brush) this.brush = makeBrush();
      if (!this.brush.parent) this.group.add(this.brush);
      const face = Math.atan2(-(bv.x - pos.x), -(bv.z - pos.z));
      avatar.rotation.y = face;
      const sw = Math.sin(time * 9);
      this.brush.position.set(
        pos.x - Math.sin(face) * 0.55 + Math.cos(face) * sw * 0.35,
        pos.y + 1.15 + Math.abs(sw) * 0.08,
        pos.z - Math.cos(face) * 0.55 - Math.sin(face) * sw * 0.35,
      );
      this.brush.rotation.set(0.9, face, sw * 0.7, "YXZ");
      if (!paused && Math.random() < dt * 22) {
        const sp = VEHICLE_SPECS[bv.kind];
        V3.set((Math.random() - 0.5) * sp.wid, bv.buried ? 1.2 : 1.4, (Math.random() - 0.5) * sp.len * 0.6);
        bm.root.localToWorld(V3);
        this.puffs.snow(V3, (Math.random() - 0.5) * 2.5, 1.2 + Math.random(), (Math.random() - 0.5) * 2.5, 0.9);
      }
      const dirty = bv.buried ? Math.max(0, ((bv.snow ?? 0) - 0.35) / 0.65) : Math.max(bv.snow ?? 0, bv.screen ?? 0, bv.frost ?? 0);
      this.hud.setBrush(1 - dirty, bv.buried ? "Digging…" : (bv.screen ?? 0) > 0.05 || (bv.snow ?? 0) > 0.05 ? "Brushing…" : "Scraping the ice…");
    } else if ((d.pushing ?? -1) >= 0 && p.mode !== "drive") {
      if (this.brush?.parent) this.brush.removeFromParent();
      const pv = d.vehicles.find((q) => q.id === d.pushing);
      this.hud.setBrush(pv?.flip?.push ?? 0, (d.pushHelpers ?? 0) > 0 ? `Heave… (${d.pushHelpers} helping)` : "Heave…");
      if (pv) avatar.rotation.y = Math.atan2(-(pv.x - pos.x), -(pv.z - pos.z));
    } else {
      if (this.brush?.parent) this.brush.removeFromParent();
      this.hud.setBrush(null);
    }
  }

  private seatRider(): void {
    const q = this.rider;
    if (!q) return;
    const c = this.net?.rideCar(q.r.driver) ?? q.r;
    if (this.climbIn.moving) {
      const at = this.climbIn.place(c, null);
      q.av.position.set(at.x, at.y, at.z);
      this.climbIn.turn(c, q.pyaw + this.turnLag, q.av.quaternion, TILTED);
    } else seatFigure(q.av, c, q.r.seat, q.pyaw + this.turnLag);
  }

  private updateRide(s: SimState, dt: number, paused: boolean): void {
    const d = driveOf(s);
    const r = s.player.mode === "drive" && d.current < 0 ? d.ride : null;
    if (!r) {
      this.rideLostT = 0;
      this.rideOutSent = false;
      this.patience.reset();
      if (this.rideCam) {
        disposeModel(this.rideCam);
        this.rideCam = null;
        this.rideCamKind = "";
      }
      return;
    }
    const c = this.net?.rideCar(r.driver) ?? null;
    const shaky = this.patience.tick(!!this.net?.client.isOnline, paused ? 0 : dt);
    if (c && followRide(r, c, this.net?.remotes.map.get(r.driver)?.nick)) {
      this.rideLostT = 0;
      if (this.net && !this.rideOutSent && this.cmds && !keepSeat(r, this.net) && !paused) {
        this.rideOutSent = true;
        this.cmds.push({ type: "drive", cmd: { a: "hopOut", why: "Somebody else got the seat first." } });
      }
    } else if (!paused) {
      if (!c) r.speed = 0;
      this.rideLostT += dt;
      if (this.rideLostT > (shaky ? SEAT_WAIT_S : 1.2) && !this.rideOutSent && this.cmds) {
        this.rideOutSent = true;
        r.speed = 0;
        const net = this.net;
        const there = net?.client.isOnline ? net.remotes.map.get(r.driver) : undefined;
        const why = !net?.client.isOnline
          ? "The connection dropped. You climb out."
          : !there
            ? `${r.nick} vanished. You climb out.`
            : c || there.cur?.mode === "drive"
              ? `${r.nick} drove off without you. Rude.`
              : `${r.nick} got out, so you do too.`;
        this.cmds.push({ type: "drive", cmd: { a: "hopOut", why } });
      }
    }
    if (this.rideCamKind !== r.kind) {
      if (this.rideCam) disposeModel(this.rideCam);
      this.rideCam = makeVehicleModel(r.kind, "#888888");
      this.rideCamKind = r.kind;
    }
    this.place(this.rideCam!, r.x, r.z, r.yaw, r.kind, 0, 0, dt);
  }

  private place(m: VehicleModel, x: number, z: number, yaw: number, kind: VehicleKind, steer: number, speed: number, dt: number, wspin = 0, drv = 2): void {
    const sp = VEHICLE_SPECS[kind];
    const w = this.d.world;
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    const rx = Math.cos(yaw),
      rz = -Math.sin(yaw);
    const hl = sp.len * 0.42,
      hw = sp.wid * 0.45;
    const H = (px: number, pz: number) => w.heightAt(px, pz) + (w.snowBankAt ? vehicleBankRide(kind, w.snowBankAt(px, pz)) : 0);
    const hf = H(x + fx * hl, z + fz * hl),
      hb = H(x - fx * hl, z - fz * hl);
    const hr = H(x + rx * hw, z + rz * hw),
      hL = H(x - rx * hw, z - rz * hw);
    const y = Math.max((hf + hb) / 2, (hr + hL) / 2, H(x, z) - 0.05);
    m.root.position.set(x, y, z);
    E.set(Math.atan2(hf - hb, hl * 2), yaw, Math.atan2(hr - hL, hw * 2), "YXZ");
    m.root.rotation.copy(E);
    if (m.wheels.length) {
      stepMotion(m.motion, speed, yaw, dt, 0, sp.wheelbase);
      m.body.rotation.set(m.motion.dive, 0, m.motion.lean);
    }
    for (const f of m.frontWheels) f.rotation.y = -steer * 0.5;
    if (m.wheelR > 0)
      for (let i = 0; i < m.wheels.length; i++) {
        const ws = wspin > 0 && (drv === 2 || (drv === 0) === m.frontWheels.includes(m.wheels[i])) ? wspin * (speed < -0.3 ? -1 : 1) : 0;
        m.wheelSpins[i].rotation.x -= ((speed + ws) / m.wheelR) * dt;
      }
    syncWheels(m);
  }

  private shadeUnder(m: VehicleModel, kind: VehicleKind, sunk = 0): void {
    m.root.updateMatrixWorld();
    groundShade.add(m.root.matrixWorld, VEHICLE_SPECS[kind].len, VEHICLE_SPECS[kind].wid, sunk);
  }

  private smoke(m: VehicleModel, damage: number, dt: number): void {
    const rate = damage >= 100 ? 14 : 3 + (damage - 50) * 0.15;
    if (Math.random() > rate * dt) return;
    V3.copy(m.engine);
    m.root.localToWorld(V3);
    this.puffs.smoke(V3, damage >= 100 ? 0x2a2b2e : 0x6a6d72);
  }

  private pushNpcs(s: SimState, v: VehicleState, dt: number): void {
    const sp = VEHICLE_SPECS[v.kind];
    const fx = -Math.sin(v.yaw),
      fz = -Math.cos(v.yaw);
    const spd = v.speed;
    this.dodgeT -= dt;
    for (const b of this.peopleHandled ? [] : npcBodies(this.d.npcs)) {
      if (b.r > 1.2) continue;
      const dx = b.x - v.x,
        dz = b.z - v.z;
      if (Math.abs(dx) > 30 || Math.abs(dz) > 30) continue;
      const along = dx * fx + dz * fz;
      const side = dx * -fz + dz * fx;
      const halfW = sp.wid / 2 + b.r + 0.3;
      if (Math.abs(side) > halfW) continue;
      const ahead = Math.max(1.5, Math.abs(spd) * 0.9);
      const inBox = Math.abs(along) < sp.len / 2 + b.r;
      const inPath = spd > 2 && along > 0 && along < sp.len / 2 + ahead;
      const inPathRev = spd < -1 && along < 0 && along > -sp.len / 2 - 2;
      if (!inBox && !inPath && !inPathRev) continue;
      const dir = Math.sign(side) || (Math.random() < 0.5 ? -1 : 1);
      const k = inBox ? halfW - Math.abs(side) + 0.05 : Math.min(halfW - Math.abs(side), 7 * dt);
      b.x += -fz * dir * k;
      b.z += fx * dir * k;
      if (inBox && Math.abs(spd) > 5 && this.dodgeT <= 0) {
        this.dodgeT = 2.5;
        this.d.npcs.pow(Math.abs(spd) > 12 ? "BONK!" : "boop", b.x, b.y + 1.2, b.z, Math.abs(spd) > 12);
        s.stats.fun += 1;
      } else if (inPath && this.dodgeT <= 0 && Math.abs(spd) > 6) {
        this.dodgeT = 3;
        this.d.npcs.say(DODGE_LINES[Math.floor(Math.random() * DODGE_LINES.length)], b.x, b.y + b.h + 0.3, b.z);
      }
    }
    if (this.trafficHandled) return;
    const r = sp.wid / 2;
    const off = Math.max(0, sp.len / 2 - r);
    for (const c of npcCars(this.d.npcs, this.blockCars)) {
      const cdx = c.x - v.x,
        cdz = c.z - v.z;
      if (Math.abs(cdx) > 15 || Math.abs(cdz) > 15) continue;
      const cfx = -Math.sin(c.yaw),
        cfz = -Math.cos(c.yaw);
      const cr = Math.min(1.1, c.r * 0.7);
      const coff = Math.max(0, c.r * 1.2 - cr);
      let worst = 0;
      for (const o of [-off, 0, off])
        for (const co of [-coff, 0, coff]) {
          const ax = v.x + fx * o,
            az = v.z + fz * o;
          const bx = c.x + cfx * co,
            bz = c.z + cfz * co;
          const dx = ax - bx,
            dz = az - bz;
          const min = r + cr;
          const d2 = dx * dx + dz * dz;
          if (d2 >= min * min || d2 < 1e-6) continue;
          const dd = Math.sqrt(d2);
          const nx = dx / dd,
            nz = dz / dd;
          v.x += nx * (min - dd);
          v.z += nz * (min - dd);
          const vn = v.vx * nx + v.vz * nz;
          if (vn < 0) {
            worst = Math.max(worst, -vn);
            v.vx -= 1.3 * vn * nx;
            v.vz -= 1.3 * vn * nz;
          }
        }
      if (worst > 0) {
        c.v = 0;
        v.speed = v.vx * fx + v.vz * fz;
        if (worst > 4) {
          registerImpact(s, v, worst);
          this.d.npcs.pow("CRUNCH!", (v.x + c.x) / 2, v.y + 1.2, (v.z + c.z) / 2, worst > 9);
          if (Math.random() < 0.6)
            this.d.npcs.say(
              ["PERKELE!", "My bumper!!", "Vakuutus! (Insurance!)", "Opettele ajamaan! (Learn to drive!)"][Math.floor(Math.random() * 4)],
              c.x,
              c.y + 2.2,
              c.z,
            );
        }
      }
    }
  }

  camera(
    s: SimState,
    pos: THREE.Vector3,
    mouse: { dx: number; dy: number; wheel: number },
    dt: number,
    time: number,
    blocked?: (x: number, z: number, y?: number) => boolean,
  ): boolean {
    const p = s.player;
    const cam = this.d.camera;
    const d = driveOf(s);
    if (p.mode !== "drive") {
      if (this.wasDriving) {
        this.wasDriving = false;
        cam.fov = prefs.fov;
        cam.updateProjectionMatrix();
        this.d.rig.yaw = this.camYaw + this.orbit;
        this.d.rig.snap();
      }
      this.leaveCockpit();
      return false;
    }
    const v = currentVehicle(s);
    const ride = !v && d.ride ? d.ride : null;
    const m = v ? this.models.get(v.id) : ride ? this.rideCam : this.taxi;
    const begins = !this.wasDriving || this.boom.jumped(pos.x, pos.z);
    if (begins) this.boom.snap();
    const slide = this.boom.slideTo(THREE.MathUtils.clamp((v?.slip ?? 0) * 0.5, -0.45, 0.45), dt);
    const yaw = v ? v.yaw + this.turnLag - slide : ride ? ride.yaw : (d.taxi?.yaw ?? p.yaw) + this.turnLag;
    const speed = v ? v.speed : ride ? ride.speed : (d.taxi?.speed ?? 0);
    if (!m) return false;
    if (begins) {
      this.wasDriving = true;
      this.camYaw = yaw;
      this.orbit = 0;
      this.camInit = false;
    }
    this.orbit -= mouse.dx * 0.0025;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch + mouse.dy * 0.002, -0.1, 0.9);
    if (mouse.wheel < 0 && v && this.zoom <= 0.61) this.hood = true;
    else if (mouse.wheel > 0 && this.hood) this.hood = false;
    else this.zoom = THREE.MathUtils.clamp(this.zoom * (1 + mouse.wheel * 0.1), 0.6, 2.5);
    this.idle = mouse.dx !== 0 || mouse.dy !== 0 ? 0 : this.idle + dt;
    if (this.idle > 1.2) this.orbit *= Math.exp(-2.5 * dt);
    let dy = yaw - this.camYaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.camYaw += dy * Math.min(1, dt * (speed < -1 ? 1.5 : 4));

    const fov = drivingFov(prefs.fov, speed, calmMotion());
    if (Math.abs(cam.fov - fov) > 0.05) {
      cam.fov += (fov - cam.fov) * Math.min(1, dt * 3);
      cam.updateProjectionMatrix();
    }
    const drunk = swayOn() ? s.stats.intox / 100 : 0;
    if (this.atWheel) {
      this.boom.snap();
      this.lookFromWheel(cam, m, dt);
    } else {
      const [baseDist, baseH] = m.cam;
      const cy = this.camYaw + this.orbit;
      const sx = Math.sin(cy),
        sz = Math.cos(cy);
      const by = m.root.position.y;
      if (!this.camInit) this.boom.snap();
      const dist = this.boom.step(pos.x, by, pos.z, cy, baseDist * this.zoom, dt, blocked);
      const tight = chaseTight(dist, baseDist);
      let cx = pos.x + sx * dist;
      let cz = pos.z + sz * dist;
      let cyy = by + chaseHeight(baseH * this.zoom + this.camPitch * dist * 0.6, baseH, tight);
      if (drunk > 0.15) {
        const a = (drunk - 0.15) * 1.6;
        const dx = Math.sin(time * 0.9) * a,
          dz = Math.cos(time * 0.7) * a;
        cyy += Math.sin(time * 1.3 + 1) * a * 0.4;
        const k = swayRoom(cx, cz, dx, dz, Math.min(cyy, by + NEAR_LOOK_H), blocked);
        cx += dx * k;
        cz += dz * k;
      }
      const ground = this.d.world.heightAt(cx, cz) + 0.8;
      if (cyy < ground) cyy = ground;
      const fresh = !this.camInit;
      if (fresh) {
        this.camPos.set(cx, cyy, cz);
        this.camInit = true;
      } else {
        const k = 1 - Math.exp(-10 * dt);
        this.camPos.x += (cx - this.camPos.x) * k;
        this.camPos.y += (cyy - this.camPos.y) * k;
        this.camPos.z += (cz - this.camPos.z) * k;
        if (this.camPos.y < ground) this.camPos.y = ground;
        if (blocked) keepOutside(this.camPos, V3b.set(cx, cyy, cz), blocked);
      }
      cam.position.copy(this.camPos);
      this.offEaves.move(cam.position, this.d.world.clearEaves, fresh, dt);
      this.d.world.clearLogEnds(cam.position);
      const fx = -Math.sin(yaw),
        fz = -Math.cos(yaw);
      const ahead = chaseLook(tight);
      V3b.set(pos.x + fx * ahead, by + 1.3, pos.z + fz * ahead);
      cam.lookAt(V3b);
    }
    if (drunk > 0.1) {
      const roll = Math.sin(time * 0.6) * 0.6 + Math.sin(time * 1.7) * 0.4;
      cam.rotateZ(roll * (drunk - 0.1) * 0.3);
    }
    if (this.shake > 0.005 && !calmMotion()) {
      const a = this.shake * this.shake;
      cam.position.x += (Math.random() - 0.5) * a * 0.5;
      cam.position.y += (Math.random() - 0.5) * a * 0.35;
      cam.position.z += (Math.random() - 0.5) * a * 0.5;
      cam.rotateZ((Math.random() - 0.5) * a * 0.04);
      this.shake *= Math.exp(-7 * dt);
    } else this.shake = 0;
    return true;
  }
}

const NECK_TURN = 2;
const LEVEL_PITCH = 0.18;
/** radians: on a sled the bar is lower than a dashboard, and the eyes rest a little lower to keep it in the picture */
const SLED_GAZE = 0.2;
const EYE_PITCH = 1.3;
const EYE_RATE = 8;
const EYE_RATE_CALM = 1;
const LEAN = new THREE.Euler();

function stealLabel(s: SimState, kind: VehicleKind, snow: number, wrecked = false): string {
  const what = kind === "snowmobile" || kind === "van" ? kind : "car";
  if (snow > 0.15) return `Steal the ${what} anyway`;
  return `Steal the ${what}${wrecked ? " (wrecked)" : ""}${licenceBanned(s) ? " (no licence!)" : ""}`;
}

function rideName(kind: VehicleKind): string {
  return kind === "kicksled"
    ? "kick sled"
    : kind === "snowmobile"
      ? "snowmobile"
      : kind === "snowcat"
        ? "piste groomer"
        : kind === "police"
          ? "poliisi van"
          : kind;
}

function makeBrush(): THREE.Group {
  const g = new THREE.Group();
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.8, 6), new THREE.MeshLambertMaterial({ color: 0x1f5fd1 }));
  handle.position.y = 0.4;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.06), new THREE.MeshLambertMaterial({ color: 0x222222 }));
  head.position.y = 0.82;
  const scraper = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.01), new THREE.MeshLambertMaterial({ color: 0xf2c200 }));
  scraper.position.y = -0.02;
  g.add(handle, head, scraper);
  return g;
}
