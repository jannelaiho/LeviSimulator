import * as THREE from "three";
import type { World } from "../types";
import { seatedPose } from "./anim";
import { type AllFields, withDecimals, lodFor, spawnHidden, unseenR, type Body, type Ctx } from "./common";
import { makeLook } from "./look";
import { newPose, type Look } from "./rig";
import { Vehicles, type TrafficCar } from "./vehicles";
import { BeastBatch } from "./beast/batch";
import { REINDEER_COATS, reindeerCoat } from "./beast/coats";
import { reindeerTintOf } from "./beast/tints";
import { antlersOf, deerPose, fallenDeerPose } from "./beast/deer";
import { deerOverlap, giveWay, PUSH } from "./beast/apart";
import { newBeastPose } from "./beast/pose";
import { bendInto, followBend, type Bend } from "./beast/bend";
import { followRest, LIE_CHANCE, LIE_S, RISEN, type Resting } from "./beast/rest";
import { strideRad } from "./deerGait";
import { carProfile, COM_H, DeerBody, type CarProxy } from "./deerTumble";
import type { FightState } from "./common";
import { RoadNet } from "./roads";
import { angDiff, clamp, Rng } from "./rng";
import { animalMove, NAV } from "./animalNav";
import { OUT as WALL, slideSolidMove, wallsOf, type WallMem } from "./walls";
import { place } from "../place/index.ts";
import { dist2 } from "../sim/dist";
import { smoothstep } from "../math.ts";

const MAX_DEER = 36;
const POSE = newBeastPose();
const MOOD = { phase: 0, v: 0, time: 0, seed: 0, graze: 0, slope: 0, rest: 0 };
const FALL = { time: 0, seed: 0, flail: 0, head: 0, foldF: 0, foldH: 0, slack: false };
const TAU = Math.PI * 2;
const HERDS = 4;
const HERDER = 4;
const WAKE_M = 9;
const STEP_OFF_V = 1.2;
const HURRY_V = 1.5;
const HERDER_V = 3;
const GIVE_V = 2;
const HELD_S = 3;
const HURRY_ACCEL = 9;
const CALM_ACCEL = 0.9;
const HURRY_TURN = 7;
const CALM_TURN = 1.1;
const ASIDE_V = 4;
const ASIDE_KEEP_S = 0.4;
const ASIDE_WAIT_S = 2;
const ASIDE_WAIT_M = 5;
const ASIDE_STUCK_S = 0.8;
const CALL_MAX_M = 550;
const CALL_FAR_M = 512;
const CALL_CHECK_S = 0.25;
const CALL_THERE_M = 50;
const CALL_TAKE_M = 90;
const VILLAGE = { ...place.core, r: 380 };

interface Deer extends Body, Bend, Resting {
  active: boolean;
  herd: number;
  yaw: number;
  /** Where it means to head and how fast; `yaw` and `v` follow. */
  face: number;
  pace: number;
  v: number;
  phase: number;
  graze: number;
  t: number;
  walking: boolean;
  tint: number;
  blocker: boolean;
  bx: number;
  bz: number;
  blockT: number;
  heldT?: number;
  scale: number;
  crash: DeerCrash | null;
  dead?: boolean;
  ridden?: boolean;
  spookT?: number;
  asideT?: number;
  asideStuck?: number;
  asideWait?: number;
  asideX?: number;
  asideZ?: number;
}

export interface MountableDeer {
  ref: object;
  x: number;
  z: number;
  yaw: number;
  v: number;
  scale: number;
  tint: number;
  herded: boolean;
  spooked: boolean;
}

export interface DeerHit {
  ux: number;
  uz: number;
  rel: number;
  carMass: number;
  hb: number;
  car?: ((out: CarProxy) => boolean) | null;
  onCar?: ((jx: number, jz: number, glass: number, bonnet: number) => void) | null;
}
export interface DeerHitResult {
  J: number;
  down: boolean;
  vx: number;
  vy: number;
  vz: number;
}

type CrashPhase = "stumble" | "tumble" | "stun" | "rise" | "limp";
interface DeerCrash {
  phase: CrashPhase;
  t: number;
  dur: number;
  body: DeerBody | null;
  hit: DeerHit;
  proxy: CarProxy;
  carT: number;
  vx: number;
  vz: number;
  fromX: number;
  fromZ: number;
  q: THREE.Quaternion;
  p: THREE.Vector3;
  foldF: number;
  foldH: number;
  flail: number;
  head: number;
  q0: THREE.Quaternion;
  h0: number;
  yawT: number;
  peak: number;
  puffT: number;
  thudT: number;
  bonnet: boolean;
  seed: number;
}

/** stand-in brawl state while a deer is down (keeps cars / fists / pushPlayer off it; fight.ts never ends it) */
const downFight = (): FightState => ({ mode: "down", t: 1e9, hp: 99, swing: 0, vx: 0, vz: 0, age: 0, after: null });
const TRAFFIC_MASS = [1400, 1600, 12000, 320, 15000, 8500, 2300];
const TRAFFIC_KIND = ["car", "car", "flat", "snowmobile", "flat", "flat", "van"];
const SNORT = ["*snort*", "*angry snort*", "*stomps*"];

const M = new THREE.Matrix4();
const E = new THREE.Euler();
const Q = new THREE.Quaternion();
const P = new THREE.Vector3();
const S = new THREE.Vector3();
const V = new THREE.Vector3();
const Y = new THREE.Vector3();

export class Reindeer {
  readonly group = new THREE.Group();
  private deer: Deer[] = [];
  private batch: BeastBatch;
  private rng: Rng;
  private net: RoadNet;
  private segs: number[] = [];
  private herdX: number[] = [];
  private herdZ: number[] = [];
  private blockCooldown = 20;
  /** x, z pairs: places where drivers have warned about reindeer. A herd nobody sees moves to each. */
  readonly called: number[] = [];
  /** x, z pairs: called places the player has been at, whose herd may move on to the next one */
  private readonly passed: number[] = [];
  private callT = 0;

  constructor(
    private world: World,
    seed: number,
  ) {
    this.rng = new Rng(seed);
    this.group.name = "reindeer";
    this.net = new RoadNet(world.features.roads, ["main", "street", "track", "service"]);
    this.batch = new BeastBatch("reindeer", MAX_DEER, "reindeer-herd");
    this.group.add(this.batch.group);
    for (let i = 0; i < MAX_DEER; i++) this.deer.push(this.blank());
  }

