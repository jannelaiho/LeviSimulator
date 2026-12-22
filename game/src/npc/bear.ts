import * as THREE from "three";
import { rollWeight } from "./gameWeight";
import { playerHeading } from "./animalRig";
import { BeastBatch } from "./beast/batch";
import { BEAR_COAT, bearPose, type BearMood, bearStride } from "./beast/bear";
import { newBeastPose } from "./beast/pose";
import type { World } from "../types";
import { lodFor, unseen, type Body, type BodyReact, type Ctx } from "./common";
import type { PlayerHit } from "./fight";
import { angDiff, clamp, Rng } from "./rng";
import { forestRegistry } from "../world/trees";
import { animalMove, navBusy, navFace, type NavMem } from "./animalNav";
import { audio } from "../audio";
import { wx } from "../weather/state";
import { FEED_AT, FEED_NOTICE } from "../bait/rules";
import { place } from "../place/index.ts";

export const BEAR_INTERVAL_MIN: [number, number] = [5, 9];
export const BEAR_NIGHT_RATE = 0.5;
export const BEAR_VILLAGE = { ...place.core, r: 450 };
const NOTICE = 40;
export const BEAR_BLIPS: { x: number; z: number }[] = [];
export interface BearBait {
  x: number;
  z: number;
  left: number;
}
const CHASE_SPEED = 9;
export const BEAR_KILL = 13;
const MAX_BEARS = 2;
const MAX_MIRRORS = 2;

export interface BearSense {
  vx: number;
  vz: number;
  vehicle: { kind: string; speed: number } | null;
  playingDead: boolean;
  down: boolean;
}

export type BearEvent = "notice" | "calmLeave" | "deadLeave" | "scared" | "hurt" | "carHit" | "chase" | "swipe" | "wounded" | "killed";

interface StepView {
  c: Ctx;
  s: BearSense;
  r: Rng;
  dt: number;
  d: number;
  dx: number;
  dz: number;
  toYaw: number;
  vr: number;
  pspeed: number;
  veh: BearSense["vehicle"];
  inside: boolean;
  reachable: boolean;
  engaged: boolean;
}

type State = "wander" | "sit" | "alert" | "watch" | "chase" | "swipe" | "sniff" | "leave" | "flee" | "down" | "killed";

/** the state's number on the wire (src/npcshare): append only */
export const BEAR_STATES = [
  "wander",
  "sit",
  "alert",
  "watch",
  "chase",
  "swipe",
  "sniff",
  "leave",
  "flee",
  "down",
  "killed",
] as const satisfies readonly State[];

interface MirrorAim {
  key: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  age: number;
}

export interface Bear extends Body, NavMem {
  active: boolean;
  state: State;
  st: number;
  v: number;
  phase: number;
  rear: number;
  sit: number;
  roll: number;
  rollSide: number;
  swipeT: number;
  swipeHit: boolean;
  headYaw: number;
  headPitch: number;
  hp: number;
  wound: number;
  kg: number;
  fear: number;
  calm: number;
  dead: number;
  swipes: number;
  lvx: number;
  lvz: number;
  lastD: number;
  tx: number;
  tz: number;
  life: number;
  scale: number;
}

const V = new THREE.Vector3();
const AT = new THREE.Matrix4();
const E = new THREE.Euler();
const Q = new THREE.Quaternion();
const SIZE = new THREE.Vector3();
const POSE = newBeastPose();
const MOOD: BearMood = { phase: 0, v: 0, time: 0, seed: 0, headPitch: 0, headYaw: 0, rear: 0, sit: 0, roll: 0, kicking: false, swipe: -1 };
const SWIPE_LINES = [
  "The bear swats you into the snow, like a mosquito that talked back.",
  "One swipe. You are now horizontal. Stay that way, it's a good look on you.",
  "The bear explains its position with one paw. You are persuaded.",
];

