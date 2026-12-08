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
import { climbBusy } from "../sim/climb"; // (climb)
import { CLIMB_ENABLED } from "../flags";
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
  runOver,
  skiCrash as skiCrashSim,
  smashProp,
  type DeerOutcome,
  type HitWhat,
} from "../sim/impacts"; // (deerhit) rideInto
import { VEHICLE_MASS } from "../sim/carCrash";
import { carProfile, type CarProxy } from "../npc/deerTumble";
import { crash } from "../sim/physics";
import { currentVehicle, driveOf, registerImpact, VEHICLE_SPECS } from "../sim/vehicle";
import { applyBrawlCommand, brawlState } from "../sim/brawl"; // (skicol) applyBrawlCommand
import type { SkierHit } from "../npc/skiers"; // (skicol)
import { toast } from "../sim/state";
import { audio } from "../audio";
import type { Net } from "../net";
import { HIT_CAR, HIT_SKI, mountFromWire } from "../net/protocol"; // (deerhit) mountFromWire
import type { Avatar } from "../player/avatar";
import { YardSale } from "../player/yardSale";
import { KNOCK_SPEC, knockDist, PropPhysics } from "../world/propPhysics";
import type { Knockable, KnockKind } from "../world/props";
import { forestRegistry } from "../world/trees";
import { liftTowers } from "../world/lifts";
import type { DriveSystem } from ".";
import { npcCars, type NpcCar } from "./npcBridge";
import { CrashFx } from "./crash";
import { mooseCarHit } from "../player/mooseGlue"; // (moose)
import { sledSim } from "../sledhill/simHook"; // (sled) no edge-catching on a sled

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
const NUDGE_DEER = ["Hey!", "Varo! (Careful!)", "*pushed aside by a reindeer*", "Moi?!", "Nice antlers. MOVE them."]; // (deerhit)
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
  6: 'The poliisi van knocks you over. "Oho. Sorry. …Are you drunk?"',
};
/** (solid2) flattened by a car nobody drives (a parked one somebody shoved) */
const LONE_CAR = ["A parked car comes sliding at you. Nobody at the wheel. You lose.", "Hit by a parked car. Parked! Explain that to the insurance."];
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
const HIT_BY_SKIER = [
  "A skier ploughs straight into you. Yard sale for two!",
  "Somebody on rental skis takes you out from behind. STRIKE!",
  "Hit by a skier! Skis, poles and apologies everywhere.",
  "A snowboarder cleans you up like a bowling pin.",
]; // (skicol)
const PEOPLE_SKI = 4.2; // m/s (~15 km/h): above this skiing into something is a crash
const CAR_HIT = 2.2; // m/s (~8 km/h): below this a car just nudges people

/** (deerhit) the ridden reindeer as seen by the impacts (src/player/reindeerRide.ts) */
export interface RideHitter {
  rideBody(): { x: number; z: number; yaw: number; v: number; ds: number; air: number } | null;
  struck(tier: 0 | 1 | 2): void;
}
/** (deerhit) gaits (m/s, src/player/reindeerRide.ts gaitState): trot from 2.6, gallop from 7 */
const RIDE_TROT = 2.6,
  RIDE_GALLOP = 7;
