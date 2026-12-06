/**
 * (tours) Everything you see of the tours: the safari base (kennels, paddock, kota, snowmobile shelter, signs,
 * lanterns, trail stakes), the lean-to on the lake shore, the booking kiosk in the village, and the moving parts:
 * dog teams, sleds, the sleigh and its reindeer, the paddock herd, the convoy's snowmobiles, guides and tourists.
 * Other players on a dog sled / in a sleigh / on the cargo sled (wire emotes, pose.ts) get their sled drawn here.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { SimState } from "../sim";
import { hourOfDay } from "../sim";
import { driveOf } from "../sim/vehicle";
import type { loadWorld } from "../world";
import type { NpcSystem } from "../npc";
import type { Net } from "../net";
import { lodFor, type Body, type Ctx } from "../npc/common";
import { makeLook } from "../npc/look";
import { newPose, type Look, type Pose } from "../npc/rig";
import { Rng } from "../npc/rng";
import { idlePose, stridePhase, walkPose } from "../npc/anim";
import { reindeerGeometries } from "../npc/reindeer";
import { flameGeo, laavuGeo, tripodGeo } from "../npc/forestModels";
import { sledRidePose, SLED_ANCHOR } from "../player/ridePose";
import { emoteFromBits } from "../player/emotes";
import { makeVehicleModel, setModelLights, disposeModel, type VehicleModel } from "../drive/models";
import { COMPANY, TOURS, hoursText } from "./defs";
import type { TourSites } from "./sites";
import { pathAt, pathNear, type PathHit, type PathPt, type TPath } from "./path";
import { START_GAP, TAIL_GAP, type ConvoySled } from "./convoy";
import { MAX_REMOTE_CONVOYS } from "./remote";
import { benchPose, mushPose, reinsPose, TOUR_MUSH_EMOTE, TOUR_SEAT_EMOTE } from "./pose";
import { LAMP_H } from "./lights";
import * as MD from "./models";
import type { ToursGlue, SleighAct, AuroraAct } from "./index";
import { PADDOCK_R } from "./index";
import { addThinPole } from "../world/thinSolids"; // (solid2)
import { addSeat } from "../world/seats"; // (sit)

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
  M2 = new THREE.Matrix4(),
  M3 = new THREE.Matrix4();
const Q = new THREE.Quaternion(),
  E = new THREE.Euler(),
  SC = new THREE.Vector3(),
  TR = new THREE.Vector3();
const COL = new THREE.Color();
const P: PathPt = { x: 0, z: 0, tx: 1, tz: 0 },
  P2: PathPt = { x: 0, z: 0, tx: 1, tz: 0 };
const H: PathHit = { s: 0, d: 0, u: 0 };
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

function mat(x: number, y: number, z: number, yaw: number, pitch = 0, roll = 0, sx = 1, sy = sx, sz = sx, out = M): THREE.Matrix4 {
  Q.setFromEuler(E.set(pitch, yaw, roll, "YXZ"));
  return out.compose(TR.set(x, y, z), Q, SC.set(sx, sy, sz));
}

/** A dynamic InstancedMesh filled every frame. */
class Inst {
  readonly mesh: THREE.InstancedMesh;
  n = 0;
  constructor(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    readonly cap: number,
    name: string,
    tint = false,
  ) {
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (tint) this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.name = name;
  }
  begin(): void {
    this.n = 0;
  }
  push(m: THREE.Matrix4, c?: THREE.Color): void {
    if (this.n >= this.cap) return;
    this.mesh.setMatrixAt(this.n, m);
    if (c && this.mesh.instanceColor) this.mesh.setColorAt(this.n, c);
    this.n++;
  }
  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

/** Collects placed copies of vertex-coloured geometries and merges them into one static mesh. */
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

/** how a dog team is drawn this frame */
interface Team {
  /** sled pose */
  x: number;
  z: number;
  yaw: number;
  roll: number;
  /** distance along the husky loop of the sled's tow point, speed, metres run (gait) */
  s: number;
  v: number;
  dist: number;
  /** 0 resting at the start · 1 mad to go (on the hook) · 2 running · 3 out of breath */
  mood: number;
  /** nobody near: the resting team sits / lies */
  calm: number;
}

/** a guide / tourist who walks between a seat and a spot by the fire */
interface Walker {
  x: number;
  z: number;
  yaw: number;
  dist: number;
  moving: boolean;
  init: boolean;
}

/** where a convoy's three people stand at the lean-to fire: [forward, right] metres, per convoy set */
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
const DOG_TINT = [
  [1, 1, 1],
  [0.82, 0.78, 0.72],
  [1.08, 1.02, 0.96],
  [0.7, 0.7, 0.74],
  [0.95, 0.86, 0.74],
  [0.86, 0.9, 0.96],
];
const DEER_TINT = [
  [1, 1, 1],
  [0.86, 0.84, 0.82],
  [1.12, 1.1, 1.06],
  [0.94, 0.9, 0.84],
  [1.25, 1.24, 1.22],
  [0.8, 0.76, 0.72],
];
/** dog pairs: distance ahead of the sled's tow point (wheel, team, lead) and half the spacing across */
const PAIR_S = [1.55, 3.15, 4.75];
const PAIR_X = 0.3;

export class ToursView {
  readonly group = new THREE.Group();
  private o: ViewOptions;
  private w: GameWorld;
  // dynamic instanced things
  private dogs: Inst;
  private dogLegs: Inst;
  private lines: Inst;
  private deerBody: Inst;
  private deerHead: Inst;
  private deerLegs: Inst;
  private sleds: THREE.Mesh[] = [];
  private sleighs: THREE.Group[] = [];
  private rekis: THREE.Mesh[] = [];
  private sledModels: VehicleModel[] = [];
  private flame: THREE.Mesh;
  private fireGlow: THREE.Mesh;
  private glowMat: THREE.MeshBasicMaterial;
  private poolMat: THREE.MeshBasicMaterial;
  private signMats: THREE.MeshLambertMaterial[] = [];
  // characters
  private pose: Pose = newPose();
  private looks: Record<string, Look>;
  /** convoy people on foot: set 0 = our own convoy / the waiting display, 1.. = other players' convoys */
  private walkerSets: Walker[][] = Array.from({ length: 1 + MAX_REMOTE_CONVOYS }, () =>
    [0, 1, 2].map(() => ({ x: 0, z: 0, yaw: 0, dist: 0, moving: false, init: false })),
  );
  private get walkers(): Walker[] {
    return this.walkerSets[0];
  }
  /** parked / slow convoy sleds are solid (pushed into the NPC bodies each frame) */
  private sledBodies: Body[] = [];
  /** this frame: other players riding (wire emotes), found once and shared by the scene builders */
  /** (rc) remote riders' shown positions last frame and derived speed (see remoteSpeed) */
  private rmSpeed = new Map<number, { x: number; z: number; v: number; still: number }>();
  private rm: { mush: Team[]; sleigh: { x: number; z: number; yaw: number; v: number }[]; reki: { x: number; z: number; yaw: number; v: number }[] } = {
    mush: [],
    sleigh: [],
    reki: [],
  };
  // this frame's scene (filled in update(), read by draw())
  private teams: Team[] = [];
  private rides: { x: number; z: number; yaw: number; v: number; graze: number; local: boolean }[] = [];
  private rekiAt: { x: number; z: number; yaw: number; v: number; local: boolean; parked: boolean }[] = [];
  private convoy: (ConvoySled & { seated: boolean; wk: Walker; li: number; fire: boolean })[] = [];
  private musher = { x: 0, z: 0, yaw: 0 };
  private aila = { x: 0, z: 0, yaw: 0, riding: false };
  private herder = { x: 0, z: 0, yaw: 0, y: 0 };
  private dark = 1;
  private time = 0;
  private restDist = 0;
  private yardDogs: { x: number; z: number; yaw: number; k: number }[] = [];
  private musherWave = 0;
  private nearYard = 0;

