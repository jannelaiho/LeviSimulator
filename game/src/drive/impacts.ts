import { climbBusy } from "../sim/climb";
import * as THREE from "three";
import type { World } from "../types";
import type { NpcSystem } from "../npc";
import type { Body } from "../npc/common";
import type { SimState, SimWorld } from "../sim";
import type { VehicleState } from "../sim/driveTypes";
import {
  deerThrowRider,
  flattened as flattenedSim,
  hitDeer,
  rideInto,
  playerBump,
  runOver,
  selfFalls,
  seriousCollision,
  skiCrash as skiCrashSim,
  smashProp,
  staggerFromBump,
  type DeerOutcome,
  type HitWhat,
} from "../sim/impacts";
import { VEHICLE_MASS } from "../sim/carCrash";
import { carProfile, type CarProxy } from "../npc/deerTumble";
import { segDist } from "../sim/dist";
import { crash } from "../sim/physics";
import { currentVehicle, driveOf, registerImpact, VEHICLE_SPECS } from "../sim/vehicle";
import { type Outline, outlineOf, type Pushed, pushOutline, roundsOf, type Standing } from "../sim/vehicleOutline";
import { remoteOutline } from "../net/remotes";
import { brawlState } from "../sim/brawl";
import type { SkierHit } from "../npc/skiers";
import { toast } from "../sim/state";
import { deed } from "../sim/deeds";
import { audio } from "../audio";
import type { Net } from "../net";
import { HIT_CAR, HIT_SKI, mountFromWire } from "../net/protocol";
import type { Avatar } from "../player/avatar";
import { YardSale } from "../player/yardSale";
import { KNOCK_SPEC, knockDist, PropPhysics } from "../world/propPhysics";
import type { Knockable, KnockKind } from "../world/props";
import { forestRegistry } from "../world/trees";
import { inTree } from "../world/trunks";
import { liftTowers } from "../world/lifts";
import { nearestOnSkis, SKI_END_R } from "../sim/skiReach";
import type { DriveSystem } from ".";
import { npcCars, type NpcCar } from "./npcBridge";
import { CrashFx } from "./crash";
import { mooseCarHit } from "../player/mooseGlue";
import { sledSim } from "../sledhill/simHook";
import { hangsFrom, ridesTogether } from "../tow/rope";
import { onXc } from "../sim/xc";
import { GETUP_GRACE_S, levelWithVehicle, mayHitAgain, playerDown } from "./trafficHit";
import { pick } from "../math.ts";

declare module "../sim/deeds" {
  interface Deeds {
    bus: true;
    groomer: true;
    runover: true;
  }
}

export interface ImpactDeps {
  scene: THREE.Scene;
  world: World;
  simWorld: SimWorld;
  npcs: NpcSystem;
  drive: DriveSystem;
  avatar: Avatar;
  getState: () => SimState;
}

const CAR_POW = ["STRIKE!", "KA-BLAM!", "TÖMPS!", "BOINK!", "HUMAN BOWLING!", "YEET!", "VAKUUTUS!", "KAPOW!", "WHUMP!"];
const DEER_POW = ["BOING!", "PORO!", "KLONK!", "*SNORT*"];
const SKI_POW = ["STRIKE!", "YARD SALE!", "KA-TUMBLE!", "BONK!", "TÖMPS!", "SPLAT!"];
const VICTIM = [
  "AAAAAAA!",
  "Mun polvi! (My knee!)",
  "Perkeleeeee!",
  "I'm flyyyyying!",
  "Äitiii! (Mummy!)",
  "Not again…",
  "My lonkero!!",
  "Vakuutus!! (Insurance!!)",
];
const KID_VICTIM = ["WHEEE!", "Again! AGAIN!", "Best. Holiday. EVER."];
const SKI_VICTIM = ["Hey! HEY!", "Anteeksi?! (Excuse me?!)", "My new skis!", "Watch where you're going!", "Oof!"];
const BYSTANDER = [
  "Poliisi! POLIISI!",
  "Did you see that?!",
  "Soitan 112! (Calling 112!)",
  "Hullu kuski! (Crazy driver!)",
  "Somebody film this!",
  "Ei voi olla totta… (Unbelievable…)",
  "Get the number plate!",
];
const SKI_BYSTANDER = ["Ouch!", "YARD SALE!", "Ski patrol!", "Hullu! (Madman!)", "10/10, would watch again", "Oho! (Whoa!)"];
const DODGE = ["Hullu!", "Whoa!", "Varo! (Watch out!)", "Perkele!", "*dives into snowbank*", "Get off the pavement!"];
const FREEZE = ["!?", "…eh?", "*deer in the headlights*", "Oh no."];
const NUDGE_DEER = ["Hey!", "Varo! (Careful!)", "*pushed aside by a reindeer*", "Moi?!", "Nice antlers. MOVE them."];
const NUDGE = ["Hey!", "Varo! (Careful!)", "I'm walking here!", "*taps on the bonnet*", "Moi?!"];
const PROP_POW: Record<KnockKind, string[]> = {
  bench: ["CRACK!", "KRAK!"],
  bin: ["KOLINA!", "BONG!", "CLANG!"],
  snowman: ["POOF!", "FLUMPH!", "R.I.P. FROSTY"],
  sign: ["BOINNG!", "TWANG!"],
  rack: ["KLANG!", "SKI-SPLOSION!"],
  fence: ["SNAP!", "CRACK!"],
  sledge: ["WHEE!", "BONK!"],
  heater: ["PLINK!", "BOINK!"],
  lamp: ["KLONK!", "TIMBERRR!", "BZZT!"],
};
const SKI_BUS = 2,
  GROOMER = 5;
const TRAFFIC_TEXT: Record<number, string> = {
  0: "A local in a rusty estate car flattens you. He waves.",
  1: "A taxi runs you over. The meter is still running.",
  [SKI_BUS]: "You got hit by the ski bus. Technically you're on it now.",
  3: "A snowmobile runs you over.",
  4: "The snowplough buries you in a perfect windrow.",
  [GROOMER]: "A piste groomer rolls over you. You're now corduroy.",
  6: 'The poliisi van knocks you over. "Oho. Sorry. …Are you drunk?"',
};
const LONE_CAR = ["A parked car slides into you. Nobody at the wheel.", "Hit by a parked car. Explain that to the insurance."];
const DRIVER_SHOUT = ["Katso eteesi! (Look where you're going!)", "PERKELE!", "Are you OK?! …OK good. IDIOT!", "Turisti…", "*honks angrily*"];
const EDGE = [
  "You caught an edge. The edge caught you back. YARD SALE!",
  "Faceplant! You now know how cold the snow is.",
  "Your ski tips crossed. Physics did the rest.",
  "Too much carving, not enough talent.",
];
const DEEP = ["Deep powder grabs your ski tips. A perfect forward somersault.", "Off-piste powder: 1, you: 0.", "Waist-deep snow. Your skis stop. You don't."];
const DRUNK_EDGE = ["Your skis went left. You went right. YARD SALE!", "You were skiing beautifully. In your head."];

/** Loose cars farther from the player than this knock nobody over. */
const LONE_M = 90;
const REACH_ROOM_M = 10;
function keepWithin(bodies: Body[], x: number, z: number, m: number): Body[] {
  let n = 0;
  for (const b of bodies) if (Math.abs(b.x - x) < m && Math.abs(b.z - z) < m) bodies[n++] = b;
  bodies.length = n;
  return bodies;
}

const N = new THREE.Vector3();
const HIT_BY_SKIER = [
  "A skier ploughs straight into you. Yard sale for two!",
  "Rental skis take you out from behind. STRIKE!",
  "Hit by a skier! Skis and apologies everywhere.",
  "A snowboarder cleans you up like a bowling pin.",
];
const PEOPLE_SKI = 7;
const SKI_POLE_REACH_M = 1.1;
const FALLEN_R_M = 0.55;
const SKI_HIT_M = 4;
const CAR_HIT = 5;

export interface RideHitter {
  rideBody(): { x: number; z: number; yaw: number; v: number; ds: number; air: number } | null;
  struck(tier: 0 | 1 | 2): void;
}
const RIDE_GALLOP = 7;
const RIDE_POW = ["PORO!", "BOINK!", "TÖMPS!", "*SNORT*", "STRIKE!"];
const DEER_SKIP = (b: Body): boolean => b.kind === "deer" || b.kind === "moose" || b.kind === "bear" || b.kind === "wild";

const TRAFFIC_HITS = 8;
export interface TrafficHit {
  t: number;
  type: number;
  source: "traffic" | "line";
  dist: number;
  dy: number;
  mode: string;
}