export class Bears {
  readonly group = new THREE.Group();
  private readonly batch = new BeastBatch("bear", MAX_BEARS + MAX_MIRRORS, "bears");
  readonly list: Bear[] = [];
  /** other players' bears (src/npcshare): drawn like the others, never stepped, never in the bodies; only my shots find them (`copies`) */
  readonly mirrors: Bear[] = [];
  /** I shot the copy `key` of another player's bear */
  onCopyShot: ((key: number, dmg: number, fx: number, fz: number) => void) | null = null;
  private aims: MirrorAim[] = [];
  private drawn: Bear[] | null = null;
  private rng: Rng;
  sense: (() => BearSense) | null = null;
  hitPlayer: ((h: PlayerHit) => void) | null = null;
  panic: ((x: number, z: number, r: number, except: Body) => void) | null = null;
  onEvent: ((e: BearEvent, b: Bear) => void) | null = null;
  wildT = 0;
  nextT: number;
  bait: BearBait | null = null;
  private noises: { x: number; z: number; r: number }[] = [];
  private panicT = 0;
  private readonly q = {} as StepView;
  private readonly g = { want: 0, face: 0, turn: 0, rearT: 0, sitT: 0, hp: 0, hy: 0 };
  lastSense: BearSense | null = null;
  readonly stats = { spawned: 0, swipes: 0, chases: 0, scared: 0, leftCalm: 0 };
  debugPose: "stand" | "sit" | "walk" | "run" | "swipe" | "down" | "sniff" | null = null;

  constructor(
    private world: World,
    seed: number,
  ) {
    this.rng = new Rng(seed);
    this.group.name = "bears";
    this.group.add(this.batch.group);
    this.nextT = this.rng.range(BEAR_INTERVAL_MIN[0], BEAR_INTERVAL_MIN[1]) * 60;
    for (let i = 0; i < MAX_BEARS; i++) {
      const b: Bear = {
        active: false,
        x: 0,
        y: 0,
        z: 0,
        r: 0.85,
        h: 1.3,
        yaw: 0,
        role: "bear",
        kind: "bear",
        fight: null,
        friends: null,
        state: "wander",
        st: 0,
        v: 0,
        phase: 0,
        rear: 0,
        sit: 0,
        roll: 0,
        rollSide: 1,
        swipeT: -1,
        swipeHit: false,
        headYaw: 0,
        headPitch: 0,
        hp: 6,
        wound: 0,
        kg: 0,
        fear: 0,
        calm: 0,
        dead: 0,
        swipes: 0,
        lvx: 0,
        lvz: 0,
        lastD: 1e9,
        tx: 0,
        tz: 0,
        life: 0,
        scale: 1,
      };
      b.react = this.reactFor(b);
      b.onTalk = () => {
        if (b.state === "watch" || b.state === "alert") b.calm += 2.5;
      };
      this.list.push(b);
    }
    for (let i = 0; i < MAX_MIRRORS; i++) {
      const aim: MirrorAim = { key: -1, x: 0, y: 0, z: 0, yaw: 0, age: 0 };
      const react: BodyReact = { strike: (dmg, fx, fz, weapon) => void (weapon && this.onCopyShot?.(aim.key, dmg, fx, fz)), launch: () => false };
      this.mirrors.push({ ...this.list[0], active: false, react, onTalk: undefined });
      this.aims.push(aim);
    }
  }

  mirror(key: number, x: number, y: number, z: number, yaw: number, v: number, code: number, scale: number): boolean {
    let i = this.aims.findIndex((a) => a.key === key);
    if (i < 0) {
      i = this.aims.findIndex((a) => a.key < 0);
      if (i < 0) return false;
      const b = this.mirrors[i];
      b.active = true;
      b.x = x;
      b.y = y;
      b.z = z;
      b.yaw = yaw;
      b.phase = 0;
      b.rear = b.sit = b.roll = b.headYaw = b.headPitch = 0;
      b.swipeT = -1;
      b.st = 0;
      b.scale = clamp(scale, 0.6, 1.8);
    }
    const a = this.aims[i];
    a.key = key;
    a.x = x;
    a.y = y;
    a.z = z;
    a.yaw = yaw;
    a.age = 0;
    const next = BEAR_STATES[code] ?? "wander";
    if (this.mirrors[i].state !== next) this.mirrors[i].st = 0;
    this.mirrors[i].v = v;
    this.mirrors[i].state = next;
    return true;
  }

  copies(out: Body[]): void {
    for (const b of this.mirrors) if (b.active && b.state !== "killed") out.push(b);
  }

  unmirror(key: number): void {
    const i = this.aims.findIndex((a) => a.key === key);
    if (i < 0) return;
    this.aims[i].key = -1;
    this.mirrors[i].active = false;
  }

  eachMirror(fn: (key: number, b: Bear, age: number) => void): void {
    for (let i = 0; i < MAX_MIRRORS; i++) if (this.aims[i].key >= 0) fn(this.aims[i].key, this.mirrors[i], this.aims[i].age);
  }