  private blank(): Deer {
    return withDecimals(
      {
        active: false,
        x: 0,
        y: 0,
        z: 0,
        r: 0.8,
        h: 2.0,
        role: "reindeer",
        herd: 0,
        yaw: 0,
        face: 0,
        pace: 0,
        lying: false,
        rest: 0,
        v: 0,
        phase: 0,
        graze: 0,
        t: 0,
        walking: false,
        tint: 0,
        blocker: false,
        bx: 0,
        bz: 0,
        blockT: 0,
        scale: 1,
        kind: "deer",
        fight: null,
        friends: null,
        crash: null,
        heldT: 0,
        dead: false,
        ridden: false,
        spookT: 0,
        asideT: 0,
        asideStuck: 0,
        asideWait: 0,
        asideX: 0,
        asideZ: 0,
        bend: 0,
        faced: undefined,
        drunk: undefined,
        gait: undefined,
        look: undefined,
        gaitUnit: undefined,
        noTalk: undefined,
        onTalk: undefined,
        holdTalk: undefined,
        react: undefined,
        adopt: undefined,
      } satisfies AllFields<Deer>,
      ["herd"],
    );
  }

  get activeCount(): number {
    return this.deer.filter((d) => d.active).length;
  }

  vehicles: Vehicles | null = null;
  onPuff: ((x: number, z: number, amount: number, dx: number, dz: number) => void) | null = null;
  onSound: ((name: string, x: number, y: number, z: number, gain: number, pitch: number) => void) | null = null;
  onSay: ((text: string, x: number, y: number, z: number) => void) | null = null;
  readonly crashStats = { hits: 0, tumbles: 0, traffic: 0, last: null as null | { phase: string; x: number; y: number; z: number; up: number; v: number } };
  private herder: WallMem & {
    active: boolean;
    x: number;
    y: number;
    z: number;
    yaw: number;
    ang: number;
    cx: number;
    cz: number;
    look: Look;
    color: THREE.Color;
  } = {
    active: false,
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    ang: 0,
    cx: 0,
    cz: 0,
    look: makeLook(new Rng(9), "local"),
    color: new THREE.Color("#c81818"),
  };
  private herderPose = newPose();

  private spawnHerder(c: Ctx): void {
    const r = this.rng;
    for (let tries = 0; tries < 10; tries++) {
      const a = r.next() * Math.PI * 2;
      const x = VILLAGE.x + Math.cos(a) * r.range(450, 650),
        z = VILLAGE.z + Math.sin(a) * r.range(450, 650);
      if (dist2(x - c.px, z - c.pz) > 480 || this.world.pisteAt(x, z)) continue;
      if (!c.fill && !spawnHidden(c, x, this.world.heightAt(x, z), z, 500, 60, 10)) continue;
      const h = this.herder;
      h.active = true;
      h.cx = x;
      h.cz = z;
      h.ang = r.next() * 6.28;
      h.x = x;
      h.z = z;
      h.look = makeLook(r, "local");
      h.look.hatType = 2;
      this.herdX[HERDER] = x;
      this.herdZ[HERDER] = z;
      this.placeHerd(HERDER, x, z, 4 + r.int(4));
      return;
    }
  }

  private placeHerd(herd: number, cx: number, cz: number, n: number): void {
    const r = this.rng;
    for (let k = 0; k < n; k++) {
      const d = this.deer.find((q) => !q.active && !q.ridden);
      if (!d) return;
      d.active = true;
      d.dead = false;
      d.spookT = 0;
      d.asideT = d.asideWait = 0;
      d.herd = herd;
      d.x = cx + r.range(-7, 7);
      d.z = cz + r.range(-7, 7);
      // never placed inside a cabin
      if (wallsOf(this.world).pushOut(d.x, d.z, 0.8)) {
        d.x = WALL.x;
        d.z = WALL.z;
      }
      P.set(d.x, 0, d.z);
      if (this.world.collide(P, 0.6) && Number.isFinite(P.x + P.z)) (d.x = P.x), (d.z = P.z);
      d.y = this.world.heightAt(d.x, d.z);
      d.yaw = d.face = r.next() * 6.28;
      d.v = d.pace = 0;
      d.lying = herd !== HERDER && r.chance(LIE_CHANCE) && !this.world.isOnRoad(d.x, d.z);
      d.rest = d.lying ? 1 : 0;
      d.t = r.range(1, 6);
      d.walking = false;
      d.graze = d.lying ? 0 : r.next();
      d.phase = r.next() * 6;
      d.tint = reindeerTintOf(r.next());
      d.blocker = false;
      d.fight = null;
      d.crash = null;
      d.scale = r.range(0.85, 1.05) * (k === n - 1 && n > 2 ? 0.7 : 1);
    }
  }

  private spawnHerd(c: Ctx, herd: number): void {
    const r = this.rng;
    this.net.segmentsNear(c.px, c.pz, 420, this.segs);
    for (let tries = 0; tries < 12; tries++) {
      if (!this.segs.length) return;
      const s = this.segs[r.int(this.segs.length)];
      const x0 = this.net.segX[s],
        z0 = this.net.segZ[s];
      const dp = dist2(x0 - c.px, z0 - c.pz);
      if (dp < 140 || dp > 420) continue;
      if (dist2(x0 - VILLAGE.x, z0 - VILLAGE.z) < VILLAGE.r) continue;
      if (this.world.pisteAt(x0, z0)) continue;
      const side = r.chance(0.5) ? 1 : -1;
      const ang = r.next() * 6.28;
      const cx = x0 + Math.cos(ang) * 12 * side,
        cz = z0 + Math.sin(ang) * 12 * side;
      if (!c.fill && !spawnHidden(c, cx, this.world.heightAt(cx, cz), cz, 500, 140, 10)) continue;
      this.herdX[herd] = cx;
      this.herdZ[herd] = cz;
      this.placeHerd(herd, cx, cz, 3 + r.int(5));
      return;
    }
  }

  nearest(x: number, z: number, r: number, out: { x: number; z: number }, fits: (x: number, z: number) => boolean = () => true): number {
    let best = r;
    for (const d of this.deer) {
      if (!d.active || d.dead || d.ridden) continue;
      const q = dist2(d.x - x, d.z - z);
      if (q >= best || !fits(d.x, d.z)) continue;
      best = q;
      out.x = d.x;
      out.z = d.z;
    }
    return best;
  }

  private stepCalled(c: Ctx): void {
    this.callT -= c.dt;
    if (!this.called.length || this.callT > 0) return;
    this.callT = CALL_CHECK_S;
    this.notePassed(c);
    for (let i = 0; i < this.called.length; i += 2) this.bringHerd(c, this.called[i], this.called[i + 1]);
  }

  private notePassed(c: Ctx): void {
    const { called, passed } = this;
    for (let i = passed.length - 2; i >= 0; i -= 2) if (dist2(passed[i] - c.px, passed[i + 1] - c.pz) > CALL_MAX_M) passed.splice(i, 2);
    for (let i = 0; i < called.length; i += 2) {
      const x = called[i],
        z = called[i + 1];
      if (dist2(x - c.px, z - c.pz) < CALL_TAKE_M && !this.hasPassed(x, z)) passed.push(x, z);
    }
  }

