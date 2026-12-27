import { boardGeometry } from "../world/signFace";
import { meshSolidToWalkers } from "../world/walkerSolids";
import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import { cueHand } from "../hands/cue";
import type { SimState } from "../sim/types";
import type { Pt, World } from "../types";
import type { KeepClear } from "../world/keepClear";
import { takeSpot } from "../world/takenSpots";
import { setThinSolids } from "../world/thinSolids";
import { touchesSolid } from "../world/standingRoom";
import type { Stand } from "../events/watchers";
import { distToWalkway, WALKWAY_HALF_W, walkways } from "../world/walkways";
import { Actors, type Actor } from "../events/actors";
import { Path } from "../events/path";
import { CROWD_R, type Places } from "../events/places";
import { setLookTweak, type Outfit } from "../npc/look";
import { FEAT, type Look } from "../npc/rig";
import { hash01 } from "../npc/rng";
import { quality } from "../render/quality";
import { registerAction, PRIORITY, aimAt, currentViewYaw } from "../player/actions";
import { audio } from "../audio";
import { wx } from "../weather/state";
import { TIME_SCALE } from "../sim/timeScale";
import { liftClosedReason, UPPER_TOP_M } from "../weather/runtime";
import { fmtTemp } from "../weather/events";
import { toursOf } from "../../../places/levi/content/tours/state";
import { onSeasonChange, season, seasonWallMs, toRealNewYear } from "./index";
import { type BurstLog, FireworksShow, type Launch } from "./fireworks";
import { COUNTER_LEAN_M, COUNTER_REACH_M, interactionSpots, makeSpot, SpotReach, type InteractionSpot, ANY_FACING } from "../world/spots";
import type { Wheels } from "../player/wheels";
import type { LocalHands } from "../hands/local";
import type { Net } from "../net";
import { buildTreeGeometry, TREE_LIGHTS, treeLightLocal } from "./treeGeo";
import { treeLightMaterial } from "./treeLights";
import { villageShells } from "./villageShow";
import { crowdPlaces, crowdSize, midnightShow, realCrowdSize, type ShowSites, showSites, signSpot, signStep, signText, signViewLast } from "./newYear";
import { rocketActionLabel, rocketCount, rocketsAllowed, rocketWheelSlots } from "./rockets";
import { BOOTH_SPARKLERS, boothChoices, buySparklers, sparklersSold } from "./sparklers";
import type { ChoiceWheel } from "../ui/choiceWheel";
import { onScreen } from "./signPlate";
import type { Box } from "../ui/tagSpots";
import { power } from "../world/power";
import { pointAnchor } from "../place/anchors";
import { marketOpen, marketStands } from "./market";
import { marketLoop } from "./marketLoop";
import { MARKET_SOLIDS, marketSolids } from "./marketSolids";
import { type ClerkPlace, clerkPlace, dressClerk, RocketHut } from "./rocketHut";
import { IDLE_WARM_HANDS } from "../npc/anim";
import { ELF_MPS, ELVES, type ElfStep, elfStep } from "./elfWalk";

export interface SeasonDeps {
  scene: THREE.Scene;
  world: World & { keepClear: KeepClear };
  places: Places;
  extras: ((c: unknown) => void)[];
  achieve?: (s: SimState, key: string) => void;
  replan?: () => void;
  villageShow?: (now: number) => boolean;
  wheels: Wheels;
  hands: LocalHands;
  net?: Net;
  choice?: Pick<ChoiceWheel, "open">;
  /** the guests of the room the player is in celebrate; false when nobody is there */
  cheerIndoors?: (seconds: number) => boolean;
}

const C = (h: string) => new THREE.Color(h);
const STAR_LIGHT = C("#fff0b0");
const RED = C("#c8141c"),
  WHITE = C("#f4f2ec"),
  ELF = C("#2f7d3a"),
  BLACK = C("#141414");
const hh = (now: number) => (((now % 1440) + 1440) % 1440) / 60;

export interface SeasonSpots {
  stalls: [number, number, number][];
  trees: [number, number, number][];
  chairs: [number, number, number][];
  stand: [number, number, number];
  elfLoop: Pt[];
}
const EAR_UP = 1.6;
const STALL_FRONT_M = 1.0;
const STALL_HALF_W = 1.6;
const STAND_FRONT_M = 0.9;
const STAND_HALF_W = 1.4;
const STALL_R = 1.7;
const SELLER_M = 1.45;
const ELF_ROOM_M = 0.5;
const SPRUCE_R = 1.3;
const CHAIR_R = 0.6;
const STAND_R = 1.4;
const ROCKET_SEE_M = 600;
const STAND_SERVE_HALF = 1.3;
const SIGN_UP_M = 15;
const SKY_FLASH = 0.65;
const SIGN_W = 512;
const SIGN_H = 256;
const SIGN_TEXT_PX = 490;
const NOBODY: Stand[] = [];
const GREET_MIN = 3;
const GREET_REAL_MIN = 5;
const INDOOR_CHEER_S = 9;
const SIGN_DIGIT_PX = 190;
const SIGN_LINE_PX = 100;

const SLEIGH_CLEAR_M = 6.5;
const SCULPTURE_CLEAR_M = 3;
const ENOUGH_STALLS = 5;
const MARKET_TREES = 6;
const MARKET_TREE_RINGS_M = [24, 27, 21];
const MARKET_TREE_ANGLES = 24;
const MARKET_TREE_APART_M = 13;
/** Room round a tree, so that it never stands against a lamp, a wall or a stall. */
const TREE_ROOM_M = 2.2;

const _free = new THREE.Vector3();
function freeGround(W: World & { keepClear: KeepClear }, x: number, z: number, r: number): boolean {
  _free.set(x, 0, z);
  return !W.collide(_free, r) && !W.isOnRoad(x, z) && !W.keepClear.hit(x, z, r);
}

