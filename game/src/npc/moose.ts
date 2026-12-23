import * as THREE from "three";
import { rollWeight } from "./gameWeight";
import { mergeOrThrow, playerHeading, prep } from "./animalRig";
import { BeastBatch } from "./beast/batch";
import { CALF_COAT, MOOSE_COAT, moosePose, mooseWears, type MooseMood, mooseStride } from "./beast/moose";
import { newBeastPose } from "./beast/pose";
import { bendInto, followBend, type Bend } from "./beast/bend";
import type { World } from "../types";
import { lodAhead, unseen, type Body, type BodyReact, type Ctx } from "./common";
import type { PlayerHit } from "./fight";
import { angDiff, clamp, Rng } from "./rng";
import { forestRegistry } from "../world/trees";
import { animalMove, navBusy, navFace, type NavMem } from "./animalNav";
import { RoadNet } from "./roads";
import type { Vehicles } from "./vehicles";
import { audio } from "../audio";
import { wx } from "../weather/state";
import { place } from "../place/index.ts";

export const MOOSE_INTERVAL_MIN: [number, number] = [4, 8];
export const MOOSE_VILLAGE = { ...place.core, r: 400 };
const EDGE_R = 260;
const EDGE_RATE = 0.25;
const TWILIGHT_RATE = 1.6;
const NIGHT_RATE = 0.7;
const MAX_MOOSE = 3;
const MAX_MIRRORS = 4;
export const MOOSE_THREAT = 15;
const CALF_THREAT = 22;
const NOTICE = 40;
const CALM_R = 9;
export const MOOSE_CALM_SPEED = 2.2;
const CALM_WAIT = 3;
/** bluff charges at another player, whom no kick can reach, before it gives up and goes */
const FRIEND_BLUFFS = 3;
const CHARGE_SPEED = 10.5;
const BLUFF_SPEED = 8;
export const MOOSE_BLIPS: { x: number; z: number }[] = [];
const BLIP_POOL: { x: number; z: number }[] = [];
for (let i = 0; i < MAX_MOOSE + MAX_MIRRORS; i++) BLIP_POOL.push({ x: 0, z: 0 });

export interface MooseSense {
  vx: number;
  vz: number;
  vehicle: { kind: string; speed: number } | null;
  down: boolean;
}

/** another player on foot by a moose that minds everybody (`Moose.crowd`) */
export interface MooseCompany {
  id: number;
  x: number;
  z: number;
  speed: number;
  onFoot: true;
  sense: MooseSense;
}

export type MooseEvent = "sight" | "road" | "agitated" | "charge" | "bluff" | "outran" | "kick" | "calmLeave" | "scared" | "hurt" | "carHit" | "killed";

interface StepView {
  c: Ctx;
  s: MooseSense | null;
  r: Rng;
  dt: number;
  d: number;
  dx: number;
  dz: number;
  toYaw: number;
  vr: number;
  pspeed: number;
  veh: MooseSense["vehicle"];
  onFoot: boolean;
  dThreat: number;
  thr: number;
  calf: Moose | null;
}

type State = "browse" | "walk" | "stand" | "alert" | "agitated" | "charge" | "kick" | "leave" | "flee" | "down" | "stumble" | "killed";
/** state codes on the wire (src/npcshare): append only */
export const MOOSE_STATES: readonly State[] = ["browse", "walk", "stand", "alert", "agitated", "charge", "kick", "leave", "flee", "down", "stumble", "killed"];
/** states in which a moose is busy with the player it faces: never handed to another player's copy */
export const mooseEngaged = (m: Moose): boolean => m.state === "agitated" || m.state === "charge" || m.state === "kick" || m.state === "alert";
interface MirrorAim {
  key: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  age: number;
}
export const MOOSE_KILL = 9;

export interface Moose extends Body, NavMem, Bend {
  yaw: number;
  active: boolean;
  wound: number;
  state: State;
  st: number;
  v: number;
  phase: number;
  scale: number;
  kg: number;
  calf: boolean;
  antlers: number;
  lead: Moose | null;
  young: Moose | null;
  agit: number;
  bluff: boolean;
  rear: number;
  roll: number;
  rollSide: number;
  earBack: number;
  hackle: number;
  headYaw: number;
  headPitch: number;
  kickT: number;
  kickHit: boolean;
  stampT: number;
  lvx: number;
  lvz: number;
  lastD: number;
  tx: number;
  tz: number;
  t: number;
  pauseOnRoad: boolean;
  life: number;
  sighted: boolean;
  roadSaid: boolean;
  held: boolean;
  /** it minds the other players too, not only the one whose game runs it */
  crowd: boolean;
  /** the player it is busy with: an id in the room, or 0 for the one here */
  who: number;
  kicks: number;
  bluffs: number;
  shown: boolean;
}

function signGeo(): THREE.BufferGeometry {
  const tri = (r: number, z: number, c: THREE.ColorRepresentation) =>
    prep(new THREE.CircleGeometry(r, 3), c)
      .rotateZ(Math.PI / 2)
      .translate(0, 2.05, z);
  const box = (w: number, h: number, x: number, y: number, rz = 0) =>
    prep(new THREE.PlaneGeometry(w, h), 0x111111)
      .rotateZ(rz)
      .translate(x, 2.0 + y, -0.032);
  const parts = [
    prep(new THREE.CylinderGeometry(0.035, 0.035, 2.0, 6), 0x8d9296).translate(0, 1.0, 0.03),
    tri(0.62, -0.01, 0x9a9ea2).rotateY(Math.PI),
    tri(0.62, -0.02, 0xc8201e),
    tri(0.47, -0.026, 0xf2c21b),
    box(0.3, 0.11, 0, -0.02),
    box(0.1, 0.06, -0.06, 0.05),
    box(0.06, 0.13, 0.16, 0.05, -0.5),
    box(0.11, 0.05, 0.22, 0.1, -0.3),
    box(0.025, 0.14, -0.12, -0.13),
    box(0.025, 0.14, -0.06, -0.13),
    box(0.025, 0.14, 0.07, -0.13),
    box(0.025, 0.14, 0.12, -0.13),
  ];
  return mergeOrThrow(parts, "moose sign");
}

const KICK_LINES = [
  "The moose kicks you. You reconsider your approach to wildlife.",
  "A moose hoof, delivered at speed.",
  "The moose makes its point. Its point is a hoof.",
];

const POSE = newBeastPose();
const MOOD: MooseMood = {
  phase: 0,
  v: 0,
  time: 0,
  seed: 0,
  headPitch: 0,
  headYaw: 0,
  earBack: 0,
  rear: 0,
  roll: 0,
  kicking: false,
  stamp: 0,
  kick: -1,
  stumble: 0,
};
const AT = new THREE.Matrix4();
const E = new THREE.Euler();
const Q = new THREE.Quaternion();
const V = new THREE.Vector3();
const SIZE = new THREE.Vector3();

