/**
 * Reindeer (poro): small herds grazing near roads and the forest edge. Now and then one wanders onto
 * a road near the player and just stands there, blocking traffic, as reindeer do.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { World } from "../types";
import { seatedPose } from "./anim";
import { lodFor, spawnHidden, unseenR, type Body, type Ctx } from "./common"; // (popin) spawnHidden, unseenR
import { makeLook } from "./look";
import { newPose, type Look } from "./rig";
import { Vehicles, type TrafficCar } from "./vehicles";
import { carProfile, COM_H, DeerBody, type CarProxy } from "./deerTumble";
import type { FightState } from "./common";
import { RoadNet } from "./roads";
import { angDiff, clamp, Rng } from "./rng";
import { animalMove, NAV } from "./animalNav"; // (solid) props, fences, parked cars and trunks are solid for the herd too
import { OUT as WALL, wallsOf } from "./walls"; // (navcol) keep the herd out of buildings

const MAX_DEER = 36;
const HERDS = 4;
const HERDER = 4; // herd index of the herder's group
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

/** body (origin at ground below the body centre), faces -z */
function bodyGeo(): THREE.BufferGeometry {
  const BROWN = 0x6b5847,
    BELLY = 0xd9d0c4,
    DARK = 0x3a2f27;
  const torso = prep(new THREE.CapsuleGeometry(0.3, 0.85, 4, 10), BROWN)
    .rotateX(Math.PI / 2)
    .scale(1, 1.1, 1)
    .translate(0, 1.0, 0);
  const belly = prep(new THREE.CapsuleGeometry(0.24, 0.7, 3, 8), BELLY)
    .rotateX(Math.PI / 2)
    .translate(0, 0.85, 0);
  const rump = prep(new THREE.SphereGeometry(0.2, 8, 6), BELLY).translate(0, 1.02, 0.62);
  const tail = prep(new THREE.ConeGeometry(0.06, 0.14, 5), BELLY)
    .rotateX(-2.4)
    .translate(0, 1.12, 0.74);
  const chest = prep(new THREE.SphereGeometry(0.3, 8, 6), DARK)
    .scale(0.9, 1.05, 0.8)
    .translate(0, 1.0, -0.48);
  return merge([torso, belly, rump, tail, chest]);
}
/** neck + head + antlers; origin = pivot at the shoulders */
function headGeo(): THREE.BufferGeometry {
  const MANE = 0xe6ddd0,
    HEAD = 0x5e4c3e,
    NOSE = 0x2a221d,
    ANT = 0x8a7458;
  const neck = prep(new THREE.CylinderGeometry(0.13, 0.19, 0.6, 8), MANE)
    .rotateX(-0.75)
    .translate(0, 0.2, -0.22);
  const mane = prep(new THREE.SphereGeometry(0.17, 8, 6), MANE)
    .scale(0.9, 1.2, 1)
    .translate(0, -0.02, -0.18);
  const head = prep(new THREE.CapsuleGeometry(0.1, 0.26, 3, 8), HEAD)
    .rotateX(Math.PI / 2 + 0.35)
    .translate(0, 0.42, -0.55);
  // muzzle: a furred, greyish snout tapering off the head (a round black ball read as a cartoon nose), a small dark nose pad on its tip
  const nose = prep(new THREE.SphereGeometry(0.07, 7, 5), 0x6a5a4c)
    .scale(0.95, 0.8, 1.15)
    .translate(0, 0.335, -0.7);
  const pad = prep(new THREE.SphereGeometry(0.03, 6, 4), NOSE)
    .scale(1.3, 0.8, 0.7)
    .translate(0, 0.33, -0.775);
  const earL = prep(new THREE.ConeGeometry(0.04, 0.12, 4), HEAD)
    .rotateZ(1.2)
    .translate(-0.12, 0.52, -0.45);
  const earR = prep(new THREE.ConeGeometry(0.04, 0.12, 4), HEAD)
    .rotateZ(-1.2)
    .translate(0.12, 0.52, -0.45);
  const parts = [neck, mane, head, nose, pad, earL, earR];
  // antlers: a main beam per side curving back and up, with a few tines
  for (const s of [-1, 1]) {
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
  }
  return merge(parts);
}
function legGeo(): THREE.BufferGeometry {
  const leg = prep(new THREE.CylinderGeometry(0.06, 0.04, 0.78, 6), 0x5a4a3c).translate(0, -0.39, 0);
  const hoof = prep(new THREE.CylinderGeometry(0.06, 0.07, 0.08, 6), 0xd8d2c8).translate(0, -0.79, 0);
  return merge([leg, hoof]);
}

