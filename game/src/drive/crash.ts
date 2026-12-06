/**
 * Car crashes — render side (grounded look, no comic text): crunch / glass / airbag sounds, sparks, glass and
 * plastic debris that lands and stays in the snow, snow spray, subtle camera shake, visible damage on the
 * models (crumpled nose / tail, hanging or lost bumpers, buckled bonnet, cracked windscreen, airbag),
 * rollovers (body roll / pitch about its middle), two-way collisions with NPC traffic (the other car slides,
 * stops with hazards, the driver gets out and has words with you, then drives on or gets towed), collisions
 * with other players' cars (each client bounces its own car), and remote players' car damage (wire flags).
 *
 * The sim side (dents, rollovers, tow, push) is src/sim/carCrash.ts.
 *
 * Wiring: created and updated by src/drive/impacts.ts (Impacts), net via Impacts.connectNet;
 *         src/drive/index.ts calls applyDamageLook() per own vehicle model and reads DriveSystem.shake.
 */
import * as THREE from "three";
import type { World } from "../types";
import type { NpcSystem } from "../npc";
import type { SimState } from "../sim";
import type { VehicleState } from "../sim/driveTypes";
import { crashEvents, npcCarCrash, type CrashEvent } from "../sim/carCrash";
import { bodyOf, currentVehicle, driveOf, registerImpact, VEHICLE_SPECS } from "../sim/vehicle";
import { MASS, NPC_LEN, NPC_MASS, NPC_WID, obbContact, resolve, type Body } from "../sim/carPhysics";

const TA: Body = { x: 0, z: 0, yaw: 0, vx: 0, vz: 0, w: 0, m: 1, len: 1, wid: 1 };
const TB: Body = { x: 0, z: 0, yaw: 0, vx: 0, vz: 0, w: 0, m: 1, len: 1, wid: 1 };
import { toast } from "../sim/state";
import { audio } from "../audio";
import type { Net } from "../net";
import { F } from "../net/protocol";
import { remoteCarLook } from "../net/remotes";
import { propsRegistry } from "../world/props";
import type { DriveSystem } from ".";
import { Runner, type VehicleModel } from "./models";
import { crashNpcCar, npcCars, type NpcCar } from "./npcBridge";
import { ParkedSync } from "./parkedSync";

export interface CrashDeps {
  scene: THREE.Scene;
  world: World;
  npcs: NpcSystem;
  drive: DriveSystem;
}

const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];
/** car-ish NPC types whose driver gets out (car, taxi) */
const DRIVER_OUT = new Set([0, 1]);
const DRIVER_LINES = [
  "Perkele… my car!",
  "Did you not see me? I have LIGHTS on!",
  "I just had it washed. At minus twenty-five.",
  "Are you OK? …Good. Now look at my bumper.",
  "Ei voi olla totta. (Unbelievable.)",
  "Vakuutusyhtiö is going to love this.",
  "Studded tyres don't help if you don't brake!",
  "Typical holiday driver.",
  "My father drove this car for thirty years without a scratch.",
];
const DRIVER_TO_REMOTE = ["Hey! HEY! Watch where you're going!"];
const BYSTANDERS = ["Oh no!", "Is everyone OK?", "Soitan 112. (Calling 112.)", "Did you see that?", "Voi ei… (Oh no…)", "That was loud."];

// ---------------------------------------------------------------- particles

const MAX_DEB = 280;
const MAX_SPK = 140;
const M4 = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const V = new THREE.Vector3();
const V2 = new THREE.Vector3();
const S = new THREE.Vector3();
const ZAX = new THREE.Vector3(0, 0, 1);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const COL = new THREE.Color();

/** debris kinds: 0 plastic / paint, 1 glass, 2 snow spray (vanishes on landing), 3 smoke (rises), 4 bumper */
class Debris {
  readonly mesh: THREE.InstancedMesh;
  private px = new Float32Array(MAX_DEB);
  private py = new Float32Array(MAX_DEB);
  private pz = new Float32Array(MAX_DEB);
  private vx = new Float32Array(MAX_DEB);
  private vy = new Float32Array(MAX_DEB);
  private vz = new Float32Array(MAX_DEB);
  private ra = new Float32Array(MAX_DEB * 3);
  private wa = new Float32Array(MAX_DEB * 3);
  private sc = new Float32Array(MAX_DEB * 3);
  private age = new Float32Array(MAX_DEB);
  private life = new Float32Array(MAX_DEB);
  private kind = new Uint8Array(MAX_DEB);
  /** 0 dead, 1 flying, 2 resting */
  private st = new Uint8Array(MAX_DEB);
  private next = 0;
  alive = 0;

