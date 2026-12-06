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
import { rollWeight } from "./gameWeight"; // (scores) a weight per animal
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { World } from "../types";
import { lodFor, unseen, type Body, type BodyReact, type Ctx } from "./common";
import type { PlayerHit } from "./fight";
import { angDiff, clamp, Rng } from "./rng";
import { forestRegistry } from "../world/trees";
import { animalMove, navBusy, navFace, type NavMem } from "./animalNav"; // (solid) turns along walls / fences, stays off the lake ice
import { audio } from "../audio";
import { wx } from "../weather/state"; // (wx) wildlife takes cover in a blizzard

/** Minutes of outdoor play away from the village between random encounters (uniform in [min, max]). */
export const BEAR_INTERVAL_MIN: [number, number] = [5, 9]; // (bear tune) was [15, 25]: players should actually meet one
/** Night (21-07) slows the encounter clock to this fraction: bears are rarer still in the dark. */
export const BEAR_NIGHT_RATE = 0.5; // (bear tune) was 0.3
/** Levi village centre (x, z) and the radius inside which no bear ever spawns / the clock doesn't run. */
export const BEAR_VILLAGE = { x: -1450, z: -1800, r: 450 }; // (bear tune) was r 650
const NOTICE = 40;
/** Minimap blips: bears that are close (< 60 m) and on screen (src/ui/minimap.ts). */
export const BEAR_BLIPS: { x: number; z: number }[] = [];
const CHASE_SPEED = 9;
/** (hunt) weapon damage that kills a bear: ~2-3 rifle hits (GUNS rifle dmg 6, less at range), 4-5 pistol rounds */
export const BEAR_KILL = 13;
const MAX_BEARS = 2;

/** What the bear needs to know about the player beyond Ctx (filled by src/player/bearGlue.ts). */
export interface BearSense {
  /** ground velocity (m/s) */
  vx: number;
  vz: number;
  /** the vehicle the player is driving (null on foot / skis) */
  vehicle: { kind: string; speed: number } | null;
  /** lying still on purpose (The Worm) or knocked down */
  playingDead: boolean;
  down: boolean;
}

/** What happened (for one-line toasts in the glue). */
export type BearEvent = "notice" | "calmLeave" | "deadLeave" | "scared" | "hurt" | "carHit" | "chase" | "swipe" | "wounded" | "killed"; // (hunt) wounded, killed

type State = "wander" | "sit" | "alert" | "watch" | "chase" | "swipe" | "sniff" | "leave" | "flee" | "down" | "killed"; // (hunt) killed: lies there for good

export interface Bear extends Body, NavMem {
  // (solid) + steering memory
  active: boolean;
  state: State;
  /** time in the current state */
  st: number;
  /** speed now (m/s) */
  v: number;
  /** gait phase (radians) */
  phase: number;
  /** current animation blends 0..1 */
  rear: number;
  sit: number;
  roll: number;
  rollSide: number;
  /** swipe animation clock (-1 = none) */
  swipeT: number;
  swipeHit: boolean;
  headYaw: number;
  headPitch: number;
  /** health: weapons wear it down; at 0 it flees (it does not die: this is a comedy) */
  hp: number;
  /** (hunt) weapon damage taken: a wounded bear charges; >= BEAR_KILL it dies (src/player/hunting.ts) */
  wound: number;
  /** (scores) this bear's weight, kg (src/npc/gameWeight.ts); the model is scaled to match */
  kg: number;
  /** 0..: fright; noise / weapon hits add to it, >= 4 = flee */
  fear: number;
  /** 0..: patience with the player standing calmly / backing away */
  calm: number;
  /** time the player spent "dead" while being sniffed */
  dead: number;
  swipes: number;
  /** slide velocity while "down" (car hit) */
  lvx: number;
  lvz: number;
  /** last distance to the player (for approach / retreat speed) */
  lastD: number;
  /** wander target */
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
  /** front L, front R, hind L, hind R */
  legs: THREE.Object3D[];
}

