/**
 * Brown bears (karhu). They should be asleep until April, so an encounter is rare: a bear woken from its
 * den by snowmobiles or bad luck, wandering grumpily through the forest away from the village.
 *
 * Behaviour follows the real advice:
 *  - it notices you at ~40 m, stands up and huffs (it is trying to work out what you are)
 *  - stay calm / back away slowly / talk to it calmly -> it loses interest and leaves
 *  - run -> it chases (~9 m/s: faster than you on foot, slower than a snowmobile)
 *  - if it reaches you: one swipe knocks you down (sim getHit, by "bear"; no gore). Playing dead
 *    (staying down / not moving / The Worm emote) makes it sniff you and wander off
 *  - a loud noise (car horn, shouting, an engine coming at it) scares it off
 *  - punches are useless; weapons / projectiles (AttackMod.dmg via npcs.hitBody) wear down hp + fear
 *  - a car hit sends it rolling (a ~250 kg animal), then it leaves at speed
 * Bears are local NPCs (no network state), drawn as a few vertex-coloured meshes like the reindeer.
 * The game-side glue (player speed, vehicle, horn, emotes, toasts) is src/player/bearGlue.ts.
 */
import * as THREE from "three";
import { rollWeight } from "./gameWeight";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { World } from "../types";
import { lodFor, unseen, type Body, type BodyReact, type Ctx } from "./common";
import type { PlayerHit } from "./fight";
import { angDiff, clamp, Rng } from "./rng";
import { forestRegistry } from "../world/trees";
import { animalMove, navBusy, navFace, type NavMem } from "./animalNav";
import { audio } from "../audio";
import { wx } from "../weather/state";
import { FEED_AT, FEED_NOTICE } from "../bait/rules";

export const BEAR_INTERVAL_MIN: [number, number] = [5, 9];
export const BEAR_NIGHT_RATE = 0.5;
export const BEAR_VILLAGE = { x: -1450, z: -1800, r: 450 };
const NOTICE = 40;
export const BEAR_BLIPS: { x: number; z: number }[] = [];
/** a hung bait (src/bait): a bear that wanders walks to it, eats for `left` seconds and then leaves */
export interface BearBait {
  x: number;
  z: number;
  left: number;
}
const CHASE_SPEED = 9;
/** weapon damage that kills a bear: ~2-3 rifle hits (GUNS rifle dmg 6, less at range), 4-5 pistol rounds */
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

/** where another player's bear was last heard, for the copy to move toward */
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
  /** gait phase (radians) */
  phase: number;
  /** current animation blends 0..1 */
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
  meshes: BearMeshes;
}

interface BearMeshes {
  root: THREE.Group;
  hip: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  legs: THREE.Object3D[];
}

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
  if (!m) throw new Error("bear merge failed");
  return m;
}
const FUR = 0x6b4a30,
  FUR_D = 0x4d3322,
  FUR_L = 0x8c6644,
  MUZZLE = 0xa8835e,
  NOSE = 0x141010,
  CLAW = 0xcfc4b0;
const HIP_Y = 0.68,
  HIP_Z = 0.42;

function shag(g: THREE.BufferGeometry, amp: number, tipLight = 0.18): THREE.BufferGeometry {
  const p = g.getAttribute("position") as THREE.BufferAttribute;
  const n = g.getAttribute("normal") as THREE.BufferAttribute;
  const c = g.getAttribute("color") as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
    const r = h - Math.floor(h);
    const d = (r - 0.35) * amp;
    p.setXYZ(i, x + n.getX(i) * d, y + n.getY(i) * d, z + n.getZ(i) * d);
    const k = 1 + (r - 0.5) * tipLight * 2 + Math.max(0, n.getY(i)) * 0.08;
    c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}