export function seasonSpots(W: World & { keepClear: KeepClear }, P: Places): SeasonSpots {
  const keep = W.keepClear;
  const free = (x: number, z: number, r: number) => freeGround(W, x, z, r);
  const ways = walkways(W.features);
  const clearOfShow = (x: number, z: number, r: number) =>
    Math.hypot(P.santa[0] - x, P.santa[1] - z) > SLEIGH_CLEAR_M + r && P.sculptures.every((p) => Math.hypot(p[0] - x, p[1] - z) > SCULPTURE_CLEAR_M + r);
  const uncrowded = (x: number, z: number, r: number) =>
    free(x, z, r) &&
    clearOfShow(x, z, r) &&
    (!P.karaoke || Math.hypot(P.karaoke.crowd[0] - x, P.karaoke.crowd[1] - z) > CROWD_R + r) &&
    distToWalkway(ways, x, z) > WALKWAY_HALF_W + r;
  const ring = (
    cx: number,
    cz: number,
    r0: number,
    r1: number,
    n: number,
    rad: number,
    salt: number,
    out: [number, number, number][],
    max: number,
    clearOf: readonly [number, number, number][] = [],
  ) => {
    for (let i = 0; i < n && out.length < max; i++) {
      const a = hash01(i, salt, 7) * Math.PI * 2,
        r = r0 + (r1 - r0) * hash01(i, salt, 8);
      const x = cx + Math.cos(a) * r,
        z = cz + Math.sin(a) * r;
      if (!uncrowded(x, z, rad) || out.some((p) => Math.hypot(p[0] - x, p[1] - z) < rad * 2.6)) continue;
      if (clearOf.some((p) => Math.hypot(p[0] - x, p[1] - z) < SPRUCE_R + rad)) continue;
      out.push([x, z, Math.atan2(cx - x, cz - z) + Math.PI]);
    }
  };
  const stalls: [number, number, number][] = [],
    trees: [number, number, number][] = [],
    chairs: [number, number, number][] = [];
  const [sx, sz] = P.square;
  {
    const mountRef = pointAnchor("season.mountRef");
    const zp: [number, number] = [mountRef.x, mountRef.z];
    let nx = sx - zp[0],
      nz = sz - zp[1];
    const nl = Math.hypot(nx, nz) || 1;
    nx /= nl;
    nz /= nl;
    const dx = -nz,
      dz = nx;
    for (const off of [9, 12, 15]) {
      for (let i = 0; i < 16 && stalls.length < 12; i++) {
        const t = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 3.3;
        const x = sx + dx * t + nx * off,
          z = sz + dz * t + nz * off;
        if (!uncrowded(x, z, STALL_R) || stalls.some((p) => Math.hypot(p[0] - x, p[1] - z) < 3.1)) continue;
        stalls.push([x, z, Math.atan2(-nx, -nz)]);
      }
      if (stalls.length >= ENOUGH_STALLS) break;
    }
  }
  if (stalls.length < 4) ring(sx, sz, 11, 24, 80, 1.8, 1, stalls, 6);
  const sp: [number, number, number][] = [];
  ring(sx, sz, 16, 34, 60, 2, 4, sp, 1);
  const stand: [number, number, number] = sp[0] ? [sp[0][0], sp[0][1], Math.atan2(sx - sp[0][0], sz - sp[0][1])] : [sx + 18, sz, -Math.PI / 2];
  for (const [x, z, yaw] of stalls) keep.counter(x, z, yaw, STALL_FRONT_M, STALL_HALF_W);
  keep.counter(stand[0], stand[1], stand[2], STAND_FRONT_M, STAND_HALF_W);
  for (const d of P.barRoute) ring(d[0], d[1], 3.5, 10, 40, TREE_ROOM_M, 2 + Math.round(d[0]), trees, trees.length + 1);
  const framing: [number, number, number][] = [];
  const taken = [...stalls, stand];
  for (const r of MARKET_TREE_RINGS_M)
    for (let i = 0; i < MARKET_TREE_ANGLES && framing.length < MARKET_TREES; i++) {
      const a = ((i * 7) / MARKET_TREE_ANGLES) * Math.PI * 2;
      const x = sx + Math.cos(a) * r,
        z = sz + Math.sin(a) * r;
      if (!uncrowded(x, z, TREE_ROOM_M)) continue;
      if (taken.some((p) => Math.hypot(p[0] - x, p[1] - z) < STALL_R + TREE_ROOM_M)) continue;
      if (framing.some((p) => Math.hypot(p[0] - x, p[1] - z) < MARKET_TREE_APART_M)) continue;
      framing.push([x, z, Math.atan2(sx - x, sz - z) + Math.PI]);
    }
  trees.unshift(...framing);
  for (const d of P.barRoute) ring(d[0], d[1], 3, 8, 14, 0.9, 40 + Math.round(d[1]), chairs, 24, trees);
  const things = [...stalls.map((p) => [p, STALL_R] as const), ...trees.map((p) => [p, SPRUCE_R] as const), [stand, STAND_R] as const];
  const elfLoop = marketLoop(P.square, (x, z) => {
    _free.set(x, 0, z);
    return (
      !W.collide(_free, ELF_ROOM_M) && !W.isOnRoad(x, z) && clearOfShow(x, z, 0) && things.every(([p, r]) => Math.hypot(p[0] - x, p[1] - z) > r + ELF_ROOM_M)
    );
  });
  return { stalls, trees, chairs, stand, elfLoop };
}

const NEW_YEAR_XMAS = 0.6;

/** New Year leaves out the last trees: they would hide the year's sign (signViewLast). */
export function treesShown(n: number, xmas: number): number {
  if (xmas > NEW_YEAR_XMAS) return n;
  return xmas === NEW_YEAR_XMAS ? Math.ceil(n * 0.6) : 0;
}

export class SeasonWx {
  private fw: FireworksShow;
  private actors = new Actors();
  private show: Launch[] = [];
  private showDay = -1;
  private prevNow = -1;
  private hw = -1;
  private prevWallSec = -1;
  private showMin = -1;
  readonly sites: ShowSites;
  private hemi: THREE.HemisphereLight | null = null;
  private xmasLights: THREE.Object3D | null = null;
  private trees: THREE.InstancedMesh;
  private treeLights: THREE.Points;
  private treeSpots: [number, number, number][] = [];
  private stallBase: THREE.InstancedMesh;
  private stallRoof: THREE.InstancedMesh;
  private stallSpots: [number, number, number][] = [];
  private readonly hut = new RocketHut();
  private clerkAt: ClerkPlace = { x: 0, y: 0, z: 0, yaw: 0 };
  private standYaw = 0;
  private elfPath: Path | null = null;
  private readonly elf: ElfStep = { x: 0, z: 0, yaw: 0, walking: false };
  private solidTrees = -1;
  private solidStalls = false;
  private crowdAt: Stand[] | null = null;
  private readonly solid = (x: number, z: number, r: number): boolean => touchesSolid(this.o.world, x, z, r);
  readonly standPos: [number, number] = [0, 0];
  private chairs: THREE.InstancedMesh;
  private chairSpots: [number, number, number][] = [];
  private sign: THREE.Sprite;
  private signCtx: CanvasRenderingContext2D;
  private signTex: THREE.CanvasTexture;
  private signStep = 0;
  private boards: {
    mesh: THREE.Mesh;
    ctx: CanvasRenderingContext2D;
    tex: THREE.CanvasTexture;
    liftId: string;
    name: string;
    x: number;
    z: number;
    text: string;
  }[] = [];
  private boardT = 0;
  private drift: THREE.Points;
  private driftPos: Float32Array;
  private driftN: number;
  private breath: THREE.Points;
  private breathPos: Float32Array;
  private breathAge: Float32Array;
  private breathT = 0;
  private breathI = 0;
  private toldKey = new Set<string>();
  private wasIndoors = false;
  private sunT = 0;
  private elfNear: { key: string; x: number; z: number } | null = null;
  private time = 0;
  readonly t = { fwMs: 0, fxMs: 0 };

