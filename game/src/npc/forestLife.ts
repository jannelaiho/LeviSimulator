import * as THREE from "three";
import { rollWeight } from "./gameWeight";
import type { World } from "../types";
import { fellY } from "../world/fell";
import { lodFor, spawnHidden, unseen, type Body, type Ctx } from "./common";
import { angDiff, clamp, Rng } from "./rng";
import { forestRegistry } from "../world/trees";
import { audio } from "../audio";
import { BUDGET } from "../render/budget";
import { makeLook } from "./look";
import { newPose, FEAT, type Look, type Pose } from "./rig";
import { gaitAdvance, locoPose, newGait, seatedPose, type Gait } from "./anim";
import { smokeOverlay } from "./smoking";
import type { Vehicles } from "./vehicles";
import type { Role } from "./talk";
import { BeastBatch } from "./beast/batch";
import { reindeerCoat, reindeerTintOf } from "./beast/coats";
import { antlersOf, deerPose } from "./beast/deer";
import { FOREST_BEASTS } from "./beast/forest";
import { newBeastPose, resetBeastPose } from "./beast/pose";
import * as M from "./forestModels";
import { animalMove, navBusy, navFace, NAV, type NavMem } from "./animalNav";
import { place } from "../place/index.ts";
import { artMaterial } from "../art/hooks";

export const FOREST_LIFE = true;
export const FOREST_VILLAGE = { ...place.core, r: 300 };
const SCENE_GAP: [number, number] = [180, 360];
const FIRST_SCENE: [number, number] = [70, 130];
const LOW = BUDGET.on;
const OPEN_FELL = fellY(400);
const MAX_ANIMALS = LOW ? 9 : 16;
/** animals another player's client shows here (src/npcshare), drawn with mine */
const MAX_MIRRORS = LOW ? 4 : 8;
const SLOTS = MAX_ANIMALS + MAX_MIRRORS;
const MIRROR_EASE = 8;
const MAX_LOOSE = LOW ? 4 : 7;
const MAX_PEOPLE = LOW ? 8 : 14;
const MAX_SCENES = LOW ? 2 : 3;
const MAX_DEER = 8;
const DRAW_ANIMAL = LOW ? 90 : 140;
const DRAW_PEOPLE = LOW ? 220 : 320;
const MAX_SITES = 3;

type Zone = "woods" | "edge" | "town" | "open" | "none";
const AMBIENT: Record<Exclude<Zone, "none">, { n: number; gap: [number, number] }> = {
  woods: { n: LOW ? 3 : 5, gap: [6, 14] },
  edge: { n: LOW ? 2 : 3, gap: [9, 20] },
  open: { n: LOW ? 1 : 2, gap: [25, 50] },
  town: { n: 1, gap: [35, 80] },
};
const CORE = 14;
const TOWN = 3;
const ENTER_V: Partial<Record<AnimalKind, number>> = { hare: 7.5, fox: 4.5, squirrel: 4.5, capercaillie: 2.5 };
export const FOREST_POIS: { x: number; z: number }[] = [];
const POI_POOL = [
  { x: 0, z: 0 },
  { x: 0, z: 0 },
  { x: 0, z: 0 },
];

export type AnimalKind = "hare" | "fox" | "ptarmigan" | "jay" | "squirrel" | "owl" | "wolverine" | "raven" | "capercaillie" | "dog";
export const ANIMAL_KINDS: AnimalKind[] = ["hare", "fox", "ptarmigan", "jay", "squirrel", "owl", "wolverine", "raven", "capercaillie", "dog"];
export type SceneKind = "hunters" | "herder" | "snowshoe" | "photographers" | "lost" | "chase" | "scraps" | "mob" | "wolverine";
export const SCENE_KINDS: SceneKind[] = ["hunters", "herder", "snowshoe", "photographers", "lost", "chase", "scraps", "mob", "wolverine"];
export type ForestEvent =
  | "huntersNear"
  | "makkara"
  | "jayTheft"
  | "lostAsk"
  | "lostFollow"
  | "lostWait"
  | "lostHome"
  | "wolverine"
  | "pounce"
  | "owl"
  | "chase"
  | "ptarmigan"
  | "herder"
  | "photographers"
  | "dogVisit"
  | "shot"
  | "hunterTalk"
  | "dogFound"
  | "huntMoose"
  | "huntLeft";
export interface ForestKill {
  kind: AnimalKind;
  x: number;
  z: number;
  local: boolean;
  hunt: boolean;
  kg: number;
  ref: object;
}

type Daypart = 0 | 1 | 2;
function daypart(hour: number): Daypart {
  const h = ((hour % 24) + 24) % 24;
  if (h >= 9.5 && h < 14.5) return 0;
  if ((h >= 8 && h < 9.5) || (h >= 14.5 && h < 16.5)) return 1;
  return 2;
}
const ANIMAL_W: Record<Daypart, Partial<Record<AnimalKind, number>>> = {
  0: { hare: 3, ptarmigan: 3, jay: 3, squirrel: 3, fox: 2, raven: 1.2, capercaillie: 1 },
  1: { hare: 3, fox: 3, ptarmigan: 2, jay: 1.5, squirrel: 1, raven: 1, capercaillie: 1 },
  2: { hare: 3, fox: 3, owl: 3, ptarmigan: 1 },
};
const ZONE_W: Record<"edge" | "town" | "open", Record<Daypart, Partial<Record<AnimalKind, number>>>> = {
  edge: {
    0: { hare: 3, jay: 2, raven: 2, squirrel: 2, ptarmigan: 2, fox: 1 },
    1: { hare: 3, fox: 3, ptarmigan: 1.5, raven: 1, jay: 1, squirrel: 0.5 },
    2: { hare: 3, fox: 3, owl: 1.5 },
  },
  town: { 0: { hare: 2, raven: 2.5, jay: 1.5, squirrel: 1.5, ptarmigan: 0.6 }, 1: { hare: 2, fox: 2, raven: 1.5, jay: 0.5 }, 2: { fox: 3, hare: 2, owl: 0.4 } },
  open: { 0: { ptarmigan: 3, raven: 2, hare: 1 }, 1: { ptarmigan: 2, hare: 2, fox: 1, raven: 1 }, 2: { hare: 2, fox: 2 } },
};
const HUNT_W: Record<Daypart, Partial<Record<AnimalKind, number>>> = {
  0: { hare: 3, ptarmigan: 3, capercaillie: 2 },
  1: { hare: 3, ptarmigan: 2, capercaillie: 1.5, fox: 2 },
  2: { hare: 3, fox: 3 },
};
const SCENE_W: Record<Daypart, Partial<Record<SceneKind, number>>> = {
  0: { hunters: 3, herder: 2, snowshoe: 2, chase: 2, scraps: 1.5, mob: 1.5, wolverine: 0.6, lost: 1 },
  1: { hunters: 1, herder: 1.5, snowshoe: 1.5, chase: 2.5, scraps: 1.5, wolverine: 0.8, lost: 1 },
  2: { photographers: 3, chase: 2, snowshoe: 1, wolverine: 0.6, lost: 0.6, herder: 0.5 },
};

export interface ForestSense {
  vx: number;
  vz: number;
  vehicle: boolean;
  sprint: boolean;
}

/** an animal src/npcshare may send */
export interface SharedAnimal {
  kind: AnimalKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  v: number;
  alt: number;
  scale: number;
  state: string;
}
/** 0 plain, 1 owl in flight, 3 fox buried: what a copy needs besides the pose */
export const animalPosture = (a: SharedAnimal): number =>
  a.kind === "owl" && (a.state === "fly" || a.state === "glide") ? 1 : a.kind === "fox" && a.state === "buried" ? 3 : 0;

export interface Animal extends NavMem {
  active: boolean;
  kind: AnimalKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  v: number;
  alt: number;
  vy: number;
  pitch: number;
  roll: number;
  state: string;
  st: number;
  life: number;
  phase: number;
  tx: number;
  tz: number;
  ax: number;
  az: number;
  ay: number;
  other: Animal | null;
  scene: Scene | null;
  seed: number;
  flap: number;
  sink: number;
  printD: number;
  zig: number;
  cool: number;
  scale: number;
  flock: number;
  body: Body | null;
  amb: boolean;
  hp: number;
  kg: number;
}
const HP: Record<AnimalKind, number> = {
  hare: 0.75,
  fox: 1.6,
  ptarmigan: 0.4,
  jay: 0.4,
  squirrel: 0.4,
  owl: 0.7,
  wolverine: 3.5,
  raven: 0.6,
  capercaillie: 1.0,
  dog: 99,
};
const HIT: Record<AnimalKind, [number, number]> = {
  hare: [0.26, 0.5],
  fox: [0.3, 0.6],
  ptarmigan: [0.2, 0.32],
  jay: [0.17, 0.28],
  squirrel: [0.17, 0.32],
  owl: [0.22, 0.5],
  wolverine: [0.4, 0.6],
  raven: [0.22, 0.36],
  capercaillie: [0.28, 0.65],
  dog: [0.4, 0.6],
};

type PMode = "walk" | "stand" | "sit" | "ride" | "wave";
interface Intent {
  want: number;
  face: number;
  turn: number;
  pitchT: number;
  rollT: number;
  d: number;
  away: number;
  toP: number;
}

interface Person {
  active: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  v: number;
  tx: number;
  tz: number;
  mode: PMode;
  look: Look;
  pose: Pose;
  gait: Gait;
  body: Body;
  seed: number;
  prop: number;
  px: number;
  pz: number;
  pyaw: number;
  torch: boolean;
  scene: Scene | null;
  slot: number;
  lookUp: number;
}

interface Deer extends NavMem {
  active: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  v: number;
  phase: number;
  ox: number;
  oz: number;
  tint: number;
  scale: number;
  ridden?: boolean;
}

interface Scene {
  active: boolean;
  kind: SceneKind | "laavu";
  st: number;
  x: number;
  z: number;
  dx: number;
  dz: number;
  a: number;
  b: number;
  c: number;
  people: Person[];
  animals: Animal[];
  site: Site | null;
  told: boolean;
  joined: boolean;
  findT: number;
  moose: boolean;
}

interface Site {
  x: number;
  y: number;
  z: number;
  yaw: number;
  mesh: THREE.Mesh;
  flame: THREE.Mesh;
  glow: THREE.Mesh;
  scene: Scene | null;
  crackle: number;
  lit: number;
}

const DEER_POSE = newBeastPose();
const BEAST_POSE = newBeastPose();
const DEER_MOOD = { phase: 0, v: 0, time: 0, seed: 0, graze: 0 };
const ORANGE = new THREE.Color("#ff6a10");
const ORANGE2 = new THREE.Color("#ff8a1a");
const HUNTER_GREEN = new THREE.Color("#3f4a2e");
const HERDER_RED = new THREE.Color("#b81c1c");

const LEGS: Partial<Record<AnimalKind, { p: number[]; r: number; len: number; col: THREE.Color }>> = {
  fox: { p: [0.055, 0.33, -0.17, 0.06, 0.33, 0.17], r: 0.03, len: 0.33, col: new THREE.Color(0x2a1a12) },
  wolverine: { p: [0.08, 0.3, -0.2, 0.085, 0.3, 0.2], r: 0.045, len: 0.3, col: new THREE.Color(0x261a12) },
  dog: { p: [0.06, 0.4, -0.17, 0.065, 0.4, 0.17], r: 0.028, len: 0.38, col: new THREE.Color(0xb0662a) },
};
const WINGS: Partial<Record<AnimalKind, { p: number[]; span: number; chord: number; col: THREE.Color }>> = {
  ptarmigan: { p: [0.07, 0.15, -0.02], span: 0.3, chord: 0.45, col: new THREE.Color(0xf6f5f2) },
  jay: { p: [0.05, 0.12, -0.02], span: 0.22, chord: 0.35, col: new THREE.Color(0x6e6a66) },
  raven: { p: [0.06, 0.19, -0.04], span: 0.6, chord: 0.55, col: new THREE.Color(0x121216) },
  capercaillie: { p: [0.12, 0.3, -0.05], span: 0.5, chord: 0.6, col: new THREE.Color(0x3c3128) },
  owl: { p: [0.1, 0.3, 0], span: 0.6, chord: 0.6, col: new THREE.Color(0x8b8276) },
};
const NAV_R: Record<AnimalKind, number> = {
  hare: 0.2,
  fox: 0.25,
  ptarmigan: 0.14,
  jay: 0.1,
  squirrel: 0.12,
  owl: 0.15,
  wolverine: 0.35,
  raven: 0.15,
  capercaillie: 0.2,
  dog: 0.32,
};
const MAX_PERCHES = 6;
const SNAG_COL = new THREE.Color(0x4a3a2c);
const BIRD = new Set<AnimalKind>(["ptarmigan", "jay", "raven", "capercaillie", "owl"]);

const _M = new THREE.Matrix4(),
  _T = new THREE.Matrix4(),
  _S = new THREE.Matrix4(),
  _B = new THREE.Matrix4();
const _P = new THREE.Vector3(),
  _Q = new THREE.Quaternion(),
  _E = new THREE.Euler(),
  _V = new THREE.Vector3(),
  _ONE = new THREE.Vector3(1, 1, 1);
const _C = new THREE.Color();

function finishMesh(im: THREE.InstancedMesh, n: number, col = false): void {
  im.count = n;
  im.visible = n > 0;
  if (n) {
    im.instanceMatrix.needsUpdate = true;
    if (col && im.instanceColor) im.instanceColor.needsUpdate = true;
  }
}

interface SceneStart {
  c: Ctx;
  debug: boolean;
  fx: number;
  fz: number;
  near: (d: number, side?: number) => { x: number; z: number } | null;
}

export class ForestLife {
  readonly group = new THREE.Group();
  private rng: Rng;
  private animals: Animal[] = [];
  private mirrors: Animal[] = [];
  private aims: { key: number; x: number; y: number; z: number; yaw: number; v: number; age: number }[] = [];
  private drawn: Animal[] = [];
  /** src/npcshare: true where another player's animals are shown instead of mine (none spawn there, unseen ones go) */
  suppress: ((x: number, z: number) => boolean) | null = null;
  private people: Person[] = [];
  private deer: Deer[] = [];
  private scenes: Scene[] = [];
  private sites: Site[] = [];
  private sitesBuilt = false;
  private kindMesh = new Map<AnimalKind, THREE.InstancedMesh>();
  private kindN = new Map<AnimalKind, number>();
  private legs: THREE.InstancedMesh;
  private wings: THREE.InstancedMesh;
  private owlFly: THREE.InstancedMesh;
  private perchMesh: THREE.InstancedMesh;
  private perches: { live: boolean; x: number; y: number; z: number; yaw: number; snag: number }[] = [];
  private deerBatch: BeastBatch;
  private beasts = new Map<AnimalKind, BeastBatch>();
  private props: THREE.InstancedMesh[] = [];
  private beams: THREE.InstancedMesh;
  private nl = 0;
  private nw = 0;
  private nb = 0;
  private nof = 0;
  private npr = 0;
  private np = [0, 0, 0];
  private noises: { x: number; z: number; r: number }[] = [];
  private noisePool: { x: number; z: number; r: number }[] = [];
  animalT = 0;
  nextAnimal: number;
  sceneT = 0;
  nextScene: number;
  private shotT = 60;
  private zone: Zone = "none";
  private hitBodies: Body[] = [];
  private mirrorBodies: Body[] = [];
  onAdopt: ((key: number, x: number, y: number, z: number, yaw: number) => void) | null = null;
  onKill: ((k: ForestKill) => void) | null = null;
  onTake: ((k: ForestKill) => boolean) | null = null;
  moose: import("./moose").MooseHerd | null = null;
  private zoneT = 0;
  private built: Map<number, number> | null = null;
  private shore = new Set<number>();
  paused = false;
  sense: (() => ForestSense) | null = null;
  onEvent: ((e: ForestEvent, x: number, z: number) => void) | null = null;
  onPrint: ((x: number, z: number, fx: number, fz: number, size: number) => void) | null = null;
  onWolverine: ((x: number, z: number) => void) | null = null;
  vehicles: Vehicles | null = null;
  readonly stats = {
    spawned: {} as Record<string, number>,
    scenes: {} as Record<string, number>,
    active: 0,
    people: 0,
    scenesActive: 0,
    inWoods: false,
    woodsT: 0,
    lastMs: 0,
    zone: "none" as Zone,
    ambient: 0,
    bumps: 0,
  };
  private inWoods = false;
  // Reused every frame by stepAnimal and the per-kind steps, so nothing is allocated.
  private intent: Intent = { want: 0, face: 0, turn: 0, pitchT: 0, rollT: 0, d: 0, away: 0, toP: 0 };
  private sense0: ForestSense = { vx: 0, vz: 0, vehicle: false, sprint: false };
  private frustum: THREE.Frustum | null = null;
  private cam = new THREE.Vector3();
  private night = false;
  private makkaraT = -999;
  private theftArmed = 0;
  private lostDone = 0;