export class Impacts {
  readonly props: PropPhysics;
  readonly yard: YardSale;
  readonly crash: CrashFx;
  private net: Net | null = null;
  private time = 0;
  private bodies: Body[] = [];
  private near: Knockable[] = [];
  private hitT = new WeakMap<object, number>();
  private remoteHitT = new Map<number, number>();
  private dodge = new WeakMap<object, { t: number; ok: boolean }>();
  private sayT = 0;
  private trafficT = 0;
  private trafficHitT = new WeakMap<object, number>();
  private edgeT = 0;
  private treeT = 0;
  readonly stats = {
    runOver: 0,
    props: 0,
    skiCrashes: 0,
    flattened: 0,
    trees: 0,
    edges: 0,
    remote: 0,
    staggered: 0,
    dodged: 0,
    rideBumps: 0,
    rideSits: 0,
    rideDown: 0,
  };
  ride: RideHitter | null = null;
  readonly debug = { forest: forestRegistry, towers: liftTowers };
  readonly lastHits: TrafficHit[] = Array.from({ length: TRAFFIC_HITS }, () => ({ t: 0, type: 0, source: "traffic", dist: 0, dy: 0, mode: "" }));
  private hitCount = 0;

  constructor(private d: ImpactDeps) {
    this.props = new PropPhysics(d.scene, d.world);
    this.props.onLand = (kind, x, y, z) => {
      if (kind !== "snowman") audio.play(kind === "lamp" || kind === "sign" || kind === "rack" ? "clatter" : "thump", { x, y, z }, { gain: 0.5 });
    };
    this.yard = new YardSale(d.scene, d.world, d.avatar);
    this.yard.pow = (text, x, y, z, big) => d.npcs.pow(text, x, y, z, big);
    d.drive.peopleHandled = true;
    this.crash = new CrashFx({ scene: d.scene, world: d.world, npcs: d.npcs, drive: d.drive });
  }

  connectNet(net: Net): void {
    this.net = net;
    this.crash.connectNet(net);
    net.onImpactByPlayer = (kind, nick, ax, az, kmh) => this.hitByPlayer(kind, nick, ax, az, kmh);
  }

  update(s: SimState, dt: number, paused: boolean): void {
    const p = s.player;
    const xc = this.d.npcs.xcPlayerCollision;
    if (xc) xc.remoteN = 0;
    if (paused || dt <= 0) return;
    this.time += dt;
    this.sayT -= dt;
    this.trafficT -= dt;
    this.edgeT -= dt;
    this.treeT -= dt;
    this.props.update(dt, p.x, p.z);
    this.yard.update(s, dt, paused);
    this.crash.update(s, dt, paused);
    this.loneCars(s, dt);
    const { police, taxi } = driveOf(s);
    if (police) this.clearOfTrees(police, outlineOf("police", ""));
    if (taxi) this.clearOfTrees(taxi, outlineOf("taxi", ""));
    if (s.blackout || s.interior) return;
    this.remoteDeer();
    this.remotePeople(s, dt);
    this.npcSkiers(s);
    if (p.mode === "drive") {
      const v = currentVehicle(s);
      if (v) {
        this.carPeople(s, v, dt);
        this.carProps(s, v);
        this.carSolid(s, v);
        this.carRemotes(s, v);
      }
      return;
    }
    let riding = false;
    if (p.mode === "walk" && this.ride) {
      const rb = this.ride.rideBody();
      if (rb) {
        riding = true;
        this.ridePeople(s, rb, dt);
        this.rideRemotes(s, rb);
      }
    }
    if (p.mode === "walk" || p.mode === "ski" || p.mode === "crashed") this.traffic(s);
    if (p.mode === "ski") {
      this.skiPeople(s);
      if (p.mode === "ski") this.skiProps(s);
      if (p.mode === "ski") this.skiSolid(s);
      if (p.mode === "ski") this.skiRemotes(s);
      if (p.mode === "ski") this.edges(s, dt);
    } else if (p.mode === "crashed") {
      this.fallSolid(s);
    } else if (p.mode === "walk" && !riding) {
      this.skiPeople(s);
      this.skiRemotes(s);
      this.walkSolid(s);
    }
  }

  private skS: SimState | null = null;
  private npcSkiers(s: SimState): void {
    const sk = this.d.npcs.skierCol;
    const xc = this.d.npcs.xcPlayerCollision;
    let n = 0;
    if (this.net)
      for (const r of this.net.remotes.map.values()) {
        const c = r.cur;
        if (!r.visible || !c || c.interior || (c.mode !== "walk" && c.mode !== "ski" && c.mode !== "crashed")) continue;
        if (n >= sk.remote.length / 2) break;
        sk.remote[n * 2] = c.x;
        sk.remote[n * 2 + 1] = c.z;
        if (xc && n < xc.remote.length / 2) {
          xc.remote[n * 2] = c.x;
          xc.remote[n * 2 + 1] = c.z;
          xc.remoteSpeed[n] = c.speed;
        }
        n++;
      }
    sk.remoteN = n;
    if (xc) xc.remoteN = Math.min(n, xc.remote.length / 2);
    this.skS = s;
    sk.takeHits(this.onSkierHit);
  }
  private onSkierHit = (h: SkierHit): void => {
    const s = this.skS!;
    const p = s.player;
    this.hitT.set(h.b, this.time);
    if (s.blackout || s.interior || (p.mode !== "ski" && p.mode !== "walk" && p.mode !== "crashed")) return;
    const rel = Number.isFinite(h.rel) ? h.rel : 0;
    const ux = h.ux,
      uz = h.uz;
    if (seriousCollision("ski", rel)) {
      audio.play("thump", p, { gain: 0.9 });
      this.d.npcs.pow(pick(SKI_POW), p.x, p.y + 1.4, p.z, rel > 8);
      if (p.mode === "crashed" || selfFalls(rel, s.stats.intox / 100)) {
        this.flattened(s, this.d.simWorld, p.vx * 0.3 + h.vx * 0.55, p.vz * 0.3 + h.vz * 0.55, pick(HIT_BY_SKIER));
        this.stats.skiCrashes++;
        return;
      }
      p.vx = p.vx * 0.5 + ux * (1 + rel * 0.15);
      p.vz = p.vz * 0.5 + uz * (1 + rel * 0.15);
      staggerFromBump(s, ux, uz, rel);
      this.stats.staggered++;
      return;
    }
    audio.play("thump", p, { gain: 0.3 });
    const k = 0.6 + rel * 0.35;
    p.vx += ux * k;
    p.vz += uz * k;
    if (p.mode === "ski") p.wobble = Math.max(p.wobble ?? 0, 0.3 + rel * 0.08);
  };

  private skiCrash(s: SimState, into: string, vx: number, vz: number, person: boolean): boolean {
    this.yard.mute = 0.6;
    return skiCrashSim(s, into, vx, vz, person);
  }
  private flattened(s: SimState, w: SimWorld, vx: number, vz: number, text?: string): boolean {
    this.yard.mute = 0.6;
    return flattenedSim(s, w, vx, vz, text);
  }

  private recently(o: object, sec: number): boolean {
    const t = this.hitT.get(o);
    return t !== undefined && this.time - t < sec;
  }

  private lonePose = new Map<number, [number, number]>();
  private shovedByUs = new Set<number>();

