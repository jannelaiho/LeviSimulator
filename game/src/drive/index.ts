/**
 * Drivable vehicles — render/input side. The sim side (state, physics, poliisi, taxi, stolen skis) is in
 * src/sim/vehicle.ts; this module draws vehicles, finds things to enter/steal, runs the vehicle camera,
 * pushes NPCs around and shows the driving HUD.
 *
 * main.ts hooks:
 *   const drive = new DriveSystem({ scene, world, npcs, hudRoot: hud.root, camera, rig });
 *   E / Q (src/player/actions.ts, registered in main.ts): eLabel / eRun, brushLabel / startBrush (hold E),
 *                       driving / hornNow (Q at the wheel; hold Q = SimInput.brush = wipers + lean out)
 *   controls.onPress:   if (drive.onKey(code, state, commands)) return;   (taxi picker digits + old-key aliases)
 *   promptText():       drive.info(state) (handbrake hint, police chase, riding with …)
 *   frame (render):     drive.update(state, pos, dt, clock, paused, avatar.root) after avatar.update()
 *                       if (!drive.camera(state, pos, mouse, dt, clock, camBlocked)) rig.update(...)
 *   online:             drive.connectNet(net, commands)   (hop in as a passenger with other players)
 */
import * as THREE from "three";
import { vehicleBankRide } from "../sim/snowBank"; // (banks)
import type { World } from "../types";
import type { NpcSystem } from "../npc";
import type { CameraRig } from "../player/cameraRig";
import { hourOfDay, type Command, type SimState } from "../sim";
import type { RideState, VehicleKind, VehicleState } from "../sim/driveTypes"; // (passfix) RideState
import { currentVehicle, driveOf, licenceBanned, propSnow, registerImpact, RIDE_SEATS, skiLabel, VEHICLE_SPECS, visibilityLoss } from "../sim/vehicle"; // (taxiphone) taxiFee dropped (openTaxi removed)
import type { Net, RideOffer } from "../net";
import { carSeat, remoteCarModel, type CarPose } from "../net/remotes"; // (remotecar) carSeat, remoteCarModel
import { RemoteCars } from "./remoteCars"; // (remotecar)
import { propsRegistry, type Takeable } from "../world/props";
import { horn, siren, stealSound } from "./audio";
import { DriveHud } from "./hud"; // (taxiphone) TaxiDest no longer needed here (openTaxi removed)
import { disposeModel, makeVehicleModel, Runner, setModelLights, setModelSnow, type VehicleModel } from "./models";
import { skyNight, vehicleLighting } from "./vehicleLook"; // (vehicles)
import { npcBodies, npcCars, npcKind, NPC_REFUSALS, removeNpcCar, setNpcSolids, type NpcCar } from "./npcBridge";
import { applyDamageLook } from "./crash";
import { applySink } from "./sink";
import { Roost } from "../fx/roost"; // (snowcar) wheel roost / slide spray
import { carTraits } from "../sim/snowCar";
import { SNOWCAR_ENABLED } from "../flags";
import { lakeAt } from "../sim/iceField"; // (snowcar)
import { SLED_ANCHOR } from "../player/ridePose"; // (sled)
import { climbBusy } from "../sim/climb"; // (climb)
import { CLIMB_ENABLED } from "../flags";

export interface DriveDeps {
  scene: THREE.Scene;
  world: World;
  npcs: NpcSystem;
  hudRoot: HTMLElement;
  camera: THREE.PerspectiveCamera;
  rig: CameraRig;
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
  /** another player's vehicle: seat 1.. (0 = full) */
  | { t: "ride"; o: RideOffer; seat: number };

const PROP_KIND: Record<string, VehicleKind | undefined> = {
  car: "car",
  van: "van",
  pickup: "pickup",
  snowmobile: "snowmobile",
  kicksled: "kicksled",
  mound: "car",
}; // (vehicles) + parked pickups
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
/** (sled) hijacked NPC snowmobile riders */
const SLED_RIDER_SHOUTS = [
  "HEI! Mun moottorikelkka! (My snowmobile!)",
  "That's a rental! The deposit is in MY name!",
  "Perkele! I was going to the ice-fishing hole!",
  "You don't even have a helmet!",
  "Fine. I'll ski. Like an animal.",
];
const SLED_THROWN_SHOUTS = [
  "*face-first into the powder* …PERKELE!",
  "Mmmf! (There's snow in my everything!)",
  "I'm calling the poliisi! As soon as I find my phone in this snow!",
];
const TAXI_DRIVER_SHOUTS = ["My TAXI?! Who drives the drunk people home now?!", "Taksi on varattu! (The taxi is taken!)", "Meter's still running, you know!"];
const DODGE_LINES = ["Hullu!", "Whoa!", "Varo! (Watch out!)", "Perkele!", "*dives into snowbank*", "Get off the pavement!"];
const SPRITE_TEX = (() => {
  let t: THREE.Texture | null = null;
  return () => {
    if (t) return t;
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d")!;
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, "rgba(255,255,255,0.9)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    t = new THREE.CanvasTexture(c);
    return t;
  };
})();

const V3 = new THREE.Vector3();
const V3b = new THREE.Vector3();
const RIDER = { x: 0, y: 0, z: 0 }; // (passfix) seat scratch
const E = new THREE.Euler();

/** (sled) Snowmobiles take you on skis (they go on the rack, sim/vehicle.ts enter*): no "skis off first" step. */
function sledOnSkis(t: Target): boolean {
  return t.t === "own" ? t.v.kind === "snowmobile" : t.t === "prop" || t.t === "npc" ? t.kind === "snowmobile" : false;
}

/** Distance from a point to an oriented rectangle (sim yaw convention, forward = (-sin, -cos)). */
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
interface Puff {
  s: THREE.Sprite;
  t: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
}

export class DriveSystem {
  readonly group = new THREE.Group();
  /** (remotecar) detailed models of remote players' vehicles */
  readonly remoteCars: RemoteCars;
  private hud: DriveHud;
  private models = new Map<number, VehicleModel>();
  private police: VehicleModel | null = null;
  private taxi: VehicleModel | null = null;
  private chaser: Runner | null = null;
  private chaserKey = -1;
  private chaserShoutT = 0;
  private fleers: Fleer[] = [];
  private puffs: Puff[] = [];
  private roost: Roost; // (snowcar)
  private puffI = 0;
  private hidden = new Set<number>();
  /** (carfix) prop cars another player is driving right now (src/drive/parkedSync.ts PK.taken): hidden, not enterable */
  readonly netTaken = new Set<number>();
  private hood = false;
  private wasDriving = false;
  private camYaw = 0;
  private camPitch = 0.18;
  private orbit = 0;
  private zoom = 1;
  private idle = 0;
  private camPos = new THREE.Vector3();
  private camInit = false;
  private sirenT = 0;
  private bubbleT = 0;
  private dodgeT = 0;
  private time = 0;
  private lastTarget: Target | null = null;
  /** the taxi destination picker is open (it owns the number keys) */
  get pickerOpen(): boolean {
    return this.hud.pickerOpen;
  }
  private lastTargetT = -1;
  private brush: THREE.Group | null = null;
  /** set by src/drive/impacts.ts: it handles cars vs pedestrians (pushNpcs only does NPC traffic then) */
  peopleHandled = false;
  /** (crash) set by src/drive/crash.ts: it does two-way collisions with NPC traffic (pushNpcs skips them then) */
  trafficHandled = false;
  /** (crash) camera shake 0..1 (decays), set by src/drive/crash.ts on impacts */
  shake = 0;
  // riding as a passenger with another player
  private net: Net | null = null;
  private cmds: Command[] | null = null;
  private rideCam: VehicleModel | null = null;
  private rideCamKind = "";
  private rideLostT = 0;
  private rideOutSent = false;
  private ownPose: CarPose | null = null;
  /** (passfix) riding in another player's vehicle: our avatar root, the ride, and the body yaw it is drawn at */
  private rider: { av: THREE.Object3D; r: RideState; pyaw: number } | null = null;