  private stepMirror(b: Bear, a: MirrorAim, dt: number): void {
    a.age += dt;
    const lead = Math.min(a.age, 0.5) * b.v;
    const gx = a.x - Math.sin(a.yaw) * lead,
      gz = a.z - Math.cos(a.yaw) * lead;
    const k = Math.min(1, dt * 6);
    if (Math.hypot(gx - b.x, gz - b.z) > 12) {
      b.x = gx;
      b.z = gz;
    } else {
      b.x += (gx - b.x) * k;
      b.z += (gz - b.z) * k;
    }
    b.y = this.world.heightAt(b.x, b.z);
    b.yaw += angDiff(b.yaw, a.yaw) * k;
    const s = b.state;
    const j = Math.min(1, dt * 3);
    b.rear += ((s === "swipe" ? 0.55 : s === "alert" ? 1 : 0) - b.rear) * j;
    b.sit += ((s === "sit" ? 1 : 0) - b.sit) * j;
    b.roll += ((s === "down" || s === "killed" ? 1 : 0) - b.roll) * Math.min(1, dt * 5);
    b.headPitch += ((s === "sniff" ? 0.75 : 0) - b.headPitch) * j;
    b.swipeT = s === "swipe" ? (Math.max(0, b.swipeT) + dt / 0.95) % 1 : -1;
    b.st += dt;
    b.phase = (b.phase + (b.v * dt * Math.PI * 2) / (bearStride(b.v) * b.scale)) % (Math.PI * 200);
  }

  get activeCount(): number {
    let n = 0;
    for (const b of this.list) if (b.active) n++;
    return n;
  }

  noise(x: number, z: number, r: number): void {
    if (this.noises.length < 8) this.noises.push({ x, z, r });
  }

  private reactFor(b: Bear): BodyReact {
    return {
      strike: (dmg, fx, fz, weapon) => this.struck(b, dmg, fx, fz, weapon),
      launch: (vx, _vy, vz) => this.launched(b, vx, vz),
    };
  }

  okSpot(x: number, z: number, minForest = 0.3): boolean {
    const w = this.world;
    if (Math.hypot(x - BEAR_VILLAGE.x, z - BEAR_VILLAGE.z) < BEAR_VILLAGE.r) return false;
    if (w.isOnRoad(x, z) || w.pisteAt(x, z)) return false;
    V.set(x, 0, z);
    if (w.collide(V, 1.5)) return false;
    const f = forestRegistry.current;
    if (minForest > 0 && f && f.densityAt(x, z) < minForest) return false;
    return Number.isFinite(w.heightAt(x, z));
  }

  spawnAt(x: number, z: number, tx: number, tz: number, state: State = "wander"): Bear | null {
    const b = this.list.find((q) => !q.active);
    if (!b || !Number.isFinite(x + z)) return null;
    b.active = true;
    b.x = x;
    b.z = z;
    b.y = this.world.heightAt(x, z);
    b.tx = tx;
    b.tz = tz;
    b.yaw = Math.atan2(-(tx - x), -(tz - z));
    b.state = state;
    b.st = 0;
    b.v = 0;
    b.rear = b.sit = b.roll = 0;
    b.swipeT = -1;
    b.hp = 6;
    b.wound = 0;
    b.fear = 0;
    b.calm = 0;
    b.dead = 0;
    b.swipes = 0;
    b.lastD = 1e9;
    b.life = 0;
    b.headYaw = b.headPitch = 0;
    const w = rollWeight("bear");
    b.kg = w.kg;
    b.scale = 1 + (w.size - 1) * 1.2;
    this.stats.spawned++;
    return b;
  }

  private trySpawn(c: Ctx): boolean {
    const r = this.rng;
    for (let k = 0; k < 24; k++) {
      const a = r.next() * Math.PI * 2,
        d = r.range(80, 140);
      const x = c.px + Math.cos(a) * d,
        z = c.pz + Math.sin(a) * d;
      if (!this.okSpot(x, z, 0.35)) continue;
      if (!unseen(c, x, this.world.heightAt(x, z), z)) continue;
      const off = r.range(-25, 25);
      const px = c.px + Math.cos(a + Math.PI / 2) * off,
        pz = c.pz + Math.sin(a + Math.PI / 2) * off;
      return !!this.spawnAt(x, z, px, pz);
    }
    return false;
  }

  spawnNear(c: Ctx, dist = 30): Bear | null {
    for (const b of this.list) if (b.active) b.active = false;
    const [fx, fz] = playerHeading(c);
    const x = c.px + fx * dist,
      z = c.pz + fz * dist;
    const b = this.spawnAt(x, z, c.px, c.pz);
    if (b) b.lastD = dist;
    return b;
  }