  private loneCars(s: SimState, dt: number): void {
    const d = driveOf(s);
    const p = s.player;
    const cur = p.mode === "drive" ? currentVehicle(s) : null;
    const seen = new Set<number>();
    let bodies: Body[] | null = null;
    for (const q of d.vehicles) {
      if (q === cur) continue;
      seen.add(q.id);
      const lp = this.lonePose.get(q.id);
      let vx = 0,
        vz = 0;
      if (lp) {
        const mx = q.x - lp[0],
          mz = q.z - lp[1];
        if (dt > 0 && mx * mx + mz * mz < 9) {
          vx = mx / dt;
          vz = mz / dt;
        }
        lp[0] = q.x;
        lp[1] = q.z;
      } else this.lonePose.set(q.id, [q.x, q.z]);
      const spd = Math.hypot(vx, vz);
      if (q.loose) {
        if (!this.shovedByUs.has(q.id)) {
          for (const o of cur ? [cur, ...d.vehicles] : d.vehicles) {
            if (o === q || (o !== cur && !this.shovedByUs.has(o.id))) continue;
            const reach = (VEHICLE_SPECS[o.kind].len + VEHICLE_SPECS[q.kind].len) / 2 + 0.8;
            if (Math.abs(o.x - q.x) < reach && Math.abs(o.z - q.z) < reach && Math.hypot(o.x - q.x, o.z - q.z) < reach) {
              this.shovedByUs.add(q.id);
              break;
            }
          }
        }
      } else if (spd < 0.05) this.shovedByUs.delete(q.id);
      if (Math.abs(q.x - p.x) > LONE_M || Math.abs(q.z - p.z) > LONE_M) continue;
      const ours = this.shovedByUs.has(q.id);
      if (ours && q.loose) this.carProps(s, q);
      if (q.loose || q.rolling || q.air) this.clearOfTrees(q, outlineOf(q.kind, q.color));
      const [half, front, back] = outlineOf(q.kind, q.color);
      const mid = (front - back) / 2,
        long = (front + back) / 2;
      const fx = -Math.sin(q.yaw),
        fz = -Math.cos(q.yaw),
        rx = Math.cos(q.yaw),
        rz = -Math.sin(q.yaw);
      const reach = Math.max(front, back) + 1.3;
      bodies ??= keepWithin(this.d.npcs.hittables(this.bodies), p.x, p.z, LONE_M + REACH_ROOM_M);
      for (const b of bodies) {
        const dx = b.x - q.x,
          dz = b.z - q.z;
        if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
        if (b.fight?.mode === "air") continue;
        const lf = dx * fx + dz * fz - mid,
          lr = dx * rx + dz * rz;
        const hl = long + b.r,
          hw = half + b.r;
        if (Math.abs(lf) >= hl || Math.abs(lr) >= hw) continue;
        let nx: number, nz: number, k: number, tx: number, tz: number, tk: number;
        if (hl - Math.abs(lf) < hw - Math.abs(lr)) {
          const sg = Math.sign(lf) || 1;
          nx = fx * sg;
          nz = fz * sg;
          k = hl - Math.abs(lf) + 0.02;
          tx = rx * (Math.sign(lr) || 1);
          tz = rz * (Math.sign(lr) || 1);
          tk = hw - Math.abs(lr);
        } else {
          const sg = Math.sign(lr) || 1;
          nx = rx * sg;
          nz = rz * sg;
          k = hw - Math.abs(lr) + 0.02;
          tx = fx * (Math.sign(lf) || 1);
          tz = fz * (Math.sign(lf) || 1);
          tk = hl - Math.abs(lf);
        }
        const slide = Math.min(tk + 0.05, 1.4 * dt);
        b.x += nx * k + tx * slide;
        b.z += nz * k + tz * slide;
        const w = b as { mode?: number; dodge?: number };
        if (w.mode === 0 && typeof w.dodge === "number") w.dodge = Math.min(3.5, w.dodge + 3 * dt);
        const closing = vx * nx + vz * nz;
        if (closing >= CAR_HIT && b.fight?.mode !== "down" && !this.recently(b, 1.5)) this.loneHit(s, q, b, vx, vz, spd, ours);
      }
      if (
        spd >= CAR_HIT &&
        this.trafficT <= 0 &&
        (p.mode === "walk" || p.mode === "ski" || p.mode === "crashed") &&
        !s.blackout &&
        !s.interior &&
        !climbBusy(s)
      ) {
        const dx = p.x - q.x,
          dz = p.z - q.z;
        const lf = dx * fx + dz * fz - mid,
          lr = dx * rx + dz * rz;
        const hl = long + 0.6,
          hw = half + 0.6;
        if (Math.abs(lf) < hl && Math.abs(lr) < hw) {
          const pen = hl - Math.abs(lf) < hw - Math.abs(lr);
          const nx = pen ? fx * (Math.sign(lf) || 1) : rx * (Math.sign(lr) || 1);
          const nz = pen ? fz * (Math.sign(lf) || 1) : rz * (Math.sign(lr) || 1);
          if (vx * nx + vz * nz >= CAR_HIT) {
            this.trafficT = 3;
            this.flattened(s, this.d.simWorld, vx * 0.9 + nx * 1.5, vz * 0.9 + nz * 1.5, pick(LONE_CAR));
            this.d.npcs.pow(pick(CAR_POW), p.x, p.y + 1.4, p.z, spd > 8);
            audio.play("thump", p, { gain: 1 });
            this.stats.flattened++;
          }
        }
      }
    }
    for (const id of this.lonePose.keys()) if (!seen.has(id)) this.lonePose.delete(id);
    for (const id of this.shovedByUs) if (!seen.has(id)) this.shovedByUs.delete(id);
  }

  private loneHit(s: SimState, q: VehicleState, b: Body, vx: number, vz: number, spd: number, ours: boolean): void {
    this.hitT.set(b, this.time);
    const ux = vx / spd,
      uz = vz / spd;
    const animal = b.kind === "deer" || b.kind === "moose" || b.kind === "bear";
    const h = animal ? 0.35 : 0.85;
    const kick = (Math.random() - 0.5) * spd * 0.3;
    this.d.npcs.launch(
      b,
      ux * spd * h - uz * kick,
      animal ? 1.5 + spd * 0.08 : Math.min(11, 2.2 + spd * 0.42),
      uz * spd * h + ux * kick,
      animal ? 2 : 5 + Math.random() * 3,
    );
    if (q.loose) {
      q.vx *= animal ? 0.5 : 0.86;
      q.vz *= animal ? 0.5 : 0.86;
      q.speed = q.vx * -Math.sin(q.yaw) + q.vz * -Math.cos(q.yaw);
    }
    this.d.npcs.pow(animal ? pick(DEER_POW) : pick(CAR_POW), b.x, b.y + 1.3, b.z, spd > 8);
    audio.play("thump", b, { gain: 1 });
    if (!animal) this.d.npcs.say(b.kind === "kid" ? pick(KID_VICTIM) : pick(VICTIM), b.x, b.y + b.h + 0.6, b.z);
    this.d.npcs.panic(b.x, b.z, 28, BYSTANDER, b);
    this.stats.runOver++;
    if (!ours || b.kind === "bear") return;
    const what: HitWhat = animal ? "deer" : b.kind === "kid" ? "kid" : b.kind === "patrol" || b.kind === "bouncer" ? "patrol" : "person";
    runOver(s, what, spd * 3.6);
  }

  private carPeople(s: SimState, v: VehicleState, dt: number): void {
    const [half, front, back] = outlineOf(v.kind, v.color);
    const fx = -Math.sin(v.yaw),
      fz = -Math.cos(v.yaw);
    const spd = v.speed,
      aspd = Math.abs(spd);
    for (const b of this.d.npcs.hittables(this.bodies)) {
      const m = b.fight?.mode;
      if (m === "air" || m === "down") continue;
      const dx = b.x - v.x,
        dz = b.z - v.z;
      if (Math.abs(dx) > 30 || Math.abs(dz) > 30) continue;
      const along = dx * fx + dz * fz;
      const side = dx * -fz + dz * fx;
      const halfW = half + b.r;
      const inBox = along < front + b.r && along > -back - b.r && Math.abs(side) < halfW;
      if (inBox) {
        if (seriousCollision("vehicle", aspd) && !this.recently(b, 1.5)) {
          if (b.kind === "deer") this.carDeer(s, v, b);
          else this.runOverNpc(s, v, b);
          continue;
        }
        const dir = Math.sign(side) || 1;
        const k = halfW - Math.abs(side) + 0.05;
        b.x += -fz * dir * k;
        b.z += fx * dir * k;
        if (aspd > 0.6 && !this.recently(b, 3)) {
          this.hitT.set(b, this.time);
          this.d.npcs.bump(b, -fz * dir * 1.8, fx * dir * 1.8);
          if (this.sayT <= 0) {
            this.sayT = 1.5;
            this.d.npcs.say(pick(NUDGE), b.x, b.y + b.h + 0.3, b.z);
          }
        }
        continue;
      }
      const ahead = Math.max(1.5, aspd * 0.9);
      const inPath = (spd > 2 && along > 0 && along < front + ahead) || (spd < -1 && along < 0 && along > -back - 2);
      if (!inPath || Math.abs(side) > halfW + 0.3) continue;
      this.pathDodge(b, aspd, side, halfW, fx, fz, dt);
    }
  }

  private pathDodge(b: Body, aspd: number, side: number, halfW: number, fx: number, fz: number, dt: number): void {
    let dd = this.dodge.get(b);
    if (!dd || this.time - dd.t > 4) {
      const drunk = b.drunk ?? 0;
      let pOk = Math.min(0.9, Math.max(0.25, 1.05 - aspd / 22)) - drunk * 0.35;
      if (b.kind === "deer" || b.kind === "bear") pOk = 0.35;
      if (b.kind === "moose") pOk = 0.2;
      if (b.kind === "kid") pOk *= 0.7;
      dd = { t: this.time, ok: Math.random() < pOk };
      this.dodge.set(b, dd);
      this.stats.dodged += dd.ok ? 1 : 0;
      if (this.sayT <= 0 && aspd > 5) {
        this.sayT = 2.5;
        this.d.npcs.say(dd.ok ? pick(DODGE) : pick(FREEZE), b.x, b.y + b.h + 0.3, b.z);
      }
    }
    if (dd.ok) {
      const dir = Math.sign(side) || (Math.random() < 0.5 ? -1 : 1);
      const k = Math.min(halfW + 0.3 - Math.abs(side), 7 * dt);
      b.x += -fz * dir * k;
      b.z += fx * dir * k;
    }
  }

