/**
 * (throw) Throw whatever you carry: an improvised weapon (chair, sign, ski, shovel, pole, fish, chicken,
 * baguette, bottle, snowball; src/sim/crime.ts weapon) or the drink in your hand (glass / can, src/sim/carry.ts).
 *
 *  - R (touch: the Throw button): hold to wind up (charge = power), a faint arc shows where it will land;
 *    release to throw. Big things go overhead with both hands, small ones are tossed one-handed; the thing
 *    leaves the hands REL_T after the release, at the hand.
 *  - It flies as a little rigid body: gravity, quadratic drag, tumbling; it bounces off the ground (snow
 *    swallows most of the bounce and puffs), walls, furniture, car roofs and street props, then settles and
 *    lies there as a weapon on the ground (E picks it up again; indoors too). Glass shatters on hard things,
 *    a snowball bursts on anything.
 *  - People it hits react through the brawl engine (src/npc/fight.ts hitBody, stagger / knockdown scaled by
 *    the thing's momentum), say something, and the hit counts like a punch or worse (brawl "landed" + crime
 *    heat). In bars a thrown chair starts a bar fight (src/interiors/fight.ts) and the bouncer throws you out.
 *  - Multiplayer: ["t", item, launch point, velocity] is relayed as "T": other clients fly the same thing
 *    (same physics, no hits) and play the throw on the thrower; hits on other players go through the
 *    validated "x" HIT_THROW path (indoors too).
 *
 * main.ts: const throws = new ThrowGlue({...}); throws.connectNet(net); R down / up -> press / release;
 * frame: throws.update(dt, paused) after crime.update.
 */
import * as THREE from "three";
import { WEAPONS, isGun, type WeaponId } from "../combat/weapons";
import type { Body, NpcSystem } from "../npc";
import type { Pose } from "../npc/rig";
import { audio } from "../audio";
import type { Command, SimState, ToastKind } from "../sim";
import type { ItemId } from "../sim/types";
import type { World } from "../types";
import type { Net } from "../net";
import type { InteriorSystem } from "../interiors";
import type { Collider, InteriorLayout } from "../interiors/layout";
import type { AttackMod } from "../combat/weapons";
import { remoteToss } from "../net/remotes";
import { SnowPuffs } from "../fx/snowPuff";
import { propPhysicsRegistry } from "../world/propPhysics";
import type { Knockable } from "../world/props";
import { VEHICLE_SPECS } from "../sim/vehicle";
import { PRIORITY, registerAction } from "./actions";
import type { Avatar } from "./avatar";
import type { CameraRig } from "./cameraRig";
import type { CrimeGlue } from "./crime";
import {
  THROW,
  drinkKind,
  hitTexts,
  hitWeapon,
  placeThrown,
  throwCode,
  throwFromCode,
  thrownModel,
  thrownName,
  type ThrowDef,
  type ThrowKind,
} from "./throwProps";

export interface ThrowOptions {
  scene: THREE.Scene;
  world: World;
  npcs: NpcSystem;
  avatar: Avatar;
  interiors: InteriorSystem;
  crime: CrimeGlue;
  rig: CameraRig;
  commands: Command[];
  getState: () => SimState;
  toast: (text: string, kind?: ToastKind) => void;
}

const G = 9.81;
/** physics sub-step (s) */
const H = 1 / 120;
/** seconds from letting go of R to the thing leaving the hands (arms whip forward first) */
export const REL_T = 0.09;
/** the whole release + follow-through */
const FOLLOW_T = 0.5;
/** a thing that's been flying / tumbling this long is put to rest */
const MAX_AGE = 9;
/** ghost (another player's throw) / indoor drink lying around this long, then it's gone */
const GHOST_KEEP = 25;

// ---------------------------------------------------------------- environment (outdoors / one interior)

interface Env {
  indoor: boolean;
  /** interior id (null outdoors) */
  room: string | null;
  parent: THREE.Object3D;
  /** support height under (x, z) for something that was at height yPrev (ground, table tops, car roofs) */
  floor(x: number, z: number, yPrev: number): number;
  normal(x: number, z: number, out: THREE.Vector3): THREE.Vector3;
  /** soft snow (eats the bounce, puffs) */
  soft(x: number, z: number): boolean;
  /** a horizontal obstacle at pos (radius r, height y): pushes pos (x, z) out, writes the normal; true when hit */
  wall(pos: THREE.Vector3, r: number, n: THREE.Vector3): { car: boolean } | null;
  ceil(x: number, z: number): number;
}

const NEAR: Knockable[] = [];
const _v = new THREE.Vector3();

function outdoorEnv(world: World, parent: THREE.Object3D, getState: () => SimState): Env {
  const cars = () => getState().drive?.vehicles ?? [];
  const roofH = (k: string): number =>
    k === "van" || k === "police" ? 1.95 : k === "snowcat" ? 2.8 : k === "snowmobile" ? 0.95 : k === "kicksled" ? 0.85 : k === "pickup" ? 1.7 : 1.45;
  /** local (along, across) of (x, z) in car v's frame */
  const local = (v: { x: number; z: number; yaw: number }, x: number, z: number): [number, number] => {
    const dx = x - v.x,
      dz = z - v.z;
    const fx = -Math.sin(v.yaw),
      fz = -Math.cos(v.yaw);
    return [dx * fx + dz * fz, dx * -fz + dz * fx];
  };
  return {
    indoor: false,
    room: null,
    parent,
    floor(x, z, yPrev) {
      let g = world.heightAt(x, z);
      for (const v of cars()) {
        if (Math.abs(v.x - x) > 4 || Math.abs(v.z - z) > 4) continue;
        const sp = VEHICLE_SPECS[v.kind];
        if (!sp) continue;
        const [a, c] = local(v, x, z);
        const top = v.y + roofH(v.kind);
        if (Math.abs(a) < sp.len / 2 - 0.15 && Math.abs(c) < sp.wid / 2 - 0.1 && yPrev >= top - 0.12) g = Math.max(g, top);
      }
      return g;
    },
    normal: (x, z, out) => world.normalAt(x, z, out),
    soft: (x, z) => !world.isOnRoad(x, z),
    wall(pos, r, n) {
      const g = world.heightAt(pos.x, pos.z);
      if (pos.y < g + 8) {
        _v.set(pos.x, 0, pos.z);
        if (world.collide(_v, r)) {
          n.set(_v.x - pos.x, 0, _v.z - pos.z);
          pos.x = _v.x;
          pos.z = _v.z;
          return { car: false };
        }
      }
      // street props: lamps, signs, benches… (thin posts / low boxes)
      const pp = propPhysicsRegistry.current;
      if (pp && pos.y < g + 5) {
        for (const k of pp.near(pos.x, pos.z, r, NEAR)) {
          const top = k.kind === "lamp" ? 5 : k.kind === "sign" || k.kind === "heater" ? 2.4 : 1.1;
          if (pos.y > g + top) continue;
          const dx = pos.x - k.x,
            dz = pos.z - k.z,
            d = Math.hypot(dx, dz) || 1e-3;
          const rr = k.r + r;
          if (d >= rr) continue;
          n.set(dx / d, 0, dz / d);
          pos.x = k.x + n.x * rr;
          pos.z = k.z + n.z * rr;
          return { car: false };
        }
      }
      // car sides (roofs are floors)
      for (const v of cars()) {
        if (Math.abs(v.x - pos.x) > 4 || Math.abs(v.z - pos.z) > 4) continue;
        const sp = VEHICLE_SPECS[v.kind];
        if (!sp || pos.y > v.y + roofH(v.kind) - 0.1) continue;
        const [a, c] = local(v, pos.x, pos.z);
        const ha = sp.len / 2 + r * 0.5,
          hc = sp.wid / 2 + r * 0.5;
        if (Math.abs(a) >= ha || Math.abs(c) >= hc) continue;
        const fx = -Math.sin(v.yaw),
          fz = -Math.cos(v.yaw);
        // out through the nearest side
        if (ha - Math.abs(a) < hc - Math.abs(c)) {
          const s = Math.sign(a) || 1;
          n.set(fx * s, 0, fz * s);
          pos.x += n.x * (ha - Math.abs(a));
          pos.z += n.z * (ha - Math.abs(a));
        } else {
          const s = Math.sign(c) || 1;
          n.set(-fz * s, 0, fx * s);
          pos.x += n.x * (hc - Math.abs(c));
          pos.z += n.z * (hc - Math.abs(c));
        }
        return { car: true };
      }
      return null;
    },
    ceil: () => Infinity,
  };
}