  constructor(
    private world: World,
    seed: number,
  ) {
    this.rng = new Rng(seed);
    this.group.name = "forest-life";
    this.nextAnimal = this.rng.range(3, 8);
    this.nextScene = this.rng.range(FIRST_SCENE[0], FIRST_SCENE[1]);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const mk = (g: THREE.BufferGeometry, n: number, m: THREE.Material = mat, name = "forest-life") => {
      const im = new THREE.InstancedMesh(g, m, n);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
      im.frustumCulled = false;
      im.count = 0;
      im.visible = false;
      im.name = name;
      this.group.add(im);
      return im;
    };
    const geos: Record<AnimalKind, () => THREE.BufferGeometry> = {
      hare: M.hareGeo,
      fox: M.foxGeo,
      ptarmigan: M.ptarmiganGeo,
      jay: M.jayGeo,
      squirrel: M.squirrelGeo,
      owl: M.owlGeo,
      wolverine: M.wolverineGeo,
      raven: M.ravenGeo,
      capercaillie: M.capercaillieGeo,
      dog: M.dogGeo,
    };
    for (const k of ANIMAL_KINDS) {
      this.kindMesh.set(k, mk(geos[k](), SLOTS));
      this.kindN.set(k, 0);
    }
    this.legs = mk(M.legUnitGeo(), SLOTS * 4);
    const wingMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.wings = mk(M.wingUnitGeo(), SLOTS * 2, wingMat);
    this.owlFly = mk(M.owlFlyGeo(), SLOTS);
    this.perchMesh = mk(M.owlPerchGeo(), MAX_PERCHES);
    for (let i = 0; i < MAX_PERCHES; i++) this.perches.push({ live: false, x: 0, y: 0, z: 0, yaw: 0, snag: 0 });
    this.deerBatch = new BeastBatch("reindeer", MAX_DEER, "forest-reindeer");
    this.group.add(this.deerBatch.group);
    for (const k of ANIMAL_KINDS) {
      const f = FOREST_BEASTS[k];
      if (!f) continue;
      const batch = new BeastBatch(f.body, SLOTS, `forest-${k}`, f.solve);
      this.beasts.set(k, batch);
      this.group.add(batch.group);
    }
    this.props = [mk(M.rifleGeo(), MAX_PEOPLE), mk(M.stickGeo(), MAX_PEOPLE), mk(M.tripodGeo(), MAX_PEOPLE)];
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xfff2d0,
      transparent: true,
      opacity: 0.07,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: true,
    });
    artMaterial("lampPools", beamMat);
    this.beams = mk(M.beamGeo(), MAX_PEOPLE, beamMat, "forest-life-beams");
    for (let i = 0; i < MAX_ANIMALS; i++)
      this.animals.push({
        active: false,
        kind: "hare",
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
        v: 0,
        alt: 0,
        vy: 0,
        pitch: 0,
        roll: 0,
        state: "",
        st: 0,
        life: 0,
        phase: 0,
        tx: 0,
        tz: 0,
        ax: 0,
        az: 0,
        ay: 0,
        other: null,
        scene: null,
        seed: i * 0.37,
        flap: 0,
        sink: 0,
        printD: 0,
        zig: 0,
        cool: 0,
        scale: 1,
        flock: 0,
        body: null,
        amb: false,
        hp: 1,
        kg: 0,
      });
    for (let i = 0; i < MAX_MIRRORS; i++) {
      this.mirrors.push({ ...this.animals[0], seed: i * 0.53 + 0.2 });
      this.aims.push({ key: -1, x: 0, y: 0, z: 0, yaw: 0, v: 0, age: 0 });
      this.mirrorBodies.push({
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
        r: 0.2,
        h: 0.4,
        role: null,
        kind: "wild",
        fight: null,
        friends: null,
        react: {
          strike: (dmg, fx, fz) => {
            if (this.mirrors[i].kind === "dog") return;
            const a = this.adoptMirror(i);
            if (a) this.hurt(a, dmg, fx, fz);
          },
          launch: (vx, _vy, vz) => {
            if (this.mirrors[i].kind === "dog") return false;
            const a = this.adoptMirror(i);
            if (a) this.hurt(a, 9, vx, vz);
            return !!a;
          },
        },
      });
    }
    this.drawn = [...this.animals, ...this.mirrors];
    this.animals.forEach((a, i) => {
      this.hitBodies[i] = {
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
        r: 0.2,
        h: 0.4,
        role: null,
        kind: "wild",
        fight: null,
        friends: null,
        react: { strike: (dmg, fx, fz) => this.hurt(a, dmg, fx, fz), launch: (vx, _vy, vz) => (a.state === "dead" ? false : (this.hurt(a, 9, vx, vz), true)) },
        onTalk: () => this.take(a),
      };
    });
    for (let i = 0; i < MAX_PEOPLE; i++) {
      const body: Body = { x: 0, y: 0, z: 0, yaw: 0, r: 0.4, h: 1.75, role: "hunter", fight: null, friends: null };
      const p: Person = {
        active: false,
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
        v: 0,
        tx: 0,
        tz: 0,
        mode: "stand",
        look: makeLook(this.rng, "local"),
        pose: newPose(),
        gait: newGait(i),
        body,
        seed: i * 0.61,
        prop: 0,
        px: 0,
        pz: 0,
        pyaw: 0,
        torch: false,
        scene: null,
        slot: 0,
        lookUp: 0,
      };
      body.onTalk = (px, pz) => this.talked(p, px, pz);
      this.people.push(p);
    }
    for (let i = 0; i < MAX_DEER; i++) this.deer.push({ active: false, x: 0, y: 0, z: 0, yaw: 0, v: 0, phase: i, ox: 0, oz: 0, tint: 0, scale: 1 });
    for (let i = 0; i < MAX_SCENES + MAX_SITES; i++)
      this.scenes.push({
        active: false,
        kind: "chase",
        st: 0,
        x: 0,
        z: 0,
        dx: 0,
        dz: 0,
        a: 0,
        b: 0,
        c: 0,
        people: [],
        animals: [],
        site: null,
        told: false,
        joined: false,
        findT: 0,
        moose: false,
      });
    for (let i = 0; i < 8; i++) this.noisePool.push({ x: 0, z: 0, r: 0 });
  }

  noise(x: number, z: number, r: number): void {
    if (this.noises.length >= this.noisePool.length) return;
    const n = this.noisePool[this.noises.length];
    n.x = x;
    n.z = z;
    n.r = r;
    this.noises.push(n);
  }

  private density(x: number, z: number): number {
    return forestRegistry.current?.densityAt(x, z) ?? 0;
  }
  woodsAt(x: number, z: number): boolean {
    if (this.builtAt(x, z) >= CORE) return false;
    return this.density(x, z) > 0.08 || this.world.heightAt(x, z) > OPEN_FELL;
  }
  builtAt(x: number, z: number): number {
    if (!this.built) this.buildGrids();
    const i = Math.floor(x / 50),
      j = Math.floor(z / 50);
    let n = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) n += this.built!.get((i + a + 500) * 2000 + j + b + 500) ?? 0;
    return n;
  }
  private buildGrids(): void {
    this.built = new Map();
    const f = this.world.features;
    for (const b of f.buildings) {
      const p = b.points;
      if (!p.length) continue;
      let x = 0,
        z = 0;
      for (const q of p) (x += q[0]), (z += q[1]);
      const k = (Math.floor(x / p.length / 50) + 500) * 2000 + Math.floor(z / p.length / 50) + 500;
      this.built.set(k, (this.built.get(k) ?? 0) + 1);
    }
    for (const l of f.lakes ?? []) for (const q of l.outline) this.shore.add((Math.floor(q[0] / 50) + 500) * 2000 + Math.floor(q[1] / 50) + 500);
  }
  private zoneOf(c: Ctx): Zone {
    const m = c.pmode;
    if (m !== "walk" && m !== "ski" && m !== "drive" && m !== "crashed") return "none";
    if (this.woodsAt(c.px, c.pz)) return "woods";
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      if (this.woodsAt(c.px + Math.cos(a) * 60, c.pz + Math.sin(a) * 60)) return "edge";
    }
    if (this.shore.has((Math.floor(c.px / 50) + 500) * 2000 + Math.floor(c.pz / 50) + 500)) return "edge";
    return this.builtAt(c.px, c.pz) >= TOWN ? "town" : "open";
  }
  private okSpot(x: number, z: number, minForest = 0.05, cross = false, town = false): boolean {
    const w = this.world;
    if (!Number.isFinite(x + z)) return false;
    if (!town && this.builtAt(x, z) >= CORE) return false;
    if (!cross && (w.isOnRoad(x, z) || w.pisteAt(x, z))) return false;
    _V.set(x, 0, z);
    if (w.collide(_V, 1.0)) return false;
    if (minForest > 0 && this.density(x, z) < minForest && w.heightAt(x, z) < OPEN_FELL) return false;
    return Number.isFinite(w.heightAt(x, z));
  }
  private findSpot(c: Ctx, dMin: number, dMax: number, minForest = 0.05, needUnseen = true, aheadBias = 0): { x: number; z: number } | null {
    const r = this.rng;
    const fx = -Math.sin(c.pyaw),
      fz = -Math.cos(c.pyaw);
    for (let k = 0; k < 28; k++) {
      let a = r.next() * Math.PI * 2;
      if (aheadBias > 0 && r.chance(aheadBias)) a = Math.atan2(fz, fx) + r.range(-1.6, 1.6);
      const d = r.range(dMin, dMax);
      const x = c.px + Math.cos(a) * d,
        z = c.pz + Math.sin(a) * d;
      if (!this.okSpot(x, z, minForest)) continue;
      if (needUnseen && !unseen(c, x, this.world.heightAt(x, z), z, 400)) continue;
      return SPOT.set(x, z);
    }
    return null;
  }

  private newAnimal(kind: AnimalKind, x: number, z: number, state: string, scene: Scene | null = null): Animal | null {
    const a = this.animals.find((q) => !q.active);
    if (!a) return null;
    a.active = true;
    a.kind = kind;
    // never starts inside a building / prop (flock offsets, scene spots, debug spawns)
    _V.set(x, 0, z);
    if (this.world.collide(_V, NAV_R[kind] + 0.1) && Number.isFinite(_V.x + _V.z)) (x = _V.x), (z = _V.z);
    a.x = x;
    a.z = z;
    a.y = this.world.heightAt(x, z);
    a.yaw = this.rng.next() * Math.PI * 2;
    a.v = 0;
    a.alt = 0;
    a.vy = 0;
    a.pitch = a.roll = 0;
    a.state = state;
    a.st = 0;
    a.life = 0;
    a.phase = this.rng.next() * 6;
    a.tx = x;
    a.tz = z;
    a.ax = x;
    a.az = z;
    a.ay = 0;
    a.other = null;
    a.scene = scene;
    a.seed = this.rng.next();
    a.flap = 0;
    a.sink = 0;
    a.printD = 0;
    a.zig = 0;
    a.cool = this.rng.range(1, 4);
    a.navT = 0;
    a.navS = 0;
    const big = kind === "squirrel" ? 1.4 : kind === "jay" ? 1.3 : kind === "ptarmigan" ? 1.2 : kind === "hare" ? 1.15 : kind === "fox" ? 1.08 : 1;
    a.scale = big * this.rng.range(0.93, 1.07);
    a.kg = 0;
    if (kind === "hare" || kind === "fox" || kind === "ptarmigan" || kind === "capercaillie") {
      const w = rollWeight(kind);
      a.kg = w.kg;
      a.scale = big * w.size;
    }
    a.flock = 0;
    a.body = this.hitBodies[this.animals.indexOf(a)] ?? null;
    a.amb = false;
    a.hp = HP[kind];
    if (kind === "dog") {
      a.body = DOG_BODIES[this.animals.indexOf(a) % DOG_BODIES.length];
      a.body.onTalk = () => {
        a.state = "visit";
        a.st = 0;
      };
      a.body.react = { strike: (dmg, fx, fz) => this.hurt(a, dmg, fx, fz), launch: () => false };
    }
    this.stats.spawned[kind] = (this.stats.spawned[kind] ?? 0) + 1;
    if (scene) scene.animals.push(a);
    return a;
  }

  private newPerson(scene: Scene, role: Role, x: number, z: number, look: "hunter" | "local" | "ski" | "street" | "herder"): Person | null {
    const p = this.people.find((q) => !q.active);
    if (!p) return null;
    const r = this.rng;
    p.active = true;
    p.x = p.tx = x;
    p.z = p.tz = z;
    p.y = this.world.heightAt(x, z);
    p.yaw = r.next() * Math.PI * 2;
    p.v = 0;
    p.mode = "stand";
    p.prop = 0;
    p.torch = false;
    p.scene = scene;
    p.slot = scene.people.length;
    p.lookUp = 0;
    p.seed = r.next();
    p.gait.ok = false;
    p.gait.speed = 0;
    p.look = makeLook(r, look === "hunter" || look === "herder" ? "local" : look);
    if (look === "hunter") {
      p.look.jacket = (r.chance(0.5) ? ORANGE : ORANGE2).clone();
      p.look.accent = HUNTER_GREEN.clone();
      p.look.feat = ((p.look.feat ?? 0) | FEAT.TWO_TONE | FEAT.REFLECT) & ~FEAT.BACKPACK;
      p.look.hat = ORANGE.clone();
      p.look.hatType = 0;
      p.look.pants = HUNTER_GREEN.clone().multiplyScalar(0.8);
    } else if (look === "herder") {
      p.look.jacket = new THREE.Color("#2a2a30");
      p.look.hatType = 2;
    }
    const b = p.body;
    b.role = role;
    b.x = x;
    b.z = z;
    b.y = p.y;
    b.fight = null;
    scene.people.push(p);
    return p;
  }

  private newScene(kind: SceneKind | "laavu", x: number, z: number, dx: number, dz: number): Scene | null {
    const s = this.scenes.find((q) => !q.active);
    if (!s) return null;
    s.active = true;
    s.kind = kind;
    s.st = 0;
    s.x = x;
    s.z = z;
    const l = Math.hypot(dx, dz) || 1;
    s.dx = dx / l;
    s.dz = dz / l;
    s.a = s.b = s.c = 0;
    s.people.length = 0;
    s.animals.length = 0;
    s.site = null;
    s.told = false;
    s.joined = s.moose = false;
    s.findT = 0;
    this.stats.scenes[kind] = (this.stats.scenes[kind] ?? 0) + 1;
    return s;
  }

  private endScene(s: Scene): void {
    for (const p of s.people) p.active = false;
    for (const a of s.animals) {
      a.scene = null;
      if (a.kind === "dog") a.active = false;
      else if (a.state !== "flee" && a.state !== "fly" && a.state !== "bolt") this.leave(a);
    }
    if (s.kind === "herder") for (const d of this.deer) d.active = false;
    if (s.site) s.site.scene = null;
    s.people.length = 0;
    s.animals.length = 0;
    s.active = false;
  }

  private looseCount(): number {
    let n = 0;
    for (const a of this.animals) if (a.active && !a.scene) n++;
    return n;
  }
  private randomScenes(): number {
    let n = 0;
    for (const s of this.scenes) if (s.active && s.kind !== "laavu") n++;
    return n;
  }

  spawnAnimal(c: Ctx, kind: AnimalKind, debug = false, dist = 0): Animal | null {
    let x: number, z: number;
    if (debug) {
      const fx = -Math.sin(c.pyaw),
        fz = -Math.cos(c.pyaw);
      const d = dist > 0 ? dist : kind === "owl" ? 14 : kind === "raven" || kind === "wolverine" ? 22 : kind === "ptarmigan" ? 11 : 7;
      x = c.px + fx * d - fz * 2.2;
      z = c.pz + fz * d + fx * 2.2;
    } else {
      const sp = this.findSpot(c, kind === "owl" ? 22 : 24, kind === "raven" ? 90 : 65, kind === "ptarmigan" ? 0 : 0.08, true, 0.35);
      if (!sp) return null;
      x = sp.x;
      z = sp.z;
    }
    switch (kind) {
      case "ptarmigan": {
        const n = LOW ? 4 : 5 + this.rng.int(4);
        let lead: Animal | null = null;
        for (let i = 0; i < n; i++) {
          const a = this.newAnimal("ptarmigan", x + this.rng.range(-3, 3), z + this.rng.range(-3, 3), "feed");
          if (!a) break;
          a.ax = x;
          a.az = z;
          a.flock = lead ? lead.flock : this.animals.indexOf(a) + 1;
          lead ??= a;
        }
        return lead;
      }
      case "owl": {
        const a = this.newAnimal("owl", x, z, "perch");
        if (a) this.perchOnTree(a, x, z, debug ? 0 : 18);
        return a;
      }
      case "raven": {
        let first: Animal | null = null;
        for (let i = 0; i < 2; i++) {
          const a = this.newAnimal("raven", x + i * 3, z, "circle");
          if (!a) break;
          a.alt = this.rng.range(14, 22);
          a.ax = c.px + this.rng.range(-30, 30);
          a.az = c.pz + this.rng.range(-30, 30);
          first ??= a;
        }
        return first;
      }
      case "jay": {
        let first: Animal | null = null;
        for (let i = 0; i < 1 + this.rng.int(2); i++) {
          const a = this.newAnimal("jay", x + i, z + i, "flit");
          if (!a) break;
          a.alt = 2.5;
          a.tx = c.px + this.rng.range(-5, 5);
          a.tz = c.pz + this.rng.range(-5, 5);
          first ??= a;
        }
        return first;
      }
      case "wolverine": {
        const a = this.newAnimal("wolverine", x, z, "lope");
        if (a) this.aimAcross(a, c);
        return a;
      }
      case "fox": {
        const a = this.newAnimal("fox", x, z, "trot");
        if (a) {
          a.tx = c.px + this.rng.range(-25, 25);
          a.tz = c.pz + this.rng.range(-25, 25);
        }
        return a;
      }
      case "squirrel":
        return this.newAnimal("squirrel", x, z, "hop");
      case "capercaillie":
        return this.newAnimal("capercaillie", x, z, "feed");
      case "dog":
        return this.newAnimal("dog", x, z, "range");
      default:
        return this.newAnimal(kind, x, z, "sit");
    }
  }

  /** A strike from a gun / a thrown thing / a car: dmg against HP; below 0 it dies, otherwise it's off. */
  private hurt(a: Animal, dmg: number, fx: number, fz: number): void {
    if (!a.active || a.state === "dead") return;
    if (a.kind === "dog") {
      // the hunters' spitz: a yelp, it bolts back to its people (never dies; the glue makes you regret it)
      audio.play("dogBark", a, { gain: 0.9, ref: 10, variant: 0, pitch: 1.5 });
      a.state = "flee";
      a.st = 0;
      this.onEvent?.("shot", a.x, a.z);
      this.onKill?.({ kind: "dog", x: a.x, z: a.z, local: true, hunt: !!a.scene?.joined, kg: 0, ref: a });
      return;
    }
    a.hp -= dmg;
    if (a.hp > 0) {
      this.scare(a);
      return;
    }
    this.kill(a, fx, fz, true);
  }
  private scare(a: Animal): void {
    if (a.kind === "hare") this.bolt(this.lastCtx!, a);
    else if ((a.kind === "ptarmigan" || a.kind === "capercaillie") && a.state === "feed") this.burst(this.lastCtx!, a);
    else this.leave(a);
  }
  /** src/npcshare: the player who took my shared animal over shot at it, so mine runs or flies off */
  spook(b: Body): void {
    const a = this.animals.find((q) => q.body === b);
    if (!a?.active || a.state === "dead" || a.scene) return;
    a.amb = false;
    if (this.lastCtx) this.scare(a);
  }
  /** a hit on the copy of another player's animal makes it mine here: it takes the strike, and its keeper is told */
  private adoptMirror(i: number): Animal | null {
    const q = this.aims[i];
    if (q.key < 0) return null;
    const m = this.mirrors[i];
    const a = this.newAnimal(m.kind, m.x, m.z, m.alt > 0.05 ? "fly" : "sit");
    if (!a) return null;
    a.yaw = m.yaw;
    a.alt = m.alt;
    a.scale = m.scale;
    a.amb = true;
    const key = q.key;
    this.unmirror(key);
    this.onAdopt?.(key, a.x, a.y, a.z, a.yaw);
    return a;
  }
  kill(a: Animal, fx: number, fz: number, local: boolean): void {
    const v0 = a.v;
    a.state = "dead";
    a.st = 0;
    a.v = 0;
    a.zig = (this.rng.chance(0.5) ? 1 : -1) * 1.45;
    a.vy = a.alt > 0.05 ? 0.5 : 0;
    const l = Math.hypot(fx, fz) || 1;
    a.tx = (fx / l) * (a.alt > 0.05 ? Math.min(6, v0 + 2) : 0);
    a.tz = (fz / l) * (a.alt > 0.05 ? Math.min(6, v0 + 2) : 0);
    a.amb = false;
    a.flock = 0;
    for (const o of this.animals) if (o.active && o.other === a) o.kind === "fox" ? this.giveUp(o) : (o.other = null);
    if (!a.alt) this.onPrint?.(a.x, a.z, fx / l, fz / l, 2);
    this.onKill?.({ kind: a.kind, x: a.x, z: a.z, local, hunt: !!a.scene?.joined || this.joinedHunt() !== null, kg: a.kg, ref: a });
  }
  private take(a: Animal): void {
    if (!a.active || a.state !== "dead") return;
    if (this.onTake?.({ kind: a.kind, x: a.x, z: a.z, local: true, hunt: false, kg: a.kg, ref: a }) !== false) a.active = false;
  }
  /** src/npcshare: each ambient animal that is up and about, for another player's screen */
  shareable(fn: (a: SharedAnimal, key: Body) => void): void {
    for (const a of this.animals) if (a.active && a.amb && a.body && !a.scene && a.state !== "dead" && a.state !== "perch") fn(a, a.body);
  }

  /** src/npcshare: each person of my hunting parties, and each party's dog, for another player's screen */
  shareableHunters(fn: (b: Body, look: Look) => void, dog: (a: SharedAnimal, key: Body) => void): void {
    for (const s of this.scenes) {
      if (!s.active || s.kind !== "hunters") continue;
      for (const p of s.people) if (p.active) fn(p.body, p.look);
      for (const a of s.animals) if (a.active && a.kind === "dog" && a.body && a.state !== "dead") dog(a, a.body);
    }
  }

  shareableScenes(person: (b: Body, look: Look) => void): void {
    for (const s of this.scenes) {
      if (!s.active || s.kind === "hunters" || s.kind === "laavu" || s.kind === "herder") continue;
      for (const p of s.people) if (p.active && (p.mode === "walk" || p.mode === "stand" || p.mode === "wave")) person(p.body, p.look);
    }
  }

  isSceneBody(b: Body): boolean {
    for (const s of this.scenes) {
      if (!s.active || s.kind === "hunters") continue;
      for (const p of s.people) if (p.body === b) return true;
    }
    return false;
  }

  isJoinedHunter(b: Body): boolean {
    for (const s of this.scenes) if (s.active && s.joined && s.kind === "hunters" && s.people.some((p) => p.body === b)) return true;
    return false;
  }

  /** src/npcshare: another player took my hunting party over; it ends here and the bodies it was sent under are returned */
  releaseHunt(b: Body): Body[] | null {
    for (const s of this.scenes) {
      if (!s.active || s.kind !== "hunters" || s.joined || !s.people.some((p) => p.body === b)) continue;
      const out = s.people.map((p) => p.body);
      for (const a of s.animals) if (a.kind === "dog" && a.body) out.push(a.body);
      this.endScene(s);
      return out;
    }
    return null;
  }

  /** src/npcshare: the dog copies of another player's party near (x, z) go with the party */
  dropDogMirrors(owner: number, x: number, z: number, r: number): void {
    for (let i = 0; i < this.aims.length; i++) {
      const q = this.aims[i];
      if (q.key >= 0 && Math.floor(q.key / 256) === owner && this.mirrors[i].kind === "dog" && Math.hypot(q.x - x, q.z - z) < r) this.unmirror(q.key);
    }
  }

  /** src/npcshare: a hunting party that was another player's becomes mine: these people (and a dog), walking on; the one nearest (x, z) is returned */
  adoptHunt(members: readonly { x: number; z: number; yaw: number; look: Look }[], x: number, z: number): Body | null {
    if (!members.length || this.randomScenes() >= MAX_SCENES) return null;
    let fx = 0,
      fz = 0;
    for (const m of members) (fx -= Math.sin(m.yaw)), (fz -= Math.cos(m.yaw));
    const s = this.newScene("hunters", members[0].x, members[0].z, fx, fz);
    if (!s) return null;
    let best: Person | null = null,
      bd = Infinity;
    for (const m of members) {
      const p = this.newPerson(s, "hunter", m.x, m.z, "hunter");
      if (!p) break;
      p.look = m.look;
      p.prop = 1;
      p.mode = "walk";
      p.yaw = m.yaw;
      const d = Math.hypot(m.x - x, m.z - z);
      if (d < bd) (bd = d), (best = p);
    }
    if (!best) {
      this.endScene(s);
      return null;
    }
    const dog = this.newAnimal("dog", members[0].x + s.dx * 8, members[0].z + s.dz * 8, "range", s);
    if (dog) (dog.ax = members[0].x), (dog.az = members[0].z);
    s.a = this.rng.range(35, 70);
    return best.body;
  }

  /** Another player's animal `key` is here (m, radians): species in ANIMAL_KINDS, posture 0 plain / 1 owl in flight / 3 fox buried. False when it was not drawn. */
  mirror(
    key: number,
    kind: AnimalKind,
    x: number,
    y: number,
    z: number,
    yaw: number,
    v: number,
    alt: number,
    scale: number,
    posture: number,
    appear: boolean,
  ): boolean {
    let i = this.aims.findIndex((q) => q.key === key);
    if (i < 0) {
      if (!appear) return false;
      i = this.aims.findIndex((q) => q.key < 0);
      if (i < 0) return false;
      const a = this.mirrors[i];
      a.active = true;
      a.x = x;
      a.y = y;
      a.z = z;
      a.yaw = yaw;
      a.pitch = a.roll = a.sink = 0;
      a.phase = (key * 0.37) % 6;
    }
    const last = this.aims[i];
    if (this.mirrors[i].kind !== kind || Math.hypot(last.x - x, last.z - z) > Math.max(8, last.v * (last.age + 2) + 4)) {
      if (!appear) {
        this.unmirror(key);
        return false;
      }
      this.mirrors[i].x = x;
      this.mirrors[i].y = y;
      this.mirrors[i].z = z;
    }
    const q = this.aims[i];
    q.key = key;
    q.x = x;
    q.y = y;
    q.z = z;
    q.yaw = yaw;
    q.v = v;
    q.age = 0;
    const a = this.mirrors[i];
    a.kind = kind;
    a.alt = alt;
    a.v = v;
    a.scale = scale;
    a.state = kind === "owl" && posture === 1 ? "fly" : kind === "fox" && posture === 3 ? "buried" : "";
    a.flap = alt > 0.05 && v > 1 ? 1 : 0;
    return true;
  }

  clearMirrors(): void {
    for (const q of this.aims) q.key = -1;
    for (const a of this.mirrors) a.active = false;
  }

  unmirror(key: number): void {
    const i = this.aims.findIndex((q) => q.key === key);
    if (i < 0) return;
    this.aims[i].key = -1;
    this.mirrors[i].active = false;
  }

  eachMirror(fn: (key: number, x: number, y: number, z: number, age: number) => void): void {
    for (let i = 0; i < MAX_MIRRORS; i++)
      if (this.aims[i].key >= 0) fn(this.aims[i].key, this.mirrors[i].x, this.mirrors[i].y + this.mirrors[i].alt, this.mirrors[i].z, this.aims[i].age);
  }

  private stepMirrors(dt: number): void {
    const k = Math.min(1, dt * MIRROR_EASE);
    for (let i = 0; i < MAX_MIRRORS; i++) {
      const q = this.aims[i];
      if (q.key < 0) continue;
      const a = this.mirrors[i];
      q.age += dt;
      const ahead = Math.min(q.age, 0.6) * q.v;
      const tx = q.x - Math.sin(q.yaw) * ahead,
        tz = q.z - Math.cos(q.yaw) * ahead;
      const px = a.x,
        pz = a.z;
      a.x += (tx - a.x) * k;
      a.z += (tz - a.z) * k;
      a.y += (q.y - a.y) * k;
      a.yaw += Math.atan2(Math.sin(q.yaw - a.yaw), Math.cos(q.yaw - a.yaw)) * k;
      const moved = Math.hypot(a.x - px, a.z - pz);
      a.phase = (a.phase + moved * 7) % (Math.PI * 200);
    }
  }

  remoteKill(kind: AnimalKind, x: number, z: number): void {
    let best: Animal | null = null,
      bd = 12;
    for (const a of this.animals) {
      if (!a.active || a.kind !== kind || a.state === "dead") continue;
      const d = Math.hypot(a.x - x, a.z - z);
      if (d < bd) (bd = d), (best = a);
    }
    let near = -1,
      nd = 12;
    for (let i = 0; i < MAX_MIRRORS; i++) {
      const m = this.mirrors[i];
      const d = Math.hypot(m.x - x, m.z - z);
      if (this.aims[i].key >= 0 && m.kind === kind && d < nd) (nd = d), (near = i);
    }
    if (near >= 0) this.unmirror(this.aims[near].key);
    if (!best && this.cam.distanceTo(_V.set(x, this.world.heightAt(x, z), z)) < DRAW_ANIMAL) {
      best = this.newAnimal(kind, x, z, "dead");
      if (best) best.st = 0;
    }
    if (best) this.kill(best, 0, 1, false);
  }
  joinedHunt(): Scene | null {
    for (const s of this.scenes) if (s.active && s.kind === "hunters" && s.joined) return s;
    return null;
  }
  joinHunt(x: number, z: number, on: boolean, moose = false, r = 40): boolean {
    for (const s of this.scenes) {
      if (!s.active || s.kind !== "hunters") continue;
      if (on && !s.people.some((p) => Math.hypot(p.x - x, p.z - z) < r)) continue;
      if (!on && !s.joined) continue;
      s.joined = on;
      s.moose = on && moose;
      s.findT = this.rng.range(12, 22);
      s.st = 0;
      if (on) for (const p of s.people) p.mode = "walk";
      return true;
    }
    return false;
  }
  private lastCtx: Ctx | null = null;

  hunterSay(text: string, x: number, z: number, r = 90): boolean {
    let best: Person | null = null,
      bd = r;
    for (const p of this.people) {
      if (!p.active || p.body.role !== "hunter") continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bd) (bd = d), (best = p);
    }
    if (!best || !this.lastCtx) return false;
    this.lastCtx.say(text, best.x, best.y + 2, best.z, true, "Hunter");
    return true;
  }

  private stepJoined(c: Ctx, s: Scene): void {
    const fx = -Math.sin(c.pyaw),
      fz = -Math.cos(c.pyaw);
    const moving = Math.hypot(this.sense0.vx, this.sense0.vz) > 0.6;
    s.x = c.px;
    s.z = c.pz;
    s.dx += (fx - s.dx) * Math.min(1, c.dt);
    s.dz += (fz - s.dz) * Math.min(1, c.dt);
    const l = Math.hypot(s.dx, s.dz) || 1;
    for (let i = 0; i < s.people.length; i++) {
      const p = s.people[i];
      const side = (Math.floor(i / 2) + 1) * 8 * (i % 2 ? 1 : -1);
      p.tx = c.px - (s.dz / l) * side + (s.dx / l) * 1;
      p.tz = c.pz + (s.dx / l) * side + (s.dz / l) * 1;
      const far = Math.hypot(p.tx - p.x, p.tz - p.z) > 6;
      p.mode = moving || far ? "walk" : "stand";
    }
    if (Math.hypot(s.people[0].x - c.px, s.people[0].z - c.pz) > 150 || c.pmode === "drive" || c.pmode === "inside") {
      s.joined = false;
      this.onEvent?.("huntLeft", c.px, c.pz);
      return;
    }
    s.findT -= c.dt;
    if (s.findT > 0) return;
    s.findT = this.rng.range(35, 60);
    const dog = s.animals.find((a) => a.active && a.kind === "dog") ?? null;
    if (s.moose && this.moose) {
      for (let k = 0; k < 16; k++) {
        const side = this.rng.chance(0.5) ? 1 : -1,
          d = this.rng.range(80, 110);
        const a = Math.atan2(s.dz, s.dx) + side * this.rng.range(1.0, 1.5);
        const x = c.px + Math.cos(a) * d,
          z = c.pz + Math.sin(a) * d;
        if (!this.okSpot(x, z, 0) || !spawnHidden(c, x, this.world.heightAt(x, z), z, 400, 60, 3)) continue;
        const tx = c.px + (s.dx / l) * 45 - (x - c.px) * 0.8,
          tz = c.pz + (s.dz / l) * 45 - (z - c.pz) * 0.8;
        if (this.moose.spawnAt(x, z, tx, tz, "bull", "walk")) {
          s.moose = false;
          if (dog) (dog.state = "bay"), (dog.st = 0), (dog.ax = x), (dog.az = z);
          this.onEvent?.("huntMoose", x, z);
          return;
        }
      }
      s.findT = 5;
      return;
    }
    const dp = daypart(c.hour);
    const kind = pickW(this.rng, dp === 0 ? HUNT_W[0] : dp === 1 ? HUNT_W[1] : HUNT_W[2]);
    const a = kind ? this.spawnAmbient(c, kind, "woods") : null;
    if (!a) {
      s.findT = 6;
      return;
    }
    if (dog) {
      dog.state = "bay";
      dog.st = 0;
      dog.ax = a.tx + this.rng.range(-3, 3);
      dog.az = a.tz + this.rng.range(-3, 3);
    }
    this.onEvent?.("dogFound", a.tx, a.tz);
  }

  spawnAmbient(c: Ctx, kind: AnimalKind, zone: Zone): Animal | null {
    const r = this.rng,
      w = this.world;
    const town = zone !== "woods";
    const vx = c.px - c.cam.x,
      vz = c.pz - c.cam.z;
    const va = Math.hypot(vx, vz) > 0.5 ? Math.atan2(vz, vx) : Math.atan2(-Math.cos(c.pyaw), -Math.sin(c.pyaw));
    if (kind === "squirrel" && zone === "town" && this.density(c.px, c.pz) < 0.03) kind = "hare";
    const minF = zone === "woods" && kind !== "ptarmigan" && kind !== "raven" ? 0.05 : 0;
    let tx = 0,
      tz = 0,
      ok = false;
    for (let k = 0; k < 14 && !ok; k++) {
      const a = va + r.range(-0.42, 0.42),
        d = r.range(zone === "town" ? 14 : 18, zone === "town" ? 34 : 42);
      tx = c.px + Math.cos(a) * d;
      tz = c.pz + Math.sin(a) * d;
      ok =
        this.okSpot(tx, tz, minF, kind === "fox" || kind === "raven", town) && !(zone === "town" && w.isOnRoad(tx, tz) && kind !== "fox" && kind !== "raven");
    }
    if (!ok) return null;
    if (kind === "ptarmigan" && zone === "town" && !w.pisteAt(tx, tz)) kind = "raven";
    const flier = BIRD.has(kind);
    const alt0 = kind === "raven" ? r.range(16, 22) : kind === "owl" ? 7 : flier ? 5 : 0;
    let sx = 0,
      sz = 0;
    ok = false;
    for (let k = 0; k < 18 && !ok; k++) {
      const a = va + (r.chance(0.5) ? 1 : -1) * r.range(1.05, 2.0),
        d = r.range(zone === "town" ? 22 : 26, kind === "raven" ? 85 : 55);
      sx = c.px + Math.cos(a) * d;
      sz = c.pz + Math.sin(a) * d;
      if (!flier && !this.okSpot(sx, sz, 0, true, true)) continue;
      ok = spawnHidden(c, sx, w.heightAt(sx, sz) + alt0, sz, 400, 20, 1.5);
    }
    if (!ok) return null;
    const n = kind === "ptarmigan" ? (LOW ? 3 : 4 + r.int(3)) : kind === "jay" || kind === "raven" ? 1 + r.int(2) : 1;
    let lead: Animal | null = null;
    for (let i = 0; i < n; i++) {
      const ox = i ? r.range(-3, 3) : 0,
        oz = i ? r.range(-3, 3) : 0;
      const a = this.newAnimal(kind, sx + ox, sz + oz, flier ? "glide" : "enter");
      if (!a) break;
      a.amb = true;
      a.tx = tx + ox;
      a.tz = tz + oz;
      a.yaw = Math.atan2(-(a.tx - a.x), -(a.tz - a.z));
      a.alt = alt0 + (i ? r.range(-0.6, 0.6) : 0);
      a.zig = a.alt;
      a.ay = 0;
      if (kind === "ptarmigan") a.flock = lead ? lead.flock : this.animals.indexOf(a) + 1;
      if (kind === "owl") {
        this.perchOnTree(a, tx, tz, 14);
        a.tx = a.x;
        a.tz = a.z;
        a.x = sx;
        a.z = sz;
        a.alt = a.zig = Math.max(alt0, a.ay + 1.5);
      }
      if (kind === "raven") {
        a.state = "circle";
        a.ax = tx;
        a.az = tz;
      }
      lead ??= a;
    }
    return lead;
  }
  private arrived(a: Animal): void {
    a.st = 0;
    a.v = a.kind === "hare" ? a.v * 0.3 : a.v;
    a.alt = a.kind === "owl" ? a.ay : 0;
    if (a.kind === "owl") (a.x = a.tx), (a.z = a.tz);
    a.ax = a.x;
    a.az = a.z;
    a.tx = a.x;
    a.tz = a.z;
    a.zig = 0;
    a.state =
      a.kind === "hare"
        ? "sit"
        : a.kind === "fox"
          ? "listen"
          : a.kind === "squirrel"
            ? "situp"
            : a.kind === "owl"
              ? "perch"
              : a.kind === "jay"
                ? "flit"
                : "feed";
    if (a.kind === "jay" && a.cool <= 0) audio.play("jayCall", _V.set(a.x, a.y + 1, a.z), { gain: 0.6, ref: 12 }), (a.cool = 4);
  }

  private perchOnTree(a: Animal, x: number, z: number, r: number): void {
    let best = -1,
      bx = x,
      bz = z,
      bh = 6;
    forestRegistry.current?.eachTrunk(x, z, Math.max(6, r), (tx, tz, _tr, h) => {
      if (h < 3.5 || h > 11) return;
      const s = -Math.hypot(tx - x, tz - z) - Math.abs(h - 6) * 0.5;
      if (best === -1 || s > best) {
        best = s;
        bx = tx;
        bz = tz;
        bh = h;
      }
    });
    a.x = a.ax = bx;
    a.z = a.az = bz;
    a.y = this.world.heightAt(bx, bz);
    a.ay = best === -1 ? 0.8 : bh * 0.97 - 0.35;
    a.alt = a.ay;
    const py = a.y + a.ay;
    let pr = this.perches.find((q) => q.live && Math.abs(q.x - bx) < 0.3 && Math.abs(q.z - bz) < 0.3 && Math.abs(q.y - py) < 0.3);
    pr ??= this.perches.find((q) => !q.live) ?? this.perches[0];
    if (!pr.live) (pr.live = true), (pr.yaw = this.rng.next() * Math.PI * 2);
    pr.x = bx;
    pr.y = py;
    pr.z = bz;
    pr.snag = best === -1 ? a.ay : 0;
  }

  private aimAcross(a: Animal, c: Ctx): void {
    const fx = -Math.sin(c.pyaw),
      fz = -Math.cos(c.pyaw);
    const d = this.rng.range(20, 45);
    const cx = c.px + fx * d,
      cz = c.pz + fz * d;
    const ex = cx + (cx - a.x),
      ez = cz + (cz - a.z);
    a.tx = ex;
    a.tz = ez;
    a.yaw = Math.atan2(-(ex - a.x), -(ez - a.z));
  }

  startScene(c: Ctx, kind: SceneKind, debug = false): Scene | null {
    if (kind !== "lost" && this.randomScenes() >= MAX_SCENES) {
      if (!debug) return null;
      const old = this.scenes.find((s) => s.active && s.kind !== "laavu");
      if (old) this.endScene(old);
    }
    const fx = -Math.sin(c.pyaw),
      fz = -Math.cos(c.pyaw);
    const near = (d: number, side = 0) => {
      if (debug) return SPOT.set(c.px + fx * d - fz * side, c.pz + fz * d + fx * side);
      return this.findSpot(c, d * 0.8, d * 1.3, kind === "photographers" ? 0 : 0.08, true, 0.2);
    };
    const ctx: SceneStart = { c, debug, fx, fz, near };
    switch (kind) {
      case "chase":
        return this.startChaseScene(ctx);
      case "scraps":
        return this.startScrapsScene(ctx);
      case "mob":
        return this.startMobScene(ctx);
      case "wolverine":
        return this.startWolverineScene(ctx);
      case "hunters":
        return this.startHuntersScene(ctx);
      case "herder":
        return this.startHerderScene(ctx);
      case "snowshoe":
        return this.startSnowshoeScene(ctx);
      case "photographers":
        return this.startPhotographersScene(ctx);
      case "lost":
        return this.startLostScene(ctx);
    }
    return null;
  }

  private startChaseScene({ c, debug, near }: SceneStart): Scene | null {
    const r = this.rng;
    const sp = near(debug ? 20 : 45);
    if (!sp) return null;
    const s = this.newScene("chase", sp.x, sp.z, sp.x - c.px, sp.z - c.pz)!;
    const hare = this.newAnimal("hare", sp.x, sp.z, "sit", s);
    const ang = r.next() * Math.PI * 2;
    const fox = this.newAnimal("fox", sp.x + Math.cos(ang) * 22, sp.z + Math.sin(ang) * 22, "stalk", s);
    if (!hare || !fox) return this.fail(s);
    fox.other = hare;
    hare.yaw = r.next() * 6.28;
    return s;
  }

  private startScrapsScene({ debug, near }: SceneStart): Scene | null {
    const r = this.rng;
    const sp = near(debug ? 18 : 50);
    if (!sp) return null;
    const s = this.newScene("scraps", sp.x, sp.z, 1, 0)!;
    const fox = this.newAnimal("fox", sp.x + 1.2, sp.z, "scraps", s);
    for (let i = 0; i < 2; i++) {
      const rv = this.newAnimal("raven", sp.x + r.range(-2.5, 2.5), sp.z + r.range(-2.5, 2.5), "ground", s);
      if (rv) (rv.ax = sp.x), (rv.az = sp.z);
    }
    if (!fox) return this.fail(s);
    fox.ax = sp.x;
    fox.az = sp.z;
    return s;
  }

  private startMobScene({ debug, near }: SceneStart): Scene | null {
    const r = this.rng;
    const sp = near(debug ? 16 : 40);
    if (!sp) return null;
    const s = this.newScene("mob", sp.x, sp.z, 1, 0)!;
    const owl = this.newAnimal("owl", sp.x, sp.z, "perch", s);
    if (!owl) return this.fail(s);
    this.perchOnTree(owl, sp.x, sp.z, 12);
    for (let i = 0; i < (LOW ? 2 : 3); i++) {
      const j = this.newAnimal("jay", owl.x + r.range(-4, 4), owl.z + r.range(-4, 4), "mob", s);
      if (j) (j.other = owl), (j.alt = owl.alt + r.range(-1.5, 0.5));
    }
    return s;
  }

  private startWolverineScene({ c, debug, fx, fz }: SceneStart): Scene | null {
    const r = this.rng;
    const sp = debug ? SPOT.set(c.px + fx * 30 - fz * 25, c.pz + fz * 30 + fx * 25) : this.findSpot(c, 70, 100, 0.05, true);
    if (!sp) return null;
    const s = this.newScene("wolverine", sp.x, sp.z, 1, 0)!;
    const w = this.newAnimal("wolverine", sp.x, sp.z, "lope", s);
    if (!w) return this.fail(s);
    this.aimAcross(w, c);
    for (let i = 0; i < 2; i++) {
      const rv = this.newAnimal("raven", sp.x - 6 * i, sp.z, "follow", s);
      if (rv) (rv.other = w), (rv.alt = r.range(12, 18));
    }
    return s;
  }

  private startHuntersScene({ c, debug, near }: SceneStart): Scene | null {
    const r = this.rng;
    const sp = near(debug ? 25 : 110);
    if (!sp) return null;
    const s = this.newScene("hunters", sp.x, sp.z, -(sp.z - c.pz), sp.x - c.px)!;
    if (r.chance(0.5)) (s.dx = -s.dx), (s.dz = -s.dz);
    const n = LOW ? 2 : 2 + r.int(2);
    for (let i = 0; i < n; i++) {
      const p = this.newPerson(s, "hunter", sp.x - s.dx * i * 4 + s.dz * (i - 1) * 6, sp.z - s.dz * i * 4 - s.dx * (i - 1) * 6, "hunter");
      if (!p) break;
      p.prop = 1;
      p.mode = "walk";
      p.yaw = Math.atan2(-s.dx, -s.dz);
    }
    const dog = this.newAnimal("dog", sp.x + s.dx * 8, sp.z + s.dz * 8, "range", s);
    if (dog) (dog.ax = sp.x), (dog.az = sp.z);
    s.a = r.range(35, 70);
    return s;
  }

  private startHerderScene({ c, debug, fx, fz }: SceneStart): Scene | null {
    const r = this.rng;
    const sp = debug ? SPOT.set(c.px + fx * 35 - fz * 30, c.pz + fz * 35 + fx * 30) : this.findSpot(c, 110, 150, 0.03, true);
    if (!sp) return null;
    const s = this.newScene("herder", sp.x, sp.z, 0, 0)!;
    const tx = c.px + fx * (debug ? 35 : 40),
      tz = c.pz + fz * (debug ? 35 : 40);
    s.dx = tx - sp.x;
    s.dz = tz - sp.z;
    const l = Math.hypot(s.dx, s.dz) || 1;
    s.dx /= l;
    s.dz /= l;
    const h = this.newPerson(s, "herder", sp.x, sp.z, "herder");
    if (!h) return this.fail(s);
    h.mode = "ride";
    h.yaw = Math.atan2(-s.dx, -s.dz);
    const n = LOW ? 4 : 5 + r.int(3);
    for (let i = 0; i < n && i < MAX_DEER; i++) {
      const d = this.deer[i];
      if (d.ridden) continue;
      d.active = true;
      d.ox = r.range(-7, 7);
      d.oz = r.range(7, 20);
      d.x = sp.x + s.dx * d.oz - s.dz * d.ox;
      d.z = sp.z + s.dz * d.oz + s.dx * d.ox;
      d.y = this.world.heightAt(d.x, d.z);
      d.yaw = h.yaw;
      d.v = 0;
      d.tint = reindeerTintOf(r.next());
      d.scale = r.range(0.85, 1.05) * (i === n - 1 ? 0.72 : 1);
    }
    return s;
  }

  private startSnowshoeScene({ c, debug, near }: SceneStart): Scene | null {
    const r = this.rng;
    const sp = near(debug ? 22 : 100);
    if (!sp) return null;
    const s = this.newScene("snowshoe", sp.x, sp.z, -(sp.z - c.pz), sp.x - c.px)!;
    if (r.chance(0.5)) (s.dx = -s.dx), (s.dz = -s.dz);
    const n = LOW ? 3 : 4 + r.int(2);
    for (let i = 0; i < n; i++) {
      const p = this.newPerson(
        s,
        i === 0 ? "guide" : "snowshoer",
        sp.x - s.dx * i * 2.2,
        sp.z - s.dz * i * 2.2,
        i === 0 ? "local" : r.chance(0.5) ? "ski" : "street",
      );
      if (!p) break;
      p.prop = 3;
      p.mode = "walk";
      p.torch = this.night;
      p.yaw = Math.atan2(-s.dx, -s.dz);
      if (i === 0) {
        p.look.jacket = new THREE.Color("#c8301c");
        p.look.feat = (p.look.feat ?? 0) | FEAT.BACKPACK | FEAT.REFLECT;
      }
    }
    return s;
  }

  private startPhotographersScene({ c, debug, fx, fz }: SceneStart): Scene | null {
    const r = this.rng;
    let sp: { x: number; z: number } | null = null;
    if (debug) sp = SPOT.set(c.px + fx * 14, c.pz + fz * 14);
    else
      for (let k = 0; k < 20 && !sp; k++) {
        const q = this.findSpot(c, 45, 90, 0, true);
        if (q && (this.density(q.x, q.z) < 0.25 || this.world.heightAt(q.x, q.z) > fellY(420))) sp = q;
      }
    if (!sp) return null;
    const s = this.newScene("photographers", sp.x, sp.z, 1, 0)!;
    const n = LOW ? 2 : 2 + r.int(2);
    const face = r.next() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const p = this.newPerson(
        s,
        "photographer",
        sp.x + Math.cos(i * 2.1) * (2 + i * 1.6),
        sp.z + Math.sin(i * 2.1) * (2 + i * 1.6),
        r.chance(0.5) ? "street" : "ski",
      );
      if (!p) break;
      p.yaw = face + r.range(-0.3, 0.3);
      p.prop = 4;
      p.px = p.x - Math.sin(p.yaw) * 0.7;
      p.pz = p.z - Math.cos(p.yaw) * 0.7;
      p.pyaw = p.yaw;
      p.lookUp = r.range(0.2, 0.6);
      p.torch = false;
    }
    return s;
  }

  private startLostScene({ c, debug, near }: SceneStart): Scene | null {
    if (this.scenes.some((q) => q.active && q.kind === "lost")) return null;
    const sp = near(debug ? 10 : 60);
    if (!sp) return null;
    const s = this.newScene("lost", sp.x, sp.z, 1, 0)!;
    const p = this.newPerson(s, "lost", sp.x, sp.z, "ski");
    if (!p) return this.fail(s);
    p.mode = "wave";
    p.yaw = Math.atan2(-(c.px - sp.x), -(c.pz - sp.z));
    p.torch = this.night;
    return s;
  }

  private fail(s: Scene): null {
    this.endScene(s);
    return null;
  }

  private buildSites(): void {
    this.sitesBuilt = true;
    const w = this.world;
    const cand: { x: number; z: number; yaw: number; s: number }[] = [];
    const r = new Rng(77);
    for (const rd of w.features.roads) {
      if (rd.kind !== "path" && rd.kind !== "track") continue;
      for (let i = 1; i < rd.points.length; i += 3) {
        const [x0, z0] = rd.points[i - 1],
          [x1, z1] = rd.points[i];
        const dx = x1 - x0,
          dz = z1 - z0,
          l = Math.hypot(dx, dz);
        if (l < 1) continue;
        const side = r.chance(0.5) ? 1 : -1;
        const x = x1 - (dz / l) * 14 * side,
          z = z1 + (dx / l) * 14 * side;
        const dv = Math.hypot(x - FOREST_VILLAGE.x, z - FOREST_VILLAGE.z);
        if (dv < 450 || dv > 2200) continue;
        if (!this.okSpot(x, z, 0.12)) continue;
        const h = w.heightAt(x, z);
        if (Math.abs(w.heightAt(x + 4, z) - h) > 1.2 || Math.abs(w.heightAt(x, z + 4) - h) > 1.2) continue;
        cand.push({ x, z, yaw: Math.atan2(-(x1 - x), -(z1 - z)), s: this.density(x, z) + r.next() * 0.3 });
      }
    }
    cand.sort((a, b) => b.s - a.s);
    const geo = M.laavuGeo();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const fgeo = M.flameGeo();
    const fmat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: true,
    });
    artMaterial("sparks", fmat);
    const ggeo = new THREE.CircleGeometry(3.2, 20).rotateX(-Math.PI / 2);
    const gmat = new THREE.MeshBasicMaterial({
      color: 0xff7a30,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      map: glowTexture(),
      fog: true,
    });
    artMaterial("lampPools", gmat);
    for (const c of cand) {
      if (this.sites.length >= MAX_SITES) break;
      if (this.sites.some((s) => Math.hypot(s.x - c.x, s.z - c.z) < 500)) continue;
      const y = w.heightAt(c.x, c.z);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = "forest-laavu";
      mesh.position.set(c.x, y - 0.05, c.z);
      mesh.rotation.y = c.yaw;
      mesh.updateMatrix();
      mesh.matrixAutoUpdate = false;
      const flame = new THREE.Mesh(fgeo, fmat);
      flame.position.set(c.x, y + 0.05, c.z);
      flame.name = "forest-laavu-fire";
      const glow = new THREE.Mesh(ggeo, gmat);
      glow.position.set(c.x, y + 0.08, c.z);
      glow.name = "forest-laavu-glow";
      glow.renderOrder = 2;
      mesh.visible = flame.visible = glow.visible = false;
      this.group.add(mesh, flame, glow);
      this.sites.push({ x: c.x, y, z: c.z, yaw: c.yaw, mesh, flame, glow, scene: null, crackle: 0, lit: 0 });
    }
  }
  get siteList(): { x: number; z: number; yaw: number }[] {
    return this.sites.map((s) => ({ x: s.x, z: s.z, yaw: s.yaw }));
  }

  private updateSites(c: Ctx): void {
    FOREST_POIS.length = 0;
    const h = ((c.hour % 24) + 24) % 24;
    const occupied = !(h >= 1 && h < 7);
    for (const s of this.sites) {
      const d = Math.hypot(s.x - c.px, s.z - c.pz);
      const vis = d < 520;
      s.mesh.visible = vis;
      if (d < 260 && FOREST_POIS.length < POI_POOL.length) {
        const p = POI_POOL[FOREST_POIS.length];
        p.x = s.x;
        p.z = s.z;
        FOREST_POIS.push(p);
      }
      if (!s.scene && occupied && d < 170 && d > 25 && !this.paused && unseen(c, s.x, s.y, s.z, 400)) this.fillSite(c, s);
      if (s.scene && d > 260) this.endScene(s.scene);
      const lit = s.scene ? 1 : 0.25;
      s.lit += (lit - s.lit) * Math.min(1, c.dt * 0.5);
      const fv = vis && d < 300;
      s.flame.visible = fv && s.lit > 0.3;
      s.glow.visible = fv;
      if (fv) {
        const t = c.time;
        const f = 0.85 + 0.15 * Math.sin(t * 13 + Math.sin(t * 7.3) * 2) + 0.08 * Math.sin(t * 23.1);
        s.flame.scale.set(s.lit * (0.9 + 0.1 * Math.sin(t * 9)), s.lit * f * 1.1, s.lit * (0.9 + 0.1 * Math.cos(t * 8)));
        s.flame.rotation.y = t * 0.7;
        (s.glow.material as THREE.MeshBasicMaterial).opacity = 0.1 + 0.14 * s.lit * f;
      }
      s.crackle -= c.dt;
      if (s.crackle <= 0 && d < 28 && s.lit > 0.3) {
        s.crackle = this.rng.range(0.25, 0.8);
        audio.play("fireCrackle", _V.set(s.x, s.y + 0.4, s.z), { gain: 0.5 * s.lit, ref: 3, bus: "amb" });
      }
    }
  }

  private fillSite(c: Ctx, site: Site): void {
    const s = this.newScene("laavu", site.x, site.z, Math.sin(site.yaw), Math.cos(site.yaw));
    if (!s) return;
    s.site = site;
    site.scene = s;
    const r = this.rng;
    const n = LOW ? 2 : 2 + r.int(2);
    const cs = Math.cos(site.yaw),
      sn = Math.sin(site.yaw);
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1;
      const lx = i < 2 ? side * 1.9 : 0.6,
        lz = i < 2 ? -0.2 + (i >> 1) * 0.6 : 2.85;
      const x = site.x + lx * cs + lz * sn,
        z = site.z - lx * sn + lz * cs;
      const p = this.newPerson(s, "camper", x, z, r.chance(0.6) ? "local" : "street");
      if (!p) break;
      p.mode = "sit";
      p.prop = i < 2 ? 2 : 0;
      p.yaw = Math.atan2(-(site.x - x), -(site.z - z));
    }
    if (daypart(c.hour) !== 2)
      for (let i = 0; i < (LOW ? 1 : 2); i++) {
        const j = this.newAnimal("jay", site.x + r.range(-4, 4), site.z + r.range(-4, 4), "camp", s);
        if (j) (j.ax = site.x), (j.az = site.z), (j.alt = 0);
      }
  }

  private talked(p: Person, px: number, pz: number): void {
    const s = p.scene;
    if (p.mode !== "ride" && p.mode !== "sit") p.yaw = Math.atan2(-(px - p.x), -(pz - p.z));
    if (!s) return;
    if (s.kind === "laavu" && p.body.role === "camper") {
      if (this.stats.woodsT - this.makkaraT > 150 || this.makkaraT < 0) {
        this.makkaraT = this.stats.woodsT;
        this.theftArmed = this.rng.chance(0.45) ? this.rng.range(4, 12) : 0;
        this.onEvent?.("makkara", p.x, p.z);
      }
    } else if (s.kind === "hunters") {
      this.onEvent?.("hunterTalk", p.x, p.z);
    } else if (s.kind === "lost") {
      if (s.a === 0) {
        s.a = 1;
        this.onEvent?.("lostFollow", p.x, p.z);
      }
    }
  }

  update(c: Ctx): void {
    const t0 = performance.now();
    this.lastCtx = c;
    const dt = c.dt;
    this.frustum = c.frustum;
    this.cam.copy(c.cam);
    this.night = daypart(c.hour) === 2;
    if (!this.sitesBuilt) this.buildSites();
    const s = this.sense?.() ?? this.sense0;
    this.sense0 = s;
    const outside = c.pmode === "walk" || c.pmode === "ski" || c.pmode === "drive" || c.pmode === "crashed";
    this.zoneT -= dt;
    if (this.zoneT <= 0 || dt === 0) {
      this.zoneT = 0.5;
      const z = this.zoneOf(c);
      const rank = { none: 0, town: 1, open: 2, edge: 3, woods: 4 };
      if (rank[z] > rank[this.zone] && z !== "town") {
        this.animalT = 0;
        this.nextAnimal = Math.min(this.nextAnimal, this.rng.range(3, 8));
      }
      this.zone = z;
      this.stats.zone = z;
    }
    this.inWoods = outside && this.zone === "woods";
    this.stats.inWoods = this.inWoods;
    const dp = daypart(c.hour);
    if (dt > 0 && this.zone !== "none" && !this.paused) {
      const ceded = this.suppress?.(c.px, c.pz) ?? false;
      const cfg = AMBIENT[this.zone];
      let n = 0;
      for (const a of this.animals) if (a.active && a.amb && Math.hypot(a.x - c.px, a.z - c.pz) < 150) n++;
      this.stats.ambient = n;
      this.animalT += dt;
      if (this.animalT >= this.nextAnimal) {
        const k = !ceded && n < cfg.n && this.looseCount() < MAX_LOOSE ? pickW(this.rng, this.zone === "woods" ? ANIMAL_W[dp] : ZONE_W[this.zone][dp]) : null;
        if (k && this.spawnAmbient(c, k, this.zone)) {
          this.animalT = 0;
          this.nextAnimal = this.rng.range(cfg.gap[0], cfg.gap[1]) * (n === 0 ? 0.5 : 1);
        } else this.animalT = this.nextAnimal - (k ? 1 : 2.5);
      }
    }
    if (dt > 0 && this.inWoods && !this.paused) {
      this.stats.woodsT += dt;
      this.sceneT += dt;
      if (this.sceneT >= this.nextScene) {
        const k = pickW(this.rng, SCENE_W[dp]);
        const far = Math.hypot(c.px - FOREST_VILLAGE.x, c.pz - FOREST_VILLAGE.z) > 550;
        if (k && (k !== "lost" || (far && this.stats.woodsT - this.lostDone > 900)) && this.startScene(c, k)) {
          this.sceneT = 0;
          this.nextScene = this.rng.range(SCENE_GAP[0], SCENE_GAP[1]);
        } else this.sceneT = this.nextScene - 4;
      }
      // distant rifle shots on a hunting day: far away, never at anything you can see
      this.shotT -= dt;
      if (this.shotT <= 0) {
        const hunters = this.scenes.some((q) => q.active && q.kind === "hunters");
        this.shotT = hunters ? this.rng.range(35, 100) : this.rng.range(150, 400);
        if (dp === 0 && (hunters || this.rng.chance(0.5))) {
          const a = this.rng.next() * Math.PI * 2,
            d = this.rng.range(500, 900);
          audio.play("shotEcho", _V.set(c.px + Math.cos(a) * d, c.py + 30, c.pz + Math.sin(a) * d), {
            gain: 1,
            ref: 260,
            reverb: 0.9,
            bus: "amb",
            pitch: this.rng.range(0.9, 1.1),
          });
          if (this.rng.chance(0.4))
            audio.play("shotEcho", _V.set(c.px + Math.cos(a) * d, c.py + 30, c.pz + Math.sin(a) * d), {
              gain: 0.8,
              ref: 260,
              reverb: 0.9,
              bus: "amb",
              delay: this.rng.range(1.5, 4),
            });
          this.onEvent?.("shot", c.px, c.pz);
        }
      }
    }
    if (dt > 0) {
      this.stepMirrors(dt);
      for (const sc of this.scenes) if (sc.active) this.stepScene(c, sc);
      for (const a of this.animals) if (a.active) this.stepAnimal(c, a);
      for (const p of this.people) if (p.active) this.stepPerson(c, p);
      if (this.theftArmed > 0) {
        this.theftArmed -= dt;
        if (this.theftArmed <= 0) {
          const j = this.newAnimal("jay", c.px + 8, c.pz + 6, "thief");
          if (j) {
            j.alt = 3;
            this.onEvent?.("jayTheft", c.px, c.pz);
          }
        }
      }
    }
    this.updateSites(c);
    this.noises.length = 0;
    for (const p of this.people) {
      if (!p.active) continue;
      const b = p.body;
      b.x = p.x;
      b.y = p.y;
      b.z = p.z;
      b.yaw = p.yaw;
      if (Math.hypot(p.x - c.px, p.z - c.pz) < 30) c.bodies.push(b);
    }
    for (const a of this.animals) {
      if (!a.active || !a.body || Math.hypot(a.x - c.px, a.z - c.pz) > 160) continue;
      const b = a.body;
      b.x = a.x;
      b.y = a.y + (a.state === "dead" ? 0 : a.alt);
      b.z = a.z;
      b.yaw = a.yaw;
      const dead = a.state === "dead";
      if (a.kind !== "dog") {
        b.r = HIT[a.kind][0] * a.scale * (dead ? 1.6 : 1);
        b.h = dead ? 0.3 : HIT[a.kind][1] * a.scale;
        b.role = dead ? "game" : null;
      }
      c.bodies.push(b);
    }
    for (let i = 0; i < MAX_MIRRORS; i++) {
      const q = this.aims[i];
      if (q.key < 0 || Math.hypot(q.x - c.px, q.z - c.pz) > 160) continue;
      const m = this.mirrors[i];
      const b = this.mirrorBodies[i];
      b.x = m.x;
      b.y = m.y + m.alt;
      b.z = m.z;
      b.yaw = m.yaw;
      b.r = HIT[m.kind][0] * m.scale;
      b.h = HIT[m.kind][1] * m.scale;
      c.bodies.push(b);
    }
    let n = 0,
      np = 0,
      ns = 0;
    for (const a of this.animals) if (a.active) n++;
    for (const p of this.people) if (p.active) np++;
    for (const q of this.scenes) if (q.active) ns++;
    this.stats.active = n;
    this.stats.people = np;
    this.stats.scenesActive = ns;
    this.stats.lastMs = performance.now() - t0;
  }

  private threat(c: Ctx, a: Animal, flush: number): number {
    const d = Math.hypot(c.px - a.x, c.pz - a.z);
    const s = this.sense0;
    const sp = Math.hypot(s.vx, s.vz);
    let r = flush;
    if (s.sprint || sp > 4.5) r *= 1.8;
    if (s.vehicle) r *= 2.2;
    if (c.pmode === "inside" || c.pmode === "lift") return 0;
    for (const nz of this.noises) if (Math.hypot(nz.x - a.x, nz.z - a.z) < nz.r) return 2;
    return d < r ? 1 + (r - d) / r : 0;
  }

  private leave(a: Animal): void {
    if (BIRD.has(a.kind)) {
      a.state = "fly";
      a.st = 0;
      a.vy = 2;
    } else {
      a.state = "flee";
      a.st = 0;
    }
  }

  private stepAnimal(c: Ctx, a: Animal): void {
    const dt = c.dt;
    a.st += dt;
    a.life += dt;
    a.cool -= dt;
    const dx = c.px - a.x,
      dz = c.pz - a.z;
    const d = Math.hypot(dx, dz) || 1e-3;
    const mv = this.intent;
    mv.want = 0;
    mv.face = a.yaw;
    mv.turn = 4;
    mv.pitchT = 0;
    mv.rollT = 0;
    mv.d = d;
    mv.away = Math.atan2(dx, dz);
    mv.toP = Math.atan2(-dx, -dz);
    if (a.state === "dead") {
      this.stepDead(c, a, mv);
      return;
    }
    if (a.state === "enter" || a.state === "glide") this.stepArriving(c, a, mv);
    else this.stepByKind(c, a, mv);
    this.retireAmbient(c, a);
    if (!a.active) return;
    if (
      (d > 200 || (a.amb && a.life > 25 && d > 110) || (a.amb && !a.scene && a.life > 8 && this.suppress?.(a.x, a.z))) &&
      unseen(c, a.x, a.y + a.alt, a.z, 400)
    ) {
      a.active = false;
      return;
    }
    this.applyIntent(c, a, mv);
  }

  private stepDead(c: Ctx, a: Animal, mv: Intent): void {
    const dt = c.dt;
    const w = this.world;
    const { d } = mv;
    if (a.alt > 0) {
      a.vy -= 9.8 * dt;
      a.alt = Math.max(0, a.alt + a.vy * dt);
      a.x += a.tx * dt;
      a.z += a.tz * dt;
    }
    a.v = 0;
    a.flap = 0;
    a.y = w.heightAt(a.x, a.z);
    a.roll += (a.zig - a.roll) * Math.min(1, dt * 6);
    a.pitch += (0 - a.pitch) * Math.min(1, dt * 6);
    if (a.st > 900 || (a.st > 150 && d > 90 && unseen(c, a.x, a.y, a.z, 400))) a.active = false;
    return;
  }

  private stepArriving(c: Ctx, a: Animal, mv: Intent): void {
    const k = a.kind;
    const tdx = a.tx - a.x,
      tdz = a.tz - a.z,
      td = Math.hypot(tdx, tdz);
    mv.face = Math.atan2(-tdx, -tdz);
    if (a.state === "enter") {
      mv.want = Math.min(ENTER_V[k] ?? 4, td * 1.5 + 0.8);
      mv.turn = 8;
      mv.pitchT = k === "fox" ? -0.1 : 0;
      if (td < 1 || a.st > 18) this.arrived(a);
      else if (this.threat(c, a, 7) > 1.3) {
        this.arrived(a);
        if (k === "hare") this.bolt(c, a);
      }
    } else {
      mv.turn = 5;
      mv.want = (k === "owl" ? 6 : k === "jay" ? 6 : k === "capercaillie" ? 8 : 9) * Math.min(1, td / 5 + 0.25);
      const altT = a.ay + Math.min(a.zig - a.ay, td * 0.35);
      a.alt += (altT - a.alt) * Math.min(1, c.dt * 3);
      a.flap = k === "owl" ? (Math.sin(a.life * 3) > 0.6 ? 0.6 : 0.15) : td > 10 ? (Math.sin(a.life * 2 + a.seed * 5) > -0.2 ? 1 : 0.2) : 1;
      mv.pitchT = td < 3 ? 0.3 : 0;
      if (td < 0.5 || a.st > 25) {
        this.arrived(a);
        a.flap = 0;
      } else if ((k === "ptarmigan" || k === "capercaillie") && td < 6 && this.threat(c, a, 10) > 0) {
        this.arrived(a);
        this.burst(c, a);
      }
    }
  }

  private stepByKind(c: Ctx, a: Animal, mv: Intent): void {
    switch (a.kind) {
      case "hare":
        this.stepHare(c, a, mv);
        break;
      case "fox":
        this.stepFox(c, a, mv);
        break;
      case "wolverine":
        this.stepWolverine(c, a, mv);
        break;
      case "dog":
        this.stepDog(c, a, mv);
        break;
      case "squirrel":
        this.stepSquirrel(c, a, mv);
        break;
      case "ptarmigan":
      case "capercaillie":
        this.stepGrouse(c, a, mv);
        break;
      case "jay":
        this.stepJay(c, a, mv);
        break;
      case "raven":
        this.stepRaven(c, a, mv);
        break;
      case "owl":
        this.stepOwl(c, a, mv);
        break;
    }
  }

  private stepHare(c: Ctx, a: Animal, mv: Intent): void {
    const dt = c.dt;
    const r = this.rng;
    const { d, away, toP } = mv;
    const th = a.state === "bolt" ? 0 : this.threat(c, a, 14);
    if (a.state === "sit" || a.state === "hop" || a.state === "freeze") {
      if (th > 1.4 || (th > 0 && a.state === "freeze" && a.st > 1.5)) {
        this.bolt(c, a);
        return;
      }
      if (th > 0 && a.state !== "freeze" && d > 9) {
        a.state = "freeze";
        a.st = 0;
      }
      if (d < 4 && Math.hypot(this.sense0.vx, this.sense0.vz) > 4) {
        this.bolt(c, a);
        a.yaw = toP + (r.chance(0.5) ? 1.6 : -1.6);
        return;
      }
    }
    if (a.state === "sit") {
      mv.pitchT = 0.05 + Math.sin(a.life * 3 + a.seed * 9) * 0.03;
      if (a.st > r.range(3, 9)) {
        a.state = "hop";
        a.st = 0;
        const ang = a.yaw + r.range(-1.4, 1.4);
        a.tx = a.x - Math.sin(ang) * r.range(3, 7);
        a.tz = a.z - Math.cos(ang) * r.range(3, 7);
      }
    } else if (a.state === "freeze") {
      mv.pitchT = 0.18;
      if (th === 0 && a.st > 3) (a.state = "sit"), (a.st = 0);
    } else if (a.state === "hop") {
      mv.face = Math.atan2(-(a.tx - a.x), -(a.tz - a.z));
      mv.want = 1.4;
      if (Math.hypot(a.tx - a.x, a.tz - a.z) < 0.6 || a.st > 6) (a.state = "sit"), (a.st = 0);
    } else if (a.state === "bolt" || a.state === "flee") {
      const chaser = this.chaserOf(a);
      const base = chaser ? Math.atan2(chaser.x - a.x, chaser.z - a.z) : away;
      a.zig -= dt;
      if (a.zig <= 0) {
        a.zig = r.range(0.4, 0.9);
        a.tx = base + (r.chance(0.5) ? 1 : -1) * r.range(0.35, 0.9);
      }
      mv.face = a.tx;
      mv.turn = 14;
      mv.want = chaser ? 12.5 : 10;
      if (a.st > 7 && d > 70 && !chaser) this.despawnIfUnseen(c, a, true);
      if (a.st > 12 && !chaser) (a.state = "sit"), (a.st = 0);
    }
    return;
  }

  private stepFox(c: Ctx, a: Animal, mv: Intent): void {
    const dt = c.dt;
    const r = this.rng;
    const { d, away, toP } = mv;
    const th = this.threat(c, a, 11);
    const engaged = a.state === "stalk" || a.state === "chase";
    if (th > 1.5 && a.state !== "flee") {
      a.state = "flee";
      a.st = 0;
      if (a.other) this.giveUp(a);
    }
    if (a.state === "trot") {
      if (Math.hypot(a.tx - a.x, a.tz - a.z) < 3 || a.st > 25) {
        const ang = a.yaw + r.range(-1.2, 1.2);
        a.tx = a.x - Math.sin(ang) * 30;
        a.tz = a.z - Math.cos(ang) * 30;
        a.st = 0;
      }
      mv.face = Math.atan2(-(a.tx - a.x), -(a.tz - a.z)) + Math.sin(a.life * 0.8) * 0.35;
      mv.want = 2.3;
      mv.pitchT = -0.12;
      if (d < 32 && d > 12 && r.chance(dt * 0.25) && c.pmode !== "inside") (a.state = "stare"), (a.st = 0);
      else if (r.chance(dt * 0.12)) (a.state = "listen"), (a.st = 0);
    } else if (a.state === "listen") {
      mv.pitchT = -0.32;
      mv.rollT = Math.sin(a.st * 2) * 0.12;
      if (a.st > r.range(1.4, 2.6)) {
        a.state = "pounce";
        a.st = 0;
        a.vy = 4.6;
        a.alt = 0.01;
        if (d < 60) this.onEvent?.("pounce", a.x, a.z);
      }
    } else if (a.state === "pounce") {
      mv.want = 1.6;
      a.vy -= 11 * dt;
      a.alt += a.vy * dt;
      mv.pitchT = a.vy > 0 ? 0.55 : -1.35;
      mv.turn = 0;
      if (a.alt <= 0) {
        a.alt = 0;
        a.state = "buried";
        a.st = 0;
        a.v = 0;
        this.onPrint?.(a.x - Math.sin(a.yaw) * 0.3, a.z - Math.cos(a.yaw) * 0.3, -Math.sin(a.yaw), -Math.cos(a.yaw), 2.2);
      }
    } else if (a.state === "buried") {
      mv.pitchT = -1.15;
      a.sink = Math.min(0.12, a.sink + dt * 1.5);
      if (a.st > 1.4) {
        a.state = "shake";
        a.st = 0;
      }
    } else if (a.state === "shake") {
      a.sink = Math.max(0, a.sink - dt * 2);
      mv.rollT = Math.sin(a.st * 30) * 0.25 * (1 - a.st / 0.8);
      if (a.st > 0.8) (a.state = "trot"), (a.st = 0);
    } else if (a.state === "stare") {
      mv.face = toP;
      mv.pitchT = 0.05;
      if (a.st > r.range(2, 4)) {
        a.state = "leave";
        a.st = 0;
      }
    } else if (a.state === "leave") {
      mv.face = away + Math.sin(a.life * 0.6) * 0.3;
      mv.want = 3;
      if (a.st > 5 && d > 60) this.despawnIfUnseen(c, a, true);
      if (a.st > 20) (a.state = "trot"), (a.st = 0);
    } else if (a.state === "flee") {
      mv.face = away;
      mv.want = 9;
      mv.turn = 6;
      if (a.st > 4 && d > 70) this.despawnIfUnseen(c, a, true);
      if (a.st > 14) (a.state = "trot"), (a.st = 0);
    } else if (a.state === "stalk") {
      const h = a.other;
      if (!h || !h.active) {
        a.state = "trot";
        return;
      }
      const hd = Math.hypot(h.x - a.x, h.z - a.z);
      mv.face = Math.atan2(-(h.x - a.x), -(h.z - a.z));
      mv.want = 0.9;
      mv.pitchT = -0.15;
      a.sink = 0.07;
      if (hd < 9 || a.st > 14) {
        a.state = "chase";
        a.st = 0;
        a.sink = 0;
        if (h.state !== "bolt") this.bolt(c, h, a);
        this.onEvent?.("chase", a.x, a.z);
        if (a.cool <= 0) audio.play("foxBark", a, { gain: 0.5, ref: 12, variant: 0 }), (a.cool = 5);
      }
    } else if (a.state === "chase") {
      const h = a.other;
      if (!h || !h.active) {
        this.giveUp(a);
        return;
      }
      mv.face = Math.atan2(-(h.x - a.x), -(h.z - a.z));
      mv.turn = 5;
      mv.want = 11.5;
      if (a.st > r.range(5, 7) || Math.hypot(h.x - a.x, h.z - a.z) > 30) this.giveUp(a);
    } else if (a.state === "scraps") {
      mv.face = Math.atan2(-(a.ax - a.x), -(a.az - a.z));
      mv.pitchT = -0.5 + Math.sin(a.st * 5) * 0.12;
      if (Math.hypot(a.ax - a.x, a.az - a.z) > 1.2) mv.want = 1;
      if (r.chance(dt * 0.4)) {
        for (const o of a.scene?.animals ?? EMPTY) {
          if (o.kind === "raven" && o.active && o.state === "ground" && Math.hypot(o.x - a.x, o.z - a.z) < 4) {
            o.state = "hopup";
            o.st = 0;
            o.vy = 3.5;
            if (o.cool <= 0) audio.play("raven", o, { gain: 0.6, ref: 15 }), (o.cool = 3);
            break;
          }
        }
        a.yaw += r.range(-0.6, 0.6);
      }
      if (a.st > 60) (a.state = "trot"), (a.st = 0);
    }
    if (engaged || a.state === "trot" || a.state === "leave") {
      if (this.night && a.cool <= 0 && d < 160 && r.chance(dt * 0.05)) {
        audio.play("foxBark", a, { gain: 0.6, ref: 25, reverb: 0.5, variant: r.chance(0.4) ? 1 : 0 });
        a.cool = 20;
      }
    }
    return;
  }

  private stepWolverine(c: Ctx, a: Animal, mv: Intent): void {
    const dt = c.dt;
    const r = this.rng;
    const { d, away } = mv;
    if (a.state === "lope") {
      mv.face = Math.atan2(-(a.tx - a.x), -(a.tz - a.z));
      mv.want = 6.5;
      mv.turn = 2;
      if (a.st > 0.5 && a.st - dt <= 0.5) this.onWolverine?.(a.x, a.z);
      if (r.chance(dt * 0.5)) this.onWolverine?.(a.x, a.z);
      if (d < 50 && !a.scene?.told) {
        if (a.scene) a.scene.told = true;
        this.onEvent?.("wolverine", a.x, a.z);
      }
      if (Math.hypot(a.tx - a.x, a.tz - a.z) < 5 || a.st > 40) (a.state = "flee"), (a.st = 0);
      if (this.threat(c, a, 12) > 1.3) (a.state = "flee"), (a.st = 0);
    } else {
      mv.face = away;
      mv.want = 7.5;
      this.despawnIfUnseen(c, a, d > 60);
    }
    return;
  }

  private stepDog(c: Ctx, a: Animal, mv: Intent): void {
    const dt = c.dt;
    const r = this.rng;
    const { d, away, toP } = mv;
    const sc = a.scene;
    const lead = sc?.people[0];
    if (!sc || !lead) {
      a.state = "flee";
      mv.face = away;
      mv.want = 6;
      this.despawnIfUnseen(c, a, d > 40);
      return;
    }
    if (a.state === "range") {
      if (Math.hypot(a.tx - a.x, a.tz - a.z) < 3 || a.st > 8) {
        const ang = Math.atan2(sc.dx, sc.dz) + r.range(-1.4, 1.4);
        const dd = r.range(15, 45);
        a.tx = lead.x + Math.sin(ang) * dd;
        a.tz = lead.z + Math.cos(ang) * dd;
        a.st = 0;
      }
      mv.face = Math.atan2(-(a.tx - a.x), -(a.tz - a.z));
      mv.want = 5.5;
      mv.pitchT = -0.15;
      if (r.chance(dt * 0.06)) {
        a.state = "bay";
        a.st = 0;
        a.ax = a.x + r.range(-2, 2);
        a.az = a.z + r.range(-2, 2);
      }
      if (d < 45 && !sc.told && sc.b === 0 && r.chance(dt * 0.15)) {
        a.state = "visit";
        a.st = 0;
        sc.b = 1;
      }
    } else if (a.state === "bay" && Math.hypot(a.ax - a.x, a.az - a.z) > 5) {
      mv.face = Math.atan2(-(a.ax - a.x), -(a.az - a.z));
      mv.want = 6.5;
      a.st = 0;
    } else if (a.state === "bay") {
      mv.face = Math.atan2(-(a.ax - a.x), -(a.az - a.z)) + 0.3;
      mv.pitchT = 0.35;
      if (a.cool <= 0) {
        audio.play("dogBark", a, { gain: 0.8, ref: 18, reverb: 0.4, variant: 2 + r.int(3), pitch: r.range(0.95, 1.08) });
        a.cool = r.range(1.2, 2.2);
      }
      if (a.st > r.range(7, 12)) (a.state = "range"), (a.st = 0);
    } else if (a.state === "visit") {
      mv.face = toP;
      mv.want = d > 2.5 ? 6.5 : 0;
      if (d < 3 && a.cool <= 0) {
        audio.play("dogBark", a, { gain: 0.8, ref: 6, variant: 1 });
        a.cool = 1.5;
        this.onEvent?.("dogVisit", a.x, a.z);
      }
      mv.rollT = d < 3 ? Math.sin(a.st * 14) * 0.05 : 0;
      if (a.st > 9 || d > 70) (a.state = "range"), (a.st = 0);
    } else {
      mv.face = Math.atan2(-(lead.x - a.x), -(lead.z - a.z));
      mv.want = 6;
      if (Math.hypot(lead.x - a.x, lead.z - a.z) < 6) (a.state = "range"), (a.st = 0);
    }
    return;
  }

  private stepSquirrel(c: Ctx, a: Animal, mv: Intent): void {
    const dt = c.dt;
    const r = this.rng;
    const { d, toP } = mv;
    const th = this.threat(c, a, 7);
    if (th > 0 && a.state !== "climb") {
      a.state = "climb";
      a.st = 0;
      let bx = a.x,
        bz = a.z,
        bd = 1e9;
      forestRegistry.current?.eachTrunk(a.x, a.z, 10, (tx, tz) => {
        const q = Math.hypot(tx - a.x, tz - a.z);
        if (q < bd) (bd = q), (bx = tx), (bz = tz);
      });
      a.tx = bx;
      a.tz = bz;
      if (a.cool <= 0) audio.play("squirrelChatter", a, { gain: 0.6, ref: 8 }), (a.cool = 3);
    }
    if (a.state === "hop") {
      if (Math.hypot(a.tx - a.x, a.tz - a.z) < 0.8 || a.st > 5) {
        const ang = r.next() * 6.28;
        a.tx = a.x + Math.cos(ang) * r.range(3, 9);
        a.tz = a.z + Math.sin(ang) * r.range(3, 9);
        a.state = r.chance(0.5) ? "situp" : "hop";
        a.st = 0;
      }
      mv.face = Math.atan2(-(a.tx - a.x), -(a.tz - a.z));
      mv.want = 2.4;
    } else if (a.state === "situp") {
      mv.pitchT = 0.9;
      mv.face = d < 25 ? toP : a.yaw;
      if (d < 22 && a.cool <= 0) {
        audio.play("squirrelChatter", a, { gain: 0.55, ref: 7 });
        a.cool = r.range(3, 6);
      }
      if (a.st > r.range(3, 7)) (a.state = "hop"), (a.st = 0);
    } else if (a.state === "climb") {
      const td = Math.hypot(a.tx - a.x, a.tz - a.z);
      if (td > 0.3) {
        mv.face = Math.atan2(-(a.tx - a.x), -(a.tz - a.z));
        mv.want = 5;
      } else {
        mv.pitchT = 1.45;
        a.alt += dt * 1.6;
        a.yaw += dt * 2;
        if (a.alt > 5 || a.st > 6) a.active = false;
      }
    }
    return;
  }

  private stepGrouse(c: Ctx, a: Animal, mv: Intent): void {
    const dt = c.dt;
    const r = this.rng;
    const { d } = mv;
    const k = a.kind;
    const flushR = k === "capercaillie" ? 18 : 16;
    if (a.state === "feed") {
      const th = this.threat(c, a, flushR);
      if (th > 0) {
        this.burst(c, a);
        return;
      }
      if (Math.hypot(a.tx - a.x, a.tz - a.z) < 0.3 || a.st > 3) {
        a.tx = a.ax + r.range(-3, 3);
        a.tz = a.az + r.range(-3, 3);
        a.st = 0;
      }
      mv.face = Math.atan2(-(a.tx - a.x), -(a.tz - a.z));
      mv.want = r.chance(0.5) ? 0.35 : 0;
      mv.pitchT = Math.sin(a.life * 4 + a.seed * 20) > 0.6 ? -0.5 : 0;
    } else if (a.state === "fly" && a.st < 0) {
      mv.want = 0;
    } else if (a.state === "fly") {
      mv.face = a.tx;
      mv.want = k === "capercaillie" ? 11 : 13;
      mv.turn = 2;
      if (a.st < 1.2) {
        a.vy += (4 - a.vy) * Math.min(1, dt * 3);
        a.flap = 1;
      } else {
        a.vy += (-1.1 - a.vy) * Math.min(1, dt * 1.5);
        a.flap = Math.max(0, a.flap - dt * 1.2);
      }
      a.alt = Math.max(0, a.alt + a.vy * dt);
      mv.pitchT = a.vy * 0.08;
      if (a.st > 2 && a.alt < 0.05) {
        a.state = "feed";
        a.st = 0;
        a.ax = a.x;
        a.az = a.z;
        a.flap = 0;
      }
      if (a.st > 2 && d > 70) this.despawnIfUnseen(c, a, true);
    }
    return;
  }

  private stepJay(c: Ctx, a: Animal, mv: Intent): void {
    const dt = c.dt;
    const r = this.rng;
    const { d, away } = mv;
    if (a.state === "flit" || a.state === "camp" || a.state === "thief") {
      const thief = a.state === "thief";
      const camp = a.state === "camp";
      if (a.st > (camp ? r.range(3, 7) : r.range(2, 5)) && a.alt <= 0.02) {
        const still = Math.hypot(this.sense0.vx, this.sense0.vz) < 0.8;
        const cx = camp ? a.ax : still && d < 40 ? c.px : a.x;
        const cz = camp ? a.az : still && d < 40 ? c.pz : a.z;
        const ang = r.next() * 6.28,
          dd = camp ? r.range(2, 4) : r.range(2.5, 5);
        a.tx = cx + Math.cos(ang) * dd;
        a.tz = cz + Math.sin(ang) * dd;
        a.st = 0;
        a.vy = 2.2;
        if (a.cool <= 0 && d < 30) audio.play("jayCall", a, { gain: 0.5, ref: 8 }), (a.cool = r.range(4, 9));
        audio.play("wingWhirr", a, { gain: 0.25, ref: 5, variant: 2 });
      }
      if (thief) {
        a.tx = c.px;
        a.tz = c.pz;
        if (d < 1.5) {
          a.state = "fly";
          a.st = 0;
          a.tx = r.next() * 6.28;
          a.vy = 3;
          audio.play("jayCall", a, { gain: 0.6, ref: 6 });
        }
      }
      this.flyTo(a, dt, thief ? 6 : 4);
      mv.face = a.v > 0.2 ? Math.atan2(-(a.tx - a.x), -(a.tz - a.z)) : a.yaw;
      mv.want = -1;
      if (!camp && !thief && (d > 80 || a.life > 70)) this.despawnIfUnseen(c, a, true);
      if (this.threat(c, a, 3) > 1.6) this.leave(a);
    } else if (a.state === "mob") {
      const o = a.other;
      if (!o || !o.active) {
        this.leave(a);
        return;
      }
      if (a.st > r.range(0.8, 2)) {
        const ang = r.next() * 6.28;
        a.tx = o.x + Math.cos(ang) * r.range(1, 3);
        a.tz = o.z + Math.sin(ang) * r.range(1, 3);
        a.ay = Math.max(0.5, o.alt + r.range(-1.5, 0.8));
        a.st = 0;
        if (a.cool <= 0 && d < 60) audio.play("jayCall", a, { gain: 0.55, ref: 12, variant: 1 }), (a.cool = r.range(1.5, 3));
      }
      a.alt += (a.ay - a.alt) * Math.min(1, dt * 3);
      a.x += (a.tx - a.x) * Math.min(1, dt * 2);
      a.z += (a.tz - a.z) * Math.min(1, dt * 2);
      a.flap = Math.abs(a.tx - a.x) + Math.abs(a.tz - a.z) > 0.3 ? 1 : 0;
      mv.face = Math.atan2(-(o.x - a.x), -(o.z - a.z));
      mv.want = -1;
      if (a.scene && a.scene.st > 50) this.leave(a);
    } else this.flyAway(c, a, d, away);
    if (a.state === "fly") mv.want = -1;
    return;
  }

  private stepRaven(c: Ctx, a: Animal, mv: Intent): void {
    const dt = c.dt;
    const r = this.rng;
    const { d, away } = mv;
    if (a.state === "circle" || a.state === "follow") {
      const o = a.other;
      if (o && o.active) (a.ax = o.x), (a.az = o.z);
      else if (a.state === "follow") a.state = "circle";
      const ang = a.life * 0.35 + a.seed * 6;
      a.tx = a.ax + Math.cos(ang) * 14;
      a.tz = a.az + Math.sin(ang) * 14;
      mv.face = Math.atan2(-(a.tx - a.x), -(a.tz - a.z));
      mv.want = 9;
      mv.turn = 1.5;
      mv.rollT = 0.35;
      a.flap = Math.sin(a.life * 0.7 + a.seed) > 0.3 ? 1 : 0.15;
      if (a.cool <= 0 && d < 150) {
        audio.play("raven", _V.set(a.x, a.y + a.alt, a.z), { gain: 0.7, ref: 25, reverb: 0.5, bus: "amb" });
        a.cool = r.range(6, 14);
      }
      if (!a.scene && (a.life > 60 || d > 160)) this.despawnIfUnseen(c, a, true);
    } else if (a.state === "ground" || a.state === "hopup") {
      if (a.state === "hopup") {
        a.vy -= 9 * dt;
        a.alt = Math.max(0, a.alt + a.vy * dt);
        a.flap = a.vy > -1 ? 1 : 0.3;
        if (a.alt <= 0 && a.st > 0.3) (a.state = "ground"), (a.st = 0), (a.flap = 0);
      } else if (a.st > r.range(1, 3)) {
        a.tx = a.ax + r.range(-3, 3);
        a.tz = a.az + r.range(-3, 3);
        a.st = 0;
        if (a.cool <= 0 && d < 80) audio.play("raven", a, { gain: 0.5, ref: 14 }), (a.cool = r.range(3, 7));
      }
      a.x += (a.tx - a.x) * Math.min(1, dt * 1.5);
      a.z += (a.tz - a.z) * Math.min(1, dt * 1.5);
      mv.face = Math.atan2(-(a.ax - a.x), -(a.az - a.z));
      mv.want = -1;
      if (this.threat(c, a, 14) > 0) this.leave(a);
    } else this.flyAway(c, a, d, away);
    if (a.state === "fly") mv.want = -1;
    return;
  }

  private stepOwl(c: Ctx, a: Animal, mv: Intent): void {
    const r = this.rng;
    const { d, away, toP } = mv;
    if (a.state === "perch") {
      mv.face = d < 60 ? toP : a.yaw + Math.sin(a.life * 0.3) * 0.02;
      mv.turn = 1.2;
      if (this.night && a.cool <= 0 && d < 160) {
        audio.play("owlHoot", _V.set(a.x, a.y + a.alt, a.z), { gain: 0.8, ref: 25, reverb: 0.6, bus: "amb" });
        a.cool = r.range(7, 15);
      }
      if (this.night && d < 60 && !a.scene && a.flock === 0) {
        a.flock = 1;
        this.onEvent?.("owl", a.x, a.z);
      }
      if (this.threat(c, a, 9) > 0) this.leave(a);
      if (!a.scene && a.life > 150) this.despawnIfUnseen(c, a, true);
    } else this.flyAway(c, a, d, away);
    mv.want = -1;
    return;
  }

  private retireAmbient(c: Ctx, a: Animal): void {
    if (a.active && a.amb && !a.scene && a.life > 40 + a.seed * 35 && a.st > 3) {
      const s0 = a.state;
      if (s0 === "feed") this.burst(c, a);
      else if (s0 === "sit" || s0 === "hop" || s0 === "listen" || s0 === "trot" || s0 === "flit" || s0 === "stare") this.leave(a);
      else if (s0 === "situp") {
        a.state = "climb";
        a.st = 0;
        let bd = 1e9;
        forestRegistry.current?.eachTrunk(a.x, a.z, 12, (tx, tz) => {
          const q = Math.hypot(tx - a.x, tz - a.z);
          if (q < bd) (bd = q), (a.tx = tx), (a.tz = tz);
        });
        if (bd > 1e8) this.leave(a);
      }
    }
  }

  private applyIntent(c: Ctx, a: Animal, mv: Intent): void {
    const dt = c.dt;
    const w = this.world;
    const k = a.kind;
    const kr = (rate: number) => Math.min(1, dt * rate);
    a.pitch += (mv.pitchT - a.pitch) * kr(a.state === "pounce" ? 6 : 5);
    a.roll += (mv.rollT - a.roll) * kr(5);
    const ground = a.alt < 0.3;
    if (ground && mv.want > 0 && navBusy(a)) {
      mv.face = navFace(a, mv.face, dt);
      if (navBusy(a)) mv.turn = Math.max(mv.turn, 10);
    }
    if (mv.turn > 0) a.yaw += angDiff(a.yaw, mv.face) * kr(mv.turn);
    if (mv.want >= 0) {
      a.v += (mv.want - a.v) * kr(mv.want > a.v ? 4 : 5);
      const fx = -Math.sin(a.yaw),
        fz = -Math.cos(a.yaw);
      const mx = fx * a.v * dt,
        mz = fz * a.v * dt;
      if (Number.isFinite(mx + mz)) {
        if (ground && a.v > 0.02) {
          const sq = k === "squirrel";
          if (animalMove(w, a, mx, mz, NAV_R[k], a, dt, !sq, sq || k === "capercaillie" || k === "ptarmigan")) this.stats.bumps++;
        } else {
          a.x += mx;
          a.z += mz;
        }
      }
    }
    if (ground && a.st <= dt * 1.01) {
      _V.set(a.x, 0, a.z);
      if (w.collide(_V, NAV_R[k]) && Number.isFinite(_V.x + _V.z)) (a.x = _V.x), (a.z = _V.z);
    }
    a.y = w.heightAt(a.x, a.z);
    const stride =
      k === "hare"
        ? a.v > 4
          ? 2.6
          : 0.9
        : k === "fox"
          ? a.v > 4
            ? 2.2
            : 0.75
          : k === "wolverine"
            ? 1.6
            : k === "dog"
              ? a.v > 3
                ? 1.8
                : 0.8
              : k === "squirrel"
                ? 0.5
                : 0.25;
    const step = Math.max(0, a.v) * dt;
    a.phase = (a.phase + (step * Math.PI * 2) / stride) % (Math.PI * 200);
    if (a.alt < 0.05 && !BIRD.has(k) && k !== "squirrel") {
      a.printD += step;
      const gap = k === "hare" ? stride : stride * 0.5;
      if (a.printD > gap && this.onPrint && Math.hypot(a.x - this.cam.x, a.z - this.cam.z) < 90) {
        a.printD = 0;
        const fx = -Math.sin(a.yaw),
          fz = -Math.cos(a.yaw);
        this.onPrint(a.x, a.z, fx, fz, k === "hare" ? 1.1 : k === "wolverine" ? 1.3 : 1);
      }
    }
  }

  private bolt(c: Ctx, a: Animal, from?: Animal): void {
    a.state = "bolt";
    a.st = 0;
    a.zig = 0;
    if (from) a.other = null;
    const fx = -Math.sin(c.pyaw),
      fz = -Math.cos(c.pyaw);
    a.tx = from ? Math.atan2(from.x - a.x, from.z - a.z) : Math.atan2(c.px - a.x - fx * 20, c.pz - a.z - fz * 20);
    a.yaw = a.tx;
  }
  private chaserOf(h: Animal): Animal | null {
    for (const o of this.animals) if (o.active && o.kind === "fox" && o.other === h && o.state === "chase") return o;
    return null;
  }
  private giveUp(fox: Animal): void {
    fox.other = null;
    fox.state = "leave";
    fox.st = 0;
  }
  private burst(c: Ctx, a: Animal): void {
    const dir = Math.atan2(a.x - c.px, a.z - c.pz) + this.rng.range(-0.5, 0.5);
    let first = true;
    for (const o of this.animals) {
      if (!o.active || o.kind !== a.kind || o.state !== "feed") continue;
      if (o !== a && (a.flock === 0 || o.flock !== a.flock)) continue;
      o.state = "fly";
      o.st = -this.rng.range(0, 0.35);
      o.tx = Math.atan2(-Math.sin(dir), -Math.cos(dir)) + this.rng.range(-0.25, 0.25);
      o.vy = 0;
      if (first) {
        audio.play("wingWhirr", _V.set(o.x, o.y + 0.5, o.z), {
          gain: 0.9,
          ref: 10,
          variant: a.kind === "capercaillie" ? 1 : 0,
          pitch: this.rng.range(0.92, 1.08),
        });
        if (a.kind === "ptarmigan") audio.play("wingWhirr", _V.set(o.x, o.y + 0.5, o.z), { gain: 0.6, ref: 10, variant: 0, delay: 0.15, pitch: 1.1 });
        first = false;
        if (Math.hypot(o.x - c.px, o.z - c.pz) < 30) this.onEvent?.("ptarmigan", o.x, o.z);
      }
    }
  }
  private flyTo(a: Animal, dt: number, speed: number): void {
    const dx = a.tx - a.x,
      dz = a.tz - a.z;
    const dd = Math.hypot(dx, dz);
    if (dd > 0.15) {
      const v = Math.min(speed, dd * 3);
      a.x += (dx / dd) * v * dt;
      a.z += (dz / dd) * v * dt;
      a.v = v;
      a.alt = Math.max(0, a.alt + a.vy * dt);
      a.vy = dd > 1.2 ? Math.max(a.vy - 3 * dt, 0) : -2.5;
      a.flap = 1;
    } else {
      a.v = 0;
      a.alt = Math.max(0, a.alt - dt * 3);
      a.flap = a.alt > 0.02 ? 1 : 0;
    }
  }
  private flyAway(c: Ctx, a: Animal, d: number, away: number): void {
    if (a.state !== "fly") {
      a.state = "fly";
      a.st = 0;
    }
    const dt = c.dt;
    a.yaw += angDiff(a.yaw, away) * Math.min(1, dt * 2);
    const v = a.kind === "owl" ? 6 : a.kind === "raven" ? 9 : 7;
    a.x += -Math.sin(a.yaw) * v * dt;
    a.z += -Math.cos(a.yaw) * v * dt;
    a.v = v;
    a.alt = Math.min(a.kind === "raven" ? 25 : 8, a.alt + dt * (a.kind === "owl" ? 0.6 : 2.5));
    a.flap = a.kind === "owl" ? (a.st < 1.2 ? 0.6 : 0.2) : 1;
    if (a.st > 1.5) this.despawnIfUnseen(c, a, d > 25);
    if (a.st > 20) a.active = false;
  }
  private despawnIfUnseen(c: Ctx, a: Animal, ok: boolean): void {
    if (ok && unseen(c, a.x, a.y + a.alt, a.z, 400)) a.active = false;
  }

  private stepScene(c: Ctx, s: Scene): void {
    const dt = c.dt;
    s.st += dt;
    const d = Math.hypot(s.x - c.px, s.z - c.pz);
    let alive = false;
    for (const p of s.people) if (p.active) alive = true;
    for (const a of s.animals) if (a.active) alive = true;
    if (s.kind === "herder") alive = alive || this.deer.some((q) => q.active);
    if (!alive && s.kind !== "laavu") {
      this.endScene(s);
      return;
    }
    const maxT = s.kind === "lost" ? 420 : s.kind === "laavu" || s.joined ? 1e9 : 240;
    if ((d > 260 || s.st > maxT) && unseen(c, s.x, this.world.heightAt(s.x, s.z), s.z, 400) && s.kind !== "laavu") {
      this.endScene(s);
      return;
    }
    switch (s.kind) {
      case "hunters":
        this.stepHuntersScene(c, s, d);
        break;
      case "snowshoe":
        this.stepSnowshoeScene(c, s);
        break;
      case "herder":
        this.stepHerderScene(c, s, d);
        break;
      case "lost":
        this.stepLostScene(c, s);
        break;
      case "photographers":
        this.stepPhotographersScene(c, s, d);
        break;
      case "wolverine": {
        const w = s.animals[0];
        if (w && w.active) (s.x = w.x), (s.z = w.z);
        break;
      }
      case "chase":
      case "scraps":
      case "mob": {
        const a = s.animals[0];
        if (a && a.active) (s.x = a.x), (s.z = a.z);
        break;
      }
    }
  }

  private stepHuntersScene(c: Ctx, s: Scene, d: number): void {
    const lead = s.people[0];
    if (!lead) return;
    if (s.joined) {
      this.stepJoined(c, s);
      return;
    }
    s.x = lead.x;
    s.z = lead.z;
    if (d < 70 && !s.told) {
      s.told = true;
      this.onEvent?.("huntersNear", s.x, s.z);
    }
    const walking = s.c === 0;
    if (walking && s.st > s.a) {
      s.c = 1;
      s.st = 0;
      s.a = this.rng.range(30, 60);
      for (const p of s.people) p.mode = "stand";
    } else if (!walking && s.st > s.a) {
      s.c = 0;
      s.st = 0;
      s.a = this.rng.range(40, 80);
      for (const p of s.people) p.mode = "walk";
    }
    for (let i = 0; i < s.people.length; i++) {
      const p = s.people[i];
      const side = (i - (s.people.length - 1) / 2) * 7;
      p.tx = lead.x + s.dx * (i === 0 ? 30 : 30 - Math.abs(side) * 0.3) - s.dz * side;
      p.tz = lead.z + s.dz * (i === 0 ? 30 : 30 - Math.abs(side) * 0.3) + s.dx * side;
      if (p.mode === "stand") (p.tx = p.x), (p.tz = p.z);
    }
    return;
  }

  private stepSnowshoeScene(c: Ctx, s: Scene): void {
    const lead = s.people[0];
    if (!lead) return;
    s.x = lead.x;
    s.z = lead.z;
    if (s.c === 0 && s.st > this.rng.range(25, 45)) (s.c = 1), (s.st = 0);
    else if (s.c === 1 && s.st > 8) (s.c = 0), (s.st = 0);
    lead.mode = s.c === 1 ? "stand" : "walk";
    lead.tx = lead.x + s.dx * 20;
    lead.tz = lead.z + s.dz * 20;
    for (let i = 1; i < s.people.length; i++) {
      const p = s.people[i],
        f = s.people[i - 1];
      p.tx = f.x - s.dx * 2.2;
      p.tz = f.z - s.dz * 2.2;
      p.mode = Math.hypot(p.tx - p.x, p.tz - p.z) > 0.5 ? "walk" : "stand";
    }
    return;
  }

  private stepHerderScene(c: Ctx, s: Scene, d: number): void {
    const dt = c.dt;
    const h = s.people[0];
    if (!h) return;
    const weave = Math.sin(s.st * 0.25) * 0.5;
    const hx = Math.cos(weave) * s.dx - Math.sin(weave) * s.dz,
      hz = Math.sin(weave) * s.dx + Math.cos(weave) * s.dz;
    const v = 3.2;
    if (animalMove(this.world, h, hx * v * dt, hz * v * dt, 0.8, null, dt)) {
      const sg = -s.dx * NAV.nz + s.dz * NAV.nx >= 0 ? 1 : -1;
      s.dx += (-NAV.nz * sg + NAV.nx * 0.2 - s.dx) * Math.min(1, dt * 3);
      s.dz += (NAV.nx * sg + NAV.nz * 0.2 - s.dz) * Math.min(1, dt * 3);
      const sl = Math.hypot(s.dx, s.dz) || 1;
      s.dx /= sl;
      s.dz /= sl;
    }
    h.y = this.world.heightAt(h.x, h.z);
    h.yaw += angDiff(h.yaw, Math.atan2(-hx, -hz)) * Math.min(1, dt * 2);
    s.x = h.x;
    s.z = h.z;
    if (d < 90 && !s.told) {
      s.told = true;
      this.onEvent?.("herder", s.x, s.z);
    }
    s.b -= dt;
    if (s.b <= 0 && d < 250) {
      audio.play("sledDistant", _V.set(h.x, h.y + 1, h.z), { gain: 0.7, ref: 30, bus: "amb" });
      s.b = 2.5;
    }
    const scare = s.c > 0 ? 1.8 : 1;
    s.c = Math.max(0, s.c - dt);
    for (const dr of this.deer) {
      if (!dr.active) continue;
      const tx = h.x + s.dx * dr.oz - s.dz * dr.ox + Math.sin(s.st * 0.3 + dr.phase) * 2;
      const tz = h.z + s.dz * dr.oz + s.dx * dr.ox + Math.cos(s.st * 0.27 + dr.phase) * 2;
      const mx = tx - dr.x,
        mz = tz - dr.z,
        md = Math.hypot(mx, mz);
      const want = Math.min(6 * scare, md * 0.9 + 2.6);
      dr.v += (want - dr.v) * Math.min(1, dt * 2);
      const dface = navFace(dr, Math.atan2(-mx, -mz), dt);
      if (md > 0.3 || navBusy(dr)) dr.yaw += angDiff(dr.yaw, dface) * Math.min(1, dt * (navBusy(dr) ? 7 : 2.5));
      animalMove(this.world, dr, -Math.sin(dr.yaw) * dr.v * dt, -Math.cos(dr.yaw) * dr.v * dt, 0.45, dr, dt);
      dr.y = this.world.heightAt(dr.x, dr.z);
      dr.phase += dr.v * dt * 4.2;
      if (this.onPrint && Math.sin(dr.phase) > 0.98 && Math.hypot(dr.x - c.px, dr.z - c.pz) < 80)
        this.onPrint(dr.x, dr.z, -Math.sin(dr.yaw), -Math.cos(dr.yaw), 1.6);
    }
    return;
  }

  private stepLostScene(c: Ctx, s: Scene): void {
    const dt = c.dt;
    const p = s.people[0];
    if (!p) return;
    const pd = Math.hypot(p.x - c.px, p.z - c.pz);
    if (s.a === 0) {
      s.b -= dt;
      if (pd < 45 && s.b <= 0) {
        s.b = this.rng.range(7, 11);
        c.say(this.rng.pick(LOST_CALLS), p.x, p.y + 2, p.z, true, "Lost tourist");
        if (!s.told) {
          s.told = true;
          this.onEvent?.("lostAsk", p.x, p.z);
        }
      }
    } else if (s.a === 1) {
      const vd = Math.hypot(p.x - FOREST_VILLAGE.x, p.z - FOREST_VILLAGE.z);
      if (vd < FOREST_VILLAGE.r + 60) {
        s.a = 2;
        s.st = 0;
        this.lostDone = this.stats.woodsT;
        this.onEvent?.("lostHome", p.x, p.z);
        p.mode = "wave";
        return;
      }
      if (pd > 45) {
        p.mode = "wave";
        s.b -= dt;
        if (s.b <= 0) {
          s.b = 9;
          c.say("Hello? HELLO? Don't leave me with the trees!", p.x, p.y + 2, p.z, true, "Lost tourist");
          this.onEvent?.("lostWait", p.x, p.z);
        }
      } else {
        p.mode = pd > 3 ? "walk" : "stand";
        p.tx = c.px;
        p.tz = c.pz;
      }
    } else {
      p.mode = s.st < 6 ? "wave" : "walk";
      p.tx = FOREST_VILLAGE.x;
      p.tz = FOREST_VILLAGE.z;
      if (s.st > 8 && unseen(c, p.x, p.y, p.z, 400)) this.endScene(s);
    }
    return;
  }

  private stepPhotographersScene(c: Ctx, s: Scene, d: number): void {
    const dt = c.dt;
    s.b -= dt;
    if (s.b <= 0 && d < 25 && s.people.length) {
      s.b = this.rng.range(12, 20);
      const p = this.rng.pick(s.people);
      c.say(this.rng.pick(PHOTO_MUTTER), p.x, p.y + 2, p.z, true, "Aurora photographer");
    }
    if (d < 60 && !s.told) {
      s.told = true;
      this.onEvent?.("photographers", s.x, s.z);
    }
    return;
  }

  private stepPerson(c: Ctx, p: Person): void {
    const dt = c.dt;
    if (p.mode === "ride") return;
    if (p.mode === "walk") {
      const mx = p.tx - p.x,
        mz = p.tz - p.z;
      const md = Math.hypot(mx, mz);
      const sp = p.body.role === "lost" ? 1.4 : p.body.role === "hunter" ? 1.15 : 1.0;
      const want = md > 0.4 ? sp : 0;
      p.v += (want - p.v) * Math.min(1, dt * 3);
      if (md > 0.2) p.yaw += angDiff(p.yaw, Math.atan2(-mx, -mz)) * Math.min(1, dt * 3);
      let nx = p.x - Math.sin(p.yaw) * p.v * dt,
        nz = p.z - Math.cos(p.yaw) * p.v * dt;
      forestRegistry.current?.eachTrunk(nx, nz, 0.5, (tx, tz, tr) => {
        const ddx = nx - tx,
          ddz = nz - tz;
        const dd = Math.hypot(ddx, ddz),
          m = tr + 0.4;
        if (dd < m && dd > 1e-4) {
          nx = tx + (ddx / dd) * m;
          nz = tz + (ddz / dd) * m;
        }
      });
      _V.set(nx, 0, nz);
      this.world.collide(_V, 0.4);
      const dist = Math.hypot(_V.x - p.x, _V.z - p.z);
      if (Number.isFinite(_V.x + _V.z) && dist < 2) {
        p.x = _V.x;
        p.z = _V.z;
      }
      gaitAdvance(p.gait, dist, 0, dt, 0.6, 3);
    } else {
      p.v = 0;
      gaitAdvance(p.gait, 0, 0, dt, 0.6, 3);
    }
    p.y = this.world.heightAt(p.x, p.z);
  }

  render(c: Ctx): void {
    const show = !this.paused;
    for (const k of ANIMAL_KINDS) this.kindN.set(k, 0);
    this.nl = this.nw = this.nb = this.nof = this.npr = 0;
    this.deerBatch.begin();
    for (const b of this.beasts.values()) b.begin();
    this.np[0] = this.np[1] = this.np[2] = 0;
    if (show) {
      this.drawAnimals(c);
      this.drawDeer(c);
      this.drawPeople(c);
    }
    for (const k of ANIMAL_KINDS) {
      const im = this.kindMesh.get(k)!;
      const n = this.kindN.get(k)!;
      im.count = n;
      im.visible = n > 0;
      if (n) im.instanceMatrix.needsUpdate = true;
    }
    this.drawPerches(c, show);
    this.finishInstances();
  }

  private finishInstances(): void {
    finishMesh(this.owlFly, this.nof);
    finishMesh(this.perchMesh, this.npr);
    finishMesh(this.legs, this.nl, true);
    finishMesh(this.wings, this.nw, true);
    for (let i = 0; i < 3; i++) finishMesh(this.props[i], this.np[i]);
    finishMesh(this.beams, this.nb);
    this.deerBatch.end();
    for (const b of this.beasts.values()) b.end();
  }

  private drawPerches(c: Ctx, show: boolean): void {
    for (const pr of this.perches) {
      if (!pr.live) continue;
      if (
        !this.animals.some((a) => a.active && a.kind === "owl" && Math.abs(a.ax - pr.x) < 0.3 && Math.abs(a.az - pr.z) < 0.3) &&
        unseen(c, pr.x, pr.y, pr.z, 400)
      ) {
        pr.live = false;
        continue;
      }
      if (!show || lodFor(c, pr.x, pr.y, pr.z, DRAW_ANIMAL) < 0) continue;
      _P.set(pr.x, pr.y, pr.z);
      _E.set(0, pr.yaw, 0, "YXZ");
      _Q.setFromEuler(_E);
      _M.compose(_P, _Q, _ONE);
      this.perchMesh.setMatrixAt(this.npr++, _M);
      if (pr.snag > 0 && this.nl < SLOTS * 4) {
        _T.makeScale(0.07, pr.snag + 0.05, 0.07).setPosition(pr.x, pr.y, pr.z);
        this.legs.setMatrixAt(this.nl, _T);
        this.legs.setColorAt(this.nl, SNAG_COL);
        this.nl++;
      }
    }
  }

  private drawAnimals(c: Ctx): void {
    for (const a of this.drawn) {
      if (!a.active) continue;
      if (lodFor(c, a.x, a.y + a.alt, a.z, DRAW_ANIMAL) < 0) continue;
      if (this.drawBeast(c, a)) continue;
      const owlFlying = a.kind === "owl" && (a.state === "fly" || a.state === "glide");
      const im = owlFlying ? this.owlFly : this.kindMesh.get(a.kind)!;
      const i = owlFlying ? this.nof : this.kindN.get(a.kind)!;
      let bob = 0,
        pitch = a.pitch,
        stretch = 1;
      if (a.kind === "hare" && a.v > 0.2) {
        const f = (a.phase / (Math.PI * 2)) % 1;
        const fast = a.v > 4;
        bob = Math.sin(f * Math.PI) * (fast ? 0.32 : 0.14);
        pitch += Math.cos(f * Math.PI) * (fast ? 0.25 : 0.3);
        stretch = 1 + Math.sin(f * Math.PI) * (fast ? 0.3 : 0.15);
      } else if ((a.kind === "fox" || a.kind === "dog") && a.v > 0.3) {
        bob = Math.abs(Math.sin(a.phase)) * (a.v > 5 ? 0.07 : 0.025);
        if (a.v > 5) pitch += Math.sin(a.phase) * 0.1;
      } else if (a.kind === "wolverine" && a.v > 0.3) {
        bob = Math.abs(Math.sin(a.phase)) * 0.08;
        pitch += Math.sin(a.phase) * 0.14;
      } else if (a.kind === "squirrel" && a.v > 0.3) {
        bob = Math.abs(Math.sin(a.phase)) * 0.12;
        pitch += Math.sin(a.phase) * 0.3;
      } else if ((a.kind === "ptarmigan" || a.kind === "jay") && a.alt < 0.02 && a.v > 0.1) bob = Math.abs(Math.sin(a.phase)) * 0.02;
      _P.set(a.x, a.y + a.alt + bob - a.sink - (a.kind === "fox" && a.state === "buried" ? 0.08 : 0) + (a.state === "dead" ? 0.07 * a.scale : 0), a.z);
      _E.set(pitch, a.yaw, a.roll, "YXZ");
      _Q.setFromEuler(_E);
      _V.set(a.scale, a.scale, a.scale * stretch);
      _M.compose(_P, _Q, _V);
      im.setMatrixAt(i, _M);
      if (owlFlying) this.nof++;
      else this.kindN.set(a.kind, i + 1);
      this.drawLegs(a, c.time);
      this.drawWings(a, c.time);
    }
  }

  private drawBeast(c: Ctx, a: Animal): boolean {
    const batch = this.beasts.get(a.kind);
    const f = FOREST_BEASTS[a.kind];
    if (!batch || !f) return false;
    _P.set(a.x, a.y + a.alt - a.sink, a.z);
    _M.compose(_P, _Q.setFromEuler(_E.set(a.pitch, a.yaw, a.roll, "YXZ")), _V.setScalar(a.scale));
    f.pose(resetBeastPose(BEAST_POSE), a, c.time);
    batch.add(_M, BEAST_POSE, f.coat(a), f.wears?.(a) ?? 0, BeastBatch.level(Math.hypot(a.x - c.cam.x, a.y - c.cam.y, a.z - c.cam.z)));
    return true;
  }

  private drawLegs(a: Animal, t: number): void {
    const L = LEGS[a.kind];
    if (!L || this.nl + 4 > SLOTS * 4) return;
    const run = clamp((a.v - 3) / 3, 0, 1);
    const amp = a.v < 0.05 ? 0 : 0.45 * (1 - run) + 0.85 * run;
    for (let lg = 0; lg < 4; lg++) {
      const front = lg < 2,
        side = lg % 2 ? 1 : -1;
      const o = front ? 0 : 3;
      const ph = a.phase + (run > 0.5 ? (front ? 0 : Math.PI) + (side > 0 ? 0.5 : 0) : front === side > 0 ? 0 : Math.PI);
      let sw = Math.sin(ph) * amp;
      if (a.state === "buried") sw = Math.sin(t * 22 + lg) * 0.5 * (front ? 0.2 : 1);
      if (a.state === "pounce") sw = front ? -0.9 * (a.vy < 0 ? 1 : -0.5) : 0.8;
      if (a.state === "stalk") sw += front ? -0.3 : 0.3;
      if (a.kind === "dog" && a.state === "bay") sw = front ? -0.15 : 0.2;
      _T.makeRotationX(sw).setPosition(side * L.p[o], L.p[o + 1] - (a.state === "stalk" ? 0.07 : 0), L.p[o + 2]);
      _S.makeScale(L.r, L.len * (a.state === "stalk" ? 0.8 : 1), L.r);
      _B.multiplyMatrices(_M, _T).multiply(_S);
      this.legs.setMatrixAt(this.nl, _B);
      this.legs.setColorAt(this.nl, L.col);
      this.nl++;
    }
  }

  private drawWings(a: Animal, t: number): void {
    const W = WINGS[a.kind];
    if (W && this.nw + 2 <= SLOTS * 2 && (a.flap > 0.02 || a.alt > 0.05) && !(a.kind === "owl" && a.state === "perch")) {
      const flapA =
        a.flap > 0.5
          ? Math.sin(t * (a.kind === "raven" || a.kind === "owl" ? 7 : a.kind === "capercaillie" ? 14 : 24) + a.seed * 10) * 0.9
          : 0.12 - (1 - a.flap) * 0.1;
      for (const side of [1, -1]) {
        _T.makeRotationZ(side * flapA).setPosition(side * W.p[0], W.p[1], W.p[2]);
        _S.makeScale(side * W.span, 1, W.chord);
        _B.multiplyMatrices(_M, _T).multiply(_S);
        this.wings.setMatrixAt(this.nw, _B);
        this.wings.setColorAt(this.nw, W.col);
        this.nw++;
      }
    }
  }

  private drawDeer(c: Ctx): void {
    for (const dr of this.deer) {
      if (!dr.active || lodFor(c, dr.x, dr.y, dr.z, DRAW_PEOPLE) < 0) continue;
      _P.set(dr.x, dr.y, dr.z);
      _E.set(0, dr.yaw, 0, "YXZ");
      _M.compose(_P, _Q.setFromEuler(_E), _V.setScalar(dr.scale));
      DEER_MOOD.phase = dr.phase / (Math.PI * 2);
      DEER_MOOD.v = dr.v;
      DEER_MOOD.time = c.time;
      DEER_MOOD.seed = dr.scale * 40 + dr.tint;
      const level = BeastBatch.level(Math.hypot(dr.x - c.cam.x, dr.y - c.cam.y, dr.z - c.cam.z));
      this.deerBatch.add(_M, deerPose(DEER_POSE, DEER_MOOD), reindeerCoat(dr.tint), antlersOf(dr.tint, dr.scale), level);
    }
  }

  private drawPeople(c: Ctx): void {
    for (const p of this.people) {
      if (!p.active) continue;
      const lod = lodFor(c, p.x, p.y, p.z, DRAW_PEOPLE);
      if (lod < 0) continue;
      if (p.mode === "ride") {
        this.drawRider(c, p, lod);
        continue;
      }
      if (p.mode === "sit") this.drawSitter(c, p, lod);
      else this.drawStander(c, p, lod);
      if (p.prop === 1 || p.prop === 2 || p.prop === 4) this.drawProp(p);
      if (p.torch && this.nb < MAX_PEOPLE) {
        _E.set(-0.35, p.yaw, 0, "YXZ");
        _Q.setFromEuler(_E);
        _P.set(p.x, p.y + 1.65 * p.look.scale, p.z);
        _M.compose(_P, _Q, _ONE);
        this.beams.setMatrixAt(this.nb++, _M);
      }
    }
  }

  private drawRider(c: Ctx, p: Person, lod: number): void {
    if (!this.vehicles) return;
    const t = c.time;
    const pose = p.pose;
    const m = this.vehicles.drawExtra(3, p.x, p.y, p.z, p.yaw, 0, HERDER_RED);
    seatedPose(pose, t, 2, false);
    pose.crouch = 0.25;
    pose.hipL = pose.hipR = 1.2;
    pose.kneeL = pose.kneeR = 1.6;
    pose.legOutL = pose.legOutR = 0.35;
    pose.shL = pose.shR = 1.1;
    pose.elbowL = pose.elbowR = 0.6;
    pose.torsoPitch = 0.25;
    pose.headYaw = Math.sin(t * 0.4) * 0.8;
    _P.set(0, 0, 0.45).applyMatrix4(m);
    c.batch.add(_P.x, _P.y, _P.z, p.yaw, pose, p.look, lod);
  }

  private drawSitter(c: Ctx, p: Person, lod: number): void {
    const t = c.time;
    const pose = p.pose;
    seatedPose(pose, t, p.seed * 10, false);
    pose.crouch = 0.42;
    if (p.prop === 2) {
      pose.shR = 1.0 + Math.sin(t * 0.7 + p.seed * 9) * 0.06;
      pose.elbowR = 0.35;
      pose.shL = 0.6;
      pose.elbowL = 1.2;
    }
    pose.headPitch = 0.25;
    c.batch.add(p.x, p.y, p.z, p.yaw, pose, p.look, lod);
  }

  private drawStander(c: Ctx, p: Person, lod: number): void {
    const t = c.time;
    const pose = p.pose;
    locoPose(pose, p.gait, t + p.seed * 7, (p.seed * 4) | 0, p.seed);
    if (p.mode === "wave") {
      const wv = Math.sin(t * 6 + p.seed * 9);
      pose.shR = 2.6 + wv * 0.25;
      pose.armOutR = 0.5 + wv * 0.25;
      pose.elbowR = 0.3;
      pose.expr = 1;
    }
    if (p.lookUp > 0) pose.headPitch = -p.lookUp + Math.sin(t * 0.2 + p.seed * 5) * 0.05;
    pose.poles = p.prop === 3;
    if (p.mode !== "wave") pose.expr = 0;
    if (p.body.role === "hunter" && p.mode === "stand") pose.headYaw = Math.sin(t * 0.25 + p.seed * 7) * 0.7;
    if (p.mode === "stand" && !pose.poles) smokeOverlay(p.body, pose, c, lod);
    c.batch.add(p.x, p.y, p.z, p.yaw, pose, p.look, lod);
  }

  private drawProp(p: Person): void {
    const pi = p.prop === 1 ? 0 : p.prop === 2 ? 1 : 2;
    const im = this.props[pi];
    if (p.prop === 1) {
      _Q.setFromEuler(_E.set(0, p.yaw, 0, "YXZ"));
      _P.set(0.16, 1.12 * p.look.scale, 0.17)
        .applyQuaternion(_Q)
        .add(_V.set(p.x, p.y, p.z));
      _Q.setFromEuler(_E.set(1.25, p.yaw, -0.2, "YXZ"));
    } else if (p.prop === 2) {
      _Q.setFromEuler(_E.set(0, p.yaw, 0, "YXZ"));
      _P.set(0.24, 0.78, -0.3)
        .applyQuaternion(_Q)
        .add(_V.set(p.x, p.y, p.z));
      _Q.setFromEuler(_E.set(-0.22, p.yaw, 0, "YXZ"));
    } else {
      _Q.setFromEuler(_E.set(0, p.pyaw, 0, "YXZ"));
      _P.set(p.px, this.world.heightAt(p.px, p.pz), p.pz);
    }
    _M.compose(_P, _Q, _ONE);
    im.setMatrixAt(this.np[pi], _M);
    this.np[pi]++;
  }

  animalInFrame(r = 25): string | null {
    if (!this.frustum) return null;
    let best: string | null = null,
      bd = r;
    for (const a of this.drawn) {
      if (!a.active || a.state === "dead") continue;
      const d = Math.hypot(a.x - this.cam.x, a.z - this.cam.z);
      if (d > bd) continue;
      SPH.center.set(a.x, a.y + a.alt + 0.2, a.z);
      SPH.radius = 0.3;
      if (!this.frustum.intersectsSphere(SPH)) continue;
      bd = d;
      best = a.kind;
    }
    for (const dr of this.deer) {
      if (!dr.active || Math.hypot(dr.x - this.cam.x, dr.z - this.cam.z) > bd) continue;
      SPH.center.set(dr.x, dr.y + 1, dr.z);
      SPH.radius = 0.8;
      if (this.frustum.intersectsSphere(SPH)) return "reindeer";
    }
    return best;
  }
  get sceneFocus(): { x: number; z: number; kind: string } | null {
    let best: Scene | null = null;
    for (const q of this.scenes) if (q.active && q.kind !== "laavu" && (!best || q.st < best.st)) best = q;
    if (!best) return null;
    let x = best.x,
      z = best.z;
    if (best.kind === "herder") {
      let n = 1;
      for (const d of this.deer) if (d.active) (x += d.x), (z += d.z), n++;
      x /= n;
      z /= n;
    }
    return { x, z, kind: best.kind };
  }
  openYaw(x: number, z: number): number {
    let best = 0,
      bn = 1e9;
    for (let i = 0; i < 24; i++) {
      const yaw = (i / 24) * Math.PI * 2,
        fx = -Math.sin(yaw),
        fz = -Math.cos(yaw);
      let n = 0;
      for (let d = 3; d <= 22; d += 2.5) forestRegistry.current?.eachTrunk(x + fx * d, z + fz * d, 2, () => n++);
      for (let d = 1; d <= 6; d += 2.5) forestRegistry.current?.eachTrunk(x - fx * d, z - fz * d, 1.5, () => (n += 2));
      if (n < bn) (bn = n), (best = yaw);
    }
    return best;
  }
  get counts(): Record<string, number> {
    const o: Record<string, number> = {};
    for (const a of this.animals) if (a.active) o[a.kind] = (o[a.kind] ?? 0) + 1;
    for (const s of this.scenes) if (s.active) o["scene:" + s.kind] = (o["scene:" + s.kind] ?? 0) + 1;
    o.people = this.stats.people;
    o.deer = this.deer.filter((d) => d.active).length;
    return o;
  }

  rideMountable(x: number, z: number, r: number): { ref: object; x: number; z: number; yaw: number; v: number; scale: number; tint: number } | null {
    let best: Deer | null = null,
      bd = r * r;
    for (const d of this.deer) {
      if (!d.active || d.ridden || d.scale < 0.8) continue;
      const q = (d.x - x) ** 2 + (d.z - z) ** 2;
      if (q < bd) (bd = q), (best = d);
    }
    return best ? { ref: best, x: best.x, z: best.z, yaw: best.yaw, v: best.v, scale: best.scale, tint: best.tint } : null;
  }
  rideTake(ref: object): boolean {
    const d = ref as Deer;
    if (!this.deer.includes(d) || !d.active || d.ridden) return false;
    d.active = false;
    d.ridden = true;
    return true;
  }
  rideRelease(ref: object, x: number, z: number, yaw: number, v: number): boolean {
    const d = ref as Deer;
    if (!this.deer.includes(d)) return false;
    d.ridden = false;
    if (!this.scenes.some((s) => s.active && s.kind === "herder") || !Number.isFinite(x + z + yaw)) return false;
    d.active = true;
    d.x = x;
    d.z = z;
    d.y = this.world.heightAt(x, z);
    d.yaw = yaw;
    d.v = Math.max(0, v);
    d.navT = 0;
    return true;
  }
  rideHerder(): { x: number; z: number } | null {
    const s = this.scenes.find((q) => q.active && q.kind === "herder");
    const h = s?.people.find((p) => p.active && p.mode === "ride");
    return h ? { x: h.x, z: h.z } : null;
  }

  clear(): void {
    this.clearMirrors();
    for (const s of this.scenes) if (s.active && s.kind !== "laavu") this.endScene(s);
    for (const a of this.animals) a.active = false;
    for (const d of this.deer) d.active = false;
    for (const pr of this.perches) pr.live = false;
  }
  get list(): { kind: string; state: string; x: number; z: number; alt: number; yaw: number }[] {
    return this.animals
      .filter((a) => a.active)
      .map((a) => ({ kind: a.kind, state: a.state, x: +a.x.toFixed(2), z: +a.z.toFixed(2), alt: +a.alt.toFixed(2), yaw: +a.yaw.toFixed(2) }));
  }
}