  private struck(b: Bear, dmg: number, fx: number, fz: number, weapon: boolean): void {
    if (!b.active || b.state === "killed" || (b.state === "down" && !weapon)) return;
    if (b.state === "flee" && !(weapon && dmg >= 1.5)) return;
    audio.play("groan", b, { gain: 0.9, pitch: 0.38 });
    if (weapon) {
      b.hp -= dmg;
      b.fear += dmg * 0.9;
      b.wound += dmg;
      b.x += fx * Math.min(0.4, dmg * 0.08);
      b.z += fz * Math.min(0.4, dmg * 0.08);
    }
    if (b.wound >= BEAR_KILL) {
      this.kill(b);
      return;
    }
    if (b.state === "down") return;
    if (weapon && dmg >= 1.5) {
      b.fear = 0;
      b.swipeT = -1;
      const d0 = Math.hypot(b.x - this.px, b.z - this.pz);
      if (d0 < 2.6) this.startSwipe(b);
      else {
        b.state = "watch";
        this.setState(b, "chase");
      }
      audio.play("groan", b, { gain: 1, pitch: 0.3, delay: 0.25 });
      this.onEvent?.("wounded", b);
      return;
    }
    if (b.hp <= 0 || b.fear >= 4) {
      this.toFlee(b, "hurt");
      return;
    }
    const d = Math.hypot(b.x - this.px, b.z - this.pz);
    if (d < 2.6) this.startSwipe(b);
    else this.setState(b, "chase");
  }

  kill(b: Bear): void {
    if (b.state === "killed") return;
    b.swipeT = -1;
    b.v = 0;
    b.rollSide = this.rng.chance(0.5) ? 1 : -1;
    this.setState(b, "killed");
    audio.play("groan", b, { gain: 0.8, pitch: 0.28 });
    audio.play("thump", b, { gain: 0.9, pitch: 0.5, delay: 0.5 });
    this.onEvent?.("killed", b);
  }

  private launched(b: Bear, vx: number, vz: number): boolean {
    if (!b.active || b.state === "down" || b.state === "killed") return false;
    const k = 1;
    b.lvx = Number.isFinite(vx) ? vx * k : 0;
    b.lvz = Number.isFinite(vz) ? vz * k : 0;
    b.rollSide = this.rng.chance(0.5) ? 1 : -1;
    b.hp -= 2;
    this.setState(b, "down");
    audio.play("thump", b, { gain: 1, pitch: 0.6 });
    audio.play("groan", b, { gain: 0.9, pitch: 0.35, delay: 0.3 });
    this.onEvent?.("carHit", b);
    return true;
  }

  private px = 0;
  private pz = 0;

  private setState(b: Bear, s: State): void {
    if (b.state === s) return;
    b.state = s;
    b.st = 0;
    if (s === "chase") {
      this.stats.chases++;
      this.onEvent?.("chase", b);
    }
  }

  private toFlee(b: Bear, why: BearEvent): void {
    if (b.state === "flee") return;
    this.setState(b, "flee");
    b.swipeT = -1;
    this.stats.scared++;
    audio.play("groan", b, { gain: 0.8, pitch: 0.45 });
    this.onEvent?.(why, b);
  }

  private startSwipe(b: Bear): void {
    if (b.state === "swipe") return;
    this.setState(b, "swipe");
    b.swipeT = 0;
    b.swipeHit = false;
    audio.play("groan", b, { gain: 1, pitch: 0.32 });
  }

  update(c: Ctx): void {
    const dt = c.dt;
    for (let i = 0; i < MAX_MIRRORS; i++) if (this.aims[i].key >= 0) this.stepMirror(this.mirrors[i], this.aims[i], dt);
    this.px = c.px;
    this.pz = c.pz;
    const sense: BearSense = this.sense?.() ?? { vx: 0, vz: 0, vehicle: null, playingDead: false, down: false };
    this.lastSense = sense;
    const outside = c.pmode === "walk" || c.pmode === "ski" || c.pmode === "drive" || c.pmode === "crashed";
    if (dt > 0 && outside && Math.hypot(c.px - BEAR_VILLAGE.x, c.pz - BEAR_VILLAGE.z) > BEAR_VILLAGE.r + 100 && !this.list.some((b) => b.active)) {
      const h = ((c.hour % 24) + 24) % 24;
      this.wildT += dt * (h >= 21 || h < 7 ? BEAR_NIGHT_RATE : 1) * wx.wildlife;
      if (this.wildT >= this.nextT) {
        if (this.trySpawn(c)) {
          this.wildT = 0;
          this.nextT = this.rng.range(BEAR_INTERVAL_MIN[0], BEAR_INTERVAL_MIN[1]) * 60;
        } else this.wildT = this.nextT - 5;
      }
    }
    const noises = this.noises;
    for (const b of this.list) {
      if (!b.active) continue;
      if (dt > 0) this.step(c, b, sense, noises);
      if (!b.active) continue;
      b.role = b.state === "killed" ? null : "bear";
      c.bodies.push(b);
      if (c.world.isOnRoad(b.x, b.z)) c.obstacles.push(b.x, b.z);
    }
    noises.length = 0;
  }