export class MooseHerd {
  readonly group = new THREE.Group();
  private readonly batch = new BeastBatch("moose", MAX_MOOSE + MAX_MIRRORS, "moose-herd");
  readonly list: Moose[] = [];
  /** other players' moose (src/npcshare): drawn like the herd, never stepped, never in the bodies; only my shots find them (`copies`) */
  readonly mirrors: Moose[] = [];
  /** I shot the copy `key` of another player's moose */
  onCopyShot: ((key: number, dmg: number, fx: number, fz: number) => void) | null = null;
  private aims: MirrorAim[] = [];
  suppress: ((x: number, z: number) => boolean) | null = null;
  private rng: Rng;
  private net: RoadNet;
  private segs: number[] = [];
  sense: (() => MooseSense) | null = null;
  /** the first `companyN` are the other players out here now */
  readonly company: MooseCompany[] = [];
  companyN = 0;
  hitPlayer: ((h: PlayerHit) => void) | null = null;
  panic: ((x: number, z: number, r: number, except: Body) => void) | null = null;
  onEvent: ((e: MooseEvent, m: Moose) => void) | null = null;
  vehicles: Vehicles | null = null;
  wildT = 0;
  nextT: number;
  private noises: { x: number; z: number; r: number }[] = [];
  private noiseN = 0;
  private panicT = 0;
  private readonly q = {} as StepView;
  private readonly g = { want: 0, face: 0, turn: 0, hp: 0, hy: 0, ear: 0, hack: 0 };
  private px = 0;
  private pz = 0;
  readonly signs: number[] = [];
  readonly stats = { spawned: 0, crossings: 0, agitated: 0, charges: 0, bluffs: 0, kicks: 0, outran: 0, scared: 0, carHits: 0, trafficHits: 0 };
  lastSense: MooseSense | null = null;
  debugPose: "stand" | "browse" | "walk" | "trot" | "agitated" | "kick" | "down" | null = null;

  constructor(
    private world: World,
    seed: number,
  ) {
    this.rng = new Rng(seed);
    this.group.name = "moose";
    this.group.add(this.batch.group);
    this.net = new RoadNet(world.features.roads, ["main", "street", "track"]);
    this.nextT = this.rng.range(MOOSE_INTERVAL_MIN[0], MOOSE_INTERVAL_MIN[1]) * 60;
    for (let i = 0; i < 8; i++) this.noises.push({ x: 0, z: 0, r: 0 });
    for (let i = 0; i < MAX_MOOSE; i++) {
      const m: Moose = {
        active: false,
        x: 0,
        y: 0,
        z: 0,
        r: 1.0,
        h: 2.1,
        yaw: 0,
        role: "moose",
        kind: "moose",
        fight: null,
        friends: null,
        state: "browse",
        st: 0,
        v: 0,
        phase: 0,
        scale: 1,
        kg: 0,
        calf: false,
        antlers: 0,
        lead: null,
        young: null,
        agit: 0,
        wound: 0,
        bluff: true,
        rear: 0,
        roll: 0,
        rollSide: 1,
        earBack: 0,
        hackle: 0,
        headYaw: 0,
        headPitch: 0,
        kickT: -1,
        kickHit: false,
        stampT: 0,
        lvx: 0,
        lvz: 0,
        lastD: 1e9,
        tx: 0,
        tz: 0,
        t: 0,
        pauseOnRoad: false,
        life: 0,
        sighted: false,
        roadSaid: false,
        held: false,
        crowd: false,
        who: 0,
        kicks: 0,
        bluffs: 0,
        shown: false,
      };
      m.react = this.reactFor(m);
      m.onTalk = () => {
        if (m.state === "alert" || m.state === "agitated") m.agit = Math.max(0, m.agit - 0.35);
      };
      this.list.push(m);
    }
    for (let i = 0; i < MAX_MIRRORS; i++) {
      const m: Moose = { ...this.list[0], active: false, react: null, onTalk: undefined };
      const aim: MirrorAim = { key: -1, x: 0, y: 0, z: 0, yaw: 0, age: 0 };
      m.react = { strike: (dmg, fx, fz, weapon) => void (weapon && this.onCopyShot?.(aim.key, dmg, fx, fz)), launch: () => false };
      this.mirrors.push(m);
      this.aims.push(aim);
    }
    this.placeSigns();
  }

  mirror(key: number, x: number, y: number, z: number, yaw: number, v: number, code: number, scale: number, calf: boolean, antlers: number): boolean {
    let i = this.aims.findIndex((a) => a.key === key);
    if (i < 0) {
      i = this.aims.findIndex((a) => a.key < 0);
      if (i < 0) return false;
      const m = this.mirrors[i];
      m.active = true;
      m.x = x;
      m.y = y;
      m.z = z;
      m.yaw = yaw;
      m.phase = 0;
      m.rear = m.roll = m.earBack = m.hackle = m.headYaw = m.headPitch = 0;
      m.kickT = -1;
      m.sighted = false;
      m.calf = calf;
      m.scale = clamp(scale, 0.5, 1.5);
      m.antlers = calf ? 0 : antlers;
      m.r = m.scale;
      m.h = 2.1 * m.scale;
    }
    const a = this.aims[i];
    const m = this.mirrors[i];
    a.key = key;
    a.x = x;
    a.y = y;
    a.z = z;
    a.yaw = yaw;
    a.age = 0;
    m.v = v;
    m.state = MOOSE_STATES[code] ?? "stand";
    return true;
  }

  copies(out: Body[]): void {
    for (const m of this.mirrors) if (m.active && m.state !== "killed") out.push(m);
  }

  unmirror(key: number): void {
    const i = this.aims.findIndex((a) => a.key === key);
    if (i < 0) return;
    this.aims[i].key = -1;
    this.mirrors[i].active = false;
    this.mirrors[i].shown = false;
  }

  eachMirror(fn: (key: number, m: Moose, age: number) => void): void {
    for (let i = 0; i < MAX_MIRRORS; i++) if (this.aims[i].key >= 0) fn(this.aims[i].key, this.mirrors[i], this.aims[i].age);
  }

  private stepMirror(m: Moose, a: MirrorAim, dt: number): void {
    a.age += dt;
    const lead = Math.min(a.age, 0.5) * m.v;
    const gx = a.x - Math.sin(a.yaw) * lead,
      gz = a.z - Math.cos(a.yaw) * lead;
    const k = Math.min(1, dt * 6);
    if (Math.hypot(gx - m.x, gz - m.z) > 12) {
      m.x = gx;
      m.z = gz;
    } else {
      m.x += (gx - m.x) * k;
      m.z += (gz - m.z) * k;
    }
    m.y = this.world.heightAt(m.x, m.z);
    m.yaw += angDiff(m.yaw, a.yaw) * k;
    const s = m.state;
    const j = Math.min(1, dt * 4);
    const angry = s === "agitated" || s === "charge" || s === "kick";
    m.rear += ((s === "kick" ? 0.8 : 0) - m.rear) * j;
    m.roll += ((s === "down" || s === "killed" ? 1 : 0) - m.roll) * j;
    m.headPitch += ((s === "browse" ? 0.85 : angry ? 0.25 : s === "alert" ? -0.3 : 0.1) - m.headPitch) * j;
    m.earBack += ((angry ? 1 : s === "alert" ? -0.3 : 0) - m.earBack) * j;
    m.hackle += ((angry ? 1 : 0) - m.hackle) * j;
    m.kickT = s === "kick" ? (Math.max(0, m.kickT) + dt / 1.2) % 1 : -1;
    if (s === "agitated") m.stampT += dt;
    m.phase = (m.phase + (m.v * dt * Math.PI * 2) / (mooseStride(m.v) * m.scale)) % (Math.PI * 200);
  }