  constructor(private d: DriveDeps) {
    this.group.name = "drive";
    d.scene.add(this.group);
    this.hud = new DriveHud(d.hudRoot);
    this.roost = new Roost(this.group); // (snowcar)
    // (remotecar) other players' vehicles: same models, placed on the terrain like ours
    this.remoteCars = new RemoteCars(
      this.group,
      (m, x, z, yaw, kind, steer, speed, dt) => this.place(m, x, z, yaw, kind, steer, speed, dt),
      (x, z) => !d.world.isOnRoad(x, z) && !d.world.pisteAt(x, z),
    );
    const mat = new THREE.SpriteMaterial({ map: SPRITE_TEX(), color: 0x55585e, transparent: true, depthWrite: false, opacity: 0 });
    for (let i = 0; i < 36; i++) {
      const s = new THREE.Sprite(mat.clone());
      s.visible = false;
      this.group.add(s);
      this.puffs.push({ s, t: 0, life: 0, vx: 0, vy: 0, vz: 0 });
    }
  }

  /** Online: hop into other players' vehicles, draw their passengers in ours. */
  /** (crash) Queue a drive command from render-side systems (CrashFx wakes parked decor cars it is about to hit). */
  queueDrive(cmd: Extract<Command, { type: "drive" }>["cmd"]): void {
    this.cmds?.push({ type: "drive", cmd });
  }

  connectNet(net: Net, commands: Command[]): void {
    this.net = net;
    this.cmds = commands;
    net.setLocalCar(() => this.ownPose);
    net.afterRemotes = () => this.seatRider(); // (passfix) re-seat our passenger body in the driver's car of this frame
    remoteCarModel.fn = (id, kind, color, x, z, yaw, speed, flags, dt) => this.remoteCars.draw(id, kind, color, x, z, yaw, speed, flags, dt); // (remotecar)
    remoteCarModel.drop = (id) => this.remoteCars.drop(id);
  }

  // ---------------------------------------------------------------- interaction

  private takeables(): readonly Takeable[] {
    return propsRegistry.current?.takeables() ?? [];
  }

  private findTarget(s: SimState): Target | null {
    // cache for the frame (prompt + key press)
    if (this.lastTargetT === this.time) return this.lastTarget;
    this.lastTargetT = this.time;
    this.lastTarget = this.computeTarget(s);
    return this.lastTarget;
  }

