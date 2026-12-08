/**
 * (season) (wx) Everything you can see / do for the season calendar and the weather events, in one system:
 *
 *   Christmas (advent Dec 1–17, densest Dec 18–26, decorations through the New Year window)
 *     decorated spruces with lights by the bars and round the square, a Christmas market (stalls + vendors),
 *     tonttu elves walking the village handing out gifts (E; the naughty get coal), extra Joulupukki visits
 *     (events/schedule.ts), Santa hats in the crowd.
 *   New Year (Dec 27 – Jan 6): every game midnight is New Year's Eve: a crowd gathers on the square from 23:00, a
 *     countdown sign over the square and in the bars, a fireworks show over the village and the front slope
 *     (season/fireworks.ts), people's own rockets from the streets; a fireworks stand by the square sells rockets
 *     (all year; off-window the poliisi has opinions), E (when nothing else is in reach) lights one.
 *   Spring / bluebird: deckchairs on the terraces, sunglasses. Vappu: white student caps, sima.
 *   Weather: drifting snow along the ground in a blizzard (people hunched), breath clouds at −30 (people bundled),
 *     forecast boards at the lift stations, blizzard refunds for booked tours.
 *
 * Everything is derived from the shared world clock + the real date, so every player in a room sees the same.
 */
import * as THREE from "three";
import { cueHand } from "../hands/cue";
import type { SimState } from "../sim/types";
import type { World } from "../types";
import type { KeepClear } from "../world/keepClear";
import { takeSpot } from "../world/takenSpots";
import { Actors, type Actor } from "../events/actors";
import type { Places } from "../events/places";
import { setLookTweak, type Outfit } from "../npc/look";
import { FEAT, type Look } from "../npc/rig";
import { hash01 } from "../npc/rng";
import { quality } from "../render/quality";
import { registerAction, PRIORITY, aimAt, currentViewYaw } from "../player/actions";
import { audio } from "../audio";
import { wx } from "../weather/state";
import { liftClosedReason, UPPER_TOP_M } from "../weather/runtime";
import { fmtTemp } from "../weather/events";
import { toursOf } from "../tours/state";
import { isRealNewYear, onSeasonChange, season, seasonWallMs } from "./index";
import { FireworksShow, midnightShow, type Launch, type ShowSites } from "./fireworks";
import { SEASON_ENABLED } from "../flags";
import { COUNTER_LEAN_M, COUNTER_REACH_M, interactionSpots, makeSpot, SpotReach, type InteractionSpot, ANY_FACING } from "../world/spots";
import { WEATHER_EVENTS_ENABLED } from "../flags";
import type { Wheels } from "../player/wheels";
import type { LocalHands } from "../hands/local";
import { rocketActionLabel, rocketCount, rocketWheelSlots } from "./rockets";

export interface SeasonDeps {
  scene: THREE.Scene;
  /** with the ground to keep clear (world/keepClear.ts), rental huts included */
  world: World & { keepClear: KeepClear };
  /** events.rules.P (square, torch run, bar route…) */
  places: Places;
  /** NpcSystem.extras: our actors are drawn through the shared character batch */
  extras: ((c: unknown) => void)[];
  /** events.rules.achieve (the "coal" naughty-list achievement) */
  achieve?: (s: SimState, key: string) => void;
  /** drop the cached day plans (the season changes what is scheduled: extra Joulupukki rounds) */
  replan?: () => void;
  wheels: Wheels;
  hands: LocalHands;
}

const C = (h: string) => new THREE.Color(h);
const RED = C("#c8141c"),
  WHITE = C("#f4f2ec"),
  ELF = C("#2f7d3a"),
  BLACK = C("#141414");
const hh = (now: number) => (((now % 1440) + 1440) % 1440) / 60;

/** Where the season's things stand: [x, z, yaw] each; the stalls and the stand face +z (sin yaw, cos yaw). */
export interface SeasonSpots {
  stalls: [number, number, number][];
  trees: [number, number, number][];
  chairs: [number, number, number][];
  stand: [number, number, number];
}
/** Christmas market stall: metres from its centre to the hatch, half the hatch's width (mount.ts stall geometry). */
const STALL_FRONT_M = 1.0;
const STALL_HALF_W = 1.6;
/** Fireworks stand: the same for its front. */
const STAND_FRONT_M = 0.9;
const STAND_HALF_W = 1.4;
/** Ground each decoration stands on (m): a market stall, a decorated spruce, a deckchair, the fireworks stand. */
const STALL_R = 1.7;
const SPRUCE_R = 1.3;
const CHAIR_R = 0.6;
const STAND_R = 1.4;
/** half the width the stand serves from: it is 2.2 m wide */
const STAND_SERVE_HALF = 1.3;

const _free = new THREE.Vector3();
/** Off the roads, out of solids, and clear of doors and counters (load time only). */
function freeGround(W: World & { keepClear: KeepClear }, x: number, z: number, r: number): boolean {
  _free.set(x, 0, z);
  return !W.collide(_free, r) && !W.isOnRoad(x, z) && !W.keepClear.hit(x, z, r);
}