function torsoGeo(): THREE.BufferGeometry {
  const body = prep(new THREE.CapsuleGeometry(0.4, 0.85, 6, 14), FUR)
    .rotateX(Math.PI / 2)
    .scale(0.95, 1.08, 1)
    .translate(0, 0.06, -0.52);
  const rump = prep(new THREE.SphereGeometry(0.4, 12, 9), FUR)
    .scale(1.0, 0.92, 1.05)
    .translate(0, 0.06, -0.06);
  const hump = prep(new THREE.SphereGeometry(0.34, 12, 9), FUR_L)
    .scale(0.92, 0.95, 1.35)
    .translate(0, 0.32, -0.86);
  const chest = prep(new THREE.SphereGeometry(0.34, 10, 8), FUR_D)
    .scale(0.92, 1.1, 0.85)
    .translate(0, -0.04, -0.98);
  const belly = prep(new THREE.SphereGeometry(0.32, 10, 7), FUR_D)
    .scale(0.85, 0.62, 1.7)
    .translate(0, -0.2, -0.5);
  const neck = prep(new THREE.CylinderGeometry(0.22, 0.3, 0.42, 10, 2), FUR)
    .rotateX(Math.PI / 2 - 0.35)
    .translate(0, 0.2, -1.12);
  const ruff = prep(new THREE.SphereGeometry(0.27, 10, 7), FUR_L)
    .scale(1.05, 0.9, 0.8)
    .translate(0, 0.14, -1.14);
  const tail = prep(new THREE.SphereGeometry(0.06, 6, 5), FUR_D)
    .scale(1, 0.8, 1.3)
    .translate(0, 0.2, 0.32);
  return shag(merge([body, rump, hump, chest, belly, neck, ruff, tail]), 0.045);
}
function headGeo(): THREE.BufferGeometry {
  const skull = prep(new THREE.SphereGeometry(0.21, 12, 9), FUR)
    .scale(1.12, 0.85, 1.05)
    .translate(0, 0.03, -0.1);
  const cheeks = prep(new THREE.SphereGeometry(0.18, 10, 7), FUR_L)
    .scale(1.35, 0.78, 0.85)
    .translate(0, -0.06, -0.1);
  const brow = prep(new THREE.SphereGeometry(0.12, 8, 6), FUR)
    .scale(1.4, 0.55, 0.9)
    .translate(0, 0.1, -0.24);
  const snout = prep(new THREE.CylinderGeometry(0.065, 0.12, 0.3, 10, 2), MUZZLE)
    .rotateX(-Math.PI / 2 - 0.12)
    .translate(0, -0.06, -0.38);
  const jaw = prep(new THREE.SphereGeometry(0.08, 8, 6), FUR_D)
    .scale(1, 0.55, 2.0)
    .translate(0, -0.13, -0.33);
  const nose = prep(new THREE.SphereGeometry(0.048, 8, 6), NOSE)
    .scale(1.3, 0.85, 0.9)
    .translate(0, -0.04, -0.54);
  const parts = [skull, cheeks, brow, snout, jaw, nose];
  for (const s of [-1, 1]) {
    parts.push(
      prep(new THREE.SphereGeometry(0.06, 7, 5), FUR_D)
        .scale(1, 1, 0.5)
        .rotateZ(s * 0.5)
        .translate(s * 0.2, 0.14, 0.0),
    );
    parts.push(prep(new THREE.SphereGeometry(0.018, 5, 4), NOSE).translate(s * 0.095, 0.06, -0.27));
  }
  return shag(merge(parts), 0.02, 0.12);
}
function legGeo(top: number, bot: number, len: number, front: boolean): THREE.BufferGeometry {
  const upper = prep(new THREE.SphereGeometry(top * 1.25, 10, 7), FUR)
    .scale(1, 1.6, 1.15)
    .translate(0, -len * 0.18, 0.02);
  const leg = prep(new THREE.CylinderGeometry(top, bot, len, 10, 3), FUR_D).translate(0, -len / 2, 0);
  const paw = prep(new THREE.SphereGeometry(bot * 1.3, 9, 6), FUR_D)
    .scale(1.05, 0.5, front ? 1.45 : 1.75)
    .translate(0, -len + 0.03, -0.06);
  const parts = [shag(merge([upper, leg]), 0.04), paw];
  const cl = front ? 0.1 : 0.06;
  for (let k = -2; k <= 2; k++)
    parts.push(
      prep(new THREE.ConeGeometry(0.012, cl, 4), CLAW)
        .rotateX(-Math.PI / 2 - 0.5)
        .translate(k * 0.032, -len + 0.0, -0.2 - (front ? 0.02 : 0)),
    );
  return merge(parts);
}
const FRONT_LEN = 0.62,
  HIND_LEN = 0.62;

