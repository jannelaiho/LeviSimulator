/**
 * Reindeer (poro): small herds grazing near roads and the forest edge. Now and then one wanders onto
 * a road near the player and just stands there, blocking traffic, as reindeer do.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { World } from "../types";
import { seatedPose } from "./anim";
import { lodFor, spawnHidden, unseenR, type Body, type Ctx } from "./common";
import { makeLook } from "./look";
import { newPose, type Look } from "./rig";
import { Vehicles, type TrafficCar } from "./vehicles";
import { gaitW, sampleDeerLeg, strideHz } from "./deerGait";
import { carProfile, COM_H, DeerBody, type CarProxy } from "./deerTumble";
import type { FightState } from "./common";
import { RoadNet } from "./roads";
import { angDiff, clamp, Rng } from "./rng";
import { animalMove, NAV } from "./animalNav";
import { OUT as WALL, wallsOf } from "./walls";

const MAX_DEER = 36;
const GAIT_WEIGHTS: [number, number, number] = [0, 0, 0];
const LEG_SWING = { a: 0, l: 0 };
const TAU = Math.PI * 2;
const HERDS = 4;
const HERDER = 4;
const VILLAGE = { x: -1450, z: -1800, r: 380 };

function prep(g: THREE.BufferGeometry, c: THREE.ColorRepresentation): THREE.BufferGeometry {
  for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
  const col = new THREE.Color(c);
  const n = g.getAttribute("position").count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([col.r, col.g, col.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return g.index ? g.toNonIndexed() : g;
}
function merge(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const m = mergeGeometries(gs, false);
  if (!m) throw new Error("reindeer merge failed");
  return m;
}

// A single coat follows the chest, belly, withers and rump without intersecting body shells.
function bodyGeo(): THREE.BufferGeometry {
  const rings = [
    [-0.76, 1.03, 0.012, 0.02],
    [-0.67, 1.01, 0.15, 0.22],
    [-0.48, 1.01, 0.275, 0.315],
    [-0.23, 1.0, 0.293, 0.308],
    [0.09, 0.992, 0.278, 0.274],
    [0.37, 1.0, 0.29, 0.285],
    [0.6, 1.025, 0.25, 0.255],
    [0.73, 1.045, 0.135, 0.175],
    [0.78, 1.05, 0.008, 0.012],
  ];
  const around = 14;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const flank = new THREE.Color("#867567"),
    ridge = new THREE.Color("#58493f");
  const cream = new THREE.Color("#cfc2b0"),
    color = new THREE.Color();
  for (let i = 0; i < rings.length; i++) {
    const [z, y, w, h] = rings[i];
    for (let j = 0; j < around; j++) {
      const a = (j * Math.PI * 2) / around;
      const up = Math.sin(a);
      positions.push(Math.cos(a) * w, y + up * h, z);
      const rump = THREE.MathUtils.smoothstep(z, 0.38, 0.76) * (1 - THREE.MathUtils.smoothstep(up, 0.05, 0.73));
      const belly = 1 - THREE.MathUtils.smoothstep(up, -0.9, -0.25);
      color
        .copy(flank)
        .lerp(ridge, THREE.MathUtils.smoothstep(up, -0.05, 0.95))
        .lerp(cream, Math.max(rump * 0.87, belly * 0.67));
      color.multiplyScalar(0.96 + 0.07 * Math.sin(i * 11.6 + j * 3.2));
      colors.push(color.r, color.g, color.b);
      if (i < rings.length - 1) {
        const next = i * around + ((j + 1) % around);
        const here = i * around + j;
        indices.push(here, next, next + around, here, next + around, here + around);
      }
    }
  }
  const coat = new THREE.BufferGeometry();
  coat.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  coat.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  coat.setIndex(indices);
  coat.computeVertexNormals();
  const tail = prep(new THREE.ConeGeometry(0.058, 0.17, 7), "#cfc2b0")
    .rotateX(-2.2)
    .translate(0, 1.09, 0.765);
  return merge([coat.toNonIndexed(), tail]);
}
function headGeo(): THREE.BufferGeometry {
  const MANE = 0xcbbcad,
    HEAD = 0x7d695b,
    NOSE = 0x2a221d,
    ANT = 0xb19b7c;
  const neck = prep(new THREE.CylinderGeometry(0.132, 0.205, 0.6, 10), MANE)
    .rotateX(-0.75)
    .translate(0, 0.2, -0.22);
  const mane = prep(new THREE.SphereGeometry(0.19, 9, 7), MANE)
    .scale(0.97, 1.44, 1)
    .translate(0, -0.02, -0.18);
  const head = prep(new THREE.CapsuleGeometry(0.1, 0.26, 3, 8), HEAD)
    .rotateX(Math.PI / 2 + 0.35)
    .translate(0, 0.42, -0.55);
  const nose = prep(new THREE.SphereGeometry(0.07, 7, 5), 0x6a5a4c)
    .scale(0.95, 0.8, 1.15)
    .translate(0, 0.335, -0.7);
  const pad = prep(new THREE.SphereGeometry(0.03, 6, 4), NOSE)
    .scale(1.3, 0.8, 0.7)
    .translate(0, 0.33, -0.775);
  const earL = prep(new THREE.SphereGeometry(1, 7, 5), HEAD)
    .scale(0.042, 0.087, 0.032)
    .rotateZ(1.15)
    .translate(-0.12, 0.52, -0.45);
  const earR = prep(new THREE.SphereGeometry(1, 7, 5), HEAD)
    .scale(0.042, 0.087, 0.032)
    .rotateZ(-1.15)
    .translate(0.12, 0.52, -0.45);
  const parts = [neck, mane, head, nose, pad, earL, earR];
  for (const s of [-1, 1]) {
    const eye = prep(new THREE.SphereGeometry(1, 7, 5), "#191614")
      .scale(0.015, 0.021, 0.028)
      .translate(s * 0.09, 0.458, -0.598);
    const glint = prep(new THREE.SphereGeometry(0.007, 5, 4), "#a99c8b").translate(s * 0.103, 0.465, -0.605);
    const ear = prep(new THREE.SphereGeometry(1, 6, 4), "#4c3c34")
      .scale(0.021, 0.061, 0.015)
      .rotateZ(-s * 1.15)
      .translate(s * 0.138, 0.528, -0.473);
    parts.push(eye, glint, ear);
    const beam = (len: number, rx: number, rz: number, x: number, y: number, z: number, r = 0.022) =>
      prep(new THREE.CylinderGeometry(r * 0.7, r, len, 5), ANT)
        .translate(0, len / 2, 0)
        .rotateX(rx)
        .rotateZ(rz)
        .translate(x, y, z);
    parts.push(beam(0.45, 0.5, s * -0.5, s * 0.07, 0.5, -0.45));
    parts.push(beam(0.4, -0.3, s * -0.25, s * 0.26, 0.86, -0.25, 0.018));
    parts.push(beam(0.25, -1.0, s * -0.1, s * 0.18, 0.72, -0.35, 0.014));
    parts.push(beam(0.22, 0.4, s * -1.0, s * 0.3, 1.1, -0.38, 0.012));
    parts.push(beam(0.2, -0.6, s * 0.3, s * 0.34, 1.12, -0.36, 0.012));
    parts.push(beam(0.16, -0.75, s * -0.68, s * 0.085, 0.59, -0.475, 0.013));
  }
  return merge(parts);
}
function legGeo(): THREE.BufferGeometry {
  const leg = prep(new THREE.CylinderGeometry(0.06, 0.04, 0.78, 6), 0x5a4a3c).translate(0, -0.39, 0);
  const stocking = prep(new THREE.CylinderGeometry(0.042, 0.046, 0.18, 6).translate(0, -0.67, 0), "#65574b");
  const hoofL = prep(new THREE.BoxGeometry(0.052, 0.063, 0.105).translate(-0.027, -0.786, -0.022), "#413b37");
  const hoofR = hoofL.clone().translate(0.054, 0, 0);
  return merge([leg, stocking, hoofL, hoofR]);
}

interface Deer extends Body {
  active: boolean;
  herd: number;
  yaw: number;
  v: number;
  phase: number;
  graze: number;
  t: number;
  walking: boolean;
  tint: THREE.Color;
  blocker: boolean;
  bx: number;
  bz: number;
  blockT: number;
  scale: number;
  crash: DeerCrash | null;
  dead?: boolean;
  ridden?: boolean;
  /** seconds left bolting away from the player (a failed mount) */
  spookT?: number;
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
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