  private step(c: Ctx, b: Bear, s: BearSense, noises: { x: number; z: number; r: number }[]): void {
    const dt = c.dt;
    if (this.debugPose) {
      const P = this.debugPose;
      const k = Math.min(1, dt * 4);
      b.state = P === "stand" ? "alert" : P === "swipe" ? "swipe" : P === "down" ? "down" : P === "sniff" ? "sniff" : "watch";
      b.rear += ((P === "stand" ? 1 : P === "swipe" ? 0.55 : 0) - b.rear) * k;
      b.sit += ((P === "sit" ? 1 : 0) - b.sit) * k;
      b.roll += ((P === "down" ? 1 : 0) - b.roll) * k;
      b.headPitch += ((P === "sniff" ? 0.75 : 0) - b.headPitch) * k;
      b.v = P === "walk" ? 1.3 : P === "run" ? 9 : 0;
      if (P === "swipe") b.swipeT = (b.swipeT < 0 ? 0 : b.swipeT + dt / 1.6) % 1;
      b.phase = (b.phase + (b.v * dt * Math.PI * 2) / (bearStride(b.v) * b.scale)) % (Math.PI * 200);
      return;
    }
    const r = this.rng;
    b.st += dt;
    b.life += dt;
    const dx = c.px - b.x,
      dz = c.pz - b.z;
    const d = Math.hypot(dx, dz) || 1e-3;
    const toYaw = Math.atan2(-dx, -dz);
    const vr = b.lastD < 1e8 ? (d - b.lastD) / dt : 0;
    b.lastD = d;
    const pspeed = Math.hypot(s.vx, s.vz);
    const veh = s.vehicle;
    const inside = c.pmode === "inside" || c.pmode === "lift";
    const reachable = !inside && c.pmode !== "drive";
    const engaged = b.state === "alert" || b.state === "watch" || b.state === "chase" || b.state === "sniff" || b.state === "swipe";

    for (const n of noises) {
      if (Math.hypot(n.x - b.x, n.z - b.z) < n.r && b.state !== "flee" && b.state !== "down" && b.state !== "killed" && b.wound < 1.5) {
        b.fear += 3;
        if (b.fear >= 2.5 || engaged) this.toFlee(b, "scared");
      }
    }
    if (veh && b.state !== "flee" && b.state !== "down" && b.state !== "killed" && d < 30 && Math.abs(veh.speed) > 3 && vr < -1.5) this.toFlee(b, "scared");
    b.fear = Math.max(0, b.fear - dt * 0.05);

    this.panicT -= dt;
    if (this.panicT <= 0 && (engaged || b.state === "flee") && this.panic) {
      this.panicT = 2;
      this.panic(b.x, b.z, 35, b);
    }

    const q = this.q;
    q.c = c;
    q.s = s;
    q.r = r;
    q.dt = dt;
    q.d = d;
    q.dx = dx;
    q.dz = dz;
    q.toYaw = toYaw;
    q.vr = vr;
    q.pspeed = pspeed;
    q.veh = veh;
    q.inside = inside;
    q.reachable = reachable;
    q.engaged = engaged;
    const g = this.g;
    g.want = 0;
    g.face = b.yaw;
    g.turn = 3;
    g.rearT = 0;
    g.sitT = 0;
    g.hp = 0;
    g.hy = 0;
    this.stepState(b);
    if (!b.active) return;
    let want = g.want;
    let face = g.face;
    let turn = g.turn;
    const { rearT, sitT, hp, hy } = g;
    if (d > 420 && unseen(c, b.x, b.y, b.z)) {
      b.active = false;
      return;
    }

    const k = (rate: number) => Math.min(1, dt * rate);
    const swiping = b.state === "swipe";
    b.rear += ((swiping ? 0.55 : rearT) - b.rear) * k(rearT > b.rear ? 3 : 4);
    b.sit += (sitT - b.sit) * k(2.5);
    const flat = b.state === "down" || b.state === "killed";
    b.roll += ((flat ? 1 : 0) - b.roll) * k(flat ? 7 : 2);
    b.headPitch += (hp - b.headPitch) * k(4);
    b.headYaw += (hy - b.headYaw) * k(3);

    if (b.state === "down" || b.state === "killed") return;
    if (want > 0 && navBusy(b)) {
      face = navFace(b, face, dt);
      if (navBusy(b)) turn = Math.max(turn, 5);
    }
    b.yaw += angDiff(b.yaw, face) * k(turn);
    if (b.sit > 0.3 || b.rear > 0.4) want = 0;
    b.v += (want - b.v) * k(want > b.v ? 2.2 : 4);
    const fx = -Math.sin(b.yaw),
      fz = -Math.cos(b.yaw);
    this.move(c, b, fx * b.v * dt, fz * b.v * dt);
    b.phase = (b.phase + (b.v * dt * Math.PI * 2) / (bearStride(b.v) * b.scale)) % (Math.PI * 200);
  }

