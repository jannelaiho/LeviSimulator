/**
 * (moose) Moose (hirvi). Far more common than bears: a cow with her calf, or a lone animal, browsing birch
 * and willow along forest edges and river valleys, and crossing roads (mostly at dusk / dawn) in front of
 * whoever is driving. Modelled on src/npc/bear.ts (behaviour, spawning, mesh, minimap blips); the game glue
 * (player speed, vehicle, horn, loud emotes, toasts, the car-crash side of a collision) is src/player/mooseGlue.ts.
 *
 * Behaviour, as the real advice goes:
 *  - mostly calm and indifferent: browses (head down at the shrubs), looks at you, walks off slowly
 *  - get closer than ~15 m (or anywhere near her calf) and it gets agitated: ears back, hackles up, stamping
 *  - keep coming and it charges: usually a bluff that stops short, sometimes a real one that ends in a front-hoof
 *    kick (sim getHit by "moose": you go down, no gore)
 *  - running away works (unlike with the bear): a moose gives up after a few seconds
 *  - loud noise (horn, shouting) and it lopes off
 *  - on a road it is an obstacle for traffic (NPC cars brake via c.obstacles); a car hitting one (~450 kg) is a big
 *    crash for the car, while the moose goes down, gets up and stumbles off (comedy: it never dies)
 * Local NPCs only (no network state). No per-frame allocations.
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
import { RoadNet } from "./roads";
import type { Vehicles } from "./vehicles";
import { audio } from "../audio";
import { wx } from "../weather/state"; // (wx) wildlife takes cover in a blizzard

// ---------------------------------------------------------------- tuning

/** Minutes of eligible outdoor play between random encounters (uniform in [min, max]). */
export const MOOSE_INTERVAL_MIN: [number, number] = [4, 8];
/** Levi village centre and the radius beyond which the encounter clock runs at full rate. */
export const MOOSE_VILLAGE = { x: -1450, z: -1800, r: 400 };
/** Between EDGE_R and the village radius the clock runs at EDGE_RATE (a moose at the village edge). No spawn closer than EDGE_R. */
const EDGE_R = 260;
const EDGE_RATE = 0.25;
/** Clock multipliers: twilight (dusk / dawn) is moose time; deep night a bit slower. */
const TWILIGHT_RATE = 1.6;
const NIGHT_RATE = 0.7;
/** Max moose at once (a cow + calf and a lone one). */
const MAX_MOOSE = 3;
/** Comfort distance: closer than this and it starts getting agitated (cow with a calf: CALF_THREAT, measured to either). */
export const MOOSE_THREAT = 15;
const CALF_THREAT = 22;
const NOTICE = 40;
const CHARGE_SPEED = 10.5;
const BLUFF_SPEED = 8;
/** Minimap blips: moose that are close (< 70 m) and on screen (src/ui/minimap.ts). */
export const MOOSE_BLIPS: { x: number; z: number }[] = [];
const BLIP_POOL: { x: number; z: number }[] = [];
for (let i = 0; i < MAX_MOOSE; i++) BLIP_POOL.push({ x: 0, z: 0 });

/** What the moose needs to know about the player beyond Ctx (filled by src/player/mooseGlue.ts). */
export interface MooseSense {
  vx: number;
  vz: number;
  /** the vehicle the player is driving (null on foot / skis) */
  vehicle: { kind: string; speed: number } | null;
  down: boolean;
}

/** Story beats (one-line toasts in the glue). */
export type MooseEvent = "sight" | "road" | "agitated" | "charge" | "bluff" | "outran" | "kick" | "calmLeave" | "scared" | "hurt" | "carHit" | "killed"; // (hunt) killed

type State = "browse" | "walk" | "stand" | "alert" | "agitated" | "charge" | "kick" | "leave" | "flee" | "down" | "stumble" | "killed"; // (hunt) killed: lies there for good
/** (hunt) weapon damage that kills a moose: ~2 rifle hits (GUNS rifle dmg 6, less at range); birdshot barely counts (src/player/guns.ts) */
export const MOOSE_KILL = 9;

export interface Moose extends Body, NavMem {
  // (solid) + steering memory
  active: boolean;
  /** (hunt) weapon damage taken (>= MOOSE_KILL: dead) */
  wound: number;
  state: State;
  st: number;
  /** speed now (m/s) */
  v: number;
  phase: number;
  /** body scale (calf ~0.72) */
  scale: number;
  /** (scores) this animal's weight, kg (src/npc/gameWeight.ts); it sets the scale: a big bull looks big */
  kg: number;
  calf: boolean;
  /** 0 = antlerless (cow, or a bull that has shed), 1 = spikes, 2 = small forks */
  antlers: number;
  /** the cow a calf follows; a cow's calf */
  lead: Moose | null;
  young: Moose | null;
  /** 0..: agitation (>= 1 = ears back / hackles / charge) */
  agit: number;
  bluff: boolean;
  /** animation blends */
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
  /** slide while down */
  lvx: number;
  lvz: number;
  lastD: number;
  tx: number;
  tz: number;
  /** behaviour timer (browse step / feed, stand on the road) */
  t: number;
  /** will stop on the road while crossing */
  pauseOnRoad: boolean;
  life: number;
  sighted: boolean;
  roadSaid: boolean;
  kicks: number;
  bluffs: number;
  meshes: MooseMeshes;
}