interface Deer extends Body {
  active: boolean;
  herd: number;
  yaw: number;
  v: number;
  phase: number;
  graze: number;
  /** behaviour timer */
  t: number;
  walking: boolean;
  tint: THREE.Color;
  /** road-block target */
  blocker: boolean;
  bx: number;
  bz: number;
  blockT: number;
  scale: number;
  /** (deer crash) hit by a vehicle: stumbling, tumbling, lying stunned, getting up, limping off */
  crash: DeerCrash | null;
  /** (hunt) shot dead (src/player/hunting.ts): stays down in the snow */
  dead?: boolean;
  /** (ride) taken out of the herd while the player rides it (src/player/reindeerRide.ts); the slot is not reused */
  ridden?: boolean;
  /** (ride) seconds left bolting away from the player (a failed mount) */
  spookT?: number;
}

/** (ride) A reindeer the player could try to mount (src/player/reindeerRide.ts). */
export interface MountableDeer {
  ref: object;
  x: number;
  z: number;
  yaw: number;
  v: number;
  scale: number;
  /** index into the tints (0..4) */
  tint: number;
  /** one of the herder's herd: used to people */
  herded: boolean;
  /** limping after a crash or still bolting: jumpy */
  spooked: boolean;
}

/** A vehicle strike on a reindeer (src/drive/impacts.ts, traffic, remote players' cars). */
export interface DeerHit {
  /** unit direction the vehicle pushes (its travel direction) */
  ux: number;
  uz: number;
  /** closing speed at the contact, m/s */
  rel: number;
  /** vehicle mass incl. rider, kg */
  carMass: number;
  /** contact height above the ground (bumper / ski nose), m */
  hb: number;
  /** live pose of the vehicle (the deer can tumble over it); return false once it's gone */
  car?: ((out: CarProxy) => boolean) | null;
  /** impulses the vehicle took from the tumbling deer after the strike (N s, world xz) and contact speeds (m/s) */
  onCar?: ((jx: number, jz: number, glass: number, bonnet: number) => void) | null;
}
export interface DeerHitResult {
  /** strike impulse (N s): the vehicle loses J / mass along (ux, uz) */
  J: number;
  /** knocked off its feet (true) or just shoved (false) */
  down: boolean;
  /** the deer's velocity right after the strike */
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
  /** stumble / limp ground velocity */
  vx: number;
  vz: number;
  fromX: number;
  fromZ: number;
  /** render pose: orientation and centre of mass, leg folds (front / hind, 0 straight .. 1 tucked), flail */
  q: THREE.Quaternion;
  p: THREE.Vector3;
  foldF: number;
  foldH: number;
  flail: number;
  head: number;
  /** rise: start orientation / COM height, target yaw */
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
/** traffic masses / profiles by NPC vehicle type */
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
  /** (deer crash) powder kicked up at (x, z), and sounds (wired by NpcSystem) */
  onPuff: ((x: number, z: number, amount: number, dx: number, dz: number) => void) | null = null;
  onSound: ((name: string, x: number, y: number, z: number, gain: number, pitch: number) => void) | null = null;
  onSay: ((text: string, x: number, y: number, z: number) => void) | null = null;
  /** counters / last crash trace (tests) */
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
      if (!c.fill && !spawnHidden(c, x, this.world.heightAt(x, z), z, 500, 60, 10)) continue; // (popin) not in plain view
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
      const d = this.deer.find((q) => !q.active && !q.ridden); // (ride) not the one being ridden
      if (!d) return;
      d.active = true;
      d.dead = false; // (hunt)
      d.spookT = 0; // (ride)
      d.herd = herd;
      d.x = cx + r.range(-7, 7);
      d.z = cz + r.range(-7, 7);
      // (navcol) never placed inside a cabin
      if (wallsOf(this.world).pushOut(d.x, d.z, 0.8)) {
        d.x = WALL.x;
        d.z = WALL.z;
      }
      // (solid) nor inside a prop / fence / parked car (it used to graze standing in one)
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
      d.scale = r.range(0.85, 1.05) * (k === n - 1 && n > 2 ? 0.7 : 1); // a calf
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
      if (!c.fill && !spawnHidden(c, cx, this.world.heightAt(cx, cz), cz, 500, 140, 10)) continue; // (popin) the herd appears out of sight
      this.herdX[herd] = cx;
      this.herdZ[herd] = cz;
      this.placeHerd(herd, cx, cz, 3 + r.int(5));
      return;
    }
  }

  update(c: Ctx): void {
    const dt = c.dt;
    // keep up to 3 herds around the player
    const herds = new Set<number>();
    for (const d of this.deer) {
      if (!d.active) continue;
      if (Math.hypot(d.x - c.px, d.z - c.pz) > 560) {
        d.active = false;
        d.fight = null;
        d.crash = null;
      } else herds.add(d.herd);
    }
    // the herder circles slowly on his snowmobile; his herd follows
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
    // occasionally send one onto a road near the player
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
        // teleport discreetly if far from the target and out of sight
        if (Math.hypot(d.x - d.bx, d.z - d.bz) > 60) {
          const nx = d.bx + this.rng.range(-25, 25),
            nz = d.bz + this.rng.range(-25, 25);
          // (popin) "out of sight" now actually checked, both where it vanishes and where it turns up; else it walks there
          if (unseenR(c, d.x, d.y, d.z, 500, 1) && spawnHidden(c, nx, this.world.heightAt(nx, nz), nz, 500, 40, 1)) {
            d.x = nx;
            d.z = nz;
          } else if (Math.hypot(d.x - d.bx, d.z - d.bz) > 150) d.blocker = false; // too far to walk: maybe next time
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
      // traffic that didn't stop in time (they brake for reindeer, see below): the same crash physics
      const tc = this.vehicles?.trafficAt(d.x, d.z, d.r * d.scale) ?? null;
      if (tc && !d.fight) {
        this.trafficHit(d, tc);
        if (d.crash) {
          c.bodies.push(d);
          c.obstacles.push(d.x, d.z);
          continue;
        }
      }
      if (!d.blocker) c.obstacles.push(d.x, d.z); // traffic brakes for any reindeer on the road (blockers push theirs below)
      if (d.fight) {
        // charging / fleeing (moved by the brawl system)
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
      // shy: trot away from the player when very close
      const pd = Math.hypot(d.x - c.px, d.z - c.pz);
      if (d.spookT && d.spookT > 0) {
        // (ride) bolting after a failed mount: a fast trot / gallop away from the player
        d.spookT -= dt;
        d.walking = true;
        d.blocker = false;
        d.v = d.spookT > 1.5 ? 6.5 : 3;
        d.yaw += angDiff(d.yaw, Math.atan2(d.x - c.px, d.z - c.pz)) * Math.min(1, dt * 3);
        d.t = 2;
      } else if (pd < (d.herd === HERDER ? 2.2 : 5) && !d.blocker) {
        // (ride) the herder's herd is used to people
        d.walking = true;
        d.v = 2.2;
        d.yaw += angDiff(d.yaw, Math.atan2(d.x - c.px, d.z - c.pz)) * Math.min(1, dt * 4);
        d.t = 2;
      }
      if (!d.walking) d.v = Math.max(0, d.v - dt);
      // (solid) was a bare d.x += …: now kept out of props / fences / parked cars / trunks, turning along what it meets
      if (d.v > 0.01 && animalMove(this.world, d, -Math.sin(d.yaw) * d.v * dt, -Math.cos(d.yaw) * d.v * dt, 0.5 * d.scale, null, dt)) {
        const s = Math.sin(d.yaw) * NAV.nz - Math.cos(d.yaw) * NAV.nx >= 0 ? 1 : -1;
        d.yaw += angDiff(d.yaw, Math.atan2(NAV.nz * s, -NAV.nx * s)) * Math.min(1, dt * 3);
      }
      // (navcol) buildings are solid: slide along the wall and turn along it (a herd target behind a cabin moves out)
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
      d.phase += d.v * dt * 4.2;
      d.graze += ((d.walking ? 0 : 1) - d.graze) * Math.min(1, dt * 1.2);
      c.bodies.push(d);
    }
  }

  // ---------------------------------------------------------------- crashes (vehicle strikes)

  /** Is b one of our reindeer? */
  owns(b: object): boolean {
    return this.deer.includes(b as Deer);
  }

  /**
   * A vehicle hits reindeer b. Momentum exchange with both masses: a slow push shoves it (it stumbles and
   * trots off); a real strike (> ~23 km/h closing) sweeps its legs at bumper height and it becomes a rigid
   * body tumbling over the bonnet / windscreen and the snow. Returns null if it is already down.
   */
  hit(b: object, h: DeerHit, fromX: number, fromZ: number, time = 0): DeerHitResult | null {
    const d = b as Deer;
    if (!this.deer.includes(d) || !d.active) return null;
    if (d.crash && d.crash.phase !== "limp" && d.crash.phase !== "stumble") return null;
    if (!Number.isFinite(h.ux + h.uz + h.rel + h.carMass) || h.rel <= 0.3) return null;
    this.crashStats.hits++;
    const s = d.scale;
    // the deer's own motion (walking / trotting)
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
      // knocked off its feet: rigid body from here on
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
      // shoved: hooves scrabble, it stays up (linear momentum only, e = 0.15)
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
   * (hunt) Shot dead (src/player/hunting.ts via src/npc/index.ts deerKill): knocked off its feet if it is still up,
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

  // ---------------------------------------------------------------- (ride) the player rides one (src/player/reindeerRide.ts)

  /** (ride) The standing reindeer nearest (x, z) within r (calves too small to carry anyone are skipped). */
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

  /** (ride) Take it out of the herd (it is drawn under the rider meanwhile). False if it is gone / down. */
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

  /** (ride) Back into the herd where the ride ended; spook > 0 = it bolts for that many seconds. */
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

  /**
   * (ride) A reindeer ridden away from another herd (the forest herder's, once his scene is over) joins the roads'
   * herds here: a free slot as a herd of its own where the ride ended. False if every slot is in use.
   */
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
    d.ridden = true; // release() clears it and places it
    this.release(d, x, z, yaw, 0, spook);
    return true;
  }

  /** (ride) A failed mount: it bolts for a few seconds and says what it thinks. */
  spook(ref: object, secs: number): void {
    const d = ref as Deer;
    if (!this.deer.includes(d) || !d.active || d.dead) return;
    d.spookT = secs;
    d.blocker = false;
    this.onSay?.(SNORT[Math.floor(Math.random() * SNORT.length)], d.x, d.y + 2.1 * d.scale, d.z);
  }

  /** NPC traffic hit a deer that stepped out too late. */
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
        // shoved sideways / forwards: hooves scrabble on the snow (~0.55 g), body leans away from the push
        let v = Math.hypot(cr.vx, cr.vz);
        if (v > 1e-3) {
          const nv = Math.max(0, v - 5.5 * dt);
          cr.vx *= nv / v;
          cr.vz *= nv / v;
        }
        // it scrambles sideways, off the vehicle's line (legs find grip after ~0.25 s)
        const ux = cr.hit.ux,
          uz = cr.hit.uz;
        const lat = (d.x - cr.fromX) * -uz + (d.z - cr.fromZ) * ux;
        const sg = Math.abs(lat) > 0.05 ? Math.sign(lat) : cr.seed > 3.14 ? 1 : -1;
        const vlat = cr.vx * -uz + cr.vz * ux;
        if (cr.t > 0.25 && vlat * sg < 3) {
          cr.vx += -uz * sg * 6 * dt;
          cr.vz += ux * sg * 6 * dt;
        }
        // a vehicle still rolling into it keeps shoving it along (its bumper face is solid)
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
        d.phase += dt * 14; // scrambling legs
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
        // bonnet / windscreen contact: a dull body thud on sheet metal (once)
        const onCar = Math.max(b.hitCar, b.hitGlass);
        if (onCar > 2 && !cr.bonnet) {
          cr.bonnet = true;
          this.onSound?.("thump", b.pos.x, b.pos.y, b.pos.z, Math.min(1.1, 0.5 + onCar * 0.06), 0.6);
          this.onSound?.("clunk", b.pos.x, b.pos.y, b.pos.z, Math.min(0.8, 0.3 + onCar * 0.04), 0.7);
        }
        // landing in the snow: thud + powder; sliding fast: a spray trail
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
          // harder crash, longer daze (2.5 .. 6 s)
          cr.dur = clamp(2.5 + cr.peak * 0.25, 2.5, 6) * (0.8 + Math.random() * 0.4);
          cr.body = null;
          cr.q0.copy(cr.q);
          cr.h0 = cr.p.y - d.y;
        }
        break;
      }
      case "stun": {
        // lying in the snow, breathing; the odd leg kick, the head comes up near the end
        const up = Y.set(0, 1, 0).applyQuaternion(cr.q).y;
        const side = Math.abs(up) < 0.6;
        cr.flail = 0;
        cr.foldF = cr.foldH = side ? 0.15 : 1;
        const kick = Math.max(0, Math.sin(c.time * 2.3 + cr.seed) - 0.85) * 4;
        cr.foldH = Math.min(1, cr.foldH + kick * 0.3);
        cr.head = d.dead ? -0.35 : -0.3 + smooth(cr.dur - 1.2, cr.dur, cr.t) * 0.6; // (hunt) dead: the head stays down
        if (d.dead) cr.foldH = side ? 0.15 : 1;
        d.phase += dt * 0.5;
        if (cr.t >= cr.dur && !d.dead) {
          cr.phase = "rise";
          cr.t = 0;
          cr.dur = 1.9;
          cr.q0.copy(cr.q);
          cr.h0 = cr.p.y - d.y;
          // stand up facing the way the body points (its spine projected onto the snow)
          V.set(0, 0, -1).applyQuaternion(cr.q);
          cr.yawT = Math.hypot(V.x, V.z) > 0.25 ? Math.atan2(-V.x, -V.z) : d.yaw;
        }
        break;
      }
      case "rise": {
        // roll onto the belly (legs tucked), front legs up, then the hind legs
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
        // trots off away from the car (and the player), favouring one leg, then calms down
        // off the vehicle's line: sideways and onwards (diagonally off the road), away from the player on foot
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
        d.phase += d.v * dt * 4.2;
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
    cr.vx = limp ? 3.2 + Math.random() * 1.2 : 2.6; // trot speed (vx reused)
    cr.vz = limp ? 1 : 0; // limp flag
    cr.body = null;
    d.fight = null;
    d.walking = true;
  }

  /** A reindeer in a crash: the rigid body's pose (COM + orientation), legs flailing / tucked / getting up. */
  private renderCrash(d: Deer, cr: DeerCrash, n: number, time: number): void {
    const s = d.scale;
    if (cr.phase === "stumble") {
      // upright, leaning away from the push, legs scrabbling
      const v = Math.hypot(cr.vx, cr.vz);
      const fx = -Math.sin(d.yaw),
        fz = -Math.cos(d.yaw);
      const rx = Math.cos(d.yaw),
        rz = -Math.sin(d.yaw);
      const lean = Math.min(0.3, v * 0.07);
      const pf = v > 1e-3 ? (cr.vx * fx + cr.vz * fz) / v : 0,
        pr = v > 1e-3 ? (cr.vx * rx + cr.vz * rz) / v : 0;
      // pushed along +right: the top lags behind, i.e. rolls towards -right (rotation about forward)
      Q.setFromEuler(E.set(pf * lean, d.yaw, pr * lean, "YXZ"));
      cr.q.copy(Q);
      cr.p.set(d.x, d.y + COM_H * s, d.z);
      cr.flail = 0.5;
      cr.foldF = cr.foldH = 0;
      cr.head = 0.2;
    }
    // model origin = ground below the body centre = COM - R (0, COM_H, 0)
    V.set(0, -COM_H * s, 0)
      .applyQuaternion(cr.q)
      .add(cr.p);
    S.setScalar(s);
    M.compose(V, cr.q, S);
    this.body.setMatrixAt(n, M);
    this.body.setColorAt(n, d.tint);
    // head: flops with the tumble; lies on the snow while stunned
    E.set(cr.head + (cr.phase === "stun" ? -0.2 : 0), Math.sin(time * 5 + cr.seed) * 0.3 * cr.flail, 0, "YXZ");
    T.makeRotationFromEuler(E).setPosition(0, 1.12, -0.55);
    Mh.multiplyMatrices(M, T);
    this.head.setMatrixAt(n, Mh);
    this.head.setColorAt(n, d.tint);
    for (let k = 0; k < 4; k++) {
      const front = k < 2;
      const side = k % 2 ? 1 : -1;
      const fold = front ? cr.foldF : cr.foldH;
      // tucked: front legs fold back under the chest, hind legs forward under the belly
      const tuck = fold * (front ? -1.45 : 1.45);
      const ph = time * (cr.phase === "stumble" ? 16 : 11) + cr.seed + k * 1.9;
      const fl = Math.sin(ph) * 0.9 * cr.flail + Math.sin(ph * 1.7) * 0.25 * cr.flail;
      // lying on the side: legs a little apart and forward/back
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
      p.headYaw = Math.sin(c.time * 0.4) * 0.8; // keeping an eye on the herd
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
      P.set(d.x, d.y + Math.abs(Math.sin(d.phase)) * 0.02 * d.v - limp * Math.max(0, Math.sin(d.phase)) * 0.06, d.z);
      S.setScalar(d.scale);
      M.compose(P, Q, S);
      this.body.setMatrixAt(n, M);
      this.body.setColorAt(n, d.tint);
      // head: grazing lowers it, idle looks around
      const look = Math.sin(c.time * 0.4 + d.phase) * 0.5 * (1 - d.graze);
      const chew = Math.sin(c.time * 6 + d.phase) * 0.03 * d.graze;
      E.set(-1.15 * d.graze + chew + Math.sin(d.phase * 2) * 0.05, look, 0, "YXZ");
      T.makeRotationFromEuler(E).setPosition(0, 1.12, -0.55);
      Mh.multiplyMatrices(M, T);
      this.head.setMatrixAt(n, Mh);
      this.head.setColorAt(n, d.tint);
      for (let k = 0; k < 4; k++) {
        const front = k < 2;
        const side = k % 2 ? 1 : -1;
        const ph = d.phase + (front ? 0 : Math.PI) + (side > 0 ? Math.PI : 0);
        // limping: the hind left leg is favoured (short, stiff steps)
        const swing = Math.sin(ph) * 0.45 * Math.min(1, d.v) * (limp && k === 2 ? 0.35 : 1);
        T.makeRotationX(swing).setPosition(side * 0.17, 0.82, front ? -0.45 : 0.5);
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

/** (forest) the reindeer meshes (body / head / leg, vertex-coloured, faces -z) for the herder's herd in src/npc/forestLife.ts */
export function reindeerGeometries(): { body: THREE.BufferGeometry; head: THREE.BufferGeometry; leg: THREE.BufferGeometry } {
  return { body: bodyGeo(), head: headGeo(), leg: legGeo() };
}

/** (ride) a herd tint by index (MountableDeer.tint; 0..4), for the ridden reindeer drawn under the rider */
export function reindeerTint(i: number): THREE.Color {
  return TINTS[Math.max(0, Math.min(TINTS.length - 1, i | 0))];
}