  private stepState(b: Bear): void {
    switch (b.state) {
      case "killed":
        this.stepKilled(b);
        break;
      case "wander":
        this.stepWander(b);
        break;
      case "sit":
        this.stepSit(b);
        break;
      case "alert":
        this.stepAlert(b);
        break;
      case "watch":
        this.stepWatch(b);
        break;
      case "chase":
        this.stepChase(b);
        break;
      case "swipe":
        this.stepSwipe(b);
        break;
      case "sniff":
        this.stepSniff(b);
        break;
      case "leave":
        this.stepLeave(b);
        break;
      case "flee":
        this.stepFlee(b);
        break;
      case "down":
        this.stepDown(b);
        break;
    }
  }

  private stepKilled(b: Bear): void {
    const { d, c } = this.q;
    const g = this.g;
    g.want = 0;
    if (b.st > 900 || (b.st > 150 && d > 120 && unseen(c, b.x, b.y, b.z))) b.active = false;
  }

  private stepWander(b: Bear): void {
    const { d, reachable, inside, r, dt } = this.q;
    const g = this.g;
    const bt = this.bait;
    if (bt) {
      b.tx = bt.x;
      b.tz = bt.z;
    }
    const feeding = !!bt && Math.hypot(bt.x - b.x, bt.z - b.z) < FEED_AT;
    if (feeding && bt) {
      bt.left -= dt;
      g.face = Math.atan2(-(bt.x - b.x), -(bt.z - b.z));
      g.hp = 0.75 + Math.sin(b.life * 2.1) * 0.12;
      if (bt.left <= 0) {
        this.bait = null;
        this.setState(b, "leave");
      } else if (d < FEED_NOTICE && reachable && !inside) {
        this.setState(b, "alert");
        audio.play("breath", b, { gain: 1.4, pitch: 0.35 });
        this.onEvent?.("notice", b);
      }
      return;
    }
    const tdx = b.tx - b.x,
      tdz = b.tz - b.z;
    if (!bt && Math.hypot(tdx, tdz) < 4) {
      const a = b.yaw + r.range(-1.2, 1.2);
      b.tx = b.x - Math.sin(a) * 40;
      b.tz = b.z - Math.cos(a) * 40;
    }
    g.face = Math.atan2(-(b.tx - b.x), -(b.tz - b.z)) + Math.sin(b.life * 0.3) * 0.4;
    g.want = 1.3;
    g.hp = 0.35 + Math.sin(b.life * 0.7) * 0.15;
    g.hy = Math.sin(b.life * 0.5) * 0.3;
    if (b.st > 12 && r.chance(dt * 0.05)) this.setState(b, "sit");
    if (d < (bt ? FEED_NOTICE : NOTICE) && reachable && !inside) {
      this.setState(b, "alert");
      audio.play("breath", b, { gain: 1.4, pitch: 0.35 });
      this.onEvent?.("notice", b);
    }
  }

  private stepSit(b: Bear): void {
    const { d, reachable } = this.q;
    const g = this.g;
    g.sitT = 1;
    g.hy = Math.sin(b.life * 0.4) * 0.5;
    g.hp = -0.1;
    if (b.st > 6) this.setState(b, "wander");
    if (d < NOTICE * 0.8 && reachable) {
      this.setState(b, "alert");
      audio.play("breath", b, { gain: 1.4, pitch: 0.35 });
      this.onEvent?.("notice", b);
    }
  }

