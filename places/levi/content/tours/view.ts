import { clamp } from "../../../../game/src/math.ts";
import * as THREE from "three";
import { bendyPoles } from "../../../../game/src/world/bendyPoles";
import { flameMesh } from "../../../../game/src/world/flame";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { SimState } from "../../../../game/src/sim";
import { nightNow } from "../../../../game/src/render/weather";
import { hourOfDay } from "../../../../game/src/sim";
import { driveOf } from "../../../../game/src/sim/vehicle";
import type { loadWorld } from "../../../../game/src/world";
import type { NpcSystem } from "../../../../game/src/npc";
import { strideRad } from "../../../../game/src/npc/deerGait";
import { bendInto } from "../../../../game/src/npc/beast/bend";
import type { Net } from "../../../../game/src/net";
import { lodFor, type Body, type Ctx } from "../../../../game/src/npc/common";
import { makeLook } from "../../../../game/src/npc/look";
import { newPose, type Look, type Pose } from "../../../../game/src/npc/rig";
import { Rng } from "../../../../game/src/npc/rng";
import { IDLE_CHAT, idlePose, stridePhase, walkPose } from "../../../../game/src/npc/anim";
import { BeastBatch } from "../../../../game/src/npc/beast/batch";
import { farmTint, reindeerCoat } from "../../../../game/src/npc/beast/coats";
import { BONE, beastData } from "../../../../game/src/npc/beast/data";
import { antlersOf, deerPose } from "../../../../game/src/npc/beast/deer";
import { newDogPose, solveDog } from "../../../../game/src/npc/beast/dogSolve";
import { huskyCoat, huskyPose, huskySize, huskyStride, huskyWears, newDogMood, tugClip } from "../../../../game/src/npc/beast/husky";
import { newBeastPose } from "../../../../game/src/npc/beast/pose";
import { laavuGeo, tripodGeo } from "../../../../game/src/npc/forestModels";
import { sledRidePose, SLED_ANCHOR } from "../../../../game/src/player/ridePose";
import { emoteFromBits } from "../../../../game/src/player/emotes";
import { makeVehicleModel, setModelLights, disposeModel, type VehicleModel } from "../../../../game/src/drive/models";
import { COMPANY, TOURS, hoursText } from "./defs";
import type { TourSites } from "./sites";
import { dogBend, pathAt, pathNear, type PathHit, type PathPt, type TPath } from "./path";
import { START_GAP, TAIL_GAP, type ConvoySled } from "./convoy";
import { MAX_REMOTE_CONVOYS } from "./remote";
import { benchPose, mushPose, reinsPose, TOUR_MUSH_EMOTE, TOUR_SEAT_EMOTE } from "./pose";
import { REKI_GUEST, SLEIGH_DRIVER, SLEIGH_GUEST } from "./dims";
import { LAMP_H } from "./lights";
import * as MD from "./models";
import type { ToursGlue } from "./index";
import type { SleighAct, AuroraAct } from "./indexTypes";
import { PADDOCK_R } from "./paddock";
import { addThinPole } from "../../../../game/src/world/thinSolids";
import { addSeat } from "../../../../game/src/world/seats";
import { artMaterial } from "../../../../game/src/art/hooks";

type GameWorld = Awaited<ReturnType<typeof loadWorld>>;

export interface ViewOptions {
  scene: THREE.Scene;
  world: GameWorld;
  npcs: NpcSystem;
  net: Net;
  sites: TourSites;
  desk: { x: number; z: number; yaw: number } | null;
  glue: ToursGlue;
}

const M = new THREE.Matrix4(),
  M2 = new THREE.Matrix4();
const Q = new THREE.Quaternion(),
  E = new THREE.Euler(),
  SC = new THREE.Vector3(),
  TR = new THREE.Vector3();
const P: PathPt = { x: 0, z: 0, tx: 1, tz: 0 };
const H: PathHit = { s: 0, d: 0, u: 0 };

function mat(x: number, y: number, z: number, yaw: number, pitch = 0, roll = 0, sx = 1, sy = sx, sz = sx, out = M): THREE.Matrix4 {
  Q.setFromEuler(E.set(pitch, yaw, roll, "YXZ"));
  return out.compose(TR.set(x, y, z), Q, SC.set(sx, sy, sz));
}

class Inst {
  readonly mesh: THREE.InstancedMesh;
  n = 0;
  constructor(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    readonly cap: number,
    name: string,
  ) {
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.name = name;
  }
  begin(): void {
    this.n = 0;
  }
  push(m: THREE.Matrix4): void {
    if (this.n >= this.cap) return;
    this.mesh.setMatrixAt(this.n, m);
    this.n++;
  }
  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

class StaticSet {
  private gs: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, m: THREE.Matrix4): void {
    const c = g.index ? g.toNonIndexed() : g.clone();
    for (const k of Object.keys(c.attributes)) if (k !== "position" && k !== "normal" && k !== "color") c.deleteAttribute(k);
    if (!c.getAttribute("color")) {
      const n = c.getAttribute("position").count;
      c.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    }
    c.applyMatrix4(m);
    this.gs.push(c);
  }
  build(mat: THREE.Material, name: string): THREE.Mesh | null {
    if (!this.gs.length) return null;
    const g = mergeGeometries(this.gs, false);
    for (const q of this.gs) q.dispose();
    this.gs.length = 0;
    if (!g) return null;
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    return mesh;
  }
}

interface Team {
  x: number;
  z: number;
  yaw: number;
  roll: number;
  s: number;
  v: number;
  strides: number;
  mood: number;
  calm: number;
}

interface Walker {
  x: number;
  z: number;
  yaw: number;
  dist: number;
  moving: boolean;
  init: boolean;
}

const FIRE_SPOTS = [
  [
    [1.7, -0.9],
    [1.9, 0.5],
    [1.2, 1.5],
  ],
  [
    [2.7, -1.9],
    [3.0, 1.3],
    [0.3, 2.6],
  ],
  [
    [3.4, -0.4],
    [2.5, 2.5],
    [-0.7, 2.4],
  ],
];
const DOG_POSE = newDogPose();
const DOG_MOOD = newDogMood();
const YARD_TEAM = { v: 0, strides: 0, mood: 0, calm: 0 };
const DEER_POSE = newBeastPose();
const SLEIGH_DEER = 0.96;
const DEER_MOOD = { phase: 0, v: 0, time: 0, seed: 0, graze: 0, slope: 0, rest: 0 };
const PAIR_S = [1.55, 3.15, 4.75];
const PAIR_X = 0.3;
const TUG_BACK = 1.1;
const SHAFT_X = 0.34;
const SHAFT_Y = 0.8;
const BACK_X = 0.12;
const BACK_Y = 1.14;
const STRAP_R = 0.02;
const REIN_X = 0.3;
const REIN_Y = 1;
const REIN_AHEAD = 0.35;
const HAND_X = 0.13;
const HAND_Y = 0.75;
const HAND_AHEAD = 1.08;

