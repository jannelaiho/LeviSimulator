/**
 * Crashing into people and things (slapstick: nobody dies).
 *
 *  - Driving into pedestrians / skiers / reindeer launches them (src/npc/fight.ts "air"), they land, see
 *    stars, then get up angry or flee; bystanders panic and shout for the poliisi (drive heat).
 *  - Driving into street furniture knocks it over (src/world/propPhysics.ts); trees and lift towers are solid.
 *  - Driving into other players (multiplayer) sends a HIT_CAR; skiing into them sends HIT_SKI.
 *  - NPC traffic flattens the walking / skiing player.
 *  - Skiing fast into people, props, trees or lift towers is a crash (both go down); catching an edge /
 *    deep off-piste snow can faceplant you (drunk: much more). src/player/yardSale.ts scatters the gear.
 *
 * Consequences (heat, fun, dignity, toasts) are in src/sim/impacts.ts.
 *
 * main.ts:  const impacts = new Impacts({ scene, world, simWorld, npcs, drive, avatar });
 *           impacts.connectNet(net);
 *           frame: impacts.update(state, dt, paused)   (after drive.update)
 */
import * as THREE from "three";
import type { World } from "../types";
import type { NpcSystem } from "../npc";
import type { Body } from "../npc/common";
import type { SimState, SimWorld } from "../sim";
import type { VehicleState } from "../sim/driveTypes";
import { flattened as flattenedSim, runOver, skiCrash as skiCrashSim, smashProp, type HitWhat } from "../sim/impacts";
import { crash } from "../sim/physics";
import { currentVehicle, registerImpact, VEHICLE_SPECS } from "../sim/vehicle";
import { brawlState } from "../sim/brawl";
import { toast } from "../sim/state";
import { audio } from "../audio";
import type { Net } from "../net";
import { HIT_CAR, HIT_SKI } from "../net/protocol";
import type { Avatar } from "../player/avatar";
import { YardSale } from "../player/yardSale";
import { KNOCK_SPEC, knockDist, PropPhysics } from "../world/propPhysics";
import type { Knockable, KnockKind } from "../world/props";
import { forestRegistry } from "../world/trees";
import { liftTowers } from "../world/lifts";
import type { DriveSystem } from ".";
import { npcCars, type NpcCar } from "./npcBridge";
import { CrashFx } from "./crash";

export interface ImpactDeps {
  scene: THREE.Scene;
  world: World;
  simWorld: SimWorld;
  npcs: NpcSystem;
  drive: DriveSystem;
  avatar: Avatar;
  getState: () => SimState;
}

const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];