  private runOverNpc(s: SimState, v: VehicleState, b: Body): void {
    this.hitT.set(b, this.time);
    const fx = -Math.sin(v.yaw),
      fz = -Math.cos(v.yaw);
    const aspd = Math.abs(v.speed);
    const vl = Math.hypot(v.vx, v.vz);
    const ux = vl > 0.5 ? v.vx / vl : fx * Math.sign(v.speed || 1),
      uz = vl > 0.5 ? v.vz / vl : fz * Math.sign(v.speed || 1);
    if (b.kind === "moose") return void (this.stats.runOver++, mooseCarHit(this.d, s, v, b, aspd, ux, uz));
    const bear = b.kind === "bear";
    const deer = b.kind === "deer" || bear;
    const kick = (Math.random() - 0.5) * aspd * 0.3;
    const h = deer ? 0.35 : 0.85;
    this.d.npcs.launch(
      b,
      ux * aspd * h - uz * kick,
      deer ? 1.5 + aspd * 0.08 : Math.min(11, 2.2 + aspd * 0.42),
      uz * aspd * h + ux * kick,
      deer ? 2 : 5 + Math.random() * 3,
    );
    if (deer) {
      registerImpact(s, v, aspd * 0.8);
      v.vx *= 0.3;
      v.vz *= 0.3;
    } else {
      v.vx *= 0.86;
      v.vz *= 0.86;
      v.damage += 0.8 + aspd * 0.12;
    }
    v.speed = v.vx * fx + v.vz * fz;
    const big = aspd > 8;
    this.d.npcs.pow(deer ? pick(DEER_POW) : pick(CAR_POW), b.x, b.y + 1.3, b.z, big);
    audio.play("thump", b, { gain: 1 });
    audio.play("punch", b, { gain: 0.8, pitch: 0.7 });
    if (!deer) this.d.npcs.say(b.kind === "kid" ? pick(KID_VICTIM) : pick(VICTIM), b.x, b.y + b.h + 0.6, b.z);
    this.d.npcs.panic(b.x, b.z, 28, BYSTANDER, b);
    if (bear) {
      this.stats.runOver++;
      return;
    }
    const what: HitWhat = deer ? "deer" : b.kind === "kid" ? "kid" : b.kind === "patrol" || b.kind === "bouncer" ? "patrol" : "person";
    runOver(s, what, aspd * 3.6);
    this.stats.runOver++;
  }

  private carDeer(s: SimState, v: VehicleState, b: Body): void {
    this.hitT.set(b, this.time);
    const sp = VEHICLE_SPECS[v.kind];
    const fx = -Math.sin(v.yaw),
      fz = -Math.cos(v.yaw);
    const vl = Math.hypot(v.vx, v.vz);
    const sg = Math.sign(v.speed || 1);
    const ux = vl > 0.5 ? v.vx / vl : fx * sg,
      uz = vl > 0.5 ? v.vz / vl : fz * sg;
    const rel = Math.max(Math.abs(v.speed), vl);
    const kmh = rel * 3.6;
    const sled = v.kind === "snowmobile" || v.kind === "kicksled";
    const enclosed = sp.enclosed;
    const mCar = VEHICLE_MASS[v.kind] ?? 1400;
    const hb = v.kind === "kicksled" ? 0.25 : v.kind === "snowmobile" ? 0.45 : v.kind === "snowcat" ? 1.0 : 0.5;
    const prof = v.kind === "snowcat" ? [sp.len / 2, 2.6, -sp.len / 2, 2.6] : carProfile(v.kind, sp.len);
    const id = v.id;
    let cracked = !!v.cracked;
    const live = (): VehicleState | null => {
      const cv = currentVehicle(s);
      return cv && cv.id === id ? cv : null;
    };
    const res = this.d.npcs.deerHit(
      b,
      {
        ux,
        uz,
        rel,
        carMass: mCar,
        hb,
        car: (o: CarProxy) => {
          const q = driveOf(this.d.getState()).vehicles.find((x) => x.id === id);
          if (!q) return false;
          o.x = q.x;
          o.y = q.y;
          o.z = q.z;
          o.yaw = q.yaw;
          o.vx = q.vx;
          o.vz = q.vz;
          o.len = sp.len;
          o.wid = sp.wid;
          o.prof = prof;
          return true;
        },
        onCar: (jx, jz, glass) => {
          const q = live();
          if (!q) return;
          q.vx += jx / mCar;
          q.vz += jz / mCar;
          q.speed = q.vx * -Math.sin(q.yaw) + q.vz * -Math.cos(q.yaw);
          if (glass > 4.5 && kmh > 40 && enclosed && !cracked) {
            cracked = q.cracked = true;
            audio.play("shatter", { x: q.x + -Math.sin(q.yaw) * 0.6, y: q.y + 1.3, z: q.z + -Math.cos(q.yaw) * 0.6 }, { gain: 0.55, pitch: 1.1 });
          }
        },
      },
      v.x,
      v.z,
    );
    if (!res) return;
    this.stats.runOver++;
    const dv = res.J / mCar;
    const pvx = v.vx,
      pvz = v.vz;
    v.vx -= ux * dv;
    v.vz -= uz * dv;
    v.speed = v.vx * fx + v.vz * fz;
    const mu = res.J / (1.15 * Math.max(0.5, rel));
    const kJ = (0.5 * mu * rel * rel * (1 - 0.15 * 0.15)) / 1000;
    const at = { x: v.x + fx * sp.len * 0.5, y: v.y + 0.7, z: v.z + fz * sp.len * 0.5 };
    if (v.kind !== "snowcat" && v.kind !== "kicksled") {
      v.damage += kJ * (sled ? 1.2 : 0.9);
      const dent = v.dent ?? (v.dent = [0, 0, 0, 0]);
      dent[0] = Math.min(1, dent[0] + Math.min(0.9, kJ / 30));
      if (!sled) {
        const bumper = v.bumper ?? (v.bumper = [0, 0]);
        if (bumper[0] === 0 && kmh > 35) bumper[0] = 1;
      }
      if (enclosed && kmh >= 55 && !v.cracked) {
        cracked = v.cracked = true;
        audio.play("shatter", { x: at.x - fx * 1.2, y: v.y + 1.3, z: at.z - fz * 1.2 }, { gain: 0.6, delay: 0.08, pitch: 1.1 });
      }
      if (enclosed && kmh >= 62 && !v.airbag) {
        v.airbag = true;
        s.stats.energy = Math.max(0, s.stats.energy - 4);
        audio.play("airbag", at, { gain: 0.9, delay: 0.03 });
      }
    }
    audio.play("thump", at, { gain: Math.min(1.2, 0.5 + rel * 0.04), pitch: 0.65 });
    if (kmh > 30 && v.kind !== "kicksled") audio.play("crunch", at, { gain: Math.min(0.8, 0.2 + kmh / 200), variant: 0, pitch: 0.8 });
    else if (kmh <= 30) audio.play("clunk", at, { gain: 0.5, pitch: 0.8 });
    this.d.npcs.puffs.spawn(b.x, b.z, Math.min(1.5, 0.5 + rel / 10), ux * rel * 0.4, uz * rel * 0.4);
    this.d.drive.shake = Math.max(this.d.drive.shake, Math.min(0.45, kmh / 180));
    let outcome: DeerOutcome = res.down ? (kmh > 40 && !sled ? "bonnet" : "down") : "nudge";
    if (v.kind === "kicksled") outcome = "kick";
    // a snowmobile stops hard (it loses ~1/3 of its speed in a few ms); the rider is not strapped in
    if (v.kind === "snowmobile" && (kmh >= 35 || dv > 3.5)) {
      outcome = "thrown";
      deerThrowRider(s, this.d.simWorld, v, pvx * 0.8, pvz * 0.8, v.vx * 0.7, v.vz * 0.7);
      this.yard.mute = 0.6;
    }
    hitDeer(s, kmh, outcome);
  }

  private remoteDeer(): void {
    const net = this.net;
    if (!net) return;
    let any = false;
    for (const [, r] of net.remotes.map) if (r.visible && r.car && Math.abs(r.car.speed) > CAR_HIT) any = true;
    if (!any) return;
    const deer = this.d.npcs.hittables(this.bodies).filter((b) => b.kind === "deer" && !b.fight);
    if (!deer.length) return;
    for (const [id, r] of net.remotes.map) {
      const car = r.car;
      if (!r.visible || !car || Math.abs(car.speed) < CAR_HIT) continue;
      const sp = VEHICLE_SPECS[car.kind] ?? VEHICLE_SPECS.car;
      const fx = -Math.sin(car.yaw),
        fz = -Math.cos(car.yaw);
      for (const b of deer) {
        const dx = b.x - car.x,
          dz = b.z - car.z;
        if (Math.abs(dx) > 8 || Math.abs(dz) > 8) continue;
        const along = (dx * fx + dz * fz) * Math.sign(car.speed);
        const side = dx * -fz + dz * fx;
        if (along < 0 || along > sp.len / 2 + b.r || Math.abs(side) > sp.wid / 2 + b.r * 0.6) continue;
        if (this.recently(b, 1.5)) continue;
        this.hitT.set(b, this.time);
        const sg = Math.sign(car.speed);
        const prof = carProfile(car.kind, sp.len);
        const res = this.d.npcs.deerHit(
          b,
          {
            ux: fx * sg,
            uz: fz * sg,
            rel: Math.abs(car.speed),
            carMass: VEHICLE_MASS[car.kind] ?? 1400,
            hb: car.kind === "kicksled" ? 0.25 : car.kind === "snowmobile" ? 0.45 : 0.5,
            car: (o: CarProxy) => {
              const c = this.net?.remotes.map.get(id)?.car;
              if (!c) return false;
              o.x = c.x;
              o.y = this.d.world.heightAt(c.x, c.z);
              o.z = c.z;
              o.yaw = c.yaw;
              o.vx = -Math.sin(c.yaw) * c.speed;
              o.vz = -Math.cos(c.yaw) * c.speed;
              o.len = sp.len;
              o.wid = sp.wid;
              o.prof = prof;
              return true;
            },
          },
          car.x,
          car.z,
        );
        if (res) audio.play("thump", b, { gain: Math.min(1.1, 0.4 + Math.abs(car.speed) * 0.04), pitch: 0.65 });
      }
    }
  }