export class ToursView {
  readonly group = new THREE.Group();
  private o: ViewOptions;
  private w: GameWorld;
  private readonly dogs = new BeastBatch("husky", 40, "tours-dogs", solveDog);
  private readonly tug = new THREE.Vector3();
  private lines: Inst;
  private readonly deer = new BeastBatch("reindeer", 20, "tours-deer");
  private readonly eye = new THREE.Vector3();
  private sleds: THREE.Mesh[] = [];
  private sleighs: THREE.Group[] = [];
  private rekis: THREE.Mesh[] = [];
  private sledModels: VehicleModel[] = [];
  private flame: THREE.Mesh;
  private fireGlow: THREE.Mesh;
  private glowMat: THREE.MeshBasicMaterial;
  private poolMat: THREE.MeshBasicMaterial;
  private signMats: THREE.MeshLambertMaterial[] = [];
  private pose: Pose = newPose();
  private looks: Record<string, Look>;
  private walkerSets: Walker[][] = Array.from({ length: 1 + MAX_REMOTE_CONVOYS }, () =>
    [0, 1, 2].map(() => ({ x: 0, z: 0, yaw: 0, dist: 0, moving: false, init: false })),
  );
  private get walkers(): Walker[] {
    return this.walkerSets[0];
  }
  private sledBodies: Body[] = [];
  private rmSpeed = new Map<number, { x: number; z: number; v: number; still: number; strides: number }>();
  private rm: {
    mush: Team[];
    sleigh: { x: number; z: number; yaw: number; v: number; steps: number }[];
    reki: { x: number; z: number; yaw: number; v: number }[];
  } = {
    mush: [],
    sleigh: [],
    reki: [],
  };
  private teams: Team[] = [];
  private rides: { x: number; z: number; yaw: number; v: number; steps: number; graze: number; local: boolean }[] = [];
  private sleighSteps = 0;
  private readonly muzzle = new THREE.Vector3();
  private rekiAt: { x: number; z: number; yaw: number; v: number; local: boolean; parked: boolean }[] = [];
  private convoy: (ConvoySled & { seated: boolean; wk: Walker; li: number; fire: boolean })[] = [];
  private musher = { x: 0, z: 0, yaw: 0 };
  private aila = { x: 0, z: 0, yaw: 0, riding: false };
  private herder = { x: 0, z: 0, yaw: 0, y: 0 };
  private dark = 1;
  private time = 0;
  private strides = 0;
  private yardDogs: { x: number; z: number; yaw: number; k: number }[] = [];
  private musherWave = 0;
  private nearYard = 0;
  private yardWoken = 0;