interface MooseMeshes {
  root: THREE.Group;
  hip: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  ears: THREE.Object3D[];
  hackle: THREE.Object3D;
  /** front L, front R, hind L, hind R */
  legs: THREE.Object3D[];
  antlers: THREE.Mesh[];
  all: THREE.Mesh[];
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
  if (!m) throw new Error("moose merge failed");
  return m;
}
const UP = new THREE.Vector3(0, 1, 0);
/** a tapered limb / neck segment from a to b (radius ra at a, rb at b) */
function seg(a: [number, number, number], b: [number, number, number], ra: number, rb: number, c: THREE.ColorRepresentation, rs = 8): THREE.BufferGeometry {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = d.length();
  const g = prep(new THREE.CylinderGeometry(rb, ra, len, rs, 2), c).translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()));
  return g.translate(a[0], a[1], a[2]);
}
function ball(
  r: number,
  sx: number,
  sy: number,
  sz: number,
  x: number,
  y: number,
  z: number,
  c: THREE.ColorRepresentation,
  w = 10,
  h = 7,
): THREE.BufferGeometry {
  return prep(new THREE.SphereGeometry(r, w, h), c)
    .scale(sx, sy, sz)
    .translate(x, y, z);
}
/** Short dense winter coat: a little vertex jitter + colour variation (as the bear's shag, milder). */
function coat(g: THREE.BufferGeometry, amp: number, vary = 0.12): THREE.BufferGeometry {
  const p = g.getAttribute("position") as THREE.BufferAttribute;
  const n = g.getAttribute("normal") as THREE.BufferAttribute;
  const c = g.getAttribute("color") as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
    const r = h - Math.floor(h);
    const d = (r - 0.4) * amp;
    p.setXYZ(i, x + n.getX(i) * d, y + n.getY(i) * d, z + n.getZ(i) * d);
    const k = 1 + (r - 0.5) * vary * 2 + Math.max(0, n.getY(i)) * 0.06;
    c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}
// winter moose: very dark brown, near-black mane / hump, pale grey "stockings", brown face, long overhanging muzzle
const BODY = 0x54402f,
  DARK = 0x3f2f22,
  MANE = 0x2e2219,
  LEG = 0xa89c8c,
  LEG_D = 0x7a6e62,
  FACE = 0x5c4634,
  MUZ = 0x6a523e,
  NOSE = 0x14100c,
  HOOF = 0x1b1712,
  ANT = 0xc2b08c,
  EAR = 0x553f2e;
/** hip pivot (root coords) */
const HIP_Y = 1.32,
  HIP_Z = 0.6;
/** neck pivot (root coords): the head group (neck + head) pitches about the front of the withers */
const NECK = [0, 1.64, -0.74] as const;
const FRONT_PIV = [0.2, 1.22, -0.56] as const;

/** torso in root coords, moved to the hip pivot */
function torsoGeo(): THREE.BufferGeometry {
  const parts = [
    prep(new THREE.CapsuleGeometry(0.42, 0.9, 6, 14), BODY)
      .rotateX(Math.PI / 2)
      .scale(0.8, 1.08, 1)
      .translate(0, 1.36, 0.06),
    ball(0.36, 0.85, 1.05, 1.0, 0, 1.42, -0.5, DARK), // shoulders
    ball(0.3, 0.72, 0.85, 1.75, 0, 1.64, -0.42, MANE), // withers hump (top ~1.9 m)
    ball(0.3, 0.8, 1.0, 0.8, 0, 1.18, -0.7, DARK), // brisket
    ball(0.36, 0.84, 0.92, 0.9, 0, 1.42, 0.62, BODY), // rump (lower than the withers: the sloping back)
    ball(0.38, 0.78, 0.66, 1.55, 0, 1.12, 0.04, DARK), // belly
    prep(new THREE.ConeGeometry(0.05, 0.14, 5), DARK)
      .rotateX(-2.6)
      .translate(0, 1.52, 0.97), // stub tail
  ];
  return coat(merge(parts), 0.025).translate(0, -HIP_Y, -HIP_Z);
}
/** raised hackles: a ridge of long dark hair along the hump, origin at its base (scale.y = raised) */
function hackleGeo(): THREE.BufferGeometry {
  return coat(merge([ball(0.1, 0.55, 1, 5.5, 0, 0.05, 0, MANE, 8, 6), ball(0.08, 0.5, 0.9, 3, 0, 0.03, 0.55, MANE, 8, 6)]), 0.03, 0.2);
}
/** neck + head in root coords, moved to the neck pivot */
function headGeo(): THREE.BufferGeometry {
  const parts = [
    seg([0, 1.54, -0.64], [0, 1.76, -1.0], 0.28, 0.2, BODY, 10), // short, thick neck
    ball(0.1, 0.5, 1.2, 3.2, 0, 1.86, -0.8, MANE, 8, 6), // neck mane
    ball(0.17, 0.85, 1.0, 1.15, 0, 1.8, -1.1, FACE), // skull / forehead
    seg([0, 1.8, -1.14], [0, 1.5, -1.5], 0.14, 0.125, FACE, 10), // long face, hanging down at ~40 degrees
    ball(0.15, 1.0, 0.95, 1.25, 0, 1.44, -1.56, MUZ), // the big bulbous moose nose
    ball(0.11, 1.1, 0.75, 1.0, 0, 1.36, -1.64, MUZ), // overhanging upper lip
    ball(0.08, 0.9, 0.6, 2.0, 0, 1.38, -1.42, DARK), // lower jaw
    ball(0.09, 0.45, 1.7, 1.3, 0, 1.5, -1.08, DARK), // dewlap ("bell"): a hairy flap under the throat
    ball(0.05, 0.6, 1.4, 0.9, 0, 1.33, -1.06, DARK, 6, 5),
  ];
  for (const s of [-1, 1]) {
    parts.push(ball(0.028, 1, 1.2, 1, s * 0.06, 1.42, -1.72, NOSE, 6, 4)); // nostrils
    parts.push(ball(0.026, 1, 1, 1, s * 0.125, 1.78, -1.2, NOSE, 6, 4)); // eyes
  }
  return coat(merge(parts), 0.012, 0.08).translate(-NECK[0], -NECK[1], -NECK[2]);
}
/** a big moose ear, origin at its base (+y = tip) */
function earGeo(): THREE.BufferGeometry {
  return merge([ball(0.065, 0.62, 2.2, 0.36, 0, 0.13, 0, EAR, 8, 6), ball(0.045, 0.45, 1.8, 0.2, 0, 0.12, -0.012, 0xb4a48e, 6, 5)]);
}
/** young-bull antlers (head-group coords): 1 = spikes, 2 = small forks */
function antlerGeo(kind: 1 | 2): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const base: [number, number, number] = [s * 0.09, 1.93, -1.06];
    parts.push(ball(0.035, 1, 0.8, 1, base[0], base[1], base[2], ANT, 6, 4));
    if (kind === 1) parts.push(seg(base, [s * 0.3, 2.1, -1.02], 0.03, 0.012, ANT, 6));
    else {
      const mid: [number, number, number] = [s * 0.27, 2.03, -1.04];
      parts.push(seg(base, mid, 0.032, 0.025, ANT, 6));
      parts.push(seg(mid, [s * 0.43, 2.17, -0.98], 0.024, 0.01, ANT, 5));
      parts.push(seg(mid, [s * 0.35, 2.2, -1.14], 0.022, 0.01, ANT, 5));
      parts.push(ball(0.06, 1.4, 0.35, 1, s * 0.29, 2.06, -1.04, ANT, 7, 4)); // a hint of the palm
    }
  }
  return merge(parts).translate(-NECK[0], -NECK[1], -NECK[2]);
}
/** front leg from the shoulder joint down (origin at the pivot): dark forearm, pale cannon, dark hoof */
function frontLegGeo(): THREE.BufferGeometry {
  const L = FRONT_PIV[1];
  const parts = [
    ball(0.15, 0.85, 1.6, 1.05, 0, -0.08, 0, DARK),
    seg([0, -0.05, 0], [0, -0.56, 0.02], 0.12, 0.075, BODY, 8),
    ball(0.065, 1, 1.1, 1, 0, -0.57, 0.01, LEG_D, 7, 5),
    seg([0, -0.57, 0.01], [0, -L + 0.12, 0], 0.06, 0.045, LEG, 7),
    seg([0, -L + 0.13, 0], [0, -L, -0.07], 0.045, 0.068, HOOF, 7),
  ];
  return coat(merge(parts), 0.01, 0.06);
}
/** hind leg from the hip (origin at the pivot): big ham, backward hock, pale cannon */
function hindLegGeo(): THREE.BufferGeometry {
  const L = HIP_Y;
  const parts = [
    ball(0.2, 0.8, 1.9, 1.15, 0, -0.22, 0.02, BODY),
    seg([0, -0.22, 0], [0, -0.64, 0.2], 0.13, 0.075, BODY, 8),
    ball(0.06, 1, 1.2, 1.1, 0, -0.65, 0.21, LEG_D, 7, 5),
    seg([0, -0.65, 0.21], [0, -L + 0.12, 0.07], 0.06, 0.045, LEG, 7),
    seg([0, -L + 0.13, 0.07], [0, -L, 0.0], 0.045, 0.068, HOOF, 7),
  ];
  return coat(merge(parts), 0.01, 0.06);
}