/**
 * Free ground for the market stalls, the decorated spruces, the deckchairs and the fireworks stand: off the
 * roads, out of solids, and out of world.keepClear (doors, the way out of them, counters), which the stalls and
 * the stand then add their own fronts to so the spruces leave those empty too. Deterministic: every player gets
 * the same spots. Needs the rental huts placed (src/player/skiHire.ts adds their counters).
 */
export function seasonSpots(W: World & { keepClear: KeepClear }, P: Places): SeasonSpots {
  const keep = W.keepClear;
  const free = (x: number, z: number, r: number) => freeGround(W, x, z, r);
  const ring = (cx: number, cz: number, r0: number, r1: number, n: number, rad: number, salt: number, out: [number, number, number][], max: number) => {
    for (let i = 0; i < n && out.length < max; i++) {
      const a = hash01(i, salt, 7) * Math.PI * 2,
        r = r0 + (r1 - r0) * hash01(i, salt, 8);
      const x = cx + Math.cos(a) * r,
        z = cz + Math.sin(a) * r;
      if (!free(x, z, rad) || out.some((p) => Math.hypot(p[0] - x, p[1] - z) < rad * 2.6)) continue;
      out.push([x, z, Math.atan2(cx - x, cz - z) + Math.PI]);
    }
  };
  const stalls: [number, number, number][] = [],
    trees: [number, number, number][] = [],
    chairs: [number, number, number][] = [];
  const [sx, sz] = P.square;
  // (looks) Christmas market (audit A5): a row of 8-12 wooden huts on the square in front of Zero Point (the square is
  // anchored there, props.ts placeSquare), fronts towards the tree; the old ring is the fallback
  {
    const zp: [number, number] = [-1381, -1652]; // Zero Point (OSM 385245599) centre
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
        if (!free(x, z, 1.7) || stalls.some((p) => Math.hypot(p[0] - x, p[1] - z) < 3.1)) continue;
        stalls.push([x, z, Math.atan2(-nx, -nz)]);
      }
      if (stalls.length >= 8) break;
    }
  }
  if (stalls.length < 4) ring(sx, sz, 11, 24, 80, 1.8, 1, stalls, 6);
  const sp: [number, number, number][] = [];
  ring(sx, sz, 16, 34, 60, 2, 4, sp, 1);
  const stand: [number, number, number] = sp[0] ? [sp[0][0], sp[0][1], Math.atan2(sx - sp[0][0], sz - sp[0][1])] : [sx + 18, sz, -Math.PI / 2];
  // the stalls' and the stand's customers stand in front of them
  for (const [x, z, yaw] of stalls) keep.counter(x, z, yaw, STALL_FRONT_M, STALL_HALF_W);
  keep.counter(stand[0], stand[1], stand[2], STAND_FRONT_M, STAND_HALF_W);
  for (const d of P.barRoute) ring(d[0], d[1], 3.5, 7, 12, 1.3, 2 + Math.round(d[0]), trees, 18);
  ring(sx, sz, 8, 30, 60, 1.3, 3, trees, 26);
  for (const d of P.barRoute) ring(d[0], d[1], 3, 8, 14, 0.9, 40 + Math.round(d[1]), chairs, 24);
  return { stalls, trees, chairs, stand };
}

export class SeasonWx {
  private fw: FireworksShow;
  private actors = new Actors();
  private show: Launch[] = [];
  private showDay = -1;
  private prevNow = -1;
  /** world minute up to which the show's launches have been fired */
  private hw = -1;
  private prevWallSec = -1;
  private sites: ShowSites;
  private hemi: THREE.HemisphereLight | null = null;
  private xmasLights: THREE.Object3D | null = null;
  // decorations
  private trees: THREE.InstancedMesh;
  private treeLights: THREE.Points;
  private treeSpots: [number, number, number][] = [];
  private stallBase: THREE.InstancedMesh;
  private stallRoof: THREE.InstancedMesh;
  private stallSpots: [number, number, number][] = [];
  private stand: THREE.Group;
  readonly standPos: [number, number] = [0, 0];
  private chairs: THREE.InstancedMesh;
  private chairSpots: [number, number, number][] = [];
  private sign: THREE.Sprite;
  private signCtx: CanvasRenderingContext2D;
  private signTex: THREE.CanvasTexture;
  private signText = "";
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
  // weather fx
  private drift: THREE.Points;
  private driftPos: Float32Array;
  private driftN: number;
  private breath: THREE.Points;
  private breathPos: Float32Array;
  private breathAge: Float32Array;
  private breathT = 0;
  private breathI = 0;
  // once-flags
  private toldKey = new Set<string>();
  private wasIndoors = false;
  private sunT = 0;
  private elfNear: { key: string; x: number; z: number } | null = null;
  private time = 0;
  readonly t = { fwMs: 0, fxMs: 0 };