  constructor(o: ViewOptions) {
    this.o = o;
    this.w = o.world;
    this.group.name = "tours";
    o.scene.add(this.group);
    const lit = new THREE.MeshLambertMaterial({ vertexColors: true });
    const r = (seed: number, outfit: "ski" | "street" | "local", jacket?: string, hat?: 0 | 1 | 2): Look => {
      const l = makeLook(new Rng(seed), outfit, null);
      if (jacket) l.jacket.set(jacket);
      if (hat !== undefined) l.hatType = hat;
      return l;
    };
    this.looks = {
      musher: r(4101, "local", "#a8322c", 2),
      guide: r(4102, "ski", "#d9a400", 1),
      t1: r(4103, "ski", undefined, 1),
      t2: r(4104, "ski", undefined, 1),
      herder: r(4105, "local", "#27425e", 2),
      aila: r(4106, "local", "#2f5b3a", 0),
      clerk: r(4107, "street", "#20382c", 0),
    };

    this.lines = new Inst(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0x2a2622 }), 60, "tours-lines");
    this.group.add(this.dogs.group, this.lines.mesh, this.deer.group);
    const sledGeo = MD.dogSledGeo();
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(sledGeo, lit);
      m.name = "tours-dogsled";
      m.visible = false;
      this.sleds.push(m);
      this.group.add(m);
    }
    this.glowMat = new THREE.MeshBasicMaterial({ color: 0xffc27a });
    const sleighGeo = MD.sleighGeo(),
      lanGeo = MD.lanternGeo(),
      lanGlass = MD.lanternGlassGeo();
    for (let i = 0; i < 3; i++) {
      const g = new THREE.Group();
      g.name = "tours-sleigh";
      g.add(new THREE.Mesh(sleighGeo, lit));
      const lan = new THREE.Mesh(lanGeo, lit),
        glass = new THREE.Mesh(lanGlass, this.glowMat);
      lan.position.set(MD.SLEIGH.lampX - 0.08, MD.SLEIGH.lampY - 0.27, MD.SLEIGH.lampZ);
      glass.position.copy(lan.position);
      g.add(lan, glass);
      g.visible = false;
      this.sleighs.push(g);
      this.group.add(g);
    }
    const rekiGeo = MD.cargoSledGeo();
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(rekiGeo, lit);
      m.name = "tours-reki";
      m.visible = false;
      this.rekis.push(m);
      this.group.add(m);
    }
    const cols = ["#b3262b", "#1f5fae", "#3f8f5a", "#d9a400", "#2b2f38", "#2b2f38", "#2b2f38"];
    for (let k = 0; k < MAX_REMOTE_CONVOYS; k++) cols.push("#b3262b", k ? "#7a4a9a" : "#c7682a", k ? "#2a8a8a" : "#5a6470");
    for (const c of cols) {
      const m = makeVehicleModel("snowmobile", c);
      m.root.visible = false;
      this.sledModels.push(m);
      this.group.add(m.root);
    }

    this.poolMat = new THREE.MeshBasicMaterial({
      color: 0xffb469,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      map: MD.glowTexture(),
      fog: true,
    });
    artMaterial("lampPools", this.poolMat);
    this.buildBase(lit);
    this.buildShore(lit);
    this.buildDesk(lit);
    this.buildStakes(new THREE.MeshLambertMaterial({ vertexColors: true }));
    this.buildTrails();
    const f = o.sites.safari.fire;
    const fy = this.w.heightAt(f[0], f[1]);
    this.flame = flameMesh(0.36, 1.1, 0.7);
    this.flame.position.set(f[0], fy + 0.05, f[1]);
    this.flame.name = "tours-fire";
    this.fireGlow = new THREE.Mesh(
      new THREE.CircleGeometry(3.4, 20).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: 0xff7a30,
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        map: MD.glowTexture(),
        fog: true,
      }),
    );
    this.fireGlow.position.set(f[0], fy + 0.09, f[1]);
    artMaterial("lampPools", this.fireGlow.material as THREE.Material);
    this.fireGlow.renderOrder = 2;
    this.group.add(this.flame, this.fireGlow);

    o.npcs.extras.push((c) => this.draw(c));
  }

  private gy(x: number, z: number): number {
    return this.w.heightAt(x, z);
  }

  private sign(title: string, lines: string[], w: number, h: number, lift: number, x: number, z: number, yaw: number, set: StaticSet, bg?: string): void {
    const y = this.gy(x, z);
    set.add(MD.signPostGeo(w, h, lift), mat(x, y - 0.05, z, yaw));
    for (const s of [-1, 1])
      addThinPole(
        x + Math.cos(yaw) * s * (w / 2 - 0.08) + Math.sin(yaw) * 0.06,
        z - Math.sin(yaw) * s * (w / 2 - 0.08) + Math.cos(yaw) * 0.06,
        0.06,
        undefined,
        true,
      );
    if (lift < 2.1) this.w.placement?.addBox(x, z, w / 2, 0.08, yaw);
    const tex = MD.signTexture(title, lines, w, h, bg);
    const m = new THREE.MeshLambertMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.2 });
    this.signMats.push(m);
    for (const s of [1, -1]) {
      const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
      // the board is 5 cm thick; the face that looks along -z is the "front"
      face.position.set(x - Math.sin(yaw) * 0.03 * s, y - 0.05 + lift + h / 2, z - Math.cos(yaw) * 0.03 * s);
      face.rotation.y = yaw + (s > 0 ? Math.PI : 0);
      face.updateMatrix();
      face.matrixAutoUpdate = false;
      face.name = "tours-sign";
      this.group.add(face);
    }
  }

  private lamp(x: number, z: number, set: StaticSet, glow: StaticSet, pools: THREE.Matrix4[]): void {
    const y = this.gy(x, z);
    set.add(MD.lampPostGeo(), mat(x, y - 0.1, z, 0));
    set.add(MD.lanternGeo(), mat(x + 0.35, y + LAMP_H - 0.1, z, 0, 0, 0, 1.3));
    glow.add(MD.lanternGlassGeo(), mat(x + 0.35, y + LAMP_H - 0.1, z, 0, 0, 0, 1.3));
    pools.push(new THREE.Matrix4().compose(new THREE.Vector3(x + 0.35, y + 0.07, z), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1)));
    this.w.placement?.addBox(x, z, 0.12, 0.12, 0);
  }

  private buildBase(lit: THREE.Material): void {
    const t = this.o.sites;
    const set = new StaticSet(),
      glow = new StaticSet();
    const pools: THREE.Matrix4[] = [];
    const box = (x: number, z: number, hw: number, hd: number, yaw: number) => this.w.placement?.addBox(x, z, hw, hd, yaw);

    const e = t.entrance;
    this.sign(
      COMPANY.toUpperCase(),
      ['"Nature guarantees nothing. Neither do we."', "huskies  ·  reindeer  ·  snowmobiles  ·  aurora"],
      3.4,
      1.3,
      1.25,
      e.x - 4,
      e.z - 3.5,
      e.yaw + Math.PI,
      set,
    );
    for (const l of t.lamps) this.lamp(l[0], l[1], set, glow, pools);

    const yd = t.husky.yard;
    const kennel = MD.kennelGeo(),
      stake = MD.stakeGeo();
    for (let i = 0; i < 8; i++) {
      const row = i < 4 ? 0 : 1;
      const k = i % 4;
      const x = yd.x - 5.4 + k * 3.6 + row * 1.6,
        z = yd.z - 4.2 + row * 6.0 - (k % 2) * 0.5;
      const yaw = row ? Math.PI : 0;
      const y = this.gy(x, z);
      set.add(kennel, mat(x, y - 0.04, z, yaw));
      box(x, z, 0.5, 0.6, yaw);
      const sx = x - Math.sin(yaw) * 1.5,
        sz = z - Math.cos(yaw) * 1.5;
      set.add(stake, mat(sx, this.gy(sx, sz) - 0.03, sz, i * 1.3));
      if (i !== 2 && i !== 5 && i !== 7)
        this.yardDogs.push({ x: sx + Math.cos(i * 2.1) * 0.5, z: sz + Math.sin(i * 2.1) * 0.5, yaw: yaw + Math.PI + Math.sin(i * 1.7) * 0.9, k: i });
    }
    pathAt(t.husky.loop, 0, P);
    this.sign(
      "HUSKY SAFARI",
      [`€${TOURS.husky.price}  ·  ${hoursText(TOURS.husky)}`, "you drive, they decide"],
      1.7,
      0.85,
      1.0,
      P.x - P.tz * -3.4 - P.tx * 1.5,
      P.z + P.tx * -3.4 - P.tz * 1.5,
      Math.atan2(-P.tx, -P.tz) + Math.PI,
      set,
    );
    this.musher.x = P.x - P.tz * 2.3 + P.tx * 0.6;
    this.musher.z = P.z + P.tx * 2.3 + P.tz * 0.6;
    this.musher.yaw = Math.atan2(-(P.x - this.musher.x), -(P.z - this.musher.z));

    const pd = t.reindeer.paddock;
    const N = 22;
    const pts: [number, number, number][] = [];
    for (let i = 0; i < N; i++) {
      const a = ((i + 0.5) / N) * Math.PI * 2 - Math.PI / N;
      const x = pd.x + Math.cos(a) * PADDOCK_R,
        z = pd.z + Math.sin(a) * PADDOCK_R;
      pts.push([x, this.gy(x, z) - 0.06, z]);
    }
    set.add(MD.fenceGeo(pts, true, new Set([N - 1])), new THREE.Matrix4());
    for (let i = 0; i < N - 1; i++) {
      const a = pts[i],
        b = pts[i + 1];
      box((a[0] + b[0]) / 2, (a[2] + b[2]) / 2, Math.hypot(b[0] - a[0], b[2] - a[2]) / 2, 0.08, Math.atan2(-(b[2] - a[2]), b[0] - a[0]));
    }
    const fd = t.reindeer.feed;
    set.add(MD.troughGeo(), mat(fd.x, this.gy(fd.x, fd.z) - 0.03, fd.z, fd.yaw + Math.PI / 2));
    box(fd.x, fd.z, 0.3, 0.7, fd.yaw);
    pathAt(t.reindeer.loop, 0, P);
    this.sign(
      "REINDEER SLEIGH",
      [`€${TOURS.reindeer.price}  ·  ${hoursText(TOURS.reindeer)}`, "top speed: one reindeer"],
      1.7,
      0.85,
      1.0,
      P.x - P.tz * 3.2 - P.tx * 1.2,
      P.z + P.tx * 3.2 - P.tz * 1.2,
      Math.atan2(-P.tx, -P.tz) + Math.PI,
      set,
    );

    const k = t.reindeer.kota;
    const ky = this.gy(k.x, k.z);
    set.add(MD.kotaGeo(), mat(k.x, ky - 0.08, k.z, k.yaw));
    glow.add(MD.kotaGlowGeo(), mat(k.x, ky - 0.08, k.z, k.yaw));
    box(k.x, k.z, 2.2, 2.2, k.yaw);
    box(k.x, k.z, 2.2, 2.2, k.yaw + Math.PI / 4);
    this.sign(
      "KOTA",
      ["hot juice · fire"],
      1.0,
      0.5,
      1.5,
      k.x - Math.sin(k.yaw) * 3.4 - Math.cos(k.yaw) * 2.4,
      k.z - Math.cos(k.yaw) * 3.4 + Math.sin(k.yaw) * 2.4,
      k.yaw + Math.PI,
      set,
    );

    const sh = t.safari.shed;
    set.add(MD.shedGeo(), mat(sh.x, this.gy(sh.x, sh.z) - 0.08, sh.z, sh.yaw));
    box(sh.x + Math.sin(sh.yaw) * 1.5, sh.z + Math.cos(sh.yaw) * 1.5, 3.2, 0.15, sh.yaw);
    box(sh.x - Math.cos(sh.yaw) * 3.2, sh.z + Math.sin(sh.yaw) * 3.2, 0.15, 1.6, sh.yaw);
    box(sh.x + Math.cos(sh.yaw) * 3.2, sh.z - Math.sin(sh.yaw) * 3.2, 0.15, 1.6, sh.yaw);
    pathAt(t.safari.loop, -START_GAP, P);
    this.sign(
      "SNOWMOBILE SAFARI",
      [`€${TOURS.safari.price}  ·  ${hoursText(TOURS.safari)}`, "behind the guide. BEHIND."],
      2.0,
      0.9,
      1.0,
      P.x - P.tz * -3.6,
      P.z + P.tx * -3.6,
      Math.atan2(-P.tx, -P.tz) + Math.PI / 2,
      set,
    );

    const as = t.aurora.start;
    this.sign(
      "AURORA HUNT",
      [`€${TOURS.aurora.price}  ·  ${hoursText(TOURS.aurora)}`, "sightings not included"],
      1.7,
      0.85,
      1.0,
      as.x + 2.6,
      as.z + 0.5,
      -Math.PI / 2,
      set,
      "#1c2440",
    );

    const mesh = set.build(lit, "tours-base");
    if (mesh) this.group.add(mesh);
    const gm = glow.build(this.glowMat, "tours-base-glow");
    if (gm) this.group.add(gm);
    const pool = new THREE.InstancedMesh(new THREE.CircleGeometry(5.5, 20).rotateX(-Math.PI / 2), this.poolMat, pools.length);
    pools.forEach((m, i) => pool.setMatrixAt(i, m));
    pool.name = "tours-pools";
    pool.renderOrder = 2;
    pool.frustumCulled = false;
    this.group.add(pool);
  }

  private buildShore(lit: THREE.Material): void {
    const t = this.o.sites;
    const set = new StaticSet();
    const lv = t.safari.laavu;
    set.add(laavuGeo(), mat(lv.x, this.gy(lv.x, lv.z) - 0.05, lv.z, lv.yaw));
    this.w.placement?.addBox(lv.x + Math.sin(lv.yaw) * 3.3, lv.z + Math.cos(lv.yaw) * 3.3, 2.2, 0.5, lv.yaw);
    this.w.placement?.addBox(lv.x, lv.z, 0.5, 0.5, 0);
    const sp = t.aurora.spot;
    set.add(MD.benchLogGeo(), mat(sp.x - 2.2, this.gy(sp.x - 2.2, sp.z + 1.2) - 0.04, sp.z + 1.2, 0.2));
    addSeat("tours:laavu", lv.x + Math.sin(lv.yaw) * 2.6, lv.z + Math.cos(lv.yaw) * 2.6, this.gy(lv.x, lv.z), lv.yaw, 0.42, 3.6);
    addSeat("tours:aurora", sp.x - 2.2 - Math.sin(0.2) * 0.05, sp.z + 1.2 - Math.cos(0.2) * 0.05, this.gy(sp.x - 2.2, sp.z + 1.2) - 0.04, 0.2, 0.46, 2.3);
    set.add(tripodGeo(), mat(sp.x + 2.6, this.gy(sp.x + 2.6, sp.z - 0.6), sp.z - 0.6, 0.1));
    const mesh = set.build(lit, "tours-shore");
    if (mesh) this.group.add(mesh);
  }

  private buildDesk(lit: THREE.Material): void {
    const d = this.o.desk;
    if (!d) return;
    const set = new StaticSet(),
      glow = new StaticSet();
    const y = this.gy(d.x, d.z) - 0.05;
    set.add(MD.kioskGeo(), mat(d.x, y, d.z, d.yaw));
    glow.add(MD.kioskGlowGeo(), mat(d.x, y, d.z, d.yaw));
    const mesh = set.build(lit, "tours-kiosk");
    if (mesh) this.group.add(mesh);
    const gm = glow.build(this.glowMat, "tours-kiosk-glow");
    if (gm) this.group.add(gm);
    const tex = MD.signTexture("OVERPROMISE SAFARIS", ["tours desk"], 2.5, 0.42);
    const m = new THREE.MeshLambertMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.25 });
    this.signMats.push(m);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 0.42), m);
    face.position.set(d.x - Math.sin(d.yaw) * 1.07, y + 2.08, d.z - Math.cos(d.yaw) * 1.07);
    face.rotation.y = d.yaw + Math.PI;
    face.name = "tours-kiosk-sign";
    this.group.add(face);
  }

  private buildStakes(mat: THREE.Material): void {
    const t = this.o.sites;
    const put = (geo: THREE.BufferGeometry, paths: [TPath, number, number][], name: string) => {
      const ms: THREE.Matrix4[] = [];
      for (const [p, every, off] of paths) {
        const n = Math.max(2, Math.round(p.len / every));
        for (let i = 0; i < n; i++) {
          pathAt(p, (i / n) * p.len + every * 0.5, P);
          const side = i % 2 ? 1 : -1;
          const x = P.x - P.tz * off * side,
            z = P.z + P.tx * off * side;
          if (this.w.isOnRoad(x, z)) continue;
          ms.push(
            new THREE.Matrix4().compose(
              new THREE.Vector3(x, this.gy(x, z) - 0.25, z),
              new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.atan2(-P.tx, -P.tz), 0)),
              new THREE.Vector3(1, 1, 1),
            ),
          );
        }
      }
      const im = new THREE.InstancedMesh(geo, mat, ms.length);
      ms.forEach((m, i) => im.setMatrixAt(i, m));
      im.name = name;
      im.frustumCulled = false;
      this.group.add(im);
      bendyPoles.add(im);
    };
    put(
      MD.trailStakeGeo("#e8701a", true),
      [
        [t.safari.loop, 24, t.safari.hw + 1.4],
        [t.aurora.route, 30, t.safari.hw + 1.6],
      ],
      "tours-stakes-safari",
    );
    put(
      MD.trailStakeGeo("#2f6fd0", false),
      [
        [t.husky.loop, 22, t.husky.hw + 0.9],
        [t.reindeer.loop, 17, t.reindeer.hw + 0.8],
      ],
      "tours-stakes-trail",
    );
  }

  private buildTrails(): void {
    const t = this.o.sites;
    const pos: number[] = [],
      col: number[] = [],
      idx: number[] = [];
    const lay = (p: TPath, hw: number, a: number) => {
      const n = Math.max(2, Math.ceil(p.len / 1.5));
      const cross = [-hw * 1.7, -hw, 0, hw, hw * 1.7];
      const alpha = [0, a, a * 0.8, a, 0];
      const base = pos.length / 3;
      const rows = p.closed ? n : n + 1;
      for (let i = 0; i < rows; i++) {
        pathAt(p, (i / n) * p.len, P);
        const fade = p.closed ? 1 : Math.min(1, i / 4, (rows - 1 - i) / 4);
        for (let k = 0; k < 5; k++) {
          const x = P.x - P.tz * cross[k],
            z = P.z + P.tx * cross[k];
          const road = this.w.isOnRoad(x, z) ? 0 : 1;
          pos.push(x, this.gy(x, z) + 0.13, z); // above the near-field micro-relief (up to 8 cm)
          col.push(0.1, 0.13, 0.24, alpha[k] * fade * road);
        }
      }
      const segs = p.closed ? n : n;
      for (let i = 0; i < segs; i++) {
        const r0 = base + i * 5,
          r1 = base + ((i + 1) % rows) * 5;
        if (!p.closed && i + 1 >= rows) break;
        for (let k = 0; k < 4; k++) idx.push(r0 + k, r1 + k, r0 + k + 1, r0 + k + 1, r1 + k, r1 + k + 1);
      }
    };
    lay(t.husky.loop, 1.0, 0.3);
    lay(t.reindeer.loop, 0.95, 0.26);
    lay(t.safari.loop, 1.5, 0.3);
    lay(t.aurora.route, 1.4, 0.22);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 4));
    g.setIndex(idx);
    const m = new THREE.Mesh(
      g,
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        side: THREE.DoubleSide,
        forceSinglePass: true,
        fog: true,
      }),
    );
    m.name = "tours-trails";
    m.renderOrder = 1;
    m.frustumCulled = false;
    this.group.add(m);
  }

  musherAt(): { x: number; z: number } {
    return this.musher;
  }
  guideAt(): { x: number; z: number } | null {
    const w = this.walkers[0];
    return w.init ? w : null;
  }
  herderAt(a: SleighAct): { x: number; z: number } {
    return { x: a.x - Math.sin(a.yaw) * 0.4, z: a.z - Math.cos(a.yaw) * 0.4 };
  }
  ailaAt(): { x: number; z: number } {
    return this.aila;
  }

  update(dt: number, s: SimState, pos: THREE.Vector3, camera: THREE.Camera, off: boolean): void {
    void off;
    const t = this.o.sites;
    const g = this.o.glue;
    const a = g.active;
    const p = s.player;
    this.time += dt;
    const h = hourOfDay(s);
    this.dark = nightNow(h);
    this.glowMat.color.setRGB(0.5 + 0.95 * this.dark, 0.42 + 0.62 * this.dark, 0.3 + 0.26 * this.dark);
    this.poolMat.opacity = 0.2 * this.dark;
    for (const m of this.signMats) m.emissiveIntensity = 0.06 + 0.2 * this.dark;
    this.eye.copy(camera.position);
    const cx = camera.position.x,
      cz = camera.position.z;
    const nearBase = Math.hypot(cx - t.base[0], cz - t.base[1]) < 700 || Math.hypot(cx - t.safari.fire[0], cz - t.safari.fire[1]) < 500;
    this.teams.length = 0;
    this.rides.length = 0;
    this.rekiAt.length = 0;
    this.convoy.length = 0;
    this.dogs.begin();
    this.lines.begin();
    this.deer.begin();
    for (const m of this.sleds) m.visible = false;
    for (const m of this.sleighs) m.visible = false;
    for (const m of this.rekis) m.visible = false;
    for (const m of this.sledModels) m.root.visible = false;
    this.flame.visible = this.fireGlow.visible = nearBase;
    if (nearBase) {
      const fl = 0.85 + 0.15 * Math.sin(this.time * 11) + 0.1 * Math.sin(this.time * 17.3 + 1);
      (this.fireGlow.material as THREE.MeshBasicMaterial).opacity = (0.1 + 0.16 * this.dark) * fl;

      this.scanRemotes(dt);
      this.sceneTeams(s, pos, dt);
      this.sceneSleighs(s, pos, dt, a?.kind === "reindeer" ? a : null);
      this.sceneAurora(s, pos, a?.kind === "aurora" ? a : null);
      this.sceneConvoy(s, dt);

      this.teams.forEach((tm, i) => this.drawTeam(tm, i));
      this.drawYardDogs(a?.kind === "husky" && a.run.phase === "ready", p, dt);
      this.rides.forEach((r, i) => this.drawSleigh(r, i));
      g.herd.forEach((d, i) => !d.ridden && this.drawDeer(d.x, d.z, d.yaw, d.v, d.phase, d.graze, i + 1, farmTint(i), d.scale, d.bend, d.rest));
      this.rekiAt.forEach((r, i) => this.drawReki(r, i));
    }
    for (let i = 0; i < g.boarders.length; i++) {
      const d = g.boarders[i];
      if (!d.ridden && (nearBase || d.out)) this.drawDeer(d.x, d.z, d.yaw, d.v, d.phase, d.graze, g.herd.length + i + 1, d.tint, d.scale, d.bend, d.rest);
    }
    this.dogs.end();
    this.lines.end();
    this.deer.end();
  }

  private sceneTeams(s: SimState, pos: THREE.Vector3, dt: number): void {
    const t = this.o.sites;
    const a = this.o.glue.active;
    const p = s.player;
    const loop = t.husky.loop;
    if (a?.kind === "husky") {
      const r = a.run;
      let x = r.x,
        z = r.z;
      if (r.phase !== "off" && p.mode === "walk") {
        const back = r.running ? MD.SLED.runZ : MD.SLED.footZ;
        x = pos.x - Math.sin(r.yaw) * back;
        z = pos.z - Math.cos(r.yaw) * back;
      }
      pathNear(loop, x, z, H, r.s, 14);
      const mood = r.phase === "ready" ? 1 : r.v < 0.3 && r.phase !== "run" ? 0 : r.tired ? 3 : 2;
      this.strides += (r.v * dt) / huskyStride(r.v);
      this.teams.push({ x, z, yaw: r.yaw, roll: r.roll, s: H.s, v: r.v, strides: this.strides, mood, calm: 0 });
    } else if (!this.rm.mush.some((m) => m.s < 12 || m.s > loop.len - 12)) {
      pathAt(loop, 0, P);
      const d = Math.hypot(p.x - P.x, p.z - P.z);
      this.nearYard += ((d < 14 ? 1 : 0) - this.nearYard) * Math.min(1, dt * 2);
      this.teams.push({ x: P.x, z: P.z, yaw: Math.atan2(-P.tx, -P.tz), roll: 0, s: 0, v: 0, strides: 0, mood: 0, calm: 1 - this.nearYard });
    }
    for (const m of this.rm.mush) if (this.teams.length < this.sleds.length) this.teams.push(m);
  }

  private drawTeam(tm: Team, idx: number): void {
    const loop = this.o.sites.husky.loop;
    const fx = -Math.sin(tm.yaw),
      fz = -Math.cos(tm.yaw);
    const y = this.gy(tm.x, tm.z);
    const sled = this.sleds[idx];
    if (sled) {
      const pitch = Math.atan2(this.gy(tm.x + fx * 1.1, tm.z + fz * 1.1) - this.gy(tm.x - fx * 1.1, tm.z - fz * 1.1), 2.2);
      sled.visible = true;
      sled.position.set(tm.x, y + 0.02, tm.z);
      sled.rotation.set(pitch, tm.yaw, -tm.roll, "YXZ");
    }
    let lx = tm.x + fx * 1.3,
      lz = tm.z + fz * 1.3,
      ly = y + 0.3;
    for (let k = 0; k < 3; k++) {
      const s = tm.s + 1.3 + PAIR_S[k];
      pathAt(loop, s, P);
      const bend = dogBend(loop, s, tm.v);
      const py = this.gy(P.x, P.z);
      const dyaw = Math.atan2(-P.tx, -P.tz);
      const slope = Math.atan2(this.gy(P.x + P.tx * 0.4, P.z + P.tz * 0.4) - this.gy(P.x - P.tx * 0.4, P.z - P.tz * 0.4), 0.8);
      this.line(lx, ly, lz, P.x, py + 0.36, P.z);
      lx = P.x;
      lz = P.z;
      ly = py + 0.36;
      for (const side of [-1, 1]) {
        const i = k * 2 + (side > 0 ? 1 : 0);
        const dx = P.x - P.tz * PAIR_X * side,
          dz = P.z + P.tx * PAIR_X * side;
        this.drawDog(dx, this.gy(dx, dz), dz, dyaw, slope, tm, i, i + idx * 6, true, bend);
        this.line(P.x - P.tx * TUG_BACK, py + 0.36, P.z - P.tz * TUG_BACK, this.tug.x, this.tug.y, this.tug.z, 0.008);
      }
    }
  }

  private line(ax: number, ay: number, az: number, bx: number, by: number, bz: number, r = 0.011): void {
    const dx = bx - ax,
      dy = by - ay,
      dz = bz - az;
    const L = Math.hypot(dx, dy, dz);
    if (L < 0.02) return;
    this.lines.push(mat((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)), 0, r * 2, r * 2, L));
  }

  private drawDog(
    x: number,
    y: number,
    z: number,
    yaw: number,
    slope: number,
    tm: Pick<Team, "v" | "strides" | "mood" | "calm">,
    i: number,
    nr: number,
    harness = true,
    bend = 0,
  ): void {
    const t = this.time;
    const seed = nr * 1.37;
    const m = DOG_MOOD;
    const running = tm.mood >= 2;
    const calm = tm.mood === 0 ? clamp((tm.calm - 0.45) / 0.55, 0, 1) : 0;
    m.v = running ? Math.max(0.2, tm.v) : 0;
    m.strides = tm.strides;
    m.time = t;
    m.seed = seed;
    m.hype = tm.mood === 1 ? 1 : 0;
    m.tired = tm.mood === 3 ? 1 : 0;
    m.keen = running ? 0 : 1 - tm.calm;
    m.curl = i % 3 === 0 ? calm : 0;
    m.sit = i % 3 === 1 ? calm : 0;
    if (tm.mood === 1) yaw += Math.sin(t * 3.1 + seed) * 0.12;
    else if (!running) yaw += Math.sin(t * 1.3 + seed * 2) * 0.1 * (1 - tm.calm);
    mat(x, y, z, yaw, slope, 0, huskySize(i), undefined, undefined, M2);
    const level = BeastBatch.level(Math.hypot(x - this.eye.x, y - this.eye.y, z - this.eye.z));
    this.dogs.add(
      M2,
      bendInto(huskyPose(DOG_POSE, m), bend),
      huskyCoat(i),
      huskyWears(i, harness, running || tm.mood === 1),
      level,
      BONE.hips,
      tugClip(this.tug),
    );
  }

  private drawYardDogs(hype: boolean, p: { x: number; z: number }, dt: number): void {
    const y = this.o.sites.husky.yard;
    this.yardWoken += ((Math.hypot(p.x - y.x, p.z - y.z) < 13 ? 1 : 0) - this.yardWoken) * Math.min(1, dt * 2);
    YARD_TEAM.mood = hype ? 1 : 0;
    for (const d of this.yardDogs) {
      YARD_TEAM.calm = 1 - this.yardWoken * (d.k % 2 ? 1 : 0.6);
      this.drawDog(d.x, this.gy(d.x, d.z), d.z, d.yaw, 0, YARD_TEAM, d.k + 24, d.k + 24, false);
    }
  }

  private drawDeer(x: number, z: number, yaw: number, v: number, phase: number, graze: number, i: number, tint: number, sc: number, bend = 0, rest = 0): void {
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    const y = this.gy(x, z);
    const pitch = clamp(Math.atan2(this.gy(x + fx, z + fz) - this.gy(x - fx, z - fz), 2), -0.4, 0.4);
    mat(x, y, z, yaw, pitch, 0, sc, sc, sc, M2);
    DEER_MOOD.phase = phase / (Math.PI * 2);
    DEER_MOOD.v = v / sc;
    DEER_MOOD.time = this.time;
    DEER_MOOD.seed = i;
    DEER_MOOD.graze = graze;
    DEER_MOOD.slope = pitch;
    DEER_MOOD.rest = rest;
    const level = BeastBatch.level(Math.hypot(x - this.eye.x, y - this.eye.y, z - this.eye.z));
    this.muzzle.copy(beastData("reindeer").pivots[BONE.jaw]);
    this.deer.add(M2, bendInto(deerPose(DEER_POSE, DEER_MOOD), bend), reindeerCoat(tint), antlersOf(tint, sc), level, BONE.head, this.muzzle);
  }

  private sceneSleighs(s: SimState, pos: THREE.Vector3, dt: number, a: SleighAct | null): void {
    const loop = this.o.sites.reindeer.loop;
    if (a && a.phase === "ride" && s.player.mode === "walk") {
      const x = pos.x - Math.sin(a.yaw) * MD.SLEIGH.guestZ,
        z = pos.z - Math.cos(a.yaw) * MD.SLEIGH.guestZ;
      this.sleighSteps += strideRad(a.v / SLEIGH_DEER) * dt;
      this.rides.push({ x, z, yaw: a.yaw, v: a.v, steps: this.sleighSteps, graze: a.stopT > 0 && a.v < 0.2 ? 1 : 0, local: true });
    } else if (a) this.rides.push({ x: a.x, z: a.z, yaw: a.yaw, v: 0, steps: this.sleighSteps, graze: 0, local: true });
    else if (!this.rm.sleigh.length) {
      // the farm has one sleigh: it waits at the start unless another player is out in it
      pathAt(loop, 0, P);
      this.rides.push({ x: P.x, z: P.z, yaw: Math.atan2(-P.tx, -P.tz), v: 0, steps: this.sleighSteps, graze: 0, local: true });
    }
    for (const r of this.rm.sleigh) if (this.rides.length < this.sleighs.length) this.rides.push({ ...r, graze: 0, local: false });
  }

  private drawSleigh(r: { x: number; z: number; yaw: number; v: number; steps: number; graze: number }, idx: number): void {
    const g = this.sleighs[idx];
    if (!g) return;
    const fx = -Math.sin(r.yaw),
      fz = -Math.cos(r.yaw);
    const y = this.gy(r.x, r.z);
    g.visible = true;
    g.position.set(r.x, y + 0.01, r.z);
    g.rotation.set(Math.atan2(this.gy(r.x + fx, r.z + fz) - this.gy(r.x - fx, r.z - fz), 2), r.yaw, 0, "YXZ");
    const d = -MD.SLEIGH.deerZ;
    this.drawDeer(r.x + fx * d, r.z + fz * d, r.yaw, r.v, r.steps, r.graze * (0.5 + 0.5 * Math.sin(this.time * 0.9) ** 2), 0, 0, SLEIGH_DEER);
    this.drawHarness(r.x, r.z, r.yaw);
    if (idx === 0) {
      this.herder.x = r.x + fx * -MD.SLEIGH.driverZ * -1;
      this.herder.z = r.z + fz * -MD.SLEIGH.driverZ * -1;
      this.herder.yaw = r.yaw;
      this.herder.y = y;
    }
  }

  private drawHarness(x: number, z: number, yaw: number): void {
    const rx = Math.cos(yaw),
      rz = -Math.sin(yaw),
      fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    const px = x - fx * MD.SLEIGH.deerZ,
      pz = z - fz * MD.SLEIGH.deerZ;
    const y = this.gy(px, pz);
    for (let s = -1; s <= 1; s += 2) {
      this.line(px + rx * SHAFT_X * s, y + SHAFT_Y, pz + rz * SHAFT_X * s, px + rx * BACK_X * s, y + BACK_Y, pz + rz * BACK_X * s, STRAP_R);
    }
    this.line(px - rx * BACK_X, y + BACK_Y, pz - rz * BACK_X, px + rx * BACK_X, y + BACK_Y, pz + rz * BACK_X, STRAP_R);
    const sx = px - rx * REIN_X + fx * REIN_AHEAD,
      sz = pz - rz * REIN_X + fz * REIN_AHEAD;
    this.line(this.muzzle.x, this.muzzle.y, this.muzzle.z, sx, y + REIN_Y, sz);
    const hx = x - rx * HAND_X + fx * HAND_AHEAD,
      hz = z - rz * HAND_X + fz * HAND_AHEAD;
    this.line(sx, y + REIN_Y, sz, hx, this.gy(x, z) + HAND_Y, hz);
  }

  private sceneAurora(s: SimState, pos: THREE.Vector3, a: AuroraAct | null): void {
    const t = this.o.sites.aurora;
    const sp = t.spot;
    if (a && a.sled && (a.phase === "sled" || a.phase === "watch")) {
      const riding = a.phase === "sled" && s.player.mode === "walk";
      const x = riding ? pos.x - Math.sin(a.yaw) * MD.REKI.seatZ : a.x,
        z = riding ? pos.z - Math.cos(a.yaw) * MD.REKI.seatZ : a.z;
      this.rekiAt.push({ x, z, yaw: a.yaw, v: riding ? a.v : 0, local: true, parked: !riding });
      this.aila.riding = riding;
    } else if (this.rm.reki.length) {
      this.rekiAt.push({ ...this.rm.reki[0], local: false, parked: false });
      this.aila.riding = true;
    } else {
      let shore = false;
      for (const w of this.o.glue.remotes.watchers.values()) shore ||= w.sled;
      pathAt(t.route, shore ? t.route.len - MD.REKI.hitch - 2.5 : 0, P);
      this.rekiAt.push({ x: P.x, z: P.z, yaw: Math.atan2(-P.tx, -P.tz), v: 0, local: true, parked: true });
      this.aila.riding = false;
    }
    for (let i = this.rekiAt[0]?.local ? 0 : 1; i < this.rm.reki.length; i++)
      if (this.rekiAt.length < this.rekis.length) this.rekiAt.push({ ...this.rm.reki[i], local: false, parked: false });
    if (!this.aila.riding) {
      if ((a && (a.phase === "watch" || a.phase === "bus")) || (!a && this.o.glue.remotes.watchers.size > 0)) {
        this.aila.x = sp.x + 1.4;
        this.aila.z = sp.z;
        this.aila.yaw = 0.25;
      } else {
        this.aila.x = t.start.x;
        this.aila.z = t.start.z;
        this.aila.yaw = Math.atan2(-(s.player.x - t.start.x), -(s.player.z - t.start.z));
        if (Math.hypot(s.player.x - t.start.x, s.player.z - t.start.z) > 12) this.aila.yaw = -Math.PI / 2;
      }
    }
  }

  private placeSled(m: VehicleModel, x: number, z: number, yaw: number, lights: boolean, speed: number): void {
    const y = this.gy(x, z);
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    m.root.visible = true;
    m.root.position.set(x, y, z);
    m.root.rotation.set(0, yaw, 0);
    m.body.rotation.x = Math.atan2(this.gy(x + fx * 1.3, z + fz * 1.3) - this.gy(x - fx * 1.3, z - fz * 1.3), 2.6);
    m.tail.color.setHex(0x8a1210);
    setModelLights(m, lights, this.dark);
    if (m.beam) {
      m.beam.visible = lights && this.dark > 0.05 && Math.abs(speed) > 0.2;
      (m.beam.material as THREE.MeshBasicMaterial).opacity = 0.5 * this.dark;
    }
  }

  private drawReki(r: { x: number; z: number; yaw: number; v: number; parked: boolean }, idx: number): void {
    const m = this.rekis[idx];
    const sm = this.sledModels[4 + idx];
    if (!m || !sm) return;
    const fx = -Math.sin(r.yaw),
      fz = -Math.cos(r.yaw);
    const y = this.gy(r.x, r.z);
    m.visible = true;
    m.position.set(r.x, y + 0.01, r.z);
    m.rotation.set(Math.atan2(this.gy(r.x + fx, r.z + fz) - this.gy(r.x - fx, r.z - fz), 2), r.yaw, 0, "YXZ");
    const d = MD.REKI.hitch + 1.25;
    this.placeSled(sm, r.x + fx * d, r.z + fz * d, r.yaw, !r.parked, r.v);
    if (idx === 0 && this.aila.riding) {
      this.aila.x = r.x + fx * d;
      this.aila.z = r.z + fz * d;
      this.aila.yaw = r.yaw;
    }
  }

  private sceneConvoy(s: SimState, dt: number): void {
    const t = this.o.sites.safari;
    const g = this.o.glue;
    const a = g.active?.kind === "safari" ? g.active : null;
    const run = a?.run ?? null;
    const remote = g.remotes.convoys;
    if (run) this.layConvoy(0, [run.guide, run.tail[0], run.tail[1]], run.phase, run.holdT <= 0, s, dt);
    else if (remote.size === 0) {
      const sleds: ConvoySled[] = [];
      for (const ps of [0, -(START_GAP + TAIL_GAP), -(START_GAP + 2 * TAIL_GAP)]) {
        pathAt(t.loop, ps, P);
        sleds.push({ s: ps, v: 0, x: P.x, z: P.z, yaw: Math.atan2(-P.tx, -P.tz), steer: 0 });
      }
      this.layConvoy(0, sleds, "idle", false, s, dt);
    } else for (const w of this.walkerSets[0]) w.init = false;
    const used = new Set<number>();
    for (const c of remote.values()) {
      used.add(c.slot);
      this.layConvoy(1 + c.slot, c.sleds, c.phase, c.hold <= 0, s, dt);
    }
    for (let k = 0; k < MAX_REMOTE_CONVOYS; k++) if (!used.has(k)) for (const w of this.walkerSets[1 + k]) w.init = false;
    const d = driveOf(s);
    const real = a ? d.vehicles.some((v) => v.id === a.vehId) : false;
    if (!real) {
      const left = g.leftSled;
      if (left) this.placeSled(this.sledModels[3], left.x, left.z, left.yaw, false, 0);
      else {
        pathAt(t.loop, -START_GAP, P);
        let taken = false;
        for (const rp of this.o.net.remotes.map.values()) if (rp.cur && !rp.cur.interior && Math.hypot(rp.cur.x - P.x, rp.cur.z - P.z) < 3.2) taken = true;
        if (!taken) this.placeSled(this.sledModels[3], P.x, P.z, Math.atan2(-P.tx, -P.tz), false, 0);
      }
    }
  }

  private layConvoy(set: number, sleds: ConvoySled[], phase: string, moving: boolean, s: SimState, dt: number): void {
    const t = this.o.sites.safari;
    const walkers = this.walkerSets[set];
    const idle = phase === "idle";
    const atFire = phase === "break";
    const going = (phase === "out" || phase === "back") && moving;
    const fire = t.fire;
    const lv = t.laavu;
    const fwd = [-Math.sin(lv.yaw), -Math.cos(lv.yaw)],
      right = [Math.cos(lv.yaw), -Math.sin(lv.yaw)];
    const spots = FIRE_SPOTS[set] ?? FIRE_SPOTS[0];
    sleds.forEach((c, i) => {
      this.placeSled(this.sledModels[set === 0 ? i : 7 + (set - 1) * 3 + i], c.x, c.z, c.yaw, going || phase === "brief", c.v);
      const wk = walkers[i];
      let tx = c.x + Math.sin(c.yaw) * SLED_ANCHOR[0][1],
        tz = c.z + Math.cos(c.yaw) * SLED_ANCHOR[0][1];
      let seat = true;
      if (atFire) {
        tx = fire[0] + fwd[0] * spots[i][0] + right[0] * spots[i][1];
        tz = fire[1] + fwd[1] * spots[i][0] + right[1] * spots[i][1];
        seat = false;
      } else if (idle && i === 0) {
        tx = c.x - Math.cos(c.yaw) * 1.3;
        tz = c.z + Math.sin(c.yaw) * 1.3;
        seat = false;
      }
      if (!wk.init || going || Math.hypot(tx - wk.x, tz - wk.z) > 60) {
        wk.x = tx;
        wk.z = tz;
        wk.init = true;
        wk.moving = false;
      } else {
        const dx = tx - wk.x,
          dz = tz - wk.z,
          d = Math.hypot(dx, dz);
        const step = 1.5 * dt;
        if (d > 0.08) {
          const k = Math.min(1, step / d);
          wk.x += dx * k;
          wk.z += dz * k;
          wk.dist += d * k;
          wk.yaw = Math.atan2(-dx, -dz);
          wk.moving = d > step;
        } else wk.moving = false;
      }
      const arrived = Math.hypot(tx - wk.x, tz - wk.z) < 0.15;
      this.convoy.push({ ...c, seated: seat && arrived, wk, li: i, fire: atFire });
      if (!wk.moving && !seat) {
        const lx = atFire ? fire[0] : s.player.x,
          lz = atFire ? fire[1] : s.player.z;
        if (atFire || Math.hypot(lx - wk.x, lz - wk.z) < 12) wk.yaw = Math.atan2(-(lx - wk.x), -(lz - wk.z));
        else wk.yaw = c.yaw + Math.PI * 0.5;
      }
    });
  }

  private scanRemotes(dt: number): void {
    const t = this.o.sites;
    const rm = this.rm;
    rm.mush.length = rm.sleigh.length = rm.reki.length = 0;
    for (const pid of this.rmSpeed.keys()) if (!this.o.net.remotes.map.has(pid)) this.rmSpeed.delete(pid);
    for (const [pid, rp] of this.o.net.remotes.map) {
      const c = rp.cur;
      if (!c || c.mode !== "walk" || c.interior) continue;
      const id = emoteFromBits(c.flags);
      if (id !== TOUR_MUSH_EMOTE && id !== TOUR_SEAT_EMOTE) continue;
      const spd = this.remoteSpeed(pid, c.x, c.z, c.speed, dt);
      if (id === TOUR_MUSH_EMOTE) {
        const x = c.x - Math.sin(c.yaw) * MD.SLED.footZ,
          z = c.z - Math.cos(c.yaw) * MD.SLED.footZ;
        if (pathNear(t.husky.loop, x, z, H).d > 12) continue;
        const seen = this.rmSpeed.get(pid)!;
        seen.strides += (spd * dt) / huskyStride(spd);
        rm.mush.push({ x, z, yaw: c.yaw, roll: 0, s: H.s, v: spd, strides: seen.strides, mood: spd > 0.4 ? 2 : 0, calm: 0 });
      } else if (id === TOUR_SEAT_EMOTE) {
        const ds = pathNear(t.reindeer.loop, c.x, c.z, H).d;
        const da = pathNear(t.aurora.route, c.x, c.z, H).d;
        if (ds < 6 && ds <= da) {
          rp.rideSeat = SLEIGH_GUEST;
          const seen = this.rmSpeed.get(pid)!;
          seen.strides += strideRad(spd / SLEIGH_DEER) * dt;
          rm.sleigh.push({ x: c.x - Math.sin(c.yaw) * MD.SLEIGH.guestZ, z: c.z - Math.cos(c.yaw) * MD.SLEIGH.guestZ, yaw: c.yaw, v: spd, steps: seen.strides });
        } else if (da < 6) {
          rp.rideSeat = REKI_GUEST;
          rm.reki.push({ x: c.x - Math.sin(c.yaw) * MD.REKI.seatZ, z: c.z - Math.cos(c.yaw) * MD.REKI.seatZ, yaw: c.yaw, v: spd });
        }
      }
    }
  }

  private remoteSpeed(pid: number, x: number, z: number, wire: number, dt: number): number {
    let k = this.rmSpeed.get(pid);
    if (!k) this.rmSpeed.set(pid, (k = { x, z, v: 0, still: 0, strides: 0 }));
    const d = Math.hypot(x - k.x, z - k.z);
    k.x = x;
    k.z = z;
    if (dt > 0) {
      const inst = d / dt;
      if (inst > 25) k.v = 0;
      else k.v += (inst - k.v) * (1 - Math.exp(-5 * dt));
      k.still = d < 1e-3 ? k.still + dt : 0;
      if (k.still > 0.3 || k.v < 0.1) k.v = 0;
      k.v = clamp(k.v, 0, 15);
    }
    return Math.max(k.v, Math.max(0, wire));
  }

  private figure(c: Ctx, x: number, y: number, z: number, yaw: number, look: Look): void {
    const lod = lodFor(c, x, y, z, 420);
    if (lod >= 0) c.batch.add(x, y, z, yaw, this.pose, look, lod);
  }

  private rider(c: Ctx, x: number, z: number, yaw: number, speed: number, steer: number, look: Look, seed: number): void {
    const y = this.gy(x, z);
    sledRidePose(this.pose, c.time, seed, 0, look.scale, speed, steer, look.bulk);
    const ay = SLED_ANCHOR[0][0],
      az = SLED_ANCHOR[0][1];
    this.figure(c, x + Math.sin(yaw) * az, y + ay, z + Math.cos(yaw) * az, yaw, look);
  }

  private draw(c: Ctx): void {
    const t = this.o.sites;
    const g = this.o.glue;
    const a = g.active;
    if (Math.hypot(c.cam.x - t.base[0], c.cam.z - t.base[1]) > 700 && Math.hypot(c.cam.x - t.safari.fire[0], c.cam.z - t.safari.fire[1]) > 500) {
      this.drawClerk(c);
      return;
    }
    const L = this.looks;
    {
      const m = this.musher;
      idlePose(this.pose, c.time, 2, 4.1);
      const hype = a?.kind === "husky" && a.run.phase === "ready";
      this.musherWave += ((hype ? 1 : 0) - this.musherWave) * Math.min(1, c.dt * 3);
      if (this.musherWave > 0.02) {
        this.pose.shR = 2.6 * this.musherWave;
        this.pose.elbowR = 0.3;
        this.pose.armOutR = 0.25;
      }
      this.figure(c, m.x, this.gy(m.x, m.z), m.z, m.yaw, L.musher);
    }
    this.rides.forEach((r, i) => {
      const fx = -Math.sin(r.yaw),
        fz = -Math.cos(r.yaw);
      const dz = -MD.SLEIGH.driverZ;
      reinsPose(this.pose, c.time, 2.2 + i, SLEIGH_DRIVER, L.herder);
      this.pose.headYaw = r.v < 0.2 && i === 0 ? Math.sin(c.time * 0.3) * 0.5 + 0.9 : Math.sin(c.time * 0.2) * 0.2;
      this.figure(c, r.x + fx * dz, this.gy(r.x, r.z), r.z + fz * dz, r.yaw, L.herder);
    });
    {
      const al = this.aila;
      if (al.riding) this.rider(c, al.x, al.z, al.yaw, 6, 0, L.aila, 5.5);
      else {
        idlePose(this.pose, c.time, 1, 6.3);
        if (a?.kind === "aurora" && a.phase === "watch") this.pose.headPitch = -0.45;
        this.figure(c, al.x, this.gy(al.x, al.z), al.z, al.yaw, L.aila);
      }
      this.rekiAt.forEach((r, i) => {
        if (i === 0 || r.parked) return;
        const d = MD.REKI.hitch + 1.25;
        this.rider(c, r.x - Math.sin(r.yaw) * d, r.z - Math.cos(r.yaw) * d, r.yaw, r.v, 0, L.aila, 5.5 + i);
      });
    }
    let nb = 0;
    this.convoy.forEach((cs, n) => {
      const i = cs.li;
      const look = i === 0 ? L.guide : i === 1 ? L.t1 : L.t2;
      const wk = cs.wk;
      // a parked or crawling sled is solid; one at speed is not (it must not shove bystanders about: only the rider's
      if (cs.v < 1.2) {
        const b = (this.sledBodies[nb] ??= {
          x: 0,
          y: 0,
          z: 0,
          yaw: 0,
          r: 0.85,
          h: 1.3,
          role: "driver",
          react: { strike: () => {}, launch: () => false },
        } as Body);
        nb++;
        b.x = cs.x;
        b.z = cs.z;
        b.y = this.gy(cs.x, cs.z);
        b.yaw = cs.yaw;
        c.bodies.push(b);
      }
      void n;
      if (cs.seated) this.rider(c, cs.x, cs.z, cs.yaw, cs.v, cs.steer, look, 1.3 + i * 2.1);
      else {
        if (wk.moving) walkPose(this.pose, stridePhase(wk.dist, 1.5), 1.5);
        else {
          idlePose(this.pose, c.time, i || IDLE_CHAT, 2.2 + i);
          if (cs.fire) {
            this.pose.shR = 0.9;
            this.pose.elbowR = 0.5;
            this.pose.headPitch = 0.25;
          }
        }
        this.figure(c, wk.x, this.gy(wk.x, wk.z), wk.z, wk.yaw, look);
      }
    });
    this.drawClerk(c);
    void mushPose;
    void benchPose;
  }

  private drawClerk(c: Ctx): void {
    const d = this.o.desk;
    if (!d) return;
    if (Math.hypot(c.cam.x - d.x, c.cam.z - d.z) > 200) return;
    idlePose(this.pose, c.time, 3, 7.7);
    this.figure(c, d.x + Math.sin(d.yaw) * 0.25, this.gy(d.x, d.z) + 0.06, d.z + Math.cos(d.yaw) * 0.25, d.yaw, this.looks.clerk);
  }

  dispose(): void {
    for (const m of this.sledModels) disposeModel(m);
    this.o.scene.remove(this.group);
  }
}