  constructor(o: ViewOptions) {
    this.o = o;
    this.w = o.world;
    this.group.name = "tours";
    o.scene.add(this.group);
    const lit = new THREE.MeshLambertMaterial({ vertexColors: true });
    const r = (seed: number, outfit: "ski" | "street" | "local", jacket?: string, hat?: 0 | 1 | 2): Look => {
      const l = makeLook(new Rng(seed), outfit);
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

    // ---- dynamic meshes
    this.dogs = new Inst(MD.huskyGeo(), lit, 40, "tours-dogs", true);
    this.dogLegs = new Inst(MD.legGeo(), new THREE.MeshLambertMaterial({ vertexColors: true, color: 0xe4dfd6 }), 160, "tours-dog-legs");
    this.lines = new Inst(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0x2a2622 }), 60, "tours-lines");
    const rd = reindeerGeometries();
    this.deerBody = new Inst(rd.body, lit, 12, "tours-deer", true);
    this.deerHead = new Inst(rd.head, lit, 12, "tours-deer-head", true);
    this.deerLegs = new Inst(rd.leg, lit, 48, "tours-deer-legs", true);
    this.group.add(this.dogs.mesh, this.dogLegs.mesh, this.lines.mesh, this.deerBody.mesh, this.deerHead.mesh, this.deerLegs.mesh);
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
    // snowmobiles: 0 guide, 1-2 tourists, 3 the rental (parked), 4-6 aurora guide's (local / parked + remote riders),
    // 7.. other players' convoys (guide + 2 tourists each)
    const cols = ["#b3262b", "#1f5fae", "#3f8f5a", "#d9a400", "#2b2f38", "#2b2f38", "#2b2f38"];
    for (let k = 0; k < MAX_REMOTE_CONVOYS; k++) cols.push("#b3262b", k ? "#7a4a9a" : "#c7682a", k ? "#2a8a8a" : "#5a6470");
    for (const c of cols) {
      const m = makeVehicleModel("snowmobile", c);
      m.root.visible = false;
      this.sledModels.push(m);
      this.group.add(m.root);
    }