/** furniture tops: solids (tables, the counter) get the height of the prop standing in them */
function indoorEnv(room: string, lay: InteriorLayout, col: Collider, parent: THREE.Object3D): Env {
  const tops = lay.solids.map((b) => {
    let h = 0.8;
    for (const p of lay.props) {
      if (p.x < b.x0 - 0.05 || p.x > b.x1 + 0.05 || p.z < b.z0 - 0.05 || p.z > b.z1 + 0.05) continue;
      if (p.t === "table" || p.t === "roundTable") h = 0.76;
      else if (p.t === "counter") h = p.h ?? 1.1;
      else if (p.h !== undefined && p.h < 2.2) h = p.h;
    }
    return { b, h };
  });
  // walkable rects back out to the walls (the collider insets them by 0.3)
  const walk = col.walk.map((w) => ({ x0: w.x0 - 0.3, z0: w.z0 - 0.3, x1: w.x1 + 0.3, z1: w.z1 + 0.3 }));
  return {
    indoor: true,
    room,
    parent,
    floor(x, z, yPrev) {
      let g = col.floorAt(x, z);
      for (const { b, h } of tops) if (x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && yPrev >= g + h - 0.08) g = Math.max(g, col.floorAt(x, z) + h);
      return g;
    },
    normal: (_x, _z, out) => out.set(0, 1, 0),
    soft: () => false,
    wall(pos, r, n) {
      const fl = col.floorAt(pos.x, pos.z);
      for (const { b, h } of tops) {
        if (pos.y > fl + h) continue;
        const cx = Math.max(b.x0, Math.min(pos.x, b.x1)),
          cz = Math.max(b.z0, Math.min(pos.z, b.z1));
        const dx = pos.x - cx,
          dz = pos.z - cz,
          d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        if (d2 > 1e-10) {
          const d = Math.sqrt(d2);
          n.set(dx / d, 0, dz / d);
          pos.x = cx + n.x * r;
          pos.z = cz + n.z * r;
        } else {
          const l = pos.x - b.x0,
            rr = b.x1 - pos.x,
            t = pos.z - b.z0,
            bt = b.z1 - pos.z,
            m = Math.min(l, rr, t, bt);
          if (m === l) n.set(-1, 0, 0), (pos.x = b.x0 - r);
          else if (m === rr) n.set(1, 0, 0), (pos.x = b.x1 + r);
          else if (m === t) n.set(0, 0, -1), (pos.z = b.z0 - r);
          else n.set(0, 0, 1), (pos.z = b.z1 + r);
        }
        return { car: false };
      }
      // walls: stay inside the union of the rooms (shrunk by r)
      let best = Infinity,
        bx = pos.x,
        bz = pos.z;
      for (const w of walk) {
        const cx = Math.max(w.x0 + r, Math.min(pos.x, w.x1 - r)),
          cz = Math.max(w.z0 + r, Math.min(pos.z, w.z1 - r));
        const d = (cx - pos.x) ** 2 + (cz - pos.z) ** 2;
        if (d < best) {
          best = d;
          bx = cx;
          bz = cz;
          if (d === 0) break;
        }
      }
      if (best <= 1e-10) return null;
      n.set(bx - pos.x, 0, bz - pos.z).normalize();
      pos.x = bx;
      pos.z = bz;
      return { car: false };
    },
    ceil: (x, z) => col.ceilingAt(x, z),
  };
}

// ---------------------------------------------------------------- a flying thing

interface Flyer {
  kind: ThrowKind;
  def: ThrowDef;
  env: Env;
  obj: THREE.Group;
  half: THREE.Vector3;
  /** corners of the body box (model axes) */
  corners: THREE.Vector3[];
  /** inverse inertia (model axes) */
  invI: THREE.Vector3;
  v: THREE.Vector3;
  w: THREE.Vector3;
  age: number;
  phase: "fly" | "rest" | "gone";
  /** touched the ground / something since the throw */
  touched: boolean;
  calm: number;
  restT: number;
  sndT: number;
  /** another player's throw: just for show */
  ghost: boolean;
  /** people already hit (NPC bodies) / players (ids) */
  hit: Set<Body>;
  hitP: Set<number>;
  /** weapon durability carried along (thrown weapons wear like swung ones) */
  dur: number;
  /** the drink it was (glass / can) */
  item: ItemId | null;
  total: number;
  /** the throw was handed over to the sim (lying on the ground now) */
  landed: boolean;
}

// ---------------------------------------------------------------- shards / splinters (pooled)

interface Shard {
  m: THREE.Mesh;
  v: THREE.Vector3;
  w: THREE.Vector3;
  t: number;
  rest: boolean;
  floor: (x: number, z: number) => number;
}
const SHARD_N = 48;

class Shards {
  private list: Shard[] = [];
  private next = 0;
  private glassMat = new THREE.MeshLambertMaterial({ color: "#cfe6ee", transparent: true, opacity: 0.85 });
  private woodMat = new THREE.MeshLambertMaterial({ color: "#8a5a32" });
  private geo = new THREE.TetrahedronGeometry(0.026, 0).scale(1, 0.3, 1.6);
  private stick = new THREE.BoxGeometry(0.03, 0.03, 0.22);

  burst(parent: THREE.Object3D, floor: (x: number, z: number) => number, x: number, y: number, z: number, v: THREE.Vector3, wood: boolean, n = 12): void {
    for (let i = 0; i < n; i++) {
      let s = this.list[this.next % SHARD_N];
      if (!s) {
        s = { m: new THREE.Mesh(this.geo, this.glassMat), v: new THREE.Vector3(), w: new THREE.Vector3(), t: 0, rest: true, floor };
        this.list.push(s);
      }
      this.next++;
      s.m.geometry = wood ? this.stick : this.geo;
      s.m.material = wood ? this.woodMat : this.glassMat;
      s.m.scale.setScalar(wood ? 0.6 + Math.random() * 0.8 : 0.7 + Math.random() * 0.6);
      if (s.m.parent !== parent) parent.add(s.m);
      s.m.position.set(x, y, z);
      s.m.visible = true;
      s.t = 0;
      s.rest = false;
      s.floor = floor;
      s.v.copy(v).multiplyScalar(0.25 + Math.random() * 0.2);
      s.v.x += (Math.random() - 0.5) * 3;
      s.v.y += 0.8 + Math.random() * 2;
      s.v.z += (Math.random() - 0.5) * 3;
      s.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(30);
      s.m.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    }
  }

  update(dt: number): void {
    for (const s of this.list) {
      if (!s.m.visible) continue;
      s.t += dt;
      if (s.t > 12) {
        s.m.visible = false;
        continue;
      }
      if (s.rest) continue;
      const p = s.m.position;
      s.v.y -= G * dt;
      p.addScaledVector(s.v, dt);
      s.m.rotation.x += s.w.x * dt;
      s.m.rotation.y += s.w.y * dt;
      s.m.rotation.z += s.w.z * dt;
      const g = s.floor(p.x, p.z) + 0.006;
      if (p.y <= g) {
        p.y = g;
        if (s.v.y < -1.2) {
          s.v.y *= -0.25;
          s.v.x *= 0.6;
          s.v.z *= 0.6;
          s.w.multiplyScalar(0.5);
        } else {
          s.rest = true;
          s.m.rotation.x = 0;
          s.m.rotation.z = 0;
        }
      }
    }
  }

  clear(): void {
    for (const s of this.list) s.m.visible = false;
  }
}

// ---------------------------------------------------------------- the aim arc