  get activeCount(): number {
    let n = 0;
    for (const m of this.list) if (m.active) n++;
    return n;
  }

  noise(x: number, z: number, r: number): void {
    if (this.noiseN >= this.noises.length) return;
    const n = this.noises[this.noiseN++];
    n.x = x;
    n.z = z;
    n.r = r;
  }

  meet(id: number, x: number, z: number, yaw: number, speed: number, down: boolean): void {
    let p = this.company[this.companyN];
    if (!p) this.company.push((p = { id, x, z, speed: 0, onFoot: true, sense: { vx: 0, vz: 0, vehicle: null, down } }));
    this.companyN++;
    p.id = id;
    p.x = x;
    p.z = z;
    p.speed = Math.abs(speed);
    p.sense.vx = -Math.sin(yaw) * speed;
    p.sense.vz = -Math.cos(yaw) * speed;
    p.sense.down = down;
  }

  /** Whom it minds: whoever rushes about near it, else the nearest. Null is the player here. */
  private minds(m: Moose, d: number, speed: number, onFoot: boolean): MooseCompany | null {
    const busy = m.state === "charge" || m.state === "kick";
    let best: MooseCompany | null = null;
    let bestD = onFoot ? d - (m.who === 0 ? 1 : 0) : Infinity;
    let rush = onFoot && d < MOOSE_THREAT && speed >= MOOSE_CALM_SPEED;
    for (let i = 0; i < this.companyN; i++) {
      const p = this.company[i];
      if (busy) {
        if (p.id === m.who) return p;
        continue;
      }
      const away = Math.hypot(p.x - m.x, p.z - m.z);
      if (away > NOTICE + 15) continue;
      const pd = away - (m.who === p.id ? 1 : 0);
      const pr = away < MOOSE_THREAT && p.speed >= MOOSE_CALM_SPEED;
      if (pr === rush ? pd < bestD : pr) {
        best = p;
        bestD = pd;
        rush = pr;
      }
    }
    return best;
  }

  private reactFor(m: Moose): BodyReact {
    return {
      strike: (dmg, fx, fz, weapon) => this.struck(m, dmg, fx, fz, weapon),
      launch: (vx, _vy, vz) => this.launched(m, vx, vz),
    };
  }