let GEO: { torso: THREE.BufferGeometry; head: THREE.BufferGeometry; front: THREE.BufferGeometry; hind: THREE.BufferGeometry; mat: THREE.Material } | null =
  null;
function makeMeshes(): BearMeshes {
  GEO ??= {
    torso: torsoGeo(),
    head: headGeo(),
    front: legGeo(0.13, 0.1, FRONT_LEN, true),
    hind: legGeo(0.16, 0.11, HIND_LEN, false),
    mat: new THREE.MeshLambertMaterial({ vertexColors: true }),
  };
  const g = GEO;
  const root = new THREE.Group();
  root.name = "bear";
  const hip = new THREE.Group();
  hip.position.set(0, HIP_Y, HIP_Z);
  root.add(hip);
  const torso = new THREE.Group();
  hip.add(torso);
  torso.add(new THREE.Mesh(g.torso, g.mat));
  const head = new THREE.Group();
  head.position.set(0, 0.22, -1.2);
  head.add(new THREE.Mesh(g.head, g.mat));
  torso.add(head);
  const legs: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const l = new THREE.Group();
    l.position.set(s * 0.22, -0.06, -0.86);
    l.add(new THREE.Mesh(g.front, g.mat));
    torso.add(l);
    legs.push(l);
  }
  for (const s of [-1, 1]) {
    const l = new THREE.Group();
    l.position.set(s * 0.24, 0, 0);
    l.add(new THREE.Mesh(g.hind, g.mat));
    hip.add(l);
    legs.push(l);
  }
  root.traverse((o) => {
    o.frustumCulled = false;
    (o as THREE.Mesh).castShadow = false;
  });
  root.visible = false;
  return { root, hip, torso, head, legs };
}

const V = new THREE.Vector3();
const SWIPE_LINES = [
  "The bear swats you into the snow, like a mosquito that talked back.",
  "One swipe. You are now horizontal. Stay that way, it's a good look on you.",
  "The bear explains its position with one paw. You are persuaded.",
];

export class Bears {
  readonly group = new THREE.Group();
  readonly list: Bear[] = [];
  /** other players' bears (src/npcshare): drawn like the others, never stepped, never in the bodies */
  readonly mirrors: Bear[] = [];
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
  lastSense: BearSense | null = null;
  readonly stats = { spawned: 0, swipes: 0, chases: 0, scared: 0, leftCalm: 0 };
  debugPose: "stand" | "sit" | "walk" | "run" | "swipe" | "down" | "sniff" | null = null;