// ---------------------------------------------------------------- model (faces -z, origin on the ground)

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
/** hip pivot height above the ground and its z (the hind legs hang from here; the torso pivots here) */
const HIP_Y = 0.68,
  HIP_Z = 0.42;

/**
 * (vehicles/bear) Shaggy fur: push vertices out along the normal by a position hash (shared positions move together,
 * so no cracks) and vary the colour (lighter guard-hair tips, darker roots). Reads as fur, not a plush toy.
 */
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
    const k = 1 + (r - 0.5) * tipLight * 2 + Math.max(0, n.getY(i)) * 0.08; // sun-bleached back
    c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}
/** torso, relative to the hip pivot (front = -z): long barrel body, big shoulder hump, sloping rump */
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
/** head, relative to the neck pivot: broad dished face, long tapering snout, small round ears set wide */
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
  // snout: a frustum along -z, slightly drooping, lighter at the end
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
/** a leg hanging from its pivot (origin at the top, the paw at -len): furry "trousers", heavy paw, long pale claws */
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

// ---------------------------------------------------------------- system

const V = new THREE.Vector3();
const SWIPE_LINES = [
  "The bear swats you into the snow, like a mosquito that talked back.",
  "One swipe. You are now horizontal. Stay that way, it's a good look on you.",
  "The bear explains its position with one paw. You are persuaded.",
];