const TINTS = [
  new THREE.Color(1, 1, 1),
  new THREE.Color(0.85, 0.85, 0.85),
  new THREE.Color(1.15, 1.1, 1.05),
  new THREE.Color(0.7, 0.68, 0.66),
  new THREE.Color(1.5, 1.5, 1.5),
];
const M = new THREE.Matrix4();
const Mh = new THREE.Matrix4();
const T = new THREE.Matrix4();
const E = new THREE.Euler();
const Q = new THREE.Quaternion();
const P = new THREE.Vector3();
const S = new THREE.Vector3();
const V = new THREE.Vector3();
const Y = new THREE.Vector3();
const Mb = new THREE.Matrix4();

export class Reindeer {
  readonly group = new THREE.Group();
  private deer: Deer[] = [];
  private body: THREE.InstancedMesh;
  private head: THREE.InstancedMesh;
  private legs: THREE.InstancedMesh;
  private rng: Rng;
  private net: RoadNet;
  private segs: number[] = [];
  private herdX: number[] = [];
  private herdZ: number[] = [];
  private blockCooldown = 20;

  constructor(
    private world: World,
    seed: number,
  ) {
    this.rng = new Rng(seed);
    this.group.name = "reindeer";
    this.net = new RoadNet(world.features.roads, ["main", "street", "track", "service"]);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const mk = (g: THREE.BufferGeometry, n: number) => {
      const im = new THREE.InstancedMesh(g, mat, n);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
      im.frustumCulled = false;
      im.count = 0;
      this.group.add(im);
      return im;
    };
    this.body = mk(bodyGeo(), MAX_DEER);
    this.head = mk(headGeo(), MAX_DEER);
    this.legs = mk(legGeo(), MAX_DEER * 4);
    for (let i = 0; i < MAX_DEER; i++)
      this.deer.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        r: 0.8,
        h: 2.0,
        role: "reindeer",
        herd: 0,
        yaw: 0,
        v: 0,
        phase: 0,
        graze: 0,
        t: 0,
        walking: false,
        tint: TINTS[0],
        blocker: false,
        bx: 0,
        bz: 0,
        blockT: 0,
        scale: 1,
        kind: "deer",
        fight: null,
        friends: null,
        crash: null,
      });
  }

  get activeCount(): number {
    return this.deer.filter((d) => d.active).length;
  }

  vehicles: Vehicles | null = null;
  onPuff: ((x: number, z: number, amount: number, dx: number, dz: number) => void) | null = null;
  onSound: ((name: string, x: number, y: number, z: number, gain: number, pitch: number) => void) | null = null;
  onSay: ((text: string, x: number, y: number, z: number) => void) | null = null;
  readonly crashStats = { hits: 0, tumbles: 0, traffic: 0, last: null as null | { phase: string; x: number; y: number; z: number; up: number; v: number } };
  private herder: { active: boolean; x: number; y: number; z: number; yaw: number; ang: number; cx: number; cz: number; look: Look; color: THREE.Color } = {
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
      if (Math.hypot(x - c.px, z - c.pz) > 480 || this.world.pisteAt(x, z)) continue;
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
      d.yaw = r.next() * 6.28;
      d.v = 0;
      d.t = r.range(1, 6);
      d.walking = false;
      d.graze = r.next();
      d.phase = r.next() * 6;
      d.tint = r.pick(TINTS);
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
      const dp = Math.hypot(x0 - c.px, z0 - c.pz);
      if (dp < 140 || dp > 420) continue;
      if (Math.hypot(x0 - VILLAGE.x, z0 - VILLAGE.z) < VILLAGE.r) continue;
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

  update(c: Ctx): void {
    const dt = c.dt;
    const herds = new Set<number>();
    for (const d of this.deer) {
      if (!d.active) continue;
      if (Math.hypot(d.x - c.px, d.z - c.pz) > 560) {
        d.active = false;
        d.fight = null;
        d.crash = null;
      } else herds.add(d.herd);
    }
    const H = this.herder;
    if (H.active) {
      if (Math.hypot(H.x - c.px, H.z - c.pz) > 600) {
        H.active = false;
        for (const d of this.deer) if (d.herd === HERDER) d.active = false;
      } else {
        H.ang += dt * 0.025;
        const tx = H.cx + Math.cos(H.ang) * 40,
          tz = H.cz + Math.sin(H.ang) * 40;
        const mx = tx - H.x,
          mz = tz - H.z;
        if (Math.hypot(mx, mz) > 0.01) H.yaw += angDiff(H.yaw, Math.atan2(-mx, -mz)) * Math.min(1, dt * 2);
        H.x += mx * Math.min(1, dt * 0.8);
        H.z += mz * Math.min(1, dt * 0.8);
        H.y = this.world.heightAt(H.x, H.z);
        this.herdX[HERDER] = H.x + Math.sin(H.yaw) * 9;
        this.herdZ[HERDER] = H.z + Math.cos(H.yaw) * 9;
      }
    } else if (Math.hypot(c.px - VILLAGE.x, c.pz - VILLAGE.z) < 1000) this.spawnHerder(c);
    if (herds.size < HERDS + (H.active ? 1 : 0)) {
      for (let h = 0; h < HERDS; h++)
        if (!herds.has(h)) {
          this.spawnHerd(c, h);
          break;
        }
    }
    this.blockCooldown -= dt;
    if (this.blockCooldown <= 0) {
      this.blockCooldown = this.rng.range(50, 110);
      const segs = this.net.segmentsNear(c.px, c.pz, 200, this.segs);
      const mains = segs.filter((s) => {
        const k = this.net.roads[this.net.segR[s]].kind;
        const d = Math.hypot(this.net.segX[s] - c.px, this.net.segZ[s] - c.pz);
        return (k === "main" || k === "street") && d > 40;
      });
      const d = this.deer.find((q) => q.active && !q.blocker && Math.hypot(q.x - c.px, q.z - c.pz) < 450) ?? null;
      if (mains.length && d) {
        const s = mains[this.rng.int(mains.length)];
        d.blocker = true;
        d.bx = this.net.segX[s];
        d.bz = this.net.segZ[s];
        d.blockT = this.rng.range(45, 80);
        if (Math.hypot(d.x - d.bx, d.z - d.bz) > 60) {
          const nx = d.bx + this.rng.range(-25, 25),
            nz = d.bz + this.rng.range(-25, 25);
          if (unseenR(c, d.x, d.y, d.z, 500, 1) && spawnHidden(c, nx, this.world.heightAt(nx, nz), nz, 500, 40, 1)) {
            d.x = nx;
            d.z = nz;
          } else if (Math.hypot(d.x - d.bx, d.z - d.bz) > 150) d.blocker = false;
        }
      }
    }
    for (const d of this.deer) {
      if (!d.active) continue;
      if (d.crash) {
        this.stepCrash(d, c);
        c.bodies.push(d);
        c.obstacles.push(d.x, d.z);
        continue;
      }
      const tc = this.vehicles?.trafficAt(d.x, d.z, d.r * d.scale) ?? null;
      if (tc && !d.fight) {
        this.trafficHit(d, tc);
        if (d.crash) {
          c.bodies.push(d);
          c.obstacles.push(d.x, d.z);
          continue;
        }
      }
      if (!d.blocker) c.obstacles.push(d.x, d.z);
      if (d.fight) {
        d.v = 6;
        d.walking = true;
        d.phase += 6 * dt * 4.2;
        d.graze += ((d.fight.mode === "charge" ? 0.55 : 0) - d.graze) * Math.min(1, dt * 4);
        c.bodies.push(d);
        continue;
      }
      d.t -= dt;
      let tx = this.herdX[d.herd],
        tz = this.herdZ[d.herd];
      if (d.blocker) {
        tx = d.bx;
        tz = d.bz;
        const dist = Math.hypot(tx - d.x, tz - d.z);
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
          d.yaw += angDiff(d.yaw, Math.atan2(-(tx - d.x), -(tz - d.z))) * Math.min(1, dt * 2);
        }
        if (d.walking) d.v = 1.1;
        c.obstacles.push(d.x, d.z);
      } else if (d.t <= 0) {
        d.t = this.rng.range(3, 10);
        d.walking = this.rng.chance(0.4);
        const far = Math.hypot(tx - d.x, tz - d.z) > 10;
        if (far) {
          d.walking = true;
          d.yaw = Math.atan2(-(tx - d.x), -(tz - d.z)) + this.rng.range(-0.5, 0.5);
        } else if (d.walking) d.yaw += this.rng.range(-1.5, 1.5);
        d.v = d.walking ? this.rng.range(0.5, 0.9) : 0;
      }
      const pd = Math.hypot(d.x - c.px, d.z - c.pz);
      if (d.spookT && d.spookT > 0) {
        d.spookT -= dt;
        d.walking = true;
        d.blocker = false;
        d.v = d.spookT > 1.5 ? 6.5 : 3;
        d.yaw += angDiff(d.yaw, Math.atan2(d.x - c.px, d.z - c.pz)) * Math.min(1, dt * 3);
        d.t = 2;
      } else if (pd < (d.herd === HERDER ? 2.2 : 5) && !d.blocker) {
        d.walking = true;
        d.v = 2.2;
        d.yaw += angDiff(d.yaw, Math.atan2(d.x - c.px, d.z - c.pz)) * Math.min(1, dt * 4);
        d.t = 2;
      }
      if (!d.walking) d.v = Math.max(0, d.v - dt);
      if (d.v > 0.01 && animalMove(this.world, d, -Math.sin(d.yaw) * d.v * dt, -Math.cos(d.yaw) * d.v * dt, 0.5 * d.scale, null, dt)) {
        const s = Math.sin(d.yaw) * NAV.nz - Math.cos(d.yaw) * NAV.nx >= 0 ? 1 : -1;
        d.yaw += angDiff(d.yaw, Math.atan2(NAV.nz * s, -NAV.nx * s)) * Math.min(1, dt * 3);
      }
      if (wallsOf(this.world).pushOut(d.x, d.z, 0.7 * d.scale)) {
        d.x = WALL.x;
        d.z = WALL.z;
        const s = Math.sin(d.yaw) * WALL.nz - Math.cos(d.yaw) * WALL.nx >= 0 ? 1 : -1;
        d.yaw += angDiff(d.yaw, Math.atan2(WALL.nz * s, -WALL.nx * s)) * Math.min(1, dt * 3);
        if (!d.blocker && wallsOf(this.world).pushOut(this.herdX[d.herd], this.herdZ[d.herd], 3)) {
          this.herdX[d.herd] = WALL.x;
          this.herdZ[d.herd] = WALL.z;
        }
      }
      d.y = this.world.heightAt(d.x, d.z);
      d.phase += strideHz(d.v) * TAU * dt;
      d.graze += ((d.walking ? 0 : 1) - d.graze) * Math.min(1, dt * 1.2);
      c.bodies.push(d);
    }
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
      cr.dur = 0.5 + Math.hypot(cr.vx, cr.vz) * 0.12;
      cr.peak = Math.max(cr.peak, h.rel);
      res.vx = cr.vx;
      res.vz = cr.vz;
    }
    d.crash = cr;
    d.fight = downFight();
    d.walking = true;
    d.blocker = false;
    this.onPuff?.(d.x, d.z, Math.min(1.4, 0.4 + h.rel / 12), h.ux * h.rel * 0.3, h.uz * h.rel * 0.3);
    return res;
  }

  /**
   * Shot dead (src/player/hunting.ts via src/npc/index.ts deerKill): knocked off its feet if it is still up,
   * then it never gets up again. (fx, fz) = the shot's direction. False if b isn't one of ours / already dead.
   */
  kill(b: object, fx: number, fz: number, time = 0): boolean {
    const d = b as Deer;
    if (!this.deer.includes(d) || !d.active || d.dead) return false;
    const l = Math.hypot(fx, fz) || 1;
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
      tint: Math.max(0, TINTS.indexOf(d.tint)),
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

  /** Back into the herd where the ride ended; spook > 0 = it bolts for that many seconds. */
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
    d.yaw = yaw;
    d.v = Math.max(0, v);
    d.walking = d.v > 0.2;
    d.t = 3;
    d.crash = null;
    d.fight = null;
    d.spookT = spook;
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
    d.tint = TINTS[Math.max(0, Math.min(TINTS.length - 1, tint | 0))];
    d.blocker = false;
    d.ridden = true;
    this.release(d, x, z, yaw, 0, spook);
    return true;
  }

  /** A failed mount: it bolts for a few seconds and says what it thinks. */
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
    const s = d.scale;
    cr.t += dt;
    cr.puffT -= dt;
    cr.thudT -= dt;
    const w = this.world;
    switch (cr.phase) {
      case "stumble": {
        let v = Math.hypot(cr.vx, cr.vz);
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
        v = Math.hypot(cr.vx, cr.vz);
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
        break;
      }
      case "tumble": {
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
          const hv = Math.hypot(b.vel.x, b.vel.z);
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
        break;
      }
      case "stun": {
        const up = Y.set(0, 1, 0).applyQuaternion(cr.q).y;
        const side = Math.abs(up) < 0.6;
        cr.flail = 0;
        cr.foldF = cr.foldH = side ? 0.15 : 1;
        const kick = Math.max(0, Math.sin(c.time * 2.3 + cr.seed) - 0.85) * 4;
        cr.foldH = Math.min(1, cr.foldH + kick * 0.3);
        cr.head = d.dead ? -0.35 : -0.3 + smooth(cr.dur - 1.2, cr.dur, cr.t) * 0.6;
        if (d.dead) cr.foldH = side ? 0.15 : 1;
        d.phase += dt * 0.5;
        if (cr.t >= cr.dur && !d.dead) {
          cr.phase = "rise";
          cr.t = 0;
          cr.dur = 1.9;
          cr.q0.copy(cr.q);
          cr.h0 = cr.p.y - d.y;
          V.set(0, 0, -1).applyQuaternion(cr.q);
          cr.yawT = Math.hypot(V.x, V.z) > 0.25 ? Math.atan2(-V.x, -V.z) : d.yaw;
        }
        break;
      }
      case "rise": {
        const u = cr.t / cr.dur;
        const u1 = smooth(0, 0.45, u),
          u2 = smooth(0.45, 1, u);
        Q.setFromEuler(E.set(0.35 * Math.sin(Math.PI * u2), cr.yawT, 0, "YXZ"));
        if (u2 > 0) cr.q.copy(Q);
        else cr.q.copy(cr.q0).slerp(Q, u1);
        const g = w.heightAt(d.x, d.z);
        const hS = 0.5 * s,
          hU = COM_H * s;
        const hh = u2 > 0 ? hS + (hU - hS) * u2 : cr.h0 + (hS - cr.h0) * u1;
        cr.p.set(d.x, g + hh, d.z);
        cr.foldF = 1 - smooth(0.45, 0.75, u);
        cr.foldH = 1 - smooth(0.65, 1, u);
        cr.flail = 0;
        cr.head = -0.3 + u * 0.3;
        d.y = g;
        if (u >= 1) {
          d.yaw = cr.yawT;
          if (Math.random() < 0.6) this.onSay?.(SNORT[Math.floor(Math.random() * SNORT.length)], d.x, d.y + 2.1 * s, d.z);
          this.startLimp(d, cr, 5 + Math.random() * 3, true);
        }
        break;
      }
      case "limp": {
        const ux = cr.hit.ux,
          uz = cr.hit.uz;
        const lat = (d.x - cr.fromX) * -uz + (d.z - cr.fromZ) * ux;
        const sg = Math.abs(lat) > 0.3 ? Math.sign(lat) : cr.seed > 3.14 ? 1 : -1;
        const px = d.x - c.px,
          pz = d.z - c.pz;
        const pd = Math.hypot(px, pz);
        const foot = c.pmode !== "drive" && pd < 12 ? 1 : 0;
        let tx = -uz * sg + ux * 0.6 + foot * (px / (pd || 1)),
          tz = ux * sg + uz * 0.6 + foot * (pz / (pd || 1));
        if (Math.hypot(tx, tz) < 1e-3) (tx = -Math.sin(d.yaw)), (tz = -Math.cos(d.yaw));
        d.yaw += angDiff(d.yaw, Math.atan2(-tx, -tz)) * Math.min(1, dt * 2.5);
        const k = cr.t / cr.dur;
        d.v = (cr.vx || 3.6) * (1 - 0.6 * smooth(0.5, 1, k));
        d.walking = true;
        P.set(d.x - Math.sin(d.yaw) * d.v * dt, 0, d.z - Math.cos(d.yaw) * d.v * dt);
        w.collide(P, 0.6 * s);
        if (Number.isFinite(P.x + P.z)) (d.x = P.x), (d.z = P.z);
        d.y = w.heightAt(d.x, d.z);
        d.phase += strideHz(d.v) * TAU * dt;
        d.graze = Math.max(0, d.graze - dt);
        if (cr.t >= cr.dur) {
          d.crash = null;
          d.t = 1;
          d.walking = false;
          d.v = 0;
        }
        break;
      }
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

  private renderCrash(d: Deer, cr: DeerCrash, n: number, time: number): void {
    const s = d.scale;
    if (cr.phase === "stumble") {
      const v = Math.hypot(cr.vx, cr.vz);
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
    this.body.setMatrixAt(n, M);
    this.body.setColorAt(n, d.tint);
    E.set(cr.head + (cr.phase === "stun" ? -0.2 : 0), Math.sin(time * 5 + cr.seed) * 0.3 * cr.flail, 0, "YXZ");
    T.makeRotationFromEuler(E).setPosition(0, 1.12, -0.55);
    Mh.multiplyMatrices(M, T);
    this.head.setMatrixAt(n, Mh);
    this.head.setColorAt(n, d.tint);
    for (let k = 0; k < 4; k++) {
      const front = k < 2;
      const side = k % 2 ? 1 : -1;
      const fold = front ? cr.foldF : cr.foldH;
      const tuck = fold * (front ? -1.45 : 1.45);
      const ph = time * (cr.phase === "stumble" ? 16 : 11) + cr.seed + k * 1.9;
      const fl = Math.sin(ph) * 0.9 * cr.flail + Math.sin(ph * 1.7) * 0.25 * cr.flail;
      const rest = cr.phase === "stun" && fold < 0.5 ? (front ? -0.35 : 0.3) : 0;
      E.set(tuck + fl + rest, 0, side * (0.08 + 0.35 * cr.flail * Math.abs(Math.sin(ph * 0.6))), "XYZ");
      T.makeRotationFromEuler(E).setPosition(side * 0.17, 0.82, front ? -0.45 : 0.5);
      Mb.multiplyMatrices(M, T);
      this.legs.setMatrixAt(n * 4 + k, Mb);
      this.legs.setColorAt(n * 4 + k, d.tint);
    }
  }

  render(c: Ctx): void {
    let n = 0;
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
      const cr = d.crash;
      if (cr && cr.phase !== "limp") {
        this.renderCrash(d, cr, n, c.time);
        n++;
        continue;
      }
      const limp = cr && cr.vz > 0 ? 1 : 0;
      const fx = -Math.sin(d.yaw),
        fz = -Math.cos(d.yaw);
      const pitch = Math.atan2(this.world.heightAt(d.x + fx, d.z + fz) - this.world.heightAt(d.x - fx, d.z - fz), 2);
      E.set(clamp(pitch, -0.4, 0.4), d.yaw, 0, "YXZ");
      Q.setFromEuler(E);
      const weights = gaitW(d.v, GAIT_WEIGHTS);
      const moving = Math.min(1, d.v / 1.2);
      const bob = (weights[0] * 0.012 + weights[1] * 0.032) * Math.cos(2 * d.phase) * moving + weights[2] * 0.06 * Math.sin(d.phase);
      P.set(d.x, d.y + bob - limp * Math.max(0, Math.sin(d.phase)) * 0.06, d.z);
      S.setScalar(d.scale);
      M.compose(P, Q, S);
      this.body.setMatrixAt(n, M);
      this.body.setColorAt(n, d.tint);
      const look = Math.sin(c.time * 0.4 + d.phase) * 0.5 * (1 - d.graze);
      const chew = Math.sin(c.time * 6 + d.phase) * 0.03 * d.graze;
      E.set(-1.15 * d.graze + chew + Math.sin(d.phase * 2) * 0.045 * moving, look, 0, "YXZ");
      T.makeRotationFromEuler(E).setPosition(0, 1.12, -0.55);
      Mh.multiplyMatrices(M, T);
      this.head.setMatrixAt(n, Mh);
      this.head.setColorAt(n, d.tint);
      for (let k = 0; k < 4; k++) {
        const front = k < 2;
        const side = k % 2 ? 1 : -1;
        sampleDeerLeg(d.phase / TAU, k, weights, LEG_SWING);
        const stride = LEG_SWING.a * moving * (limp && k === 2 ? 0.35 : 1);
        const swingLift = LEG_SWING.l * moving;
        T.makeRotationX(stride).setPosition(side * 0.17, 0.82, front ? -0.45 : 0.5);
        T.scale(S.set(1, 1 - 0.18 * swingLift, 1));
        Mh.multiplyMatrices(M, T);
        this.legs.setMatrixAt(n * 4 + k, Mh);
        this.legs.setColorAt(n * 4 + k, d.tint);
      }
      n++;
    }
    for (const im of [this.body, this.head]) {
      im.count = n;
      im.instanceMatrix.needsUpdate = true;
      im.instanceColor!.needsUpdate = true;
    }
    this.legs.count = n * 4;
    this.legs.instanceMatrix.needsUpdate = true;
    this.legs.instanceColor!.needsUpdate = true;
  }
}

export function reindeerGeometries(): { body: THREE.BufferGeometry; head: THREE.BufferGeometry; leg: THREE.BufferGeometry } {
  return { body: bodyGeo(), head: headGeo(), leg: legGeo() };
}

export function reindeerTint(i: number): THREE.Color {
  return TINTS[Math.max(0, Math.min(TINTS.length - 1, i | 0))];
}