  private stepAlert(b: Bear): void {
    const { d, toYaw, pspeed, veh, dt } = this.q;
    const g = this.g;
    g.face = toYaw;
    g.rearT = b.st < 2.6 ? 1 : 0;
    g.hp = -0.25 + Math.sin(b.st * 5) * 0.08;
    if (b.st > 1.2 && b.st - dt <= 1.2) audio.play("breath", b, { gain: 1.4, pitch: 0.3 });
    if (pspeed > 4.2 && !veh && d < 45 && b.st > 0.6) this.setState(b, "chase");
    else if (b.st > 3.2) this.setState(b, "watch");
  }

  private stepWatch(b: Bear): void {
    const { d, toYaw, vr, pspeed, veh, reachable, dt } = this.q;
    const g = this.g;
    g.face = toYaw;
    g.turn = 2;
    g.hy = Math.sin(b.st * 0.9) * 0.25;
    g.hp = -0.1 + Math.sin(b.st * 3) * 0.05;
    if (!reachable) b.calm += dt * 1.5;
    if (pspeed > 4.2 && !veh && d < 45) {
      this.setState(b, "chase");
      return;
    }
    if (vr < -0.5 && d < 25) {
      b.calm = Math.max(0, b.calm - dt * 2);
      if (d < 9) {
        this.setState(b, "chase");
        return;
      }
    } else if (vr > 0.25 && pspeed < 4) b.calm += dt * 1.6;
    else if (pspeed < 0.4) b.calm += dt;
    else b.calm += dt * 0.4;
    if (b.calm > 3.5) g.sitT = 0.4;
    if (b.calm > 7 || d > 70 || b.st > 40) {
      this.setState(b, "leave");
      this.stats.leftCalm++;
      this.onEvent?.("calmLeave", b);
    }
  }

  private stepChase(b: Bear): void {
    const { d, toYaw, reachable, s, c } = this.q;
    const g = this.g;
    const hurt = b.wound >= 1.5;
    if (!reachable || d > (hurt ? 110 : 65) || b.st > (hurt ? 45 : 22)) {
      this.setState(b, "leave");
      return;
    }
    g.face = toYaw;
    g.turn = 5;
    const deep = !c.world.isOnRoad(b.x, b.z) && !c.world.pisteAt(b.x, b.z);
    g.want = CHASE_SPEED * (deep ? 0.92 : 1.05) * (hurt ? 1.15 : 1);
    g.hp = 0.15;
    if (s.down || s.playingDead) {
      if (d < 2.5) this.setState(b, "sniff");
    } else if (d < 1.9) this.startSwipe(b);
  }

  private stepSwipe(b: Bear): void {
    const { d, dx, dz, toYaw, pspeed, reachable, s, dt, c } = this.q;
    const g = this.g;
    g.face = toYaw;
    g.turn = 4;
    g.want = d > 1.5 ? 2 : 0;
    b.swipeT += dt / 0.95;
    if (!b.swipeHit && b.swipeT > 0.5) {
      b.swipeHit = true;
      if (d < 2.6 && reachable && !s.down) {
        b.swipes++;
        this.stats.swipes++;
        audio.play("punch", c.cam, { gain: 1, pitch: 0.55 });
        this.hitPlayer?.({ strength: 3, dx: dx / d, dz: dz / d, by: "bear", text: SWIPE_LINES[Math.min(SWIPE_LINES.length - 1, b.swipes - 1)] });
        this.onEvent?.("swipe", b);
      }
    }
    if (b.swipeT >= 1) {
      b.swipeT = -1;
      b.dead = 0;
      if (b.swipeHit && d < 3) this.setState(b, "sniff");
      else if (pspeed > 4.2 && d < 40) this.setState(b, "chase");
      else this.setState(b, "watch");
    }
  }

  private stepSniff(b: Bear): void {
    const { d, toYaw, pspeed, reachable, s, r, dt } = this.q;
    const g = this.g;
    if (d > 1.7) {
      g.want = 1.1;
      g.face = toYaw;
    } else {
      g.face = toYaw + 0.5;
    }
    g.hp = 0.75 + Math.sin(b.st * 6) * 0.1;
    g.hy = Math.sin(b.st * 1.3) * 0.4;
    const still = s.down || s.playingDead || pspeed < 0.35;
    if (still) b.dead += dt;
    if (!reachable) {
      this.setState(b, "leave");
      return;
    }
    if (!still && d < 6 && b.st > 1) {
      if (pspeed > 4.2 && r.chance(0.5)) this.setState(b, "chase");
      else if (b.swipes < 3 && r.chance(0.55 - b.swipes * 0.12)) this.startSwipe(b);
      else {
        this.setState(b, "leave");
        this.onEvent?.("calmLeave", b);
      }
      return;
    }
    if (b.st > 6 || (d > 12 && b.st > 2)) {
      this.setState(b, "leave");
      this.onEvent?.(b.dead > 3 ? "deadLeave" : "calmLeave", b);
    }
  }