  /** last pose per remote driver (their cars carry no velocity on the wire: it comes from the pose change) */
  private remoteCarPose = new Map<number, { x: number; z: number; vx: number; vz: number }>();
  private static readonly NOT_LOOSE = { loose: false } as VehicleState;

  private remotePeople(s: SimState, dt: number): void {
    const net = this.net;
    if (!net) return;
    const p = s.player;
    let bodies: Body[] | null = null;
    const seen = new Set<number>();
    for (const [id, r] of net.remotes.map) {
      const rc = r.cur;
      const mt = !r.car && rc && rc.mode === "walk" && rc.veh === 0 && !rc.interior ? mountFromWire(rc.vcol) : null;
      const car = r.car ?? (mt && rc ? { x: rc.x, z: rc.z, yaw: rc.yaw, kind: "car" as const } : null);
      if (!r.visible || !car) continue;
      seen.add(id);
      let st = this.remoteCarPose.get(id);
      if (!st) this.remoteCarPose.set(id, (st = { x: car.x, z: car.z, vx: 0, vz: 0 }));
      const mx = car.x - st.x,
        mz = car.z - st.z;
      if (dt > 0 && mx * mx + mz * mz < 25) {
        const k = 1 - Math.exp(-12 * dt);
        st.vx += (mx / dt - st.vx) * k;
        st.vz += (mz / dt - st.vz) * k;
      } else st.vx = st.vz = 0;
      st.x = car.x;
      st.z = car.z;
      if (Math.abs(car.x - p.x) > 120 || Math.abs(car.z - p.z) > 120) continue;
      const spd = Math.hypot(st.vx, st.vz);
      const outline = mt ? null : remoteOutline(car.kind, rc?.vcol ?? 0);
      const half = outline ? outline[0] : 0.375 * mt!.scale,
        front = outline ? outline[1] : 0.85 * mt!.scale,
        back = outline ? outline[2] : front;
      if (mt && mt.hop) continue;
      const fx = -Math.sin(car.yaw),
        fz = -Math.cos(car.yaw);
      const along0 = st.vx * fx + st.vz * fz;
      bodies ??= this.d.npcs.hittables(this.bodies);
      for (const b of bodies) {
        if (b.kind === "deer") continue;
        const m = b.fight?.mode;
        if (m === "air" || m === "down") continue;
        const dx = b.x - car.x,
          dz = b.z - car.z;
        if (Math.abs(dx) > 30 || Math.abs(dz) > 30) continue;
        const along = dx * fx + dz * fz;
        const side = dx * -fz + dz * fx;
        const halfW = half + b.r;
        if (along < front + b.r && along > -back - b.r && Math.abs(side) < halfW) {
          if (mt) {
            if (!DEER_SKIP(b) && !this.recently(b, 1.5) && this.rideHitNpc(s, b, car.x, car.z, st.vx, st.vz, spd, -fz, fx, false) >= 0) continue;
          } else if (spd >= CAR_HIT && !this.recently(b, 1.5)) {
            this.loneHit(s, Impacts.NOT_LOOSE, b, st.vx, st.vz, spd, false);
            continue;
          }
          const dir = Math.sign(side) || 1;
          const k = halfW - Math.abs(side) + 0.05;
          b.x += -fz * dir * k;
          b.z += fx * dir * k;
          continue;
        }
        const ahead = Math.max(1.5, spd * 0.9);
        const inPath = (along0 > 2 && along > 0 && along < front + ahead) || (along0 < -1 && along < 0 && along > -back - 2);
        if (!inPath || Math.abs(side) > halfW + 0.3) continue;
        this.pathDodge(b, spd, side, halfW, fx, fz, dt);
      }
    }
    for (const id of this.remoteCarPose.keys()) if (!seen.has(id)) this.remoteCarPose.delete(id);
  }

  private carProps(s: SimState, v: VehicleState): void {
    const aspd = Math.abs(v.speed);
    if (aspd < 0.8) return;
    const outline = outlineOf(v.kind, v.color);
    const rounds = roundsOf(outline);
    const look = Math.max(0.3, aspd * 0.12) * (v.speed < 0 ? -1 : 1);
    this.props.near(v.x, v.z, Math.max(outline[1], outline[2]) + Math.abs(look) + 3, this.near);
    if (!this.near.length) return;
    const fx = -Math.sin(v.yaw),
      fz = -Math.cos(v.yaw);
    const vl = Math.hypot(v.vx, v.vz);
    const ux = vl > 0.3 ? v.vx / vl : fx,
      uz = vl > 0.3 ? v.vz / vl : fz;
    for (const k of this.near) {
      let hit = false;
      for (let i = 0; i < rounds.length && !hit; i += 3) {
        const along = rounds[i],
          right = rounds[i + 1];
        // the end that leads reaches as far as it goes before the next look
        const on = along * look > 0 ? along + look : along;
        hit = knockDist(k, v.x + fx * on - fz * right, v.z + fz * on + fx * right) < rounds[i + 2];
      }
      if (!hit) continue;
      if (!this.props.knock(k, ux, uz, aspd)) continue;
      const mass = KNOCK_SPEC[k.kind].mass * (v.kind === "snowcat" ? 0.1 : v.kind === "kicksled" ? 3 : 1);
      v.vx *= 1 - Math.min(0.8, mass);
      v.vz *= 1 - Math.min(0.8, mass);
      v.speed = v.vx * fx + v.vz * fz;
      if (k.kind === "lamp" || k.kind === "rack") registerImpact(s, v, aspd * 0.5);
      else v.damage += mass * 6;
      this.d.npcs.pow(pick(PROP_POW[k.kind]), k.x, k.y + 1.2, k.z, aspd > 8);
      audio.play(
        k.kind === "snowman" ? "land" : k.kind === "lamp" || k.kind === "bin" || k.kind === "sign" ? "clunk" : "thump",
        { x: k.x, y: k.y + 0.5, z: k.z },
        { gain: 0.9 },
      );
      if (k.kind === "lamp") audio.play("glass", { x: k.x, y: k.y + 5, z: k.z }, { gain: 0.6, delay: 0.5 });
      smashProp(s, k.kind, aspd * 3.6);
      this.stats.props++;
    }
  }

  /** Moves a vehicle out of tree trunks and lift pylons, which the walls of the world leave out. */
  private clearOfTrees(v: Standing, outline: Outline, pushed?: Pushed): void {
    pushOutline(v, outline, inTree, pushed);
  }

  private readonly trunkHit = { v: null as VehicleState | null, worst: 0, nx: 0, nz: 0 };
  private readonly onTrunk: Pushed = (nx, nz) => {
    const h = this.trunkHit,
      v = h.v!;
    const vn = v.vx * nx + v.vz * nz;
    if (vn >= 0) return;
    if (-vn > h.worst) {
      h.worst = -vn;
      h.nx = nx;
      h.nz = nz;
    }
    v.vx = (v.vx - 1.3 * vn * nx) * 0.7;
    v.vz = (v.vz - 1.3 * vn * nz) * 0.7;
  };

  private carSolid(s: SimState, v: VehicleState): void {
    const sp = VEHICLE_SPECS[v.kind];
    const h = this.trunkHit;
    h.v = v;
    h.worst = 0;
    this.clearOfTrees(v, outlineOf(v.kind, v.color), this.onTrunk);
    const { worst, nx: wnx, nz: wnz } = h;
    const fx = -Math.sin(v.yaw),
      fz = -Math.cos(v.yaw);
    if (worst > 0) {
      v.speed = v.vx * fx + v.vz * fz;
      registerImpact(s, v, worst, wnx, wnz);
      if (worst > 3 && this.treeT <= 0) {
        this.treeT = 1.5;
        const x = v.x + fx * sp.len * 0.5,
          z = v.z + fz * sp.len * 0.5,
          y = this.d.world.heightAt(x, z);
        this.d.npcs.pow(worst > 8 ? "KA-BONK!" : "BONK!", x, y + 1.5, z, worst > 8);
        audio.play("treeCrack", { x, y: y + 2, z }, { gain: 0.8 });
        audio.play("thump", { x, y, z }, { gain: 0.9 });
        if (worst > 6) this.d.npcs.say("*a tree's worth of snow lands on the roof*", x, y + 3, z);
        this.stats.trees++;
      }
    }
  }