  private hasPassed(x: number, z: number): boolean {
    for (let i = 0; i < this.passed.length; i += 2) if (this.passed[i] === x && this.passed[i + 1] === z) return true;
    return false;
  }

  private bringHerd(c: Ctx, x: number, z: number): void {
    if (dist2(x - c.px, z - c.pz) > CALL_MAX_M || this.hasPassed(x, z) || this.world.pisteAt(x, z)) return;
    if (this.deer.some((d) => d.active && dist2(d.x - x, d.z - z) < CALL_THERE_M)) return;
    // spawnHidden also looks 4 s ahead, so it never lets a herd in for a driver coming straight at the place
    const far = dist2(x - c.cam.x, z - c.cam.z) > CALL_FAR_M;
    if (!c.fill && !far && !spawnHidden(c, x, this.world.heightAt(x, z), z, 500, 60, 10)) return;
    let h = this.freeHerd(c, true);
    if (h < 0) h = this.freeHerd(c, false);
    if (h < 0) return;
    for (const d of this.deer) if (d.herd === h) d.active = false;
    this.herdX[h] = x;
    this.herdZ[h] = z;
    this.placeHerd(h, x, z, 3 + this.rng.int(5));
  }

  private freeHerd(c: Ctx, keepPassed: boolean): number {
    for (let h = 0; h < HERDS; h++) if (this.deer.every((d) => !d.active || d.herd !== h || (this.unwatched(c, d) && !this.calledTo(d, keepPassed)))) return h;
    return -1;
  }

  private calledTo(d: Deer, evenPassed: boolean): boolean {
    const { called } = this;
    for (let i = 0; i < called.length; i += 2)
      if (dist2(called[i] - d.x, called[i + 1] - d.z) < CALL_THERE_M && (evenPassed || !this.hasPassed(called[i], called[i + 1]))) return true;
    return false;
  }

  private unwatched(c: Ctx, d: Deer): boolean {
    return !d.fight && !d.crash && !d.blocker && !d.ridden && dist2(d.x - c.px, d.z - c.pz) > CALL_TAKE_M && unseenR(c, d.x, d.y, d.z, 500, 1);
  }

  update(c: Ctx): void {
    const herds = new Set<number>();
    this.stepCalled(c);
    this.cullDeer(c, herds);
    this.stepHerderGroup(c, herds);
    this.stepBlockers(c);
    for (const d of this.deer) if (d.active) this.stepDeer(c, d);
    if (c.dt > 0) this.keepApart(GIVE_V * c.dt);
  }

  /** The one that walks goes round; two that stand in each other set off. */
  private keepApart(most: number): void {
    const all = this.deer;
    for (let i = 0; i < all.length; i++) {
      const a = all[i];
      if (!a.active || a.crash || a.ridden || a.dead) continue;
      for (let j = i + 1; j < all.length; j++) {
        const b = all[j];
        if (!b.active || b.crash || b.ridden || b.dead || Math.abs(a.x - b.x) > 2 || Math.abs(a.z - b.z) > 2) continue;
        this.part(a, b, most);
      }
    }
  }

  private part(a: Deer, b: Deer, most: number): void {
    if (!deerOverlap(a, b)) return;
    const aw = a.v > 0.02,
      bw = b.v > 0.02;
    const { x, z } = PUSH;
    if (aw) giveWay(this.world, a, bw ? -x / 2 : -x, bw ? -z / 2 : -z, most);
    if (bw) giveWay(this.world, b, aw ? x / 2 : x, aw ? z / 2 : z, most);
    if (aw || bw || a.fight) return;
    a.lying = false;
    a.walking = true;
    a.pace = 0.7;
    a.t = 2;
    a.face = Math.atan2(x, z);
  }

  private cullDeer(c: Ctx, herds: Set<number>): void {
    for (const d of this.deer) {
      if (!d.active) continue;
      if (dist2(d.x - c.px, d.z - c.pz) > 560) {
        d.active = false;
        d.fight = null;
        d.crash = null;
      } else herds.add(d.herd);
    }
  }

  private stepHerderGroup(c: Ctx, herds: Set<number>): void {
    const dt = c.dt;
    const H = this.herder;
    if (H.active) {
      if (dist2(H.x - c.px, H.z - c.pz) > 600) {
        H.active = false;
        for (const d of this.deer) if (d.herd === HERDER) d.active = false;
      } else {
        H.ang += dt * 0.025;
        const tx = H.cx + Math.cos(H.ang) * 40,
          tz = H.cz + Math.sin(H.ang) * 40;
        const mx = tx - H.x,
          mz = tz - H.z;
        if (dist2(mx, mz) > 0.01) H.yaw += angDiff(H.yaw, Math.atan2(-mx, -mz)) * Math.min(1, dt * 2);
        const pace = Math.min(0.8, HERDER_V / (dist2(mx, mz) || 1)) * dt;
        slideSolidMove(this.world, wallsOf(this.world), H, mx * pace, mz * pace, 0.8, H.y, H, dt);
        H.y = this.world.heightAt(H.x, H.z);
        this.herdX[HERDER] = H.x + Math.sin(H.yaw) * 9;
        this.herdZ[HERDER] = H.z + Math.cos(H.yaw) * 9;
      }
    } else if (dist2(c.px - VILLAGE.x, c.pz - VILLAGE.z) < 1000) this.spawnHerder(c);
    if (herds.size < HERDS + (H.active ? 1 : 0)) {
      for (let h = 0; h < HERDS; h++)
        if (!herds.has(h)) {
          this.spawnHerd(c, h);
          break;
        }
    }
  }

  private stepBlockers(c: Ctx): void {
    const dt = c.dt;
    this.blockCooldown -= dt;
    if (this.blockCooldown <= 0) {
      this.blockCooldown = this.rng.range(50, 110);
      const segs = this.net.segmentsNear(c.px, c.pz, 200, this.segs);
      const mains = segs.filter((s) => {
        const k = this.net.roads[this.net.segR[s]].kind;
        const d = dist2(this.net.segX[s] - c.px, this.net.segZ[s] - c.pz);
        return (k === "main" || k === "street") && d > 40;
      });
      const d = this.deer.find((q) => q.active && !q.blocker && dist2(q.x - c.px, q.z - c.pz) < 450) ?? null;
      if (mains.length && d) {
        const s = mains[this.rng.int(mains.length)];
        d.blocker = true;
        d.bx = this.net.segX[s];
        d.bz = this.net.segZ[s];
        d.blockT = this.rng.range(45, 80);
        if (dist2(d.x - d.bx, d.z - d.bz) > 60) {
          const nx = d.bx + this.rng.range(-25, 25),
            nz = d.bz + this.rng.range(-25, 25);
          if (unseenR(c, d.x, d.y, d.z, 500, 1) && spawnHidden(c, nx, this.world.heightAt(nx, nz), nz, 500, 40, 1)) {
            d.x = nx;
            d.z = nz;
          } else if (dist2(d.x - d.bx, d.z - d.bz) > 150) d.blocker = false;
        }
      }
    }
  }