  constructor() {
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, MAX_DEB);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_DEB * 3), 3);
    this.mesh.frustumCulled = false;
    this.mesh.name = "crash-debris";
    for (let i = 0; i < MAX_DEB; i++) this.mesh.setMatrixAt(i, ZERO);
  }

  spawn(
    kind: number,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    sx: number,
    sy: number,
    sz: number,
    color: number,
    life: number,
  ): void {
    const i = this.next;
    this.next = (this.next + 1) % MAX_DEB;
    this.px[i] = x;
    this.py[i] = y;
    this.pz[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    for (let k = 0; k < 3; k++) {
      this.ra[i * 3 + k] = Math.random() * 6.28;
      this.wa[i * 3 + k] = (Math.random() - 0.5) * (kind === 4 ? 6 : 18);
    }
    this.sc[i * 3] = sx;
    this.sc[i * 3 + 1] = sy;
    this.sc[i * 3 + 2] = sz;
    this.age[i] = 0;
    this.life[i] = life;
    this.kind[i] = kind;
    this.st[i] = 1;
    this.mesh.setColorAt(i, COL.setHex(color));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt: number, heightAt: (x: number, z: number) => number): void {
    let n = 0;
    for (let i = 0; i < MAX_DEB; i++) {
      const st = this.st[i];
      if (!st) continue;
      this.age[i] += dt;
      const k = this.kind[i];
      if (this.age[i] >= this.life[i]) {
        this.st[i] = 0;
        this.mesh.setMatrixAt(i, ZERO);
        continue;
      }
      n++;
      let shrink = 1;
      const left = this.life[i] - this.age[i];
      if (k === 2) shrink = 0.4 + 0.6 * (left / this.life[i]);
      else if (k === 3) shrink = 0.5 + (this.age[i] / this.life[i]) * 2;
      else if (left < 1.5) shrink = left / 1.5;
      if (st === 1) {
        if (k === 3) {
          this.vy[i] += (1.2 - this.vy[i]) * dt;
          const d = Math.exp(-1.2 * dt);
          this.vx[i] *= d;
          this.vz[i] *= d;
        } else {
          this.vy[i] -= (k === 2 ? 5 : 9.81) * dt;
          const d = Math.exp(-(k === 2 ? 1.6 : 0.25) * dt); // air drag
          this.vx[i] *= d;
          this.vz[i] *= d;
        }
        this.px[i] += this.vx[i] * dt;
        this.py[i] += this.vy[i] * dt;
        this.pz[i] += this.vz[i] * dt;
        for (let j = 0; j < 3; j++) this.ra[i * 3 + j] += this.wa[i * 3 + j] * dt;
        if (k !== 3) {
          const g = heightAt(this.px[i], this.pz[i]);
          const half = this.sc[i * 3 + 1] * 0.5;
          if (this.py[i] <= g + half) {
            if (k === 2) {
              this.st[i] = 0;
              this.mesh.setMatrixAt(i, ZERO);
              continue;
            }
            if (this.vy[i] < -2.2 && k !== 1) {
              // a small bounce, then it lies there
              this.vy[i] = -this.vy[i] * 0.22;
              this.vx[i] *= 0.5;
              this.vz[i] *= 0.5;
              for (let j = 0; j < 3; j++) this.wa[i * 3 + j] *= 0.4;
              this.py[i] = g + half;
            } else {
              // settles into the snow (glass bits sink a little, flat side down)
              this.st[i] = 2;
              this.py[i] = g + half * (k === 1 ? 0.1 : 0.5);
              this.ra[i * 3] = 0;
              this.ra[i * 3 + 2] = k === 4 ? 0.15 : 0;
            }
          }
        }
      }
      E.set(this.ra[i * 3], this.ra[i * 3 + 1], this.ra[i * 3 + 2]);
      Q.setFromEuler(E);
      V.set(this.px[i], this.py[i], this.pz[i]);
      S.set(this.sc[i * 3] * shrink, this.sc[i * 3 + 1] * shrink, this.sc[i * 3 + 2] * shrink);
      M4.compose(V, Q, S);
      this.mesh.setMatrixAt(i, M4);
    }
    this.alive = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

class Sparks {
  readonly mesh: THREE.InstancedMesh;
  private p = new Float32Array(MAX_SPK * 3);
  private v = new Float32Array(MAX_SPK * 3);
  private age = new Float32Array(MAX_SPK);
  private life = new Float32Array(MAX_SPK);
  private next = 0;
  alive = 0;
  constructor() {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, MAX_SPK);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPK * 3), 3);
    this.mesh.frustumCulled = false;
    this.mesh.name = "crash-sparks";
    for (let i = 0; i < MAX_SPK; i++) {
      this.mesh.setMatrixAt(i, ZERO);
      this.life[i] = 0;
    }
  }
  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
    const i = this.next;
    this.next = (this.next + 1) % MAX_SPK;
    this.p[i * 3] = x;
    this.p[i * 3 + 1] = y;
    this.p[i * 3 + 2] = z;
    this.v[i * 3] = vx;
    this.v[i * 3 + 1] = vy;
    this.v[i * 3 + 2] = vz;
    this.age[i] = 0;
    this.life[i] = 0.2 + Math.random() * 0.45;
  }
  update(dt: number): void {
    let n = 0;
    for (let i = 0; i < MAX_SPK; i++) {
      if (this.life[i] <= 0) continue;
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) {
        this.life[i] = 0;
        this.mesh.setMatrixAt(i, ZERO);
        continue;
      }
      n++;
      this.v[i * 3 + 1] -= 9.81 * dt;
      for (let k = 0; k < 3; k++) this.p[i * 3 + k] += this.v[i * 3 + k] * dt;
      const k = 1 - this.age[i] / this.life[i];
      V2.set(this.v[i * 3], this.v[i * 3 + 1], this.v[i * 3 + 2]);
      const sp = V2.length();
      if (sp > 1e-3) Q.setFromUnitVectors(ZAX, V2.multiplyScalar(1 / sp));
      V.set(this.p[i * 3], this.p[i * 3 + 1], this.p[i * 3 + 2]);
      S.set(0.025, 0.025, Math.min(0.35, 0.04 + sp * 0.02) * k);
      M4.compose(V, Q, S);
      this.mesh.setMatrixAt(i, M4);
      // white-hot -> orange as it cools
      this.mesh.setColorAt(i, COL.setRGB(3, 1.2 + 1.6 * k, 0.3 + 0.9 * k * k));
    }
    this.alive = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- NPC drivers

interface Driver {
  c: NpcCar;
  t: number;
  r: Runner | null;
  sayT: number;
  honked: boolean;
  x: number;
  z: number;
  /** the player's car position at the crash (the driver walks over there) */
  tx: number;
  tz: number;
  angry: number;
}

// ---------------------------------------------------------------- the system

export class CrashFx {
  readonly group = new THREE.Group();
  private debris = new Debris();
  private sparks = new Sparks();
  private net: Net | null = null;
  private time = 0;
  private drivers: Driver[] = [];
  private hitT = new WeakMap<object, number>();
  private remoteHitT = new Map<number, number>();
  private remoteSeen = new Map<number, { dmg: number; speed: number; t: number; roll: number; tint: number; base: number }>();
  private smokeT = 0;
  /** counters (tests / debug) */
  readonly stats = { events: 0, npcHits: 0, remoteHits: 0, drivers: 0 };

  constructor(private d: CrashDeps) {
    this.group.name = "crash-fx";
    this.group.add(this.debris.mesh, this.sparks.mesh);
    d.scene.add(this.group);
    d.drive.trafficHandled = true;
    remoteCarLook.fn = (id, prop, flags, dt) => this.styleRemote(id, prop, flags, dt);
  }

  connectNet(net: Net): void {
    this.net = net;
    net.crashBits = () => this.wireBits();
    this.parked = new ParkedSync(net, this.d.world, this.d.drive); // (netsync) knocked parked cars shared in the room
  }
  /** (netsync) parked-car sync (null offline-only builds / before connectNet) */
  parked: ParkedSync | null = null;

  get particles(): { debris: number; sparks: number } {
    return { debris: this.debris.alive, sparks: this.sparks.alive };
  }

  /** WireState flag bits for our car (mode drive). */
  private wireBits(): number {
    const s = this.state;
    if (!s) return 0;
    const v = currentVehicle(s);
    if (!v) return 0;
    const b = v.damage >= 100 ? 3 : v.damage >= 60 ? 2 : v.damage >= 25 ? 1 : 0;
    return (b & 1 ? F.carDmgA : 0) | (b & 2 ? F.carDmgB : 0) | (v.flip ? F.carFlip : 0);
  }
  private state: SimState | null = null;