const ARC_DOTS = 40;
class Arc {
  readonly group = new THREE.Group();
  private dots: THREE.InstancedMesh;
  private ring: THREE.Mesh;
  private mat: THREE.MeshBasicMaterial;
  constructor() {
    this.mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.42, depthWrite: false });
    this.dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.045, 6, 4), this.mat, ARC_DOTS);
    this.dots.frustumCulled = false;
    this.dots.renderOrder = 5;
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.2, 0.27, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.ring.renderOrder = 5;
    this.group.add(this.dots, this.ring);
    this.group.visible = false;
  }
  hide(): void {
    this.group.visible = false;
  }
  /** dots along the flight of a point thrown from p0 with v0 (drag k) until it hits something */
  show(env: Env, p0: THREE.Vector3, v0: THREE.Vector3, k: number, charge: number, time: number): void {
    if (this.group.parent !== env.parent) env.parent.add(this.group);
    this.group.visible = true;
    this.mat.color.setHSL(0.13 - 0.13 * charge, 0.9, 0.75 + 0.2 * (1 - charge)); // white-ish → warm with power
    const P = A_P.copy(p0),
      V = A_V.copy(v0);
    const m = A_M;
    let n = 0,
      t = 0;
    const spacing = 0.055,
      offset = (time * 0.1) % spacing;
    let next = offset;
    this.ring.visible = false;
    while (t < 4 && n < ARC_DOTS) {
      const sp = V.length();
      V.multiplyScalar(1 / (1 + k * sp * H * 2));
      V.y -= G * H * 2;
      P.addScaledVector(V, H * 2);
      t += H * 2;
      const g = env.floor(P.x, P.z, P.y + 0.1);
      A_C.copy(P);
      if (P.y <= g || env.wall(A_C, 0.08, A_N) || P.y > env.ceil(P.x, P.z) - 0.05) {
        this.ring.position.set(P.x, Math.max(P.y, g) + 0.03, P.z);
        this.ring.visible = P.y <= g + 0.05;
        break;
      }
      if (t >= next) {
        next += spacing;
        m.makeTranslation(P.x, P.y, P.z);
        this.dots.setMatrixAt(n++, m);
      }
    }
    this.dots.count = n;
    this.dots.instanceMatrix.needsUpdate = true;
  }
}
const A_P = new THREE.Vector3(),
  A_V = new THREE.Vector3(),
  A_M = new THREE.Matrix4(),
  A_C = new THREE.Vector3(),
  A_N = new THREE.Vector3();

// ---------------------------------------------------------------- poses

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/**
 * Throw overlay on a pose. wind = charge 0..1 while winding up (else -1); rel = seconds since the release
 * (else -1). Big things: both arms over the head, leaning back, then whipped forward from the shoulders;
 * small things: one-handed overarm toss, the other arm pointing at the target.
 */
export function tossPose(p: Pose, big: boolean, wind: number, rel: number): void {
  if (wind >= 0) {
    const c = Math.min(1, wind);
    if (big) {
      p.shL = p.shR = 2.75 + 0.35 * c;
      p.elbowL = p.elbowR = 0.7 + 0.8 * c;
      p.armOutL = p.armOutR = 0.22;
      p.twistL = p.twistR = 0;
      p.torsoPitch = -0.12 - 0.24 * c;
      p.torsoYaw = 0;
      p.headPitch -= 0.08;
      p.crouch += 0.04 * c;
      p.kneeL += 0.15 * c;
      p.kneeR += 0.15 * c;
    } else {
      p.shR = 2.6 + 0.6 * c;
      p.elbowR = 1.2 + 0.5 * c;
      p.armOutR = 0.35;
      p.shL = 1.25;
      p.elbowL = 0.25;
      p.armOutL = 0.15;
      p.torsoYaw = 0.25 + 0.3 * c;
      p.torsoPitch = -0.08 * c;
    }
    p.expr = 1;
    return;
  }
  if (rel < 0) return;
  const u = Math.min(1, rel / REL_T);
  if (big) {
    if (u < 1) {
      p.shL = p.shR = lerp(3.1, 1.6, u);
      p.elbowL = p.elbowR = lerp(1.5, 0.25, u);
      p.torsoPitch = lerp(-0.34, 0.4, u);
    } else {
      p.shL = p.shR = 1.3;
      p.elbowL = p.elbowR = 0.2;
      p.torsoPitch = 0.45;
    }
    p.armOutL = p.armOutR = 0.18;
    p.twistL = p.twistR = 0;
    p.torsoYaw = 0;
    p.kneeL += 0.2;
  } else {
    if (u < 1) {
      p.shR = lerp(3.2, 1.3, u);
      p.elbowR = lerp(1.7, 0.2, u);
      p.torsoYaw = lerp(0.55, -0.5, u);
    } else {
      p.shR = 1.15;
      p.elbowR = 0.15;
      p.torsoYaw = -0.5;
      p.torsoPitch = 0.28;
    }
    p.armOutR = 0.1;
    p.shL = 0.5;
    p.elbowL = 0.9;
  }
  p.expr = 1;
}

// ---------------------------------------------------------------- lines

const HEAVY_LINES = [
  "A CHAIR?! Who throws a CHAIR?!",
  "Ow! Perkele!",
  "Did you just… throw furniture at me?",
  "That's assault with a chair!",
  "Okay. OKAY. You're dead.",
];
const LIGHT_LINES = ["Hey!", "Did you just throw that at me?", "Not cool, tourist!", "Ow! My hat!", "Mitä vittua?!", "Really? REALLY?"];

// ---------------------------------------------------------------- scratch vectors

const V1 = new THREE.Vector3(),
  V2 = new THREE.Vector3(),
  V3 = new THREE.Vector3(),
  V4 = new THREE.Vector3(),
  V5 = new THREE.Vector3();
const N1 = new THREE.Vector3(),
  R1 = new THREE.Vector3(),
  Q1 = new THREE.Quaternion(),
  Q2 = new THREE.Quaternion();
const P0 = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** world inverse inertia applied to x (in place) */
function applyInvI(f: Flyer, x: THREE.Vector3): THREE.Vector3 {
  Q2.copy(f.obj.quaternion).invert();
  x.applyQuaternion(Q2);
  x.set(x.x * f.invI.x, x.y * f.invI.y, x.z * f.invI.z);
  return x.applyQuaternion(f.obj.quaternion);
}

// ---------------------------------------------------------------- the system

type Wind = { phase: "wind"; kind: ThrowKind; charge: number; t: number } | { phase: "rel"; kind: ThrowKind; charge: number; t: number; fired: boolean };

export class ThrowGlue {
  private flyers: Flyer[] = [];
  private shards = new Shards();
  private puffs: SnowPuffs;
  private arc = new Arc();
  private outEnv: Env;
  private inEnv: Env | null = null;
  private net: Net | null = null;
  private wind: Wind | null = null;
  private acc = 0;
  /** remote throw animations: player id -> clock time of the release */
  private remoteRel = new Map<number, { t: number; big: boolean }>();
  /** indoor weapons lying on the floor of the current room (by ground id) */
  private indoorObjs = new Map<number, THREE.Object3D>();
  private indoorKey = "";
  private indoorGroup = new THREE.Group();
  /** grabbed chairs hidden in the room's merged mesh: geometry -> original index */
  private hidden = new Map<THREE.BufferGeometry, { index: THREE.BufferAttribute | null; pos: Float32Array | null }>();
  private hiddenRoom: string | null = null;
  private hinted = false;
  private clock = 0;
  private stateRef: SimState | null = null;
  /** debug / tests */
  readonly stats = {
    thrown: 0,
    hits: 0,
    playerHits: 0,
    broke: 0,
    landed: 0,
    remote: 0,
    last: null as null | { kind: string; x: number; z: number; dist: number; speed: number },
  };
  private lastFrom = new THREE.Vector3();
  /** turn to where the camera looks while winding up (tests switch it off for side-on screenshots) */
  aimWithCamera = true;
  /** (snowball) outdoors, snowballs fly with src/snowball (shared-clock ballistics, wind, relay); null = the old way */
  snowball: {
    velocity: (s: SimState, charge: number, from: THREE.Vector3, yaw: number, out: THREE.Vector3) => THREE.Vector3;
    fire: (s: SimState, from: THREE.Vector3, v: THREE.Vector3, charge: number) => boolean;
    busy: () => boolean;
  } | null = null;