const RIDE_POW = ["PORO!", "BOINK!", "TÖMPS!", "*SNORT*", "STRIKE!"];
/** (deerhit) animals the ridden reindeer does not knock down (the ski / car paths have their own rules for them) */
const DEER_SKIP = (b: Body): boolean => b.kind === "deer" || b.kind === "moose" || b.kind === "bear" || b.kind === "wild";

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
  readonly stats = { runOver: 0, props: 0, skiCrashes: 0, flattened: 0, trees: 0, edges: 0, remote: 0, dodged: 0, rideBumps: 0, rideSits: 0, rideDown: 0 }; // (deerhit) dodged / ride*
  /** (deerhit) the reindeer the player rides (src/player/reindeerRide.ts; main.ts sets it) */
  ride: RideHitter | null = null;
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
    this.loneCars(s, dt); // (solid2) cars nobody drives (shoved parked cars, ones left behind, remote-synced): solid for NPCs + the player
    if (s.blackout || s.interior) return;
    this.remoteDeer(); // (deer crash)
    this.remotePeople(s, dt); // (remotehit) other players' cars vs our own pedestrians / skiers / animals
    this.npcSkiers(s); // (skicol) NPC downhill skiers that ran into you; remote players for them to avoid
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
      // (deerhit) riding a reindeer into people / other players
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
    } else if (p.mode === "walk" && !riding) {
      this.skiPeople(s);
      this.skiRemotes(s);
      this.walkSolid(s);
    }
  }

  // ---------------------------------------------------------------- (skicol) NPC skiers hitting the player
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
    this.hitT.set(h.b, this.time); // skiPeople() won't count the same contact twice
    if (s.blackout || s.interior || (p.mode !== "ski" && p.mode !== "walk" && p.mode !== "crashed")) return;
    const rel = Number.isFinite(h.rel) ? h.rel : 0;
    const ux = h.ux,
      uz = h.uz;
    if (rel >= PEOPLE_SKI) {
      // both go down (the NPC already fell in npc/skiers.ts); harder hits throw you further
      audio.play("thump", p, { gain: 0.9 });
      this.d.npcs.pow(pick(SKI_POW), p.x, p.y + 1.4, p.z, rel > 8);
      const line = pick(HIT_BY_SKIER);
      if (rel >= 7 || p.mode === "crashed") this.flattened(s, this.d.simWorld, p.vx * 0.3 + h.vx * 0.55, p.vz * 0.3 + h.vz * 0.55, line);
      else if (p.mode === "ski") {
        this.yard.mute = 0.6;
        crash(s, line);
        p.vx = p.vx * 0.4 + h.vx * 0.45;
        p.vz = p.vz * 0.4 + h.vz * 0.45;
        p.vy = 0;
      } else applyBrawlCommand(s, { a: "getHit", strength: 2, dx: ux, dz: uz, by: "skier", text: line }, this.d.simWorld);
      this.stats.skiCrashes++;
      return;
    }
    // slow: a shove and a wobble
    audio.play("thump", p, { gain: 0.3 });
    const k = 0.6 + rel * 0.35;
    p.vx += ux * k;
    p.vz += uz * k;
    if (p.mode === "ski") p.wobble = Math.max(p.wobble ?? 0, 0.3 + rel * 0.08);
  };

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

  // ---------------------------------------------------------------- (solid2) cars nobody drives

  /** last pose per vehicle id (speed from the pose change: remote-synced cars carry no velocity) */
  private lonePose = new Map<number, [number, number]>();
  /** cars set sliding by our own car (directly or via another one it shoved): their hits are on us */
  private shovedByUs = new Set<number>();

  /**
   * Parked cars a car shoved, cars left lying around, poses synced from other players (src/drive/parkedSync.ts):
   * pedestrians / reindeer are pushed out of the car's real box where it is now (the static parked-car
   * obstacle goes when it wakes); one it slides into at >= CAR_HIT is knocked down like a run-over, heat when
   * our car did the shoving. The player on foot gets flattened by one sliding into them (the sim's push-out
   * holds them 0.35 m off its box).
   */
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
      // who set it moving: our car touching it, or a car we already shoved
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
      if (Math.abs(q.x - p.x) > 90 || Math.abs(q.z - p.z) > 90) continue;
      const ours = this.shovedByUs.has(q.id);
      if (ours && q.loose) this.carProps(s, q); // bins, signs, benches in its way
      const sp = VEHICLE_SPECS[q.kind];
      const fx = -Math.sin(q.yaw),
        fz = -Math.cos(q.yaw),
        rx = Math.cos(q.yaw),
        rz = -Math.sin(q.yaw);
      const reach = sp.len / 2 + 1.3;
      bodies ??= this.d.npcs.hittables(this.bodies);
      for (const b of bodies) {
        const dx = b.x - q.x,
          dz = b.z - q.z;
        if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
        if (b.fight?.mode === "air") continue;
        const lf = dx * fx + dz * fz,
          lr = dx * rx + dz * rz;
        const hl = sp.len / 2 + b.r,
          hw = sp.wid / 2 + b.r;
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
        // walkers pressed against it by their path edge round the nearer end instead of standing there
        const slide = Math.min(tk + 0.05, 1.4 * dt);
        b.x += nx * k + tx * slide;
        b.z += nz * k + tz * slide;
        // street walkers (src/npc/pedestrians.ts mode 0) are sprung to a lane at the road edge: step out of it round the car
        const w = b as { mode?: number; dodge?: number };
        if (w.mode === 0 && typeof w.dodge === "number") w.dodge = Math.min(3.5, w.dodge + 3 * dt);
        const closing = vx * nx + vz * nz; // the car moving into them
        if (closing >= CAR_HIT && b.fight?.mode !== "down" && !this.recently(b, 1.5)) this.loneHit(s, q, b, vx, vz, spd, ours);
      }
      // the player on foot: the sim keeps them 0.35 m off the box; a car sliding into that is a hit
      if (
        spd >= CAR_HIT &&
        this.trafficT <= 0 &&
        (p.mode === "walk" || p.mode === "ski" || p.mode === "crashed") &&
        !s.blackout &&
        !s.interior &&
        !(CLIMB_ENABLED && climbBusy(s))
      ) {
        // (climb) riding on its roof is not being run over
        const dx = p.x - q.x,
          dz = p.z - q.z;
        const lf = dx * fx + dz * fz,
          lr = dx * rx + dz * rz;
        const hl = sp.len / 2 + 0.6,
          hw = sp.wid / 2 + 0.6;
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

  /** (solid2) a car nobody drives slides into b: knocked down like a run-over (src/npc/fight.ts launch), scaled by speed */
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
      // a body slows the sliding car a little (a reindeer more)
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

  // ---------------------------------------------------------------- car vs people

  private carPeople(s: SimState, v: VehicleState, dt: number): void {
    const sp = VEHICLE_SPECS[v.kind];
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
      const halfW = sp.wid / 2 + b.r;
      const inBox = Math.abs(along) < sp.len / 2 + b.r && Math.abs(side) < halfW;
      if (inBox) {
        if (aspd >= CAR_HIT && !this.recently(b, 1.5)) {
          if (b.kind === "deer") this.carDeer(s, v, b);
          else this.runOverNpc(s, v, b);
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
      this.pathDodge(b, aspd, side, halfW, fx, fz, dt); // (deerhit) shared with remote cars and the ridden reindeer
    }
  }

  /**
   * Something coming at b (our car, another player's car, a ridden reindeer): most jump aside, some freeze (drunk,
   * kids, reindeer, too fast to react). One decision per body per 4 s; the jump aside is out of the box sideways.
   */
  private pathDodge(b: Body, aspd: number, side: number, halfW: number, fx: number, fz: number, dt: number): void {
    let dd = this.dodge.get(b);
    if (!dd || this.time - dd.t > 4) {
      const drunk = b.drunk ?? 0;
      let pOk = Math.min(0.9, Math.max(0.25, 1.05 - aspd / 22)) - drunk * 0.35;
      if (b.kind === "deer" || b.kind === "bear") pOk = 0.35; // (bear)
      if (b.kind === "moose") pOk = 0.2; // (moose) a moose in the headlights mostly just stands there
      if (b.kind === "kid") pOk *= 0.7;
      dd = { t: this.time, ok: Math.random() < pOk };
      this.dodge.set(b, dd);
      this.stats.dodged += dd.ok ? 1 : 0; // (deerhit)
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
    if (b.kind === "moose") return void (this.stats.runOver++, mooseCarHit(this.d, s, v, b, aspd, ux, uz)); // (moose) ~450 kg: src/player/mooseGlue.ts
    // (bear) src/npc/bear.ts: a ~250 kg animal hits like a reindeer (it rolls + toasts via its own react hook)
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
    if (bear) {
      this.stats.runOver++; // (bear) no run-over heat / reindeer toast for a bear
      return;
    }
    const what: HitWhat = deer ? "deer" : b.kind === "kid" ? "kid" : b.kind === "patrol" || b.kind === "bouncer" ? "patrol" : "person";
    runOver(s, what, aspd * 3.6);
    this.stats.runOver++;
  }

  // ---------------------------------------------------------------- car vs reindeer

  /**
   * The player's vehicle strikes a reindeer (~120 kg): a real momentum exchange with both masses
   * (src/npc/reindeer.ts hit / src/npc/deerTumble.ts). Slow: it is shoved and trots off. Fast: legs swept at
   * bumper height, it rotates onto the bonnet / windscreen and is thrown on, tumbling. The car loses the
   * strike impulse J / m (plus whatever the deer pushes on it while sliding over it), takes front damage from
   * the energy absorbed, cracks the windscreen above ~50 km/h, fires the airbag on a hard hit. A snowmobile
   * at speed throws its rider.
   */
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
          // the deer riding up the bonnet pushes back on the car; a hard hit on the glass cracks it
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
    // momentum: the car loses J / m along the strike direction
    const dv = res.J / mCar;
    const pvx = v.vx,
      pvz = v.vz;
    v.vx -= ux * dv;
    v.vz -= uz * dv;
    v.speed = v.vx * fx + v.vz * fz;
    // energy taken out of the collision (crumple + deer): 1/2 mu v^2 (1 - e^2), mu = J / ((1 + e) v)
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
    // sound: a heavy, dull body hit; panels crumple at speed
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

  /**
   * Other players' cars hitting reindeer: our deer are local NPCs, so each client runs the strike itself
   * (no protocol); the remote car is a kinematic proxy here.
   */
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

  // ---------------------------------------------------------------- (remotehit) other players' cars vs our NPCs

  /** last pose per remote driver (their cars carry no velocity on the wire: it comes from the pose change) */
  private remoteCarPose = new Map<number, { x: number; z: number; vx: number; vz: number }>();
  private static readonly NOT_LOOSE = { loose: false } as VehicleState;

  /**
   * (remotehit) Crowds are simulated per client, so the driver's own impacts only ever touch the driver's NPCs. Here every
   * client runs the cars it sees other players drive against ITS pedestrians / skiers / moose / bears (reindeer: remoteDeer):
   * hit hard enough they are launched (loneHit, ours = false: pow, thump, shout, panic only); slower they are nudged out of
   * the box, and people in the way jump aside or freeze like for our own car. Cosmetic only: heat, car damage, speed loss
   * and scores stay with the driver (carPeople on their client). Other players on foot: the driver's carRemotes (HIT_CAR).
   * Props: the driver's knocks are synced, so not here (no double knocks).
   */
  private remotePeople(s: SimState, dt: number): void {
    const net = this.net;
    if (!net) return;
    const p = s.player;
    let bodies: Body[] | null = null;
    const seen = new Set<number>();
    for (const [id, r] of net.remotes.map) {
      // (deerhit) a reindeer another player rides counts too: a body ~1.7 x 0.75 m (by its size), its hits as the rider's own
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
      const sp = mt ? { len: 1.7 * mt.scale, wid: 0.75 * mt.scale } : (VEHICLE_SPECS[car.kind] ?? VEHICLE_SPECS.car); // (deerhit)
      if (mt && mt.hop) continue; // (deerhit) mid-jump: over their heads
      const fx = -Math.sin(car.yaw),
        fz = -Math.cos(car.yaw);
      const along0 = st.vx * fx + st.vz * fz; // signed forward speed
      bodies ??= this.d.npcs.hittables(this.bodies);
      for (const b of bodies) {
        if (b.kind === "deer") continue; // remoteDeer
        const m = b.fight?.mode;
        if (m === "air" || m === "down") continue;
        const dx = b.x - car.x,
          dz = b.z - car.z;
        if (Math.abs(dx) > 30 || Math.abs(dz) > 30) continue;
        const along = dx * fx + dz * fz;
        const side = dx * -fz + dz * fx;
        const halfW = sp.wid / 2 + b.r;
        if (Math.abs(along) < sp.len / 2 + b.r && Math.abs(side) < halfW) {
          if (mt) {
            // (deerhit) a remote rider: the same tiers as our own ride, ours = false (no heat here)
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
        // coming at them: jump aside or freeze, as for our own car
        const ahead = Math.max(1.5, spd * 0.9);
        const inPath = (along0 > 2 && along > 0 && along < sp.len / 2 + ahead) || (along0 < -1 && along < 0 && along > -sp.len / 2 - 2);
        if (!inPath || Math.abs(side) > halfW + 0.3) continue;
        this.pathDodge(b, spd, side, halfW, fx, fz, dt); // (deerhit) shared
      }
    }
    for (const id of this.remoteCarPose.keys()) if (!seen.has(id)) this.remoteCarPose.delete(id);
  }

  // ---------------------------------------------------------------- car vs props / trees / towers / players

  /** Points along the car's centre line (incl. a look-ahead in the driving direction) and their radius. */
  private carPoints(v: VehicleState, look: number): number[] {
    const sp = VEHICLE_SPECS[v.kind];
    const fx = -Math.sin(v.yaw),
      fz = -Math.cos(v.yaw);
    const r = sp.wid / 2;
    const half = Math.max(0, sp.len / 2 - r);
    const dir = v.speed >= 0 ? 1 : -1;
    const out = [-half, 0, half].flatMap((o) => [v.x + fx * o, v.z + fz * o]);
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
    const fx = -Math.sin(v.yaw),
      fz = -Math.cos(v.yaw);
    const vl = Math.hypot(v.vx, v.vz);
    const ux = vl > 0.3 ? v.vx / vl : fx,
      uz = vl > 0.3 ? v.vz / vl : fz;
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

  /** Trees and lift towers: solid, like buildings. */
  private carSolid(s: SimState, v: VehicleState): void {
    const sp = VEHICLE_SPECS[v.kind];
    const r = sp.wid / 2;
    const fx = -Math.sin(v.yaw),
      fz = -Math.cos(v.yaw);
    const pts = this.carPoints(v, 0);
    pts.length = 6; // no look-ahead for solid things
    let worst = 0,
      wnx = 0,
      wnz = 0;
    const push = (tx: number, tz: number, tr: number) => {
      for (let i = 0; i < pts.length; i += 2) {
        const dx = pts[i] - tx,
          dz = pts[i + 1] - tz;
        const min = r + tr;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min || d2 < 1e-6) continue;
        const dd = Math.sqrt(d2);
        const nx = dx / dd,
          nz = dz / dd;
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
      if (!r.visible || !c || c.interior || (c.mode !== "walk" && c.mode !== "ski" && c.mode !== "crashed")) continue;
      const dx = c.x - v.x,
        dz = c.z - v.z;
      const along = dx * fx + dz * fz,
        side = dx * -fz + dz * fx;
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
    if (CLIMB_ENABLED && climbBusy(s)) return; // (climb) up on something: traffic passes under / beside you
    for (const c of npcCars(this.d.npcs)) {
      if (Math.abs(c.v) < 1.2) continue;
      if (Math.abs(c.x - p.x) > 10 || Math.abs(c.z - p.z) > 10) continue;
      const cfx = -Math.sin(c.yaw),
        cfz = -Math.cos(c.yaw);
      const dx = p.x - c.x,
        dz = p.z - c.z;
      const along = dx * cfx + dz * cfz,
        side = dx * -cfz + dz * cfx;
      if (c.type === 3) {
        // (sled) a snowmobile's real 2.9 x 1.1 m body; its box push (npc/vehicles.ts pushOut) holds you 0.4 m off
        // it, so the nose reaches 0.55 m further (moving into you = hit), the flanks only 0.3 (brushing past = a shove).
        // Below ~9 km/h it just shoves you aside; faster scales the tumble with its speed (flattenedByTraffic).
        if (Math.abs(c.v) < 2.5 || along < -1.6 || along > 1.5 + 0.55 || Math.abs(side) > 0.55 + 0.3) continue;
        this.flattenedByTraffic(s, c, cfx, cfz, side);
        return;
      }
      if (c.box) {
        // (busfix) a scripted vehicle (the tour bus): its real body box, held 0.4 m off by the box push (npc/vehicles.ts
        // boxPush) like the sleds above: only its nose driving into you knocks you down, walking into its flank is a bump
        if (c.v < 1.2 || along < c.box[1] - 1.2 || along > c.box[1] + 0.55 || Math.abs(side) > c.box[0] + 0.3) continue;
        this.flattenedByTraffic(s, c, cfx, cfz, side);
        return;
      }
      const len = c.r * 2.6,
        wid = c.r * 1.15;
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
    let vx = cfx * v * 0.9 + -cfz * sgn * 2.5,
      vz = cfz * v * 0.9 + cfx * sgn * 2.5;
    if (!Number.isFinite(vx) || !Number.isFinite(vz)) vx = vz = 0;
    this.flattened(s, this.d.simWorld, vx, vz, TRAFFIC_TEXT[c.type] ?? undefined);
    this.d.npcs.pow(pick(CAR_POW), p.x, p.y + 1.4, p.z, true);
    audio.play("thump", p, { gain: 1 });
    audio.play("horn", { x: c.x, y: Number.isFinite(c.y) ? c.y : p.y, z: c.z }, { gain: 0.6 });
    this.d.npcs.say(pick(DRIVER_SHOUT), c.x, c.y + 2.2, c.z);
    c.v = 0;
    this.stats.flattened++;
  }

  // ---------------------------------------------------------------- (deerhit) riding a reindeer into people

  /**
   * The reindeer we ride is a ~1.7 x 0.75 m body (by its size): at a walk people are nudged aside (it slows), at a
   * trot they stagger or sit down in the snow, at the gallop they are bowled over (the run-over launch, softer than a
   * car at that speed) and the crowd reacts. People in its path dodge or freeze as for a car (pathDodge). Mid-jump it
   * clears anyone shorter than its hooves' height. Consequences: the skier's (rideInto), not a car's.
   */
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
        if (rb.air > b.h * 0.6) continue; // jumped over them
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
        // nudged: step out of the way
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

  /**
   * A ridden reindeer (ours: ours = true; another player's: remotePeople, ours = false) runs into b at spd along
   * (vx, vz) from (ox, oz); (sx, sz) = its side. Walk: a shove and a look (returns -1: the caller pushes them out). Trot: they
   * stagger or sit down in the snow (1). Gallop: bowled over (2). Heat only for ours.
   */
  private rideHitNpc(s: SimState, b: Body, ox: number, oz: number, vx: number, vz: number, spd: number, sx: number, sz: number, ours: boolean): number {
    const ux = spd > 0.1 ? vx / spd : 0,
      uz = spd > 0.1 ? vz / spd : 0;
    const what: HitWhat = b.kind === "kid" ? "kid" : b.kind === "patrol" || b.kind === "bouncer" ? "patrol" : "person";
    if (spd < RIDE_TROT) {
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
    if (spd < RIDE_GALLOP) {
      // a trot: a bump; they stagger, or sit down in the snow
      if (Math.random() < 0.5) {
        this.d.npcs.bump(b, ux * spd * 0.7, uz * spd * 0.7);
        this.stats.rideBumps++;
      } else {
        this.d.npcs.launch(b, ux * spd * 0.3, 0.8, uz * spd * 0.3, 1.6 + Math.random() * 1.2);
        this.stats.rideSits++;
      }
      audio.play("thump", b, { gain: 0.55, pitch: 1.1 });
      this.d.npcs.say(b.kind === "kid" ? pick(KID_VICTIM) : pick(SKI_VICTIM), b.x, b.y + b.h + 0.6, b.z);
      if (ours) rideInto(s, what, 0.5);
      return 1;
    }
    // the gallop: bowled over (the run-over launch, softer than a car at this speed), the crowd reacts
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

  /** (deerhit) other players on foot: trot / gallop into them sends the ski hit (HIT_SKI; their client knocks them down) */
  private rideRemotes(s: SimState, rb: NonNullable<ReturnType<RideHitter["rideBody"]>>): void {
    const net = this.net;
    const spd = rb.v;
    if (!net || spd < RIDE_TROT || rb.air > 1) return;
    const fx = -Math.sin(rb.yaw),
      fz = -Math.cos(rb.yaw);
    const len = 1.7 * rb.ds,
      wid = 0.75 * rb.ds;
    for (const [id, r] of net.remotes.map) {
      const c = r.cur;
      if (!r.visible || !c || c.interior || (c.mode !== "walk" && c.mode !== "ski" && c.mode !== "crashed")) continue;
      if (c.mode === "walk" && mountFromWire(c.vcol)) continue; // riding too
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

  // ---------------------------------------------------------------- skiing into things

  private skiSpeed(s: SimState): number {
    return Math.hypot(s.player.vx, s.player.vz);
  }

  private skiPeople(s: SimState): void {
    const p = s.player;
    const spd = this.skiSpeed(s);
    if (spd < 0.8) return;
    const look = Math.min(0.15, 0.6 / spd) * spd; // ~0.15 s ahead, at most 0.6 m
    const qx = p.x + (p.vx / spd) * look,
      qz = p.z + (p.vz / spd) * look;
    for (const b of this.d.npcs.hittables(this.bodies)) {
      const m = b.fight?.mode;
      if (m === "air" || m === "down") continue;
      if (Math.abs(b.x - p.x) > 4 || Math.abs(b.z - p.z) > 4) continue;
      // (solid) small birds, squirrels and carcasses (src/npc/forestLife.ts hit bodies) don't take a skier down: they get out of the way
      if (b.kind === "wild" && (b.h <= 0.3 || b.r < 0.29)) continue;
      if (segDist(b.x, b.z, p.x, p.z, qx, qz) > 0.42 + b.r) continue;
      if (this.recently(b, 2)) continue;
      this.hitT.set(b, this.time);
      const deer = b.kind === "deer" || b.kind === "bear" || b.kind === "moose"; // (bear) skiing into a bear: like a reindeer (moose: same)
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
    if (!box.hit) return;
    const [tx, tz, tr] = box.hit;
    // glancing blow or head-on? contact normal on the trunk circle where the look-ahead ray meets it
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
    if (!net || spd < 0.8) return;
    for (const [id, r] of net.remotes.map) {
      const c = r.cur;
      if (!r.visible || !c || c.interior || (c.mode !== "walk" && c.mode !== "ski" && c.mode !== "crashed")) continue;
      if (Math.hypot(c.x - p.x, c.z - p.z) > 0.95) continue;
      const last = this.remoteHitT.get(id);
      if (last !== undefined && this.time - last < 3) continue;
      this.remoteHitT.set(id, this.time);
      if (spd < PEOPLE_SKI) {
        net.strikeId(id, "shove");
        const dx = c.x - p.x,
          dz = c.z - p.z;
        const d = Math.hypot(dx, dz) || 1;
        p.vx -= (dx / d) * 0.9;
        p.vz -= (dz / d) * 0.9;
        this.d.npcs.pow("OOF", c.x, r.head.y, c.z, false);
        audio.play("thump", p, { gain: 0.35 });
      } else {
        net.sendImpact(id, HIT_SKI, spd * 3.6);
        this.d.npcs.pow(pick(SKI_POW), c.x, r.head.y, c.z, true);
        audio.play("thump", p, { gain: 0.9 });
        this.skiCrash(s, "person", p.vx * 0.4, p.vz * 0.4, true);
        toast(s, `You skied into ${r.nick}. Yard sale for two!`, "bad");
        this.stats.remote++;
      }
      return;
    }
  }

  /** Catching an edge (hard carving at speed, steep / icy) or deep off-piste snow: faceplant. Drunk: much more. */
  private edges(s: SimState, dt: number): void {
    const p = s.player;
    const spd = this.skiSpeed(s);
    if (!p.grounded || spd < 8 || this.edgeT > 0) return;
    if (sledSim.riding) return; // (sled) a sled has no edges to catch (its own spills: src/sledhill/physics.ts)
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
    const dx = p.x - x,
      dz = p.z - z;
    const d = Math.hypot(dx, dz);
    if (d >= min) return;
    const nx = d > 1e-4 ? dx / d : 1,
      nz = d > 1e-4 ? dz / d : 0;
    p.x = x + nx * min;
    p.z = z + nz * min;
    const vn = p.vx * nx + p.vz * nz;
    if (vn < 0) {
      p.vx -= vn * nx;
      p.vz -= vn * nz;
    }
  }

  // ---------------------------------------------------------------- remote players hitting us

  /** (deerhit) the player called nick is on a reindeer (their ski hit on us was a reindeer) */
  private ridingNick(nick: string): boolean {
    for (const r of this.net?.remotes.map.values() ?? []) if (r.nick === nick && r.cur?.mode === "walk" && mountFromWire(r.cur.vcol)) return true;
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
    if (kind === HIT_CAR)
      this.flattened(s, this.d.simWorld, dx * (4 + v * 0.6), dz * (4 + v * 0.6), `${nick} ran you over! You do a lovely triple axel into the snow.`);
    else if (this.ridingNick(nick))
      this.flattened(s, this.d.simWorld, dx * v * 0.5, dz * v * 0.5, `${nick} rode you down on a reindeer. Hoofprints on your jacket.`); // (deerhit)
    else this.flattened(s, this.d.simWorld, dx * v * 0.5, dz * v * 0.5, `${nick} skied into you. Yard sale for two!`);
    this.d.npcs.pow(kind === HIT_CAR ? pick(CAR_POW) : pick(SKI_POW), p.x, p.y + 1.4, p.z, true);
    audio.play("thump", null, { gain: 1 });
    audio.play("tumble", null, { gain: 0.7, delay: 0.15 });
    this.stats.flattened++;
  }
}

/** Distance from point (px, pz) to segment a-b. */
function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax,
    dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 1e-9 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}