  /** Per render frame (from Impacts.update). */
  update(s: SimState, dt: number, paused: boolean): void {
    this.state = s;
    if (paused || dt <= 0) return;
    this.time += dt;
    const w = this.d.world;
    // sim events -> sounds / particles / shake
    while (crashEvents.length) this.onEvent(s, crashEvents.shift()!);
    const p = s.player;
    const v = p.mode === "drive" ? currentVehicle(s) : null;
    if (v && !s.interior && !s.blackout) {
      this.traffic(s, v);
      this.remoteCars(s, v);
    }
    this.wakeProps(s);
    this.parked?.update(s, dt); // (netsync)
    this.alarms(s);
    this.pushHelpers(s);
    this.updateDrivers(s, dt);
    this.remoteJolts();
    this.debris.update(dt, (x, z) => w.heightAt(x, z));
    this.sparks.update(dt);
  }

  // ---------------------------------------------------------------- effects

  private contactPoint(e: CrashEvent, v: VehicleState | undefined, out: THREE.Vector3): THREE.Vector3 {
    const kind = v?.kind ?? "car";
    const sp = VEHICLE_SPECS[kind];
    const yaw = v?.yaw ?? 0;
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw),
      rx = Math.cos(yaw),
      rz = -Math.sin(yaw);
    let ox = 0,
      oz = 0;
    if (e.zone === 0) (ox = fx * sp.len * 0.5), (oz = fz * sp.len * 0.5);
    else if (e.zone === 1) (ox = -fx * sp.len * 0.5), (oz = -fz * sp.len * 0.5);
    else if (e.zone === 2) (ox = -rx * sp.wid * 0.5), (oz = -rz * sp.wid * 0.5);
    else if (e.zone === 3) (ox = rx * sp.wid * 0.5), (oz = rz * sp.wid * 0.5);
    return out.set(e.x + ox, e.y + 0.55, e.z + oz);
  }

  private onEvent(s: SimState, e: CrashEvent): void {
    this.stats.events++;
    const d = driveOf(s);
    const v = d.vehicles.find((q) => q.id === e.vid);
    const at = this.contactPoint(e, v, new THREE.Vector3());
    const paint = v ? new THREE.Color(v.color).getHex() : 0x888888;
    const mine = !!v && d.current === v.id && s.player.mode === "drive";
    const sp = e.speed;
    switch (e.kind) {
      case "hit":
      case "roll":
      case "land": {
        const sev = sp < 7 ? 0 : sp < 13 ? 1 : 2;
        const metal = e.kind !== "land" || sp > 5;
        if (sp < 4 && e.kind === "hit") audio.play("thump", at, { gain: 0.7 });
        else if (metal) audio.play("crunch", at, { gain: Math.min(1.3, 0.5 + sp * 0.05), variant: sev, pitch: 0.9 + Math.random() * 0.2 });
        if (e.kind === "land") audio.play("thump", at, { gain: Math.min(1.2, 0.5 + sp * 0.08), pitch: 0.7 });
        if (e.glass) audio.play("shatter", at, { gain: 0.9, delay: 0.04 });
        if (e.airbag) audio.play("airbag", at, { gain: 0.9, delay: 0.03 });
        // sparks: metal on metal / walls / ice (not soft snow landings)
        const nx = e.nx,
          nz = e.nz;
        const nSp = e.kind === "hit" ? Math.min(40, Math.round(sp * 2)) : e.kind === "roll" ? Math.round(sp) : 0;
        for (let i = 0; i < nSp; i++) {
          const a = Math.random() * 6.28;
          const k = 2 + Math.random() * sp * 0.5;
          this.sparks.spawn(
            at.x,
            at.y - 0.15,
            at.z,
            nx * k + Math.cos(a) * k * 0.7 + (v?.vx ?? 0) * 0.4,
            0.5 + Math.random() * 3,
            nz * k + Math.sin(a) * k * 0.7 + (v?.vz ?? 0) * 0.4,
          );
        }
        // plastic / paint chips
        const nDeb = Math.min(26, Math.round(sp * (e.kind === "hit" ? 1.1 : 0.7)));
        for (let i = 0; i < nDeb; i++) {
          const k = 1 + Math.random() * sp * 0.25;
          const sz = 0.04 + Math.random() * 0.1;
          this.debris.spawn(
            0,
            at.x,
            at.y,
            at.z,
            nx * k + (Math.random() - 0.5) * 3 + (v?.vx ?? 0) * 0.5,
            1 + Math.random() * 3,
            nz * k + (Math.random() - 0.5) * 3 + (v?.vz ?? 0) * 0.5,
            sz,
            0.015 + Math.random() * 0.02,
            sz * (0.6 + Math.random()),
            Math.random() < 0.55 ? 0x1a1c20 : paint,
            40 + Math.random() * 20,
          );
        }
        if (e.glass || (e.kind === "hit" && sp > 9 && Math.random() < 0.6)) this.glass(at, v, 24);
        if (e.bumperOff && v) this.lostBumper(at, v, e.zone);
        // snow kicked up
        this.spray(at.x, at.y - 0.4, at.z, Math.min(30, Math.round(sp * (e.kind === "hit" ? 0.8 : 1.6))), sp, v);
        if (mine) this.d.drive.shake = Math.max(this.d.drive.shake, Math.min(0.55, sp / 26));
        break;
      }
      case "trip":
        audio.play("thump", at, { gain: 1, pitch: 0.6 });
        this.spray(at.x, at.y - 0.3, at.z, 40, sp + 4, v);
        if (mine) this.d.drive.shake = Math.max(this.d.drive.shake, 0.35);
        break;
      case "push":
        audio.play("thump", at, { gain: 0.9, pitch: 0.55 });
        audio.play("crunch", at, { gain: 0.35, variant: 0, pitch: 0.7 });
        this.spray(e.x, e.y + 0.1, e.z, 24, 4, v);
        break;
      case "tow":
        audio.play("clunk", at, { gain: 0.8 });
        audio.play("engine", at, { gain: 0.5 });
        this.d.npcs.say('Pertti: "Joo. Valmis." (Yep. Done.)', e.x, e.y + 2.4, e.z);
        break;
    }
  }

  private glass(at: THREE.Vector3, v: VehicleState | undefined, n: number): void {
    for (let i = 0; i < n; i++) {
      const sz = 0.02 + Math.random() * 0.05;
      this.debris.spawn(
        1,
        at.x + (Math.random() - 0.5) * 0.8,
        at.y + 0.3,
        at.z + (Math.random() - 0.5) * 0.8,
        (Math.random() - 0.5) * 3 + (v?.vx ?? 0) * 0.5,
        0.5 + Math.random() * 2.5,
        (Math.random() - 0.5) * 3 + (v?.vz ?? 0) * 0.5,
        sz,
        0.008,
        sz,
        Math.random() < 0.5 ? 0xbfe3f2 : 0x8fb8cc,
        30 + Math.random() * 15,
      );
    }
  }

  private lostBumper(at: THREE.Vector3, v: VehicleState, zone: number): void {
    const sp = VEHICLE_SPECS[v.kind];
    const fx = -Math.sin(v.yaw),
      fz = -Math.cos(v.yaw);
    const dir = zone === 0 ? 1 : -1;
    // a long bar: box scaled (width, height, depth), yawed like the car via a random-ish start rotation
    this.debris.spawn(4, at.x, at.y - 0.2, at.z, fx * dir * 2.5 + v.vx * 0.6, 1.8, fz * dir * 2.5 + v.vz * 0.6, sp.wid + 0.04, 0.2, 0.16, 0x1c2026, 120);
  }

  private spray(x: number, y: number, z: number, n: number, sp: number, v?: VehicleState): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28;
      const k = 0.8 + Math.random() * (1 + sp * 0.18);
      const sz = 0.08 + Math.random() * 0.18;
      this.debris.spawn(
        2,
        x + Math.cos(a) * 0.6,
        y + Math.random() * 0.3,
        z + Math.sin(a) * 0.6,
        Math.cos(a) * k + (v?.vx ?? 0) * 0.3,
        1.2 + Math.random() * (1.5 + sp * 0.1),
        Math.sin(a) * k + (v?.vz ?? 0) * 0.3,
        sz,
        sz,
        sz,
        0xf2f6fc,
        0.8 + Math.random() * 0.6,
      );
    }
  }

  // ---------------------------------------------------------------- parked cars: wake decor props, alarms

  private woken = new Set<number>();
  private alarmT = new Map<number, number>();

  /**
   * Parked cars in the parking bays are static props (src/world/props.ts). Just before a moving car can reach
   * one, ask the sim to turn it into a real parked vehicle (unentered, keys in it as always) so the OBB
   * collision can shove, spin and dent it; it then stays where it was knocked to.
   */
  private wakeProps(s: SimState): void {
    const d = driveOf(s);
    const movers: VehicleState[] = [];
    const cur = s.player.mode === "drive" ? currentVehicle(s) : null;
    if (cur && Math.abs(cur.speed) > 0.5) movers.push(cur);
    for (const q of d.vehicles) if (q.loose && q !== cur) movers.push(q);
    if (!movers.length) return;
    const list = propsRegistry.current?.takeables() ?? [];
    const taken = new Set(d.taken);
    for (const m of movers) {
      const reach = Math.hypot(m.vx, m.vz) * 0.6 + 8;
      for (const it of list) {
        if (it.kind !== "car" && it.kind !== "van" && it.kind !== "pickup" && it.kind !== "snowmobile") continue; // (vehicles) + parked pickups
        if (Math.abs(it.x - m.x) > reach || Math.abs(it.z - m.z) > reach) continue;
        if (taken.has(it.id) || this.woken.has(it.id)) continue;
        this.woken.add(it.id);
        this.d.drive.queueDrive({ a: "wakeProp", propId: it.id, kind: it.kind, x: it.x, z: it.z, yaw: it.yaw + Math.PI, color: it.color });
      }
    }
  }

  /** A knocked parked car's alarm: a horn pulse every ~0.6 s (the tail lights blink in DriveSystem). */
  private alarms(s: SimState): void {
    const p = s.player;
    for (const q of driveOf(s).vehicles) {
      if (!q.alarm || q.alarm <= 0) {
        this.alarmT.delete(q.id);
        continue;
      }
      const last = this.alarmT.get(q.id) ?? -1;
      if (this.time - last < 0.62) continue;
      this.alarmT.set(q.id, this.time);
      if (Math.hypot(q.x - p.x, q.z - p.z) < 120) audio.play("horn", { x: q.x, y: q.y + 1, z: q.z }, { gain: 0.45, variant: 0 });
    }
  }

  // ---------------------------------------------------------------- traffic: two-way collisions

  private traffic(s: SimState, v: VehicleState): void {
    // oriented box vs oriented box (sim/carPhysics.ts), impulses with mass + inertia; moving or standing still
    const A = bodyOf(v, TA);
    for (const c of npcCars(this.d.npcs)) {
      const cdx = c.x - v.x,
        cdz = c.z - v.z;
      if (Math.abs(cdx) > 18 || Math.abs(cdz) > 18) continue;
      // groomers and the traffic poliisi van don't get knocked about (no wreck state); a missing speed = parked prop
      const solid = c.type === 5 || c.type === 6 || !Number.isFinite(c.v) || !!c.fixed; // (busfix) fixed: scripted (the tour bus)
      const w0 = c.wreck;
      const cfx = -Math.sin(c.yaw),
        cfz = -Math.cos(c.yaw);
      const B = TB;
      B.x = c.x;
      B.z = c.z;
      B.yaw = c.yaw;
      B.vx = w0 ? w0.vx : cfx * (Number.isFinite(c.v) ? c.v : 0);
      B.vz = w0 ? w0.vz : cfz * (Number.isFinite(c.v) ? c.v : 0);
      B.w = w0 ? w0.spin : 0;
      B.m = solid ? Infinity : (NPC_MASS[c.type] ?? 1500);
      B.len = NPC_LEN[c.type] ?? c.r * 2.6;
      B.wid = NPC_WID[c.type] ?? c.r * 1.15;
      const ct = obbContact(A, B);
      if (!ct) continue;
      const ax = A.vx,
        az = A.vz,
        bvx = B.vx,
        bvz = B.vz,
        bw = B.w;
      const imp = resolve(A, B, ct, 0.2, 0.35); // closing speed
      v.x = A.x;
      v.z = A.z;
      v.vx = A.vx;
      v.vz = A.vz;
      v.spinV = A.w;
      v.speed = v.vx * -Math.sin(v.yaw) + v.vz * -Math.cos(v.yaw);
      if (!solid) {
        c.x = B.x;
        c.z = B.z;
      }
      const bnx = ct.nx,
        bnz = ct.nz,
        cx = ct.cx,
        cz = ct.cz;
      const dv1 = Math.hypot(A.vx - ax, A.vz - az);
      if (imp < 0.8) continue;
      const kmh = imp * 3.6;
      const last = this.hitT.get(c);
      const fresh = last === undefined || this.time - last > 0.6;
      this.hitT.set(c, this.time);
      if (!solid) {
        // knocked: it slides + spins with what the impulse gave it (deltas onto an existing wreck)
        // (sled) a hard hit throws a snowmobile rider off; the empty sled waits to be towed (no riderless driving off)
        const sledThrow = c.type === 3 && kmh > 12 && !!c.look;
        crashNpcCar(
          this.d.npcs,
          c,
          w0 ? B.vx - bvx : B.vx,
          w0 ? B.vz - bvz : B.vz,
          w0 ? B.w - bw : B.w,
          (imp > 2 ? 14 : 4) + kmh * 0.35,
          kmh > 55 || (c.type === 3 && kmh > 30) || sledThrow,
          kmh / 90,
        );
        if (sledThrow) this.d.drive.throwSledRider(c);
      }
      if (imp < 1.2) continue;
      if (fresh && !solid) npcCarCrash(s, kmh); // before registerImpact: its toast wins the message slot
      registerImpact(s, v, Math.max(dv1, imp * 0.55), bnx, bnz, cx, cz);
      if (!solid && imp > 2) this.npcEffects(c, cx, cz, imp, bnx, bnz);
      if (fresh) {
        this.stats.npcHits++;
        if (kmh > 18) this.d.npcs.panic(c.x, c.z, 30, BYSTANDERS);
        if (!solid && DRIVER_OUT.has(c.type) && !this.drivers.some((q) => q.c === c)) {
          this.drivers.push({ c, t: 0, r: null, sayT: 0, honked: false, x: c.x, z: c.z, tx: v.x, tz: v.z, angry: Math.min(1, kmh / 50) });
          this.stats.drivers++;
        } else if (!solid && c.type === 2 && kmh > 8) {
          this.d.npcs.say("The bus driver puts the hazards on and calls the depot. Very slowly.", c.x, c.y + 3.4, c.z);
        }
      }
    }
  }

  /** Effects on the other car (paint + chips from it, its glass). */
  private npcEffects(c: NpcCar, x: number, z: number, sp: number, nx: number, nz: number): void {
    const y = (Number.isFinite(c.y) ? c.y : this.d.world.heightAt(x, z)) + 0.6;
    const col = c.color ? parseInt(c.color.getHexString(), 16) : 0x888888;
    const n = Math.min(16, Math.round(sp * 0.8));
    for (let i = 0; i < n; i++) {
      const k = 0.5 + Math.random() * sp * 0.2;
      const sz = 0.04 + Math.random() * 0.09;
      this.debris.spawn(
        0,
        x,
        y,
        z,
        -nx * k + (Math.random() - 0.5) * 2.5,
        1 + Math.random() * 2,
        -nz * k + (Math.random() - 0.5) * 2.5,
        sz,
        0.02,
        sz,
        Math.random() < 0.5 ? 0x1a1c20 : col,
        45,
      );
    }
    if (sp > 10) {
      for (let i = 0; i < 12; i++) {
        const sz = 0.02 + Math.random() * 0.05;
        this.debris.spawn(1, x, y + 0.3, z, (Math.random() - 0.5) * 3, 0.5 + Math.random() * 2, (Math.random() - 0.5) * 3, sz, 0.008, sz, 0xbfe3f2, 35);
      }
    }
  }

  private updateDrivers(s: SimState, dt: number): void {
    const p = s.player;
    const w = this.d.world;
    for (let i = this.drivers.length - 1; i >= 0; i--) {
      const q = this.drivers[i];
      const c = q.c;
      q.t += dt;
      const gone = !c.active || !c.wreck;
      if (!q.honked && q.t > 0.5 && c.active) {
        q.honked = true;
        if (q.angry > 0.15) audio.play("horn", { x: c.x, y: c.y + 1, z: c.z }, { gain: 0.7, variant: 0 });
      }
      const rx = Math.cos(c.yaw),
        rz = -Math.sin(c.yaw);
      const doorX = c.x - rx * 1.25,
        doorZ = c.z - rz * 1.25;
      // get out once the car has stopped
      if (!q.r && !gone && q.t > 1.6 && Math.hypot(c.wreck!.vx, c.wreck!.vz) < 0.3) {
        q.r = new Runner(pick(["#2a3f66", "#7a1820", "#3a4a3a", "#5a4632", "#222", "#4a5a70"]));
        this.group.add(q.r.root);
        q.x = doorX;
        q.z = doorZ;
        audio.play("door", { x: doorX, y: c.y + 1, z: doorZ }, { gain: 0.7 });
      }
      if (!q.r) {
        if (gone) this.drivers.splice(i, 1);
        continue;
      }
      // walk to the damage / the other car; back to the door before driving off
      const back = gone || (!c.wreck!.towed && c.wreck!.hold < 2.5);
      const talkTo = p.mode === "drive" || p.mode === "walk" || p.mode === "ski" ? [p.x, p.z] : [q.tx, q.tz];
      let gx: number, gz: number;
      if (back) {
        gx = doorX;
        gz = doorZ;
      } else {
        const dx = talkTo[0] - doorX,
          dz = talkTo[1] - doorZ,
          dl = Math.hypot(dx, dz) || 1;
        const reach = Math.min(dl - 2.6, 9); // walks a few metres towards you, not all the way
        gx = doorX + (dx / dl) * Math.max(0, reach);
        gz = doorZ + (dz / dl) * Math.max(0, reach);
      }
      const dx = gx - q.x,
        dz = gz - q.z,
        dl = Math.hypot(dx, dz);
      const walking = dl > 0.3;
      if (walking) {
        const sp = Math.min(dl, 1.5 * dt);
        q.x += (dx / dl) * sp;
        q.z += (dz / dl) * sp;
      }
      q.r.root.position.set(q.x, w.heightAt(q.x, q.z), q.z);
      const face = walking ? Math.atan2(-dx, -dz) : Math.atan2(-(talkTo[0] - q.x), -(talkTo[1] - q.z));
      q.r.root.rotation.y = face;
      q.sayT -= dt;
      const near = Math.hypot(p.x - q.x, p.z - q.z) < 45;
      const gesturing = !walking && !back && q.sayT > 2.2;
      q.r.pose(this.time * 7, walking ? 0.45 : 0, gesturing);
      if (!walking && !back && q.sayT <= 0 && near && q.t < 60) {
        q.sayT = 4.5 + Math.random() * 2;
        this.d.npcs.say(pick(DRIVER_LINES), q.x, w.heightAt(q.x, q.z) + 2.1, q.z);
      }
      if ((back && !walking) || !c.active) {
        if (!gone && back) audio.play("door", { x: q.x, y: c.y + 1, z: q.z }, { gain: 0.6 });
        q.r.root.removeFromParent();
        this.drivers.splice(i, 1);
      }
    }
  }

  // ---------------------------------------------------------------- other players' cars

  private remoteCars(s: SimState, v: VehicleState): void {
    const net = this.net;
    if (!net) return;
    const A = bodyOf(v, TA);
    for (const [id, rp] of net.remotes.map) {
      const car = rp.car;
      if (!rp.visible || !car) continue;
      const qs = VEHICLE_SPECS[car.kind] ?? VEHICLE_SPECS.car;
      if (Math.abs(car.x - v.x) > 14 || Math.abs(car.z - v.z) > 14) continue;
      const B = TB;
      B.x = car.x;
      B.z = car.z;
      B.yaw = car.yaw;
      B.vx = -Math.sin(car.yaw) * car.speed;
      B.vz = -Math.cos(car.yaw) * car.speed;
      B.w = 0;
      B.m = MASS[car.kind] ?? 1400;
      B.len = qs.len;
      B.wid = qs.wid;
      // they move themselves (on their client, which runs the same contact on its side): we only take our half
      const ct = obbContact(A, B);
      if (!ct) continue;
      const ax = A.vx,
        az = A.vz;
      const imp = resolve(A, B, ct, 0.2, 0.35);
      v.x = A.x;
      v.z = A.z;
      v.vx = A.vx;
      v.vz = A.vz;
      v.spinV = A.w;
      v.speed = v.vx * -Math.sin(v.yaw) + v.vz * -Math.cos(v.yaw);
      const bnx = ct.nx,
        bnz = ct.nz;
      const dv = Math.hypot(A.vx - ax, A.vz - az);
      if (imp < 1.2) continue;
      const last = this.remoteHitT.get(id);
      if (last !== undefined && this.time - last < 0.6) continue;
      this.remoteHitT.set(id, this.time);
      const d = driveOf(s);
      if (d.msgCd <= 0 && imp > 3) {
        d.msgCd = 6; // our line instead of the generic "into a wall" one
        toast(s, `You crashed into ${rp.nick}'s car. Exchanging insurance details is optional in this town.`, "bad");
      }
      registerImpact(s, v, Math.max(dv, imp * 0.5), bnx, bnz, ct.cx, ct.cz);
      this.stats.remoteHits++;
      if (imp > 6 && Math.random() < 0.5) this.d.npcs.say(pick(DRIVER_TO_REMOTE), car.x, car.y + 2, car.z);
    }
  }

  /** Remote players' car crashes we can infer from their states: sudden stops, damage going up. */
  private remoteJolts(): void {
    const net = this.net;
    if (!net) return;
    this.smokeT -= 1 / 60;
    for (const [id, rp] of net.remotes.map) {
      const c = rp.cur;
      const car = rp.car;
      if (!c || !car || !rp.visible) {
        this.remoteSeen.delete(id);
        continue;
      }
      const dmg = (c.flags & F.carDmgA ? 1 : 0) | (c.flags & F.carDmgB ? 2 : 0);
      let seen = this.remoteSeen.get(id);
      if (!seen) {
        this.remoteSeen.set(id, (seen = { dmg, speed: car.speed, t: this.time, roll: 0, tint: dmg, base: -1 }));
        continue;
      }
      const drop = seen.speed - car.speed;
      if (dmg > seen.dmg || (drop > 6 && this.time - seen.t < 0.4)) {
        const fx = -Math.sin(car.yaw),
          fz = -Math.cos(car.yaw);
        const sp = Math.max(drop, 6 + (dmg - seen.dmg) * 4);
        const x = car.x + fx * 2,
          z = car.z + fz * 2,
          y = car.y + 0.6;
        audio.play("crunch", { x, y, z }, { gain: Math.min(1.2, 0.5 + sp * 0.05), variant: sp > 13 ? 2 : 1 });
        for (let i = 0; i < Math.min(30, sp * 2); i++) this.sparks.spawn(x, y, z, (Math.random() - 0.5) * 8, Math.random() * 3, (Math.random() - 0.5) * 8);
        for (let i = 0; i < Math.min(20, sp); i++) {
          const s2 = 0.04 + Math.random() * 0.09;
          this.debris.spawn(0, x, y, z, (Math.random() - 0.5) * 5, 1 + Math.random() * 2, (Math.random() - 0.5) * 5, s2, 0.02, s2, 0x1a1c20, 40);
        }
        if (sp > 10) this.glass(new THREE.Vector3(x, y, z), undefined, 14);
        this.spray(x, y - 0.4, z, 16, sp);
        seen.speed = 0;
      }
      if (this.time - seen.t > 0.2) {
        seen.speed = car.speed;
        seen.t = this.time;
      }
      seen.dmg = dmg;
      // smoke from badly damaged remote cars
      if (dmg >= 2 && Math.random() < (dmg === 3 ? 0.25 : 0.08)) {
        const fx = -Math.sin(car.yaw),
          fz = -Math.cos(car.yaw);
        const sz = 0.25 + Math.random() * 0.25;
        this.debris.spawn(
          3,
          car.x + fx * 1.6,
          car.y + 1.1,
          car.z + fz * 1.6,
          (Math.random() - 0.5) * 0.5,
          0.8,
          (Math.random() - 0.5) * 0.5,
          sz,
          sz,
          sz,
          dmg === 3 ? 0x2a2b2e : 0x6a6d72,
          1.8,
        );
      }
    }
  }

  /** remotes.ts hook: tint by damage, roll the box prop over when they're flipped. */
  private styleRemote(id: number, prop: THREE.Group, flags: number, dt: number): void {
    const dmg = (flags & F.carDmgA ? 1 : 0) | (flags & F.carDmgB ? 2 : 0);
    const flip = (flags & F.carFlip) !== 0;
    const st = (prop.userData.crash ??= { roll: 0, base: -1, sink: 0, px: prop.position.x, pz: prop.position.z, off: 0 }) as {
      roll: number;
      base: number;
      sink: number;
      px: number;
      pz: number;
      off: number;
    };
    // sinking into deep snow, from the terrain under them (their sim isn't ours): off road / piste for a while
    const w = this.d.world;
    const x = prop.position.x,
      z = prop.position.z;
    const sp = dt > 0 ? Math.hypot(x - st.px, z - st.pz) / dt : 0;
    st.px = x;
    st.pz = z;
    const offRoad = !w.isOnRoad(x, z) && !w.pisteAt(x, z);
    st.off = offRoad ? Math.min(10, st.off + sp * dt) : 0;
    const small = (prop.children[0] as THREE.Mesh | undefined)?.scale.x ?? 2; // body width: sleds are narrow
    const max = small < 1.3 ? 0.08 : 0.38;
    const tgt = Math.max(0, Math.min(1, (st.off - 3) / 7)) * max * (sp < 1.5 ? 1 : 0.55);
    st.sink += (tgt - st.sink) * (1 - Math.exp(-(tgt > st.sink ? 1.6 : 0.8) * dt));
    prop.position.y -= st.sink;
    const body = prop.children[0] as THREE.Mesh | undefined;
    const mat = body?.material as THREE.MeshLambertMaterial | undefined;
    if (mat?.color) {
      if (st.base < 0) st.base = mat.color.getHex();
      mat.color.setHex(st.base).lerp(COL.setHex(0x2c2d30), dmg * 0.14);
    }
    // tumble over to the roof, roll back when they're upright again
    const target = flip ? Math.PI : 0;
    st.roll += Math.max(-dt * 5, Math.min(dt * 5, target - st.roll));
    if (st.roll > 0.001) {
      prop.rotation.z = st.roll;
      prop.position.y += Math.sin(st.roll / 2) * 1.6;
    }
    void id;
  }

  /** Friends standing next to our flipped vehicle help push it back. */
  private pushHelpers(s: SimState): void {
    const d = driveOf(s);
    const net = this.net;
    let n = 0;
    const p = s.player;
    if (net && (p.mode === "walk" || p.mode === "ski")) {
      let v: VehicleState | null = null;
      for (const q of d.vehicles) if (q.flip?.rest && Math.hypot(q.x - p.x, q.z - p.z) < 6) v = q;
      if (v)
        for (const rp of net.remotes.map.values()) {
          const c = rp.cur;
          if (!rp.visible || !c || c.interior || (c.mode !== "walk" && c.mode !== "ski")) continue;
          if (Math.hypot(c.x - v.x, c.z - v.z) < 4.5) n++;
        }
    }
    d.pushHelpers = n;
  }
}