  constructor(private o: ThrowOptions) {
    this.outEnv = outdoorEnv(o.world, o.scene, o.getState);
    this.puffs = new SnowPuffs(o.scene, (x, z) => o.world.heightAt(x, z));
    this.indoorGroup.name = "thrown-indoor";
    o.interiors.scene.add(this.indoorGroup);
    // the local player's pose: outdoors (avatar overlay) and indoors (after the bar-fight layer, which would
    // otherwise put the guard up over the throw)
    o.avatar.toss = (t, mode) => this.localPose(t, mode === "walk" || mode === "ski");
    const life = o.interiors.lifeView;
    const prevFight = life.pFight;
    life.pFight = (p, d, t, look) => {
      const snap = prevFight ? prevFight(p, d, t, look) : false;
      this.localPose(p, true);
      return snap;
    };
    remoteToss.pose = (id, p) => this.remotePose(id, p);
    o.interiors.fight.onGrab = (seat) => this.hideSeat(seat);
    // E on a weapon lying on an interior floor: pick it up again
    registerAction({
      id: "throw:pickIndoor",
      priority: PRIORITY.interior + 30,
      where: "indoors",
      label: (s) => {
        const g = this.indoorNear(s);
        return g ? `Pick up ${thrownName(g.w)}` : null;
      },
      run: (s, c) => {
        const g = this.indoorNear(s);
        if (!g) return false;
        c.push({ type: "crime", cmd: { a: "take", w: g.w, ground: g.id, text: `You pick ${thrownName(g.w)} back up. The staff watch you very closely.` } });
      },
    });
  }

  connectNet(net: Net): void {
    this.net = net;
    net.onThrown = (id, item, x, y, z, vx, vy, vz) => this.remoteThrow(id, item, x, y, z, vx, vy, vz);
  }

  // ------------------------------------------------------------------ what's in hand

  /** The thing you'd throw right now (null = nothing throwable / can't throw here). */
  held(s: SimState): ThrowKind | null {
    const p = s.player;
    if (s.blackout || (s.brawl?.downT ?? 0) > 0 || s.brawl?.eject) return null;
    if (p.mode === "inside") {
      if (!s.interior || s.interior.seat >= 0) return null;
    } else if (p.mode !== "walk" && p.mode !== "ski") return null;
    const w = s.crime?.weapon?.id;
    if (w) return isGun(w) ? null : w;
    const h = s.carry?.hand;
    if (h) return drinkKind(h.item);
    return null;
  }

  /** (touch / HUD) something throwable is in hand */
  canThrow(): boolean {
    return !!this.held(this.o.getState());
  }

  // ------------------------------------------------------------------ input

  /** R down: start winding up. Returns true when it did something. */
  press(): boolean {
    const s = this.o.getState();
    const k = this.held(s);
    if (!k || this.wind) return false;
    if (k === "snowball" && !s.interior && this.snowball?.busy()) return false; // (snowball)
    this.wind = { phase: "wind", kind: k, charge: 0, t: 0 };
    return true;
  }

  /** R up: let go. */
  release(): void {
    const w = this.wind;
    if (!w || w.phase !== "wind") return;
    this.wind = { phase: "rel", kind: w.kind, charge: w.charge, t: 0, fired: false };
    this.arc.hide();
  }

  get winding(): boolean {
    return this.wind?.phase === "wind";
  }

  // ------------------------------------------------------------------ poses

  private localPose(p: Pose, ok: boolean): number | null {
    const w = this.wind;
    if (!w || !ok) return null;
    const big = THROW[w.kind].big;
    if (w.phase === "wind") {
      // the first moment lifts it into position, then the charge winds further
      tossPose(p, big, Math.min(1, w.charge * 0.8 + Math.min(1, w.t / 0.25) * 0.2), -1);
      return 14;
    }
    tossPose(p, big, -1, w.t);
    return w.t < REL_T ? 30 : 16;
  }

  private remotePose(id: number, p: Pose): number | null {
    const r = this.remoteRel.get(id);
    if (!r) return null;
    const t = this.clock - r.t;
    if (t > FOLLOW_T) {
      this.remoteRel.delete(id);
      return null;
    }
    tossPose(p, r.big, -1, Math.max(0, t));
    return t < REL_T ? 30 : 16;
  }

  // ------------------------------------------------------------------ aim + launch

  private env(s: SimState): Env | null {
    if (!s.interior) return this.outEnv;
    const id = s.interior.id;
    if (this.inEnv?.room === id) return this.inEnv;
    const lay = this.o.interiors.layout(id);
    const col = (this.o.interiors as unknown as { entries: Map<string, { col: Collider }> }).entries.get(id)?.col;
    if (!lay || !col) return null;
    this.inEnv = indoorEnv(id, lay, col, this.o.interiors.scene);
    return this.inEnv;
  }

  /** where the local player is (interior-local inside) */
  private me(s: SimState): { x: number; y: number; z: number; yaw: number } {
    const it = s.interior;
    return it ? { x: it.x, y: it.y, z: it.z, yaw: it.yaw } : { x: s.player.x, y: s.player.y, z: s.player.z, yaw: s.player.yaw };
  }

  private launchPoint(s: SimState, k: ThrowKind, out: THREE.Vector3): THREE.Vector3 {
    const m = this.me(s);
    const handYaw = s.interior ? m.yaw : this.o.avatar.renderedYaw;
    const fx = -Math.sin(handYaw),
      fz = -Math.cos(handYaw);
    const big = THROW[k].big;
    if (!s.interior && !big) {
      this.o.crime.view.handPos(out, handYaw);
      // (render position ≈ sim position; keep it at shoulder height or above so it clears the body)
      out.y = Math.max(out.y, this.o.avatar.root.position.y + 1.45);
      out.x += fx * 0.2;
      out.z += fz * 0.2;
      return out;
    }
    const rx = -fz,
      rz = fx; // right
    const base = s.interior ? m.y : this.o.avatar.root.position.y;
    const bx = s.interior ? m.x : this.o.avatar.root.position.x,
      bz = s.interior ? m.z : this.o.avatar.root.position.z;
    return big ? out.set(bx + fx * 0.45, base + 1.95, bz + fz * 0.45) : out.set(bx + fx * 0.35 + rx * 0.18, base + 1.6, bz + fz * 0.35 + rz * 0.18);
  }

  /** nearest person in a narrow cone ahead (aim assist): NPCs + other players (same room inside) */
  private aimTarget(s: SimState, from: THREE.Vector3, yaw: number, range: number): THREE.Vector3 | null {
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    let best: THREE.Vector3 | null = null,
      bd = range;
    const consider = (tx: number, ty: number, tz: number) => {
      const dx = tx - from.x,
        dz = tz - from.z,
        d = Math.hypot(dx, dz);
      if (d < 1 || d > bd || (dx * fx + dz * fz) / d < 0.955) return;
      bd = d;
      best = (best ?? new THREE.Vector3()).set(tx, ty, tz);
    };
    if (s.interior) {
      for (const b of this.o.interiors.fight.people) if (!(b.fight && (b.fight.mode === "down" || b.fight.mode === "air"))) consider(b.x, b.y + b.h * 0.7, b.z);
    } else {
      for (const b of this.o.npcs.bodies) if (b.role && b.role !== "driver" && !(b.fight && b.fight.mode === "down")) consider(b.x, b.y + b.h * 0.7, b.z);
    }
    if (this.net) {
      const room = s.interior?.id ?? "";
      for (const [, r] of this.net.remotes.map) {
        const c = r.cur;
        if (!c || (c.interior || "") !== room || (!room && !r.visible)) continue;
        consider(c.x, c.y + 1.2, c.z);
      }
    }
    return best;
  }

  /** horizontal distance flown (point mass with drag) before coming down to height ty */
  private reach(from: THREE.Vector3, speed: number, elev: number, k: number, ty: number): number {
    let x = 0,
      y = from.y,
      vx = speed * Math.cos(elev),
      vy = speed * Math.sin(elev);
    for (let t = 0; t < 4; t += H * 2) {
      const sp = Math.hypot(vx, vy),
        f = 1 / (1 + k * sp * H * 2);
      vx *= f;
      vy = vy * f - G * H * 2;
      x += vx * H * 2;
      y += vy * H * 2;
      if (vy < 0 && y <= ty) return x;
    }
    return x;
  }