let GEO: {
  torso: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  ear: THREE.BufferGeometry;
  hackle: THREE.BufferGeometry;
  front: THREE.BufferGeometry;
  hind: THREE.BufferGeometry;
  spikes: THREE.BufferGeometry;
  forks: THREE.BufferGeometry;
  adult: THREE.MeshLambertMaterial;
  calf: THREE.MeshLambertMaterial;
} | null = null;
function makeMeshes(): MooseMeshes {
  GEO ??= {
    torso: torsoGeo(),
    head: headGeo(),
    ear: earGeo(),
    hackle: hackleGeo(),
    front: frontLegGeo(),
    hind: hindLegGeo(),
    spikes: antlerGeo(1),
    forks: antlerGeo(2),
    adult: new THREE.MeshLambertMaterial({ vertexColors: true }),
    // winter calves: a warmer, lighter brown
    calf: new THREE.MeshLambertMaterial({ vertexColors: true, color: new THREE.Color(1.45, 1.18, 0.95) }),
  };
  const g = GEO;
  const all: THREE.Mesh[] = [];
  const mesh = (geo: THREE.BufferGeometry) => {
    const m = new THREE.Mesh(geo, g.adult);
    all.push(m);
    return m;
  };
  const root = new THREE.Group();
  root.name = "moose";
  const hip = new THREE.Group();
  hip.position.set(0, HIP_Y, HIP_Z);
  root.add(hip);
  const torso = new THREE.Group();
  hip.add(torso);
  torso.add(mesh(g.torso));
  const hackle = new THREE.Group();
  hackle.position.set(0, 1.84 - HIP_Y, -0.5 - HIP_Z);
  hackle.add(mesh(g.hackle));
  torso.add(hackle);
  const head = new THREE.Group();
  head.position.set(NECK[0], NECK[1] - HIP_Y, NECK[2] - HIP_Z);
  head.add(mesh(g.head));
  torso.add(head);
  const ears: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const e = new THREE.Group();
    e.position.set(s * 0.11, 1.9 - NECK[1], -0.98 - NECK[2]);
    e.add(mesh(g.ear));
    head.add(e);
    ears.push(e);
  }
  const antlers = [mesh(g.spikes), mesh(g.forks)];
  for (const a of antlers) head.add(a);
  const legs: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const l = new THREE.Group();
    l.position.set(s * FRONT_PIV[0], FRONT_PIV[1] - HIP_Y, FRONT_PIV[2] - HIP_Z);
    l.add(mesh(g.front));
    torso.add(l);
    legs.push(l);
  }
  for (const s of [-1, 1]) {
    const l = new THREE.Group();
    l.position.set(s * 0.19, -0.02, 0.02);
    l.add(mesh(g.hind));
    hip.add(l);
    legs.push(l);
  }
  root.traverse((o) => {
    o.frustumCulled = false;
    (o as THREE.Mesh).castShadow = false;
  });
  root.visible = false;
  return { root, hip, torso, head, ears, hackle, legs, antlers, all };
}

// ---------------------------------------------------------------- moose warning signs (hirvivaroitus)

/** A generic yellow warning triangle with a red border and a black moose silhouette, on a grey post. Faces -z. */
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
    tri(0.62, -0.01, 0x9a9ea2).rotateY(Math.PI), // back face (the plain back of a sign)
    tri(0.62, -0.02, 0xc8201e),
    tri(0.47, -0.026, 0xf2c21b),
    // the silhouette: body, hump, neck + head, legs (it walks right)
    box(0.3, 0.11, 0, -0.02),
    box(0.1, 0.06, -0.06, 0.05),
    box(0.06, 0.13, 0.16, 0.05, -0.5),
    box(0.11, 0.05, 0.22, 0.1, -0.3),
    box(0.025, 0.14, -0.12, -0.13),
    box(0.025, 0.14, -0.06, -0.13),
    box(0.025, 0.14, 0.07, -0.13),
    box(0.025, 0.14, 0.12, -0.13),
  ];
  return merge(parts);
}