  constructor(private o: SeasonDeps) {
    const W = o.world,
      P = o.places;
    this.fw = new FireworksShow((x, z) => W.heightAt(x, z), quality.tier !== "low");
    o.scene.add(this.fw.group);
    o.extras.push(this.actors.draw as (c: unknown) => void);
    o.wheels.equipExtras.push((s) => rocketWheelSlots(s, () => this.lightRocket(s), o.hands.canCue()));
    o.scene.traverse((x) => {
      if ((x as THREE.HemisphereLight).isHemisphereLight && !this.hemi) this.hemi = x as THREE.HemisphereLight;
    });
    this.xmasLights = o.scene.getObjectByName("christmas-lights") ?? null;
    // launch sites: the field at the bottom of the front slope + half-way up it; people's rockets round the village
    const mid = P.torch.path.at(P.torch.path.total * 0.55);
    const top = P.torch.path.at(0),
      base = P.torch.base;
    const up = W.heightAt(top[0], top[1]) > W.heightAt(base[0], base[1]);
    const slope = up ? mid : P.torch.path.at(P.torch.path.total * 0.45);
    this.sites = {
      main: [
        [base[0], base[1]],
        [slope[0], slope[1]],
      ],
      village: [P.square[0], P.square[1], 320],
    };

    // ---- places for decorations (free ground, off the roads, clear of doors and counters)
    const spots = seasonSpots(W, P);
    // what is placed after the decorations (the mölkky pitch) keeps off them
    for (const [x, z] of spots.stalls) takeSpot(x, z, STALL_R);
    for (const [x, z] of spots.trees) takeSpot(x, z, SPRUCE_R);
    for (const [x, z] of spots.chairs) takeSpot(x, z, CHAIR_R);
    takeSpot(spots.stand[0], spots.stand[1], STAND_R);
    this.stallSpots = spots.stalls;
    this.treeSpots = spots.trees;
    this.chairSpots = spots.chairs;
    this.standPos = [spots.stand[0], spots.stand[1]];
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

    // ---- decorated spruces: three stacked cones, lights as twinkling points
    const tg = new THREE.ConeGeometry(1.5, 2.6, 8);
    tg.translate(0, 1.3, 0);
    const parts = [
      tg.clone().scale(1, 1, 1).translate(0, 0.4, 0),
      tg.clone().scale(0.78, 0.8, 0.78).translate(0, 1.9, 0),
      tg.clone().scale(0.52, 0.65, 0.52).translate(0, 3.1, 0),
    ];
    const treeG = mergeGeos(parts);
    this.trees = new THREE.InstancedMesh(treeG, new THREE.MeshLambertMaterial({ color: "#1f4a2e" }), Math.max(1, this.treeSpots.length));
    this.trees.name = "season-trees";
    const lp: number[] = [],
      lc: number[] = [],
      lph: number[] = [];
    const tm = new THREE.Matrix4();
    const pal = [C("#ffd27a"), C("#ff4a3a"), C("#4ab0ff"), C("#ffffff"), C("#7aff8a")];
    this.treeSpots.forEach(([x, z, yaw], i) => {
      const y = W.heightAt(x, z);
      tm.makeRotationY(yaw).setPosition(x, y, z);
      this.trees.setMatrixAt(i, tm);
      for (let k = 0; k < 46; k++) {
        const t = k / 46,
          hgt = 0.6 + t * 3.9,
          r = 1.45 * (1 - t * 0.88),
          a = k * 2.3 + i;
        lp.push(x + Math.cos(a) * r, y + hgt, z + Math.sin(a) * r);
        const c = pal[(k + i) % (i % 3 === 0 ? 1 : pal.length)];
        lc.push(c.r, c.g, c.b);
        lph.push(hash01(i, k, 3) * 6.28);
      }
    });
    this.trees.count = this.treeSpots.length;
    this.trees.visible = false;
    const lg = new THREE.BufferGeometry();
    lg.setAttribute("position", new THREE.Float32BufferAttribute(lp, 3));
    lg.setAttribute("aCol", new THREE.Float32BufferAttribute(lc, 3));
    lg.setAttribute("aPh", new THREE.Float32BufferAttribute(lph, 1));
    this.treeLights = new THREE.Points(
      lg,
      new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uScale: { value: 400 }, uOn: { value: 1 } },
        vertexShader: `attribute vec3 aCol; attribute float aPh; uniform float uTime, uScale, uOn; varying vec3 vC;
        void main() { float tw = 0.65 + 0.35 * sin(uTime * 2.1 + aPh * 3.0); vC = aCol * tw * 2.4 * uOn;
          vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(uScale * 0.16 / max(-mv.z, 1.0), 1.0, 14.0); }`,
        fragmentShader: `varying vec3 vC; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vC * exp(-d * d * 3.5), 1.0); }`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.treeLights.frustumCulled = false;
    this.treeLights.visible = false;
    this.treeLights.name = "season-tree-lights";

    // ---- market huts (looks): dark-red / dark-green board huts with a serving hatch, snowy gable roof, lit eaves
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

    // ---- the fireworks stand (all year): a red hut with a sign
    this.stand = new THREE.Group();
    const hut = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.2, 1.8), new THREE.MeshLambertMaterial({ color: "#8a1c1c" }));
    hut.position.y = 1.1;
    const sc = document.createElement("canvas");
    sc.width = 256;
    sc.height = 64;
    const sx2 = sc.getContext("2d")!;
    sx2.fillStyle = "#ffd23a";
    sx2.fillRect(0, 0, 256, 64);
    sx2.fillStyle = "#8a1c1c";
    sx2.font = "bold 30px sans-serif";
    sx2.textAlign = "center";
    sx2.fillText("RAKETTI-RASSE", 128, 42);
    const signM = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.55), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc) }));
    signM.position.set(0, 2.5, 0.92);
    this.stand.add(hut, signM);
    const sy = W.heightAt(this.standPos[0], this.standPos[1]);
    this.stand.position.set(this.standPos[0], sy, this.standPos[1]);
    this.stand.rotation.y = Math.atan2(sx - this.standPos[0], sz - this.standPos[1]);
    this.stand.visible = SEASON_ENABLED;

    // ---- deckchairs (spring / bluebird terraces)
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

    // ---- countdown sign over the square
    const cc = document.createElement("canvas");
    cc.width = 512;
    cc.height = 160;
    this.signCtx = cc.getContext("2d")!;
    this.signTex = new THREE.CanvasTexture(cc);
    this.sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.signTex, transparent: true, depthWrite: false, fog: false }));
    this.sign.scale.set(12, 3.75, 1);
    this.sign.position.set(sx, W.heightAt(sx, sz) + 26, sz); // above the square's big tree
    this.sign.visible = false;
    this.sign.renderOrder = 32;

    // ---- forecast boards at the bigger lift stations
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
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.62), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
      panel.position.y = 2.2;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.2, 0.12), new THREE.MeshLambertMaterial({ color: "#3a3d42" }));
      post.position.y = 1.1;
      g.add(post, panel);
      g.position.set(px, W.heightAt(px, pz), pz);
      g.rotation.y = Math.atan2(ax - px, az - pz) + Math.PI;
      g.name = "season-board";
      o.scene.add(g);
      this.boards.push({ mesh: panel, ctx: cv.getContext("2d")!, tex, liftId: l.id, name: l.name || "Lift", x: px, z: pz, text: "" });
    }

    // ---- drifting snow (blizzard): streaks skating along the ground round the camera
    this.driftN = quality.tier === "high" ? 2400 : quality.tier === "medium" ? 1400 : 500;
    this.driftPos = new Float32Array(this.driftN * 3);
    const dg = new THREE.BufferGeometry();
    dg.setAttribute("position", new THREE.BufferAttribute(this.driftPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.drift = new THREE.Points(
      dg,
      new THREE.PointsMaterial({ color: "#e8eef8", size: 0.14, transparent: true, opacity: 0.8, depthWrite: false, map: softDot(), fog: false }),
    );
    this.drift.frustumCulled = false;
    this.drift.visible = false;
    for (let i = 0; i < this.driftN; i++) this.driftPos[i * 3 + 1] = -9999;
    // ---- breath clouds (cold snap)
    this.breathPos = new Float32Array(24 * 3).fill(-9999);
    this.breathAge = new Float32Array(24).fill(9);
    const bg = new THREE.BufferGeometry();
    bg.setAttribute("position", new THREE.BufferAttribute(this.breathPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.breath = new THREE.Points(
      bg,
      new THREE.PointsMaterial({ color: "#dfe8f4", size: 0.35, transparent: true, opacity: 0.35, depthWrite: false, map: softDot() }),
    );
    this.breath.frustumCulled = false;
    this.breath.visible = false;

    o.scene.add(this.trees, this.treeLights, this.stallBase, this.stallRoof, this.stand, this.chairs, this.sign, this.drift, this.breath);

    // ---- outfits for the weather / season (new spawns)
    setLookTweak((l, outfit) => this.dress(l, outfit));
    onSeasonChange(() => o.replan?.());

    // ---- actions
    registerAction({
      id: "season:rockets-buy",
      priority: PRIORITY.door - 10,
      focus: "static",
      label: (s) =>
        SEASON_ENABLED && this.nearStand(s) ? `Buy fireworks: 3 rockets €${this.rocketPrice()}${rocketCount(s) ? ` (you have ${rocketCount(s)})` : ""}` : null,
      run: (s) => this.buyRockets(s),
      at: () => this.standSpots[0] ?? null,
    });
    registerAction({
      id: "season:rocket-light",
      priority: PRIORITY.event - 15, // minor: E only when no real target wants it; above the happenings' sparkler (also minor)
      minor: true,
      ambient: true,
      label: (s) => rocketActionLabel(s, this.o.hands.canCue()),
      run: (s) => this.lightRocket(s),
    });
    registerAction({
      id: "season:elf-gift",
      // a walking NPC (demoted unless looked at), only offered right at the tonttu (≤ 1.8 m) while facing it, so a
      // bench / door / person you are actually at keeps E; beats the generic "talk to the kid" on the tonttu itself
      priority: PRIORITY.talk + 5,
      focus: "mobile",
      aim: (s) => (this.elfNear ? aimAt(s.player.x, s.player.z, s.player.yaw, this.elfNear.x, this.elfNear.z) : 0),
      label: (s) => (this.elfReach(s) ? "Take a gift from the tonttu" : null),
      run: (s) => this.takeGift(s),
      at: () => (this.elfNear ? { x: this.elfNear.x, z: this.elfNear.z } : null),
    });
    if (import.meta.env.DEV || (typeof location !== "undefined" && location.search.includes("debug"))) Object.assign(window, { __leviSeasonFx: this });
  }

  // ------------------------------------------------------------------ outfits
  private dress(l: Look, outfit: Outfit): Look {
    const h = (k: number) => hash01(Math.floor((l.seed ?? 0.5) * 1e6), k, 0x5ea);
    const sea = season();
    const k = wx.kind && wx.kind !== "powder" ? wx.k : 0;
    if (wx.kind === "blizzard" && k > 0.3) l.stoop = Math.max(l.stoop ?? 0, 0.2 + 0.1 * h(1)); // hunched into the wind
    if (wx.kind === "cold" && k > 0.3) {
      l.feat = (l.feat ?? 0) | FEAT.GAITER | FEAT.FUR_TRIM | FEAT.MITTEN;
      l.bulk *= 1.07;
      if (l.hatType === 0 && h(2) < 0.35) l.hatType = 2; // fur hats come out
    }
    if (!SEASON_ENABLED) return l;
    if (sea.xmas >= 0.6 && l.hatType === 0 && h(3) < 0.2 * sea.xmas) {
      l.hat = RED.clone();
      l.accent = WHITE.clone(); // the pom-pom / trim
    }
    if (sea.id === "vappu" && outfit !== "ski" && outfit !== "kid" && h(4) < 0.45) {
      l.hat = WHITE.clone();
      l.hatType = 0;
      l.accent = BLACK.clone();
    }
    if ((sea.id === "spring" || sea.id === "vappu" || wx.kind === "bluebird") && h(5) < 0.55) l.feat = (l.feat ?? 0) | FEAT.GOGGLES_UP; // shades on the forehead
    return l;
  }

  // ------------------------------------------------------------------ fireworks stand / rockets
  private rocketPrice(): number {
    return season().id === "nye" ? 15 : 25;
  }
  /** in front of the stand's counter */
  private nearStand(s: SimState): boolean {
    if (s.interior) return false;
    return !!this.standReach.pick(s.player.x, s.player.z, s.player.yaw, currentViewYaw());
  }
  private standSpots: InteractionSpot[] = [];
  private standReach = new SpotReach(() => this.standSpots);
  /** right at a tonttu (≤ 1.8 m) and facing it, gift not yet taken today */
  private elfReach(s: SimState): boolean {
    const e = this.elfNear;
    if (!e || s.interior || this.giftTaken(s, e.key)) return false;
    const d = Math.hypot(e.x - s.player.x, e.z - s.player.z);
    return d < 1.8 && (d < 0.8 || aimAt(s.player.x, s.player.z, s.player.yaw, e.x, e.z) > 0.7);
  }
  private buyRockets(s: SimState): void {
    const p = this.rocketPrice();
    if (s.stats.money < p) {
      s.events.push({ text: `Rasse: "€${p}. You have €${Math.round(s.stats.money)}. Sparklers are free if you just look at them."`, kind: "bad" });
      return;
    }
    s.stats.money -= p;
    s.seasonRockets = rocketCount(s) + 3;
    const inWin = season().id === "nye";
    cueHand({ kind: "take", item: "rocket", at: this.standSpots[0] ?? null, pocket: true });
    s.events.push({
      text: inWin
        ? `Rasse hands over three rockets. "Point the pointy end up. E to light, away from things. Not at the hotel."`
        : `Rasse looks both ways. "Off-season stock, €${p}. If the poliisi asks, these are very loud candles." (E to light)`,
      kind: "good",
    });
    audio.play("cash", null, { bus: "ui" });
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
    this.fw.launch(
      {
        t: this.prevNow,
        x,
        z,
        kind: hash01(Math.floor(this.time * 1000), 1) < 0.5 ? "small" : "peony",
        size: 0,
        seed: Math.floor(Math.random() * 1e9),
        rocket: true,
      },
      0,
      cam,
    );
    // the poliisi's opinion depends on where you are
    const W = this.o.world,
      v = new THREE.Vector3(x, 0, z);
    const nearHouse = W.collide(v, 8);
    const onPiste = !!W.pisteAt(x, z);
    const crowd = Math.hypot(x - this.o.places.square[0], z - this.o.places.square[1]) < 30;
    const inWin = season().id === "nye";
    const h = hh(wx.now);
    const nyeHours = inWin && (h >= 18 || h < 2);
    let line: string;
    if (nearHouse) {
      line = 'Poliisi (megaphone): "Not next to the wooden buildings! Everything here is made of pine and optimism."';
      if (!nyeHours && s.stats.money >= 40) {
        s.stats.money -= 40;
        line += " Fine: €40.";
      }
    } else if (onPiste) line = 'Poliisi (from the snowmobile): "Not on the piste, there are people skiing under that. Off the slope, please."';
    else if (crowd && nyeHours) line = 'Poliisi gives a thumbs-up from the van: "Nice. Goggles next time. And hold it further from your face."';
    else if (nyeHours) line = "The rocket whistles up into the polar night. Somewhere a dog files a complaint.";
    else {
      line = "Poliisi: \"It's not New Year. Rockets are for 18:00–02:00 on New Year's Eve. That's a €40 'fee'.\"";
      if (s.stats.money >= 40) s.stats.money -= 40;
    }
    s.events.push({ text: `🎆 ${line}`, kind: nearHouse || (!nyeHours && !onPiste) ? "bad" : "good" });
    s.stats.fun += 6;
  }

  // ------------------------------------------------------------------ elves
  private giftTaken(s: SimState, key: string): boolean {
    return (s.seasonGifts ?? []).includes(key);
  }
  private takeGift(s: SimState): void {
    const e = this.elfNear;
    if (!e) return;
    s.seasonGifts = [...(s.seasonGifts ?? []).slice(-20), e.key];
    if (s.stats.intox > 45) {
      s.events.push({ text: 'The tonttu checks a list, then your breath, then hands you a lump of coal. "Joulupukki sees the bar tab."', kind: "bad" });
      cueHand({ kind: "take", item: "coal", at: e, pocket: true });
      this.o.achieve?.(s, "coal");
      return;
    }
    const gifts = [
      ["Woollen socks, knitted by somebody's mummo. Itchy. Perfect.", 6, 0],
      ["A joulutorttu, still warm. The jam is lava. Worth it.", 8, 0],
      ['A €10 note in a tiny envelope: "for glögi".', 5, 10],
      ["A reflector shaped like a reindeer. Finnish law approves.", 6, 0],
      ["A pipari heart with your name on it. Spelt wrong.", 7, 0],
    ] as const;
    const g = gifts[Math.floor(hash01(e.key.length * 31 + Math.floor(this.time), 2) * gifts.length)];
    s.stats.fun += g[1];
    s.stats.money += g[2];
    cueHand({ kind: "take", item: g[2] ? "eur" : "gift", at: e, pocket: true });
    s.events.push({ text: `🎁 ${g[0]}`, kind: "good" });
    audio.play("jingle", null, { bus: "ui" });
  }

  private camPos = new THREE.Vector3();

  // ------------------------------------------------------------------ per frame
  update(dt: number, s: SimState, camera: THREE.Camera, viewportH: number, paused: boolean): void {
    const t0 = performance.now();
    this.time += dt;
    this.camPos.copy(camera.position);
    const sea = season();
    const now = wx.now;
    const h = hh(now);
    const W = this.o.world;
    const indoors = !!s.interior || s.player.mode === "inside";
    this.actors.begin();

    // ---- decorations
    const xm = SEASON_ENABLED ? sea.xmas : 0;
    if (this.xmasLights) this.xmasLights.visible = !(SEASON_ENABLED && (sea.id === "spring" || sea.id === "vappu" || (sea.id === "early" && sea.xmas === 0)));
    const nTrees = xm >= 1 ? this.treeSpots.length : xm >= 0.6 ? Math.ceil(this.treeSpots.length * 0.6) : 0;
    this.trees.count = nTrees;
    this.trees.visible = this.treeLights.visible = nTrees > 0 && !indoors;
    (this.treeLights.geometry as THREE.BufferGeometry).setDrawRange(0, nTrees * 46);
    const tlm = this.treeLights.material as THREE.ShaderMaterial;
    tlm.uniforms.uTime.value = this.time;
    tlm.uniforms.uScale.value = viewportH * 0.9;
    const market = xm >= 0.75 && h >= 10 && h < 21;
    this.stallBase.visible = this.stallRoof.visible = xm >= 0.75 && !indoors;
    if (market && !indoors)
      this.stallSpots.forEach(([x, z, yaw], i) => {
        const a = this.actors.get(`mk:${i}`, "local", "local", (l) => {
          if (i % 2) l.hat = RED.clone();
        });
        const bx = x + Math.sin(yaw) * 1.1,
          bz = z + Math.cos(yaw) * 1.1;
        this.actors.set(a, bx, W.heightAt(bx, bz), bz, yaw + Math.PI, (Math.floor(this.time / 4) + i) % 3 ? "idle" : "wave");
      });
    // elves: four tonttu walking loops round the square / along the bar street, handing out gifts
    this.elfNear = null;
    if (xm >= 0.75 && h >= 10 && h < 21 && !indoors) {
      const P = this.o.places;
      for (let i = 0; i < 4; i++) {
        const key = `elf:${Math.floor(now / 1440)}:${i}`;
        const a = this.actors.get(`elf:${i}`, "kid", "kid", (l) => {
          l.jacket = ELF.clone();
          l.pants = RED.clone();
          l.hat = RED.clone();
          l.hatType = 0;
          l.accent = WHITE.clone();
          l.scale = 0.78;
        });
        // deterministic route on the world clock: round the square, wide loop
        const ph = (now / 60) * 0.35 + i * 1.57;
        const R = 14 + 6 * Math.sin(ph * 0.5 + i);
        const x = P.square[0] + Math.cos(ph) * R,
          z = P.square[1] + Math.sin(ph) * R;
        const walking = Math.sin(now * 0.05 + i * 2) > -0.4;
        this.actors.set(a, x, W.heightAt(x, z), z, -ph + (walking ? 0 : Math.PI / 2), walking ? "walk" : "wave", walking ? 1.1 : 0);
        const d = Math.hypot(x - s.player.x, z - s.player.z);
        if (d < 3 && (!this.elfNear || d < Math.hypot(this.elfNear.x - s.player.x, this.elfNear.z - s.player.z))) this.elfNear = { key, x, z };
      }
    }

    // ---- spring / bluebird terraces
    const terrace =
      (wx.kind === "bluebird" && wx.k > 0.3 && h > 9.5 && h < 16.5) ||
      (SEASON_ENABLED && (sea.id === "spring" || sea.id === "vappu") && h > 10 && h < 18.5 && wx.tempC > -8 && !wx.kind);
    this.chairs.visible = terrace && !indoors;
    if (terrace && !indoors)
      this.chairSpots.forEach(([x, z, yaw], i) => {
        if (i % 3 === 2) return;
        const a = this.actors.get(`tr:${i}`, "street", "tourist", (l) => (l.feat = (l.feat ?? 0) | FEAT.GOGGLES_UP));
        this.actors.set(a, x, W.heightAt(x, z) + 0.35, z, yaw, "sit");
      });

    // ---- New Year: crowd, sign, bar countdown, the show
    const nye = SEASON_ENABLED && sea.id === "nye";
    this.updateNewYear(s, nye, now, h, indoors, viewportH, camera, dt, paused);

    // ---- walking into a bar: what the weather / season does to it (one line, once per event / period)
    if (indoors && !this.wasIndoors && !paused) {
      const ev = wx.ev ? `${wx.ev.kind}:${wx.ev.start}` : "";
      let line = "";
      if (wx.kind === "blizzard" && !this.toldKey.has("in:" + ev))
        (line = "The bar is packed: the whole fell came in out of the blizzard. Ski boots steaming on every radiator."), this.toldKey.add("in:" + ev);
      else if (wx.kind === "cold" && !this.toldKey.has("in:" + ev))
        (line = "−30 outside: everyone is ordering glögi and hot chocolate. Your glasses fog up so hard you order from memory."), this.toldKey.add("in:" + ev);
      else if (SEASON_ENABLED && sea.id === "vappu" && !this.toldKey.has("in:vappu"))
        (line = "Vappu! White student caps on every head, sima and munkki on every table, streamers in the ceiling fan."), this.toldKey.add("in:vappu");
      if (line) s.events.push({ text: line, kind: "info" });
    }
    this.wasIndoors = indoors;
    // bluebird / spring sun: the goggle tan
    const sunny = (wx.kind === "bluebird" && wx.k > 0.5) || (SEASON_ENABLED && (sea.id === "spring" || sea.id === "vappu") && wx.daylight > 0.6);
    if (sunny && !indoors && h > 10 && h < 16 && !paused) {
      this.sunT += dt;
      const key = "sun:" + Math.floor(now / 1440);
      if (this.sunT > 150 && !this.toldKey.has(key)) {
        this.toldKey.add(key);
        s.events.push({ text: "☀️ Your face is now two-tone: a perfect goggle tan. In Lapland. In winter. Your mother will not believe it.", kind: "info" });
        s.stats.fun += 4;
      }
    } else if (indoors) this.sunT = 0;

    // ---- weather fx
    this.updateWeatherFx(s, dt, camera, indoors);
    this.updateBoards(dt, camera);
    if (WEATHER_EVENTS_ENABLED && wx.kind === "blizzard" && wx.k > 0.2) this.refundTours(s);

    // the burst light on the snow everywhere (after the sky has set its colours this frame)
    if (this.hemi && this.fw.flash.r + this.fw.flash.g + this.fw.flash.b > 0.01) {
      // fades with distance from the show (a burst 3 km away doesn't light your snow)
      const dd = Math.hypot(camera.position.x - this.sites.main[0][0], camera.position.z - this.sites.main[0][1]);
      const f = 1.3 / (1 + (dd / 700) ** 2);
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
    const k = Math.round(now / 1440); // the nearest midnight
    const toMid = k * 1440 - now; // minutes (= real seconds) to that midnight (negative after it)
    const P = this.o.places;
    // the crowd: from 23:00 people drift onto the square, cheer at midnight, thin out by 00:45
    if (nye && toMid < 60 && toMid > -45 && !indoors) {
      const n = Math.round(30 * Math.min(1, (60 - toMid) / 45) * Math.min(1, (45 + toMid) / 20));
      for (let i = 0; i < n; i++) {
        const a = this.actors.get(`ny:${i}`, i % 5 === 0 ? "kid" : "street", "tourist");
        const ang = hash01(i, 1, 9) * Math.PI * 2,
          r = 4 + 12 * Math.sqrt(hash01(i, 2, 9));
        const x = P.square[0] + Math.cos(ang) * r,
          z = P.square[1] + Math.sin(ang) * r;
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
    // countdown sign
    let text = "";
    if (nye && toMid <= 30 && toMid > -30) {
      const year = (() => {
        const sea = season();
        return sea.month === 12 ? Number(sea.dateKey.slice(0, 4)) + 1 : Number(sea.dateKey.slice(0, 4));
      })();
      if (toMid > 10) text = `NEW YEAR IN ${Math.ceil(toMid)} MIN`;
      else if (toMid > 0) text = String(Math.ceil(toMid));
      else text = `HYVÄÄ UUTTA VUOTTA ${year}!`;
    }
    if (text !== this.signText) {
      this.signText = text;
      const c = this.signCtx;
      c.clearRect(0, 0, 512, 160);
      if (text) {
        c.font = `bold ${text.length <= 2 ? 120 : text.length > 18 ? 40 : 52}px sans-serif`;
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.lineWidth = 8;
        c.strokeStyle = "rgba(0,0,0,0.75)";
        c.strokeText(text, 256, 80);
        c.fillStyle = text.length <= 2 ? "#ffe066" : "#ffffff";
        c.fillText(text, 256, 80);
      }
      this.signTex.needsUpdate = true;
    }
    this.sign.visible = !!text && !indoors;
    // the bar counts down; outside the square cheers
    if (nye && !paused) {
      const key = `ny:${k}`;
      if (indoors && toMid <= 10 && toMid > -2 && !this.toldKey.has(key)) {
        this.toldKey.add(key);
        s.events.push({
          text: "🍾 The whole bar counts down: KYMMENEN… YHDEKSÄN… … HYVÄÄ UUTTA VUOTTA! Strangers hug you. Outside, the sky starts thumping.",
          kind: "good",
        });
        s.stats.fun += 15;
      } else if (!indoors && toMid <= 0 && toMid > -3 && !this.toldKey.has(key)) {
        this.toldKey.add(key);
        const d = Math.hypot(s.player.x - P.square[0], s.player.z - P.square[1]);
        s.events.push({
          text:
            d < 300
              ? "🎆 HYVÄÄ UUTTA VUOTTA! The square cheers, the front slope erupts, somebody's mitten is on fire again."
              : "🎆 Midnight! Over the village the sky lights up — the bangs arrive a few seconds later.",
          kind: "good",
        });
        s.stats.fun += 15;
        if (d < 400)
          audio.play(
            "cheer",
            { x: P.square[0], y: this.o.world.heightAt(P.square[0], P.square[1]) + 2, z: P.square[1] },
            { gain: 1.2, ref: 40, delay: d / 343 },
          );
      }
    }
    // the show: launches on the world clock
    const cam = camera.position;
    if (nye) {
      if (k !== this.showDay) {
        this.showDay = k;
        this.show = midnightShow(k, this.sites);
      }
      // launch everything due since the last frame, exactly once: a high-water mark survives the clock's small
      // backward corrections online; a big jump (join, debug) catches up the last 8 s only
      if (this.hw < 0 || now - this.hw > 10 || now < this.hw - 60) this.hw = now - 8;
      if (now > this.hw) {
        for (const l of this.show) if (l.t > this.hw && l.t <= now) this.fw.launch(l, now - l.t, cam);
        this.hw = now;
      }
    }
    // bonus: the real New Year minutes (Helsinki), a big show whatever the game clock says
    const ws = Math.floor(seasonWallMs() / 1000);
    if (isRealNewYear() && ws !== this.prevWallSec && this.prevWallSec > 0) {
      for (let j = this.prevWallSec + 1; j <= ws && j - this.prevWallSec < 10; j++) {
        if (hash01(j, 1, 0x2027) < 0.85) {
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
    this.fw.update(paused ? 0 : dt, camera, viewportH);
    this.fw.group.visible = !indoors;
    this.t.fwMs += (performance.now() - t0 - this.t.fwMs) * 0.05;
  }

  private updateWeatherFx(s: SimState, dt: number, camera: THREE.Camera, indoors: boolean): void {
    const W = this.o.world;
    const bl = WEATHER_EVENTS_ENABLED && wx.kind === "blizzard" ? wx.k : 0;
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
          // respawn upwind of the camera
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
    // breath: a puff every ~2.6 s from the player's mouth when it's properly cold
    const cold = wx.tempC < -15 && !indoors;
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
      m.opacity = 0.18 + 0.25 * Math.min(1, (-wx.tempC - 15) / 15);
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
    s.events.push({ text: `📲 Tour office: "Blizzard. Today's tours are cancelled, your €${paid} is refunded in full. The dogs say sorry."`, kind: "info" });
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
        SEASON_ENABLED ? sea.name : "",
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
      wrap(c, lines[2], 16, 140, 480, 26);
      let y = wrap(c, lines[3], 16, 176, 480, 26);
      y = wrap(c, lines[4], 16, y + 8, 480, 26);
      c.fillStyle = "#9fb4d0";
      c.fillText(lines[5], 16, Math.min(306, y + 30));
      b.tex.needsUpdate = true;
    }
  }

  /** debug numbers */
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
  get burstLog() {
    return this.fw.log;
  }
  get launchSites() {
    return this.sites;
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