  private stepDeer(c: Ctx, d: Deer): void {
    const dt = c.dt;
    if (!d.active) return;
    if (d.crash) {
      this.stepCrash(d, c);
      c.bodies.push(d);
      c.obstacles.push(d.x, d.z);
      return;
    }
    const tc = this.vehicles?.trafficAt(d.x, d.z, d.r * d.scale) ?? null;
    if (tc && !d.fight) {
      this.trafficHit(d, tc);
      if (d.crash) {
        c.bodies.push(d);
        c.obstacles.push(d.x, d.z);
        return;
      }
    }
    if (!d.blocker) c.obstacles.push(d.x, d.z);
    if (d.fight) {
      d.v = d.pace = 6;
      d.face = d.yaw;
      d.lying = false;
      d.rest = 0;
      d.walking = true;
      d.phase += strideRad(d.v / d.scale) * dt;
      d.graze += ((d.fight.mode === "charge" ? 0.55 : 0) - d.graze) * Math.min(1, dt * 4);
      c.bodies.push(d);
      return;
    }
    d.t -= dt;
    let tx = this.herdX[d.herd],
      tz = this.herdZ[d.herd];
    if (d.blocker) {
      tx = d.bx;
      tz = d.bz;
      const dist = dist2(tx - d.x, tz - d.z);
      if (dist < 1.2) {
        d.walking = false;
        d.blockT -= dt;
        if (d.blockT <= 0) {
          d.blocker = false;
          this.herdX[d.herd] = d.x + this.rng.range(-30, 30);
          this.herdZ[d.herd] = d.z + this.rng.range(-30, 30);
        }
      } else {
        d.walking = true;
        d.face = Math.atan2(-(tx - d.x), -(tz - d.z));
      }
      d.pace = 1.1;
      c.obstacles.push(d.x, d.z);
    } else if (d.t <= 0) {
      d.t = this.rng.range(3, 10);
      d.walking = this.rng.chance(0.4);
      const far = dist2(tx - d.x, tz - d.z) > 10;
      if (far) {
        d.walking = true;
        d.face = Math.atan2(-(tx - d.x), -(tz - d.z)) + this.rng.range(-0.5, 0.5);
      } else if (d.walking) d.face = d.yaw + this.rng.range(-1.5, 1.5);
      if (d.walking) d.pace = this.rng.range(0.5, 0.9);
      d.lying = !d.walking && d.herd !== HERDER && this.rng.chance(LIE_CHANCE) && !this.world.isOnRoad(d.x, d.z);
      if (d.lying) d.t = this.rng.range(...LIE_S);
    }
    const pd = dist2(d.x - c.px, d.z - c.pz);
    if (d.spookT && d.spookT > 0) {
      d.spookT -= dt;
      d.walking = true;
      d.blocker = false;
      d.pace = d.spookT > 1.5 ? 6.5 : 3;
      d.face = Math.atan2(c.px - d.x, c.pz - d.z);
      d.t = 2;
    } else if (pd < (d.herd === HERDER ? 2.2 : 5) && !d.blocker) {
      d.walking = true;
      d.pace = STEP_OFF_V;
      d.face = Math.atan2(c.px - d.x, c.pz - d.z);
      d.t = 2;
    }
    if (d.asideWait! > 0) this.stepAside(d, dt);
    if (d.lying && (d.walking || d.blocker || pd < WAKE_M)) {
      d.lying = false;
      d.t = Math.min(d.t, 4);
    }
    this.steer(d, dt);
    const x0 = d.x,
      z0 = d.z;
    if (d.v > 0.01 && animalMove(this.world, d, -Math.sin(d.yaw) * d.v * dt, -Math.cos(d.yaw) * d.v * dt, 0.5 * d.scale, null, dt)) {
      const s = Math.sin(d.yaw) * NAV.nz - Math.cos(d.yaw) * NAV.nx >= 0 ? 1 : -1;
      d.yaw += angDiff(d.yaw, Math.atan2(NAV.nz * s, -NAV.nx * s)) * Math.min(1, dt * 3);
      d.face = d.yaw;
    }
    if (wallsOf(this.world).pushOut(d.x, d.z, 0.7 * d.scale)) {
      d.x = WALL.x;
      d.z = WALL.z;
      const s = Math.sin(d.yaw) * WALL.nz - Math.cos(d.yaw) * WALL.nx >= 0 ? 1 : -1;
      d.yaw += angDiff(d.yaw, Math.atan2(WALL.nz * s, -WALL.nx * s)) * Math.min(1, dt * 3);
      d.face = d.yaw;
      if (!d.blocker && wallsOf(this.world).pushOut(this.herdX[d.herd], this.herdZ[d.herd], 3)) {
        this.herdX[d.herd] = WALL.x;
        this.herdZ[d.herd] = WALL.z;
      }
    }
    if (d.v > 0.01) this.vehicles?.keepOut(d, 0.45 * d.scale);
    if (d.asideT! > 0) d.asideStuck = (d.x - x0) * d.asideX! + (d.z - z0) * d.asideZ! < 0.2 * d.v * dt ? d.asideStuck! + dt : 0;
    if (d.walking) this.turnBack(d, dist2(d.x - x0, d.z - z0) < 0.2 * d.v * dt, dt);
    d.y = this.world.heightAt(d.x, d.z);
    d.phase += strideRad(d.v / d.scale) * dt;
    d.graze += ((d.walking || d.rest > 0 ? 0 : 1) - d.graze) * Math.min(1, dt * 1.2);
    c.bodies.push(d);
  }

  /** Runs off the strip it was sent from, then stands beside it until the bus has passed. */
  private stepAside(d: Deer, dt: number): void {
    d.asideWait! -= dt;
    d.asideT! -= dt;
    d.t = 1;
    d.walking = d.asideT! > 0;
    if (!d.walking) return;
    if (d.asideStuck! > ASIDE_STUCK_S) {
      d.asideStuck = 0;
      d.asideX = -d.asideX!;
      d.asideZ = -d.asideZ!;
    }
    d.pace = ASIDE_V;
    d.face = Math.atan2(-d.asideX!, -d.asideZ!);
  }

  private turnBack(d: Deer, held: boolean, dt: number): void {
    d.heldT = held ? (d.heldT ?? 0) + dt : 0;
    if (d.heldT < HELD_S) return;
    d.heldT = 0;
    if (d.blocker) {
      d.blocker = false;
      this.herdX[d.herd] = d.x + Math.sin(d.yaw) * 20;
      this.herdZ[d.herd] = d.z + Math.cos(d.yaw) * 20;
    }
    d.face = d.yaw + Math.PI + this.rng.range(-0.8, 0.8);
    d.t = 4;
  }