// ---------------------------------------------------------------- system

const V = new THREE.Vector3();
const KICK_LINES = [
  "The moose kicks you with a front hoof. You lie in the snow and reconsider your approach to wildlife.",
  "A moose hoof, delivered at speed. You are now part of the snowbank.",
  "The moose makes its point. Its point is a hoof.",
];

export class MooseHerd {
  readonly group = new THREE.Group();
  readonly list: Moose[] = [];
  private rng: Rng;
  private net: RoadNet;
  private segs: number[] = [];
  /** filled by the glue each frame (null = no game attached: they just browse) */
  sense: (() => MooseSense) | null = null;
  /** the kick knocks the player down (NpcSystem forwards to the brawl onPlayerHit path) */
  hitPlayer: ((h: PlayerHit) => void) | null = null;
  /** bystanders near (x, z) run */
  panic: ((x: number, z: number, r: number, except: Body) => void) | null = null;
  onEvent: ((e: MooseEvent, m: Moose) => void) | null = null;
  /** NPC traffic (a car that didn't stop in time bowls the moose over) */
  vehicles: Vehicles | null = null;
  wildT = 0;
  nextT: number;
  private noises: { x: number; z: number; r: number }[] = [];
  private noiseN = 0;
  private panicT = 0;
  private px = 0;
  private pz = 0;
  /** the yellow warning-sign positions (x, z, yaw) */
  readonly signs: number[] = [];
  readonly stats = { spawned: 0, crossings: 0, agitated: 0, charges: 0, bluffs: 0, kicks: 0, outran: 0, scared: 0, carHits: 0, trafficHits: 0 };
  lastSense: MooseSense | null = null;
  /** debug: hold every moose in one pose ("walk" / "trot" animate in place) */
  debugPose: "stand" | "browse" | "walk" | "trot" | "agitated" | "kick" | "down" | null = null;