  constructor(private o: SeasonDeps) {
    const W = o.world,
      P = o.places;
    if (o.net) this.relayRockets(o.net);
    this.fw = new FireworksShow((x, z) => W.heightAt(x, z), quality.tier !== "low");
    o.scene.add(this.fw.group, ...this.fw.lights);
    o.extras.push(this.actors.draw as (c: unknown) => void);
    o.wheels.equipExtras.push((s) => rocketWheelSlots(s, () => this.lightRocket(s), o.hands.canCue()));
    o.scene.traverse((x) => {
      if ((x as THREE.HemisphereLight).isHemisphereLight && !this.hemi) this.hemi = x as THREE.HemisphereLight;
    });
    this.xmasLights = o.scene.getObjectByName("christmas-lights") ?? null;
    const top = P.torch.path.at(0),
      base = P.torch.base;
    const up = W.heightAt(top[0], top[1]) > W.heightAt(base[0], base[1]);
    this.sites = showSites([P.square[0], P.square[1]], (along) => {
      const p = P.torch.path.at(P.torch.path.total * (up ? along : 1 - along));
      return [p[0], p[1]];
    });

    const spots = seasonSpots(W, P);
    for (const [x, z] of spots.stalls) takeSpot(x, z, STALL_R);
    for (const [x, z] of spots.trees) takeSpot(x, z, SPRUCE_R);
    for (const [x, z] of spots.chairs) takeSpot(x, z, CHAIR_R);
    takeSpot(spots.stand[0], spots.stand[1], STAND_R);
    this.stallSpots = spots.stalls;
    this.treeSpots = signViewLast(spots.trees, [P.square[0], P.square[1]], signSpot([P.square[0], P.square[1]], this.sites));
    this.chairSpots = spots.chairs;
    this.standPos = [spots.stand[0], spots.stand[1]];
    if (spots.elfLoop.length) this.elfPath = new Path(spots.elfLoop);
    {
      const fx = Math.sin(spots.stand[2]),
        fz = Math.cos(spots.stand[2]);
      this.standSpots.push(
        interactionSpots.add(
          makeSpot({
            kind: "stand",
            ref: "fireworks",
            name: "Fireworks",
            room: "",
            x: spots.stand[0] + fx * STAND_FRONT_M,
            z: spots.stand[1] + fz * STAND_FRONT_M,
            nx: fx,
            nz: fz,
            half: STAND_SERVE_HALF,
            depth: COUNTER_REACH_M,
            back: COUNTER_LEAN_M,
            aim: ANY_FACING,
          }),
        ),
      );
    }
    const [sx, sz] = P.square;

    this.trees = new THREE.InstancedMesh(buildTreeGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), Math.max(1, this.treeSpots.length));
    this.trees.name = "season-trees";
    const lp: number[] = [],
      lc: number[] = [],
      lph: number[] = [],
      lsz: number[] = [];
    const lv = new THREE.Vector3();
    const tm = new THREE.Matrix4();
    const pal = [C("#ffd27a"), C("#ff4a3a"), C("#4ab0ff"), C("#ffffff"), C("#7aff8a")];
    this.treeSpots.forEach(([x, z, yaw], i) => {
      const y = W.heightAt(x, z);
      tm.makeRotationY(yaw).setPosition(x, y, z);
      this.trees.setMatrixAt(i, tm);
      for (let k = 0; k < TREE_LIGHTS; k++) {
        lv.copy(treeLightLocal(k, lv)).applyMatrix4(tm);
        lp.push(lv.x, lv.y, lv.z);
        const star = k === TREE_LIGHTS - 1;
        const c = star ? STAR_LIGHT : pal[(k + i) % (i % 3 === 0 ? 1 : pal.length)];
        lc.push(c.r, c.g, c.b);
        lph.push(hash01(i, k, 3) * 6.28);
        lsz.push(star ? 2.4 : 1);
      }
    });
    this.trees.count = this.treeSpots.length;
    this.trees.visible = false;
    const lg = new THREE.BufferGeometry();
    lg.setAttribute("position", new THREE.Float32BufferAttribute(lp, 3));
    lg.setAttribute("aCol", new THREE.Float32BufferAttribute(lc, 3));
    lg.setAttribute("aPh", new THREE.Float32BufferAttribute(lph, 1));
    lg.setAttribute("aSz", new THREE.Float32BufferAttribute(lsz, 1));
    this.treeLights = new THREE.Points(lg, treeLightMaterial());
    this.treeLights.frustumCulled = false;
    this.treeLights.visible = false;
    this.treeLights.name = "season-tree-lights";

    const counter = mergeGeos([
      new THREE.BoxGeometry(2.6, 2.1, 2.0).translate(0, 1.05, -0.2),
      new THREE.BoxGeometry(2.0, 0.1, 0.5).translate(0, 1.0, 0.95),
      new THREE.BoxGeometry(2.7, 0.22, 2.1).translate(0, 0.11, -0.2),
    ]);
    const roofShape = new THREE.Shape([new THREE.Vector2(-1.65, 0), new THREE.Vector2(1.65, 0), new THREE.Vector2(0, 1.0)]);
    const roof = new THREE.ExtrudeGeometry(roofShape, { depth: 2.7, bevelEnabled: false });
    roof.translate(0, 2.08, -1.55);
    const hatch = new THREE.BoxGeometry(1.8, 0.85, 0.05).translate(0, 1.55, 0.81);
    const eave = new THREE.BoxGeometry(3.2, 0.06, 0.06).translate(0, 2.05, 1.18);
    this.stallBase = new THREE.InstancedMesh(counter, new THREE.MeshLambertMaterial({ color: "#ffffff" }), Math.max(1, this.stallSpots.length));
    this.stallRoof = new THREE.InstancedMesh(
      mergeGeos([roof, hatch, eave]),
      new THREE.MeshLambertMaterial({ vertexColors: true }),
      Math.max(1, this.stallSpots.length),
    );
    {
      const g = this.stallRoof.geometry as THREE.BufferGeometry;
      const n = g.getAttribute("position").count,
        col = new Float32Array(n * 3);
      const nRoof = roof.toNonIndexed().getAttribute("position").count,
        nHatch = hatch.toNonIndexed().getAttribute("position").count;
      for (let i = 0; i < n; i++) {
        const c = i < nRoof ? [0.93, 0.95, 0.98] : i < nRoof + nHatch ? [1.0, 0.75, 0.42] : [1.0, 0.85, 0.5];
        col.set(c, i * 3);
      }
      g.setAttribute("color", new THREE.BufferAttribute(col, 3));
      (this.stallRoof.material as THREE.MeshLambertMaterial).emissive.set("#3a2410");
    }
    const hutC = [C("#6a1e1b"), C("#24402b")];
    this.stallSpots.forEach(([x, z, yaw], i) => {
      tm.makeRotationY(yaw).setPosition(x, W.heightAt(x, z), z);
      this.stallBase.setMatrixAt(i, tm);
      this.stallRoof.setMatrixAt(i, tm);
      this.stallBase.setColorAt(i, hutC[i % 2]);
    });
    this.stallBase.count = this.stallRoof.count = this.stallSpots.length;
    this.stallBase.visible = this.stallRoof.visible = false;

    const sy = W.heightAt(this.standPos[0], this.standPos[1]);
    this.hut.group.position.set(this.standPos[0], sy, this.standPos[1]);
    this.standYaw = Math.atan2(sx - this.standPos[0], sz - this.standPos[1]);
    this.hut.group.rotation.y = this.standYaw;
    this.clerkAt = clerkPlace(this.standPos[0], sy, this.standPos[1], this.standYaw);

    const ch = new THREE.BoxGeometry(0.6, 0.08, 1.3);
    ch.rotateX(-0.45);
    ch.translate(0, 0.45, 0);
    this.chairs = new THREE.InstancedMesh(ch, new THREE.MeshLambertMaterial({ color: "#d8b04a" }), Math.max(1, this.chairSpots.length));
    this.chairSpots.forEach(([x, z, yaw], i) => {
      tm.makeRotationY(yaw).setPosition(x, W.heightAt(x, z), z);
      this.chairs.setMatrixAt(i, tm);
    });
    this.chairs.count = this.chairSpots.length;
    this.chairs.visible = false;