  private steer(d: Deer, dt: number): void {
    const flees = d.walking && d.pace > HURRY_V;
    followRest(d, dt, d.v < 0.02, flees);
    const pace = d.walking && d.rest < RISEN ? d.pace : 0;
    const rush = Math.max(pace, d.v) > HURRY_V;
    const change = (rush ? HURRY_ACCEL : CALM_ACCEL) * dt;
    d.v += clamp(pace - d.v, -change, change);
    if (!d.walking || d.rest > RISEN) return;
    const most = (rush ? HURRY_TURN : CALM_TURN) * dt;
    d.yaw += clamp(angDiff(d.yaw, d.face) * Math.min(1, dt * (rush ? 8 : 3)), -most, most);
  }

  owns(b: object): boolean {
    return this.deer.includes(b as Deer);
  }

  hit(b: object, h: DeerHit, fromX: number, fromZ: number, time = 0): DeerHitResult | null {
    const d = b as Deer;
    if (!this.deer.includes(d) || !d.active) return null;
    if (d.crash && d.crash.phase !== "limp" && d.crash.phase !== "stumble") return null;
    if (!Number.isFinite(h.ux + h.uz + h.rel + h.carMass) || h.rel <= 0.3) return null;
    this.crashStats.hits++;
    const s = d.scale;
    const dvx = -Math.sin(d.yaw) * d.v,
      dvz = -Math.cos(d.yaw) * d.v;
    const cr: DeerCrash = d.crash ?? {
      phase: "stumble",
      t: 0,
      dur: 1,
      body: null,
      hit: h,
      proxy: { x: 0, y: 0, z: 0, yaw: 0, vx: 0, vz: 0, len: 4, wid: 1.8, prof: [] },
      carT: 0,
      vx: 0,
      vz: 0,
      fromX,
      fromZ,
      q: new THREE.Quaternion(),
      p: new THREE.Vector3(),
      foldF: 0,
      foldH: 0,
      flail: 0,
      head: 0,
      q0: new THREE.Quaternion(),
      h0: 0,
      yawT: 0,
      peak: 0,
      puffT: 0,
      thudT: 0,
      bonnet: false,
      seed: (time * 7.13 + d.phase) % 6.28,
    };
    cr.hit = h;
    cr.fromX = fromX;
    cr.fromZ = fromZ;
    cr.t = 0;
    cr.bonnet = false;
    const g = this.world.heightAt(d.x, d.z);
    const res: DeerHitResult = { J: 0, down: false, vx: 0, vy: 0, vz: 0 };
    if (h.rel > 6.5) {
      const body = new DeerBody(s);
      body.pos.set(d.x, g + COM_H * s, d.z);
      body.q.setFromEuler(E.set(0, d.yaw, 0, "YXZ"));
      body.vel.set(dvx, 0, dvz);
      res.J = body.impulse(h.ux, h.uz, h.rel, h.hb, h.carMass, g);
      cr.body = body;
      cr.phase = "tumble";
      cr.carT = h.car ? 2.5 : 0;
      cr.peak = h.rel;
      res.down = true;
      res.vx = body.vel.x;
      res.vy = body.vel.y;
      res.vz = body.vel.z;
      this.crashStats.tumbles++;
    } else {
      const m = 120 * s * s * s;
      const J = (1.15 * h.rel) / (1 / m + 1 / h.carMass);
      res.J = J;
      cr.vx = dvx * 0.3 + (h.ux * J) / m;
      cr.vz = dvz * 0.3 + (h.uz * J) / m;
      cr.body = null;
      cr.phase = "stumble";
      cr.carT = h.car ? 1.5 : 0;
      cr.dur = 0.5 + dist2(cr.vx, cr.vz) * 0.12;
      cr.peak = Math.max(cr.peak, h.rel);
      res.vx = cr.vx;
      res.vz = cr.vz;
    }
    d.crash = cr;
    d.lying = false;
    d.rest = 0;
    d.fight = downFight();
    d.walking = true;
    d.blocker = false;
    this.onPuff?.(d.x, d.z, Math.min(1.4, 0.4 + h.rel / 12), h.ux * h.rel * 0.3, h.uz * h.rel * 0.3);
    return res;
  }

  kill(b: object, fx: number, fz: number, time = 0): boolean {
    const d = b as Deer;
    if (!this.deer.includes(d) || !d.active || d.dead) return false;
    const l = dist2(fx, fz) || 1;
    if (!d.crash || d.crash.phase === "stumble" || d.crash.phase === "limp")
      this.hit(d, { ux: fx / l, uz: fz / l, rel: 7.5, carMass: 400, hb: 0.9 }, d.x - fx / l, d.z - fz / l, time);
    else if (d.crash.phase === "rise") {
      d.crash.phase = "stun";
      d.crash.t = 0;
    }
    d.dead = true;
    return true;
  }

  mountable(x: number, z: number, r: number): MountableDeer | null {
    let best: Deer | null = null,
      bd = r * r;
    for (const d of this.deer) {
      if (!d.active || d.dead || d.ridden || d.scale < 0.8) continue;
      if (d.crash && d.crash.phase !== "limp") continue;
      const q = (d.x - x) ** 2 + (d.z - z) ** 2;
      if (q < bd) (bd = q), (best = d);
    }
    if (!best) return null;
    const d = best;
    return {
      ref: d,
      x: d.x,
      z: d.z,
      yaw: d.yaw,
      v: d.v,
      scale: d.scale,
      tint: d.tint,
      herded: d.herd === HERDER,
      spooked: !!d.crash || (d.spookT ?? 0) > 0,
    };
  }

  take(ref: object): boolean {
    const d = ref as Deer;
    if (!this.deer.includes(d) || !d.active || d.dead || d.ridden) return false;
    d.active = false;
    d.ridden = true;
    d.crash = null;
    d.fight = null;
    d.blocker = false;
    return true;
  }

  release(ref: object, x: number, z: number, yaw: number, v: number, spook: number): void {
    const d = ref as Deer;
    if (!this.deer.includes(d)) return;
    d.ridden = false;
    if (!Number.isFinite(x + z + yaw)) return;
    d.active = true;
    d.dead = false;
    d.x = x;
    d.z = z;
    d.y = this.world.heightAt(x, z);
    d.yaw = d.face = yaw;
    d.lying = false;
    d.rest = 0;
    d.v = d.pace = Math.max(0, v);
    d.walking = d.v > 0.2;
    d.t = 3;
    d.crash = null;
    d.fight = null;
    d.spookT = spook;
    d.asideT = d.asideWait = 0;
    if (!Number.isFinite(this.herdX[d.herd]) || !Number.isFinite(this.herdZ[d.herd])) {
      this.herdX[d.herd] = x;
      this.herdZ[d.herd] = z;
    }
  }