  private carRemotes(s: SimState, v: VehicleState): void {
    const net = this.net;
    const aspd = Math.abs(v.speed);
    if (!net || aspd < CAR_HIT) return;
    const sp = VEHICLE_SPECS[v.kind];
    const fx = -Math.sin(v.yaw),
      fz = -Math.cos(v.yaw);
    for (const [id, r] of net.remotes.map) {
      const c = r.cur;
      if (r.muted || !r.visible || !c || c.interior || (c.mode !== "walk" && c.mode !== "ski" && c.mode !== "crashed")) continue;
      const dx = c.x - v.x,
        dz = c.z - v.z;
      const along = dx * fx + dz * fz,
        side = dx * -fz + dz * fx;
      if (Math.abs(along) > sp.len / 2 + 0.7 || Math.abs(side) > sp.wid / 2 + 0.6) continue;
      if (hangsFrom(net.remotes.map, net.selfId, id)) continue;
      const last = this.remoteHitT.get(id);
      if (last !== undefined && this.time - last < 2.5) continue;
      this.remoteHitT.set(id, this.time);
      net.sendImpact(id, HIT_CAR, aspd * 3.6);
      this.d.npcs.pow(pick(CAR_POW), c.x, r.head.y, c.z, true);
      audio.play("thump", c, { gain: 1 });
      v.vx *= 0.88;
      v.vz *= 0.88;
      v.speed = v.vx * fx + v.vz * fz;
      runOver(s, "player", aspd * 3.6);
      this.stats.remote++;
    }
  }

  private readonly cars: NpcCar[] = [];
  private traffic(s: SimState): void {
    const p = s.player;
    if (playerDown(p.mode, s.brawl?.downT ?? 0)) {
      this.trafficT = Math.max(this.trafficT, GETUP_GRACE_S);
      return;
    }
    if (this.trafficT > 0) return;
    if (climbBusy(s)) return;
    for (const c of npcCars(this.d.npcs, this.cars)) {
      if (Math.abs(c.v) < 1.2) continue;
      if (Math.abs(c.x - p.x) > 10 || Math.abs(c.z - p.z) > 10) continue;
      if (!mayHitAgain(this.trafficHitT.get(c), this.time)) continue;
      const cfx = -Math.sin(c.yaw),
        cfz = -Math.cos(c.yaw);
      const dx = p.x - c.x,
        dz = p.z - c.z;
      const along = dx * cfx + dz * cfz,
        side = dx * -cfz + dz * cfx;
      if (!levelWithVehicle(p.y, c.y, c.type, along)) continue;
      if (c.type === 3) {
        if (Math.abs(c.v) < 2.5 || along < -1.6 || along > 1.5 + 0.55 || Math.abs(side) > 0.55 + 0.3) continue;
        this.flattenedByTraffic(s, c, cfx, cfz, side);
        return;
      }
      if (c.box) {
        if (c.v < 1.2 || along < c.box[1] - 1.2 || along > c.box[1] + 0.55 || Math.abs(side) > c.box[0] + 0.3) continue;
        this.flattenedByTraffic(s, c, cfx, cfz, side);
        return;
      }
      const [half, front, back] = this.d.npcs.traffic.footprint(c);
      if (c.v < 0 && along > 0) continue;
      // wider than pushPlayer's 0.4 m, which has already moved them off the nose this frame
      if (along > front + 0.55 || along < -back - 0.35 || Math.abs(side) > half + 0.35) continue;
      this.flattenedByTraffic(s, c, cfx, cfz, side);
      return;
    }
  }

  private flattenedByTraffic(s: SimState, c: NpcCar, cfx: number, cfz: number, side: number): void {
    const p = s.player;
    const h = this.lastHits[this.hitCount++ % TRAFFIC_HITS];
    h.t = this.time;
    h.type = c.type;
    h.source = c.box ? "line" : "traffic";
    h.dist = Math.hypot(c.x - p.x, c.z - p.z);
    h.dy = p.y - c.y;
    h.mode = p.mode;
    this.trafficT = 3;
    this.trafficHitT.set(c, this.time);
    const sgn = Math.sign(side) || 1;
    const v = Number.isFinite(c.v) ? Math.abs(c.v) : 8;
    let vx = cfx * v * 0.9 + -cfz * sgn * 2.5,
      vz = cfz * v * 0.9 + cfx * sgn * 2.5;
    if (!Number.isFinite(vx) || !Number.isFinite(vz)) vx = vz = 0;
    if (this.flattened(s, this.d.simWorld, vx, vz, TRAFFIC_TEXT[c.type] ?? undefined)) {
      if (c.type === SKI_BUS) deed(s, "bus");
      else if (c.type === GROOMER) deed(s, "groomer");
    }
    this.d.npcs.pow(pick(CAR_POW), p.x, p.y + 1.4, p.z, true);
    audio.play("thump", p, { gain: 1 });
    audio.play("horn", { x: c.x, y: Number.isFinite(c.y) ? c.y : p.y, z: c.z }, { gain: 0.6 });
    this.d.npcs.say(pick(DRIVER_SHOUT), c.x, c.y + 2.2, c.z);
    c.v = 0;
    this.stats.flattened++;
  }

  private ridePeople(s: SimState, rb: NonNullable<ReturnType<RideHitter["rideBody"]>>, dt: number): void {
    const spd = Math.max(0, rb.v);
    const fx = -Math.sin(rb.yaw),
      fz = -Math.cos(rb.yaw);
    const len = 1.7 * rb.ds,
      wid = 0.75 * rb.ds;
    for (const b of this.d.npcs.hittables(this.bodies)) {
      if (DEER_SKIP(b)) continue;
      const m = b.fight?.mode;
      if (m === "air" || m === "down") continue;
      const dx = b.x - rb.x,
        dz = b.z - rb.z;
      if (Math.abs(dx) > 16 || Math.abs(dz) > 16) continue;
      const along = dx * fx + dz * fz;
      const side = dx * -fz + dz * fx;
      const halfW = wid / 2 + b.r;
      if (Math.abs(along) < len / 2 + b.r && Math.abs(side) < halfW) {
        if (rb.air > b.h * 0.6) continue;
        if (!this.recently(b, 1.5)) {
          const tier = this.rideHitNpc(s, b, rb.x, rb.z, fx * spd, fz * spd, spd, -fz, fx, true);
          if (tier >= 0) {
            this.ride!.struck(tier as 1 | 2);
            continue;
          }
          if (spd > 0.6 && !this.recently(b, 3)) {
            this.hitT.set(b, this.time);
            this.ride!.struck(0);
          }
        }
        const dir = Math.sign(side) || 1;
        const k = halfW - Math.abs(side) + 0.05;
        b.x += -fz * dir * k;
        b.z += fx * dir * k;
        continue;
      }
      if (spd < 1.2) continue;
      const ahead = Math.max(1.5, spd * 0.9);
      if (along <= 0 || along > len / 2 + ahead || Math.abs(side) > halfW + 0.3) continue;
      this.pathDodge(b, spd, side, halfW, fx, fz, dt);
    }
  }

  private rideHitNpc(s: SimState, b: Body, ox: number, oz: number, vx: number, vz: number, spd: number, sx: number, sz: number, ours: boolean): number {
    const ux = spd > 0.1 ? vx / spd : 0,
      uz = spd > 0.1 ? vz / spd : 0;
    const what: HitWhat = b.kind === "kid" ? "kid" : b.kind === "patrol" || b.kind === "bouncer" ? "patrol" : "person";
    if (!seriousCollision("ride", spd)) {
      if (spd < 0.6 || this.recently(b, 3)) return -1;
      this.hitT.set(b, this.time);
      const sd = (b.x - ox) * sx + (b.z - oz) * sz >= 0 ? 1 : -1;
      this.d.npcs.bump(b, ux * 0.8 + sx * sd * 1.2, uz * 0.8 + sz * sd * 1.2);
      this.stats.rideBumps++;
      if (this.sayT <= 0) {
        this.sayT = 1.5;
        this.d.npcs.say(pick(NUDGE_DEER), b.x, b.y + b.h + 0.3, b.z);
      }
      return -1;
    }
    this.hitT.set(b, this.time);
    const kick = (Math.random() - 0.5) * spd * 0.25;
    this.d.npcs.launch(b, ux * spd * 0.55 - uz * kick, Math.min(7, 1.6 + spd * 0.3), uz * spd * 0.55 + ux * kick, 4 + Math.random() * 2);
    this.d.npcs.pow(pick(RIDE_POW), b.x, b.y + 1.3, b.z, spd > 9);
    audio.play("thump", b, { gain: 0.9 });
    this.d.npcs.say(b.kind === "kid" ? pick(KID_VICTIM) : pick(VICTIM), b.x, b.y + b.h + 0.6, b.z);
    this.d.npcs.panic(b.x, b.z, 20, BYSTANDER, b);
    this.stats.rideDown++;
    if (ours) rideInto(s, what, 1);
    return 2;
  }

  private rideRemotes(s: SimState, rb: NonNullable<ReturnType<RideHitter["rideBody"]>>): void {
    const net = this.net;
    const spd = rb.v;
    if (!net || !seriousCollision("ride", spd) || rb.air > 1) return;
    const fx = -Math.sin(rb.yaw),
      fz = -Math.cos(rb.yaw);
    const len = 1.7 * rb.ds,
      wid = 0.75 * rb.ds;
    for (const [id, r] of net.remotes.map) {
      const c = r.cur;
      if (r.muted || !r.visible || !c || c.interior || (c.mode !== "walk" && c.mode !== "ski" && c.mode !== "crashed")) continue;
      if (c.mode === "walk" && mountFromWire(c.vcol)) continue;
      const dx = c.x - rb.x,
        dz = c.z - rb.z;
      const along = dx * fx + dz * fz,
        side = dx * -fz + dz * fx;
      if (Math.abs(along) > len / 2 + 0.4 || Math.abs(side) > wid / 2 + 0.4) continue;
      const last = this.remoteHitT.get(id);
      if (last !== undefined && this.time - last < 2.5) continue;
      this.remoteHitT.set(id, this.time);
      net.sendImpact(id, HIT_SKI, spd * 3.6);
      this.d.npcs.pow(pick(RIDE_POW), c.x, r.head.y, c.z, spd >= RIDE_GALLOP);
      audio.play("thump", c, { gain: 0.9 });
      toast(s, `Your reindeer ran into ${r.nick}. It is not sorry.`, "bad");
      this.ride!.struck(spd >= RIDE_GALLOP ? 2 : 1);
      this.stats.remote++;
      return;
    }
  }