export class Bears {
  readonly group = new THREE.Group();
  readonly list: Bear[] = [];
  private rng: Rng;
  /** filled by the glue each frame (null = no game attached: bears just wander) */
  sense: (() => BearSense) | null = null;
  /** the bear knocks the player down (NpcSystem forwards to the brawl onPlayerHit path) */
  hitPlayer: ((h: PlayerHit) => void) | null = null;
  /** make bystanders near (x, z) run (NpcSystem.panic) */
  panic: ((x: number, z: number, r: number, except: Body) => void) | null = null;
  /** story beats for one-line toasts */
  onEvent: ((e: BearEvent, b: Bear) => void) | null = null;
  /** encounter clock (s of eligible outdoor play) and the next threshold */
  wildT = 0;
  nextT: number;
  /** a loud noise at (x, z) heard within r (horn, shout); consumed in update */
  private noises: { x: number; z: number; r: number }[] = [];
  private panicT = 0;
  /** last update's sense (for debug) */
  lastSense: BearSense | null = null;
  readonly stats = { spawned: 0, swipes: 0, chases: 0, scared: 0, leftCalm: 0 };
  /** debug: hold every bear in one animation, standing still ("walk" / "run" animate in place) */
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
        // talking calmly is the textbook move
        if (b.state === "watch" || b.state === "alert") b.calm += 2.5;
      };
      this.list.push(b);
    }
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

  // ------------------------------------------------------------ spawning

  /** Can a bear stand here: forest, not a road / piste / building, outside the village. */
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

  /** Spawn a bear at (x, z) heading for (tx, tz). */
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
    b.wound = 0; // (hunt)
    b.fear = 0;
    b.calm = 0;
    b.dead = 0;
    b.swipes = 0;
    b.lastD = 1e9;
    b.life = 0;
    b.headYaw = b.headPitch = 0;
    b.meshes.root.visible = false;
    // (scores) every bear has its own weight; a big one is visibly bigger
    const w = rollWeight("bear");
    b.kg = w.kg;
    b.meshes.root.scale.setScalar(1 + (w.size - 1) * 1.2);
    this.stats.spawned++;
    return b;
  }

  /** Random encounter: somewhere in the forest 80-140 m away, out of sight, wandering roughly your way. */
  private trySpawn(c: Ctx): boolean {
    const r = this.rng;
    for (let k = 0; k < 24; k++) {
      const a = r.next() * Math.PI * 2,
        d = r.range(80, 140);
      const x = c.px + Math.cos(a) * d,
        z = c.pz + Math.sin(a) * d;
      if (!this.okSpot(x, z, 0.35)) continue;
      if (!unseen(c, x, this.world.heightAt(x, z), z)) continue;
      // head for a point near the player (it doesn't know you're there yet)
      const off = r.range(-25, 25);
      const px = c.px + Math.cos(a + Math.PI / 2) * off,
        pz = c.pz + Math.sin(a + Math.PI / 2) * off;
      return !!this.spawnAt(x, z, px, pz);
    }
    return false;
  }

  /** Debug: a bear `dist` m in front of the player (or the camera), facing you. */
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

  // ------------------------------------------------------------ hits

  private struck(b: Bear, dmg: number, fx: number, fz: number, weapon: boolean): void {
    if (!b.active || b.state === "killed" || (b.state === "down" && !weapon)) return; // (hunt) down can still be shot
    if (b.state === "flee" && !(weapon && dmg >= 1.5)) return; // (hunt) a fleeing bear can still be shot
    audio.play("groan", b, { gain: 0.9, pitch: 0.38 });
    if (weapon) {
      b.hp -= dmg;
      b.fear += dmg * 0.9;
      b.wound += dmg; // (hunt)
      // a solid blow shoves even a bear a little
      b.x += fx * Math.min(0.4, dmg * 0.08);
      b.z += fz * Math.min(0.4, dmg * 0.08);
    }
    // (hunt) enough lead and it goes down for good; a wounded bear doesn't run, it comes for you
    if (b.wound >= BEAR_KILL) {
      this.kill(b);
      return;
    }
    if (b.state === "down") return; // (hunt) it gets up angry anyway
    if (weapon && dmg >= 1.5) {
      b.fear = 0;
      b.swipeT = -1;
      const d0 = Math.hypot(b.x - this.px, b.z - this.pz);
      if (d0 < 2.6) this.startSwipe(b);
      else {
        b.state = "watch"; // (re-enter chase so its clock restarts)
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
    // punches (and a weapon that didn't do the job): now it's personal
    const d = Math.hypot(b.x - this.px, b.z - this.pz);
    if (d < 2.6) this.startSwipe(b);
    else this.setState(b, "chase");
  }

  /** (hunt) it dies: rolls onto its side and stays there */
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
    const k = 1; // (src/drive/impacts.ts already scales the launch like a reindeer's: ~250 kg, the car loses)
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

  // ------------------------------------------------------------ behaviour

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
    this.px = c.px;
    this.pz = c.pz;
    const sense: BearSense = this.sense?.() ?? { vx: 0, vz: 0, vehicle: null, playingDead: false, down: false };
    this.lastSense = sense;
    const outside = c.pmode === "walk" || c.pmode === "ski" || c.pmode === "drive" || c.pmode === "crashed";
    // the encounter clock: outdoors, away from the village, slower at night
    if (dt > 0 && outside && Math.hypot(c.px - BEAR_VILLAGE.x, c.pz - BEAR_VILLAGE.z) > BEAR_VILLAGE.r + 100 && !this.list.some((b) => b.active)) {
      const h = ((c.hour % 24) + 24) % 24;
      this.wildT += dt * (h >= 21 || h < 7 ? BEAR_NIGHT_RATE : 1) * wx.wildlife; // (wx)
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
    const vr = b.lastD < 1e8 ? (d - b.lastD) / dt : 0; // + = player moving away
    b.lastD = d;
    const pspeed = Math.hypot(s.vx, s.vz);
    const veh = s.vehicle;
    const inside = c.pmode === "inside" || c.pmode === "lift";
    const reachable = !inside && c.pmode !== "drive";
    const engaged = b.state === "alert" || b.state === "watch" || b.state === "chase" || b.state === "sniff" || b.state === "swipe";

    // loud noise: horn / shouting nearby
    for (const n of noises) {
      if (Math.hypot(n.x - b.x, n.z - b.z) < n.r && b.state !== "flee" && b.state !== "down" && b.state !== "killed" && b.wound < 1.5) {
        // (hunt) a wounded bear isn't scared off
        b.fear += 3;
        if (b.fear >= 2.5 || engaged) this.toFlee(b, "scared");
      }
    }
    // an engine coming at it
    if (veh && b.state !== "flee" && b.state !== "down" && b.state !== "killed" && d < 30 && Math.abs(veh.speed) > 3 && vr < -1.5) this.toFlee(b, "scared");
    b.fear = Math.max(0, b.fear - dt * 0.05);

    // bystanders get out of the way
    this.panicT -= dt;
    if (this.panicT <= 0 && (engaged || b.state === "flee") && this.panic) {
      this.panicT = 2;
      this.panic(b.x, b.z, 35, b);
    }

    let want = 0; // target speed
    let face = b.yaw;
    let turn = 3;
    let rearT = 0,
      sitT = 0;
    let hp = 0,
      hy = 0;
    switch (b.state) {
      case "killed": {
        // (hunt) lies where it fell; gone eventually, out of sight
        want = 0;
        if (b.st > 900 || (b.st > 150 && d > 120 && unseen(c, b.x, b.y, b.z))) b.active = false;
        break;
      }
      case "wander": {
        const tdx = b.tx - b.x,
          tdz = b.tz - b.z;
        if (Math.hypot(tdx, tdz) < 4) {
          // pick a new point somewhere ahead (grumpy meander)
          const a = b.yaw + r.range(-1.2, 1.2);
          b.tx = b.x - Math.sin(a) * 40;
          b.tz = b.z - Math.cos(a) * 40;
        }
        face = Math.atan2(-(b.tx - b.x), -(b.tz - b.z)) + Math.sin(b.life * 0.3) * 0.4;
        want = 1.3;
        hp = 0.35 + Math.sin(b.life * 0.7) * 0.15; // nose to the snow
        hy = Math.sin(b.life * 0.5) * 0.3;
        if (b.st > 12 && r.chance(dt * 0.05)) this.setState(b, "sit");
        if (d < NOTICE && reachable && !inside) {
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
        // stands up to get a better look / smell, huffs
        face = toYaw;
        rearT = b.st < 2.6 ? 1 : 0;
        hp = -0.25 + Math.sin(b.st * 5) * 0.08; // sniffing the air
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
          // walking up to a bear: it takes that personally
          b.calm = Math.max(0, b.calm - dt * 2);
          if (d < 9) {
            this.setState(b, "chase");
            break;
          }
        } else if (vr > 0.25 && pspeed < 4)
          b.calm += dt * 1.6; // backing away slowly
        else if (pspeed < 0.4)
          b.calm += dt; // standing still
        else b.calm += dt * 0.4;
        if (b.calm > 3.5) sitT = 0.4; // relaxing a bit
        if (b.calm > 7 || d > 70 || b.st > 40) {
          this.setState(b, "leave");
          this.stats.leftCalm++;
          this.onEvent?.("calmLeave", b);
        }
        break;
      }
      case "chase": {
        const hurt = b.wound >= 1.5; // (hunt) wounded: faster, and it doesn't give up so easily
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
        // walk up to the (hopefully) motionless tourist and give them a thorough sniff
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
          // you moved. Again.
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
        face = Math.atan2(dx, dz) + Math.sin(b.life * 0.4) * 0.3; // away from the player
        turn = 1.5;
        want = 1.5;
        hp = 0.3;
        if (b.st > 25 && d > 60 && unseen(c, b.x, b.y, b.z)) b.active = false;
        // hassle a leaving bear and it reconsiders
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
    // despawn safety: far away and out of sight
    if (d > 420 && unseen(c, b.x, b.y, b.z)) {
      b.active = false;
      return;
    }

    // animation blends
    const k = (rate: number) => Math.min(1, dt * rate);
    const swiping = b.state === "swipe";
    b.rear += ((swiping ? 0.55 : rearT) - b.rear) * k(rearT > b.rear ? 3 : 4);
    b.sit += (sitT - b.sit) * k(2.5);
    const flat = b.state === "down" || b.state === "killed"; // (hunt)
    b.roll += ((flat ? 1 : 0) - b.roll) * k(flat ? 7 : 2);
    b.headPitch += (hp - b.headPitch) * k(4);
    b.headYaw += (hy - b.headYaw) * k(3);

    if (b.state === "down" || b.state === "killed") return;
    // move
    // (solid) rounding a building / fence it ran into: head along it for a moment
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
    // gait: walk stride ~1.5 m, gallop ~3.2 m per cycle
    const stride = b.v > 4 ? 3.2 : 1.5;
    b.phase = (b.phase + (b.v * dt * Math.PI * 2) / stride) % (Math.PI * 200);
  }

  /** Move with building / tree-trunk collision. */
  private move(c: Ctx, b: Bear, mx: number, mz: number): void {
    if (!Number.isFinite(mx + mz)) return;
    // (solid) was World.collide alone (a bare push-out): animalMove = the same collision + the memory navFace() steers by, and no lake ice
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

  // ------------------------------------------------------------ drawing

  render(c: Ctx): void {
    BEAR_BLIPS.length = 0;
    for (const b of this.list) {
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
      // body: gallop rocks, walk rolls a little
      const rock = Math.sin(ph) * 0.1 * run;
      const bob = Math.abs(Math.sin(ph)) * 0.08 * run + Math.abs(Math.sin(ph * 2)) * 0.015 * walk * (1 - run);
      m.root.position.set(b.x, b.y + bob + b.roll * 0.12, b.z);
      m.root.rotation.set(pitch * (1 - b.rear * 0.8) * (1 - b.roll), b.yaw, b.roll * 1.45 * b.rollSide, "YXZ");
      const breathe = Math.sin(t * 1.6) * 0.012;
      // stand up (rear) / sit: torso pitches up about the hip; sitting lowers the hip
      const rear = Math.max(b.rear, b.sit * 0.62);
      m.hip.position.y = HIP_Y - b.sit * 0.4 - b.roll * 0.1;
      m.torso.rotation.set(rear * 1.38 + rock + breathe, 0, Math.sin(ph * 0.5) * 0.04 * walk * (1 - run));
      m.torso.scale.setScalar(1 + breathe * 0.5);
      // head: keep it level when standing; look / sniff
      m.head.rotation.set(-rear * 1.12 - b.headPitch + (b.state === "swipe" ? 0.25 : 0), b.headYaw, 0, "YXZ");
      // legs: walk = lateral sequence, gallop = front pair / hind pair; when rearing the front paws dangle
      const amp = 0.38 * walk * (1 - run) + 0.85 * run;
      const off = [0, Math.PI, Math.PI * 0.5, Math.PI * 1.5]; // FL FR HL HR (walk)
      const offR = [0, 0.5, Math.PI, Math.PI + 0.5]; // gallop
      for (let k = 0; k < 4; k++) {
        const o = off[k] * (1 - run) + offR[k] * run;
        let a = Math.sin(ph + o) * amp;
        if (k < 2) {
          // front legs, in the torso frame: compensate the rear so they hang / reach forward
          // (bear) standing: the front legs hang down in front of the chest (not held out like a teddy's arms)
          a += -b.rear * 1.03 * (1 - b.sit);
          if (b.sit > 0.01) a += -b.sit * 0.62 * 1.38; // planted while sitting
          if (b.rear > 0.5 && b.state === "alert") a += Math.sin(t * 2 + k) * 0.08;
        } else {
          // hind legs: sitting puts them out in front
          a += b.sit * 1.3;
        }
        if (b.roll > 0.01) a = a * (1 - b.roll) + b.roll * (0.6 + Math.sin(t * 9 + k * 1.7) * 0.35 * (b.st < 1.5 ? 1 : 0.2));
        m.legs[k].rotation.set(a, 0, 0);
      }
      if (b.state === "swipe" && b.swipeT >= 0) {
        // right front paw: raise (0-0.45), strike down across (0.45-0.65), recover
        const s = b.swipeT;
        const raise = s < 0.45 ? s / 0.45 : s < 0.65 ? 1 - (s - 0.45) / 0.2 : 0;
        const strike = s < 0.45 ? 0 : s < 0.65 ? (s - 0.45) / 0.2 : 1 - (s - 0.65) / 0.35;
        m.legs[1].rotation.set(0.3 + raise * 2.2 - strike * 0.2, 0, -0.35 * raise + 0.5 * strike);
        m.legs[0].rotation.set(0.6, 0, 0.1);
      }
    }
  }
}