const SPOT = {
  x: 0,
  z: 0,
  set(x: number, z: number) {
    this.x = x;
    this.z = z;
    return this;
  },
};
const SPH = new THREE.Sphere();
const EMPTY: Animal[] = [];
const DOG_BODIES: Body[] = [0, 1].map(() => ({
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  r: 0.4,
  h: 0.6,
  role: "dog" as Role,
  kind: "wild" as const,
  fight: null,
  friends: null,
}));
const LOST_CALLS = ["Hello? Anyone? HELLO?", "Excuse me! Which way is… anywhere?", "Is that a person? Please be a person!", "Village? Glögi? Help?"];
const PHOTO_MUTTER = [
  "Cloud. Of course. Cloud.",
  "Kp five and I'm photographing fog.",
  "Come on, come on… no.",
  "Twenty seconds… don't breathe… fine, breathe.",
];

function pickW<K extends string>(r: Rng, w: Partial<Record<K, number>>): K | null {
  let sum = 0;
  for (const k in w) sum += w[k] ?? 0;
  let x = r.next() * sum;
  for (const k in w) {
    x -= w[k] ?? 0;
    if (x <= 0) return k;
  }
  return null;
}

function glowTexture(): THREE.Texture {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 64;
  const g = cv.getContext("2d")!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.4, "rgba(255,255,255,0.45)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