  /** launch velocity for a throw of k with charge c from `from` facing yaw (aim assist when someone's in the cone) */
  private velocity(s: SimState, k: ThrowKind, c: number, from: THREE.Vector3, yaw: number, out: THREE.Vector3): THREE.Vector3 {
    if (k === "snowball" && this.snowball && !s.interior) return this.snowball.velocity(s, c, from, yaw, out); // (snowball)
    const d = THROW[k];
    const speed = lerp(d.vmin, d.vmax, Math.pow(Math.min(1, c), 0.85));
    let elev = d.elev;
    let fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    const tgt = this.aimTarget(s, from, yaw, s.interior ? 14 : 28);
    if (tgt) {
      const dist = Math.hypot(tgt.x - from.x, tgt.z - from.z);
      fx = (tgt.x - from.x) / dist;
      fz = (tgt.z - from.z) / dist;
      // bisection on the elevation (low arc) for the range; out of reach: the longest throw (falls short)
      let lo = -0.35,
        hi = 0.75;
      if (this.reach(from, speed, hi, d.drag, tgt.y) < dist) elev = hi;
      else {
        for (let i = 0; i < 14; i++) {
          const mid = (lo + hi) / 2;
          if (this.reach(from, speed, mid, d.drag, tgt.y) < dist) lo = mid;
          else hi = mid;
        }
        elev = (lo + hi) / 2;
      }
    }
    out.set(fx * speed * Math.cos(elev), speed * Math.sin(elev), fz * speed * Math.cos(elev));
    if (!s.interior) {
      // the run-up carries into the throw (skiing past and lobbing a can)
      const p = s.player;
      if (Number.isFinite(p.vx) && Number.isFinite(p.vz)) {
        out.x += p.vx * 0.7;
        out.z += p.vz * 0.7;
      }
    }
    return out;
  }

  private fire(s: SimState, k: ThrowKind, charge: number): void {
    const env = this.env(s);
    if (!env) return;
    const m = this.me(s);
    const from = this.launchPoint(s, k, new THREE.Vector3());
    const v = this.velocity(s, k, charge, from, m.yaw, new THREE.Vector3());
    const wp = s.crime?.weapon;
    const hand = s.carry?.hand;
    const isDrink = k === "glass" || k === "can";
    if (isDrink) {
      if (!hand) return;
      this.o.commands.push({ type: "carry", cmd: { a: "toss" } });
    } else {
      if (!wp || wp.id !== k) return;
      this.o.commands.push({ type: "crime", cmd: { a: "toss" } });
    }
    // (snowball) src/snowball flies it (and tells the room)
    if (k === "snowball" && this.snowball && !s.interior && this.snowball.fire(s, from, v, charge)) {
      this.stats.thrown++;
      return;
    }
    const f = this.spawn(env, k, from, v, false);
    f.dur = isDrink ? 1 : (wp?.dur ?? 1);
    f.item = isDrink ? hand!.item : null;
    f.total = hand?.total ?? 4;
    this.stats.thrown++;
    this.lastFrom.copy(from);
    this.stats.last = { kind: k, x: from.x, z: from.z, dist: 0, speed: v.length() };
    audio.play("whoosh", { x: from.x, y: from.y, z: from.z }, { gain: 0.35 + 0.35 * charge, pitch: THROW[k].big ? 0.7 : 1.25 });
    this.net?.sendThrow(throwCode(k), from.x, from.y, from.z, v.x, v.y, v.z);
    // in a bar: a chair through the air (or a glass) is the start of a bar fight, hit or miss
    if (s.interior && (THROW[k].mass >= 1.5 || THROW[k].breaks === "glass")) this.o.interiors.fight.thrownIn();
    if (!this.hinted && THROW[k].big) {
      this.hinted = true;
      if (!s.interior) this.o.toast(`You hurl ${thrownName(k)} like a caber at the Highland Games. Lapland edition.`, "drunk");
    }
  }