    // ---- static props
    this.poolMat = new THREE.MeshBasicMaterial({
      color: 0xffb469,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      map: MD.glowTexture(),
      fog: true,
    });
    this.buildBase(lit);
    this.buildShore(lit);
    this.buildDesk(lit);
    this.buildStakes(lit);
    this.buildTrails();
    const fmat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: true,
    });
    const f = o.sites.safari.fire;
    const fy = this.w.heightAt(f[0], f[1]);
    this.flame = new THREE.Mesh(flameGeo(), fmat);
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
    this.fireGlow.renderOrder = 2;
    this.group.add(this.flame, this.fireGlow);

    o.npcs.extras.push((c) => this.draw(c));
  }

  private gy(x: number, z: number): number {
    return this.w.heightAt(x, z);
  }

  // ================================================================ static: the base

  private sign(title: string, lines: string[], w: number, h: number, lift: number, x: number, z: number, yaw: number, set: StaticSet, bg?: string): void {
    const y = this.gy(x, z);
    set.add(MD.signPostGeo(w, h, lift), mat(x, y - 0.05, z, yaw));
    // (solid2) the two posts; the board too when it hangs at head height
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

    // ---- welcome board at the end of the lane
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

    // ---- kennel yard: two rows of kennels, a stake in front of each
    const yd = t.husky.yard;
    const kennel = MD.kennelGeo(),
      stake = MD.stakeGeo();
    for (let i = 0; i < 8; i++) {
      const row = i < 4 ? 0 : 1;
      const k = i % 4;
      const x = yd.x - 5.4 + k * 3.6 + row * 1.6,
        z = yd.z - 4.2 + row * 6.0 - (k % 2) * 0.5;
      const yaw = row ? Math.PI : 0; // rows face each other across the yard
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
    // the musher stands on the other side of the start line
    this.musher.x = P.x - P.tz * 2.3 + P.tx * 0.6;
    this.musher.z = P.z + P.tx * 2.3 + P.tz * 0.6;
    this.musher.yaw = Math.atan2(-(P.x - this.musher.x), -(P.z - this.musher.z));

    // ---- reindeer paddock: a ring fence with a gate on the east side, the lichen trough outside the gate
    const pd = t.reindeer.paddock;
    const N = 22;
    const pts: [number, number, number][] = [];
    for (let i = 0; i < N; i++) {
      // post 0 and post 1 flank the gate (due east)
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

    // ---- kota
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

    // ---- snowmobile shelter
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

    // ---- aurora hunt: a board where the sled waits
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
    // soft light pools on the snow under the lanterns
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
    // shelter walls (behind the fire, +z in its frame)
    this.w.placement?.addBox(lv.x + Math.sin(lv.yaw) * 3.3, lv.z + Math.cos(lv.yaw) * 3.3, 2.2, 0.5, lv.yaw);
    this.w.placement?.addBox(lv.x, lv.z, 0.5, 0.5, 0);
    const sp = t.aurora.spot;
    set.add(MD.benchLogGeo(), mat(sp.x - 2.2, this.gy(sp.x - 2.2, sp.z + 1.2) - 0.04, sp.z + 1.2, 0.2));
    // (sit) the laavu's inner bench (facing the fire, local -z) and the hide-covered log by the aurora spot (facing the spot)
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
    // the name over the hatch, a price list beside it
    const tex = MD.signTexture("OVERPROMISE SAFARIS", ["tours desk"], 2.5, 0.42);
    const m = new THREE.MeshLambertMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.25 });
    this.signMats.push(m);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 0.42), m);
    face.position.set(d.x - Math.sin(d.yaw) * 1.07, y + 2.08, d.z - Math.cos(d.yaw) * 1.07);
    face.rotation.y = d.yaw + Math.PI;
    face.name = "tours-kiosk-sign";
    this.group.add(face);
  }

  /** Trail stakes: orange crosses along the snowmobile route, blue tops along the dog and sleigh trails. */
  private buildStakes(lit: THREE.Material): void {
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
      const im = new THREE.InstancedMesh(geo, lit, ms.length);
      ms.forEach((m, i) => im.setMatrixAt(i, m));
      im.name = name;
      im.frustumCulled = false;
      this.group.add(im);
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

  /**
   * The packed trails: a soft darker band draped on the snow along each route (the dog and sleigh trails narrow,
   * the snowmobile route wider), so the bends ahead can be read from the sled.
   */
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
        // fade the open ends out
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
        fog: true,
      }),
    );
    m.name = "tours-trails";
    m.renderOrder = 1;
    m.frustumCulled = false;
    this.group.add(m);
  }

  // ================================================================ where the guides are (for speech)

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

  // ================================================================ per frame

  update(dt: number, s: SimState, pos: THREE.Vector3, camera: THREE.Camera, off: boolean): void {
    void off;
    const t = this.o.sites;
    const g = this.o.glue;
    const a = g.active;
    const p = s.player;
    this.time += dt;
    const h = hourOfDay(s);
    this.dark = clamp(Math.abs(h - 12) / 2.5 - 0.3, 0, 1);
    this.glowMat.color.setRGB(0.5 + 0.95 * this.dark, 0.42 + 0.62 * this.dark, 0.3 + 0.26 * this.dark);
    this.poolMat.opacity = 0.2 * this.dark;
    for (const m of this.signMats) m.emissiveIntensity = 0.06 + 0.2 * this.dark;
    // nothing of the base is near: skip the moving parts (the static meshes cull themselves by distance fog)
    const cx = camera.position.x,
      cz = camera.position.z;
    const nearBase = Math.hypot(cx - t.base[0], cz - t.base[1]) < 700 || Math.hypot(cx - t.safari.fire[0], cz - t.safari.fire[1]) < 500;
    this.teams.length = 0;
    this.rides.length = 0;
    this.rekiAt.length = 0;
    this.convoy.length = 0;
    this.dogs.begin();
    this.dogLegs.begin();
    this.lines.begin();
    this.deerBody.begin();
    this.deerHead.begin();
    this.deerLegs.begin();
    for (const m of this.sleds) m.visible = false;
    for (const m of this.sleighs) m.visible = false;
    for (const m of this.rekis) m.visible = false;
    for (const m of this.sledModels) m.root.visible = false;
    this.flame.visible = this.fireGlow.visible = nearBase;
    if (nearBase) {
      // ---- fire flicker
      const fl = 0.85 + 0.15 * Math.sin(this.time * 11) + 0.1 * Math.sin(this.time * 17.3 + 1);
      this.flame.scale.set(1.5 * fl, 1.9 * (0.9 + 0.2 * Math.sin(this.time * 7.1)), 1.5 * fl);
      this.flame.rotation.y = this.time * 0.7;
      (this.fireGlow.material as THREE.MeshBasicMaterial).opacity = (0.1 + 0.16 * this.dark) * fl;

      this.scanRemotes(dt);
      this.sceneTeams(s, pos, dt);
      this.sceneSleighs(s, pos, a?.kind === "reindeer" ? a : null);
      this.sceneAurora(s, pos, a?.kind === "aurora" ? a : null);
      this.sceneConvoy(s, dt);

      this.teams.forEach((tm, i) => this.drawTeam(tm, i));
      this.drawYardDogs(a?.kind === "husky" && a.run.phase === "ready", p);
      this.rides.forEach((r, i) => this.drawSleigh(r, i));
      g.herd.forEach((d, i) => !d.ridden && this.drawDeer(d.x, d.z, d.yaw, d.v, d.phase, d.graze, i + 1)); // (ride) not the one being ridden
      this.rekiAt.forEach((r, i) => this.drawReki(r, i));
    }
    this.dogs.end();
    this.dogLegs.end();
    this.lines.end();
    this.deerBody.end();
    this.deerHead.end();
    this.deerLegs.end();
  }

  // ---------------------------------------------------------------- dog teams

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
        // hang the sled on the interpolated avatar position so rider and sled move as one
        const back = r.running ? 1.75 : MD.SLED.footZ;
        x = pos.x - Math.sin(r.yaw) * back;
        z = pos.z - Math.cos(r.yaw) * back;
      }
      pathNear(loop, x, z, H, r.s, 14);
      const mood = r.phase === "ready" ? 1 : r.v < 0.3 && r.phase !== "run" ? 0 : r.tired ? 3 : 2;
      this.teams.push({ x, z, yaw: r.yaw, roll: r.roll, s: H.s, v: r.v, dist: a.dist, mood, calm: 0 });
    } else if (!this.rm.mush.some((m) => m.s < 12 || m.s > loop.len - 12)) {
      // the team waiting on the start line: sits about until somebody comes near (not while another player's team stands there)
      pathAt(loop, 0, P);
      const d = Math.hypot(p.x - P.x, p.z - P.z);
      this.nearYard += ((d < 14 ? 1 : 0) - this.nearYard) * Math.min(1, dt * 2);
      this.restDist += dt;
      this.teams.push({ x: P.x, z: P.z, yaw: Math.atan2(-P.tx, -P.tz), roll: 0, s: 0, v: 0, dist: 0, mood: 0, calm: 1 - this.nearYard });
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
    // the gangline runs from the sled's bow to the lead pair, along the trail
    let lx = tm.x + fx * 1.3,
      lz = tm.z + fz * 1.3,
      ly = y + 0.3;
    for (let k = 0; k < 3; k++) {
      pathAt(loop, tm.s + 1.3 + PAIR_S[k], P);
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
        this.drawDog(dx, this.gy(dx, dz), dz, dyaw, slope, tm, i + idx * 6);
        // tug line from the gangline back to the harness
        this.line(P.x - P.tx * 0.55, py + 0.36, P.z - P.tz * 0.55, dx + P.tx * 0.2, py + 0.6, dz + P.tz * 0.2, 0.008);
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

  /**
   * One dog. mood: 0 resting (calm 1 = sitting / lying, 0 = up and wagging), 1 lunging in the harness, 2 running,
   * 3 out of breath.
   */
  private drawDog(x: number, y: number, z: number, yaw: number, slope: number, tm: { v: number; dist: number; mood: number; calm: number }, i: number): void {
    const L = MD.DOG_LEG;
    const t = this.time;
    let dy = 0,
      pitch = slope,
      lf = 0,
      lh = 0,
      amp = 0,
      ph = 0,
      gallop = 0,
      lie = 0,
      sit = 0;
    const seed = i * 1.37;
    if (tm.mood === 1) {
      // lunging and leaping against the hook
      const j = Math.max(0, Math.sin(t * (6.5 + (i % 3) * 0.8) + seed * 3));
      dy = j * 0.17;
      pitch += j * 0.38;
      lf = -0.9 * j;
      lh = 0.35 * j;
      yaw += Math.sin(t * 3.1 + seed) * 0.12;
    } else if (tm.mood === 0) {
      const down = tm.calm * (i % 3 === 0 ? 1 : 0),
        sitK = tm.calm * (i % 3 === 1 ? 1 : 0);
      lie = down;
      sit = sitK;
      // up: a little weight-shifting and tail-end wiggle
      yaw += Math.sin(t * 1.3 + seed * 2) * 0.1 * (1 - tm.calm);
      dy = Math.abs(Math.sin(t * 4 + seed)) * 0.015 * (1 - tm.calm);
    } else {
      const v = Math.max(0.2, tm.v);
      gallop = clamp((v - 3.8) / 1.6, 0, 1);
      const stride = 0.85 + 0.75 * gallop;
      ph = (tm.dist / stride) * Math.PI * 2 + seed * 2.3;
      amp = clamp(v / 2.5, 0.2, 1) * (0.45 + 0.4 * gallop);
      dy = Math.abs(Math.sin(ph)) * 0.035 * gallop;
      pitch += Math.sin(ph + 0.6) * 0.07 * gallop + (tm.mood === 3 ? -0.07 : 0);
    }
    const bodyY = y + dy - lie * 0.3 - sit * 0.02;
    const bpitch = pitch + sit * 0.5;
    mat(x, bodyY, z, yaw, bpitch, 0, 1, 1, 1, M2);
    // sitting: the haunches drop (pivot about the front feet)
    if (sit > 0.01) M2.multiply(M3.makeTranslation(0, -0.1 * sit, 0.05 * sit));
    const tint = DOG_TINT[i % DOG_TINT.length];
    this.dogs.push(M2, COL.setRGB(tint[0], tint[1], tint[2]));
    for (let k = 0; k < 4; k++) {
      const front = k < 2,
        side = k % 2 ? 1 : -1;
      let ang: number;
      if (tm.mood >= 2) {
        // trot: diagonal pairs together; gallop: fronts then hinds, sides a beat apart
        const trot = ph + (front === side > 0 ? 0 : Math.PI);
        const gal = ph + (front ? 0 : Math.PI * 0.85) + side * 0.3;
        ang = Math.sin(trot * (1 - gallop) + gal * gallop) * amp;
      } else ang = front ? lf : lh;
      if (lie > 0.01) ang = (front ? -1.35 : 1.3) * lie + ang * (1 - lie);
      if (sit > 0.01) ang = (front ? -0.5 : 1.25) * sit + ang * (1 - sit);
      M3.makeRotationX(ang).setPosition(side * L.x, L.y, front ? L.zf : L.zh);
      M.multiplyMatrices(M2, M3);
      M.scale(SC.set(L.r, L.len * (sit > 0.5 && !front ? 0.75 : 1), L.r));
      this.dogLegs.push(M);
    }
  }

  private drawYardDogs(hype: boolean, p: { x: number; z: number }): void {
    const y = this.o.sites.husky.yard;
    const near = Math.hypot(p.x - y.x, p.z - y.z) < 13;
    for (const d of this.yardDogs) {
      const mood = hype ? 1 : 0;
      const calm = near ? (d.k % 2 ? 0 : 0.4) : 1;
      this.drawDog(d.x, this.gy(d.x, d.z), d.z, d.yaw, 0, { v: 0, dist: 0, mood, calm }, d.k + 24);
    }
  }

  // ---------------------------------------------------------------- reindeer + sleigh

  private drawDeer(x: number, z: number, yaw: number, v: number, phase: number, graze: number, i: number): void {
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    const y = this.gy(x, z);
    const pitch = clamp(Math.atan2(this.gy(x + fx, z + fz) - this.gy(x - fx, z - fz), 2), -0.4, 0.4);
    const sc = 0.96 + (i % 3) * 0.04;
    mat(x, y + Math.abs(Math.sin(phase)) * 0.02 * Math.min(1, v), z, yaw, pitch, 0, sc, sc, sc, M2);
    const tn = DEER_TINT[i % DEER_TINT.length];
    COL.setRGB(tn[0], tn[1], tn[2]);
    this.deerBody.push(M2, COL);
    const look = Math.sin(this.time * 0.4 + i * 1.9) * 0.5 * (1 - graze);
    const chew = Math.sin(this.time * 6 + i) * 0.03 * graze;
    M3.makeRotationFromEuler(E.set(-1.15 * graze + chew + Math.sin(phase * 2) * 0.05 * Math.min(1, v), look, 0, "YXZ")).setPosition(0, 1.12, -0.55);
    M.multiplyMatrices(M2, M3);
    this.deerHead.push(M, COL);
    for (let k = 0; k < 4; k++) {
      const front = k < 2,
        side = k % 2 ? 1 : -1;
      const ph = phase + (front ? 0 : Math.PI) + (side > 0 ? Math.PI : 0);
      M3.makeRotationX(Math.sin(ph) * 0.45 * Math.min(1, v)).setPosition(side * 0.17, 0.82, front ? -0.45 : 0.5);
      M.multiplyMatrices(M2, M3);
      this.deerLegs.push(M, COL);
    }
  }

  private sceneSleighs(s: SimState, pos: THREE.Vector3, a: SleighAct | null): void {
    const loop = this.o.sites.reindeer.loop;
    if (a && a.phase === "ride" && s.player.mode === "walk") {
      const x = pos.x - Math.sin(a.yaw) * MD.SLEIGH.guestZ,
        z = pos.z - Math.cos(a.yaw) * MD.SLEIGH.guestZ;
      this.rides.push({ x, z, yaw: a.yaw, v: a.v, graze: a.stopT > 0 && a.v < 0.2 ? 1 : 0, local: true });
    } else if (a) this.rides.push({ x: a.x, z: a.z, yaw: a.yaw, v: 0, graze: 0, local: true });
    else if (!this.rm.sleigh.length) {
      // the farm has one sleigh: it waits at the start unless another player is out in it
      pathAt(loop, 0, P);
      this.rides.push({ x: P.x, z: P.z, yaw: Math.atan2(-P.tx, -P.tz), v: 0, graze: 0, local: true });
    }
    for (const r of this.rm.sleigh) if (this.rides.length < this.sleighs.length) this.rides.push({ ...r, graze: 0, local: false });
  }

  private drawSleigh(r: { x: number; z: number; yaw: number; v: number; graze: number }, idx: number): void {
    const g = this.sleighs[idx];
    if (!g) return;
    const fx = -Math.sin(r.yaw),
      fz = -Math.cos(r.yaw);
    const y = this.gy(r.x, r.z);
    g.visible = true;
    g.position.set(r.x, y + 0.01, r.z);
    g.rotation.set(Math.atan2(this.gy(r.x + fx, r.z + fz) - this.gy(r.x - fx, r.z - fz), 2), r.yaw, 0, "YXZ");
    // the reindeer between the shafts
    const d = -MD.SLEIGH.deerZ;
    this.drawDeer(
      r.x + fx * d,
      r.z + fz * d,
      r.yaw,
      r.v,
      this.time * 4.2 * Math.min(1, r.v / 2.6) * 2.6 + idx,
      r.graze * (0.5 + 0.5 * Math.sin(this.time * 0.9) ** 2),
      0,
    );
    if (idx === 0) {
      this.herder.x = r.x + fx * -MD.SLEIGH.driverZ * -1;
      this.herder.z = r.z + fz * -MD.SLEIGH.driverZ * -1;
      this.herder.yaw = r.yaw;
      this.herder.y = y;
    }
  }

  // ---------------------------------------------------------------- aurora: snowmobile + cargo sled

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
      // another player is being driven out: the one cargo sled (and Aila) is theirs
      this.rekiAt.push({ ...this.rm.reki[0], local: false, parked: false });
      this.aila.riding = true;
    } else {
      // parked: at the shore while someone who came by sled is out there watching, else at the start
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
    // the snowmobile sits a drawbar ahead (its hitch is ~1.3 m behind its middle)
    const d = MD.REKI.hitch + 1.25;
    this.placeSled(sm, r.x + fx * d, r.z + fz * d, r.yaw, !r.parked, r.v);
    if (idx === 0 && this.aila.riding) {
      this.aila.x = r.x + fx * d;
      this.aila.z = r.z + fz * d;
      this.aila.yaw = r.yaw;
    }
  }

  // ---------------------------------------------------------------- snowmobile convoy

  private sceneConvoy(s: SimState, dt: number): void {
    const t = this.o.sites.safari;
    const g = this.o.glue;
    const a = g.active?.kind === "safari" ? g.active : null;
    const run = a?.run ?? null;
    const remote = g.remotes.convoys;
    if (run) this.layConvoy(0, [run.guide, run.tail[0], run.tail[1]], run.phase, run.holdT <= 0, s, dt);
    else if (remote.size === 0) {
      // nobody is out: Jorma and the two sleds of the next group wait on the start line
      const sleds: ConvoySled[] = [];
      for (const ps of [0, -(START_GAP + TAIL_GAP), -(START_GAP + 2 * TAIL_GAP)]) {
        pathAt(t.loop, ps, P);
        sleds.push({ s: ps, v: 0, x: P.x, z: P.z, yaw: Math.atan2(-P.tx, -P.tz), steer: 0 });
      }
      this.layConvoy(0, sleds, "idle", false, s, dt);
    } else for (const w of this.walkerSets[0]) w.init = false;
    // other players' convoys (src/tours/remote.ts): while one is out the waiting display is gone with it
    const used = new Set<number>();
    for (const c of remote.values()) {
      used.add(c.slot);
      this.layConvoy(1 + c.slot, c.sleds, c.phase, c.hold <= 0, s, dt);
    }
    for (let k = 0; k < MAX_REMOTE_CONVOYS; k++) if (!used.has(k)) for (const w of this.walkerSets[1 + k]) w.init = false;
    // the rental: parked in its slot until someone rides it (then the drive system draws the real one)
    const d = driveOf(s);
    const real = a ? d.vehicles.some((v) => v.id === a.vehId) : false;
    if (!real) {
      const left = g.leftSled;
      if (left) this.placeSled(this.sledModels[3], left.x, left.z, left.yaw, false, 0);
      else {
        pathAt(t.loop, -START_GAP, P);
        // not while another player sits on theirs in that very slot
        let taken = false;
        for (const rp of this.o.net.remotes.map.values()) if (rp.cur && !rp.cur.interior && Math.hypot(rp.cur.x - P.x, rp.cur.z - P.z) < 3.2) taken = true;
        if (!taken) this.placeSled(this.sledModels[3], P.x, P.z, Math.atan2(-P.tx, -P.tz), false, 0);
      }
    }
  }

  /** One convoy's three NPC sleds and their people. set 0 = ours / the waiting display, 1.. = other players'. */
  private layConvoy(set: number, sleds: ConvoySled[], phase: string, moving: boolean, s: SimState, dt: number): void {
    const t = this.o.sites.safari;
    const walkers = this.walkerSets[set];
    const idle = phase === "idle";
    const atFire = phase === "break";
    const going = (phase === "out" || phase === "back") && moving;
    // fire-side spots, on the open (lake) side; each convoy has its own
    const fire = t.fire;
    const lv = t.laavu;
    const fwd = [-Math.sin(lv.yaw), -Math.cos(lv.yaw)],
      right = [Math.cos(lv.yaw), -Math.sin(lv.yaw)];
    const spots = FIRE_SPOTS[set] ?? FIRE_SPOTS[0];
    sleds.forEach((c, i) => {
      this.placeSled(this.sledModels[set === 0 ? i : 7 + (set - 1) * 3 + i], c.x, c.z, c.yaw, going || phase === "brief", c.v);
      const wk = walkers[i];
      // seat (on the sled) or the place to stand
      let tx = c.x + Math.sin(c.yaw) * SLED_ANCHOR[0][1],
        tz = c.z + Math.cos(c.yaw) * SLED_ANCHOR[0][1];
      let seat = true;
      if (atFire) {
        tx = fire[0] + fwd[0] * spots[i][0] + right[0] * spots[i][1];
        tz = fire[1] + fwd[1] * spots[i][0] + right[1] * spots[i][1];
        seat = false;
      } else if (idle && i === 0) {
        // the guide waits on foot beside his sled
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
        // standing: face the fire / the customer
        const lx = atFire ? fire[0] : s.player.x,
          lz = atFire ? fire[1] : s.player.z;
        if (atFire || Math.hypot(lx - wk.x, lz - wk.z) < 12) wk.yaw = Math.atan2(-(lx - wk.x), -(lz - wk.z));
        else wk.yaw = c.yaw + Math.PI * 0.5;
      }
    });
  }

  // ---------------------------------------------------------------- other players on tour

  /** Other players on a dog sled / in the sleigh / on the cargo sled (wire emotes): found once per frame. */
  private scanRemotes(dt: number): void {
    const t = this.o.sites;
    const rm = this.rm;
    rm.mush.length = rm.sleigh.length = rm.reki.length = 0;
    for (const pid of this.rmSpeed.keys()) if (!this.o.net.remotes.map.has(pid)) this.rmSpeed.delete(pid); // (rc)
    for (const [pid, rp] of this.o.net.remotes.map) {
      const c = rp.cur;
      if (!c || c.mode !== "walk" || c.interior) continue;
      const id = emoteFromBits(c.flags);
      if (id !== TOUR_MUSH_EMOTE && id !== TOUR_SEAT_EMOTE) continue;
      const spd = this.remoteSpeed(pid, c.x, c.z, c.speed, dt); // (rc) a pinned rider sends speed 0: use how fast they are shown moving
      if (id === TOUR_MUSH_EMOTE) {
        const x = c.x - Math.sin(c.yaw) * MD.SLED.footZ,
          z = c.z - Math.cos(c.yaw) * MD.SLED.footZ;
        if (pathNear(t.husky.loop, x, z, H).d > 12) continue;
        // metres run = distance along the loop (the gait only needs something that advances with them)
        rm.mush.push({ x, z, yaw: c.yaw, roll: 0, s: H.s, v: spd, dist: H.s, mood: spd > 0.4 ? 2 : 0, calm: 0 }); // (rc)
      } else if (id === TOUR_SEAT_EMOTE) {
        const ds = pathNear(t.reindeer.loop, c.x, c.z, H).d;
        const da = pathNear(t.aurora.route, c.x, c.z, H).d;
        if (ds < 6 && ds <= da)
          rm.sleigh.push({ x: c.x - Math.sin(c.yaw) * MD.SLEIGH.guestZ, z: c.z - Math.cos(c.yaw) * MD.SLEIGH.guestZ, yaw: c.yaw, v: spd }); // (rc)
        else if (da < 6) rm.reki.push({ x: c.x - Math.sin(c.yaw) * MD.REKI.seatZ, z: c.z - Math.cos(c.yaw) * MD.REKI.seatZ, yaw: c.yaw, v: spd }); // (rc)
      }
    }
  }

  /**
   * (rc) Speed of a remote rider on a tour, from the change of their shown (interpolated) position between frames:
   * the rider's own client pins them to the sled and sends speed 0. Smoothed, clamped; exactly 0 when they stand still.
   * The wire speed still counts when it is higher (a sender that reports it).
   */
  private remoteSpeed(pid: number, x: number, z: number, wire: number, dt: number): number {
    let k = this.rmSpeed.get(pid);
    if (!k) this.rmSpeed.set(pid, (k = { x, z, v: 0, still: 0 }));
    const d = Math.hypot(x - k.x, z - k.z);
    k.x = x;
    k.z = z;
    if (dt > 0) {
      const inst = d / dt;
      if (inst > 25)
        k.v = 0; // a teleport / snap, not a ride
      else k.v += (inst - k.v) * (1 - Math.exp(-5 * dt));
      k.still = d < 1e-3 ? k.still + dt : 0;
      if (k.still > 0.3 || k.v < 0.1) k.v = 0;
      k.v = clamp(k.v, 0, 15);
    }
    return Math.max(k.v, Math.max(0, wire));
  }

  // ================================================================ characters (NpcSystem extras)

  private figure(c: Ctx, x: number, y: number, z: number, yaw: number, look: Look): void {
    const lod = lodFor(c, x, y, z, 420);
    if (lod >= 0) c.batch.add(x, y, z, yaw, this.pose, look, lod);
  }

  private rider(c: Ctx, x: number, z: number, yaw: number, speed: number, steer: number, look: Look, seed: number): void {
    const y = this.gy(x, z);
    sledRidePose(this.pose, { role: 0, scale: look.scale, bulk: look.bulk, speed, steer, time: c.time, seed });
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
    // ---- the musher by the start line
    {
      const m = this.musher;
      idlePose(this.pose, c.time, 2, 4.1);
      const hype = a?.kind === "husky" && a.run.phase === "ready";
      this.musherWave += ((hype ? 1 : 0) - this.musherWave) * Math.min(1, c.dt * 3);
      if (this.musherWave > 0.02) {
        // arm up: "wait for it"
        this.pose.shR = 2.6 * this.musherWave;
        this.pose.elbowR = 0.3;
        this.pose.armOutR = 0.25;
      }
      this.figure(c, m.x, this.gy(m.x, m.z), m.z, m.yaw, L.musher);
    }
    // ---- other players' sleds have no local rider to draw (the remote player is the rider); the NPC sleigh driver:
    this.rides.forEach((r, i) => {
      const fx = -Math.sin(r.yaw),
        fz = -Math.cos(r.yaw);
      const dz = -MD.SLEIGH.driverZ;
      reinsPose(this.pose, c.time, 2.2 + i, MD.SLEIGH.driverY);
      this.pose.headYaw = r.v < 0.2 && i === 0 ? Math.sin(c.time * 0.3) * 0.5 + 0.9 : Math.sin(c.time * 0.2) * 0.2;
      this.figure(c, r.x + fx * dz, this.gy(r.x, r.z), r.z + fz * dz, r.yaw, L.herder);
    });
    // ---- the aurora guide
    {
      const al = this.aila;
      if (al.riding) this.rider(c, al.x, al.z, al.yaw, 6, 0, L.aila, 5.5);
      else {
        idlePose(this.pose, c.time, 1, 6.3);
        if (a?.kind === "aurora" && a.phase === "watch") this.pose.headPitch = -0.45; // watching the sky
        this.figure(c, al.x, this.gy(al.x, al.z), al.z, al.yaw, L.aila);
      }
      // riders for other players' cargo sleds
      this.rekiAt.forEach((r, i) => {
        if (i === 0 || r.parked) return;
        const d = MD.REKI.hitch + 1.25;
        this.rider(c, r.x - Math.sin(r.yaw) * d, r.z - Math.cos(r.yaw) * d, r.yaw, r.v, 0, L.aila, 5.5 + i);
      });
    }
    // ---- convoy: the guide and the two tourists
    let nb = 0;
    this.convoy.forEach((cs, n) => {
      const i = cs.li;
      const look = i === 0 ? L.guide : i === 1 ? L.t1 : L.t2;
      const wk = cs.wk;
      // a parked or crawling sled is solid; one at speed is not (it must not shove bystanders about: only the rider's
      // own client knows exactly where it is)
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
          idlePose(this.pose, c.time, i, 2.2 + i);
          if (cs.fire) {
            // holding a stick over the fire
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
    // behind the hatch (the booth floor is a few cm up)
    this.figure(c, d.x + Math.sin(d.yaw) * 0.25, this.gy(d.x, d.z) + 0.06, d.z + Math.cos(d.yaw) * 0.25, d.yaw, this.looks.clerk);
  }

  dispose(): void {
    for (const m of this.sledModels) disposeModel(m);
    this.o.scene.remove(this.group);
  }
}