  private computeTarget(s: SimState): Target | null {
    if (CLIMB_ENABLED && climbBusy(s)) return null; // (climb) up on a car / roof or mid-climb: no getting in / stealing from up there
    const p = s.player;
    const d = driveOf(s);
    if (p.mode === "drive") return d.current >= 0 ? { t: "exit" } : null;
    if (p.mode !== "walk" && p.mode !== "ski") return null;
    const t = d.taxi;
    if (t && t.phase === "waiting" && Math.hypot(t.x - p.x, t.z - p.z) < 8) return { t: "taxi", fee: t.fee };
    const taken = new Set([...d.taken, ...this.netTaken]); // (carfix) + cars other players are driving
    // rack items (precise: within ~1.3 m)
    let bestRack: Takeable | null = null;
    let br = 1.4;
    let bestVeh: Target | null = null;
    let bv = 1.7;
    for (const it of this.takeables()) {
      if (Math.abs(it.x - p.x) > 6 || Math.abs(it.z - p.z) > 6) continue;
      if (it.kind === "skis" || it.kind === "board") {
        const dist = Math.hypot(it.x - p.x, it.z - p.z);
        // returning: any rack item spot (taken or not) works; stealing: a present item
        if (dist < br && (d.skis || !taken.has(it.id))) {
          br = dist;
          bestRack = it;
        }
        continue;
      }
      if (taken.has(it.id)) continue;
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
    for (const c of npcCars(this.d.npcs)) {
      if (Math.abs(c.v) > 2.2) continue;
      const dist = Math.hypot(c.x - p.x, c.z - p.z) - c.r;
      if (dist < bv + 0.6) {
        bv = dist;
        bestVeh = { t: "npc", c, kind: npcKind(c.type, c.style) }; // (vehicles) style: pickups / vans
      }
    }
    // other players' vehicles (online): hop in as a passenger
    let bestRide: Target | null = null;
    let brd = 1.8;
    for (const o of this.net?.rideOffers(p.x, p.z, 10) ?? []) {
      const sp = VEHICLE_SPECS[o.car.kind];
      const dist = boxDist(p.x, p.z, o.car.x, o.car.z, o.car.yaw, sp.len, sp.wid);
      if (dist >= brd) continue;
      let seat = 0;
      for (let i = 1; i < RIDE_SEATS[o.car.kind].length; i++)
        if (!o.used.has(i)) {
          seat = i;
          break;
        }
      brd = dist;
      bestRide = { t: "ride", o, seat };
    }
    // (coop agent) a parked car that sits where a remote player's car is, is the very car they took from that spot
    // (props aren't synced): the ride wins, so friends can hop in instead of "stealing" a ghost car.
    const ghostProp = bestRide?.t === "ride" && bestVeh?.t === "prop" && Math.hypot(bestVeh.p.x - bestRide.o.car.x, bestVeh.p.z - bestRide.o.car.z) < 4;
    if (bestRide && (!bestVeh || ghostProp || brd < bv + 0.3)) {
      // a venue door right here wins (E enters the bar, not your friend's car)
      const door = this.d.world.venueNear(p.x, p.z, 2.5);
      if (!door || Math.hypot(door.door[0] - p.x, door.door[1] - p.z) > brd) return bestRide;
    }
    // Venue doors win: near a door (2.5 m) the rack only counts if it is closer than the door and we face it.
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

  /** HUD prompt for whatever is in reach (E / Hold E + info), or null to let main.ts decide. Kept for callers of the old API. */
  prompt(s: SimState): string | null {
    const e = this.eLabel(s),
      b = this.brushLabel(s),
      i = this.info(s);
    const parts = [e ? `<b>E</b> ${e}` : "", b ? `<b>Hold E</b> ${b}` : "", i?.text ?? ""].filter(Boolean);
    return parts.length ? parts.join(" · ") : e === null && !i ? null : "";
  }

  /**
   * What E does here (HTML label without the key): get out / bail out at the wheel, get in / steal / hijack /
   * hop in / steal or return skis on foot. "" = E does something but there's nothing to say; null = nothing.
   */
  eLabel(s: SimState): string | null {
    if (s.blackout) return null;
    const d = driveOf(s);
    const p = s.player;
    if (p.mode === "drive") {
      if (d.ride && d.current < 0) return Math.abs(d.ride.speed) < 4.2 ? "Get out" : `Jump out (at ${Math.round(Math.abs(d.ride.speed) * 3.6)} km/h!)`;
      const v = d.current >= 0 ? currentVehicle(s) : null;
      if (!v) return null;
      if (v.flip?.rest) return "Crawl out"; // (crash) on its side / roof
      if (v.stuckT > 2) return "Abandon the vehicle";
      return Math.abs(v.speed) < 4 ? "Get out" : `Bail out (${Math.round(Math.abs(v.speed) * 3.6)} km/h!)`;
    }
    const t = this.findTarget(s);
    if (!t) return null;
    switch (t.t) {
      case "taxi":
        return `Get in the taxi (€${t.fee})`;
      case "own": {
        if (t.v.buried) return ""; // hold E to dig
        if (t.v.flip) return ""; // (crash) hold E to push it back onto its wheels
        const dirty = Math.max(t.v.snow ?? 0, t.v.screen ?? 0, VEHICLE_SPECS[t.v.kind].enclosed ? (t.v.frost ?? 0) : 0);
        if (dirty > 0.15) return `Get in the ${esc(t.v.name)} anyway`;
        return `Drive the ${esc(t.v.name)}${t.v.damage >= 100 ? " (wrecked)" : ""}`;
      }
      case "prop": {
        if (t.p.kind === "mound") return ""; // hold E to dig
        const what = t.kind === "snowmobile" ? "snowmobile" : t.kind === "van" ? "van" : "car";
        if (propSnow(t.p.id, t.p.kind) > 0.15 && t.kind !== "kicksled") return `Steal the ${what} anyway`;
        if (t.kind === "kicksled") return "Borrow the kick sled (potkukelkka)";
        return `Steal the ${what}${licenceBanned(s) ? " (no licence today!)" : ""}`;
      }
      case "npc":
        if (!t.kind) return null;
        return `Hijack the ${t.kind === "taxi" ? "taxi" : t.kind === "snowmobile" ? "snowmobile" : t.kind === "snowcat" ? "piste groomer" : "car"} (rude!)`;
      case "steal": {
        const m = skiLabel(t.p.id, t.p.kind === "board");
        return `Steal ${t.p.kind === "board" ? "the snowboard" : "the skis"} (${esc(m.label)})`;
      }
      case "return":
        return `Return the stolen ${esc(driveOf(s).skis?.label ?? "skis")} (karma)`;
      case "skisOff":
        return `Skis off (then <b>E</b> again for the ${esc(t.label)})`;
      case "ride": {
        const what = rideName(t.o.car.kind);
        if (!t.seat) return `${esc(t.o.nick)}'s ${what} is full`;
        if (Math.abs(t.o.car.speed) > 3) return `${esc(t.o.nick)}'s ${what} is moving: wait for them to stop`;
        return `Hop in with ${esc(t.o.nick)}${t.o.car.kind === "kicksled" ? " (sit on the kick sled)" : t.o.car.kind === "snowmobile" ? " (ride on the back)" : ""}`;
      }
      case "exit":
        return null;
    }
  }

  /**
   * (prompt2) where the on-foot E target stands, for the competing-targets rule (src/player/actions.ts): its centre
   * and r = centre distance − edge distance (so the rule measures to the car's side, not its middle).
   */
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

  /** Hold-E label on foot next to a snowy vehicle or a snow mound (brush / dig), else null. */
  brushLabel(s: SimState): string | null {
    const p = s.player;
    if (s.blackout || (p.mode !== "walk" && p.mode !== "ski")) return null;
    const t = this.findTarget(s);
    if (t?.t === "own") {
      if (t.v.flip?.rest)
        return `Push the ${esc(t.v.name)} back onto its wheels${(driveOf(s).pushHelpers ?? 0) > 0 ? ` (${driveOf(s).pushHelpers} helping)` : " (friends make it easier)"}`; // (crash)
      if (t.v.buried) return `Dig out the ${esc(t.v.name)} (it's in there somewhere)`;
      const dirty = Math.max(t.v.snow ?? 0, t.v.screen ?? 0, VEHICLE_SPECS[t.v.kind].enclosed ? (t.v.frost ?? 0) : 0);
      return dirty > 0.15 ? "Brush off the snow" : null;
    }
    if (t?.t === "prop") {
      if (t.p.kind === "mound") return "Dig out the snowed-in car (there's one under this mound)";
      return propSnow(t.p.id, t.p.kind) > 0.15 && t.kind !== "kicksled" ? "Brush off the snow" : null;
    }
    return null;
  }

  /** B does something here: on foot or skis next to a vehicle (the old brush key; the sim brushes while B is held). */
  usesB(s: SimState): boolean {
    const m = s.player.mode;
    return (m === "walk" || m === "ski") && !!this.findTarget(s);
  }

  /** Hold E started next to something snowy: a parked prop first becomes a sim vehicle (brushing itself is the held SimInput.brush). */
  startBrush(s: SimState, commands: Command[]): void {
    const t = this.findTarget(s);
    if (t?.t === "prop")
      commands.push({
        type: "drive",
        cmd: { a: "claimProp", propId: t.p.id, kind: t.kind, x: t.p.x, z: t.p.z, yaw: t.p.yaw + Math.PI, color: t.p.color, mound: t.p.kind === "mound" },
      });
  }

  /** At the wheel: the vehicle you control (for the horn / wipers), else null. */
  driving(s: SimState): VehicleState | null {
    const d = driveOf(s);
    return s.player.mode === "drive" && d.current >= 0 ? (currentVehicle(s) ?? null) : null;
  }

  /** Q at the wheel. */
  hornNow(s: SimState): void {
    const v = this.driving(s);
    if (v) this.honk(v);
  }

  /** Non-key info while in a vehicle (only = show nothing else). */
  info(s: SimState): { text: string; only?: boolean } | null {
    const d = driveOf(s);
    const p = s.player;
    if (p.mode !== "drive" || s.blackout) return null;
    if (d.ride && d.current < 0) return { text: `riding with ${esc(d.ride.nick)}` };
    const v = d.current >= 0 ? currentVehicle(s) : null;
    if (!v) return { text: "" };
    if (d.police && d.police.phase === "chase")
      return { text: "<b>POLIISI!</b> Stop the vehicle (<b>S</b>) to pull over · or floor it (bad idea)", only: true };
    if (v.flip) return { text: "" }; // (crash) tumbling / on its side: no driving hints
    if (v.stuckT > 2) return { text: "Stuck! <b>S</b> reverse" };
    return { text: "" }; // (minhud) no standing key hints at the wheel (E / Q prompts stay)
  }

  /**
   * Key presses: the taxi picker's number keys, plus hidden aliases from the old scheme (V hood cam, R horn,
   * B brush). The taxi is called from the phone (Ruber), no longer with C (taxiphone). E and Q go through src/player/actions.ts (eRun / brushLabel / hornNow). Returns true if consumed.
   */
  onKey(code: string, s: SimState, commands: Command[]): boolean {
    const p = s.player;
    if (this.hud.pickerOpen) {
      const m = /^(Digit|Numpad)([0-9])$/.exec(code);
      if (m) {
        const i = (Number(m[2]) + 9) % 10;
        const dest = this.hud.dests[i];
        if (dest) commands.push({ type: "drive", cmd: { a: "callTaxi", name: dest.name, x: dest.x, z: dest.z } });
        this.hud.closePicker();
        return true;
      }
      if (code === "Escape") {
        // (taxiphone) was: C or Esc
        this.hud.closePicker();
        return true;
      }
    }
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
      // no punching / fast-forward / map hotkeys that make no sense at the wheel
      return code === "KeyC" || code === "KeyF" || code === "KeyG" || code === "KeyQ";
    }
    // (taxiphone) C no longer calls a taxi: phone → Ruber
    if (code === "KeyB" && (p.mode === "walk" || p.mode === "ski")) {
      this.startBrush(s, commands);
      return true;
    }
    if (code === "KeyE") return this.eRun(s, commands);
    return false;
  }

  /** E: do whatever eLabel() says. Returns false if there was nothing to do. */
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
        if (p.mode !== "walk" && !(p.mode === "ski" && t.kind === "snowmobile")) return true; // (sled) skis go on the rack
        if (VEHICLE_SPECS[t.kind].licence && licenceBanned(s)) {
          push({ a: "enterNpc", kind: t.kind, x: t.c.x, z: t.c.z, yaw: t.c.yaw, color: "#888" }); // sim explains the refusal
          return true;
        }
        const color = t.kind === "taxi" ? "#" + (t.c.color?.getHexString() ?? "111214") : "#" + (t.c.color?.getHexString() ?? "c9ccd1");
        push({ a: "enterNpc", kind: t.kind, x: t.c.x, z: t.c.z, yaw: t.c.yaw, color });
        removeNpcCar(t.c);
        if (t.kind === "snowmobile") {
          if (t.c.look) this.evictRider(t.c); // (sled) pulled off the seat (or tipped off a rolling one); riderless wreck: just take it
        } else this.evictDriver(t.c, t.kind === "taxi" ? TAXI_DRIVER_SHOUTS : DRIVER_SHOUTS);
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

  private evictDriver(c: NpcCar, lines: string[]): void {
    const r = new Runner(["#2a3f66", "#7a1820", "#3a4a3a", "#5a4632", "#222"][Math.floor(Math.random() * 5)]);
    const rx = Math.cos(c.yaw),
      rz = -Math.sin(c.yaw);
    const x = c.x - rx * 1.8,
      z = c.z - rz * 1.8;
    this.group.add(r.root);
    const a = Math.random() * 0.8 - 0.4;
    this.fleers.push({ r, x, z, dx: -rx * Math.cos(a) + rz * Math.sin(a), dz: -rz * Math.cos(a) - rx * Math.sin(a), t: 0 });
    this.d.npcs.say(lines[Math.floor(Math.random() * lines.length)], x, this.d.world.heightAt(x, z) + 2.1, z);
  }

  /**
   * (sled) Hijacked NPC snowmobile: the rider is hauled off the seat into the snow (a rolling one tips them off
   * sideways with a thump), then gets up and stomps off shouting, like an evicted driver.
   */
  private evictRider(c: NpcCar, thrown?: boolean): void {
    const rolling = thrown ?? Math.abs(c.v) > 0.6;
    c.look = null; // (sled) nobody on the seat any more (src/npc/vehicles.ts render skips the rider)
    const before = this.fleers.length;
    this.evictDriver(c, rolling ? SLED_THROWN_SHOUTS : SLED_RIDER_SHOUTS);
    const f = this.fleers[before];
    if (!f) return;
    const rx = Math.cos(c.yaw),
      rz = -Math.sin(c.yaw);
    // closer to the seat than a car door; thrown = a bit further and a later getaway (they lie there first)
    f.x = c.x - rx * (rolling ? 1.6 : 1.0);
    f.z = c.z - rz * (rolling ? 1.6 : 1.0);
    if (rolling) {
      f.t = -0.9;
      const y = this.d.world.heightAt(f.x, f.z);
      this.d.npcs.pow("FLUMPH!", f.x, y + 0.8, f.z, false);
    }
  }

  /**
   * (sled) src/drive/crash.ts: your vehicle hit an NPC snowmobile hard: the rider goes flying off the seat
   * (same tumble + line as a rolling hijack). Once per sled (no rider left = nothing happens).
   */
  throwSledRider(c: NpcCar): void {
    if (c.type !== 3 || !c.look) return;
    this.evictRider(c, true);
  }

  /** Called when the player honks, in the order added: animals and the police hear the horn. */
  readonly honkListeners: ((v: VehicleState) => void)[] = [];

  private honk(v: VehicleState): void {
    for (const l of this.honkListeners) l(v);
    horn(v.kind === "snowmobile" || v.kind === "kicksled" || v.kind === "snowcat" ? v.kind : "car");
    const y = v.y + (v.kind === "snowcat" ? 4 : 2.2);
    this.d.npcs.say(v.kind === "kicksled" ? "*ring ring*" : v.kind === "snowcat" ? "BWAAAAMP" : "TÖÖÖT!", v.x, y, v.z);
    // people in front jump aside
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

  // ---------------------------------------------------------------- per frame

  update(s: SimState, pos: THREE.Vector3, dt: number, time: number, paused: boolean, avatar: THREE.Object3D): void {
    this.time = time;
    const d = driveOf(s);
    const p = s.player;
    const w = this.d.world;
    const h = ((hourOfDay(s) % 24) + 24) % 24;
    const dark = skyNight(h); // (vehicles) same day/night curve as the sky
    vehicleLighting(dark); // (vehicles) reflections fade / lamps bloom at night
    this.remoteCars.dark = dark; // (remotecar) drawn later this frame by the remote players (Net.update)
    this.remoteCars.time = time;
    this.remoteCars.sweep();
    setNpcSolids(this.d.npcs, d.vehicles); // (vehicles) traffic keeps clear of the player's / parked cars

    // props that are gone (taken vehicles, stolen skis)
    const props = propsRegistry.current;
    if (props) {
      const want = new Set([...d.taken, ...this.netTaken]); // (carfix) + cars other players are driving
      for (const id of want) if (!this.hidden.has(id)) props.setTakeableHidden(id, true);
      for (const id of this.hidden) if (!want.has(id)) props.setTakeableHidden(id, false);
      this.hidden = want;
    }

    this.updateRide(s, dt, paused);

    // vehicles
    const live = new Set<number>();
    const cur = p.mode === "drive" ? currentVehicle(s) : null;
    for (const v of d.vehicles) {
      live.add(v.id);
      let m = this.models.get(v.id);
      if (!m) {
        m = makeVehicleModel(v.kind, v.color, v.propId);
        this.models.set(v.id, m);
        this.group.add(m.root);
      }
      const isCur = v === cur;
      m.body.visible = !(isCur && this.hood); // first-person: no car body in the way
      this.place(
        m,
        isCur ? pos.x : v.x,
        isCur ? pos.z : v.z,
        v.yaw,
        v.kind,
        v.steer,
        isCur ? v.speed : 0,
        dt,
        isCur ? (v.wspin ?? 0) : 0,
        carTraits(v)?.drive ?? 2,
      ); // (snowcar) driven wheels spin up
      m.tail.color.setHex(v.braking && isCur ? 0xff1a10 : isCur ? 0xb01010 : 0x5a0a0a);
      if ((v.alarm ?? 0) > 0 && Math.floor(v.alarm! * 2.5) % 2 === 0) m.tail.color.setHex(0xff6a18); // (crash) car alarm blink
      setModelLights(m, isCur, dark); // (vehicles)
      setModelSnow(m, v.snow ?? 0, v.screen ?? 0, !!v.buried);
      if (m.beam) {
        m.beam.visible = isCur && dark > 0.05;
        const loss = visibilityLoss(v);
        (m.beam.material as THREE.MeshBasicMaterial).opacity = 0.5 * dark * (1 - 0.75 * loss); // snow over the headlights too
        m.beam.scale.set(1, 1, 1 - 0.55 * (v.snow ?? 0));
      }
      if (!paused && isCur && Math.abs(v.speed) > 11 && (v.snow ?? 0) > 0.05 && Math.random() < dt * 25 * (v.snow ?? 0)) {
        // roof snow blowing off behind
        V3.set((Math.random() - 0.5) * 1.4, 1.6, 1 + Math.random());
        m.root.localToWorld(V3);
        this.puff(V3, v.vx * 0.3, 0.6, v.vz * 0.3, 1.2);
      }
      for (const b of m.blue) b.color.setHex(isCur && Math.sin(time * 9) > 0 ? 0xff9a1a : 0x3a2a10);
      if (v.damage >= 50 && !paused) this.smoke(m, v.damage, dt);
      applyDamageLook(m, v, isCur ? pos.y : v.y, paused ? 0 : dt); // (crash) dents, bumpers, glass, airbag, rollover pose
      applySink(m, v, paused ? 0 : dt, (at, vx, vy, vz, life) => this.puff(at, vx, vy, vz, life)); // sinking into deep snow
      // (snowcar) roost from spinning wheels, spray from slides, bow wave in powder
      if (!paused && isCur && !v.flip && !v.air && carTraits(v))
        this.roost.emit(v, dt, w, w.isOnRoad(v.x, v.z), !!w.features.lakes?.length && !!lakeAt(w.features, v.x, v.z));
    }
    for (const [id, m] of this.models)
      if (!live.has(id)) {
        disposeModel(m);
        this.models.delete(id);
      }

    // poliisi van
    if (d.police) {
      if (!this.police) {
        this.police = makeVehicleModel("police", "#f4f6f8");
        this.group.add(this.police.root);
      }
      const c = d.police;
      this.place(this.police, c.x, c.z, c.yaw, "police", 0, c.speed, dt);
      setModelLights(this.police, true, dark); // (vehicles)
      const on = Math.sin(time * 14) > 0;
      this.police.blue[0].color.setHex(on ? 0x2a4cff : 0x0a0f30);
      this.police.blue[1].color.setHex(on ? 0x0a0f30 : 0x2a4cff);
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

    // taxi
    if (d.taxi) {
      if (!this.taxi) {
        this.taxi = makeVehicleModel("taxi", "#111214");
        this.group.add(this.taxi.root);
      }
      const t = d.taxi;
      const riding = t.phase === "riding" && p.mode === "drive";
      this.place(this.taxi, riding ? pos.x : t.x, riding ? pos.z : t.z, t.yaw, "taxi", 0, t.speed, dt);
      setModelLights(this.taxi, true, dark); // (vehicles)
      if (this.taxi.beam) {
        this.taxi.beam.visible = dark > 0.05;
        (this.taxi.beam.material as THREE.MeshBasicMaterial).opacity = 0.5 * dark;
      }
    } else if (this.taxi) {
      disposeModel(this.taxi);
      this.taxi = null;
    }

    // angry ski owner
    if (d.chaser) {
      const c = d.chaser;
      if (!this.chaser || this.chaserKey !== c.itemId) {
        if (this.chaser) this.chaser.root.removeFromParent();
        this.chaser = new Runner("#7a1820");
        this.group.add(this.chaser.root);
        this.chaserKey = c.itemId;
        this.chaserShoutT = 4;
        this.d.npcs.say(c.shout, c.x, w.heightAt(c.x, c.z) + 2.1, c.z);
      }
      this.chaser.root.position.set(c.x, w.heightAt(c.x, c.z), c.z);
      this.chaser.root.rotation.y = Math.atan2(-(p.x - c.x), -(p.z - c.z));
      this.chaser.pose(time * 11, c.t < 0.8 ? 0 : 1, c.t < 0.8);
      this.chaserShoutT -= dt;
      if (this.chaserShoutT <= 0 && !paused) {
        this.chaserShoutT = 4.5;
        const lines = ["SEIS! VARAS!", "Give them BACK!", "I know where your hotel is!", "Those are WAXED for tomorrow!", "Poliisi! Poliiisiii!"];
        this.d.npcs.say(lines[Math.floor(Math.random() * lines.length)], c.x, w.heightAt(c.x, c.z) + 2.1, c.z);
      }
    } else if (this.chaser) {
      this.chaser.root.removeFromParent();
      this.chaser = null;
      this.chaserKey = -1;
    }

    // evicted drivers running away
    for (let i = this.fleers.length - 1; i >= 0; i--) {
      const f = this.fleers[i];
      if (!paused) f.t += dt;
      const sp = f.t < 0.6 ? 0 : 4.5;
      f.x += f.dx * sp * dt;
      f.z += f.dz * sp * dt;
      f.r.root.position.set(f.x, w.heightAt(f.x, f.z), f.z);
      f.r.root.rotation.y = Math.atan2(-f.dx, -f.dz);
      f.r.pose(f.t * 11, sp > 0 ? 1 : 0, f.t > 0.6 && f.t < 2.5);
      if (f.t > 9) {
        f.r.root.removeFromParent();
        this.fleers.splice(i, 1);
      }
    }

    this.roost.update(paused ? 0 : dt); // (snowcar)
    // smoke puffs
    for (const pf of this.puffs) {
      if (!pf.s.visible) continue;
      pf.t += dt;
      const k = pf.t / pf.life;
      if (k >= 1) {
        pf.s.visible = false;
        continue;
      }
      pf.s.position.x += pf.vx * dt;
      pf.s.position.y += pf.vy * dt;
      pf.s.position.z += pf.vz * dt;
      pf.s.scale.setScalar(0.6 + k * 2.8);
      (pf.s.material as THREE.SpriteMaterial).opacity = 0.55 * (1 - k);
    }

    // the local car, for drawing remote passengers in it
    const om = cur ? this.models.get(cur.id) : undefined;
    // (seats sit a little lower in these models than in the simple remote boxes)
    // (passfix) see-through cabins: hips (pose root + 0.25 lift + 0.42) 0.3 m under the seat base, so heads (+ hats) stay
    // at headrest height under the roof; used for our own driver body and for remote passengers in this car
    const seatY = om?.shape?.seatY;
    this.ownPose =
      cur && om
        ? {
            x: om.root.position.x,
            y: om.root.position.y + (seatY !== undefined ? seatY - 0.97 : VEHICLE_SPECS[cur.kind].enclosed ? -0.15 : 0),
            z: om.root.position.z,
            yaw: cur.yaw,
            speed: cur.speed,
            kind: cur.kind,
            seatZ: om.shape?.seatZ,
          }
        : null; // (remotecar) seatZ

    // avatar: hidden inside cars, standing on the kick sled / sitting on the snowmobile
    this.rider = null; // (passfix)
    if (p.mode === "drive" && d.ride && d.current < 0) {
      avatar.visible = true; // (passfix) passenger: seen through the windows too (was hidden in enclosed vehicles)
      avatar.rotation.y = d.ride.yaw - p.yaw; // (sled) the avatar body is already drawn at p.yaw: net facing = the vehicle's
      if (d.ride.kind === "snowmobile")
        avatar.position.y += SLED_ANCHOR[1][0]; // (sled) up onto the seat (the sim seat is at track level)
      else {
        this.rider = { av: avatar, r: d.ride, pyaw: p.yaw }; // (passfix) seated like remote passengers (src/net/remotes.ts)
        this.seatRider();
      }
    } else if (p.mode === "drive") {
      if (cur && this.ownPose && seatY !== undefined && !this.hood && !cur.flip) {
        // (passfix) see-through cabin: at the wheel, where remote clients draw the driver (seat 0 + 0.25 lift, seated pose
        // in src/player/avatar.ts) and at the height our remote passengers sit in this model (ownPose)
        const o = this.ownPose;
        carSeat(o, 0, RIDER); // (remotecar) against this model's seat back
        avatar.visible = true;
        avatar.position.set(RIDER.x, o.y + RIDER.y + 0.25, RIDER.z);
        avatar.rotation.y = cur.yaw - p.yaw;
      } else if (!cur || VEHICLE_SPECS[cur.kind].enclosed || this.hood) avatar.visible = false;
      else {
        const m = this.models.get(cur.id);
        if (m) {
          if (cur.kind === "snowmobile")
            V3.set(0, SLED_ANCHOR[0][0], SLED_ANCHOR[0][1]); // (sled) the seat src/player/ridePose.ts poses for
          else V3.set(0, 0.05, cur.kind === "kicksled" ? 0.95 : 0.45);
          m.root.localToWorld(V3);
          avatar.position.copy(V3);
          avatar.rotation.y = cur.yaw - p.yaw; // (sled) was cur.yaw on top of the body's own p.yaw (rider faced 2 x yaw)
        }
      }
    }

    // brushing: snow flies, a brush sweeps, a progress ring fills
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
        this.puff(V3, (Math.random() - 0.5) * 2.5, 1.2 + Math.random(), (Math.random() - 0.5) * 2.5, 0.9);
      }
      const dirty = bv.buried ? Math.max(0, ((bv.snow ?? 0) - 0.35) / 0.65) : Math.max(bv.snow ?? 0, bv.screen ?? 0, bv.frost ?? 0);
      this.hud.setBrush(1 - dirty, bv.buried ? "Digging…" : (bv.screen ?? 0) > 0.05 || (bv.snow ?? 0) > 0.05 ? "Brushing…" : "Scraping the ice…");
    } else if ((d.pushing ?? -1) >= 0 && p.mode !== "drive") {
      // (crash) pushing a flipped vehicle back onto its wheels
      if (this.brush?.parent) this.brush.removeFromParent();
      const pv = d.vehicles.find((q) => q.id === d.pushing);
      this.hud.setBrush(pv?.flip?.push ?? 0, (d.pushHelpers ?? 0) > 0 ? `Heave… (${d.pushHelpers} helping)` : "Heave…");
      if (pv) avatar.rotation.y = Math.atan2(-(pv.x - pos.x), -(pv.z - pos.z));
    } else {
      if (this.brush?.parent) this.brush.removeFromParent();
      this.hud.setBrush(null);
    }
    const vis = cur && VEHICLE_SPECS[cur.kind].enclosed ? cur : null;
    this.hud.setVisibility(!!cur, this.hood, cur?.screen ?? 0, vis ? (vis.frost ?? 0) : 0, time, driveOf(s).leanOut ?? 0);

    if (!paused && cur) this.pushNpcs(s, cur, dt);
    this.hud.update(s);
  }

  /**
   * (passfix) Our body in its seat of the driver's vehicle, where src/net/remotes.ts draws passengers (seat + lift, seated
   * pose in src/player/avatar.ts). Runs in update() and again after the remote cars moved this frame (Net.afterRemotes),
   * so the body does not trail the car by a frame.
   */
  private seatRider(): void {
    const q = this.rider;
    if (!q) return;
    const c = this.net?.rideCar(q.r.driver) ?? q.r;
    carSeat(c, q.r.seat, RIDER); // (remotecar) the seat in the model drawn
    q.av.position.set(RIDER.x, c.y + RIDER.y + (q.r.kind === "kicksled" ? 0.35 : 0.25), RIDER.z);
    q.av.rotation.y = c.yaw - q.pyaw;
  }

  /** Passenger: follow the driver's car every frame; drop out if the driver leaves, vanishes or teleports. */
  private updateRide(s: SimState, dt: number, paused: boolean): void {
    const d = driveOf(s);
    const r = s.player.mode === "drive" && d.current < 0 ? d.ride : null;
    if (!r) {
      this.rideLostT = 0;
      this.rideOutSent = false;
      if (this.rideCam) {
        disposeModel(this.rideCam);
        this.rideCam = null;
        this.rideCamKind = "";
      }
      return;
    }
    const c = this.net?.rideCar(r.driver) ?? null;
    if (c && Math.hypot(c.x - r.x, c.z - r.z) < 30) {
      r.x = c.x;
      r.y = c.y;
      r.z = c.z;
      r.yaw = c.yaw;
      r.speed = c.speed;
      this.rideLostT = 0;
    } else if (!paused) {
      this.rideLostT += dt;
      if (this.rideLostT > 1.2 && !this.rideOutSent && this.cmds) {
        this.rideOutSent = true;
        r.speed = 0;
        const net = this.net;
        const there = net?.client.isOnline ? net.remotes.map.get(r.driver) : undefined;
        const why = !net?.client.isOnline
          ? "The connection dropped and so did your ride. You climb out."
          : !there
            ? `${r.nick} vanished into thin air (flew home?). You climb out of the empty ${rideName(r.kind)}.`
            : c || there.cur?.mode === "drive"
              ? `${r.nick} drove off without you. Rude. You're left standing in the snow.`
              : `${r.nick} got out, so you get out too.`;
        this.cmds.push({ type: "drive", cmd: { a: "hopOut", why } });
      }
    }
    // an invisible model of the driver's vehicle drives the chase camera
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
    // (banks) wheels / skis ride up onto snowbanks (same rule as the sim: sim/snowBank.ts vehicleBankRide)
    const H = (px: number, pz: number) => w.heightAt(px, pz) + (w.snowBankAt ? vehicleBankRide(kind, w.snowBankAt(px, pz)) : 0);
    const hf = H(x + fx * hl, z + fz * hl),
      hb = H(x - fx * hl, z - fz * hl);
    const hr = H(x + rx * hw, z + rz * hw),
      hL = H(x - rx * hw, z - rz * hw);
    const y = Math.max((hf + hb) / 2, (hr + hL) / 2, H(x, z) - 0.05);
    m.root.position.set(x, y, z);
    E.set(Math.atan2(hf - hb, hl * 2), yaw, Math.atan2(hr - hL, hw * 2), "YXZ");
    m.root.rotation.copy(E);
    for (const f of m.frontWheels) f.rotation.y = -steer * 0.5;
    if (m.wheelR > 0)
      for (const wh of m.wheels) {
        const spin = wh.getObjectByName("spin");
        // (snowcar) the driven wheels (FWD front, RWD rear, AWD all) turn faster than the ground when spinning
        const ws = SNOWCAR_ENABLED && wspin > 0 && (drv === 2 || (drv === 0) === m.frontWheels.includes(wh)) ? wspin * (speed < -0.3 ? -1 : 1) : 0;
        if (spin) spin.rotation.x -= ((speed + ws) / m.wheelR) * dt;
      }
  }

  private puff(at: THREE.Vector3, vx: number, vy: number, vz: number, life: number): void {
    const pf = this.puffs[this.puffI++ % this.puffs.length];
    pf.s.position.copy(at);
    pf.s.visible = true;
    pf.t = 0;
    pf.life = life * (0.7 + Math.random() * 0.6);
    pf.vx = vx;
    pf.vy = vy;
    pf.vz = vz;
    (pf.s.material as THREE.SpriteMaterial).color.setHex(0xf4f8ff);
  }

  private smoke(m: VehicleModel, damage: number, dt: number): void {
    const rate = damage >= 100 ? 14 : 3 + (damage - 50) * 0.15;
    if (Math.random() > rate * dt) return;
    const pf = this.puffs[this.puffI++ % this.puffs.length];
    V3.copy(m.engine);
    m.root.localToWorld(V3);
    pf.s.position.copy(V3);
    pf.s.visible = true;
    pf.t = 0;
    pf.life = 1.6 + Math.random();
    pf.vx = (Math.random() - 0.5) * 0.6;
    pf.vz = (Math.random() - 0.5) * 0.6;
    pf.vy = 1.1 + Math.random() * 0.6;
    (pf.s.material as THREE.SpriteMaterial).color.setHex(damage >= 100 ? 0x2a2b2e : 0x6a6d72);
  }

  /** Pedestrians dive aside; NPC traffic is solid. Mutates the sim vehicle like npcs.pushPlayer mutates the player. */
  private pushNpcs(s: SimState, v: VehicleState, dt: number): void {
    const sp = VEHICLE_SPECS[v.kind];
    const fx = -Math.sin(v.yaw),
      fz = -Math.cos(v.yaw);
    const spd = v.speed;
    this.dodgeT -= dt;
    // people / reindeer: src/drive/impacts.ts takes over when installed (run-overs, dodging)
    for (const b of this.peopleHandled ? [] : npcBodies(this.d.npcs)) {
      if (b.r > 1.2) continue; // vehicles are handled below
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
      // jump aside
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
    // NPC traffic: solid circles (src/drive/crash.ts does real two-way collisions instead when installed)
    if (this.trafficHandled) return;
    const r = sp.wid / 2;
    const off = Math.max(0, sp.len / 2 - r);
    for (const c of npcCars(this.d.npcs)) {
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

  // ---------------------------------------------------------------- camera

  /** Vehicle camera. Returns false when not driving (main.ts then runs the normal rig). */
  camera(
    s: SimState,
    pos: THREE.Vector3,
    mouse: { dx: number; dy: number; wheel: number },
    dt: number,
    time: number,
    blocked?: (x: number, z: number) => boolean,
  ): boolean {
    const p = s.player;
    const cam = this.d.camera;
    const d = driveOf(s);
    if (p.mode !== "drive") {
      if (this.wasDriving) {
        this.wasDriving = false;
        cam.fov = 65;
        cam.updateProjectionMatrix();
        this.d.rig.yaw = this.camYaw + this.orbit;
        this.d.rig.snap();
      }
      return false;
    }
    const v = currentVehicle(s);
    const ride = !v && d.ride ? d.ride : null;
    const m = v ? this.models.get(v.id) : ride ? this.rideCam : this.taxi;
    // (snowcar) the chase camera follows halfway between the body and where the car is actually going, so a slide shows
    const yaw = v ? v.yaw - (SNOWCAR_ENABLED ? THREE.MathUtils.clamp((v.slip ?? 0) * 0.5, -0.45, 0.45) : 0) : ride ? ride.yaw : (d.taxi?.yaw ?? p.yaw);
    const speed = v ? v.speed : ride ? ride.speed : (d.taxi?.speed ?? 0);
    if (!m) return false;
    if (!this.wasDriving) {
      this.wasDriving = true;
      this.camYaw = yaw;
      this.orbit = 0;
      this.camInit = false;
    }
    // mouse: orbit around the vehicle, springs back when idle
    this.orbit -= mouse.dx * 0.0025;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch + mouse.dy * 0.002, -0.1, 0.9);
    // wheel: zoom; scrolling in past the closest zoom switches to the hood camera, scrolling out leaves it
    if (mouse.wheel < 0 && v && this.zoom <= 0.61) this.hood = true;
    else if (mouse.wheel > 0 && this.hood) this.hood = false;
    else this.zoom = THREE.MathUtils.clamp(this.zoom * (1 + mouse.wheel * 0.1), 0.6, 2.5);
    this.idle = mouse.dx !== 0 || mouse.dy !== 0 ? 0 : this.idle + dt;
    if (this.idle > 1.2) this.orbit *= Math.exp(-2.5 * dt);
    let dy = yaw - this.camYaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.camYaw += dy * Math.min(1, dt * (speed < -1 ? 1.5 : 4));

    // speed FOV
    const fov = 65 + Math.min(24, Math.abs(speed) * 0.6);
    if (Math.abs(cam.fov - fov) > 0.05) {
      cam.fov += (fov - cam.fov) * Math.min(1, dt * 3);
      cam.updateProjectionMatrix();
    }
    const drunk = s.stats.intox / 100;
    const hood = this.hood && !!v;
    if (hood) {
      m.root.updateMatrixWorld();
      V3.copy(m.eye);
      m.root.localToWorld(V3);
      cam.position.copy(V3);
      const ly = yaw + this.orbit;
      V3b.set(V3.x - Math.sin(ly) * 10, V3.y - 0.6 + this.camPitch * -4 + 0.7, V3.z - Math.cos(ly) * 10);
      // follow the body pitch a little
      V3b.y += Math.sin(m.root.rotation.x) * 10;
      cam.lookAt(V3b);
      this.camInit = false;
    } else {
      const [baseDist, baseH] = m.cam;
      let dist = baseDist * this.zoom;
      const cy = this.camYaw + this.orbit;
      const sx = Math.sin(cy),
        sz = Math.cos(cy);
      if (blocked) {
        for (let i = 2; i <= 6; i++) {
          const dd = (dist * i) / 6;
          if (blocked(pos.x + sx * dd, pos.z + sz * dd)) {
            dist = Math.max(baseDist * 0.45, dd - dist / 6);
            break;
          }
        }
      }
      const by = m.root.position.y;
      let cx = pos.x + sx * dist;
      let cz = pos.z + sz * dist;
      let cyy = by + baseH * this.zoom + this.camPitch * dist * 0.6;
      if (drunk > 0.15) {
        const a = (drunk - 0.15) * 1.6;
        cx += Math.sin(time * 0.9) * a;
        cyy += Math.sin(time * 1.3 + 1) * a * 0.4;
        cz += Math.cos(time * 0.7) * a;
      }
      const ground = this.d.world.heightAt(cx, cz) + 0.8;
      if (cyy < ground) cyy = ground;
      if (!this.camInit) {
        this.camPos.set(cx, cyy, cz);
        this.camInit = true;
      } else {
        const k = 1 - Math.exp(-10 * dt);
        this.camPos.x += (cx - this.camPos.x) * k;
        this.camPos.y += (cyy - this.camPos.y) * k;
        this.camPos.z += (cz - this.camPos.z) * k;
        if (this.camPos.y < ground) this.camPos.y = ground;
      }
      cam.position.copy(this.camPos);
      const fx = -Math.sin(yaw),
        fz = -Math.cos(yaw);
      V3b.set(pos.x + fx * 3, by + 1.3, pos.z + fz * 3);
      cam.lookAt(V3b);
    }
    if (drunk > 0.1) {
      const roll = Math.sin(time * 0.6) * 0.6 + Math.sin(time * 1.7) * 0.4;
      cam.rotateZ(roll * (drunk - 0.1) * 0.3);
    }
    // (crash) short, subtle shake on impacts
    if (this.shake > 0.005) {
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

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

/** A snow brush with an ice scraper end (Finnish car essential). */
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