  adopt(x: number, z: number, yaw: number, scale: number, tint: number, spook: number): boolean {
    const d = this.deer.find((q) => !q.active && !q.ridden);
    if (!d || !Number.isFinite(x + z + yaw)) return false;
    const used = new Set(this.deer.filter((q) => q.active).map((q) => q.herd));
    let h = 0;
    while (h < HERDS && used.has(h)) h++;
    if (h >= HERDS) h = this.deer.find((q) => q.active && q.herd !== HERDER)?.herd ?? 0;
    else (this.herdX[h] = x), (this.herdZ[h] = z);
    d.herd = h;
    d.scale = scale;
    d.tint = Math.max(0, Math.min(REINDEER_COATS.length - 1, tint | 0));
    d.blocker = false;
    d.ridden = true;
    this.release(d, x, z, yaw, 0, spook);
    return true;
  }

  anyNear(x: number, z: number, r: number): boolean {
    for (const d of this.deer) if (d.active && dist2(d.x - x, d.z - z) < r) return true;
    return false;
  }

  /** Sends reindeer off a strip that runs `length` m from x, z along the unit vector fx, fz. True when one has only now noticed. */
  makeWay(x: number, z: number, fx: number, fz: number, length: number, half: number): boolean {
    let noticed = false;
    for (const d of this.deer) {
      if (!d.active || d.crash || d.fight || d.dead) continue;
      const dx = d.x - x,
        dz = d.z - z;
      const along = dx * fx + dz * fz;
      if (along < 0 || along > length) continue;
      const out = dz * fx - dx * fz;
      if (Math.abs(out) > half) {
        if (d.asideWait! > 0 && Math.abs(out) < half + ASIDE_WAIT_M) d.asideWait = ASIDE_WAIT_S;
        continue;
      }
      if (!(d.asideT! > 0)) {
        if (!(d.asideWait! > 0)) noticed = true;
        d.asideStuck = 0;
        d.asideX = out < 0 ? fz : -fz;
        d.asideZ = out < 0 ? -fx : fx;
      }
      d.asideT = ASIDE_KEEP_S;
      d.asideWait = ASIDE_WAIT_S;
    }
    return noticed;
  }

  spook(ref: object, secs: number): void {
    const d = ref as Deer;
    if (!this.deer.includes(d) || !d.active || d.dead) return;
    d.spookT = secs;
    d.blocker = false;
    this.onSay?.(SNORT[Math.floor(Math.random() * SNORT.length)], d.x, d.y + 2.1 * d.scale, d.z);
  }

  private trafficHit(d: Deer, v: TrafficCar): void {
    const fx = -Math.sin(v.yaw),
      fz = -Math.cos(v.yaw);
    const rel = v.v - (-Math.sin(d.yaw) * d.v * fx + -Math.cos(d.yaw) * d.v * fz);
    const [len, wid] = Vehicles.dims(v.type);
    const kind = TRAFFIC_KIND[v.type] ?? "car";
    const prof = kind === "flat" ? [len / 2, 3.0, -len / 2, 3.0] : carProfile(kind, len);
    const r = this.hit(
      d,
      {
        ux: fx,
        uz: fz,
        rel,
        carMass: TRAFFIC_MASS[v.type] ?? 1400,
        hb: kind === "flat" ? 0.9 : kind === "snowmobile" ? 0.45 : 0.5,
        car: (o) => {
          if (!v.active) return false;
          o.x = v.x;
          o.y = v.y;
          o.z = v.z;
          o.yaw = v.yaw;
          o.vx = -Math.sin(v.yaw) * v.v;
          o.vz = -Math.cos(v.yaw) * v.v;
          o.len = len;
          o.wid = wid;
          o.prof = prof;
          return true;
        },
      },
      v.x,
      v.z,
    );
    if (!r) return;
    this.crashStats.traffic++;
    this.onSound?.("thump", d.x, d.y + 0.8, d.z, Math.min(1.1, 0.4 + rel * 0.06), 0.75);
    if (rel > 8) this.onSound?.("crunch", d.x, d.y + 0.8, d.z, 0.4, 0.8);
  }

  private stepCrash(d: Deer, c: Ctx): void {
    const cr = d.crash!;
    const dt = c.dt;
    cr.t += dt;
    cr.puffT -= dt;
    cr.thudT -= dt;
    switch (cr.phase) {
      case "stumble":
        this.stepCrashStumble(d, cr, c);
        break;
      case "tumble":
        this.stepCrashTumble(d, cr, c);
        break;
      case "stun":
        this.stepCrashStun(d, cr, c);
        break;
      case "rise":
        this.stepCrashRise(d, cr, c);
        break;
      case "limp":
        this.stepCrashLimp(d, cr, c);
        break;
    }
    const tr = this.crashStats;
    tr.last = {
      phase: cr.phase,
      x: d.x,
      y: cr.phase === "tumble" || cr.phase === "stun" || cr.phase === "rise" ? cr.p.y : d.y,
      z: d.z,
      up: Y.set(0, 1, 0).applyQuaternion(cr.q).y,
      v: cr.body ? cr.body.vel.length() : d.v,
    };
  }

  private stepCrashStumble(d: Deer, cr: DeerCrash, c: Ctx): void {
    const dt = c.dt;
    const s = d.scale;
    const w = this.world;
    let v = dist2(cr.vx, cr.vz);
    if (v > 1e-3) {
      const nv = Math.max(0, v - 5.5 * dt);
      cr.vx *= nv / v;
      cr.vz *= nv / v;
    }
    const ux = cr.hit.ux,
      uz = cr.hit.uz;
    const lat = (d.x - cr.fromX) * -uz + (d.z - cr.fromZ) * ux;
    const sg = Math.abs(lat) > 0.05 ? Math.sign(lat) : cr.seed > 3.14 ? 1 : -1;
    const vlat = cr.vx * -uz + cr.vz * ux;
    if (cr.t > 0.25 && vlat * sg < 3) {
      cr.vx += -uz * sg * 6 * dt;
      cr.vz += ux * sg * 6 * dt;
    }
    if (cr.carT > 0 && cr.hit.car) {
      cr.carT -= dt;
      const o = cr.proxy;
      if (cr.hit.car(o)) {
        const fx = -Math.sin(o.yaw),
          fz = -Math.cos(o.yaw);
        const ddx = d.x - o.x,
          ddz = d.z - o.z;
        const a = ddx * fx + ddz * fz,
          sd = ddx * -fz + ddz * fx;
        const front = o.len / 2 + 0.35 * s;
        if (a > 0 && a < front && Math.abs(sd) < o.wid / 2 + 0.2) {
          d.x += fx * (front - a);
          d.z += fz * (front - a);
          const cv = o.vx * fx + o.vz * fz,
            dv = cr.vx * fx + cr.vz * fz;
          if (dv < cv) {
            const k = cv - dv;
            cr.vx += fx * k;
            cr.vz += fz * k;
            const m = 120 * s * s * s;
            cr.hit.onCar?.(-fx * k * m, -fz * k * m, 0, k);
          }
        }
      } else cr.carT = 0;
    }
    v = dist2(cr.vx, cr.vz);
    P.set(d.x + cr.vx * dt, 0, d.z + cr.vz * dt);
    if (w.collide(P, 0.5 * s)) (cr.vx *= 0.3), (cr.vz *= 0.3);
    if (Number.isFinite(P.x + P.z)) (d.x = P.x), (d.z = P.z);
    d.y = w.heightAt(d.x, d.z);
    cr.p.set(d.x, d.y + COM_H * s, d.z);
    d.phase += dt * 14;
    d.v = Math.max(1, v);
    if (cr.puffT <= 0 && v > 1.2) {
      cr.puffT = 0.12;
      this.onPuff?.(d.x, d.z, Math.min(0.8, v / 6), cr.vx, cr.vz);
    }
    if (cr.t > cr.dur + 0.4 || (cr.t > cr.dur && v < 0.6)) this.startLimp(d, cr, 3 + cr.peak * 0.4, false);
    return;
  }