  /** a thrown thing starts flying */
  private spawn(env: Env, k: ThrowKind, from: THREE.Vector3, v: THREE.Vector3, ghost: boolean): Flyer {
    const def = THROW[k];
    const model = thrownModel(k);
    const obj = model.obj;
    obj.position.copy(from);
    // in-hand orientation: long things point forward (javelin-ish), the chair goes over upright, the rest tilted
    const yaw = Math.atan2(-v.x, -v.z);
    Q1.setFromAxisAngle(UP, yaw);
    const long = k === "pole" || k === "ski" || k === "shovel" || k === "sign" || k === "baguette";
    Q2.setFromAxisAngle(V1.set(1, 0, 0), k === "chair" ? -0.3 : long ? -Math.PI / 2 + 0.25 : -1);
    obj.quaternion.copy(Q1).multiply(Q2);
    env.parent.add(obj);
    const h = model.half;
    const corners: THREE.Vector3[] = [];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) corners.push(new THREE.Vector3(sx * h.x, sy * h.y, sz * h.z));
    if (k === "snowball")
      (corners.length = 0),
        corners.push(
          new THREE.Vector3(0, -h.y, 0),
          new THREE.Vector3(0, h.y, 0),
          new THREE.Vector3(h.x, 0, 0),
          new THREE.Vector3(-h.x, 0, 0),
          new THREE.Vector3(0, 0, h.z),
          new THREE.Vector3(0, 0, -h.z),
        );
    // box inertia (half extents); a little lighter than solid so things tumble lively
    const m = def.mass;
    const Ix = (m / 3) * (h.y * h.y + h.z * h.z) * 0.8,
      Iy = (m / 3) * (h.x * h.x + h.z * h.z) * 0.8,
      Iz = (m / 3) * (h.x * h.x + h.y * h.y) * 0.8;
    // tumble end over end along the throw (top goes forward), plus a little deterministic yaw spin
    const hl = Math.hypot(v.x, v.z) || 1;
    const sp = Math.min(1, v.length() / def.vmax);
    const w = new THREE.Vector3(v.z / hl, 0, -v.x / hl).multiplyScalar(-def.spin * (0.4 + 0.6 * sp));
    w.y = ((throwCode(k) % 3) - 1) * 0.6;
    const f: Flyer = {
      kind: k,
      def,
      env,
      obj,
      half: h,
      corners,
      invI: new THREE.Vector3(1 / Ix, 1 / Iy, 1 / Iz),
      v: v.clone(),
      w,
      age: 0,
      phase: "fly",
      touched: false,
      calm: 0,
      restT: 0,
      sndT: 0,
      ghost,
      hit: new Set(),
      hitP: new Set(),
      dur: 1,
      item: null,
      total: 4,
      landed: false,
    };
    this.flyers.push(f);
    return f;
  }

  // ------------------------------------------------------------------ remote throws

  private remoteThrow(id: number, item: number, x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
    const k = throwFromCode(item);
    if (!k || !this.net) return;
    const s = this.o.getState();
    const r = this.net.remotes.map.get(id);
    const room = r?.cur?.interior || "";
    if (room !== (s.interior?.id ?? "")) return; // somewhere else
    const env = this.env(s);
    if (!env) return;
    if (!room && Math.hypot(x - s.player.x, z - s.player.z) > 250) return;
    this.spawn(env, k, V1.set(x, y, z), V2.set(vx, vy, vz), true);
    this.stats.remote++;
    this.remoteRel.set(id, { t: this.clock - REL_T, big: THROW[k].big });
    audio.play("whoosh", { x, y, z }, { gain: 0.45, pitch: THROW[k].big ? 0.7 : 1.25 });
  }

  // ------------------------------------------------------------------ per frame

  update(dt: number, paused: boolean): void {
    const s = this.o.getState();
    this.clock += dt;
    if (s !== this.stateRef) {
      // new game / loaded save: drop what was flying
      this.stateRef = s;
      for (const f of this.flyers) f.obj.removeFromParent();
      this.flyers.length = 0;
      this.wind = null;
      this.arc.hide();
      this.shards.clear();
    }
    const step = paused ? 0 : dt;
    // chairs picked up in a room come back when you leave it
    if (this.hiddenRoom && this.hiddenRoom !== (s.interior?.id ?? null)) this.restoreSeats();
    if (this.inEnv && this.inEnv.room !== s.interior?.id) {
      // flying / lying things in a room you left
      for (const f of this.flyers)
        if (f.env === this.inEnv) {
          f.obj.removeFromParent();
          f.phase = "gone";
        }
      this.inEnv = null;
    }
    this.windUpdate(s, step);
    if (step > 0) {
      this.acc = Math.min(this.acc + step, 0.1);
      while (this.acc >= H) {
        this.acc -= H;
        for (const f of this.flyers) if (f.phase === "fly") this.physics(s, f, H);
      }
      for (const f of this.flyers) {
        f.age += step;
        f.sndT -= step;
        if (f.phase === "rest") {
          f.restT += step;
          // the sim's ground weapon (src/player/crime.ts / this.indoor) takes over the mesh after a moment
          if ((f.landed && f.restT > 0.5) || f.restT > GHOST_KEEP) {
            f.obj.removeFromParent();
            f.phase = "gone";
          }
        }
      }
      this.flyers = this.flyers.filter((f) => f.phase !== "gone");
    }
    this.shards.update(step);
    this.puffs.update(step);
    this.drawIndoor(s);
    if (!this.hinted && !paused && this.held(s) && THROW[this.held(s)!].big) {
      this.hinted = true;
      this.o.toast("R: throw it (hold to wind up for more power).", "info");
    }
  }

  private windUpdate(s: SimState, dt: number): void {
    const w = this.wind;
    if (!w) {
      this.arc.hide();
      return;
    }
    w.t += dt;
    if (w.phase === "wind") {
      // knocked down / dropped it / sat down / went in or out: no throw
      if (this.held(s) !== w.kind) {
        this.wind = null;
        this.arc.hide();
        return;
      }
      w.charge = Math.min(1, w.charge + dt / THROW[w.kind].charge);
      // face where the camera looks while aiming
      const target = this.o.rig.yaw;
      const turn = (y: number) => {
        let d = target - y;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        return y + d * Math.min(1, dt * 10);
      };
      if (this.aimWithCamera) {
        if (s.interior) s.interior.yaw = turn(s.interior.yaw);
        else s.player.yaw = turn(s.player.yaw);
      }
      const env = this.env(s);
      if (env && dt > 0) {
        const from = this.launchPoint(s, w.kind, V3);
        const v = this.velocity(s, w.kind, w.charge, from, this.me(s).yaw, V4);
        this.arc.show(env, from, v, THROW[w.kind].drag, w.charge, this.clock);
      }
      return;
    }
    this.arc.hide();
    if (!w.fired && w.t >= REL_T) {
      w.fired = true;
      if (this.held(s) === w.kind) this.fire(s, w.kind, w.charge);
    }
    if (w.t >= FOLLOW_T) this.wind = null;
  }

  // ------------------------------------------------------------------ physics

  private physics(s: SimState, f: Flyer, h: number): void {
    const env = f.env;
    const p = f.obj.position,
      q = f.obj.quaternion,
      v = f.v,
      w = f.w;
    const def = f.def;
    const sp = v.length();
    v.multiplyScalar(1 / (1 + def.drag * sp * h));
    v.y -= G * h;
    w.multiplyScalar(1 / (1 + 0.2 * h));
    P0.copy(p);
    p.addScaledVector(v, h);
    const wl = w.length();
    if (wl > 1e-6) {
      Q1.setFromAxisAngle(V1.copy(w).divideScalar(wl), wl * h);
      q.premultiply(Q1).normalize();
    }
    f.age += 0; // (age advances per frame)
    // people first (while it's moving with some pace)
    if (!f.ghost && sp > 2.2 && this.hitPeople(s, f)) return;
    if (f.phase !== "fly") return;
    // walls / furniture / props / cars (the body as a ball of ~its half size)
    const rad = Math.min(0.32, Math.max(0.06, (f.half.x + f.half.z) * 0.5));
    V2.copy(p);
    const wall = env.wall(V2, rad, N1);
    if (wall) {
      N1.normalize();
      const vn = v.dot(N1);
      if (vn < 0) {
        const e = def.bounce * 0.8;
        if (this.breaks(f, -vn, false)) return this.shatter(f, N1);
        v.addScaledVector(N1, -(1 + e) * vn);
        // scrape: lose some speed along the wall, pick up a spin
        v.x *= 0.75;
        v.z *= 0.75;
        w.addScaledVector(V1.crossVectors(N1, v), 0.6);
        this.impact(f, -vn, wall.car ? "car" : "wall");
        f.touched = true;
      }
      p.x = V2.x;
      p.z = V2.z;
    }
    const ceil = env.ceil(p.x, p.z);
    if (p.y > ceil - 0.15 && v.y > 0) {
      v.y *= -0.3;
      p.y = ceil - 0.15;
    }
    // ground contacts at the corners
    let depth = 0,
      n = 0,
      iv = 0,
      soft = false,
      gy = 0;
    for (const c of f.corners) {
      R1.copy(c).applyQuaternion(q);
      const wx = p.x + R1.x,
        wy = p.y + R1.y,
        wz = p.z + R1.z;
      const g = env.floor(wx, wz, P0.y + R1.y + 0.02);
      const d = g - wy;
      if (d <= 0) continue;
      n++;
      gy = g;
      if (d > depth) depth = d;
      env.normal(wx, wz, N1);
      soft = env.soft(wx, wz) && g < env.floor(wx, wz, -1e9) + 0.01; // car roofs aren't snow
      // velocity of the contact point
      V3.crossVectors(w, R1).add(v);
      const vn = V3.dot(N1);
      if (vn >= 0) continue;
      iv = Math.max(iv, -vn);
      const e = soft ? 0.06 : -vn < 1 ? 0 : def.bounce;
      // normal impulse
      V4.crossVectors(R1, N1);
      applyInvI(f, V4);
      V5.crossVectors(V4, R1);
      const kn = 1 / def.mass + N1.dot(V5);
      const jn = (-(1 + e) * vn) / kn;
      v.addScaledVector(N1, jn / def.mass);
      V4.crossVectors(R1, N1).multiplyScalar(jn);
      w.add(applyInvI(f, V4));
      // friction (Coulomb, clamped to stopping the slide)
      V3.crossVectors(w, R1).add(v);
      const un = V3.dot(N1);
      V3.addScaledVector(N1, -un);
      const ut = V3.length();
      if (ut > 1e-4) {
        V3.divideScalar(ut);
        V4.crossVectors(R1, V3);
        applyInvI(f, V4);
        V5.crossVectors(V4, R1);
        const kt = 1 / def.mass + V3.dot(V5);
        const mu = soft ? Math.max(def.mu, 0.85) : def.mu;
        const jt = Math.min(mu * jn, ut / kt);
        v.addScaledVector(V3, -jt / def.mass);
        V4.crossVectors(R1, V3).multiplyScalar(-jt);
        w.add(applyInvI(f, V4));
      }
    }
    if (n > 0) {
      p.y += depth; // out of the ground
      if (iv > 0.6) {
        if (this.breaks(f, iv, soft)) return this.shatter(f, N1.set(0, 1, 0));
        if (!f.touched || iv > 2) this.impact(f, iv, soft ? "snow" : "ground", gy);
        // a heavy thing landing next to a table: the glasses on it fly
        if (env.indoor && def.mass >= 1.5 && iv > 3 && !f.ghost) this.o.interiors.fight.spillAt(p.x, p.z, v.x, v.z);
      }
      f.touched = true;
      // rolling resistance on the ground; snow holds things where they land
      const damp = soft ? 6 : 2.2;
      w.multiplyScalar(1 / (1 + damp * h));
      if (soft) {
        v.x *= 1 / (1 + 3 * h);
        v.z *= 1 / (1 + 3 * h);
      }
      // nearly still: bleed off the last wobble / roll so light things (cans) don't rock for ages
      if (v.length() < 0.4) w.multiplyScalar(1 / (1 + 4 * h));
      if (v.length() < 0.25 && w.length() < 1.6) f.calm += h;
      else f.calm = 0;
    } else f.calm = 0;
    // a falling thing that never comes down (out of the world) / tumbling forever: put it to rest
    const lost = p.y < env.floor(p.x, p.z, -1e9) - 5;
    if (f.calm > 0.3 || f.age > MAX_AGE || lost) this.settle(s, f, lost);
  }

  /** breaks on this impact? (glass on anything hard, a snowball on anything) */
  private breaks(f: Flyer, iv: number, soft: boolean): boolean {
    if (f.def.breaks === "snow") return iv > 0.5;
    if (f.def.breaks === "glass") return !soft && iv > 2.2;
    return false;
  }

  /** impact sounds (and a snow puff outdoors) */
  private impact(f: Flyer, iv: number, what: "ground" | "snow" | "wall" | "car" | "body", gy?: number): void {
    const p = f.obj.position;
    if (what === "snow" && iv > 1.5 && !f.env.indoor)
      this.puffs.spawn(p.x, p.z, Math.min(0.9, 0.2 + iv * 0.06 + f.def.mass * 0.05), f.v.x * 0.1, f.v.z * 0.1, gy);
    if (f.sndT > 0 && what !== "body") return;
    f.sndT = 0.07;
    const at = { x: p.x, y: p.y, z: p.z };
    const g = Math.min(1, 0.15 + iv / 7);
    if (what === "car") {
      audio.play("thump", at, { gain: g, pitch: 0.55 });
      audio.play("clunk", at, { gain: g * 0.7, pitch: 0.8 });
      return;
    }
    if (what === "body") {
      audio.play("thump", at, { gain: Math.min(1, 0.4 + iv / 8), pitch: 0.75 });
      audio.play("punch", at, { gain: Math.min(0.8, 0.2 + f.def.mass * 0.1), pitch: 0.9 });
    }
    if (what === "snow") {
      audio.play("thump", at, { gain: g * 0.6, pitch: 1.4 });
      if (f.def.snd === "snow" || f.def.mass < 1) return;
    }
    switch (f.def.snd) {
      case "wood":
        audio.play("woodKnock", at, { gain: g, pitch: 0.9 + Math.random() * 0.2 });
        break;
      case "metal":
        audio.play("clunk", at, { gain: g, pitch: 1.1 });
        break;
      case "plastic":
        audio.play("clack", at, { gain: g, pitch: 0.9 });
        break;
      case "soft":
        audio.play("thump", at, { gain: g * 0.8, pitch: f.kind === "chicken" ? 2 : 1.3 });
        if (f.kind === "chicken") audio.play("beep", at, { gain: 0.25, pitch: 0.55 });
        break;
      case "glass":
        audio.play("glass", at, { gain: g * 0.6, variant: 1 });
        break;
      case "can":
        audio.play("canClank", at, { gain: g });
        break;
      case "snow":
        audio.play("thump", at, { gain: g * 0.7, pitch: 1.7 });
        break;
    }
  }

  /** glass shatters / a snowball bursts / a chair breaks into kindling: it's gone */
  private shatter(f: Flyer, n: THREE.Vector3): void {
    const p = f.obj.position;
    const env = f.env;
    const floor = (x: number, z: number) => env.floor(x, z, p.y);
    if (f.def.breaks === "snow") {
      if (!env.indoor) this.puffs.spawn(p.x, p.z, 0.45, -n.x, -n.z, p.y);
      audio.play("thump", { x: p.x, y: p.y, z: p.z }, { gain: 0.5, pitch: 1.7 });
    } else if (f.def.breaks === "glass") {
      this.shards.burst(env.parent, floor, p.x, p.y, p.z, f.v, false, 14);
      audio.play(env.indoor ? "glass" : "shatter", { x: p.x, y: p.y, z: p.z }, { gain: 0.8 });
      if (env.indoor && !f.ghost) this.o.interiors.fight.thrownIn();
    } else {
      this.shards.burst(env.parent, floor, p.x, p.y, p.z, f.v, true, 10);
      audio.play("woodKnock", { x: p.x, y: p.y, z: p.z }, { gain: 1, pitch: 0.7 });
      audio.play("clatter", { x: p.x, y: p.y, z: p.z }, { gain: 0.6 });
    }
    this.stats.broke++;
    f.obj.removeFromParent();
    f.phase = "gone";
  }

  /** lands for good: the sim gets a weapon / an empty lying there (pick it up again) */
  private settle(s: SimState, f: Flyer, lost: boolean): void {
    f.phase = "rest";
    f.restT = 0;
    f.v.set(0, 0, 0);
    f.w.set(0, 0, 0);
    if (f.ghost || lost) {
      if (lost) f.restT = GHOST_KEEP;
      return;
    }
    this.stats.landed++;
    const p = f.obj.position,
      q = f.obj.quaternion;
    if (this.stats.last) this.stats.last.dist = Math.hypot(p.x - this.lastFrom.x, p.z - this.lastFrom.z);
    if (f.kind === "snowball") {
      f.restT = GHOST_KEEP;
      return;
    }
    const room = f.env.room;
    if (room && room !== s.interior?.id) return;
    if (f.kind === "glass" || f.kind === "can") {
      if (f.env.indoor || !f.item) {
        f.restT = GHOST_KEEP - 15; // indoors: the staff pick it up in a bit
        return;
      }
      const g = this.o.world.heightAt(p.x, p.z);
      this.o.commands.push({ type: "carry", cmd: { a: "tossLand", item: f.item, x: p.x, y: g, z: p.z, yaw: Math.atan2(-f.v.x, -f.v.z) || 0, total: f.total } });
      f.landed = true;
      return;
    }
    this.o.commands.push({
      type: "crime",
      cmd: { a: "tossLand", w: f.kind as WeaponId, x: p.x, y: p.y, z: p.z, q: [q.x, q.y, q.z, q.w], dur: f.dur, interior: room },
    });
    f.landed = true;
  }

  // ------------------------------------------------------------------ hitting people

  private hitPeople(s: SimState, f: Flyer): boolean {
    const p = f.obj.position,
      v = f.v;
    const hl = Math.hypot(v.x, v.z) || 1;
    const fx = v.x / hl,
      fz = v.z / hl;
    const sp = v.length();
    const mom = f.def.mass * sp;
    const rad = Math.min(0.4, Math.max(0.12, Math.max(f.half.x, f.half.y, f.half.z) * 0.6));
    const texts = hitTexts(f.kind);
    const mod: AttackMod = {
      range: 0,
      dmg: Math.max(0.3, Math.min(4, 0.25 + mom / 13)),
      push: Math.max(0.6, Math.min(5.5, 0.5 + mom / 11)),
      burst: texts[Math.floor(Math.random() * texts.length)],
    };
    let victim: Body | null = null,
      knocked = false,
      hitAny = false;
    if (f.env.indoor) {
      const r = this.o.interiors.fight.throwHit(p.x, p.y, p.z, fx, fz, mod, rad, f.hit);
      if (r?.hit) {
        victim = r.victim;
        knocked = r.knockedDown;
        hitAny = true;
      }
    } else {
      for (const b of this.o.npcs.bodies) {
        if ((!b.role && b.kind !== "wild") || b.role === "driver" || b.role === "game" || f.hit.has(b)) continue; // (hunt) small forest animals can be hit too (not a carcass)
        if (Math.abs(b.x - p.x) > 1.5 || Math.abs(b.z - p.z) > 1.5) continue;
        if (Math.hypot(b.x - p.x, b.z - p.z) > b.r + rad || p.y < b.y - 0.1 || p.y > b.y + b.h + 0.2) continue;
        if (b.fight && (b.fight.mode === "down" || b.fight.mode === "air")) continue;
        f.hit.add(b);
        const r = this.o.npcs.hitBody(b, fx, fz, mod);
        if (!r.hit) continue;
        victim = b;
        knocked = r.knockedDown;
        hitAny = true;
        break;
      }
    }
    if (victim) f.hit.add(victim);
    // other players (outdoors / the same room): the validated hit path
    if (!hitAny && this.net) {
      const room = s.interior?.id ?? "";
      for (const [id, r] of this.net.remotes.map) {
        const c = r.cur;
        if (!c || f.hitP.has(id) || (c.interior || "") !== room) continue;
        if (!room && (!r.visible || (c.mode !== "walk" && c.mode !== "ski" && c.mode !== "crashed"))) continue;
        if (Math.hypot(c.x - p.x, c.z - p.z) > 0.4 + rad || p.y < c.y - 0.1 || p.y > c.y + 2.0) continue;
        f.hitP.add(id);
        this.net.throwHit(id, hitWeapon(f.kind));
        this.o.npcs.pow(mod.burst, c.x, c.y + 1.9, c.z, f.def.mass >= 1.5);
        if (room) this.o.interiors.fight.thrownIn();
        this.stats.playerHits++;
        hitAny = true;
        break;
      }
    }
    if (!hitAny) return false;
    this.stats.hits++;
    this.impact(f, sp, "body");
    if (victim) {
      // a line from the victim, and it counts like a punch (or worse) with the poliisi / the bar
      const heavy = f.def.mass >= 1.5;
      // (indoors the bar-fight engine already has them shout / groan)
      if (!f.env.indoor && victim.kind !== "deer" && victim.kind !== "bear" && victim.kind !== "moose" && victim.kind !== "wild" && Math.random() < 0.7) {
        const line = heavy ? HEAVY_LINES[Math.floor(Math.random() * HEAVY_LINES.length)] : LIGHT_LINES[Math.floor(Math.random() * LIGHT_LINES.length)];
        this.o.npcs.say(line, victim.x, victim.y + victim.h + 0.3, victim.z);
      }
      const animal = victim.kind === "bear" || victim.kind === "moose" || victim.kind === "wild"; // (hunt) src/player/hunting.ts judges a wild animal
      if (!animal) {
        const heat = f.kind === "glass" || f.kind === "can" ? 4 : WEAPONS[f.kind as WeaponId].heat;
        if (heat > 0)
          this.o.commands.push({
            type: "crime",
            cmd: {
              a: "heat",
              amount: heat,
              reason: `throwing ${f.kind === "glass" || f.kind === "can" ? "drinks" : WEAPONS[f.kind as WeaponId].a.replace(/^an? /, "")} at people`,
            },
          });
        if (f.env.indoor && s.interior) {
          const venueId = s.interior.id.split(":")[0];
          const venueName = this.o.world.features.venues.find((q) => q.id === venueId)?.name ?? null;
          this.o.commands.push({
            type: "brawl",
            cmd: { a: "landed", hit: true, knockedDown: knocked, deer: false, venueId, venueName, indoor: true, weapon: true },
          });
        } else {
          const vn = this.o.world.venueNear(s.player.x, s.player.z, 28);
          const bar = vn && (vn.kind === "bar" || vn.kind === "club" || vn.kind === "restaurant");
          this.o.commands.push({
            type: "brawl",
            cmd: {
              a: "landed",
              hit: true,
              knockedDown: knocked,
              deer: victim.kind === "deer",
              venueId: bar ? vn.id : null,
              venueName: bar ? vn.name : null,
              weapon: true,
            },
          });
        }
      }
    }
    // glass breaks on people; anything else drops off them
    if (f.def.breaks) {
      this.shatter(f, N1.set(-fx, 0, -fz));
      return true;
    }
    if (f.kind !== "glass" && f.kind !== "can" && WEAPONS[f.kind as WeaponId].breakText) {
      f.dur--;
      if (f.dur <= 0) {
        this.o.toast(WEAPONS[f.kind as WeaponId].breakText!, "drunk");
        this.shatter(f, N1.set(-fx, 0, -fz));
        return true;
      }
    }
    v.x *= -0.2;
    v.z *= -0.2;
    v.y = Math.max(v.y * 0.3, 0.8);
    f.w.multiplyScalar(0.5).addScaledVector(V1.set(-fz, 0, fx), 3);
    return false;
  }

  // ------------------------------------------------------------------ indoors: weapons on the floor, hidden chairs

  private indoorNear(s: SimState): { id: number; w: WeaponId } | null {
    const it = s.interior;
    if (!it || it.seat >= 0 || (s.brawl?.downT ?? 0) > 0 || s.brawl?.eject) return null;
    if (s.carry?.hand && s.carry.hand.sips > 0) return null;
    let best: { id: number; w: WeaponId } | null = null,
      bd = 1.4;
    for (const g of s.crime?.ground ?? []) {
      if (g.interior !== it.id) continue;
      const d = Math.hypot(g.x - it.x, g.z - it.z);
      if (d < bd) {
        bd = d;
        best = g;
      }
    }
    return best;
  }

  private drawIndoor(s: SimState): void {
    const room = s.interior?.id ?? null;
    const list = room ? (s.crime?.ground ?? []).filter((g) => g.interior === room && g.q && g.y !== undefined) : [];
    const key = room + ":" + list.map((g) => g.id).join(",");
    if (key === this.indoorKey) return;
    this.indoorKey = key;
    const keep = new Set(list.map((g) => g.id));
    for (const [id, o] of this.indoorObjs)
      if (!keep.has(id)) {
        o.removeFromParent();
        this.indoorObjs.delete(id);
      }
    for (const g of list)
      if (!this.indoorObjs.has(g.id)) {
        const o = placeThrown(g.w, g.x, g.y!, g.z, g.q!);
        this.indoorGroup.add(o);
        this.indoorObjs.set(g.id, o);
      }
  }

  /** a chair / stool picked up off its spot: cut it out of the room's merged furniture mesh */
  private hideSeat(seat: number): void {
    const s = this.o.getState();
    const id = s.interior?.id;
    if (!id) return;
    const lay = this.o.interiors.layout(id);
    const st = lay?.seats[seat];
    if (!st) return;
    const root = this.o.interiors.scene.children.find((c) => c.name === `interior-${id}`);
    if (!root) return;
    const env = this.env(s);
    const fl = env ? env.floor(st.x, st.z, -1e9) : 0;
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || (o.name !== "interior-solid" && o.name !== "interior-glass")) return;
      const geo = o.geometry as THREE.BufferGeometry;
      const pos = geo.getAttribute("position") as THREE.BufferAttribute;
      const inside = (i: number) => Math.hypot(pos.getX(i) - st.x, pos.getZ(i) - st.z) < 0.36 && pos.getY(i) < fl + 1.02 && pos.getY(i) > fl - 0.05;
      if (!this.hidden.has(geo))
        this.hidden.set(geo, { index: geo.index ? geo.index.clone() : null, pos: geo.index ? null : (pos.array as Float32Array).slice() });
      if (geo.index) {
        const idx = geo.index;
        const keep: number[] = [];
        for (let t = 0; t < idx.count; t += 3) {
          const a = idx.getX(t),
            b = idx.getX(t + 1),
            c = idx.getX(t + 2);
          if (inside(a) && inside(b) && inside(c)) continue;
          keep.push(a, b, c);
        }
        if (keep.length !== idx.count) geo.setIndex(keep);
      } else {
        for (let t = 0; t < pos.count; t += 3) {
          if (!(inside(t) && inside(t + 1) && inside(t + 2))) continue;
          for (let k = 0; k < 3; k++) pos.setXYZ(t + k, pos.getX(t), -50, pos.getZ(t));
        }
        pos.needsUpdate = true;
      }
    });
    this.hiddenRoom = id;
  }

  private restoreSeats(): void {
    for (const [geo, orig] of this.hidden) {
      if (orig.index) geo.setIndex(orig.index);
      else if (orig.pos) {
        const pos = geo.getAttribute("position") as THREE.BufferAttribute;
        (pos.array as Float32Array).set(orig.pos);
        pos.needsUpdate = true;
      }
    }
    this.hidden.clear();
    this.hiddenRoom = null;
  }

  // ------------------------------------------------------------------ debug / tests

  /** window.__leviThrow.debug() */
  debug(): {
    wind: string | null;
    charge: number;
    flying: { kind: string; phase: string; x: number; y: number; z: number; speed: number; age: number; ghost: boolean }[];
    stats: ThrowGlue["stats"];
  } {
    return {
      wind: this.wind?.phase ?? null,
      charge: Math.round((this.wind?.charge ?? 0) * 100) / 100,
      flying: this.flyers.map((f) => ({
        kind: f.kind,
        phase: f.phase,
        x: +f.obj.position.x.toFixed(2),
        y: +f.obj.position.y.toFixed(2),
        z: +f.obj.position.z.toFixed(2),
        speed: +f.v.length().toFixed(2),
        age: +f.age.toFixed(2),
        ghost: f.ghost,
      })),
      stats: this.stats,
    };
  }
}