  private placeSigns(): void {
    const net = this.net;
    const geo = signGeo();
    const picks: number[] = [];
    const n = net.segX.length;
    for (let s = 0; s < n && picks.length < 6; s++) {
      const rd = net.roads[net.segR[s]];
      if (rd.kind !== "main") continue;
      const x = net.segX[s],
        z = net.segZ[s];
      const dv = Math.hypot(x - MOOSE_VILLAGE.x, z - MOOSE_VILLAGE.z);
      if (dv < 600 || dv > 2500 || net.segL[s] < 8) continue;
      let ok = true;
      for (let k = 0; k < picks.length; k++) if (Math.hypot(net.segX[picks[k]] - x, net.segZ[picks[k]] - z) < 700) ok = false;
      if (ok) picks.push(s);
    }
    const gs: THREE.BufferGeometry[] = [];
    for (let k = 0; k < picks.length; k++) {
      const s = picks[k];
      const rd = net.roads[net.segR[s]];
      const i = net.segI[s];
      const ax = rd.pts[i * 2],
        az = rd.pts[i * 2 + 1],
        bx = rd.pts[i * 2 + 2],
        bz = rd.pts[i * 2 + 3];
      const l = Math.hypot(bx - ax, bz - az) || 1;
      let dx = (bx - ax) / l,
        dz = (bz - az) / l;
      if (k % 2) {
        dx = -dx;
        dz = -dz;
      }
      const off = rd.width / 2 + 1.6;
      const x = net.segX[s] - dz * off,
        z = net.segZ[s] + dx * off;
      if (!Number.isFinite(this.world.heightAt(x, z)) || this.world.isOnRoad(x, z)) continue;
      const yaw = Math.atan2(dx, dz);
      gs.push(
        geo
          .clone()
          .rotateY(yaw)
          .translate(x, this.world.heightAt(x, z) - 0.05, z),
      );
      this.signs.push(x, z, yaw);
    }
    if (!gs.length) return;
    const mesh = new THREE.Mesh(mergeOrThrow(gs, "moose signs"), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    mesh.name = "moose-signs";
    this.group.add(mesh);
  }

  okSpot(x: number, z: number): boolean {
    const w = this.world;
    if (Math.hypot(x - MOOSE_VILLAGE.x, z - MOOSE_VILLAGE.z) < EDGE_R) return false;
    if (w.isOnRoad(x, z) || w.pisteAt(x, z)) return false;
    V.set(x, 0, z);
    if (w.collide(V, 2)) return false;
    return Number.isFinite(w.heightAt(x, z));
  }

  private place(m: Moose, x: number, z: number, tx: number, tz: number, state: State, calf: boolean): void {
    const r = this.rng;
    m.active = true;
    m.x = x;
    m.z = z;
    m.y = this.world.heightAt(x, z);
    m.tx = tx;
    m.tz = tz;
    m.yaw = Math.atan2(-(tx - x), -(tz - z));
    m.state = state;
    m.st = 0;
    m.v = 0;
    m.calf = calf;
    m.scale = calf ? 0.72 : r.range(0.95, 1.05);
    const w = rollWeight(calf ? "mooseCalf" : "mooseCow");
    m.kg = w.kg;
    m.scale = calf ? 0.72 * (1 + (w.size - 1) * 0.5) : 1 + (w.size - 1) * 0.7;
    m.r = 1.0 * m.scale;
    m.h = 2.1 * m.scale;
    m.antlers = 0;
    m.lead = m.young = null;
    m.agit = 0;
    m.wound = 0;
    m.rear = m.roll = m.earBack = m.hackle = m.headYaw = m.headPitch = 0;
    m.kickT = -1;
    m.lastD = 1e9;
    m.t = r.range(2, 6);
    m.pauseOnRoad = false;
    m.life = 0;
    m.sighted = m.roadSaid = m.held = m.crowd = false;
    m.who = 0;
    m.kicks = 0;
    m.bluffs = 0;
    m.shown = false;
    this.stats.spawned++;
  }

  spawnAt(x: number, z: number, tx: number, tz: number, kind: "cow" | "lone" | "bull" = "lone", state: State = "browse"): Moose | null {
    if (!Number.isFinite(x + z + tx + tz)) return null;
    let a: Moose | null = null,
      b: Moose | null = null;
    for (const m of this.list) {
      if (m.active) continue;
      if (!a) a = m;
      else if (!b) b = m;
    }
    if (!a) return null;
    this.place(a, x, z, tx, tz, state, false);
    if (kind === "bull" || (kind === "lone" && this.rng.chance(0.45))) {
      const roll = this.rng.next();
      a.antlers = roll < 0.45 ? 0 : roll < 0.75 ? 1 : 2;
      const w = rollWeight("mooseBull");
      a.kg = w.kg;
      a.scale = 1.03 * (1 + (w.size - 1) * 0.8);
      a.r = 1.0 * a.scale;
      a.h = 2.1 * a.scale;
    }
    if (kind === "cow" && b) {
      const fx = -Math.sin(a.yaw),
        fz = -Math.cos(a.yaw);
      this.place(b, x - fx * 3.5 + fz * 1.2, z - fz * 3.5 - fx * 1.2, tx, tz, state, true);
      b.lead = a;
      a.young = b;
      b.pauseOnRoad = false;
    }
    return a;
  }

  private pickKind(): "cow" | "lone" | "bull" {
    const r = this.rng.next();
    return r < 0.55 ? "cow" : r < 0.8 ? "lone" : "bull";
  }

  private spawnCrossing(c: Ctx | null, px: number, pz: number, minD: number, maxD: number, needUnseen: boolean, kind: "cow" | "lone" | "bull"): Moose | null {
    const net = this.net;
    const r = this.rng;
    net.segmentsNear(px, pz, maxD, this.segs);
    if (!this.segs.length) return null;
    for (let k = 0; k < 24; k++) {
      const s = this.segs[r.int(this.segs.length)];
      const sx = net.segX[s],
        sz = net.segZ[s];
      const dp = Math.hypot(sx - px, sz - pz);
      if (dp < minD || dp > maxD) continue;
      if (Math.hypot(sx - MOOSE_VILLAGE.x, sz - MOOSE_VILLAGE.z) < EDGE_R + 40) continue;
      const rd = net.roads[net.segR[s]];
      const i = net.segI[s];
      const ax = rd.pts[i * 2],
        az = rd.pts[i * 2 + 1],
        bx = rd.pts[i * 2 + 2],
        bz = rd.pts[i * 2 + 3];
      const l = Math.hypot(bx - ax, bz - az) || 1;
      const nx = -(bz - az) / l,
        nz = (bx - ax) / l;
      const side = r.chance(0.5) ? 1 : -1;
      const off = rd.width / 2 + r.range(18, 28);
      const x = sx + nx * off * side,
        z = sz + nz * off * side;
      const tx = sx - nx * (rd.width / 2 + 30) * side,
        tz = sz - nz * (rd.width / 2 + 30) * side;
      if (!this.okSpot(x, z) || !Number.isFinite(this.world.heightAt(tx, tz))) continue;
      if (needUnseen && c && !unseen(c, x, this.world.heightAt(x, z), z)) continue;
      const m = this.spawnAt(x, z, tx, tz, kind, "walk");
      if (!m) return null;
      m.pauseOnRoad = r.chance(0.5);
      this.stats.crossings++;
      return m;
    }
    return null;
  }

  private trySpawn(c: Ctx, twilight: boolean): boolean {
    const r = this.rng;
    let kind = this.pickKind();
    const free = MAX_MOOSE - this.activeCount;
    if (free < 1) return false;
    if (kind === "cow" && free < 2) kind = "lone";
    if (r.chance(twilight ? 0.6 : 0.4) && this.spawnCrossing(c, c.px, c.pz, 60, 170, true, kind)) return true;
    const f = forestRegistry.current;
    for (let k = 0; k < 28; k++) {
      const a = r.next() * Math.PI * 2,
        d = r.range(70, 140);
      const x = c.px + Math.cos(a) * d,
        z = c.pz + Math.sin(a) * d;
      if (!this.okSpot(x, z)) continue;
      if (f && k < 18) {
        const den = f.densityAt(x, z);
        if (den < 0.06 || den > 0.65) continue;
      }
      if (!unseen(c, x, this.world.heightAt(x, z), z)) continue;
      const off = r.range(-30, 30);
      const tx = c.px + Math.cos(a + Math.PI / 2) * off + Math.cos(a) * 30,
        tz = c.pz + Math.sin(a + Math.PI / 2) * off + Math.sin(a) * 30;
      return !!this.spawnAt(x, z, tx, tz, kind, "browse");
    }
    return false;
  }

  private clearAll(): void {
    for (const m of this.list) {
      m.active = false;
      m.shown = false;
    }
  }

  spawnNear(c: Ctx, dist = 30, kind: "cow" | "lone" | "bull" = "lone"): Moose | null {
    this.clearAll();
    const [fx, fz] = playerHeading(c);
    const x = c.px + fx * dist,
      z = c.pz + fz * dist;
    const m = this.spawnAt(x, z, c.px - fx * 50, c.pz - fz * 50, kind, "browse");
    if (m) {
      m.yaw = Math.atan2(fx, fz) + 1.2;
      m.tx = m.x - Math.sin(m.yaw) * 30;
      m.tz = m.z - Math.cos(m.yaw) * 30;
      m.lastD = dist;
      if (m.young) {
        m.young.x = m.x + Math.sin(m.yaw) * 3.5;
        m.young.z = m.z + Math.cos(m.yaw) * 3.5;
        m.young.yaw = m.yaw;
      }
    }
    return m;
  }

  crossNear(c: Ctx, dist = 60, kind: "cow" | "lone" | "bull" = "lone"): Moose | null {
    this.clearAll();
    const m = this.spawnCrossing(null, c.px, c.pz, Math.max(5, dist - 25), dist + 25, false, kind);
    if (m) m.pauseOnRoad = true;
    return m;
  }

  private struck(m: Moose, dmg: number, fx: number, fz: number, weapon: boolean): void {
    if (!m.active || m.state === "killed" || (m.state === "down" && !weapon)) return;
    if (m.state === "flee" && !(weapon && dmg >= 1)) return;
    audio.play("groan", m, { gain: 0.8, pitch: 0.5 });
    if (weapon) m.wound += dmg;
    if (m.wound >= MOOSE_KILL) {
      this.kill(m);
      return;
    }
    if (m.state === "down") return;
    if (weapon && dmg >= 2) {
      m.x += fx * Math.min(0.3, dmg * 0.05);
      m.z += fz * Math.min(0.3, dmg * 0.05);
      this.toFlee(m, "hurt");
      return;
    }
    m.agit = Math.max(m.agit, 1.2);
    const d = Math.hypot(m.x - this.px, m.z - this.pz);
    if (d < 3 && !m.calf) this.startKick(m);
    else if (m.calf) this.toFlee(m, "scared");
    else this.setState(m, "agitated");
  }

  kill(m: Moose): void {
    if (m.state === "killed") return;
    m.kickT = -1;
    m.v = 0;
    m.rollSide = this.rng.chance(0.5) ? 1 : -1;
    this.setState(m, "killed");
    audio.play("groan", m, { gain: 0.7, pitch: 0.4 });
    audio.play("thump", m, { gain: 1, pitch: 0.45, delay: 0.6 });
    if (m.young) m.young.lead = null;
    this.onEvent?.("killed", m);
  }

  private launched(m: Moose, vx: number, vz: number): boolean {
    if (!m.active || m.state === "down" || m.state === "killed") return false;
    m.lvx = Number.isFinite(vx) ? vx : 0;
    m.lvz = Number.isFinite(vz) ? vz : 0;
    m.rollSide = this.rng.chance(0.5) ? 1 : -1;
    m.kickT = -1;
    this.setState(m, "down");
    this.stats.carHits++;
    audio.play("thump", m, { gain: 1, pitch: 0.55 });
    audio.play("groan", m, { gain: 0.9, pitch: 0.45, delay: 0.35 });
    this.onEvent?.("carHit", m);
    return true;
  }

  private setState(m: Moose, s: State): void {
    if (m.held) {
      if (s === "browse" || s === "walk") s = "stand";
      else if (s !== "stand" && s !== "alert") m.held = false;
    }
    if (m.state === s) return;
    m.state = s;
    m.st = 0;
    if (s === "agitated") {
      this.stats.agitated++;
      audio.play("breath", m, { gain: 1.2, pitch: 0.45 });
      this.tellHere("agitated", m);
    } else if (s === "charge") {
      this.stats.charges++;
      audio.play("groan", m, { gain: 0.9, pitch: 0.42 });
      this.tellHere("charge", m);
    }
  }

  /** What it does to another player is not this player's news. */
  private tellHere(e: MooseEvent, m: Moose): void {
    if (m.who === 0) this.onEvent?.(e, m);
  }

  private toFlee(m: Moose, why: MooseEvent): void {
    if (m.state === "flee") return;
    this.setState(m, "flee");
    m.kickT = -1;
    this.stats.scared++;
    audio.play("breath", m, { gain: 1, pitch: 0.5 });
    this.onEvent?.(why, m);
  }

  private startKick(m: Moose): void {
    if (m.state === "kick") return;
    this.setState(m, "kick");
    m.who = 0;
    m.kickT = 0;
    m.kickHit = false;
    audio.play("groan", m, { gain: 1, pitch: 0.4 });
  }

  update(c: Ctx): void {
    const dt = c.dt;
    this.px = c.px;
    this.pz = c.pz;
    const sense = this.sense?.() ?? null;
    this.lastSense = sense;
    const h = ((c.hour % 24) + 24) % 24;
    const twilight = (h >= 8.5 && h < 11) || (h >= 13 && h < 16.5);
    const outside = c.pmode === "walk" || c.pmode === "ski" || c.pmode === "drive" || c.pmode === "crashed";
    const dv = Math.hypot(c.px - MOOSE_VILLAGE.x, c.pz - MOOSE_VILLAGE.z);
    const ceded = this.suppress?.(c.px, c.pz) ?? false;
    if (dt > 0 && outside && !ceded && dv > EDGE_R && this.activeCount < MAX_MOOSE) {
      let rate = dv > MOOSE_VILLAGE.r ? 1 : EDGE_RATE;
      rate *= twilight ? TWILIGHT_RATE : h >= 21 || h < 7 ? NIGHT_RATE : 1;
      let near = 0;
      for (const m of this.list) if (m.active && !m.calf && Math.hypot(m.x - c.px, m.z - c.pz) < 150) near++;
      if (near === 0) this.wildT += dt * rate * wx.wildlife;
      if (this.wildT >= this.nextT) {
        if (this.trySpawn(c, twilight)) {
          this.wildT = 0;
          this.nextT = this.rng.range(MOOSE_INTERVAL_MIN[0], MOOSE_INTERVAL_MIN[1]) * 60;
        } else this.wildT = this.nextT - 4;
      }
    }
    for (let i = 0; i < MAX_MIRRORS; i++) {
      if (this.aims[i].key < 0) continue;
      const m = this.mirrors[i];
      this.stepMirror(m, this.aims[i], dt);
      if (c.world.isOnRoad(m.x, m.z)) c.obstacles.push(m.x, m.z);
    }
    for (const m of this.list) {
      if (!m.active) continue;
      if (dt > 0) this.step(c, m, sense);
      if (m.active && this.suppress && !mooseEngaged(m) && !m.crowd && this.suppress(m.x, m.z) && unseen(c, m.x, m.y, m.z)) this.retire(m);
      if (!m.active) continue;
      m.role = m.state === "killed" ? null : "moose";
      c.bodies.push(m);
      if (c.world.isOnRoad(m.x, m.z)) c.obstacles.push(m.x, m.z);
      else if (m.v > 0.3 && (m.state === "walk" || m.state === "stand")) {
        const fx = -Math.sin(m.yaw) * 3,
          fz = -Math.cos(m.yaw) * 3;
        if (c.world.isOnRoad(m.x + fx, m.z + fz)) c.obstacles.push(m.x + fx, m.z + fz);
      }
    }
    if (dt > 0) this.noiseN = 0;
  }

  private step(c: Ctx, m: Moose, s: MooseSense | null): void {
    const dt = c.dt;
    if (this.debugPose) {
      this.posed(m, dt);
      return;
    }
    const r = this.rng;
    m.st += dt;
    m.life += dt;
    const inside = c.pmode === "inside" || c.pmode === "lift";
    let onFoot = !inside && c.pmode !== "drive" && !s?.vehicle;
    let dx = c.px - m.x,
      dz = c.pz - m.z;
    const dHere = Math.hypot(dx, dz) || 1e-3;
    let d = dHere;
    if (m.crowd) {
      const p = this.minds(m, dHere, s ? Math.hypot(s.vx, s.vz) : 0, onFoot);
      const who = p ? p.id : 0;
      if (m.who !== 0 && !p && m.state === "charge") this.setState(m, "leave");
      if (who !== m.who) m.lastD = 1e9;
      m.who = who;
      if (p) {
        dx = p.x - m.x;
        dz = p.z - m.z;
        d = Math.hypot(dx, dz) || 1e-3;
        s = p.sense;
        onFoot = true;
      }
    }
    const toYaw = Math.atan2(-dx, -dz);
    const vr = m.lastD < 1e8 ? (d - m.lastD) / dt : 0;
    m.lastD = d;
    const pspeed = s ? Math.hypot(s.vx, s.vz) : 0;
    const veh = s?.vehicle ?? null;
    let dThreat = d;
    let thr = MOOSE_THREAT;
    const calf = m.young && m.young.active ? m.young : null;
    if (calf) {
      dThreat = Math.min(d, Math.hypot(c.px - calf.x, c.pz - calf.z));
      thr = CALF_THREAT;
    }

    for (let i = 0; i < this.noiseN; i++) {
      const n = this.noises[i];
      if (Math.hypot(n.x - m.x, n.z - m.z) < n.r && m.state !== "down" && m.state !== "flee" && m.state !== "kick" && m.state !== "killed")
        this.toFlee(m, "scared");
    }
    if (!m.roadSaid && m.shown && dHere < 140 && c.world.isOnRoad(m.x, m.z)) {
      m.roadSaid = true;
      if (!m.calf) this.onEvent?.("road", m);
    }
    this.panicT -= dt;
    if (this.panicT <= 0 && (m.state === "charge" || m.state === "agitated") && this.panic) {
      this.panicT = 2.5;
      this.panic(m.x, m.z, 30, m);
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
    q.onFoot = onFoot;
    q.dThreat = dThreat;
    q.thr = thr;
    q.calf = calf;
    const g = this.g;
    g.want = 0;
    g.face = m.yaw;
    g.turn = 2.5;
    g.hp = 0;
    g.hy = 0;
    g.ear = 0;
    g.hack = 0;

    const lead = m.lead && m.lead.active ? m.lead : null;
    if (m.calf && !lead && m.state !== "down" && m.state !== "stumble" && m.state !== "flee" && m.state !== "leave") this.setState(m, "leave");
    if (m.calf && lead && m.state !== "down" && m.state !== "stumble") this.stepCalf(m, lead);
    else this.stepState(m);
    if (!m.active) return;
    let want = g.want;
    let face = g.face;
    let turn = g.turn;
    const { hp, hy, ear, hack } = g;
    if (dHere > 450 && unseen(c, m.x, m.y, m.z)) {
      this.retire(m);
      return;
    }
    if (m.state !== "down") {
      const tc = this.vehicles?.trafficAt(m.x, m.z, m.r) ?? null;
      if (tc) {
        const fx = -Math.sin(tc.yaw),
          fz = -Math.cos(tc.yaw);
        this.stats.trafficHits++;
        this.launched(m, fx * 3, fz * 3);
      }
    }

    const k = (rate: number) => Math.min(1, dt * rate);
    const kicking = m.state === "kick";
    m.rear += ((kicking ? (m.kickT < 0.6 ? 1 : 0.3) : 0) - m.rear) * k(kicking ? 6 : 4);
    const flat = m.state === "down" || m.state === "killed";
    m.roll += ((flat ? 1 : 0) - m.roll) * k(flat ? 7 : 1.6);
    m.headPitch += (hp - m.headPitch) * k(3);
    m.headYaw += (hy - m.headYaw) * k(2.5);
    m.earBack += (ear - m.earBack) * k(5);
    m.hackle += (hack - m.hackle) * k(3);

    if (m.state === "down" || m.state === "killed") return;
    if (want > 0 && navBusy(m)) {
      face = navFace(m, face, dt);
      if (navBusy(m)) turn = Math.max(turn, 4);
    }
    m.yaw += angDiff(m.yaw, face) * k(turn);
    if (m.roll > 0.3) want = 0;
    m.v += (want - m.v) * k(want > m.v ? 1.8 : 3.5);
    this.move(c, m, -Math.sin(m.yaw) * m.v * dt, -Math.cos(m.yaw) * m.v * dt);
    m.phase = (m.phase + (m.v * dt * Math.PI * 2) / (mooseStride(m.v) * m.scale)) % (Math.PI * 200);
  }

  private stepState(m: Moose): void {
    switch (m.state) {
      case "killed":
        this.stepKilled(m);
        break;
      case "browse":
        this.stepBrowse(m);
        break;
      case "walk":
        this.stepWalk(m);
        break;
      case "stand":
        this.stepStand(m);
        break;
      case "alert":
        this.stepAlert(m);
        break;
      case "agitated":
        this.stepAgitated(m);
        break;
      case "charge":
        this.stepCharge(m);
        break;
      case "kick":
        this.stepKick(m);
        break;
      case "leave":
        this.stepLeave(m);
        break;
      case "flee":
        this.stepFlee(m);
        break;
      case "down":
        this.stepDown(m);
        break;
      case "stumble":
        this.stepStumble(m);
        break;
    }
  }

  private stepCalf(m: Moose, lead: Moose): void {
    const { toYaw } = this.q;
    const g = this.g;
    const lf = -Math.sin(lead.yaw),
      lz = -Math.cos(lead.yaw);
    const tx = lead.x - lf * 3.5 + lz * 1.3,
      tz = lead.z - lz * 3.5 - lf * 1.3;
    const gx = tx - m.x,
      gz = tz - m.z,
      gd = Math.hypot(gx, gz);
    const ls = lead.state;
    m.state =
      ls === "flee" || ls === "leave" || ls === "stumble"
        ? "leave"
        : ls === "charge" || ls === "kick" || ls === "agitated" || ls === "alert"
          ? "alert"
          : "browse";
    if (ls === "charge" || ls === "kick") {
      g.face = toYaw;
      g.hp = -0.2;
    } else {
      if (gd > 1.2) {
        g.face = Math.atan2(-gx, -gz);
        g.want = clamp(gd * 0.9, 0, Math.max(1.6, lead.v * 1.25 + 0.6));
      } else g.face = lead.yaw;
      g.hp = ls === "browse" ? lead.headPitch : ls === "alert" ? -0.2 : 0.1;
      g.hy = lead.headYaw * 0.6;
      g.ear = ls === "agitated" ? 0.4 : 0;
    }
    g.turn = 3;
  }

  private stepKilled(m: Moose): void {
    const { d, c } = this.q;
    if (m.st > 900 || (m.st > 150 && d > 130 && unseen(c, m.x, m.y, m.z))) this.retire(m);
    return;
  }

  private stepBrowse(m: Moose): void {
    const { d, vr, pspeed, veh, onFoot, dThreat, thr, r, dt } = this.q;
    const g = this.g;
    m.t -= dt;
    const feeding = Math.sin(m.life * 0.35) > -0.3;
    if (Math.hypot(m.tx - m.x, m.tz - m.z) < 4 || m.t < -40) {
      const a = m.yaw + r.range(-1.4, 1.4);
      m.tx = m.x - Math.sin(a) * 25;
      m.tz = m.z - Math.cos(a) * 25;
      m.t = 0;
    }
    g.face = Math.atan2(-(m.tx - m.x), -(m.tz - m.z));
    g.turn = 0.8;
    g.want = feeding ? 0 : 0.7;
    const up = Math.sin(m.life * 0.9) > 0.75;
    g.hp = feeding ? (up ? -0.35 : 0.85 + Math.sin(m.life * 5) * 0.06) : 0.25;
    g.hy = Math.sin(m.life * 0.6) * 0.35;
    if (onFoot && (d < NOTICE * (pspeed > 3 ? 1 : 0.6) || dThreat < thr)) this.setState(m, "alert");
    else if (veh && d < 25 && Math.abs(veh.speed) > 3 && vr < -2) this.setState(m, "alert");
    return;
  }

  private stepWalk(m: Moose): void {
    const { onFoot, dThreat, thr, r, c } = this.q;
    const g = this.g;
    const tdx = m.tx - m.x,
      tdz = m.tz - m.z;
    g.face = Math.atan2(-tdx, -tdz);
    g.turn = 1.6;
    g.want = 1.6;
    g.hp = 0.1;
    g.hy = Math.sin(m.life * 0.4) * 0.15;
    if (m.pauseOnRoad && c.world.isOnRoad(m.x, m.z) && m.st > 2) {
      m.pauseOnRoad = false;
      m.t = r.range(3, 7);
      this.setState(m, "stand");
      return;
    }
    if (Math.hypot(tdx, tdz) < 3) {
      m.t = 0;
      this.setState(m, "browse");
    }
    if (onFoot && dThreat < thr * 0.8) this.setState(m, "alert");
    return;
  }

  private stepStand(m: Moose): void {
    const { d, toYaw, onFoot, dThreat, thr, dt } = this.q;
    const g = this.g;
    m.t -= dt;
    g.face = m.yaw;
    g.hy = clamp(angDiff(m.yaw, toYaw), -0.9, 0.9) * (d < 80 ? 1 : 0.3);
    g.hp = -0.15;
    if (m.held) m.t = Math.max(m.t, 1);
    else if (m.t <= 0) this.setState(m, "walk");
    if (onFoot && dThreat < thr) this.setState(m, "alert");
    return;
  }

  private stepAlert(m: Moose): void {
    const { d, toYaw, vr, pspeed, onFoot, dThreat, thr, r, dt } = this.q;
    const g = this.g;
    g.face = toYaw;
    g.turn = 1.5;
    g.hp = -0.3;
    g.ear = -0.3;
    if (!onFoot) {
      m.agit = Math.max(0, m.agit - dt * 0.4);
      if (m.st > 5) this.setState(m, d < 60 ? "leave" : "browse");
      return;
    }
    if (dThreat < thr) {
      const close = (thr - dThreat) / thr;
      m.agit += dt * (0.25 + close * 0.9 + Math.max(0, -vr) * 0.25 + (pspeed > 4 && vr < 0 ? 0.4 : 0));
    } else m.agit = Math.max(0, m.agit - dt * 0.35);
    if (m.held && pspeed < MOOSE_CALM_SPEED) {
      m.agit = Math.min(m.agit, 0.5);
      if (dThreat < CALM_R && m.st > CALM_WAIT) {
        this.setState(m, "leave");
        this.tellHere("calmLeave", m);
        return;
      }
    }
    g.hack = clamp(m.agit - 0.4, 0, 1) * 0.6;
    g.ear = -0.3 + clamp(m.agit - 0.3, 0, 1) * 1.1;
    if (m.agit >= 1) {
      m.t = r.range(1.4, 2.4);
      this.setState(m, "agitated");
      return;
    }
    if ((m.st > 7 && m.agit < 0.15) || d > NOTICE + 15) {
      const next: State = d > NOTICE + 15 && r.chance(0.5) ? "browse" : "leave";
      this.setState(m, next);
      if (next === "leave") this.tellHere("calmLeave", m);
    }
    return;
  }

  private stepAgitated(m: Moose): void {
    const { d, toYaw, vr, onFoot, dThreat, thr, calf, r, dt } = this.q;
    const g = this.g;
    g.face = toYaw;
    g.turn = 3;
    g.hp = 0.25;
    g.ear = 1;
    g.hack = 1;
    m.t -= dt;
    m.stampT += dt;
    if (m.stampT > 0.9) {
      m.stampT = 0;
      audio.play("thump", m, { gain: 0.35, pitch: 0.7 });
      if (r.chance(0.5)) audio.play("breath", m, { gain: 1, pitch: 0.42 });
    }
    if (!onFoot) {
      m.agit = Math.max(0, m.agit - dt * 0.5);
    } else if (dThreat > thr + 4 || (vr > 0.8 && dThreat > thr * 0.7)) m.agit = Math.max(0, m.agit - dt * 0.6);
    else m.agit += dt * 0.2;
    if (m.agit < 0.5) {
      this.setState(m, "leave");
      this.tellHere("calmLeave", m);
      return;
    }
    if (m.t <= 0 && m.who !== 0 && m.bluffs >= FRIEND_BLUFFS) {
      this.setState(m, "leave");
      return;
    }
    if (m.t <= 0 && onFoot && dThreat < thr) {
      // a kick reaches only the player here
      m.bluff = m.who !== 0 || (d > 5 && m.kicks + m.bluffs < 2 && r.chance(calf ? 0.45 : 0.65));
      if (!m.bluff) m.agit = 1.5;
      this.setState(m, "charge");
    }
    return;
  }

  private stepCharge(m: Moose): void {
    const { d, dx, dz, toYaw, onFoot, thr, s, r } = this.q;
    const g = this.g;
    g.face = toYaw;
    g.turn = 4.5;
    g.hp = 0.35;
    g.ear = 1;
    g.hack = 1;
    g.want = m.bluff ? BLUFF_SPEED : CHARGE_SPEED;
    if (!onFoot) {
      this.setState(m, "leave");
      return;
    }
    const away = s ? (s.vx * dx + s.vz * dz) / d : 0;
    if ((away > 3 && m.st > 0.6 && d > 3.5) || m.st > 2.6 || d > thr + 12) {
      this.stats.outran++;
      this.setState(m, "leave");
      m.agit = 0.6;
      this.tellHere("outran", m);
      return;
    }
    if (m.bluff && (d < 4.5 + m.v * 0.35 || m.st > 2)) {
      m.bluffs++;
      this.stats.bluffs++;
      audio.play("breath", m, { gain: 1.3, pitch: 0.4 });
      m.agit = 0.8;
      m.t = r.range(1.5, 3);
      this.setState(m, "agitated");
      this.tellHere("bluff", m);
      return;
    }
    if (!m.bluff && d < 2.4 && !(s && s.down)) this.startKick(m);
    else if (s && s.down && d < 3) {
      this.setState(m, "leave");
      this.tellHere("calmLeave", m);
    }
    return;
  }

  private stepKick(m: Moose): void {
    const { d, dx, dz, toYaw, onFoot, s, dt, c } = this.q;
    const g = this.g;
    g.face = toYaw;
    g.turn = 3;
    g.ear = 1;
    g.hack = 1;
    g.want = d > 2 ? 1.5 : 0;
    m.kickT += dt / 0.85;
    if (!m.kickHit && m.kickT > 0.5) {
      m.kickHit = true;
      if (d < 3 && onFoot && !(s && s.down)) {
        m.kicks++;
        this.stats.kicks++;
        audio.play("punch", c.cam, { gain: 1, pitch: 0.5 });
        this.hitPlayer?.({ strength: 3, dx: dx / d, dz: dz / d, by: "moose", text: KICK_LINES[Math.min(KICK_LINES.length - 1, m.kicks - 1)] });
        this.onEvent?.("kick", m);
      }
    }
    if (m.kickT >= 1) {
      m.kickT = -1;
      m.agit = 0.4;
      this.setState(m, m.kickHit && d < 4 ? "leave" : "agitated");
      m.t = 1.5;
    }
    return;
  }

  private stepLeave(m: Moose): void {
    const { d, dx, dz, vr, onFoot, dThreat, thr, dt, c } = this.q;
    const g = this.g;
    g.face = Math.atan2(dx, dz) + Math.sin(m.life * 0.3) * 0.4;
    g.turn = 1.2;
    g.want = m.agit > 0.3 ? 3.2 : 1.5;
    m.agit = Math.max(0, m.agit - dt * 0.1);
    g.hp = 0.05;
    g.ear = m.agit > 0.3 ? 0.5 : 0;
    if (m.st > 20 && d > 70 && unseen(c, m.x, m.y, m.z)) this.retire(m);
    if (m.st > 3 && onFoot && dThreat < thr * 0.6 && vr < -0.8) {
      m.agit = Math.max(m.agit, 0.7);
      this.setState(m, "alert");
    }
    return;
  }

  private stepFlee(m: Moose): void {
    const { d, dx, dz, c } = this.q;
    const g = this.g;
    g.face = Math.atan2(dx, dz);
    g.turn = 2.5;
    g.want = 7.5;
    g.hp = -0.1;
    g.ear = 0.6;
    if (m.wound >= 3) {
      g.want = m.st < 3 ? 5 : m.st < 6 ? 2 : 0;
      g.hp = 0.3;
      if (m.st > 40) this.setState(m, "leave");
      return;
    }
    if (m.st > 6 && d > 80 && unseen(c, m.x, m.y, m.z)) this.retire(m);
    if (m.st > 15) this.setState(m, "leave");
    return;
  }

  private stepDown(m: Moose): void {
    const { dt, c } = this.q;
    const v = Math.hypot(m.lvx, m.lvz);
    if (v > 1e-3) {
      const nv = Math.max(0, v - 7 * dt);
      m.lvx *= nv / v;
      m.lvz *= nv / v;
    }
    this.move(c, m, m.lvx * dt, m.lvz * dt);
    if (m.st > 2.6) {
      m.v = 0;
      this.setState(m, "stumble");
    }
    return;
  }

  private stepStumble(m: Moose): void {
    const { dx, dz } = this.q;
    const g = this.g;
    g.face = Math.atan2(dx, dz) + Math.sin(m.life * 1.7) * 0.6;
    g.turn = 1.5;
    g.want = m.st < 1 ? 0 : 1.6;
    g.hp = 0.2 + Math.sin(m.life * 2.2) * 0.2;
    g.hy = Math.sin(m.life * 1.3) * 0.5;
    g.ear = 0.3;
    if (m.st > 9) this.setState(m, "leave");
    return;
  }

  release(m: Moose): void {
    m.held = false;
    if (m.state === "stand" || m.state === "alert" || m.state === "browse") this.setState(m, "leave");
  }

  resize(m: Moose, scale: number): void {
    m.scale = scale;
    m.r = scale;
    m.h = 2.1 * scale;
  }

  retire(m: Moose): void {
    m.active = false;
    m.shown = false;
    if (m.young) m.young.lead = null;
    if (m.lead) m.lead.young = null;
  }

  private posed(m: Moose, dt: number): void {
    const P = this.debugPose;
    const k = Math.min(1, dt * 4);
    m.state = P === "agitated" ? "agitated" : P === "kick" ? "kick" : P === "down" ? "down" : P === "browse" ? "browse" : "alert";
    m.rear += ((P === "kick" ? 0.8 : 0) - m.rear) * k;
    m.roll += ((P === "down" ? 1 : 0) - m.roll) * k;
    m.headPitch += ((P === "browse" ? 0.85 : P === "agitated" ? 0.25 : P === "stand" ? -0.3 : 0.1) - m.headPitch) * k;
    m.earBack += ((P === "agitated" || P === "kick" ? 1 : P === "stand" ? -0.3 : 0) - m.earBack) * k;
    m.hackle += ((P === "agitated" || P === "kick" ? 1 : 0) - m.hackle) * k;
    m.v = P === "walk" ? 1.6 : P === "trot" ? 7 : 0;
    if (P === "kick") m.kickT = (m.kickT < 0 ? 0 : m.kickT + dt / 1.2) % 1;
    m.phase = (m.phase + (m.v * dt * Math.PI * 2) / (mooseStride(m.v) * m.scale)) % (Math.PI * 200);
  }

  private mvX = 0;
  private mvZ = 0;
  private readonly trunkCb = (tx: number, tz: number, tr: number): void => {
    const ddx = this.mvX - tx,
      ddz = this.mvZ - tz;
    const dd = Math.hypot(ddx, ddz),
      mm = tr + 0.5;
    if (dd < mm && dd > 1e-4) {
      this.mvX = tx + (ddx / dd) * mm;
      this.mvZ = tz + (ddz / dd) * mm;
    }
  };
  private move(c: Ctx, m: Moose, mx: number, mz: number): void {
    if (!Number.isFinite(mx + mz)) return;
    const ox = m.x,
      oz = m.z;
    animalMove(c.world, m, mx, mz, m.r, m, c.dt, false, true);
    this.mvX = m.x;
    this.mvZ = m.z;
    m.x = ox;
    m.z = oz;
    forestRegistry.current?.eachTrunk(this.mvX, this.mvZ, 1.2, this.trunkCb);
    const x = this.mvX,
      z = this.mvZ;
    if (!Number.isFinite(x + z) || Math.hypot(x - m.x, z - m.z) > 3) return;
    m.x = x;
    m.z = z;
    m.y = c.world.heightAt(x, z);
  }

  private drawnList: Moose[] | null = null;
  private get drawn(): Moose[] {
    return (this.drawnList ??= [...this.list, ...this.mirrors]);
  }

  render(c: Ctx): void {
    MOOSE_BLIPS.length = 0;
    this.batch.begin();
    for (const m of this.drawn) {
      m.shown = m.active && lodAhead(c, m.x, m.y, m.z, 450) >= 0;
      if (!m.shown) continue;
      const dp = Math.hypot(m.x - c.px, m.z - c.pz);
      if (dp < 70 && m.state !== "killed") {
        const b = BLIP_POOL[MOOSE_BLIPS.length];
        b.x = m.x;
        b.z = m.z;
        MOOSE_BLIPS.push(b);
      }
      if (!m.sighted && dp < 90 && c.pmode !== "inside") {
        m.sighted = true;
        if (!m.calf) this.onEvent?.("sight", m);
      }
      if (!c.outOfView) this.draw(c, m);
    }
    this.batch.end();
  }

  private draw(c: Ctx, m: Moose): void {
    const fx = -Math.sin(m.yaw),
      fz = -Math.cos(m.yaw);
    const w = this.world;
    const pitch = clamp(Math.atan2(w.heightAt(m.x + fx * 1.4, m.z + fz * 1.4) - w.heightAt(m.x - fx * 1.4, m.z - fz * 1.4), 2.8), -0.4, 0.4);
    MOOD.stumble = m.state === "stumble" ? clamp(1 - m.st / 9, 0, 1) : 0;
    MOOD.phase = m.phase / (Math.PI * 2);
    MOOD.v = m.v;
    MOOD.time = c.time;
    MOOD.seed = m.scale * 9;
    MOOD.headPitch = m.headPitch;
    MOOD.headYaw = m.headYaw;
    MOOD.earBack = m.earBack;
    MOOD.rear = m.rear;
    MOOD.roll = m.roll;
    MOOD.kicking = m.st < 1.4;
    MOOD.stamp = m.state === "agitated" ? Math.max(0, Math.sin(m.stampT * 7)) : 0;
    MOOD.kick = m.state === "kick" ? m.kickT : -1;
    E.set(pitch * (1 - m.roll), m.yaw, m.roll * 1.4 * m.rollSide + Math.sin(c.time * 3.1) * 0.1 * MOOD.stumble, "YXZ");
    AT.compose(V.set(m.x, m.y + m.roll * 0.2 * m.scale, m.z), Q.setFromEuler(E), SIZE.setScalar(m.scale));
    const level = BeastBatch.level(Math.hypot(m.x - c.cam.x, m.y - c.cam.y, m.z - c.cam.z));
    this.batch.add(AT, bendInto(moosePose(POSE, MOOD), followBend(m, c.dt)), m.calf ? CALF_COAT : MOOSE_COAT, mooseWears(m.antlers, m.hackle), level);
  }
}