  constructor(
    private world: World,
    seed: number,
  ) {
    this.rng = new Rng(seed);
    this.group.name = "bears";
    this.nextT = this.rng.range(BEAR_INTERVAL_MIN[0], BEAR_INTERVAL_MIN[1]) * 60;
    for (let i = 0; i < MAX_BEARS; i++) {
      const meshes = makeMeshes();
      this.group.add(meshes.root);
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
        meshes,
      };
      b.react = this.reactFor(b);
      b.onTalk = () => {
        if (b.state === "watch" || b.state === "alert") b.calm += 2.5;
      };
      this.list.push(b);
    }
    for (let i = 0; i < MAX_MIRRORS; i++) {
      const meshes = makeMeshes();
      this.group.add(meshes.root);
      meshes.root.visible = false;
      this.mirrors.push({ ...this.list[0], active: false, meshes, react: undefined, onTalk: undefined });
      this.aims.push({ key: -1, x: 0, y: 0, z: 0, yaw: 0, age: 0 });
    }
  }

  /** Another player's bear `key` is at x/y/z (m), facing yaw, at v m/s, in a BEAR_STATES code, at scale. False when every copy is taken. */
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
      b.meshes.root.scale.setScalar(clamp(scale, 0.6, 1.8));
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

  /** stop drawing another player's bear `key` */
  unmirror(key: number): void {
    const i = this.aims.findIndex((a) => a.key === key);
    if (i < 0) return;
    this.aims[i].key = -1;
    this.mirrors[i].active = false;
    this.mirrors[i].meshes.root.visible = false;
  }

  /** the copies' keys and positions, for the caller to drop the ones it stopped hearing about */
  eachMirror(fn: (key: number, b: Bear, age: number) => void): void {
    for (let i = 0; i < MAX_MIRRORS; i++) if (this.aims[i].key >= 0) fn(this.aims[i].key, this.mirrors[i], this.aims[i].age);
  }

  /** a copy moves toward its last pose (extrapolated along its heading) and takes the state's posture */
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
    b.yaw += angDiff(a.yaw, b.yaw) * k;
    const s = b.state;
    const j = Math.min(1, dt * 3);
    b.rear += ((s === "swipe" ? 0.55 : s === "alert" ? 1 : 0) - b.rear) * j;
    b.sit += ((s === "sit" ? 1 : 0) - b.sit) * j;
    b.roll += ((s === "down" || s === "killed" ? 1 : 0) - b.roll) * Math.min(1, dt * 5);
    b.headPitch += ((s === "sniff" ? 0.75 : 0) - b.headPitch) * j;
    b.swipeT = s === "swipe" ? (Math.max(0, b.swipeT) + dt / 0.95) % 1 : -1;
    b.st += dt;
    b.phase = (b.phase + (b.v * dt * Math.PI * 2) / (b.v > 2.5 ? 3.2 : 2)) % (Math.PI * 200);
  }

  get activeCount(): number {
    let n = 0;
    for (const b of this.list) if (b.active) n++;
    return n;
  }

  /** A loud noise at (x, z), heard by bears within r metres (car horn, shouting). */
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
    b.meshes.root.visible = false;
    const w = rollWeight("bear");
    b.kg = w.kg;
    b.meshes.root.scale.setScalar(1 + (w.size - 1) * 1.2);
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
    let fx = -Math.sin(c.pyaw),
      fz = -Math.cos(c.pyaw);
    if (c.pmode === "drive") {
      fx = c.px - c.cam.x;
      fz = c.pz - c.cam.z;
      const l = Math.hypot(fx, fz) || 1;
      fx /= l;
      fz /= l;
    }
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
        } else this.wildT = this.nextT - 5; // try again in a few seconds
      }
    }
    const noises = this.noises;
    for (const b of this.list) {
      if (!b.active) continue;
      if (dt > 0) this.step(c, b, sense, noises);
      if (!b.active) continue;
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
      b.phase = (b.phase + (b.v * dt * Math.PI * 2) / (b.v > 4 ? 3.2 : 1.5)) % (Math.PI * 200);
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

    let want = 0;
    let face = b.yaw;
    let turn = 3;
    let rearT = 0,
      sitT = 0;
    let hp = 0,
      hy = 0;
    switch (b.state) {
      case "killed": {
        want = 0;
        if (b.st > 900 || (b.st > 150 && d > 120 && unseen(c, b.x, b.y, b.z))) b.active = false;
        break;
      }
      case "wander": {
        const bt = this.bait;
        if (bt) {
          b.tx = bt.x;
          b.tz = bt.z;
        }
        const feeding = !!bt && Math.hypot(bt.x - b.x, bt.z - b.z) < FEED_AT;
        if (feeding && bt) {
          bt.left -= dt;
          face = Math.atan2(-(bt.x - b.x), -(bt.z - b.z));
          hp = 0.75 + Math.sin(b.life * 2.1) * 0.12;
          if (bt.left <= 0) {
            this.bait = null;
            this.setState(b, "leave");
          } else if (d < FEED_NOTICE && reachable && !inside) {
            this.setState(b, "alert");
            audio.play("breath", b, { gain: 1.4, pitch: 0.35 });
            this.onEvent?.("notice", b);
          }
          break;
        }
        const tdx = b.tx - b.x,
          tdz = b.tz - b.z;
        if (!bt && Math.hypot(tdx, tdz) < 4) {
          const a = b.yaw + r.range(-1.2, 1.2);
          b.tx = b.x - Math.sin(a) * 40;
          b.tz = b.z - Math.cos(a) * 40;
        }
        face = Math.atan2(-(b.tx - b.x), -(b.tz - b.z)) + Math.sin(b.life * 0.3) * 0.4;
        want = 1.3;
        hp = 0.35 + Math.sin(b.life * 0.7) * 0.15;
        hy = Math.sin(b.life * 0.5) * 0.3;
        if (b.st > 12 && r.chance(dt * 0.05)) this.setState(b, "sit");
        if (d < (bt ? FEED_NOTICE : NOTICE) && reachable && !inside) {
          this.setState(b, "alert");
          audio.play("breath", b, { gain: 1.4, pitch: 0.35 });
          this.onEvent?.("notice", b);
        }
        break;
      }
      case "sit": {
        sitT = 1;
        hy = Math.sin(b.life * 0.4) * 0.5;
        hp = -0.1;
        if (b.st > 6) this.setState(b, "wander");
        if (d < NOTICE * 0.8 && reachable) {
          this.setState(b, "alert");
          audio.play("breath", b, { gain: 1.4, pitch: 0.35 });
          this.onEvent?.("notice", b);
        }
        break;
      }
      case "alert": {
        face = toYaw;
        rearT = b.st < 2.6 ? 1 : 0;
        hp = -0.25 + Math.sin(b.st * 5) * 0.08;
        if (b.st > 1.2 && b.st - dt <= 1.2) audio.play("breath", b, { gain: 1.4, pitch: 0.3 });
        if (pspeed > 4.2 && !veh && d < 45 && b.st > 0.6) this.setState(b, "chase");
        else if (b.st > 3.2) this.setState(b, "watch");
        break;
      }
      case "watch": {
        face = toYaw;
        turn = 2;
        hy = Math.sin(b.st * 0.9) * 0.25;
        hp = -0.1 + Math.sin(b.st * 3) * 0.05;
        if (!reachable) b.calm += dt * 1.5;
        if (pspeed > 4.2 && !veh && d < 45) {
          this.setState(b, "chase");
          break;
        }
        if (vr < -0.5 && d < 25) {
          b.calm = Math.max(0, b.calm - dt * 2);
          if (d < 9) {
            this.setState(b, "chase");
            break;
          }
        } else if (vr > 0.25 && pspeed < 4) b.calm += dt * 1.6;
        else if (pspeed < 0.4) b.calm += dt;
        else b.calm += dt * 0.4;
        if (b.calm > 3.5) sitT = 0.4;
        if (b.calm > 7 || d > 70 || b.st > 40) {
          this.setState(b, "leave");
          this.stats.leftCalm++;
          this.onEvent?.("calmLeave", b);
        }
        break;
      }
      case "chase": {
        const hurt = b.wound >= 1.5;
        if (!reachable || d > (hurt ? 110 : 65) || b.st > (hurt ? 45 : 22)) {
          this.setState(b, "leave");
          break;
        }
        face = toYaw;
        turn = 5;
        const deep = !c.world.isOnRoad(b.x, b.z) && !c.world.pisteAt(b.x, b.z);
        want = CHASE_SPEED * (deep ? 0.92 : 1.05) * (hurt ? 1.15 : 1);
        hp = 0.15;
        if (s.down || s.playingDead) {
          if (d < 2.5) this.setState(b, "sniff");
        } else if (d < 1.9) this.startSwipe(b);
        break;
      }
      case "swipe": {
        face = toYaw;
        turn = 4;
        want = d > 1.5 ? 2 : 0;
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
        break;
      }
      case "sniff": {
        if (d > 1.7) {
          want = 1.1;
          face = toYaw;
        } else {
          face = toYaw + 0.5;
        }
        hp = 0.75 + Math.sin(b.st * 6) * 0.1;
        hy = Math.sin(b.st * 1.3) * 0.4;
        const still = s.down || s.playingDead || pspeed < 0.35;
        if (still) b.dead += dt;
        if (!reachable) {
          this.setState(b, "leave");
          break;
        }
        if (!still && d < 6 && b.st > 1) {
          if (pspeed > 4.2 && r.chance(0.5)) this.setState(b, "chase");
          else if (b.swipes < 3 && r.chance(0.55 - b.swipes * 0.12)) this.startSwipe(b);
          else {
            this.setState(b, "leave");
            this.onEvent?.("calmLeave", b);
          }
          break;
        }
        if (b.st > 6 || (d > 12 && b.st > 2)) {
          this.setState(b, "leave");
          this.onEvent?.(b.dead > 3 ? "deadLeave" : "calmLeave", b);
        }
        break;
      }
      case "leave": {
        face = Math.atan2(dx, dz) + Math.sin(b.life * 0.4) * 0.3;
        turn = 1.5;
        want = 1.5;
        hp = 0.3;
        if (b.st > 25 && d > 60 && unseen(c, b.x, b.y, b.z)) b.active = false;
        if (b.st > 3 && d < 6 && vr < -1 && reachable) this.setState(b, "watch");
        break;
      }
      case "flee": {
        face = Math.atan2(dx, dz);
        turn = 4;
        want = 10;
        hp = 0.1;
        if (b.st > 6 && d > 70 && unseen(c, b.x, b.y, b.z)) b.active = false;
        if (b.st > 30) this.setState(b, "leave");
        break;
      }
      case "down": {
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
        break;
      }
    }
    if (!b.active) return;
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
    const stride = b.v > 4 ? 3.2 : 1.5;
    b.phase = (b.phase + (b.v * dt * Math.PI * 2) / stride) % (Math.PI * 200);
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
    for (const b of (this.drawn ??= [...this.list, ...this.mirrors])) {
      const m = b.meshes;
      if (!b.active || lodFor(c, b.x, b.y, b.z, 420) < 0) {
        m.root.visible = false;
        continue;
      }
      m.root.visible = true;
      if (Math.hypot(b.x - c.px, b.z - c.pz) < 60 && b.state !== "killed") BEAR_BLIPS.push({ x: b.x, z: b.z });
      const t = c.time;
      const fx = -Math.sin(b.yaw),
        fz = -Math.cos(b.yaw);
      const w = this.world;
      const pitch = clamp(Math.atan2(w.heightAt(b.x + fx, b.z + fz) - w.heightAt(b.x - fx, b.z - fz), 2), -0.45, 0.45);
      const run = clamp((b.v - 2.5) / 4, 0, 1);
      const walk = clamp(b.v / 1.2, 0, 1);
      const ph = b.phase;
      const rock = Math.sin(ph) * 0.1 * run;
      const bob = Math.abs(Math.sin(ph)) * 0.08 * run + Math.abs(Math.sin(ph * 2)) * 0.015 * walk * (1 - run);
      m.root.position.set(b.x, b.y + bob + b.roll * 0.12, b.z);
      m.root.rotation.set(pitch * (1 - b.rear * 0.8) * (1 - b.roll), b.yaw, b.roll * 1.45 * b.rollSide, "YXZ");
      const breathe = Math.sin(t * 1.6) * 0.012;
      const rear = Math.max(b.rear, b.sit * 0.62);
      m.hip.position.y = HIP_Y - b.sit * 0.4 - b.roll * 0.1;
      m.torso.rotation.set(rear * 1.38 + rock + breathe, 0, Math.sin(ph * 0.5) * 0.04 * walk * (1 - run));
      m.torso.scale.setScalar(1 + breathe * 0.5);
      m.head.rotation.set(-rear * 1.12 - b.headPitch + (b.state === "swipe" ? 0.25 : 0), b.headYaw, 0, "YXZ");
      const amp = 0.38 * walk * (1 - run) + 0.85 * run;
      const off = [0, Math.PI, Math.PI * 0.5, Math.PI * 1.5];
      const offR = [0, 0.5, Math.PI, Math.PI + 0.5];
      for (let k = 0; k < 4; k++) {
        const o = off[k] * (1 - run) + offR[k] * run;
        let a = Math.sin(ph + o) * amp;
        if (k < 2) {
          a += -b.rear * 1.03 * (1 - b.sit);
          if (b.sit > 0.01) a += -b.sit * 0.62 * 1.38;
          if (b.rear > 0.5 && b.state === "alert") a += Math.sin(t * 2 + k) * 0.08;
        } else {
          a += b.sit * 1.3;
        }
        if (b.roll > 0.01) a = a * (1 - b.roll) + b.roll * (0.6 + Math.sin(t * 9 + k * 1.7) * 0.35 * (b.st < 1.5 ? 1 : 0.2));
        m.legs[k].rotation.set(a, 0, 0);
      }
      if (b.state === "swipe" && b.swipeT >= 0) {
        const s = b.swipeT;
        const raise = s < 0.45 ? s / 0.45 : s < 0.65 ? 1 - (s - 0.45) / 0.2 : 0;
        const strike = s < 0.45 ? 0 : s < 0.65 ? (s - 0.45) / 0.2 : 1 - (s - 0.65) / 0.35;
        m.legs[1].rotation.set(0.3 + raise * 2.2 - strike * 0.2, 0, -0.35 * raise + 0.5 * strike);
        m.legs[0].rotation.set(0.6, 0, 0.1);
      }
    }
  }
}