    const cc = document.createElement("canvas");
    cc.width = SIGN_W;
    cc.height = SIGN_H;
    this.signCtx = cc.getContext("2d")!;
    this.signTex = new THREE.CanvasTexture(cc);
    this.sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.signTex, transparent: true, depthWrite: false, fog: false }));
    this.sign.scale.set(20, 10, 1);
    const [signX, signZ] = signSpot([sx, sz], this.sites);
    this.sign.position.set(signX, W.heightAt(sx, sz) + SIGN_UP_M, signZ);
    this.sign.visible = false;
    this.sign.renderOrder = 32;

    const lifts = [...W.features.lifts]
      .map((l) => ({ l, len: l.points.reduce((a, p, j) => (j ? a + Math.hypot(p[0] - l.points[j - 1][0], p[1] - l.points[j - 1][1]) : 0), 0) }))
      .filter((q) => q.l.type !== "magic_carpet" && q.len > 500)
      .sort((a, b) => b.len - a.len)
      .slice(0, 8);
    for (const { l } of lifts) {
      const [ax, az] = l.points[0],
        [bx, bz] = l.points[1] ?? l.points[0];
      const d = Math.hypot(bx - ax, bz - az) || 1;
      const ux = (bx - ax) / d,
        uz = (bz - az) / d;
      let px = ax - ux * 6 - uz * 7,
        pz = az - uz * 6 + ux * 7;
      if (!freeGround(W, px, pz, 1)) (px = ax - ux * 6 + uz * 7), (pz = az - uz * 6 - ux * 7);
      if (!freeGround(W, px, pz, 1)) continue;
      const cv = document.createElement("canvas");
      cv.width = 512;
      cv.height = 320;
      const tex = new THREE.CanvasTexture(cv);
      const g = new THREE.Group();
      const panel = new THREE.Mesh(boardGeometry(2.6, 1.62, 0.14), artMaterial("signs", new THREE.MeshBasicMaterial({ map: tex })));
      panel.position.y = 2.2;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.2, 0.12), new THREE.MeshLambertMaterial({ color: "#3a3d42" }));
      post.position.y = 1.1;
      g.add(post, panel);
      g.position.set(px, W.heightAt(px, pz), pz);
      g.rotation.y = Math.atan2(ax - px, az - pz) + Math.PI;
      g.name = "season-board";
      o.scene.add(g);
      meshSolidToWalkers(g, (x, z) => W.heightAt(x, z));
      this.boards.push({ mesh: panel, ctx: cv.getContext("2d")!, tex, liftId: l.id, name: l.name || "Lift", x: px, z: pz, text: "" });
    }

    this.driftN = quality.tier === "high" ? 2400 : quality.tier === "medium" ? 1400 : 500;
    this.driftPos = new Float32Array(this.driftN * 3);
    const dg = new THREE.BufferGeometry();
    dg.setAttribute("position", new THREE.BufferAttribute(this.driftPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.drift = new THREE.Points(
      dg,
      new THREE.PointsMaterial({ color: "#e8eef8", size: 0.14, transparent: true, opacity: 0.8, depthWrite: false, map: softDot(), fog: false }),
    );
    artMaterial("looseSnow", this.drift.material as THREE.PointsMaterial);
    this.drift.frustumCulled = false;
    this.drift.visible = false;
    for (let i = 0; i < this.driftN; i++) this.driftPos[i * 3 + 1] = -9999;
    this.breathPos = new Float32Array(24 * 3).fill(-9999);
    this.breathAge = new Float32Array(24).fill(9);
    const bg = new THREE.BufferGeometry();
    bg.setAttribute("position", new THREE.BufferAttribute(this.breathPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.breath = new THREE.Points(
      bg,
      new THREE.PointsMaterial({ color: "#dfe8f4", size: 0.35, transparent: true, opacity: 0.35, depthWrite: false, map: softDot() }),
    );
    artMaterial("coldBreath", this.breath.material as THREE.PointsMaterial);
    this.breath.frustumCulled = false;
    this.breath.visible = false;

    o.scene.add(this.trees, this.treeLights, this.stallBase, this.stallRoof, this.hut.group, this.chairs, this.sign, this.drift, this.breath);

    setLookTweak((l, outfit) => this.dress(l, outfit));
    onSeasonChange(() => o.replan?.());

    registerAction({
      id: "season:rockets-buy",
      priority: PRIORITY.door - 10,
      focus: "static",
      label: (s) =>
        !this.nearStand(s)
          ? null
          : this.sellsSparklers()
            ? "Buy fireworks"
            : `Buy fireworks: 3 rockets €${this.rocketPrice()}${rocketCount(s) ? ` (you have ${rocketCount(s)})` : ""}`,
      run: (s) => (this.sellsSparklers() ? this.openBooth(s) : this.buyRockets(s)),
      at: () => this.standSpots[0] ?? null,
    });
    registerAction({
      id: "season:rocket-light",
      priority: PRIORITY.event - 15,
      minor: true,
      ambient: true,
      label: (s) => rocketActionLabel(s, this.o.hands.canCue()),
      run: (s) => this.lightRocket(s),
    });
    registerAction({
      id: "season:elf-gift",
      // a walking NPC is demoted unless looked at; only in reach and faced, so a bench or door keeps E, yet it beats talking to the kid on the tonttu
      priority: PRIORITY.talk + 5,
      focus: "mobile",
      aim: (s) => (this.elfNear ? aimAt(s.player.x, s.player.z, s.player.yaw, this.elfNear.x, this.elfNear.z) : 0),
      label: (s) => (this.elfReach(s) ? "Take a gift from the tonttu" : null),
      run: (s) => this.takeGift(s),
      at: () => (this.elfNear ? { x: this.elfNear.x, z: this.elfNear.z } : null),
    });
    if (import.meta.env.DEV || (typeof location !== "undefined" && location.search.includes("debug"))) Object.assign(window, { __leviSeasonFx: this });
  }

  private dress(l: Look, outfit: Outfit): Look {
    const h = (k: number) => hash01(Math.floor((l.seed ?? 0.5) * 1e6), k, 0x5ea);
    const sea = season();
    const k = wx.kind && wx.kind !== "powder" ? wx.k : 0;
    if (wx.kind === "blizzard" && k > 0.3) l.stoop = Math.max(l.stoop ?? 0, 0.2 + 0.1 * h(1));
    if (wx.kind === "cold" && k > 0.3) {
      l.feat = (l.feat ?? 0) | FEAT.GAITER | FEAT.FUR_TRIM | FEAT.MITTEN;
      l.bulk *= 1.07;
      if (l.hatType === 0 && h(2) < 0.35) l.hatType = 2;
    }
    if (sea.xmas >= 0.6 && l.hatType === 0 && h(3) < 0.2 * sea.xmas) {
      l.hat = RED.clone();
      l.accent = WHITE.clone();
    }
    if (sea.id === "vappu" && outfit !== "ski" && outfit !== "kid" && h(4) < 0.45) {
      l.hat = WHITE.clone();
      l.hatType = 0;
      l.accent = BLACK.clone();
    }
    if ((sea.id === "spring" || sea.id === "vappu" || wx.kind === "bluebird") && h(5) < 0.55) l.feat = (l.feat ?? 0) | FEAT.GOGGLES_UP;
    return l;
  }

  private rocketPrice(): number {
    return season().id === "nye" ? 15 : 25;
  }
  private nearStand(s: SimState): boolean {
    if (s.interior) return false;
    return !!this.standReach.pick(s.player.x, s.player.z, s.player.yaw, currentViewYaw());
  }
  private standSpots: InteractionSpot[] = [];
  private standReach = new SpotReach(() => this.standSpots);
  private elfReach(s: SimState): boolean {
    const e = this.elfNear;
    if (!e || s.interior || this.giftTaken(s, e.key)) return false;
    const d = Math.hypot(e.x - s.player.x, e.z - s.player.z);
    return d < 1.8 && (d < 0.8 || aimAt(s.player.x, s.player.z, s.player.yaw, e.x, e.z) > 0.7);
  }
  private sellsSparklers(): boolean {
    return !!this.o.choice && sparklersSold(season().id);
  }
  private openBooth(s: SimState): void {
    this.o.choice?.open({
      title: "RAKETTI-RASSE",
      line: power.cut > 0.5 ? "Cash only. The till is a shoebox anyway." : "Cash only.",
      wallet: true,
      stay: true,
      choices: boothChoices(s, this.rocketPrice()),
      rebuild: () => boothChoices(s, this.rocketPrice()),
      keep: () => this.nearStand(s),
      onPick: (c) => (c.id === BOOTH_SPARKLERS ? this.buySparklerPack(s) : this.buyRockets(s)),
    });
  }
  private buySparklerPack(s: SimState): void {
    if (!buySparklers(s).ok) return;
    cueHand({ kind: "take", item: "pack", at: this.standSpots[0] ?? null, pocket: true });
    s.events.push({ text: 'Rasse: "Hold the grey end. The other grey end. They light once it is dark."', kind: "good" });
    audio.play("cash", null, { bus: "ui" });
  }
  private buyRockets(s: SimState): void {
    const p = this.rocketPrice();
    if (s.stats.money < p) {
      s.events.push({ text: `Rasse: "€${p}. You have €${Math.floor(s.stats.money)}."`, kind: "bad" });
      return;
    }
    s.stats.money -= p;
    s.seasonRockets = rocketCount(s) + 3;
    const inWin = season().id === "nye";
    cueHand({ kind: "take", item: "rocket", at: this.standSpots[0] ?? null, pocket: true });
    s.events.push({
      text: inWin
        ? `Rasse: "Point the pointy end up. E to light. Not at the hotel."`
        : `Rasse: "Off-season stock, €${p}. If the poliisi asks, these are very loud candles." (E to light)`,
      kind: "good",
    });
    audio.play("cash", null, { bus: "ui" });
  }
  private relayRockets(net: Net): void {
    net.listenQuest("rocket", (id, _nick, op, data) => {
      if (id === net.selfId || op !== "prog" || data.length < 4 || !data.every((v) => Number.isInteger(v))) return;
      const [xc, zc, k, seed, lean] = data as number[];
      const x = xc / 100,
        z = zc / 100;
      if (Math.hypot(x - this.camPos.x, z - this.camPos.z) > ROCKET_SEE_M) return;
      this.fw.launch(
        { t: this.prevNow, x, z, kind: k ? "peony" : "small", size: 0, seed: Math.abs(seed), rocket: true, lean: lean === undefined ? undefined : lean / 100 },
        0,
        this.camPos,
      );
    });
  }
  private lightRocket(s: SimState): void {
    const n = rocketCount(s);
    if (!n || !rocketActionLabel(s, this.o.hands.canCue())) return;
    s.seasonRockets = n - 1;
    cueHand({ kind: "light", item: "rocket" });
    const p = s.player;
    const fx = -Math.sin(p.yaw),
      fz = -Math.cos(p.yaw);
    const x = p.x + fx * 2.5,
      z = p.z + fz * 2.5;
    const cam = this.camPos;
    const big = hash01(Math.floor(this.time * 1000), 1) < 0.5 ? 0 : 1;
    const seed = Math.floor(Math.random() * 9_000_000);
    const lean = Math.atan2(fx, fz);
    this.fw.launch({ t: this.prevNow, x, z, kind: big ? "peony" : "small", size: 0, seed, rocket: true, lean }, 0, cam);
    this.o.net?.sendQuest("prog", "rocket", [Math.round(x * 100), Math.round(z * 100), big, seed, Math.round(lean * 100)]);
    const W = this.o.world,
      v = new THREE.Vector3(x, 0, z);
    const nearHouse = W.collide(v, 8);
    const onPiste = !!W.pisteAt(x, z);
    const crowd = Math.hypot(x - this.o.places.square[0], z - this.o.places.square[1]) < 30;
    const nyeHours = rocketsAllowed(season(), hh(wx.now));
    let line: string;
    if (nearHouse) {
      line = 'Poliisi (megaphone): "Not next to the wooden buildings!"';
      if (!nyeHours && s.stats.money >= 40) {
        s.stats.money -= 40;
        line += " Fine: €40.";
      }
    } else if (onPiste) line = 'Poliisi (from the snowmobile): "Not on the piste! Off the slope."';
    else if (crowd && nyeHours) line = 'Poliisi gives a thumbs-up from the van: "Nice. Goggles next time."';
    else if (nyeHours) line = "Somewhere a dog files a complaint.";
    else {
      line = "Poliisi: \"It's not New Year. Rockets are for 18:00–02:00 on New Year's Eve. That's a €40 'fee'.\"";
      if (s.stats.money >= 40) s.stats.money -= 40;
    }
    s.events.push({ text: `🎆 ${line}`, kind: nearHouse || (!nyeHours && !onPiste) ? "bad" : "good" });
    s.stats.fun += 6;
  }

  private giftTaken(s: SimState, key: string): boolean {
    return (s.seasonGifts ?? []).includes(key);
  }
  private takeGift(s: SimState): void {
    const e = this.elfNear;
    if (!e) return;
    s.seasonGifts = [...(s.seasonGifts ?? []).slice(-20), e.key];
    if (s.stats.intox > 45) {
      s.events.push({ text: 'A lump of coal. "Joulupukki sees the bar tab."', kind: "bad" });
      cueHand({ kind: "take", item: "coal", at: e, pocket: true });
      this.o.achieve?.(s, "coal");
      return;
    }
    const gifts = [
      ["Woollen socks. Itchy. Perfect.", 6, 0],
      ["A joulutorttu, still warm. The jam is lava.", 8, 0],
      ['A €10 note in a tiny envelope: "for glögi".', 5, 10],
      ["A reflector shaped like a reindeer.", 6, 0],
      ["A pipari heart with your name on it. Spelt wrong.", 7, 0],
    ] as const;
    const g = gifts[Math.floor(hash01(e.key.length * 31 + Math.floor(this.time), 2) * gifts.length)];
    s.stats.fun += g[1];
    s.stats.money += g[2];
    cueHand({ kind: "take", item: g[2] ? "eur" : "gift", at: e, pocket: true });
    s.events.push({ text: `🎁 ${g[0]}`, kind: "good" });
    audio.play("jingle", null, { bus: "ui" });
  }

  /** Players and walkers go round what the season puts up. */
  private standSolid(trees: number, stalls: boolean): void {
    if (trees === this.solidTrees && stalls === this.solidStalls) return;
    this.solidTrees = trees;
    this.solidStalls = stalls;
    const hut = [this.standPos[0], this.standPos[1], this.standYaw] as const;
    const solids = marketSolids(hut, stalls ? this.stallSpots : [], this.treeSpots.slice(0, trees), (x, z) => this.o.world.heightAt(x, z));
    setThinSolids(MARKET_SOLIDS, solids.list, solids.heights);
    this.crowdAt = null;
  }

  /** Where the show is heard from: a room's camera is not in the world, so indoors it is the player at the door. */
  private camPos = new THREE.Vector3();

  update(dt: number, s: SimState, camera: THREE.Camera, viewportH: number, paused: boolean): void {
    const t0 = performance.now();
    this.time += dt;
    if (s.interior || s.player.mode === "inside") this.camPos.set(s.player.x, s.player.y + EAR_UP, s.player.z);
    else this.camPos.copy(camera.position);
    const sea = season();
    const now = wx.now;
    const h = hh(now);
    const W = this.o.world;
    const indoors = !!s.interior || s.player.mode === "inside";
    this.actors.begin();

    const xm = sea.xmas;
    if (this.xmasLights) this.xmasLights.visible = !(sea.offSeason || sea.id === "spring" || sea.id === "vappu" || (sea.id === "early" && sea.xmas === 0));
    const nTrees = treesShown(this.treeSpots.length, xm);
    this.trees.count = nTrees;
    this.trees.visible = this.treeLights.visible = nTrees > 0 && !indoors;
    (this.treeLights.geometry as THREE.BufferGeometry).setDrawRange(0, nTrees * TREE_LIGHTS);
    const tlm = this.treeLights.material as THREE.ShaderMaterial;
    tlm.uniforms.uTime.value = this.time;
    tlm.uniforms.uOn.value = 1 - power.cut;
    tlm.uniforms.uCandles.value = sea.christmasEve ? 1 : 0;
    tlm.uniforms.uScale.value = viewportH * 0.9;
    const selling = marketOpen(sea, h);
    this.stallBase.visible = this.stallRoof.visible = marketStands(sea) && !indoors;
    this.standSolid(nTrees, marketStands(sea));
    if (selling && !indoors)
      this.stallSpots.forEach(([x, z, yaw], i) => {
        const a = this.actors.get(`mk:${i}`, "local", "local", (l) => {
          if (i % 2) l.hat = RED.clone();
        });
        const bx = x + Math.sin(yaw) * SELLER_M,
          bz = z + Math.cos(yaw) * SELLER_M;
        this.actors.set(a, bx, W.heightAt(bx, bz), bz, yaw + Math.PI, (Math.floor(this.time / 4) + i) % 3 ? "idle" : "wave");
      });
    this.hut.light(1 - power.cut);
    if (!indoors) {
      const { x, y, z, yaw } = this.clerkAt;
      const clerk = this.actors.get("rocket-clerk", "local", "local", dressClerk);
      clerk.soft = true;
      clerk.variant = IDLE_WARM_HANDS;
      this.actors.set(clerk, x, y, z, yaw, "idle");
    }
    this.elfNear = null;
    if (selling && !indoors && this.elfPath) {
      for (let i = 0; i < ELVES; i++) {
        const key = `elf:${Math.floor(now / 1440)}:${i}`;
        const a = this.actors.get(`elf:${i}`, "kid", "kid", (l) => {
          l.jacket = ELF.clone();
          l.pants = RED.clone();
          l.hat = RED.clone();
          l.hatType = 0;
          l.accent = WHITE.clone();
          l.scale = 0.78;
        });
        const { x, z, yaw, walking } = elfStep(this.elfPath, now / TIME_SCALE, i, this.o.places.square, this.elf);
        this.actors.set(a, x, W.heightAt(x, z), z, yaw, walking ? "walk" : "wave", walking ? ELF_MPS : 0);
        const d = Math.hypot(x - s.player.x, z - s.player.z);
        if (d < 3 && (!this.elfNear || d < Math.hypot(this.elfNear.x - s.player.x, this.elfNear.z - s.player.z))) this.elfNear = { key, x, z };
      }
    }

    const terrace =
      (wx.kind === "bluebird" && wx.k > 0.3 && h > 9.5 && h < 16.5) ||
      ((sea.id === "spring" || sea.id === "vappu") && h > 10 && h < 18.5 && wx.tempC > -8 && !wx.kind);
    this.chairs.visible = terrace && !indoors;
    if (terrace && !indoors)
      this.chairSpots.forEach(([x, z, yaw], i) => {
        if (i % 3 === 2) return;
        const a = this.actors.get(`tr:${i}`, "street", "tourist", (l) => (l.feat = (l.feat ?? 0) | FEAT.GOGGLES_UP));
        this.actors.set(a, x, W.heightAt(x, z) + 0.35, z, yaw, "sit");
      });

    const nye = sea.id === "nye";
    this.updateNewYear(s, nye, now, h, indoors, viewportH, camera, dt, paused);

    if (indoors && !this.wasIndoors && !paused) {
      const ev = wx.ev ? `${wx.ev.kind}:${wx.ev.start}` : "";
      let line = "";
      if (wx.kind === "blizzard" && !this.toldKey.has("in:" + ev))
        (line = "The bar is packed: the whole fell came in out of the blizzard."), this.toldKey.add("in:" + ev);
      else if (wx.kind === "cold" && !this.toldKey.has("in:" + ev)) (line = "Your glasses fog up so hard you order from memory."), this.toldKey.add("in:" + ev);
      else if (sea.id === "vappu" && !this.toldKey.has("in:vappu"))
        (line = "Vappu! White student caps on every head, sima and munkki on every table."), this.toldKey.add("in:vappu");
      if (line) s.events.push({ text: line, kind: "info" });
    }
    this.wasIndoors = indoors;
    const sunny = (wx.kind === "bluebird" && wx.k > 0.5) || ((sea.id === "spring" || sea.id === "vappu") && wx.daylight > 0.6);
    if (sunny && !indoors && h > 10 && h < 16 && !paused) {
      this.sunT += dt;
      const key = "sun:" + Math.floor(now / 1440);
      if (this.sunT > 150 && !this.toldKey.has(key)) {
        this.toldKey.add(key);
        s.events.push({ text: "☀️ A perfect goggle tan. In winter.", kind: "info" });
        s.stats.fun += 4;
      }
    } else if (indoors) this.sunT = 0;

    this.updateWeatherFx(s, dt, camera, indoors);
    this.updateBoards(dt, camera);
    if (wx.kind === "blizzard" && wx.k > 0.2) this.refundTours(s);

    if (this.hemi && this.fw.flash.r + this.fw.flash.g + this.fw.flash.b > 0.01) {
      const dd = Math.hypot(camera.position.x - this.sites.main[0][0], camera.position.z - this.sites.main[0][1]);
      const f = SKY_FLASH / (1 + (dd / 700) ** 2);
      this.hemi.color.r += this.fw.flash.r * f;
      this.hemi.color.g += this.fw.flash.g * f;
      this.hemi.color.b += this.fw.flash.b * f;
      this.hemi.groundColor.r += this.fw.flash.r * f * 0.7;
      this.hemi.groundColor.g += this.fw.flash.g * f * 0.7;
      this.hemi.groundColor.b += this.fw.flash.b * f * 0.7;
    }
    this.actors.end();
    this.t.fxMs += (performance.now() - t0 - this.t.fxMs) * 0.05;
  }

  private updateNewYear(
    s: SimState,
    nye: boolean,
    now: number,
    h: number,
    indoors: boolean,
    viewportH: number,
    camera: THREE.Camera,
    dt: number,
    paused: boolean,
  ): void {
    const t0 = performance.now();
    const k = Math.round(now / 1440);
    const real = nye ? toRealNewYear() : null;
    const toMid = real === null ? k * 1440 - now : real * 60 * TIME_SCALE;
    const P = this.o.places;
    if (nye && !indoors) {
      const n = real === null ? crowdSize(toMid) : realCrowdSize(real);
      const crowd = n > 0 ? (this.crowdAt ??= crowdPlaces([P.square[0], P.square[1]], this.solid)) : NOBODY;
      for (let i = 0; i < n; i++) {
        const a = this.actors.get(`ny:${i}`, i % 5 === 0 ? "kid" : "street", "tourist");
        const { x, z } = crowd[i];
        const look = Math.atan2(-(this.sites.main[1][0] - x), -(this.sites.main[1][1] - z));
        const act =
          toMid <= 0 && toMid > -8
            ? (i + Math.floor(this.time * 2)) % 3
              ? "cheer"
              : "dance"
            : toMid < 0
              ? i % 4
                ? "point"
                : "phone"
              : i % 6 === 0
                ? "phone"
                : "idle";
        this.actors.set(a, x, this.o.world.heightAt(x, z), z, look, act);
      }
    }
    const step = nye ? signStep(toMid, real ?? toMid) : 0;
    if (step !== this.signStep) {
      this.signStep = step;
      const { month, dateKey } = season();
      const text = signText(step, month, Number(dateKey.slice(0, 4)));
      const c = this.signCtx;
      c.clearRect(0, 0, SIGN_W, SIGN_H);
      if (text) {
        const rows = text.split("\n");
        const px = text.length <= 2 ? SIGN_DIGIT_PX : SIGN_LINE_PX;
        c.font = `bold ${px}px sans-serif`;
        const widest = Math.max(...rows.map((row) => c.measureText(row).width));
        const fit = Math.floor(px * Math.min(1, SIGN_TEXT_PX / widest));
        c.font = `bold ${fit}px sans-serif`;
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.lineWidth = 12;
        c.lineJoin = "round";
        c.strokeStyle = "rgba(0,0,0,0.85)";
        c.fillStyle = "#ffe066"; // the comic strip prints white in the air as pale smoke
        rows.forEach((row, i) => {
          const y = SIGN_H / 2 + (i - (rows.length - 1) / 2) * fit * 1.15;
          c.strokeText(row, SIGN_W / 2, y);
          c.fillText(row, SIGN_W / 2, y);
        });
      }
      this.signTex.needsUpdate = true;
    }
    this.sign.visible = step !== 0 && !indoors;
    if (nye && !paused) {
      const midnight = toMid <= 0 && (real === null ? toMid > -GREET_MIN : real > -GREET_REAL_MIN);
      const key = real === null ? `ny:${k}` : "ny:real";
      if (indoors && midnight && !this.toldKey.has(key)) {
        this.toldKey.add(key);
        const company = !!this.o.cheerIndoors?.(INDOOR_CHEER_S);
        s.events.push({
          text: company
            ? "🍾 Everybody counts down: KYMMENEN… YHDEKSÄN… … HYVÄÄ UUTTA VUOTTA! Strangers hug you."
            : "🎆 HYVÄÄ UUTTA VUOTTA! The bangs come through the wall.",
          kind: "good",
        });
        if (company) audio.play("cheer", null, { gain: 2.5 });
        s.stats.fun += 15;
      } else if (!indoors && midnight && !this.toldKey.has(key)) {
        this.toldKey.add(key);
        const d = Math.hypot(s.player.x - P.square[0], s.player.z - P.square[1]);
        s.events.push({
          text: d < 300 ? "🎆 HYVÄÄ UUTTA VUOTTA! Somebody's mitten is on fire again." : "🎆 Midnight! The bangs arrive a few seconds later.",
          kind: "good",
        });
        s.stats.fun += 15;
        if (d < 400)
          audio.play(
            "cheer",
            { x: P.square[0], y: this.o.world.heightAt(P.square[0], P.square[1]) + 2, z: P.square[1] },
            { gain: 2.2, ref: 40, delay: d / 343 },
          );
      }
    }
    const cam = this.camPos;
    if (nye) {
      if (k !== this.showDay) {
        this.showDay = k;
        this.show = midnightShow(k, this.sites);
      }
      // small steps back are the online clock being corrected; a big jump (join, debug) catches up the last 8 s only
      if (this.hw < 0 || now - this.hw > 10 * TIME_SCALE || now < this.hw - 60) this.hw = now - 8 * TIME_SCALE;
      if (now > this.hw) {
        for (const l of this.show) if (l.t > this.hw && l.t <= now) this.fw.launch(l, (now - l.t) / TIME_SCALE, cam);
        this.hw = now;
      }
    }
    this.villageFireworks(now, cam);
    const ws = Math.floor(seasonWallMs() / 1000);
    if (real !== null && ws !== this.prevWallSec && this.prevWallSec > 0) {
      for (let j = this.prevWallSec + 1; j <= ws && j - this.prevWallSec < 10; j++) {
        if (hash01(j, 1, 0x2027) < (real > 0 ? 0.3 : 0.85)) {
          const site = this.sites.main[j % 2];
          this.fw.launch(
            {
              t: now,
              x: site[0] + (hash01(j, 2) - 0.5) * 30,
              z: site[1] + (hash01(j, 3) - 0.5) * 30,
              kind: (["peony", "chrys", "willow", "ring", "palm", "strobe"] as const)[j % 6],
              size: 2,
              seed: j,
            },
            0,
            cam,
          );
        }
      }
    }
    this.prevWallSec = ws;
    this.prevNow = now;
    this.fw.update(paused ? 0 : dt, camera, viewportH, !indoors, this.camPos);
    this.fw.group.visible = !indoors;
    this.t.fwMs += (performance.now() - t0 - this.t.fwMs) * 0.05;
  }

  private villageFireworks(now: number, cam: THREE.Vector3): void {
    const min = Math.floor(now);
    const passed = min - this.showMin;
    this.showMin = min;
    // a jump of the clock starts nothing: only a minute that was lived through
    if (passed < 1 || passed > 2 || !this.o.villageShow?.(now)) return;
    for (const l of villageShells(min, this.sites)) this.fw.launch(l, 0, cam);
  }

  private updateWeatherFx(s: SimState, dt: number, camera: THREE.Camera, indoors: boolean): void {
    const W = this.o.world;
    const bl = wx.kind === "blizzard" ? wx.k : 0;
    this.drift.visible = bl > 0.05 && !indoors;
    if (this.drift.visible) {
      const n = Math.round(this.driftN * bl);
      const cx = camera.position.x,
        cz = camera.position.z;
      const wxv = wx.windMs > 0.1 ? wx.windMs : 1;
      const len = Math.hypot(wx.windMs, 0.0001);
      void len;
      const w = this.windDir();
      const P = this.driftPos;
      const R = 45;
      for (let i = 0; i < n; i++) {
        let x = P[i * 3],
          z = P[i * 3 + 2];
        const sp = wxv * (0.7 + 0.6 * hash01(i, 5));
        x += w[0] * sp * dt;
        z += w[1] * sp * dt;
        let dx = x - cx,
          dz = z - cz;
        if (P[i * 3 + 1] < -9000 || dx * dx + dz * dz > R * R) {
          const a = hash01(i, Math.floor(this.time * 3), 11) * Math.PI * 2,
            r = R * Math.sqrt(hash01(i, Math.floor(this.time * 3), 12));
          x = cx + Math.cos(a) * r;
          z = cz + Math.sin(a) * r;
          dx = x - cx;
          dz = z - cz;
        }
        P[i * 3] = x;
        P[i * 3 + 2] = z;
        if ((i + Math.floor(this.time * 60)) % 4 === 0 || P[i * 3 + 1] < -9000) P[i * 3 + 1] = W.heightAt(x, z) + 0.05 + 1.2 * hash01(i, 6) * hash01(i, 7);
      }
      const g = this.drift.geometry;
      g.setDrawRange(0, n);
      (g.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
    }
    const cold = wx.hereC < -15 && !indoors;
    this.breath.visible = cold;
    if (cold) {
      this.breathT -= dt;
      const p = s.player;
      if (this.breathT <= 0) {
        this.breathT = 2.6;
        const fx = -Math.sin(p.yaw),
          fz = -Math.cos(p.yaw);
        for (let q = 0; q < 6; q++) {
          const i = this.breathI++ % 24;
          this.breathAge[i] = -q * 0.05;
          this.breathPos[i * 3] = p.x + fx * 0.35;
          this.breathPos[i * 3 + 1] = p.y + 1.62;
          this.breathPos[i * 3 + 2] = p.z + fz * 0.35;
        }
        this.breathDir[0] = fx;
        this.breathDir[1] = fz;
      }
      for (let i = 0; i < 24; i++) {
        this.breathAge[i] += dt;
        const a = this.breathAge[i];
        if (a > 2.2) {
          this.breathPos[i * 3 + 1] = -9999;
          continue;
        }
        if (a < 0) continue;
        const sp = 0.9 * Math.exp(-a * 2);
        this.breathPos[i * 3] += this.breathDir[0] * sp * dt + ((i % 3) - 1) * 0.02 * dt;
        this.breathPos[i * 3 + 1] += 0.12 * dt;
        this.breathPos[i * 3 + 2] += this.breathDir[1] * sp * dt;
      }
      const m = this.breath.material as THREE.PointsMaterial;
      m.opacity = 0.18 + 0.25 * Math.min(1, (-wx.hereC - 15) / 15);
      (this.breath.geometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
    }
  }
  private breathDir = [0, 0];
  private windDir(): [number, number] {
    return [wx.windX, wx.windZ];
  }

  private refundTours(s: SimState): void {
    const t = toursOf(s);
    if (!t.booked) return;
    const paid = t.booked.paid;
    s.stats.money += paid;
    t.booked = null;
    s.events.push({ text: `📲 Tour office: "Blizzard. Today's tour is cancelled, your €${paid} is refunded. The dogs say sorry."`, kind: "info" });
  }

  private updateBoards(dt: number, camera: THREE.Camera): void {
    this.boardT -= dt;
    if (this.boardT > 0) return;
    this.boardT = 1;
    const sea = season();
    for (const b of this.boards) {
      if (Math.hypot(b.x - camera.position.x, b.z - camera.position.z) > 160) continue;
      const lift = this.o.world.features.lifts.find((l) => l.id === b.liftId);
      if (!lift) continue;
      const closed = liftClosedReason(lift);
      const top = this.o.world.heightAt(lift.points[lift.points.length - 1][0], lift.points[lift.points.length - 1][1]);
      const status = closed
        ? wx.upperClosed
          ? "CLOSED · blizzard"
          : "CLOSED · early season"
        : wx.closingIn !== null && top > UPPER_TOP_M
          ? `CLOSES IN ${wx.closingIn} MIN`
          : "OPEN";
      const lines = [
        `${b.name}`.toUpperCase().slice(0, 26),
        status,
        `Now ${fmtTemp(wx.tempC)} · wind ${Math.round(wx.windMs)} m/s`,
        `Today: ${wx.today}`,
        `Tomorrow: ${wx.tomorrow}`,
        sea.name,
      ];
      const text = lines.join("|");
      if (text === b.text) continue;
      b.text = text;
      const c = b.ctx;
      c.fillStyle = "#0e1a2c";
      c.fillRect(0, 0, 512, 320);
      c.fillStyle = "#f0c419";
      c.fillRect(0, 0, 512, 54);
      c.fillStyle = "#0e1a2c";
      c.font = "bold 30px sans-serif";
      c.fillText(lines[0], 16, 38);
      c.fillStyle = status === "OPEN" ? "#5fe08a" : status.startsWith("CLOSES") ? "#ffcc33" : "#ff5a4a";
      c.font = "bold 34px sans-serif";
      c.fillText(status, 16, 98);
      c.fillStyle = "#e8eef8";
      c.font = "22px sans-serif";
      wrap(c, lines[2], 16, 132, 480, 26);
      let y = wrap(c, lines[3], 16, 164, 480, 26);
      y = wrap(c, lines[4], 16, y + 30, 480, 26);
      c.fillStyle = "#9fb4d0";
      c.fillText(lines[5], 16, Math.min(306, y + 30));
      b.tex.needsUpdate = true;
    }
  }

  get stats(): { stars: number; trees: number; stalls: number; boards: number; fwMs: number; fxMs: number } {
    return {
      stars: this.fw.active,
      trees: this.trees.count,
      stalls: this.stallSpots.length,
      boards: this.boards.length,
      fwMs: +this.t.fwMs.toFixed(3),
      fxMs: +this.t.fxMs.toFixed(3),
    };
  }
  get bursts(): readonly BurstLog[] {
    return this.fw.log;
  }
  signBox(camera: THREE.Camera, w: number, h: number, out: Box): void {
    onScreen(this.sign, camera, w, h, out);
  }
  get standAt() {
    return this.standPos;
  }
  get elves(): Actor[] {
    return [];
  }
}

function wrap(c: CanvasRenderingContext2D, text: string, x: number, y: number, w: number, lh: number): number {
  const words = text.split(" ");
  let line = "";
  for (const wd of words) {
    const t = line ? line + " " + wd : wd;
    if (c.measureText(t).width > w && line) {
      c.fillText(line, x, y);
      y += lh;
      line = wd;
    } else line = t;
  }
  if (line) c.fillText(line, x, y);
  return y;
}

function softDot(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const g = c.getContext("2d")!;
  const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

function mergeGeos(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [],
    nor: number[] = [];
  for (const g of gs) {
    const q = g.index ? g.toNonIndexed() : g;
    pos.push(...(q.getAttribute("position").array as Float32Array));
    nor.push(...(q.getAttribute("normal").array as Float32Array));
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  return out;
}

export function mountSeasonWx(o: SeasonDeps): SeasonWx {
  return new SeasonWx(o);
}

export type { Launch };