  private skiSpeed(s: SimState): number {
    return Math.hypot(s.player.vx, s.player.vz);
  }

  private skiPeople(s: SimState): void {
    const p = s.player;
    const spd = this.skiSpeed(s);
    if (spd < 0.8) return;
    const look = Math.min(0.15, 0.6 / spd) * spd;
    const qx = p.x + (p.vx / spd) * look,
      qz = p.z + (p.vz / spd) * look;
    const xc = onXc(s) ? this.d.npcs.xcPlayerCollision : null;
    for (const b of this.d.npcs.hittablesNear(p.x, p.z, SKI_HIT_M, this.bodies)) {
      const m = b.fight?.mode;
      if (m === "air" || m === "down") continue;
      if (Math.abs(b.x - p.x) > SKI_HIT_M || Math.abs(b.z - p.z) > SKI_HIT_M) continue;
      if (xc?.owns(b)) continue;
      // small birds, squirrels and carcasses (src/npc/forestLife.ts hit bodies) don't take a skier down: they get out of the way
      if (b.kind === "wild" && (b.h <= 0.3 || b.r < 0.29)) continue;
      if (segDist(b.x, b.z, p.x, p.z, qx, qz) > 0.42 + b.r) continue;
      if (this.recently(b, 2)) continue;
      this.hitT.set(b, this.time);
      const deer = b.kind === "deer" || b.kind === "bear" || b.kind === "moose";
      if (seriousCollision("ski", spd)) {
        const f = deer ? 0.15 : 0.65;
        this.d.npcs.launch(b, p.vx * f, deer ? 0.8 : 2.2 + spd * 0.18, p.vz * f, deer ? 1 : 4 + Math.random() * 2);
        this.d.npcs.pow(deer ? pick(DEER_POW) : pick(SKI_POW), b.x, b.y + 1.4, b.z, spd > 9);
        audio.play("thump", b, { gain: 0.9 });
        if (!deer) this.d.npcs.say(b.kind === "kid" ? pick(KID_VICTIM) : pick(SKI_VICTIM), b.x, b.y + b.h + 0.6, b.z);
        this.d.npcs.panic(b.x, b.z, 16, SKI_BYSTANDER, b);
        const into = deer ? "deer" : b.kind === "patrol" ? "patrol" : "person";
        if (this.skiCrash(s, into, p.vx * (deer ? -0.15 : 0.45), p.vz * (deer ? -0.15 : 0.45), true)) this.stats.skiCrashes++;
        else this.stats.staggered++;
        return;
      }
      this.d.npcs.bump(b, p.vx * 0.6, p.vz * 0.6);
      p.vx *= 0.4;
      p.vz *= 0.4;
      if (this.sayT <= 0) {
        this.sayT = 1.5;
        this.d.npcs.say(pick(SKI_VICTIM), b.x, b.y + b.h + 0.3, b.z);
      }
    }
  }

  private skiProps(s: SimState): void {
    const p = s.player;
    const spd = this.skiSpeed(s);
    if (spd < 1) return;
    const look = Math.min(0.15 * spd, 0.8);
    const ux = p.vx / spd,
      uz = p.vz / spd;
    const qx = p.x + ux * look,
      qz = p.z + uz * look;
    this.props.near(p.x, p.z, look + 2, this.near);
    for (const k of this.near) {
      if (Math.min(knockDist(k, p.x, p.z), knockDist(k, qx, qz), knockDist(k, (p.x + qx) / 2, (p.z + qz) / 2)) > 0.4) continue;
      if (spd < PEOPLE_SKI) {
        if (k.kind === "lamp") this.pushOut(s, k.x, k.z, k.r + 0.4);
        continue;
      }
      const flies = k.kind === "snowman" || k.kind === "bin" || k.kind === "sign" || k.kind === "fence" || k.kind === "sledge";
      if (flies) this.props.knock(k, ux, uz, spd * 0.8);
      this.d.npcs.pow(pick(PROP_POW[k.kind]), k.x, k.y + 1.2, k.z, spd > 9);
      audio.play(k.kind === "snowman" ? "land" : "clunk", { x: k.x, y: k.y + 0.5, z: k.z }, { gain: 0.9 });
      const keep = flies ? 0.5 : -0.1;
      this.skiCrash(s, k.kind, p.vx * keep, p.vz * keep, false);
      this.stats.skiCrashes++;
      return;
    }
  }

  private glanceKey = NaN;
  private glanceT = -9;

  private skiSolid(s: SimState): void {
    const p = s.player;
    const spd = this.skiSpeed(s);
    const look = Math.min(0.15 * spd, 0.8);
    const ux = spd > 0.1 ? p.vx / spd : 0,
      uz = spd > 0.1 ? p.vz / spd : 0;
    const box: { hit: [number, number, number] | null } = { hit: null };
    const test = (tx: number, tz: number, tr: number) => {
      if (box.hit) return;
      if (segDist(tx, tz, p.x, p.z, p.x + ux * look, p.z + uz * look) < tr + 0.35) box.hit = [tx, tz, tr];
    };
    forestRegistry.current?.eachTrunk(p.x + ux * look * 0.5, p.z + uz * look * 0.5, look * 0.5 + 0.4, test);
    let tower = false;
    for (let i = 0; i < liftTowers.length && !box.hit; i += 3) {
      if (Math.abs(liftTowers[i] - p.x) > 5 || Math.abs(liftTowers[i + 1] - p.z) > 5) continue;
      test(liftTowers[i], liftTowers[i + 1], liftTowers[i + 2]);
      tower = !!box.hit;
    }
    if (!box.hit) {
      if (spd < PEOPLE_SKI) this.skiEnds(s);
      return;
    }
    const [tx, tz, tr] = box.hit;
    const R = tr + 0.35;
    const rx = p.x - tx,
      rz = p.z - tz;
    const b = rx * ux + rz * uz,
      c = rx * rx + rz * rz - R * R;
    const t = c <= 0 ? 0 : Math.max(0, -b - Math.sqrt(Math.max(0, b * b - c)));
    let nx = rx + ux * t,
      nz = rz + uz * t;
    const nl = Math.hypot(nx, nz) || 1;
    nx /= nl;
    nz /= nl;
    const headOn = Math.max(0, -(ux * nx + uz * nz));
    const vIn = spd * headOn;
    const key = tx * 7919 + tz;
    const recent = this.glanceKey === key && this.time - this.glanceT < 0.6;
    if (spd >= PEOPLE_SKI && ((headOn < 0.6 && vIn < 7.5) || recent)) {
      if (!recent) {
        const y = this.d.world.heightAt(tx, tz);
        audio.play(tower ? "clunk" : "thump", { x: tx, y: y + 1, z: tz }, { gain: 0.35 + 0.4 * headOn });
        const k = 0.92 - 0.35 * headOn;
        p.vx *= k;
        p.vz *= k;
        p.wobble = Math.max(p.wobble ?? 0, 0.35 + 0.6 * headOn);
      }
      this.glanceKey = key;
      this.glanceT = this.time;
      const into = p.vx * nx + p.vz * nz;
      if (into < 0) {
        p.vx -= nx * into * 1.25;
        p.vz -= nz * into * 1.25;
      }
      this.pushOut(s, tx, tz, tr + 0.4);
      return;
    }
    if (spd >= PEOPLE_SKI) {
      const y = this.d.world.heightAt(tx, tz);
      this.d.npcs.pow(tower ? "KLANNNG!" : pick(["BONK!", "THWACK!", "TÖMPS!", "TIMBER… no wait"]), tx, y + 1.8, tz, spd > 9);
      audio.play(tower ? "clunk" : "treeCrack", { x: tx, y: y + 1, z: tz }, { gain: 0.9 });
      audio.play("thump", p, { gain: 0.9 });
      if (!tower) this.d.npcs.say("*FLUMP* (the tree drops its snow on you)", tx, y + 3, tz);
      this.pushOut(s, tx, tz, tr + 0.45);
      this.skiCrash(s, tower ? "tower" : "tree", -ux * 1.2, -uz * 1.2, false);
      this.stats.trees++;
      this.stats.skiCrashes++;
    } else {
      this.pushOut(s, tx, tz, tr + 0.4);
      this.skiEnds(s);
    }
  }