  private stepCrashTumble(d: Deer, cr: DeerCrash, c: Ctx): void {
    const dt = c.dt;
    const w = this.world;
    const b = cr.body!;
    b.car = null;
    if (cr.carT > 0 && cr.hit.car) {
      cr.carT -= dt;
      if (cr.hit.car(cr.proxy)) b.car = cr.proxy;
      else cr.carT = 0;
    }
    b.step(dt, w);
    if (b.carJx || b.carJz || b.hitGlass || b.hitCar) cr.hit.onCar?.(b.carJx, b.carJz, b.hitGlass, b.hitCar);
    b.carJx = b.carJz = 0;
    const onCar = Math.max(b.hitCar, b.hitGlass);
    if (onCar > 2 && !cr.bonnet) {
      cr.bonnet = true;
      this.onSound?.("thump", b.pos.x, b.pos.y, b.pos.z, Math.min(1.1, 0.5 + onCar * 0.06), 0.6);
      this.onSound?.("clunk", b.pos.x, b.pos.y, b.pos.z, Math.min(0.8, 0.3 + onCar * 0.04), 0.7);
    }
    if (b.hitGround > 2.2 && cr.thudT <= 0) {
      cr.thudT = 0.25;
      this.onSound?.("thump", b.pos.x, b.pos.y, b.pos.z, Math.min(1, 0.35 + b.hitGround * 0.08), 0.7 + Math.random() * 0.15);
      this.onPuff?.(b.pos.x, b.pos.z, Math.min(1.5, b.hitGround / 4), b.vel.x, b.vel.z);
      cr.puffT = 0.1;
    } else if (b.grounded && cr.puffT <= 0) {
      const hv = dist2(b.vel.x, b.vel.z);
      if (hv > 2) {
        cr.puffT = 0.09;
        this.onPuff?.(b.pos.x, b.pos.z, Math.min(1, hv / 8), b.vel.x, b.vel.z);
      }
    }
    cr.peak = Math.max(cr.peak, b.hitGround);
    d.x = b.pos.x;
    d.z = b.pos.z;
    d.y = w.heightAt(d.x, d.z);
    cr.q.copy(b.q);
    cr.p.copy(b.pos);
    const air = !b.grounded && !b.onCar;
    const spin = b.w.length();
    cr.flail += ((air ? 1 : Math.min(1, spin * 0.25)) - cr.flail) * Math.min(1, dt * 6);
    cr.foldF = cr.foldH = 0;
    cr.head = Math.sin(c.time * 9 + cr.seed) * 0.5 * cr.flail;
    if (b.restT > 0.35 || cr.t > 9 || (b.restT > 0.1 && cr.t > 6)) {
      cr.phase = "stun";
      cr.t = 0;
      cr.dur = clamp(2.5 + cr.peak * 0.25, 2.5, 6) * (0.8 + Math.random() * 0.4);
      cr.body = null;
      cr.q0.copy(cr.q);
      cr.h0 = cr.p.y - d.y;
    }
    return;
  }

  private stepCrashStun(d: Deer, cr: DeerCrash, c: Ctx): void {
    const dt = c.dt;
    const up = Y.set(0, 1, 0).applyQuaternion(cr.q).y;
    const side = Math.abs(up) < 0.6;
    cr.flail = 0;
    cr.foldF = cr.foldH = side ? 0.15 : 1;
    const kick = Math.max(0, Math.sin(c.time * 2.3 + cr.seed) - 0.85) * 4;
    cr.foldH = Math.min(1, cr.foldH + kick * 0.3);
    cr.head = d.dead ? -0.35 : -0.3 + smoothstep(cr.dur - 1.2, cr.dur, cr.t) * 0.6;
    if (d.dead) cr.foldH = side ? 0.15 : 1;
    d.phase += dt * 0.5;
    if (cr.t >= cr.dur && !d.dead) {
      cr.phase = "rise";
      cr.t = 0;
      cr.dur = 1.9;
      cr.q0.copy(cr.q);
      cr.h0 = cr.p.y - d.y;
      V.set(0, 0, -1).applyQuaternion(cr.q);
      cr.yawT = dist2(V.x, V.z) > 0.25 ? Math.atan2(-V.x, -V.z) : d.yaw;
    }
    return;
  }

  private stepCrashRise(d: Deer, cr: DeerCrash, c: Ctx): void {
    const s = d.scale;
    const w = this.world;
    const u = cr.t / cr.dur;
    const u1 = smoothstep(0, 0.45, u),
      u2 = smoothstep(0.45, 1, u);
    Q.setFromEuler(E.set(0.35 * Math.sin(Math.PI * u2), cr.yawT, 0, "YXZ"));
    if (u2 > 0) cr.q.copy(Q);
    else cr.q.copy(cr.q0).slerp(Q, u1);
    const g = w.heightAt(d.x, d.z);
    const hS = 0.5 * s,
      hU = COM_H * s;
    const hh = u2 > 0 ? hS + (hU - hS) * u2 : cr.h0 + (hS - cr.h0) * u1;
    cr.p.set(d.x, g + hh, d.z);
    cr.foldF = 1 - smoothstep(0.45, 0.75, u);
    cr.foldH = 1 - smoothstep(0.65, 1, u);
    cr.flail = 0;
    cr.head = -0.3 + u * 0.3;
    d.y = g;
    if (u >= 1) {
      d.yaw = cr.yawT;
      if (Math.random() < 0.6) this.onSay?.(SNORT[Math.floor(Math.random() * SNORT.length)], d.x, d.y + 2.1 * s, d.z);
      this.startLimp(d, cr, 5 + Math.random() * 3, true);
    }
    return;
  }