// ---------------------------------------------------------------- model damage (own vehicles)

interface Base {
  p: THREE.Vector3;
  r: THREE.Euler;
  s: THREE.Vector3;
  /** front / rear / long / bumper-front / bumper-rear / other */
  zone: "f" | "r" | "long" | "bf" | "br" | "-";
}
interface Look {
  base: Map<THREE.Object3D, Base>;
  L: number;
  W: number;
  H: number;
  top: number;
  bonnet: THREE.Mesh[];
  crack: THREE.Mesh | null;
  airbag: THREE.Mesh | null;
  airbagT: number;
  paint: THREE.MeshLambertMaterial;
  /** displayed rollover angles (ease back to 0 when it's on its wheels again) */
  roll: number;
  pitch: number;
}

const H_OF: Record<string, number> = { car: 1.5, taxi: 1.5, van: 2.3, police: 2.3, pickup: 1.75, snowmobile: 1.1, kicksled: 1.0, snowcat: 3.2 };
let crackMat: THREE.MeshBasicMaterial | null = null;
function crackMaterial(): THREE.MeshBasicMaterial {
  if (crackMat) return crackMat;
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.strokeStyle = "rgba(235,245,255,0.85)";
  g.lineCap = "round";
  // impact star + spider web
  const cx = 90,
    cy = 120;
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + Math.random() * 0.3;
    let x = cx,
      y = cy;
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(x, y);
    const n = 5 + Math.floor(Math.random() * 5);
    for (let k = 0; k < n; k++) {
      x += Math.cos(a + (Math.random() - 0.5) * 0.5) * (14 + Math.random() * 22);
      y += Math.sin(a + (Math.random() - 0.5) * 0.5) * (14 + Math.random() * 22);
      g.lineTo(x, y);
    }
    g.stroke();
  }
  g.lineWidth = 1;
  for (let rr = 18; rr < 120; rr += 18 + Math.random() * 14) {
    g.beginPath();
    for (let i = 0; i <= 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      const q = rr * (0.85 + Math.random() * 0.3);
      if (i === 0) g.moveTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q);
      else g.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q);
    }
    g.stroke();
  }
  g.fillStyle = "rgba(240,248,255,0.5)";
  g.beginPath();
  g.arc(cx, cy, 7, 0, Math.PI * 2);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  crackMat = new THREE.MeshBasicMaterial({
    map: t,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  return crackMat;
}
const AIRBAG_MAT = new THREE.MeshLambertMaterial({ color: 0xf4f4f0 });
const AIRBAG_GEO = new THREE.SphereGeometry(1, 12, 8);
const BOX_GEO = new THREE.BoxGeometry(1, 1, 1);

function lookOf(m: VehicleModel, v: VehicleState): Look {
  const ud = m.root.userData as { crash?: Look };
  if (ud.crash) return ud.crash;
  const sp = VEHICLE_SPECS[v.kind];
  const L = sp.len,
    W = sp.wid;
  const base = new Map<THREE.Object3D, Base>();
  let top = 0.9;
  for (const o of m.body.children) {
    if (!(o instanceof THREE.Mesh) || o.userData.base instanceof THREE.Vector3) continue; // snow parts: setModelSnow scales them
    o.geometry.computeBoundingBox();
    const bb = o.geometry.boundingBox!;
    const dx = (bb.max.x - bb.min.x) * o.scale.x,
      dy = (bb.max.y - bb.min.y) * o.scale.y,
      dz = (bb.max.z - bb.min.z) * o.scale.z;
    let zone: Base["zone"] = "-";
    if (dz > L * 0.75 && o.material === m.paint) {
      zone = "long";
      top = Math.max(top, o.position.y + dy / 2);
    } else if (dz < 0.2 && dy < 0.25 && dx > W * 0.95 && Math.abs(o.position.z) > L / 2 - 0.2) zone = o.position.z < 0 ? "bf" : "br";
    else if (o.position.z < -L / 2 + 0.75) zone = "f";
    else if (o.position.z > L / 2 - 0.75) zone = "r";
    else if (dz > L * 0.75) zone = "long";
    base.set(o, { p: o.position.clone(), r: o.rotation.clone(), s: o.scale.clone(), zone });
  }
  const look: Look = { base, L, W, H: H_OF[v.kind] ?? 1.5, top, bonnet: [], crack: null, airbag: null, airbagT: 0, paint: m.paint, roll: 0, pitch: 0 };
  ud.crash = look;
  return look;
}

const carLike = (k: string) => k !== "snowmobile" && k !== "kicksled" && k !== "snowcat";

/**
 * Called by DriveSystem.update for each own vehicle after place(): dents, bumpers, bonnet, glass, airbag,
 * rollover pose (body roll / pitch about its middle) and flight height. `y` = render height (interpolated).
 */
export function applyDamageLook(m: VehicleModel, v: VehicleState, y: number, dt: number): void {
  const dent = v.dent;
  const flip = v.flip;
  const anyDamage = !!dent || !!v.bumper || v.airbag || v.cracked;
  if (!anyDamage && !flip && !v.air && !m.root.userData.crash) return;
  const lk = lookOf(m, v);
  const cf = dent?.[0] ?? 0,
    cr = dent?.[1] ?? 0,
    cl = dent?.[2] ?? 0,
    cri = dent?.[3] ?? 0;
  const bf = v.bumper?.[0] ?? 0,
    br = v.bumper?.[1] ?? 0;
  const car = carLike(v.kind);
  for (const [o, b] of lk.base) {
    o.position.copy(b.p);
    o.rotation.copy(b.r);
    o.scale.copy(b.s);
    switch (b.zone) {
      case "long":
        // shorter where crushed, a little narrower / shifted where hit from the side
        o.scale.z = b.s.z * (1 - (cf + cr) * 0.085);
        o.position.z = b.p.z + (cf - cr) * lk.L * 0.0425;
        o.scale.x = b.s.x * (1 - (cl + cri) * 0.05);
        o.position.x = b.p.x + (cl - cri) * 0.045;
        break;
      case "f":
        o.position.z = b.p.z + cf * 0.4;
        o.position.y = b.p.y - cf * 0.05;
        o.rotation.x = b.r.x + cf * 0.12;
        o.rotation.y = b.r.y + (cl - cri) * cf * 0.3;
        break;
      case "r":
        o.position.z = b.p.z - cr * 0.35;
        o.position.y = b.p.y - cr * 0.04;
        o.rotation.x = b.r.x - cr * 0.1;
        break;
      case "bf":
      case "br": {
        const c = b.zone === "bf" ? cf : cr;
        const st = b.zone === "bf" ? bf : br;
        const sg = b.zone === "bf" ? 1 : -1;
        o.position.z = b.p.z + sg * c * (b.zone === "bf" ? 0.4 : 0.35);
        o.visible = st < 2;
        if (st === 1) {
          // hanging off one side, the other end in the snow
          o.rotation.z = b.r.z + 0.32 * (v.id % 2 ? 1 : -1);
          o.position.y = b.p.y - 0.13;
          o.position.x = b.p.x + 0.08 * (v.id % 2 ? 1 : -1);
          o.rotation.y = b.r.y + 0.12 * sg;
        }
        break;
      }
    }
  }
  // buckled bonnet: two thin plates folding up into a ridge
  if (car && cf > 0.12) {
    if (!lk.bonnet.length) {
      for (let i = 0; i < 2; i++) {
        const pl = new THREE.Mesh(BOX_GEO, lk.paint);
        m.body.add(pl);
        lk.bonnet.push(pl);
      }
    }
    const a = 0.12 + cf * 0.55;
    const len = 0.42;
    const z0 = -lk.L / 2 + 0.55 + cf * 0.4;
    const wdt = lk.W - 0.3;
    for (let i = 0; i < 2; i++) {
      const pl = lk.bonnet[i];
      const sg = i === 0 ? -1 : 1;
      pl.visible = true;
      pl.scale.set(wdt, 0.03, len);
      pl.rotation.set(sg < 0 ? -a : a, 0, 0);
      pl.position.set(0, lk.top + Math.sin(a) * len * 0.5, z0 + sg * Math.cos(a) * len * 0.5);
    }
  } else for (const pl of lk.bonnet) pl.visible = false;
  // cracked windscreen
  if (v.cracked && m.screenSnow) {
    if (!lk.crack) {
      const sn = m.screenSnow;
      lk.crack = new THREE.Mesh(sn.geometry, crackMaterial());
      lk.crack.position.copy(sn.position);
      lk.crack.rotation.copy(sn.rotation);
      lk.crack.renderOrder = 3;
      m.body.add(lk.crack);
    }
    lk.crack.visible = true;
    lk.crack.scale.set(1, 1.05, 1.05);
  } else if (lk.crack) lk.crack.visible = false;
  // airbag: pops out, then sags
  if (v.airbag && m.screenSnow && car) {
    if (!lk.airbag) {
      lk.airbag = new THREE.Mesh(AIRBAG_GEO, AIRBAG_MAT);
      m.body.add(lk.airbag);
      lk.airbagT = 0;
    }
    lk.airbagT += dt;
    const sn = m.screenSnow;
    const k = Math.min(1, lk.airbagT / 0.06);
    const sag = lk.airbagT > 3 ? Math.min(1, (lk.airbagT - 3) / 2) : 0;
    const r = 0.26 * k * (1 - sag * 0.45);
    lk.airbag.visible = true;
    lk.airbag.scale.set(r * 1.25, r * (1 - sag * 0.3), r);
    lk.airbag.position.set(-0.38, sn.position.y - 0.05 - sag * 0.12, sn.position.z + 0.22);
  } else if (lk.airbag) {
    lk.airbag.visible = false;
    lk.airbagT = 0;
  }
  // rollover / flight: rotate the body about its middle, keep the lowest side on the ground.
  // Back on its wheels (pushed / towed / landed): ease back to level instead of snapping.
  if (flip) {
    lk.roll = flip.roll;
    lk.pitch = flip.pitch;
  } else if (lk.roll !== 0 || lk.pitch !== 0) {
    lk.roll = Math.atan2(Math.sin(lk.roll), Math.cos(lk.roll));
    lk.pitch = Math.atan2(Math.sin(lk.pitch), Math.cos(lk.pitch));
    const k = Math.exp(-5 * dt);
    lk.roll *= k;
    lk.pitch *= k;
    if (Math.abs(lk.roll) + Math.abs(lk.pitch) < 0.005) lk.roll = lk.pitch = 0;
  }
  if (lk.roll !== 0 || lk.pitch !== 0) {
    m.body.rotation.set(lk.pitch, 0, lk.roll);
    const cR = Math.abs(Math.cos(lk.roll)),
      sR = Math.abs(Math.sin(lk.roll));
    const cP = Math.abs(Math.cos(lk.pitch)),
      sP = Math.abs(Math.sin(lk.pitch));
    const h = (lk.H / 2) * cR * cP + (lk.W / 2) * sR + (lk.L / 2) * sP * cR * 0.9;
    V.set(0, lk.H / 2, 0).applyEuler(m.body.rotation);
    m.body.position.set(-V.x, h - V.y, -V.z);
    if (m.beam) m.beam.visible = false;
    // wheels freewheel in the air
    if (flip && (flip.rest || v.air))
      for (const wh of m.wheels) {
        const spin = wh.getObjectByName("spin");
        if (spin) spin.rotation.x -= dt * (flip.rest ? 0.6 : 8);
      }
  } else if (m.body.rotation.x !== 0 || m.body.rotation.z !== 0 || m.body.position.y !== 0) {
    m.body.rotation.set(0, 0, 0);
    m.body.position.set(0, 0, 0);
  }
  if (v.air || (flip && !flip.rest)) m.root.position.y = Math.max(m.root.position.y, y);
}