  /** Every trunk, pylon and lamp pole within `r`, for whoever is pushed off all of them. */
  private eachPole(x: number, z: number, r: number, fn: (tx: number, tz: number, tr: number) => void): void {
    forestRegistry.current?.eachTrunk(x, z, r, fn);
    for (let i = 0; i < liftTowers.length; i += 3) {
      const far = r + liftTowers[i + 2];
      if (Math.abs(liftTowers[i] - x) < far && Math.abs(liftTowers[i + 1] - z) < far) fn(liftTowers[i], liftTowers[i + 1], liftTowers[i + 2]);
    }
  }

  private solidFor: SimState | null = null;
  private onSkis = { x: 0, z: 0 };

  private skiEnds(s: SimState): void {
    if (!s.player.grounded) return;
    this.solidFor = s;
    this.eachPole(s.player.x, s.player.z, SKI_POLE_REACH_M, this.offSkis);
  }

  private offSkis = (x: number, z: number, r: number): void => {
    const p = this.solidFor!.player;
    const d = nearestOnSkis(p, x, z, this.onSkis);
    const min = r + SKI_END_R;
    if (d >= min || d < 1e-4) return;
    const nx = (this.onSkis.x - x) / d,
      nz = (this.onSkis.z - z) / d;
    p.x += nx * (min - d);
    p.z += nz * (min - d);
    this.stopInto(p, nx, nz);
  };

  private fellFrom = { x: 0, z: 0, t: -9 };

  /** Whoever lies and slides ends at a tree. A long frame is walked through in short steps, so nobody slips past one. */
  private fallSolid(s: SimState): void {
    const p = s.player,
      from = this.fellFrom;
    const x = p.x,
      z = p.z;
    const moved = Math.hypot(x - from.x, z - from.z);
    const steps = this.time - from.t < 0.5 && moved < 12 ? Math.max(1, Math.ceil(moved / 0.4)) : 1;
    this.solidFor = s;
    for (let i = 1; i <= steps; i++) {
      const at = i / steps;
      const ax = steps > 1 ? from.x + (x - from.x) * at : x,
        az = steps > 1 ? from.z + (z - from.z) * at : z;
      p.x = ax;
      p.z = az;
      this.eachPole(ax, az, FALLEN_R_M, this.offFallen);
      if (p.x !== ax || p.z !== az) break;
    }
    from.x = p.x;
    from.z = p.z;
    from.t = this.time;
  }

  private offFallen = (x: number, z: number, r: number): void => this.pushOut(this.solidFor!, x, z, r + FALLEN_R_M);

  private skiRemotes(s: SimState): void {
    const net = this.net;
    const p = s.player;
    const spd = this.skiSpeed(s);
    if (!net || spd < 0.8) return;
    for (const [id, r] of net.remotes.map) {
      const c = r.cur;
      if (r.muted || !r.visible || !c || c.interior || (c.mode !== "walk" && c.mode !== "ski" && c.mode !== "crashed")) continue;
      if (Math.hypot(c.x - p.x, c.z - p.z) > 0.95) continue;
      if (ridesTogether(net.remotes.map, net.selfId, net.sledHost?.() ?? -1, net.towDriver?.() ?? -1, id)) continue;
      const last = this.remoteHitT.get(id);
      if (last !== undefined && this.time - last < 3) continue;
      const dx = c.x - p.x,
        dz = c.z - p.z;
      const d = Math.hypot(dx, dz) || 1;
      const own = (p.vx * dx + p.vz * dz) / d,
        theirs = (r.velocityX * dx + r.velocityZ * dz) / d;
      const bump = playerBump(spd, own, theirs);
      if (bump === "nudge") continue;
      this.remoteHitT.set(id, this.time);
      if (bump === "shove") {
        net.strikeId(id, "shove");
        p.vx -= (dx / d) * 0.9;
        p.vz -= (dz / d) * 0.9;
        this.d.npcs.pow("OOF", c.x, r.head.y, c.z, false);
        audio.play("thump", p, { gain: 0.35 });
      } else {
        net.sendImpact(id, HIT_SKI, spd * 3.6);
        this.d.npcs.pow(pick(SKI_POW), c.x, r.head.y, c.z, true);
        audio.play("thump", p, { gain: 0.9 });
        const fell = this.skiCrash(s, "person", p.vx * 0.4, p.vz * 0.4, true);
        const skis = p.mode === "ski" || p.mode === "crashed";
        const [did, both] = skis ? ["You skied into", "Yard sale for two!"] : ["You ran into", "You both go flying!"];
        toast(s, fell ? `${did} ${r.nick}. ${both}` : `${did} ${r.nick}.`, "bad");
        this.stats.remote++;
      }
      return;
    }
  }

  private edges(s: SimState, dt: number): void {
    const p = s.player;
    const spd = this.skiSpeed(s);
    if (!p.grounded || spd < 8 || this.edgeT > 0) return;
    if (sledSim.riding) return;
    this.d.world.normalAt(p.x, p.z, N);
    const steep = N.y < 0.92;
    const drunk = s.stats.intox / 100;
    let carve = 0,
      deep = 0;
    if (Math.abs(p.steer) > 0.75 && spd > 11) carve = 0.01 * (steep ? 2 : 1) * (spd / 12);
    if (!p.pisteId && !p.onRoad && spd > 9) deep = 0.018 * (spd / 12);
    const rate = (carve + deep) * (1 + drunk * drunk * 10);
    if (Math.random() >= rate * dt) return;
    this.edgeT = 8;
    const line = drunk > 0.45 && Math.random() < 0.6 ? pick(DRUNK_EDGE) : deep > carve ? pick(DEEP) : pick(EDGE);
    crash(s, line);
    p.vx *= deep > carve ? 0.35 : 0.7;
    p.vz *= deep > carve ? 0.35 : 0.7;
    brawlState(s).dignity = Math.max(0, brawlState(s).dignity - 3);
    this.stats.edges++;
  }

  private walkSolid(s: SimState): void {
    const p = s.player;
    this.solidFor = s;
    this.eachPole(p.x, p.z, 0.35, this.offFeet);
  }

  private offFeet = (x: number, z: number, r: number): void => this.pushOut(this.solidFor!, x, z, r + 0.35);

  private pushOut(s: SimState, x: number, z: number, min: number): void {
    const p = s.player;
    const dx = p.x - x,
      dz = p.z - z;
    const d = Math.hypot(dx, dz);
    if (d >= min) return;
    const nx = d > 1e-4 ? dx / d : 1,
      nz = d > 1e-4 ? dz / d : 0;
    p.x = x + nx * min;
    p.z = z + nz * min;
    this.stopInto(p, nx, nz);
  }

  private stopInto(p: SimState["player"], nx: number, nz: number): void {
    const vn = p.vx * nx + p.vz * nz;
    if (vn < 0) {
      p.vx -= vn * nx;
      p.vz -= vn * nz;
    }
  }

  private ridingNick(nick: string): boolean {
    for (const r of this.net?.remotes.map.values() ?? []) if (r.nick === nick && r.cur?.mode === "walk" && mountFromWire(r.cur.vcol)) return true;
    return false;
  }

  private afoot(nick: string): boolean {
    for (const r of this.net?.remotes.map.values() ?? []) if (r.nick === nick && r.cur?.mode === "walk" && !mountFromWire(r.cur.vcol)) return true;
    return false;
  }

  private hitByPlayer(kind: typeof HIT_CAR | typeof HIT_SKI, nick: string, ax: number, az: number, kmh: number): void {
    const s = this.d.getState();
    if (!s) return;
    const p = s.player;
    let dx = p.x - ax,
      dz = p.z - az;
    const d = Math.hypot(dx, dz) || 1;
    dx /= d;
    dz /= d;
    const v = Math.max(3, kmh / 3.6);
    const afoot = kind === HIT_SKI && this.afoot(nick);
    const did = afoot ? "ran into you" : "skied into you";
    if (kind === HIT_SKI && (p.mode === "ski" || p.mode === "walk") && !this.ridingNick(nick) && !selfFalls(v, s.stats.intox / 100)) {
      p.vx += dx * (1 + v * 0.15);
      p.vz += dz * (1 + v * 0.15);
      staggerFromBump(s, dx, dz, v);
      toast(s, `${nick} ${did}.`, "info");
      audio.play("thump", null, { gain: 0.6 });
      this.stats.staggered++;
      return;
    }
    if (kind === HIT_CAR) {
      const line = `${nick} ran you over!`;
      if (this.flattened(s, this.d.simWorld, dx * (4 + v * 0.6), dz * (4 + v * 0.6), line)) deed(s, "runover");
    } else if (this.ridingNick(nick)) this.flattened(s, this.d.simWorld, dx * v * 0.5, dz * v * 0.5, `${nick} rode you down on a reindeer.`);
    else this.flattened(s, this.d.simWorld, dx * v * 0.5, dz * v * 0.5, `${nick} ${did}. ${afoot ? "Down you both go!" : "Yard sale for two!"}`);
    this.d.npcs.pow(kind === HIT_CAR ? pick(CAR_POW) : pick(SKI_POW), p.x, p.y + 1.4, p.z, true);
    audio.play("thump", null, { gain: 1 });
    audio.play("tumble", null, { gain: 0.7, delay: 0.15 });
    this.stats.flattened++;
  }
}