  private stepLeave(b: Bear): void {
    const { d, dx, dz, vr, reachable, c } = this.q;
    const g = this.g;
    g.face = Math.atan2(dx, dz) + Math.sin(b.life * 0.4) * 0.3;
    g.turn = 1.5;
    g.want = 1.5;
    g.hp = 0.3;
    if (b.st > 25 && d > 60 && unseen(c, b.x, b.y, b.z)) b.active = false;
    if (b.st > 3 && d < 6 && vr < -1 && reachable) this.setState(b, "watch");
  }

  private stepFlee(b: Bear): void {
    const { d, dx, dz, c } = this.q;
    const g = this.g;
    g.face = Math.atan2(dx, dz);
    g.turn = 4;
    g.want = 10;
    g.hp = 0.1;
    if (b.st > 6 && d > 70 && unseen(c, b.x, b.y, b.z)) b.active = false;
    if (b.st > 30) this.setState(b, "leave");
  }

  private stepDown(b: Bear): void {
    const { dt, c } = this.q;
    const v = Math.hypot(b.lvx, b.lvz);
    if (v > 1e-3) {
      const nv = Math.max(0, v - 6 * dt);
      b.lvx *= nv / v;
      b.lvz *= nv / v;
    }
    this.move(c, b, b.lvx * dt, b.lvz * dt);
    if (b.st > 3.2) {
      b.v = 0;
      this.toFlee(b, b.hp <= 0 ? "hurt" : "scared");
    }
  }

  private move(c: Ctx, b: Bear, mx: number, mz: number): void {
    if (!Number.isFinite(mx + mz)) return;
    const ox = b.x,
      oz = b.z;
    animalMove(c.world, b, mx, mz, b.r, b, c.dt, false, true);
    let x = b.x,
      z = b.z;
    b.x = ox;
    b.z = oz;
    forestRegistry.current?.eachTrunk(x, z, 1.2, (tx, tz, tr) => {
      const ddx = x - tx,
        ddz = z - tz;
      const dd = Math.hypot(ddx, ddz),
        m = tr + 0.6;
      if (dd < m && dd > 1e-4) {
        x = tx + (ddx / dd) * m;
        z = tz + (ddz / dd) * m;
      }
    });
    if (!Number.isFinite(x + z) || Math.hypot(x - b.x, z - b.z) > 3) return;
    b.x = x;
    b.z = z;
    b.y = c.world.heightAt(x, z);
  }

  render(c: Ctx): void {
    BEAR_BLIPS.length = 0;
    this.batch.begin();
    for (const b of (this.drawn ??= [...this.list, ...this.mirrors])) {
      if (!b.active || lodFor(c, b.x, b.y, b.z, 420) < 0) continue;
      if (Math.hypot(b.x - c.px, b.z - c.pz) < 60 && b.state !== "killed") BEAR_BLIPS.push({ x: b.x, z: b.z });
      this.draw(c, b);
    }
    this.batch.end();
  }

  private draw(c: Ctx, b: Bear): void {
    const fx = -Math.sin(b.yaw),
      fz = -Math.cos(b.yaw);
    const w = this.world;
    const pitch = clamp(Math.atan2(w.heightAt(b.x + fx, b.z + fz) - w.heightAt(b.x - fx, b.z - fz), 2), -0.45, 0.45);
    MOOD.phase = b.phase / (Math.PI * 2);
    MOOD.v = b.v;
    MOOD.time = c.time;
    MOOD.seed = b.scale * 9;
    MOOD.headPitch = b.headPitch;
    MOOD.headYaw = b.headYaw;
    MOOD.rear = b.rear;
    MOOD.sit = b.sit;
    MOOD.roll = b.roll;
    MOOD.kicking = b.st < 1.5;
    MOOD.swipe = b.state === "swipe" ? b.swipeT : -1;
    E.set(pitch * (1 - b.rear * 0.8) * (1 - b.roll), b.yaw, b.roll * 1.45 * b.rollSide, "YXZ");
    AT.compose(V.set(b.x, b.y + b.roll * 0.18 * b.scale, b.z), Q.setFromEuler(E), SIZE.setScalar(b.scale));
    const level = BeastBatch.level(Math.hypot(b.x - c.cam.x, b.y - c.cam.y, b.z - c.cam.z));
    this.batch.add(AT, bearPose(POSE, MOOD), BEAR_COAT, 0, level);
  }
}