const CAR_POW = ["STRIKE!", "KA-BLAM!", "TÖMPS!", "BOINK!", "HUMAN BOWLING!", "YEET!", "VAKUUTUS!", "KAPOW!", "WHUMP!"];
const DEER_POW = ["BOING!", "PORO!", "KLONK!", "*SNORT*"];
const SKI_POW = ["STRIKE!", "YARD SALE!", "KA-TUMBLE!", "BONK!", "TÖMPS!", "SPLAT!"];
const VICTIM = ["AAAAAAA!", "Mun polvi! (My knee!)", "Perkeleeeee!", "I'm flyyyyying!", "Äitiii! (Mummy!)", "Not again…", "My lonkero!!", "Vakuutus!! (Insurance!!)"];
const KID_VICTIM = ["WHEEE!", "Again! AGAIN!", "Best. Holiday. EVER."];
const SKI_VICTIM = ["Hey! HEY!", "Anteeksi?! (Excuse me?!)", "My new skis!", "Watch where you're going!", "Oof!"];
const BYSTANDER = [
  "Poliisi! POLIISI!", "Did you see that?!", "Soitan 112! (Calling 112!)", "Hullu kuski! (Crazy driver!)", "Somebody film this!",
  "Ei voi olla totta… (Unbelievable…)", "Get the number plate!",
];
const SKI_BYSTANDER = ["Ouch!", "YARD SALE!", "Ski patrol!", "Hullu! (Madman!)", "10/10, would watch again", "Oho! (Whoa!)"];
const DODGE = ["Hullu!", "Whoa!", "Varo! (Watch out!)", "Perkele!", "*dives into snowbank*", "Get off the pavement!"];
const FREEZE = ["!?", "…eh?", "*deer in the headlights*", "Oh no."];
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
/** NPC vehicle type -> what ran you over */
const TRAFFIC_TEXT: Record<number, string> = {
  0: "A local in a rusty estate car flattens you. He waves. Apologetically. Ish.",
  1: "A taxi runs you over. The meter was running. It still is.",
  2: "You got hit by the ski bus. Technically you're on it now.",
  3: "A snowmobile runs you over. Two-stroke smoke and humiliation.",
  4: "The snowplough buries you in a perfect windrow. Very efficient.",
  5: "A piste groomer rolls over you. You're now corduroy.",
  6: "The poliisi van knocks you over. \"Oho. Sorry. …Are you drunk?\"",
};
const DRIVER_SHOUT = ["Katso eteesi! (Look where you're going!)", "PERKELE!", "Are you OK?! …OK good. IDIOT!", "Turisti…", "*honks angrily*"];
const EDGE = [
  "You caught an edge. The edge caught you back. YARD SALE!",
  "Faceplant! You now know exactly how cold Levi's snow is.",
  "Your ski tips crossed. Physics did the rest.",
  "Too much carving, not enough talent. You cartwheel down the piste.",
];
const DEEP = [
  "Deep powder grabs your ski tips. A perfect forward somersault. Splat.",
  "Off-piste powder: 1, you: 0. You're buried up to the goggles.",
  "The snow here is waist-deep. Your skis stop. You don't.",
];
const DRUNK_EDGE = [
  "Your skis went left. You went right. Alcohol went everywhere. YARD SALE!",
  "You were skiing beautifully. In your head. Out here you're upside down.",
];

const N = new THREE.Vector3();
const PEOPLE_SKI = 4.2; // m/s (~15 km/h): above this skiing into something is a crash
const CAR_HIT = 2.2; // m/s (~8 km/h): below this a car just nudges people

export class Impacts {
  readonly props: PropPhysics;
  readonly yard: YardSale;
  /** (crash) car crash effects, NPC traffic collisions, damage looks (src/drive/crash.ts) */
  readonly crash: CrashFx;
  private net: Net | null = null;
  private time = 0;
  private bodies: Body[] = [];
  private near: Knockable[] = [];
  /** last hit time per body / remote id (no double hits) */
  private hitT = new WeakMap<object, number>();
  private remoteHitT = new Map<number, number>();
  /** per-body dodge decision when a car comes at them */
  private dodge = new WeakMap<object, { t: number; ok: boolean }>();
  private sayT = 0;
  private trafficT = 0;
  private edgeT = 0;
  private treeT = 0;
  /** counters (tests / debug) */
  readonly stats = { runOver: 0, props: 0, skiCrashes: 0, flattened: 0, trees: 0, edges: 0, remote: 0 };
  /** debug handles (tests) */
  readonly debug = { forest: forestRegistry, towers: liftTowers };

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

  /** Per render frame, after drive.update(). */
  update(s: SimState, dt: number, paused: boolean): void {
    const p = s.player;
    if (paused || dt <= 0) return;
    this.time += dt;
    this.sayT -= dt;
    this.trafficT -= dt;
    this.edgeT -= dt;
    this.treeT -= dt;
    this.props.update(dt, p.x, p.z);
    this.yard.update(s, dt, paused);
    this.crash.update(s, dt, paused);
    if (s.blackout || s.interior) return;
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
    if (p.mode === "walk" || p.mode === "ski" || p.mode === "crashed") this.traffic(s);
    if (p.mode === "ski") {
      this.skiPeople(s);
      if (p.mode === "ski") this.skiProps(s);
      if (p.mode === "ski") this.skiSolid(s);
      if (p.mode === "ski") this.skiRemotes(s);
      if (p.mode === "ski") this.edges(s, dt);
    } else if (p.mode === "walk") this.walkSolid(s);
  }