  constructor(
    private world: World,
    seed: number,
  ) {
    this.rng = new Rng(seed);
    this.group.name = "moose";
    this.net = new RoadNet(world.features.roads, ["main", "street", "track"]);
    this.nextT = this.rng.range(MOOSE_INTERVAL_MIN[0], MOOSE_INTERVAL_MIN[1]) * 60;
    for (let i = 0; i < 8; i++) this.noises.push({ x: 0, z: 0, r: 0 });
    for (let i = 0; i < MAX_MOOSE; i++) {
      const meshes = makeMeshes();
      this.group.add(meshes.root);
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
        kicks: 0,
        bluffs: 0,
        meshes,
      };
      m.react = this.reactFor(m);
      m.onTalk = () => {
        // a calm voice helps a little; it is still a moose
        if (m.state === "alert" || m.state === "agitated") m.agit = Math.max(0, m.agit - 0.35);
      };
      this.list.push(m);
    }
    this.placeSigns();
  }

  get activeCount(): number {
    let n = 0;
    for (const m of this.list) if (m.active) n++;
    return n;
  }

  /** A loud noise at (x, z), heard within r metres (car horn, shouting). */
  noise(x: number, z: number, r: number): void {
    if (this.noiseN >= this.noises.length) return;
    const n = this.noises[this.noiseN++];
    n.x = x;
    n.z = z;
    n.r = r;
  }

  private reactFor(m: Moose): BodyReact {
    return {
      strike: (dmg, fx, fz, weapon) => this.struck(m, dmg, fx, fz, weapon),
      launch: (vx, _vy, vz) => this.launched(m, vx, vz),
    };
  }

  // ------------------------------------------------------------ warning signs

  /** A handful of hirvivaroitus signs beside the main roads out of the village (static, one merged mesh). */
  private placeSigns(): void {
    const net = this.net;
    const geo = signGeo();
    const picks: number[] = [];
    const n = net.segX.length;
    // walk the main-road segments in order; keep ones 600-2500 m out, at least 700 m apart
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
      // alternate the direction of travel it warns
      if (k % 2) {
        dx = -dx;
        dz = -dz;
      }
      // on the right-hand verge (Finland drives on the right): right of travel = (-dz, dx)
      const off = rd.width / 2 + 1.6;
      const x = net.segX[s] - dz * off,
        z = net.segZ[s] + dx * off;
      if (!Number.isFinite(this.world.heightAt(x, z)) || this.world.isOnRoad(x, z)) continue;
      // the face (-z) looks back at oncoming traffic: face direction = -(travel)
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
    const mesh = new THREE.Mesh(merge(gs), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    mesh.name = "moose-signs";
    this.group.add(mesh);
  }

  // ------------------------------------------------------------ spawning

  /** Can a moose stand here: not a road / piste / building, outside the village core. */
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
    // (scores) every moose has its own weight (a cow or a calf here; spawnAt re-rolls a bull), and the size follows it
    const w = rollWeight(calf ? "mooseCalf" : "mooseCow");
    m.kg = w.kg;
    m.scale = calf ? 0.72 * (1 + (w.size - 1) * 0.5) : 1 + (w.size - 1) * 0.7;
    m.r = 1.0 * m.scale;
    m.h = 2.1 * m.scale;
    m.antlers = 0;
    m.lead = m.young = null;
    m.agit = 0;
    m.wound = 0; // (hunt)
    m.rear = m.roll = m.earBack = m.hackle = m.headYaw = m.headPitch = 0;
    m.kickT = -1;
    m.lastD = 1e9;
    m.t = r.range(2, 6);
    m.pauseOnRoad = false;
    m.life = 0;
    m.sighted = m.roadSaid = false;
    m.kicks = 0;
    m.bluffs = 0;
    const mm = m.meshes;
    for (const o of mm.all) o.material = calf ? GEO!.calf : GEO!.adult;
    mm.root.scale.setScalar(m.scale);
    mm.root.visible = false;
    this.stats.spawned++;
  }

  /**
   * Spawn a moose group at (x, z) heading for (tx, tz): "cow" = a cow with her calf, "lone" = a lone cow or a young
   * bull (some with small antlers, most having shed them by now), "bull" = a young bull.
   */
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
      // December: older bulls have dropped their antlers; young bulls may still carry small spikes / forks
      const roll = this.rng.next();
      a.antlers = roll < 0.45 ? 0 : roll < 0.75 ? 1 : 2;
      // (scores) a bull: heavier, and as big as its weight (was: scale * 1.03)
      const w = rollWeight("mooseBull");
      a.kg = w.kg;
      a.scale = 1.03 * (1 + (w.size - 1) * 0.8);
      a.r = 1.0 * a.scale;
      a.h = 2.1 * a.scale;
      a.meshes.root.scale.setScalar(a.scale);
    }
    if (kind === "cow" && b) {
      // the calf a few metres behind, on the same side
      const fx = -Math.sin(a.yaw),
        fz = -Math.cos(a.yaw);
      this.place(b, x - fx * 3.5 + fz * 1.2, z - fz * 3.5 - fx * 1.2, tx, tz, state, true);
      b.lead = a;
      a.young = b;
      b.pauseOnRoad = false;
    }
    this.showAntlers(a);
    if (b && b.active) this.showAntlers(b);
    return a;
  }

  private showAntlers(m: Moose): void {
    m.meshes.antlers[0].visible = m.antlers === 1;
    m.meshes.antlers[1].visible = m.antlers === 2;
  }

  private pickKind(): "cow" | "lone" | "bull" {
    const r = this.rng.next();
    return r < 0.55 ? "cow" : r < 0.8 ? "lone" : "bull";
  }

  /**
   * Crossing: a road segment 60-170 m from (px, pz), the moose starting ~25 m off one side (out of sight) and
   * heading ~30 m past the other side. Returns the lead moose, or null when there is no road / spot.
   */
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

  /** Random encounter: a road crossing (more likely at dusk / dawn) or browsing at a forest edge 70-140 m away. */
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
      // forest edges / birch and willow scrub: some trees, not the deep spruce forest (relaxed after a few tries)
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
      m.meshes.root.visible = false;
    }
  }

  /** Debug: a moose `dist` m in front of the player (or the camera when driving), facing you. */
  spawnNear(c: Ctx, dist = 30, kind: "cow" | "lone" | "bull" = "lone"): Moose | null {
    this.clearAll();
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
    const m = this.spawnAt(x, z, c.px - fx * 50, c.pz - fz * 50, kind, "browse");
    if (m) {
      m.yaw = Math.atan2(fx, fz) + 1.2; // side-on, browsing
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

  /** Debug: a moose about to cross the nearest road `dist` m (along the road) from the player. */
  crossNear(c: Ctx, dist = 60, kind: "cow" | "lone" | "bull" = "lone"): Moose | null {
    this.clearAll();
    const m = this.spawnCrossing(null, c.px, c.pz, Math.max(5, dist - 25), dist + 25, false, kind);
    if (m) m.pauseOnRoad = true;
    return m;
  }

  // ------------------------------------------------------------ hits

  private struck(m: Moose, dmg: number, fx: number, fz: number, weapon: boolean): void {
    if (!m.active || m.state === "killed" || (m.state === "down" && !weapon)) return; // (hunt) a moose that's down can still be shot
    if (m.state === "flee" && !(weapon && dmg >= 1)) return; // (hunt) a fleeing moose can still be shot
    audio.play("groan", m, { gain: 0.8, pitch: 0.5 });
    // (hunt) enough and it goes down for good (a hunt with a permit: src/player/hunting.ts decides if that was legal)
    if (weapon) m.wound += dmg;
    if (m.wound >= MOOSE_KILL) {
      this.kill(m);
      return;
    }
    if (m.state === "down") return; // (hunt) it's getting up anyway
    if (weapon && dmg >= 2) {
      m.x += fx * Math.min(0.3, dmg * 0.05);
      m.z += fz * Math.min(0.3, dmg * 0.05);
      this.toFlee(m, "hurt");
      return;
    }
    // punched a moose. Bold.
    m.agit = Math.max(m.agit, 1.2);
    const d = Math.hypot(m.x - this.px, m.z - this.pz);
    if (d < 3 && !m.calf) this.startKick(m);
    else if (m.calf) this.toFlee(m, "scared");
    else this.setState(m, "agitated");
  }

  /** (hunt) it dies: down on its side and stays there */
  kill(m: Moose): void {
    if (m.state === "killed") return;
    m.kickT = -1;
    m.v = 0;
    m.rollSide = this.rng.chance(0.5) ? 1 : -1;
    this.setState(m, "killed");
    audio.play("groan", m, { gain: 0.7, pitch: 0.4 });
    audio.play("thump", m, { gain: 1, pitch: 0.45, delay: 0.6 });
    if (m.young) m.young.lead = null; // the calf wanders off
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

  // ------------------------------------------------------------ behaviour

  private setState(m: Moose, s: State): void {
    if (m.state === s) return;
    m.state = s;
    m.st = 0;
    if (s === "agitated") {
      this.stats.agitated++;
      audio.play("breath", m, { gain: 1.2, pitch: 0.45 });
      this.onEvent?.("agitated", m);
    } else if (s === "charge") {
      this.stats.charges++;
      audio.play("groan", m, { gain: 0.9, pitch: 0.42 });
      this.onEvent?.("charge", m);
    }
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
    // Levi in December: a long blue twilight around the short (or absent) day
    const twilight = (h >= 8.5 && h < 11) || (h >= 13 && h < 16.5);
    const outside = c.pmode === "walk" || c.pmode === "ski" || c.pmode === "drive" || c.pmode === "crashed";
    const dv = Math.hypot(c.px - MOOSE_VILLAGE.x, c.pz - MOOSE_VILLAGE.z);
    if (dt > 0 && outside && dv > EDGE_R && this.activeCount < MAX_MOOSE) {
      let rate = dv > MOOSE_VILLAGE.r ? 1 : EDGE_RATE;
      rate *= twilight ? TWILIGHT_RATE : h >= 21 || h < 7 ? NIGHT_RATE : 1;
      // one encounter at a time on the clock (a second group only shows up while the first is leaving / far)
      let near = 0;
      for (const m of this.list) if (m.active && !m.calf && Math.hypot(m.x - c.px, m.z - c.pz) < 150) near++;
      if (near === 0) this.wildT += dt * rate * wx.wildlife; // (wx)
      if (this.wildT >= this.nextT) {
        if (this.trySpawn(c, twilight)) {
          this.wildT = 0;
          this.nextT = this.rng.range(MOOSE_INTERVAL_MIN[0], MOOSE_INTERVAL_MIN[1]) * 60;
        } else this.wildT = this.nextT - 4;
      }
    }
    for (const m of this.list) {
      if (!m.active) continue;
      if (dt > 0) this.step(c, m, sense);
      if (!m.active) continue;
      c.bodies.push(m);
      // traffic brakes for a moose on the road, and for one about to step onto it
      if (c.world.isOnRoad(m.x, m.z)) c.obstacles.push(m.x, m.z);
      else if (m.v > 0.3 && (m.state === "walk" || m.state === "stand")) {
        const fx = -Math.sin(m.yaw) * 3,
          fz = -Math.cos(m.yaw) * 3;
        if (c.world.isOnRoad(m.x + fx, m.z + fz)) c.obstacles.push(m.x + fx, m.z + fz);
      }
    }
    this.noiseN = 0;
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
    const dx = c.px - m.x,
      dz = c.pz - m.z;
    const d = Math.hypot(dx, dz) || 1e-3;
    const toYaw = Math.atan2(-dx, -dz);
    const vr = m.lastD < 1e8 ? (d - m.lastD) / dt : 0; // + = player moving away
    m.lastD = d;
    const pspeed = s ? Math.hypot(s.vx, s.vz) : 0;
    const veh = s?.vehicle ?? null;
    const inside = c.pmode === "inside" || c.pmode === "lift";
    const onFoot = !inside && c.pmode !== "drive" && !veh;
    // threat distance: to the moose, or (a cow) to her calf
    let dThreat = d;
    let thr = MOOSE_THREAT;
    const calf = m.young && m.young.active ? m.young : null;
    if (calf) {
      dThreat = Math.min(d, Math.hypot(c.px - calf.x, c.pz - calf.z));
      thr = CALF_THREAT;
    }

    // noise: horn / shouting (and, one day, dogs)
    for (let i = 0; i < this.noiseN; i++) {
      const n = this.noises[i];
      if (Math.hypot(n.x - m.x, n.z - m.z) < n.r && m.state !== "down" && m.state !== "flee" && m.state !== "kick" && m.state !== "killed")
        this.toFlee(m, "scared");
    }
    // a road crossing in view
    if (!m.roadSaid && m.meshes.root.visible && d < 140 && c.world.isOnRoad(m.x, m.z)) {
      m.roadSaid = true;
      if (!m.calf) this.onEvent?.("road", m);
    }
    // bystanders give an agitated moose room
    this.panicT -= dt;
    if (this.panicT <= 0 && (m.state === "charge" || m.state === "agitated") && this.panic) {
      this.panicT = 2.5;
      this.panic(m.x, m.z, 30, m);
    }

    let want = 0;
    let face = m.yaw;
    let turn = 2.5;
    let hp = 0,
      hy = 0,
      ear = 0,
      hack = 0;

    // a calf follows its mother (unless she charges: then it hangs back and watches)
    const lead = m.lead && m.lead.active ? m.lead : null;
    if (m.calf && !lead && m.state !== "down" && m.state !== "stumble" && m.state !== "flee" && m.state !== "leave") this.setState(m, "leave");
    if (m.calf && lead && m.state !== "down" && m.state !== "stumble") {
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
        face = toYaw;
        hp = -0.2;
      } else {
        if (gd > 1.2) {
          face = Math.atan2(-gx, -gz);
          want = clamp(gd * 0.9, 0, Math.max(1.6, lead.v * 1.25 + 0.6));
        } else face = lead.yaw;
        hp = ls === "browse" ? lead.headPitch : ls === "alert" ? -0.2 : 0.1;
        hy = lead.headYaw * 0.6;
        ear = ls === "agitated" ? 0.4 : 0;
      }
      turn = 3;
    } else {
      switch (m.state) {
        case "killed": {
          // (hunt) lies where it fell; gone eventually, out of sight
          if (m.st > 900 || (m.st > 150 && d > 130 && unseen(c, m.x, m.y, m.z))) this.retire(m);
          break;
        }
        case "browse": {
          // feed a while (head down at the shrubs, nibbling), take a few steps, feed again
          m.t -= dt;
          const feeding = Math.sin(m.life * 0.35) > -0.3;
          if (Math.hypot(m.tx - m.x, m.tz - m.z) < 4 || m.t < -40) {
            const a = m.yaw + r.range(-1.4, 1.4);
            m.tx = m.x - Math.sin(a) * 25;
            m.tz = m.z - Math.cos(a) * 25;
            m.t = 0;
          }
          face = Math.atan2(-(m.tx - m.x), -(m.tz - m.z));
          turn = 0.8;
          want = feeding ? 0 : 0.7;
          // browsing birch / willow: head down to the twigs, now and then up to strip a higher branch
          const up = Math.sin(m.life * 0.9) > 0.75;
          hp = feeding ? (up ? -0.35 : 0.85 + Math.sin(m.life * 5) * 0.06) : 0.25;
          hy = Math.sin(m.life * 0.6) * 0.35;
          if (onFoot && (d < NOTICE * (pspeed > 3 ? 1 : 0.6) || dThreat < thr)) this.setState(m, "alert");
          else if (veh && d < 25 && Math.abs(veh.speed) > 3 && vr < -2) this.setState(m, "alert");
          break;
        }
        case "walk": {
          // crossing (or just going somewhere): a steady, long-legged walk
          const tdx = m.tx - m.x,
            tdz = m.tz - m.z;
          face = Math.atan2(-tdx, -tdz);
          turn = 1.6;
          want = 1.6;
          hp = 0.1;
          hy = Math.sin(m.life * 0.4) * 0.15;
          if (m.pauseOnRoad && c.world.isOnRoad(m.x, m.z) && m.st > 2) {
            // the classic: it stops in the middle of the road and looks at the traffic
            m.pauseOnRoad = false;
            m.t = r.range(3, 7);
            this.setState(m, "stand");
            break;
          }
          if (Math.hypot(tdx, tdz) < 3) {
            m.t = 0;
            this.setState(m, "browse");
          }
          if (onFoot && dThreat < thr * 0.8) this.setState(m, "alert");
          break;
        }
        case "stand": {
          // standing on the road, looking at whatever is coming
          m.t -= dt;
          face = m.yaw;
          hy = clamp(angDiff(m.yaw, toYaw), -0.9, 0.9) * (d < 80 ? 1 : 0.3);
          hp = -0.15;
          if (m.t <= 0) this.setState(m, "walk");
          if (onFoot && dThreat < thr) this.setState(m, "alert");
          break;
        }
        case "alert": {
          // head up, ears forward, staring
          face = toYaw;
          turn = 1.5;
          hp = -0.3;
          ear = -0.3;
          if (!onFoot) {
            m.agit = Math.max(0, m.agit - dt * 0.4);
            if (m.st > 5) this.setState(m, d < 60 ? "leave" : "browse");
            break;
          }
          if (dThreat < thr) {
            const close = (thr - dThreat) / thr;
            m.agit += dt * (0.25 + close * 0.9 + Math.max(0, -vr) * 0.25 + (pspeed > 4 && vr < 0 ? 0.4 : 0));
          } else m.agit = Math.max(0, m.agit - dt * 0.35);
          hack = clamp(m.agit - 0.4, 0, 1) * 0.6;
          ear = -0.3 + clamp(m.agit - 0.3, 0, 1) * 1.1;
          if (m.agit >= 1) {
            m.t = r.range(1.4, 2.4);
            this.setState(m, "agitated");
            break;
          }
          // indifferent: it has seen you, it doesn't care, it walks off (or goes back to the birch)
          if ((m.st > 7 && m.agit < 0.15) || d > NOTICE + 15) {
            const next: State = d > NOTICE + 15 && r.chance(0.5) ? "browse" : "leave";
            this.setState(m, next);
            if (next === "leave") this.onEvent?.("calmLeave", m);
          }
          break;
        }
        case "agitated": {
          // ears flat back, hackles up, head low, stamping: one more step and it charges
          face = toYaw;
          turn = 3;
          hp = 0.25;
          ear = 1;
          hack = 1;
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
            this.onEvent?.("calmLeave", m);
            break;
          }
          if (m.t <= 0 && onFoot && dThreat < thr) {
            // already right on top of it (or it has bluffed twice): this one is real
            m.bluff = d > 5 && m.kicks + m.bluffs < 2 && r.chance(calf ? 0.45 : 0.65);
            if (!m.bluff) m.agit = 1.5;
            this.setState(m, "charge");
          }
          break;
        }
        case "charge": {
          face = toYaw;
          turn = 4.5;
          hp = 0.35;
          ear = 1;
          hack = 1;
          want = m.bluff ? BLUFF_SPEED : CHARGE_SPEED;
          if (!onFoot) {
            this.setState(m, "leave");
            break;
          }
          // running away works: a moose doesn't chase far
          const away = s ? (s.vx * dx + s.vz * dz) / d : 0; // the player's own speed away from the moose
          if ((away > 3 && m.st > 0.6 && d > 3.5) || m.st > 2.6 || d > thr + 12) {
            this.stats.outran++;
            this.setState(m, "leave");
            m.agit = 0.6;
            this.onEvent?.("outran", m);
            break;
          }
          if (m.bluff && (d < 4.5 + m.v * 0.35 || m.st > 2)) {
            m.bluffs++;
            // skids to a stop a few metres short, snorts, stands its ground
            this.stats.bluffs++;
            audio.play("breath", m, { gain: 1.3, pitch: 0.4 });
            m.agit = 0.8;
            m.t = r.range(1.5, 3);
            this.setState(m, "agitated");
            this.onEvent?.("bluff", m);
            break;
          }
          if (!m.bluff && d < 2.4 && !(s && s.down)) this.startKick(m);
          else if (s && s.down && d < 3) {
            this.setState(m, "leave");
            this.onEvent?.("calmLeave", m);
          }
          break;
        }
        case "kick": {
          face = toYaw;
          turn = 3;
          ear = 1;
          hack = 1;
          want = d > 2 ? 1.5 : 0;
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
            // it made its point; it leaves (briskly)
            m.agit = 0.4;
            this.setState(m, m.kickHit && d < 4 ? "leave" : "agitated");
            m.t = 1.5;
          }
          break;
        }
        case "leave": {
          face = Math.atan2(dx, dz) + Math.sin(m.life * 0.3) * 0.4;
          turn = 1.2;
          want = m.agit > 0.3 ? 3.2 : 1.5;
          m.agit = Math.max(0, m.agit - dt * 0.1);
          hp = 0.05;
          ear = m.agit > 0.3 ? 0.5 : 0;
          if (m.st > 20 && d > 70 && unseen(c, m.x, m.y, m.z)) this.retire(m);
          // walk right up to a leaving moose and it turns round
          if (m.st > 3 && onFoot && dThreat < thr * 0.6 && vr < -0.8) {
            m.agit = Math.max(m.agit, 0.7);
            this.setState(m, "alert");
          }
          break;
        }
        case "flee": {
          // the long-legged trot that clears a snowdrift without slowing down
          face = Math.atan2(dx, dz);
          turn = 2.5;
          want = 7.5;
          hp = -0.1;
          ear = 0.6;
          if (m.wound >= 3) {
            // (hunt) hit hard: it doesn't get far; slows, stops, stands with its head low (the follow-up shot)
            want = m.st < 3 ? 5 : m.st < 6 ? 2 : 0;
            hp = 0.3;
            if (m.st > 40) this.setState(m, "leave");
            break;
          }
          if (m.st > 6 && d > 80 && unseen(c, m.x, m.y, m.z)) this.retire(m);
          if (m.st > 15) this.setState(m, "leave");
          break;
        }
        case "down": {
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
          break;
        }
        case "stumble": {
          // gets up, wobbles, and stumbles off the road: dazed but fine
          face = Math.atan2(dx, dz) + Math.sin(m.life * 1.7) * 0.6;
          turn = 1.5;
          want = m.st < 1 ? 0 : 1.6;
          hp = 0.2 + Math.sin(m.life * 2.2) * 0.2;
          hy = Math.sin(m.life * 1.3) * 0.5;
          ear = 0.3;
          if (m.st > 9) this.setState(m, "leave");
          break;
        }
      }
    }
    if (!m.active) return;
    if (d > 450 && unseen(c, m.x, m.y, m.z)) {
      this.retire(m);
      return;
    }
    // NPC traffic that didn't stop in time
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
    const flat = m.state === "down" || m.state === "killed"; // (hunt)
    m.roll += ((flat ? 1 : 0) - m.roll) * k(flat ? 7 : 1.6);
    m.headPitch += (hp - m.headPitch) * k(3);
    m.headYaw += (hy - m.headYaw) * k(2.5);
    m.earBack += (ear - m.earBack) * k(5);
    m.hackle += (hack - m.hackle) * k(3);

    if (m.state === "down" || m.state === "killed") return;
    // (solid) rounding a building / fence it ran into: head along it for a moment
    if (want > 0 && navBusy(m)) {
      face = navFace(m, face, dt);
      if (navBusy(m)) turn = Math.max(turn, 4);
    }
    m.yaw += angDiff(m.yaw, face) * k(turn);
    if (m.roll > 0.3) want = 0;
    m.v += (want - m.v) * k(want > m.v ? 1.8 : 3.5);
    this.move(c, m, -Math.sin(m.yaw) * m.v * dt, -Math.cos(m.yaw) * m.v * dt);
    // gait: walk stride ~2.2 m, trot ~3.6 m per cycle
    const stride = m.v > 2.6 ? 3.6 : 2.2;
    m.phase = (m.phase + (m.v * dt * Math.PI * 2) / (stride * m.scale)) % (Math.PI * 200);
  }

  private retire(m: Moose): void {
    m.active = false;
    m.meshes.root.visible = false;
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
    m.phase = (m.phase + (m.v * dt * Math.PI * 2) / (m.v > 2.6 ? 3.6 : 2.2)) % (Math.PI * 200);
  }

  /** Move with building / tree-trunk collision (the trunk callback is bound once: no per-frame closures). */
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
    // (solid) was World.collide alone (a bare push-out: it slid along a wall while facing it). animalMove is the same
    // collision plus the memory navFace() steers by, and keeps a moose off the lake ice. Trunks as before, below.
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

  // ------------------------------------------------------------ drawing

  render(c: Ctx): void {
    MOOSE_BLIPS.length = 0;
    for (const m of this.list) {
      const mm = m.meshes;
      if (!m.active || lodFor(c, m.x, m.y, m.z, 450) < 0) {
        mm.root.visible = false;
        continue;
      }
      mm.root.visible = true;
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
      const t = c.time;
      const fx = -Math.sin(m.yaw),
        fz = -Math.cos(m.yaw);
      const w = this.world;
      const pitch = clamp(Math.atan2(w.heightAt(m.x + fx * 1.4, m.z + fz * 1.4) - w.heightAt(m.x - fx * 1.4, m.z - fz * 1.4), 2.8), -0.4, 0.4);
      const run = clamp((m.v - 2.4) / 2.5, 0, 1);
      const walk = clamp(m.v / 1.0, 0, 1);
      const ph = m.phase;
      const bob = Math.abs(Math.sin(ph)) * 0.06 * run + Math.abs(Math.sin(ph * 2)) * 0.02 * walk * (1 - run);
      const stumble = m.state === "stumble" ? Math.sin(t * 3.1) * 0.1 * clamp(1 - m.st / 9, 0, 1) : 0;
      mm.root.position.set(m.x, m.y + bob * m.scale + m.roll * 0.2 * m.scale, m.z);
      mm.root.rotation.set(pitch * (1 - m.roll), m.yaw, m.roll * 1.4 * m.rollSide + stumble, "YXZ");
      const breathe = Math.sin(t * 1.4) * 0.01;
      // kick: rears up on the hind legs a little and strikes with the front hooves
      mm.torso.rotation.set(m.rear * 0.42 + breathe, 0, Math.sin(ph * 0.5) * 0.03 * walk * (1 - run));
      mm.head.rotation.set(-m.headPitch - m.rear * 0.3, m.headYaw, 0, "YXZ");
      for (let e = 0; e < 2; e++) {
        const s = e === 0 ? -1 : 1;
        // ears: forward (alert, < 0), sideways (rest), flat back along the neck (agitated)
        mm.ears[e].rotation.set(m.earBack * 1.15 - 0.15, 0, s * (0.75 - m.earBack * 0.35) + Math.sin(t * 0.7 + e * 2) * 0.05, "XYZ");
      }
      mm.hackle.scale.set(1, 1 + m.hackle * 1.6, 1);
      // legs: walk = lateral sequence, trot = diagonal pairs
      const amp = 0.3 * walk * (1 - run) + 0.62 * run;
      const off = [0, Math.PI, Math.PI * 1.5, Math.PI * 0.5]; // FL FR HL HR (walk)
      const offT = [0, Math.PI, Math.PI, 0]; // trot
      for (let k = 0; k < 4; k++) {
        const o = off[k] * (1 - run) + offT[k] * run;
        let a = Math.sin(ph + o) * amp;
        if (k < 2) {
          a += -m.rear * 0.42; // keep the front legs below the raised chest
          if (m.state === "agitated" && k === 1) a += Math.max(0, Math.sin(m.stampT * 7)) * 0.45; // stamping
        }
        if (m.roll > 0.01) a = a * (1 - m.roll) + m.roll * (0.5 + Math.sin(t * 8 + k * 1.9) * 0.35 * (m.st < 1.4 ? 1 : 0.15));
        if (m.state === "stumble" && k < 2) a += Math.sin(t * 5 + k) * 0.12;
        mm.legs[k].rotation.set(a, 0, 0);
      }
      if (m.state === "kick" && m.kickT >= 0) {
        // both front legs: lift (0-0.45), strike forward-down (0.45-0.6), recover
        const s = m.kickT;
        const lift = s < 0.45 ? s / 0.45 : s < 0.6 ? 1 - (s - 0.45) / 0.15 : 0;
        const strike = s < 0.45 ? 0 : s < 0.6 ? (s - 0.45) / 0.15 : 1 - (s - 0.6) / 0.4;
        mm.legs[0].rotation.set(lift * 1.1 + strike * 0.7 - m.rear * 0.42, 0, 0);
        mm.legs[1].rotation.set(lift * 1.3 + strike * 0.9 - m.rear * 0.42, 0, 0);
      }
    }
  }
}