  private stepCrashLimp(d: Deer, cr: DeerCrash, c: Ctx): void {
    const dt = c.dt;
    const s = d.scale;
    const w = this.world;
    const ux = cr.hit.ux,
      uz = cr.hit.uz;
    const lat = (d.x - cr.fromX) * -uz + (d.z - cr.fromZ) * ux;
    const sg = Math.abs(lat) > 0.3 ? Math.sign(lat) : cr.seed > 3.14 ? 1 : -1;
    const px = d.x - c.px,
      pz = d.z - c.pz;
    const pd = dist2(px, pz);
    const foot = c.pmode !== "drive" && pd < 12 ? 1 : 0;
    let tx = -uz * sg + ux * 0.6 + foot * (px / (pd || 1)),
      tz = ux * sg + uz * 0.6 + foot * (pz / (pd || 1));
    if (dist2(tx, tz) < 1e-3) (tx = -Math.sin(d.yaw)), (tz = -Math.cos(d.yaw));
    d.yaw += angDiff(d.yaw, Math.atan2(-tx, -tz)) * Math.min(1, dt * 2.5);
    const k = cr.t / cr.dur;
    d.v = (cr.vx || 3.6) * (1 - 0.6 * smoothstep(0.5, 1, k));
    d.walking = true;
    P.set(d.x - Math.sin(d.yaw) * d.v * dt, 0, d.z - Math.cos(d.yaw) * d.v * dt);
    w.collide(P, 0.6 * s);
    if (Number.isFinite(P.x + P.z)) (d.x = P.x), (d.z = P.z);
    d.y = w.heightAt(d.x, d.z);
    d.phase += strideRad(d.v / d.scale) * dt;
    d.graze = Math.max(0, d.graze - dt);
    if (cr.t >= cr.dur) {
      d.crash = null;
      d.t = 1;
      d.walking = false;
      d.face = d.yaw;
    }
    return;
  }

  private startLimp(d: Deer, cr: DeerCrash, dur: number, limp: boolean): void {
    cr.phase = "limp";
    cr.t = 0;
    cr.dur = dur;
    cr.vx = limp ? 3.2 + Math.random() * 1.2 : 2.6;
    cr.vz = limp ? 1 : 0;
    cr.body = null;
    d.fight = null;
    d.walking = true;
  }

  private renderCrash(d: Deer, cr: DeerCrash, time: number, level: number): void {
    const s = d.scale;
    if (cr.phase === "stumble") {
      const v = dist2(cr.vx, cr.vz);
      const fx = -Math.sin(d.yaw),
        fz = -Math.cos(d.yaw);
      const rx = Math.cos(d.yaw),
        rz = -Math.sin(d.yaw);
      const lean = Math.min(0.3, v * 0.07);
      const pf = v > 1e-3 ? (cr.vx * fx + cr.vz * fz) / v : 0,
        pr = v > 1e-3 ? (cr.vx * rx + cr.vz * rz) / v : 0;
      Q.setFromEuler(E.set(pf * lean, d.yaw, pr * lean, "YXZ"));
      cr.q.copy(Q);
      cr.p.set(d.x, d.y + COM_H * s, d.z);
      cr.flail = 0.5;
      cr.foldF = cr.foldH = 0;
      cr.head = 0.2;
    }
    V.set(0, -COM_H * s, 0)
      .applyQuaternion(cr.q)
      .add(cr.p);
    S.setScalar(s);
    M.compose(V, cr.q, S);
    FALL.time = cr.phase === "stumble" ? time * 1.45 : time;
    FALL.seed = cr.seed;
    FALL.flail = cr.flail;
    FALL.head = cr.head + (cr.phase === "stun" ? -0.2 : 0);
    FALL.foldF = cr.foldF;
    FALL.foldH = cr.foldH;
    FALL.slack = cr.phase === "stun";
    this.batch.add(M, fallenDeerPose(POSE, FALL), reindeerCoat(d.tint), antlersOf(d.tint, s), level);
  }

  render(c: Ctx): void {
    this.batch.begin();
    const H = this.herder;
    if (H.active && this.vehicles && lodFor(c, H.x, H.y, H.z, 500) >= 0) {
      const m = this.vehicles.drawExtra(3, H.x, H.y, H.z, H.yaw, 0, H.color);
      const p = this.herderPose;
      seatedPose(p, c.time, 2, false);
      p.crouch = 0.25;
      p.hipL = p.hipR = 1.2;
      p.kneeL = p.kneeR = 1.6;
      p.legOutL = p.legOutR = 0.35;
      p.shL = p.shR = 1.1;
      p.elbowL = p.elbowR = 0.6;
      p.torsoPitch = 0.25;
      p.headYaw = Math.sin(c.time * 0.4) * 0.8;
      P.set(0, 0, 0.45).applyMatrix4(m);
      c.batch.add(P.x, P.y, P.z, H.yaw, p, H.look, lodFor(c, H.x, H.y, H.z, 500));
    }
    for (const d of this.deer) {
      if (!d.active) continue;
      if (lodFor(c, d.x, d.y, d.z, 500) < 0) continue;
      const level = BeastBatch.level(Math.hypot(d.x - c.cam.x, d.y - c.cam.y, d.z - c.cam.z));
      const cr = d.crash;
      if (cr && cr.phase !== "limp") {
        this.renderCrash(d, cr, c.time, level);
        continue;
      }
      const limp = cr && cr.vz > 0 ? 1 : 0;
      const fx = -Math.sin(d.yaw),
        fz = -Math.cos(d.yaw);
      const pitch = Math.atan2(this.world.heightAt(d.x + fx, d.z + fz) - this.world.heightAt(d.x - fx, d.z - fz), 2);
      E.set(clamp(pitch, -0.4, 0.4), d.yaw, 0, "YXZ");
      Q.setFromEuler(E);
      P.set(d.x, d.y, d.z);
      S.setScalar(d.scale);
      M.compose(P, Q, S);
      MOOD.phase = d.phase / TAU;
      MOOD.v = d.v / d.scale;
      MOOD.time = c.time;
      MOOD.seed = d.scale * 40 + d.tint;
      MOOD.graze = d.graze;
      MOOD.slope = pitch;
      MOOD.rest = d.rest;
      deerPose(POSE, MOOD);
      if (limp) {
        POSE.legs[2].a *= 0.35;
        POSE.legs[2].l = Math.max(POSE.legs[2].l, 0.35);
        POSE.lower += Math.max(0, Math.sin(d.phase)) * 0.06;
      }
      this.batch.add(M, bendInto(POSE, followBend(d, c.dt)), reindeerCoat(d.tint), antlersOf(d.tint, d.scale), level);
    }
    this.batch.end();
  }
}