  private skiCrash(s: SimState, into: string, vx: number, vz: number, person: boolean): void {
    this.yard.mute = 0.6;
    skiCrashSim(s, into, vx, vz, person);
  }
  private flattened(s: SimState, w: SimWorld, vx: number, vz: number, text?: string): void {
    this.yard.mute = 0.6;
    flattenedSim(s, w, vx, vz, text);
  }

  private recently(o: object, sec: number): boolean {
    const t = this.hitT.get(o);
    return t !== undefined && this.time - t < sec;
  }

  // ---------------------------------------------------------------- car vs people

  private carPeople(s: SimState, v: VehicleState, dt: number): void {
    const sp = VEHICLE_SPECS[v.kind];
    const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
    const spd = v.speed, aspd = Math.abs(spd);
    for (const b of this.d.npcs.hittables(this.bodies)) {
      const m = b.fight?.mode;
      if (m === "air" || m === "down") continue;
      const dx = b.x - v.x, dz = b.z - v.z;
      if (Math.abs(dx) > 30 || Math.abs(dz) > 30) continue;
      const along = dx * fx + dz * fz;
      const side = dx * -fz + dz * fx;
      const halfW = sp.wid / 2 + b.r;
      const inBox = Math.abs(along) < sp.len / 2 + b.r && Math.abs(side) < halfW;
      if (inBox) {
        if (aspd >= CAR_HIT && !this.recently(b, 1.5)) {
          this.runOverNpc(s, v, b);
          continue;
        }
        // nudge: step out of the way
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
      // coming at them: most jump aside, some freeze (drunk, kids, reindeer, too fast to react)
      const ahead = Math.max(1.5, aspd * 0.9);
      const inPath = (spd > 2 && along > 0 && along < sp.len / 2 + ahead) || (spd < -1 && along < 0 && along > -sp.len / 2 - 2);
      if (!inPath || Math.abs(side) > halfW + 0.3) continue;
      let dd = this.dodge.get(b);
      if (!dd || this.time - dd.t > 4) {
        const drunk = b.drunk ?? 0;
        let pOk = Math.min(0.9, Math.max(0.25, 1.05 - aspd / 22)) - drunk * 0.35;
        if (b.kind === "deer") pOk = 0.35;
        if (b.kind === "kid") pOk *= 0.7;
        dd = { t: this.time, ok: Math.random() < pOk };
        this.dodge.set(b, dd);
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
  }

  private runOverNpc(s: SimState, v: VehicleState, b: Body): void {
    this.hitT.set(b, this.time);
    const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
    const aspd = Math.abs(v.speed);
    const vl = Math.hypot(v.vx, v.vz);
    const ux = vl > 0.5 ? v.vx / vl : fx * Math.sign(v.speed || 1), uz = vl > 0.5 ? v.vz / vl : fz * Math.sign(v.speed || 1);
    const deer = b.kind === "deer";
    const kick = (Math.random() - 0.5) * aspd * 0.3;
    const h = deer ? 0.35 : 0.85;
    this.d.npcs.launch(b, ux * aspd * h - uz * kick, deer ? 1.5 + aspd * 0.08 : Math.min(11, 2.2 + aspd * 0.42), uz * aspd * h + ux * kick, deer ? 2 : 5 + Math.random() * 3);
    // the car: people slow it a bit, a reindeer is like hitting a fridge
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
    const what: HitWhat = deer ? "deer" : b.kind === "kid" ? "kid" : b.kind === "patrol" || b.kind === "bouncer" ? "patrol" : "person";
    runOver(s, what, aspd * 3.6);
    this.stats.runOver++;
  }

  // ---------------------------------------------------------------- car vs props / trees / towers / players

  /** Points along the car's centre line (incl. a look-ahead in the driving direction) and their radius. */
  private carPoints(v: VehicleState, look: number): number[] {
    const sp = VEHICLE_SPECS[v.kind];
    const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
    const r = sp.wid / 2;
    const half = Math.max(0, sp.len / 2 - r);
    const dir = v.speed >= 0 ? 1 : -1;
    const out = [-half, 0, half].map((o) => [v.x + fx * o, v.z + fz * o]).flat();
    out.push(v.x + fx * dir * (half + look), v.z + fz * dir * (half + look));
    return out;
  }

  private carProps(s: SimState, v: VehicleState): void {
    const aspd = Math.abs(v.speed);
    if (aspd < 0.8) return;
    const sp = VEHICLE_SPECS[v.kind];
    const look = Math.max(0.3, aspd * 0.12);
    const pts = this.carPoints(v, look);
    const r = sp.wid / 2;
    this.props.near(v.x, v.z, sp.len / 2 + look + 3, this.near);
    if (!this.near.length) return;
    const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
    const vl = Math.hypot(v.vx, v.vz);
    const ux = vl > 0.3 ? v.vx / vl : fx, uz = vl > 0.3 ? v.vz / vl : fz;
    for (const k of this.near) {
      let hit = false;
      for (let i = 0; i < pts.length && !hit; i += 2) hit = knockDist(k, pts[i], pts[i + 1]) < r;
      if (!hit) continue;
      if (!this.props.knock(k, ux, uz, aspd)) continue;
      const mass = KNOCK_SPEC[k.kind].mass * (v.kind === "snowcat" ? 0.1 : v.kind === "kicksled" ? 3 : 1);
      v.vx *= 1 - Math.min(0.8, mass);
      v.vz *= 1 - Math.min(0.8, mass);
      v.speed = v.vx * fx + v.vz * fz;
      if (k.kind === "lamp" || k.kind === "rack") registerImpact(s, v, aspd * 0.5);
      else v.damage += mass * 6;
      this.d.npcs.pow(pick(PROP_POW[k.kind]), k.x, k.y + 1.2, k.z, aspd > 8);
      audio.play(k.kind === "snowman" ? "land" : k.kind === "lamp" || k.kind === "bin" || k.kind === "sign" ? "clunk" : "thump", { x: k.x, y: k.y + 0.5, z: k.z }, { gain: 0.9 });
      if (k.kind === "lamp") audio.play("glass", { x: k.x, y: k.y + 5, z: k.z }, { gain: 0.6, delay: 0.5 });
      smashProp(s, k.kind, aspd * 3.6);
      this.stats.props++;
    }
  }

  /** Trees and lift towers: solid, like buildings. */
  private carSolid(s: SimState, v: VehicleState): void {
    const sp = VEHICLE_SPECS[v.kind];
    const r = sp.wid / 2;
    const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
    const pts = this.carPoints(v, 0);
    pts.length = 6; // no look-ahead for solid things
    let worst = 0, wnx = 0, wnz = 0;
    const push = (tx: number, tz: number, tr: number) => {
      for (let i = 0; i < pts.length; i += 2) {
        const dx = pts[i] - tx, dz = pts[i + 1] - tz;
        const min = r + tr;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min || d2 < 1e-6) continue;
        const dd = Math.sqrt(d2);
        const nx = dx / dd, nz = dz / dd;
        v.x += nx * (min - dd);
        v.z += nz * (min - dd);
        for (let j = 0; j < pts.length; j += 2) {
          pts[j] += nx * (min - dd);
          pts[j + 1] += nz * (min - dd);
        }
        const vn = v.vx * nx + v.vz * nz;
        if (vn < 0) {
          if (-vn > worst) {
            wnx = nx;
            wnz = nz;
          }
          worst = Math.max(worst, -vn);
          v.vx -= 1.3 * vn * nx;
          v.vz -= 1.3 * vn * nz;
          v.vx *= 0.7;
          v.vz *= 0.7;
        }
      }
    };
    const f = forestRegistry.current;
    if (f) f.eachTrunk(v.x, v.z, sp.len / 2 + 0.5, push);
    for (let i = 0; i < liftTowers.length; i += 3) {
      if (Math.abs(liftTowers[i] - v.x) > 8 || Math.abs(liftTowers[i + 1] - v.z) > 8) continue;
      push(liftTowers[i], liftTowers[i + 1], liftTowers[i + 2]);
    }
    if (worst > 0) {
      v.speed = v.vx * fx + v.vz * fz;
      registerImpact(s, v, worst, wnx, wnz);
      if (worst > 3 && this.treeT <= 0) {
        this.treeT = 1.5;
        const x = v.x + fx * sp.len * 0.5, z = v.z + fz * sp.len * 0.5, y = this.d.world.heightAt(x, z);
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
    const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
    for (const [id, r] of net.remotes.map) {
      const c = r.cur;
      if (!r.visible || !c || c.interior || (c.mode !== "walk" && c.mode !== "ski" && c.mode !== "crashed")) continue;
      const dx = c.x - v.x, dz = c.z - v.z;
      const along = dx * fx + dz * fz, side = dx * -fz + dz * fx;
      if (Math.abs(along) > sp.len / 2 + 0.7 || Math.abs(side) > sp.wid / 2 + 0.6) continue;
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

  // ---------------------------------------------------------------- NPC traffic vs the player

  private traffic(s: SimState): void {
    const p = s.player;
    if (this.trafficT > 0 || (s.brawl?.downT ?? 0) > 0) return;
    for (const c of npcCars(this.d.npcs)) {
      if (Math.abs(c.v) < 1.2) continue;
      if (Math.abs(c.x - p.x) > 10 || Math.abs(c.z - p.z) > 10) continue;
      const cfx = -Math.sin(c.yaw), cfz = -Math.cos(c.yaw);
      const len = c.r * 2.6, wid = c.r * 1.15;
      const dx = p.x - c.x, dz = p.z - c.z;
      const along = dx * cfx + dz * cfz, side = dx * -cfz + dz * cfx;
      if (Math.abs(along) > len / 2 + 0.35 || Math.abs(side) > wid / 2 + 0.35) continue;
      this.flattenedByTraffic(s, c, cfx, cfz, side);
      return;
    }
  }

  private flattenedByTraffic(s: SimState, c: NpcCar, cfx: number, cfz: number, side: number): void {
    const p = s.player;
    this.trafficT = 3;
    const sgn = Math.sign(side) || 1;
    const v = Number.isFinite(c.v) ? Math.abs(c.v) : 8;
    let vx = cfx * v * 0.9 + -cfz * sgn * 2.5, vz = cfz * v * 0.9 + cfx * sgn * 2.5;
    if (!Number.isFinite(vx) || !Number.isFinite(vz)) vx = vz = 0;
    this.flattened(s, this.d.simWorld, vx, vz, TRAFFIC_TEXT[c.type] ?? undefined);
    this.d.npcs.pow(pick(CAR_POW), p.x, p.y + 1.4, p.z, true);
    audio.play("thump", p, { gain: 1 });
    audio.play("horn", { x: c.x, y: Number.isFinite(c.y) ? c.y : p.y, z: c.z }, { gain: 0.6 });
    this.d.npcs.say(pick(DRIVER_SHOUT), c.x, c.y + 2.2, c.z);
    c.v = 0;
    this.stats.flattened++;
  }

  // ---------------------------------------------------------------- skiing into things

  private skiSpeed(s: SimState): number {
    return Math.hypot(s.player.vx, s.player.vz);
  }

  private skiPeople(s: SimState): void {
    const p = s.player;
    const spd = this.skiSpeed(s);
    if (spd < 0.8) return;
    const look = Math.min(0.15, 0.6 / spd) * spd; // ~0.15 s ahead, at most 0.6 m
    const qx = p.x + (p.vx / spd) * look, qz = p.z + (p.vz / spd) * look;
    for (const b of this.d.npcs.hittables(this.bodies)) {
      const m = b.fight?.mode;
      if (m === "air" || m === "down") continue;
      if (Math.abs(b.x - p.x) > 4 || Math.abs(b.z - p.z) > 4) continue;
      if (segDist(b.x, b.z, p.x, p.z, qx, qz) > 0.42 + b.r) continue;
      if (this.recently(b, 2)) continue;
      this.hitT.set(b, this.time);
      const deer = b.kind === "deer";
      if (spd >= PEOPLE_SKI) {
        // both go down
        const f = deer ? 0.15 : 0.65;
        this.d.npcs.launch(b, p.vx * f, deer ? 0.8 : 2.2 + spd * 0.18, p.vz * f, deer ? 1 : 4 + Math.random() * 2);
        this.d.npcs.pow(deer ? pick(DEER_POW) : pick(SKI_POW), b.x, b.y + 1.4, b.z, spd > 9);
        audio.play("thump", b, { gain: 0.9 });
        if (!deer) this.d.npcs.say(b.kind === "kid" ? pick(KID_VICTIM) : pick(SKI_VICTIM), b.x, b.y + b.h + 0.6, b.z);
        this.d.npcs.panic(b.x, b.z, 16, SKI_BYSTANDER, b);
        const into = deer ? "deer" : b.kind === "patrol" ? "patrol" : "person";
        this.skiCrash(s, into, p.vx * (deer ? -0.15 : 0.45), p.vz * (deer ? -0.15 : 0.45), true);
        this.stats.skiCrashes++;
        return;
      }
      // slow: a bump and a dirty look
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
    const ux = p.vx / spd, uz = p.vz / spd;
    const qx = p.x + ux * look, qz = p.z + uz * look;
    this.props.near(p.x, p.z, look + 2, this.near);
    for (const k of this.near) {
      if (Math.min(knockDist(k, p.x, p.z), knockDist(k, qx, qz), knockDist(k, (p.x + qx) / 2, (p.z + qz) / 2)) > 0.4) continue;
      if (spd < PEOPLE_SKI) {
        if (k.kind === "lamp") this.pushOut(s, k.x, k.z, k.r + 0.4);
        continue;
      }
      // small things go flying, big ones stop you dead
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

  /** Trees and lift towers for the skier: head-on at speed = crash; glancing = deflect + scrub + wobble; slow = stop. */
  private skiSolid(s: SimState): void {
    const p = s.player;
    const spd = this.skiSpeed(s);
    const look = Math.min(0.15 * spd, 0.8);
    const ux = spd > 0.1 ? p.vx / spd : 0, uz = spd > 0.1 ? p.vz / spd : 0;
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
    if (!box.hit) return;
    const [tx, tz, tr] = box.hit;
    // glancing blow or head-on? contact normal on the trunk circle where the look-ahead ray meets it
    const R = tr + 0.35;
    const rx = p.x - tx, rz = p.z - tz;
    const b = rx * ux + rz * uz, c = rx * rx + rz * rz - R * R;
    const t = c <= 0 ? 0 : Math.max(0, -b - Math.sqrt(Math.max(0, b * b - c)));
    let nx = rx + ux * t, nz = rz + uz * t;
    const nl = Math.hypot(nx, nz) || 1;
    nx /= nl;
    nz /= nl;
    const headOn = Math.max(0, -(ux * nx + uz * nz));
    const vIn = spd * headOn;
    const key = tx * 7919 + tz;
    const recent = this.glanceKey === key && this.time - this.glanceT < 0.6;
    if (spd >= PEOPLE_SKI && ((headOn < 0.6 && vIn < 7.5) || recent)) {
      // glancing: deflect off the trunk, scrub some speed, a wobble — no crash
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
    } else this.pushOut(s, tx, tz, tr + 0.4);
  }

  private skiRemotes(s: SimState): void {
    const net = this.net;
    const p = s.player;
    const spd = this.skiSpeed(s);
    if (!net || spd < PEOPLE_SKI) return;
    for (const [id, r] of net.remotes.map) {
      const c = r.cur;
      if (!r.visible || !c || c.interior || (c.mode !== "walk" && c.mode !== "ski" && c.mode !== "crashed")) continue;
      if (Math.hypot(c.x - p.x, c.z - p.z) > 0.95) continue;
      const last = this.remoteHitT.get(id);
      if (last !== undefined && this.time - last < 3) continue;
      this.remoteHitT.set(id, this.time);
      net.sendImpact(id, HIT_SKI, spd * 3.6);
      this.d.npcs.pow(pick(SKI_POW), c.x, r.head.y, c.z, true);
      audio.play("thump", p, { gain: 0.9 });
      this.skiCrash(s, "person", p.vx * 0.4, p.vz * 0.4, true);
      toast(s, `You skied into ${r.nick}. Yard sale for two!`, "bad");
      this.stats.remote++;
      return;
    }
  }

  /** Catching an edge (hard carving at speed, steep / icy) or deep off-piste snow: faceplant. Drunk: much more. */
  private edges(s: SimState, dt: number): void {
    const p = s.player;
    const spd = this.skiSpeed(s);
    if (!p.grounded || spd < 8 || this.edgeT > 0) return;
    this.d.world.normalAt(p.x, p.z, N);
    const steep = N.y < 0.92;
    const drunk = s.stats.intox / 100;
    let carve = 0, deep = 0;
    if (Math.abs(p.steer) > 0.75 && spd > 11) carve = 0.01 * (steep ? 2 : 1) * (spd / 12);
    if (!p.pisteId && !p.onRoad && spd > 9) deep = 0.018 * (spd / 12);
    const rate = (carve + deep) * (1 + drunk * drunk * 10);
    if (Math.random() >= rate * dt) return;
    this.edgeT = 8;
    const line = drunk > 0.45 && Math.random() < 0.6 ? pick(DRUNK_EDGE) : deep > carve ? pick(DEEP) : pick(EDGE);
    crash(s, line);
    // keep sliding / tumbling downhill for a bit
    p.vx *= deep > carve ? 0.35 : 0.7;
    p.vz *= deep > carve ? 0.35 : 0.7;
    brawlState(s).dignity = Math.max(0, brawlState(s).dignity - 3);
    this.stats.edges++;
  }

  /** On foot: trunks, lift towers and lamp posts are solid. */
  private walkSolid(s: SimState): void {
    const p = s.player;
    forestRegistry.current?.eachTrunk(p.x, p.z, 0.35, (tx, tz, tr) => this.pushOut(s, tx, tz, tr + 0.35));
    for (let i = 0; i < liftTowers.length; i += 3) {
      if (Math.abs(liftTowers[i] - p.x) > 2 || Math.abs(liftTowers[i + 1] - p.z) > 2) continue;
      this.pushOut(s, liftTowers[i], liftTowers[i + 1], liftTowers[i + 2] + 0.35);
    }
  }

  private pushOut(s: SimState, x: number, z: number, min: number): void {
    const p = s.player;
    const dx = p.x - x, dz = p.z - z;
    const d = Math.hypot(dx, dz);
    if (d >= min) return;
    const nx = d > 1e-4 ? dx / d : 1, nz = d > 1e-4 ? dz / d : 0;
    p.x = x + nx * min;
    p.z = z + nz * min;
    const vn = p.vx * nx + p.vz * nz;
    if (vn < 0) {
      p.vx -= vn * nx;
      p.vz -= vn * nz;
    }
  }

  // ---------------------------------------------------------------- remote players hitting us

  private hitByPlayer(kind: typeof HIT_CAR | typeof HIT_SKI, nick: string, ax: number, az: number, kmh: number): void {
    const s = this.d.getState();
    if (!s) return;
    const p = s.player;
    let dx = p.x - ax, dz = p.z - az;
    const d = Math.hypot(dx, dz) || 1;
    dx /= d;
    dz /= d;
    const v = Math.max(3, kmh / 3.6);
    if (kind === HIT_CAR) this.flattened(s, this.d.simWorld, dx * (4 + v * 0.6), dz * (4 + v * 0.6), `${nick} ran you over! You do a lovely triple axel into the snow.`);
    else this.flattened(s, this.d.simWorld, dx * v * 0.5, dz * v * 0.5, `${nick} skied into you. Yard sale for two!`);
    this.d.npcs.pow(kind === HIT_CAR ? pick(CAR_POW) : pick(SKI_POW), p.x, p.y + 1.4, p.z, true);
    audio.play("thump", null, { gain: 1 });
    audio.play("tumble", null, { gain: 0.7, delay: 0.15 });
    this.stats.flattened++;
  }
}

/** Distance from point (px, pz) to segment a-b. */
function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 1e-9 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}
