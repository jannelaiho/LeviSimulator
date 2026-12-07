// (yards) Open-area dressing: makes the empty courtyards, squares, car parks and wide gaps of the villages look
// lived in. find.ts locates the areas (2 m grid, nothing within 4 m); each area gets a theme from its context
// (square, bar yard, hotel forecourt, car park, apartment yard, cabin yard, verge) and a few "vignettes" of
// fitting things: fire circles with hide stools, ski racks with skis, light strings between posts, a hot tub,
// a playground, snowmen with half-built forts, picnic tables, recycling points, parked cars in rows, plough piles,
// a small rink on the biggest square.
//
// Runs inside Props (src/world/props.ts, before build()), so everything is merged into the props' chunk meshes
// (no new draw calls beyond a few chunks), parked cars / kick sleds / rack skis are ordinary takeables, benches and
// snowmen ordinary knockables (benches are seats), and the ids come after every existing one. Seeded from the
// world data only: every client gets the same placement. Doors, door -> street lines, roads and footpaths, the
// square, venue fronts, event / sled-hill / tour sites stay clear; every solid thing registers a box / circle with a
// height (climbing) in World.collide.
import * as THREE from "three";
import type { BuildingKind, VenueData, WorldFeatures } from "../../types";
import type { WorldQueries } from "../queries";
import type { DoorInfo } from "../town";
import type { GlowMap } from "../lights";
import type { KeepClear } from "../keepClear";
import type { Proto } from "../mesh";
import type { KnockKind, TakeableKind } from "../props";
import { C } from "../mesh";
import { rng } from "../util";
import type { GrayImage } from "../grayPng";
import { SLEDHILL_ENABLED } from "../../flags";
import { sledClear } from "../../sledhill/site";
import { TOURS_ENABLED } from "../../flags";
import { tourSites } from "../../tours/sites";
import { addSeat } from "../seats";
import { addThinPole } from "../thinSolids";
import { yardProtoKit as Y } from "../yards";
import { carVariant, N_CAR_STYLES, paintForVariant, vehicleShape } from "../../drive/vehicleLook";
import { CELL, CircleSet, areasOf, buildGrids, cellXZ, markEmpty, type Area, type FindInput, type Grid } from "./find";
import * as N from "./protos";
import { reservedSpots } from "./arenas";
import { KIOSK_SIGNS } from "../signs";
import { takeSpot } from "../takenSpots";

export interface YardKit {
  hf: { heightAt(x: number, z: number): number; half: number };
  f: WorldFeatures;
  q: WorldQueries;
  doors: DoorInfo[];
  occ: { hit(x: number, z: number, r: number): boolean; add(x: number, z: number, r: number): void };
  avoid: number[];
  glow: GlowMap;
  /** town chimney smoke emitters [x, y, z…]: hot-tub steam rides on them */
  chimneys: number[];
  parkingBays: { x: number; z: number; dx: number; dz: number; nx: number; nz: number }[];
  square: [number, number];
  put(p: Proto, x: number, z: number, yaw: number, o?: { paint?: THREE.Color; s?: number; dy?: number; layer?: "near" | "far" | "bank" | "glow" }): void;
  /** one-sided textured sign quad from the props' sign atlas (front = +z of yaw) */
  sign(name: string, w: number, h: number, x: number, z: number, y: number, yaw: number): void;
  kBegin(x: number, z: number): void;
  kEnd(kind: KnockKind, r: number, yaw?: number, hw?: number): void;
  takeable(kind: TakeableKind, obstacle: boolean): void;
  takeRack(): void;
  /** fire basket with flames + glow (no real light) */
  fire(x: number, z: number, seed: number): void;
  /** a string of bulbs from a to b (the props' Christmas-light points) */
  lights(a: THREE.Vector3, b: THREE.Vector3, warm: boolean): void;
  count(name: string, n?: number): void;
  P: {
    bench: Proto;
    benchFur: Proto;
    bin: Proto;
    molok: Proto;
    bikeRack: Proto;
    skiRack: Proto[];
    kickSled: Proto;
    sledge: Proto;
    snowman: Proto[];
    snowPile: Proto;
    heaterPost: Proto;
    car(kind: "car" | "van" | "pickup", paint: THREE.Color): Proto;
  };
  /** padDeck: how far the drawn parking pad lies above the ground (m) */
  cars: { colors: string[]; styleW: number[]; styleWHotel: number[]; rental: string[]; padDeck: number };
  /** extra keep-out circles (x, z, r): sled hill, tour sites */
  keepOut: number[];
  /** door ways and counter queues that stay empty */
  keep: KeepClear;
}

/** Village centre (town.ts VILLAGE). */
const VX = -1450,
  VZ = -1800;
/** a cell is empty for the dressing when nothing is within this (m) */
const EMPTY = 4;
const MIN_DRESS = 140;
/** walls (eaves, drifts, wall clutter from yards.ts): items start this far from buildings (m) */
const WALL_BAND = 2.5;
/** footpaths / roads: items keep this far from the edge (m) (walkers keep to the edges) */
const ROAD_GAP = 2.2;
/** footpaths (walkers keep inside their edges): this far is enough (m) */
const PATH_GAP = 1.0;
/** room kept round a bus stop for the people waiting there (m) */
const BUS_STOP_CLEAR = 6;
/** room kept beyond a lift's queue maze (props.ts placeLiftBases: station half length + 1.5 m + maze depth) (m) */
const LIFT_QUEUE_CLEAR = 4;
/** a parking bay's drawn pad (roads.ts pad): half width along the road, half length out from it (m) */
const PAD_HW = 1.36,
  PAD_HL = 2.9;
/** clear ground kept beyond each end of a parked car's pad, so it can be driven out (m) */
const PAD_LANE = 6;
/** a notice board faces a road or path this close (m), else the open yard */
const BOARD_ROAD_M = 15;
/** a prop stands on the lowest ground this far out across its reach (its corners, not the tips of its parts) */
const SINK_REACH = 0.7;
/** and never more than this below the ground at its middle (m) */
const MAX_SINK = 0.3;
/** most a parked car's pad may rise from one corner to another (m) */
const PAD_MAX_DROP = 0.3;

type Theme = "square" | "bar" | "hotel" | "carpark" | "apartments" | "cabin" | "verge";
type Vig =
  | "rink"
  | "fire"
  | "barFire"
  | "tub"
  | "playground"
  | "snowman"
  | "picnic"
  | "recycle"
  | "bikes"
  | "benches"
  | "wood"
  | "skiRack"
  | "lights"
  | "pile"
  | "hill"
  | "board"
  | "sleds"
  // cabin yards
  | "tarpCar"
  | "dryer"
  | "shovel"
  | "igloo"
  | "feeder"
  | "saunaHeap"
  | "sledCover"
  | "oldPulkka"
  | "gateLantern"
  // centre fill (plazas)
  | "snowFamily"
  | "kiosk"
  | "sledgePile"
  | "mound"
  | "picnicZone"
  | "sculpture"
  | "lanternPair"
  | "heap";

const THEMES: Record<Theme, { first: Vig[]; rest: Vig[] }> = {
  square: { first: ["fire", "lights"], rest: ["lights", "benches", "skiRack", "snowman", "board", "picnic", "bikes", "sleds"] },
  bar: { first: ["barFire"], rest: ["skiRack", "lights", "benches", "bikes", "sleds", "snowman"] },
  hotel: { first: ["tub", "fire"], rest: ["fire", "skiRack", "lights", "wood", "board", "benches", "sleds"] },
  carpark: { first: ["pile"], rest: ["recycle", "bikes", "pile", "benches"] },
  apartments: { first: ["playground", "snowman"], rest: ["snowman", "picnic", "recycle", "bikes", "hill", "benches", "wood"] },
  cabin: {
    first: [],
    rest: [
      "snowman",
      "picnic",
      "fire",
      "hill",
      "wood",
      "sleds",
      "tarpCar",
      "dryer",
      "shovel",
      "igloo",
      "feeder",
      "saunaHeap",
      "sledCover",
      "oldPulkka",
      "gateLantern",
    ],
  },
  verge: { first: ["pile"], rest: ["benches", "pile", "bikes", "snowman"] },
};
/** rough radius each vignette needs (m) */
const NEED: Record<Vig, number> = {
  rink: 10.5,
  fire: 3.6,
  barFire: 3.6,
  tub: 2.8,
  playground: 5.2,
  snowman: 3.6,
  picnic: 1.8,
  recycle: 2.8,
  bikes: 1.9,
  benches: 2.2,
  wood: 1.8,
  skiRack: 2.3,
  lights: 1.2,
  pile: 2.6,
  hill: 6.5,
  board: 1.2,
  sleds: 1.4,
  tarpCar: 2.6,
  dryer: 1.8,
  shovel: 2.0,
  igloo: 2.2,
  feeder: 0.8,
  saunaHeap: 2.4,
  sledCover: 1.7,
  oldPulkka: 1.0,
  gateLantern: 0.6,
  snowFamily: 2.6,
  kiosk: 2.3,
  sledgePile: 1.5,
  mound: 3.4,
  picnicZone: 3.2,
  sculpture: 1.5,
  lanternPair: 1.2,
  heap: 1.4,
};
/** centre fill: within this of the village centre (m), or this close to a venue door (within 450 m of the centre) */
const CENTRE_R = 300,
  VENUE_YARD_R = 40;
/** path-edge banks + lanterns: within this of the centre or of a venue door near it (m); one bank every BANK_STEP m */
const PLAZA_R = 130,
  PLAZA_VENUE_R = 45,
  BANK_STEP = 4.5;
/** wall dressing: one bay every WALL_STEP m along a facade */
const WALL_STEP = 3.6;
/** centre fill: no open cell further than this (m) from something */
const FILL_R = 4.5;
const FILL_BIG: Vig[] = ["snowFamily", "kiosk", "fire", "sledgePile", "mound", "picnicZone", "sculpture", "playground", "igloo"];
const FILL_MID: Vig[] = ["sculpture", "picnic", "benches", "snowman", "sledgePile", "board", "skiRack", "bikes", "igloo", "heap"];
const FILL_SMALL: Vig[] = ["heap", "sleds", "oldPulkka", "heap", "feeder"]; // lanterns only in rows (paths, door lines)

export interface OpenYardStats {
  ms: number;
  msFill?: number;
  keepOut?: number[];
  spots?: Record<string, number[]>;
  fill?: Record<string, number>;
  msGrid?: number;
  msFind?: number;
  msInit?: number;
  arenas?: number[][];
  obs0?: number;
  obs1?: number;
  areas: number;
  dressed: number;
  areaM2: number;
  vignettes: Record<string, number>;
  themes: Record<string, number>;
  list: { id: number; theme: Theme; x: number; z: number; area: number; vig: string[]; at: number[] }[];
  /** (tests) every prop the dressing placed: flat [x, z, reach (m), …] */
  items: number[];
}
export const openYardStats: OpenYardStats = { ms: 0, areas: 0, dressed: 0, areaM2: 0, vignettes: {}, themes: {}, list: [], items: [] };
(globalThis as { __openYards?: OpenYardStats }).__openYards = openYardStats;

let forestAt: ((x: number, z: number) => number) | null = null;
let yardHits: CircleSet | null = null;
/** (forestDressing.ts) does a dressing item stand within r of (x, z)? (no saplings / shrubs through the props) */
export function openYardHit(x: number, z: number, r: number): boolean {
  return !!yardHits && yardHits.hit(x, z, r);
}
/**
 * Forest density 0..1 from forest.png, normalised like trees.ts (world/index.ts calls this before the props are
 * placed). The pixels come decoded from the file's bytes (grayPng.ts), not read back from a canvas: which areas are
 * dressed decides every yard takeable's id, so it must be the same on every client.
 */
export function setOpenYardForest(img: GrayImage, half: number): void {
  const w = img.width,
    h = img.height,
    px = img.px;
  const hist = new Uint32Array(256);
  for (let i = 0; i < px.length; i++) hist[px[i]]++;
  let acc = 0,
    p97 = 255;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= 0.97 * w * h) {
      p97 = Math.max(v, 1);
      break;
    }
  }
  forestAt = (x, z) => {
    const u = Math.min(w - 1, Math.max(0, Math.floor(((x + half) / (2 * half)) * w)));
    const v = Math.min(h - 1, Math.max(0, Math.floor(((z + half) / (2 * half)) * h)));
    return Math.min(1, px[v * w + u] / p97);
  };
}
/** (Node analysis) set the density function directly. */
export function setOpenYardForestFn(fn: (x: number, z: number) => number): void {
  forestAt = fn;
}

export function dressOpenYards(k: YardKit): OpenYardStats {
  const t0 = performance.now();
  openYardStats.obs0 = k.q.obstacleCount;
  const D = new Dresser(k);
  openYardStats.msInit = Math.round(performance.now() - t0);
  D.run();
  openYardStats.obs1 = k.q.obstacleCount;
  openYardStats.ms = Math.round(performance.now() - t0);
  console.info("[world] open yards", openYardStats.ms, "ms", {
    areas: openYardStats.areas,
    dressed: openYardStats.dressed,
    m2: Math.round(openYardStats.areaM2),
    ...openYardStats.vignettes,
  });
  return openYardStats;
}

class Dresser {
  private doorSegs = new Map<number, number[]>();
  private bld: { x: number; z: number; a: number; kind: BuildingKind }[] = [];
  private input: FindInput;
  private rinkDone = false;
  private r: () => number = rng(1);
  private seatN = 0;
  private P2: Record<string, Proto> = {};
  private ko: CircleSet;
  private hits: number[] = [];
  private centreVenues: [number, number][] = [];
  private kiosks: number[] = [];
  /** how far levelled() lowered the prop put last (m, 0 or less), and where that prop stands and reaches */
  private lastSink = 0;
  private lastPut = [0, 0, -1];
  private recent = new Map<string, number[]>();
  /** each prototype's horizontal reach from its origin (m) */
  private reach = new Map<Proto, number>();
  /** parking-bay pads (the ones the props parked and the dressing's own rows) by 16 m cell: [x, z, dx, dz, …] */
  private pads = new Map<number, number[]>();

  constructor(private k: YardKit) {
    this.k = this.levelled(k);
    const ko: number[] = [...k.keepOut];
    if (SLEDHILL_ENABLED) ko.push(...sledClear()); // the sled hill (its own fences, lanes, fire)
    if (TOURS_ENABLED) ko.push(...tourSites(k.f).clear); // tour trails, kiosk and yards
    ko.push(k.square[0], k.square[1], 52); // the square: tree, fire ring, Santa, sculptures, market, season trees, fireworks stand
    const rs = reservedSpots({ f: k.f, q: k.q, heightAt: (x, z) => k.hf.heightAt(x, z), square: k.square });
    ko.push(...rs.circles); // Lumisota arenas, Santa, sculpture plots (they look for open snow after load)
    openYardStats.arenas = rs.arenas.map((a) => [Math.round(a.x * 10) / 10, Math.round(a.z * 10) / 10]);
    for (const v of k.f.venues) ko.push(v.door[0], v.door[1], 10); // bar fronts: queues, smokers, terrace chairs
    for (const st of k.f.busStops ?? []) ko.push(st.x, st.z, BUS_STOP_CLEAR);
    for (const l of k.f.lifts) {
      if (l.points.length < 2) continue;
      // the queue maze runs downhill from the bottom station; a circle round the station covers it
      const big = l.type === "gondola" || l.type === "chair_lift";
      const queue = (l.type === "gondola" ? 11 : big ? 7 : 2) + 1.5 + (big ? 12 : 7);
      ko.push(l.points[0][0], l.points[0][1], queue + LIFT_QUEUE_CLEAR);
    }
    for (const b of k.parkingBays) this.addPad(b);
    this.input = {
      buildings: k.f.buildings,
      roads: k.f.roads,
      lakes: k.f.lakes,
      heightAt: (x, z) => k.hf.heightAt(x, z),
      q: k.q,
      occHit: (x, z, r) => k.occ.hit(x, z, r),
      forest: forestAt ?? undefined,
      keepOut: ko,
    };
    this.ko = new CircleSet(ko);
    openYardStats.keepOut = ko; // (analysis) the reserved circles
    // door -> street lines (people walk them; the dressing keeps 2 m off)
    for (const d of k.doors) {
      const x0 = d.x + d.nx * 0.5,
        z0 = d.z + d.nz * 0.5;
      let len = 24; // no street straight out: keep the first 24 m
      for (let s = 1; s < 30; s += 1)
        if (k.q.isOnRoad(d.x + d.nx * s, d.z + d.nz * s)) {
          len = s + 1;
          break;
        }
      const x1 = d.x + d.nx * len,
        z1 = d.z + d.nz * len;
      for (let s = 0; s <= len; s += 8) {
        const key = this.ck(d.x + d.nx * s, d.z + d.nz * s);
        const l = this.doorSegs.get(key);
        if (l) l.push(x0, z0, x1, z1);
        else this.doorSegs.set(key, [x0, z0, x1, z1]);
      }
    }
    for (const b of k.f.buildings) {
      if (b.points.length < 3) continue;
      let a = 0,
        sx = 0,
        sz = 0;
      for (let i = 0, j = b.points.length - 1; i < b.points.length; j = i++) {
        const c = b.points[j][0] * b.points[i][1] - b.points[i][0] * b.points[j][1];
        a += c;
        sx += (b.points[j][0] + b.points[i][0]) * c;
        sz += (b.points[j][1] + b.points[i][1]) * c;
      }
      if (Math.abs(a) < 1e-6) continue;
      this.bld.push({ x: sx / (3 * a), z: sz / (3 * a), a: Math.abs(a) / 2, kind: b.kind });
    }
    this.P2 = {
      stool0: N.hideStoolProto(1),
      stool1: N.hideStoolProto(2),
      barrel: N.barrelTableProto(),
      logs: N.logStackProto(3),
      post: N.lightPostProto(),
      tub: N.hotTubProto(),
      board: N.noticeBoardProto(),
      wall: N.snowWallProto(4),
      rink: N.rinkProto(RINK_W, RINK_D, RINK_GATE),
      picnic: Y.picnic(),
      swing: Y.swing(),
      fort: Y.snowFort(),
      pulkka: Y.pulkka(),
      woodpile: Y.woodpile(true),
      waste: Y.wasteShelter(),
      lantern: Y.snowLantern(),
      lanternLite: N.lanternLiteProto(),
      bank0: N.lowBankProto(8),
      bank1: N.lowBankProto(9),
      lanternGlow: Y.snowLanternGlow(),
      bear: N.sculptureProto(1),
      deer: N.sculptureProto(2),
      igloo: N.iglooProto(3),
      feeder: N.feederProto(4),
      sauna: N.saunaKitProto(),
      drift: N.driftProto(5),
      dryer0: N.dryerProto(6),
      dryer1: N.dryerProto(7),
    };
  }

  private addPad(b: { x: number; z: number; dx: number; dz: number }): void {
    const r = PAD_HL + PAD_LANE;
    for (let j = Math.floor((b.z - r) / 16); j <= Math.floor((b.z + r) / 16); j++)
      for (let i = Math.floor((b.x - r) / 16); i <= Math.floor((b.x + r) / 16); i++) {
        const key = j * 100003 + i;
        const l = this.pads.get(key);
        if (l) l.push(b.x, b.z, b.dx, b.dz);
        else this.pads.set(key, [b.x, b.z, b.dx, b.dz]);
      }
  }
  /** Does a circle of radius r at (x, z) reach onto a parking bay's pad or the way out at either end of it? */
  private onPad(x: number, z: number, r: number): boolean {
    for (let j = Math.floor((z - r) / 16); j <= Math.floor((z + r) / 16); j++)
      for (let i = Math.floor((x - r) / 16); i <= Math.floor((x + r) / 16); i++) {
        const l = this.pads.get(j * 100003 + i);
        if (!l) continue;
        for (let t = 0; t + 3 < l.length; t += 4) {
          const ox = x - l[t],
            oz = z - l[t + 1];
          const along = Math.abs(ox * l[t + 2] + oz * l[t + 3]),
            out = Math.abs(-ox * l[t + 3] + oz * l[t + 2]);
          if (along < PAD_HW + r && out < PAD_HL + PAD_LANE + r) return true;
        }
      }
    return false;
  }

  /** The kit with put() standing a prop on the lowest ground under it, as the rental huts stand, so no edge floats
   * on a slope. A prop given its own dy, a snow bank, and a knockable (its record keeps the ground at its middle)
   * stand as given. */
  private levelled(k: YardKit): YardKit {
    let knock = false;
    return {
      ...k,
      kBegin: (x, z) => {
        knock = true;
        k.kBegin(x, z);
      },
      kEnd: (kind, r, yaw, hw) => {
        knock = false;
        k.kEnd(kind, r, yaw, hw);
      },
      put: (p, x, z, yaw, o = {}) => {
        openYardStats.items.push(x, z, this.reachOf(p) * (o.s ?? 1));
        const own = o.dy !== undefined || o.layer === "bank" || knock;
        this.lastSink = own ? 0 : this.sink(p, x, z, o.s ?? 1);
        this.lastPut[0] = x;
        this.lastPut[1] = z;
        this.lastPut[2] = this.reachOf(p) * (o.s ?? 1);
        k.put(p, x, z, yaw, own ? o : { ...o, dy: this.lastSink });
      },
    };
  }
  /** a prototype's horizontal reach from its origin (m) */
  private reachOf(p: Proto): number {
    let r = this.reach.get(p);
    if (r === undefined) {
      r = 0;
      for (let i = 0; i < p.pos.length; i += 3) r = Math.max(r, Math.hypot(p.pos[i], p.pos[i + 2]));
      this.reach.set(p, r);
    }
    return r;
  }
  /** How far below the ground at (x, z) the lowest ground under the prop's footprint lies (m, 0 or less). */
  private sink(p: Proto, x: number, z: number, s: number): number {
    const R = this.reachOf(p) * s * SINK_REACH,
      h = this.k.hf;
    const g = h.heightAt(x, z);
    let lo = g;
    for (let a = 0; a < 8; a++) lo = Math.min(lo, h.heightAt(x + Math.sin(a * 0.785) * R, z + Math.cos(a * 0.785) * R));
    return Math.max(-MAX_SINK, lo - g);
  }

  private ck(x: number, z: number): number {
    return Math.floor(z / 8) * 100003 + Math.floor(x / 8);
  }

  /** within m (+ r) of a door -> street line? */
  private onDoorLine(x: number, z: number, r: number, m = 2.0): boolean {
    const cx = Math.floor(x / 8),
      cz = Math.floor(z / 8);
    const seen: number[][] = [];
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++) {
        const s = this.doorSegs.get((cz + j) * 100003 + cx + i);
        if (s && !seen.includes(s)) seen.push(s);
      }
    const lim = (m + r) ** 2;
    for (const s of seen)
      for (let t = 0; t + 3 < s.length; t += 4) {
        const ax = s[t],
          az = s[t + 1],
          dx = s[t + 2] - ax,
          dz = s[t + 3] - az;
        const l2 = dx * dx + dz * dz || 1;
        const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
        if ((ax + dx * u - x) ** 2 + (az + dz * u - z) ** 2 < lim) return true;
      }
    return false;
  }

  /** Is a circle of radius r at (x, z) free for a new thing? */
  ok(x: number, z: number, r: number, roadGap = ROAD_GAP, wall = WALL_BAND): boolean {
    const k = this.k;
    if (Math.abs(x) > k.hf.half - 30 || Math.abs(z) > k.hf.half - 30) return false;
    if (k.occ.hit(x, z, r) || k.q.obstacleNear(x, z, r)) return false;
    if (k.q.nearBuilding(x, z, r + wall)) return false;
    if (k.q.isOnRoad(x, z)) return false;
    const rd = k.q.nearestRoad(x, z);
    if (rd) {
      // walkers keep inside a footpath's edges: a path only needs a metre; streets / service roads have snowbanks + cars
      const path = k.f.roads[rd.owner].kind === "path";
      if (rd.edge < r + (path ? Math.min(roadGap, PATH_GAP) : roadGap)) return false;
      if (path) {
        const r2 = k.q.nearestRoad(x, z, rd.owner);
        if (r2 && r2.edge < r + (k.f.roads[r2.owner].kind === "path" ? Math.min(roadGap, PATH_GAP) : roadGap)) return false;
      }
    }
    if (k.q.pisteAt(x, z)) return false;
    if (r >= 1) for (let a = 0; a < 4; a++) if (k.q.pisteAt(x + Math.sin(a * 1.571) * r, z + Math.cos(a * 1.571) * r)) return false;
    if (this.onDoorLine(x, z, r)) return false;
    if (this.ko.hit(x, z, r) || k.keep.hit(x, z, r) || this.onPad(x, z, r)) return false;
    // flat enough
    const h = k.hf;
    const sl = Math.max(Math.abs(h.heightAt(x + r, z) - h.heightAt(x - r, z)), Math.abs(h.heightAt(x, z + r) - h.heightAt(x, z - r))) / (2 * r + 0.01);
    return sl < 0.18;
  }

  run(): void {
    let t = performance.now();
    const grids: Grid[] = buildGrids(this.input);
    openYardStats.msGrid = Math.round(performance.now() - t);
    t = performance.now();
    const areas: Area[] = [];
    for (const g of grids) {
      markEmpty(g, this.input, EMPTY);
      areas.push(...areasOf(g, 8, MIN_DRESS, areas.length));
    }
    openYardStats.msFind = Math.round(performance.now() - t);
    areas.sort((a, b) => b.area - a.area || a.cx - b.cx || a.cz - b.cz);
    openYardStats.areas = areas.length;
    for (const a of areas) this.dress(a);
    t = performance.now();
    this.fillCentre(grids);
    openYardStats.msFill = Math.round(performance.now() - t);
    yardHits = new CircleSet(this.hits);
    openYardStats.spots = Object.fromEntries(this.recent); // (debug) where each kind went
  }

  // ------------------------------------------------------------------ context + theme
  private theme(a: Area): Theme {
    const k = this.k;
    const reach = Math.min(40, Math.max(a.halfL, a.halfW) + 12);
    let venue: VenueData | null = null,
      vd = Infinity;
    for (const v of k.f.venues) {
      const d = Math.hypot(v.door[0] - a.cx, v.door[1] - a.cz) - Math.min(a.halfL, 20);
      if (d < 26 && d < vd) {
        vd = d;
        venue = v;
      }
    }
    const w: Partial<Record<BuildingKind, number>> = {};
    for (const b of this.bld) {
      const d = Math.hypot(b.x - a.cx, b.z - a.cz);
      if (d > reach + Math.sqrt(b.a)) continue;
      w[b.kind] = (w[b.kind] ?? 0) + b.a / (1 + d / 12);
    }
    let dom: BuildingKind = "other",
      best = 0;
    for (const [kk, v] of Object.entries(w))
      if (v! > best) {
        best = v!;
        dom = kk as BuildingKind;
      }
    const dv = Math.hypot(a.cx - VX, a.cz - VZ);
    if (venue && (venue.kind === "bar" || venue.kind === "club" || venue.kind === "restaurant" || venue.kind === "cafe"))
      return a.area >= 1500 && dv < 450 ? "square" : "bar";
    if ((venue && venue.kind === "hotel") || dom === "hotel") return "hotel";
    if (dom === "commercial") return a.area >= 900 && dv < 600 ? "square" : "carpark";
    if (dom === "apartments") return "apartments";
    if (dom === "house" || dom === "cabin") return "cabin";
    if (dom === "industrial") return "carpark";
    return "verge";
  }

  private dress(a: Area): void {
    const theme = this.theme(a);
    this.r = rng(Math.abs(Math.round(a.cx * 7.31 + a.cz * 3.17)) + 17);
    const r = this.r;
    const dv = Math.hypot(a.cx - VX, a.cz - VZ);
    const done: Vig[] = [];
    const slots: [number, number][] = [];
    // denser near the centre of Sirkka, sparser out in the cabin meadows
    const per = dv < 300 ? 170 : dv < 700 ? 300 : 700;
    let n = Math.max(1, Math.min(dv < 700 ? 10 : theme === "cabin" ? 3 : 4, Math.round(a.area / per)));
    const cars = (theme === "carpark" || theme === "apartments" || theme === "hotel" || theme === "square") && dv < 1400 ? this.carRow(a, theme) : 0;
    if (cars) {
      done.push("pile");
      n = Math.max(1, n - 2);
    }
    // candidate cells (shuffled, seeded)
    const cand: number[] = [];
    const g = a.grid;
    a.cells.forEach((c, i) => {
      if (g.dB[c] >= WALL_BAND + 0.5 && a.dEdge[i] >= 1) cand.push(i);
    });
    for (let i = cand.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const t = cand[i];
      cand[i] = cand[j];
      cand[j] = t;
    }
    const spacing = dv < 300 ? 8 : dv < 700 ? 11 : 16;
    const T = THEMES[theme];
    const rest = T.rest.slice();
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const t = rest[i];
      rest[i] = rest[j];
      rest[j] = t;
    }
    const want: Vig[] = [];
    // the biggest square near the centre gets the rink (once)
    if (!this.rinkDone && (theme === "square" || theme === "bar" || theme === "apartments" || theme === "hotel") && dv < 230 && a.inR >= 9) want.push("rink"); // inside forestDressing.ts VILLAGE.r: no saplings on the ice
    want.push(...T.first, ...rest, ...rest);
    let placed = 0;
    for (const v of want) {
      if (placed >= n) break;
      if (v === "rink" && this.rinkDone) continue;
      if ((v === "tub" || v === "playground" || v === "hill" || v === "rink") && done.includes(v)) continue;
      if (done.filter((d) => d === v).length >= 2) continue;
      const need = NEED[v];
      // the first vignette takes the roomiest spot; the rest spread out
      const tries: [number, number][] = [];
      if (!slots.length) tries.push([a.inX, a.inZ]);
      for (const ci of cand) {
        if (tries.length > 24) break;
        if (a.dEdge[ci] < Math.min(need * 0.6, 4)) continue;
        const [x, z] = cellXZ(g, a.cells[ci]);
        if (slots.some(([sx, sz]) => Math.hypot(sx - x, sz - z) < spacing + need * 0.5)) continue;
        tries.push([x + (r() - 0.5) * CELL * 0.8, z + (r() - 0.5) * CELL * 0.8]);
      }
      for (const [x, z] of tries) {
        if (!this.ok(x, z, need)) continue;
        // face the nearest wall's opposite: towards the open middle of the area
        let yaw = Math.atan2(a.inX - x, a.inZ - z);
        if (Math.hypot(a.inX - x, a.inZ - z) < 2) yaw = Math.atan2(a.ax, a.az) + (r() < 0.5 ? 0 : Math.PI / 2);
        if (this.vignette(v, x, z, yaw, a, theme)) {
          slots.push([x, z]);
          done.push(v);
          this.remember(v === "barFire" ? "fire" : v, x, z);
          placed++;
          openYardStats.vignettes[v] = (openYardStats.vignettes[v] ?? 0) + 1;
          if (v === "rink") this.rinkDone = true;
          break;
        }
      }
    }
    // festoon lights from a post to the nearest wall, over the footpaths (bar fronts, squares, hotel yards)
    if ((theme === "bar" || theme === "square" || theme === "hotel") && dv < 450) {
      let left = theme === "hotel" ? 1 : 2;
      for (const ci of cand) {
        if (left <= 0) break;
        const [x, z] = cellXZ(g, a.cells[ci]);
        if (slots.some(([sx, sz]) => Math.hypot(sx - x, sz - z) < 3.5)) continue;
        if (this.canopy(x + (r() - 0.5), z + (r() - 0.5))) {
          left--;
          slots.push([x, z]);
          done.push("lights");
          openYardStats.vignettes.canopy = (openYardStats.vignettes.canopy ?? 0) + 1;
        }
      }
    }
    if (placed || cars) {
      openYardStats.dressed++;
      openYardStats.areaM2 += a.area;
      openYardStats.themes[theme] = (openYardStats.themes[theme] ?? 0) + 1;
      openYardStats.list.push({
        id: a.id,
        theme,
        x: Math.round(a.cx),
        z: Math.round(a.cz),
        area: a.area,
        vig: cars ? [`cars${cars}`, ...done] : done,
        at: slots.flatMap(([x, z]) => [Math.round(x), Math.round(z)]),
      });
    }
  }

  // ------------------------------------------------------------------ helpers
  private y(x: number, z: number): number {
    return this.k.hf.heightAt(x, z);
  }
  /** local (lx along yaw's right, lz along yaw's front) -> world */
  private at(x: number, z: number, yaw: number, lx: number, lz: number): [number, number] {
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    return [x + lx * c + lz * s, z - lx * s + lz * c];
  }
  /** The prop put last was lowered this far (levelled()) and a solid at (x, z) is its: the solid's top comes down too. */
  private sunkTop(x: number, z: number): number {
    const [px, pz, r] = this.lastPut;
    return Math.hypot(x - px, z - pz) <= r ? this.lastSink : 0;
  }
  private box(x: number, z: number, hw: number, hd: number, yaw: number, h: number): void {
    this.k.q.addBox(x, z, hw, hd, yaw, h + this.sunkTop(x, z));
    this.hits.push(x, z, Math.hypot(hw, hd));
  }
  private circle(x: number, z: number, r: number, h: number): void {
    this.k.q.addCircle(x, z, r, h + this.sunkTop(x, z));
    this.hits.push(x, z, r);
  }
  /** Ground a vignette took. Placers that run after load (the mölkky pitch) do not see the occupancy, so it is
   * reported to them too: most of what it covers (sleds, banks, heaps) is not solid. */
  private mark(x: number, z: number, r: number): void {
    this.k.occ.add(x, z, r);
    this.k.avoid.push(x, z, r + 1);
    this.hits.push(x, z, r);
    takeSpot(x, z, r);
  }
  /** A seat h above the ground the prop `prop` stands on at (px, pz): the seat is level, so on sloping or paved
   * ground its height above the ground differs from place to place (seats.ts slotHeight). */
  private seat(name: string, x: number, z: number, yaw: number, h: number, w: number, prop: Proto, px = x, pz = z): void {
    // keys share the yards.ts prefixes so NPC sitters (src/npc/sitSchedule.ts kindOf) know what kind of seat it is
    const pre = name === "picnic" ? "y:picnicTables" : name === "swing" ? "y:swings" : name === "tub" ? "y:hotTubs" : "y:hideBenches";
    const y = this.y(px, pz) + this.sink(prop, px, pz, 1);
    const coords = `${Math.round(x * 10)}:${Math.round(z * 10)}`;
    addSeat(name === "tub" ? `${pre}:oy:${coords}` : `${pre}:oy${this.seatN++}:${coords}`, x, z, y, yaw, h, w, true);
  }
  private count(name: string, n = 1): void {
    this.k.count("yard:" + name, n);
  }

  // ------------------------------------------------------------------ vignettes
  private vignette(v: Vig, x: number, z: number, yaw: number, a: Area | null, theme: Theme): boolean {
    const k = this.k,
      r = this.r,
      P = k.P,
      Q = this.P2;
    switch (v) {
      case "fire":
      case "barFire": {
        k.fire(x, z, r());
        this.mark(x, z, 1.0);
        const nS = v === "fire" ? 4 + Math.floor(r() * 2) : 0;
        for (let i = 0; i < nS; i++) {
          const ang = yaw + (i / nS) * Math.PI * 2 + 0.3;
          const sx = x + Math.sin(ang) * 1.9,
            sz = z + Math.cos(ang) * 1.9;
          const face = Math.atan2(sx - x, sz - z); // forward (-sin, -cos) points at the fire
          const stool = i % 2 ? Q.stool1 : Q.stool0;
          k.put(stool, sx, sz, face + r());
          this.circle(sx, sz, 0.26, 0.5);
          this.seat("stool", sx, sz, face, 0.47, 0.5, stool);
        }
        if (v === "barFire") {
          for (let i = 0; i < 3; i++) {
            const ang = yaw + (i / 3) * Math.PI * 2 + 0.5;
            const bx = x + Math.sin(ang) * 2.4,
              bz = z + Math.cos(ang) * 2.4;
            k.put(Q.barrel, bx, bz, r() * 6);
            this.circle(bx, bz, 0.4, 1.05);
          }
          // a light string over the fire, between two posts
          this.lightPair(x, z, yaw + Math.PI / 2, 9, true);
        } else if (r() < (theme === "cabin" ? 0.3 : 0.6)) {
          const [wx, wz] = this.at(x, z, yaw, 0, -3.3);
          if (this.ok(wx, wz, 1.1, ROAD_GAP, WALL_BAND - 1)) {
            k.put(Q.logs, wx, wz, yaw);
            this.box(wx, wz, 1.05, 0.3, yaw, 1.2);
          }
        }
        this.mark(x, z, NEED[v] - 0.4);
        this.count(v === "fire" ? "fireCircles" : "barFires");
        return true;
      }
      case "tub": {
        k.put(Q.tub, x, z, yaw);
        this.circle(x, z, 1.12, 0.95);
        this.box(...this.at(x, z, yaw, 0, 1.35), 0.45, 0.25, yaw, 0.3);
        for (let i = 0; i < 3; i++) {
          const a = Math.PI / 3 + (i / 3) * Math.PI * 2;
          const [sx, sz] = this.at(x, z, yaw, Math.sin(a) * 0.62, Math.cos(a) * 0.62);
          this.seat("tub", sx, sz, yaw + a, 0.55, 0.5, Q.tub, x, z);
        }
        // steam: a chimney-smoke emitter just above the water
        const gy = this.y(x, z);
        k.chimneys.push(x, gy + 0.9, z);
        k.glow.add(x, z, 3, 0.18);
        // a snow lantern and a stool by the step
        const [lx, lz] = this.at(x, z, yaw, 1.6, 1.6);
        k.put(Q.lantern, lx, lz, r() * 6);
        this.circle(lx, lz, 0.4, 0.6);
        k.glow.add(lx, lz, 2.2, 0.3);
        const [sx, sz] = this.at(x, z, yaw, -1.5, 1.5);
        k.put(Q.stool0, sx, sz, yaw);
        this.circle(sx, sz, 0.26, 0.5);
        this.seat("tubstool", sx, sz, yaw + Math.PI, 0.47, 0.5, Q.stool0);
        this.mark(x, z, NEED.tub - 0.3);
        this.count("hotTubs");
        return true;
      }
      case "playground": {
        const [sx, sz] = this.at(x, z, yaw, -2.6, 0);
        const [lx, lz] = this.at(x, z, yaw, 2.4, -0.6);
        const swingPaint = C(["#3b6fb0", "#d12a2a", "#2a8a3a", "#e0b020"][Math.floor(r() * 4)]);
        k.put(Q.swing, sx, sz, yaw, { paint: swingPaint });
        this.box(sx, sz, 1.7, 0.2, yaw, 2.3);
        for (const px of [-1.62, 1.62])
          for (const pz of [-0.85, 0.85]) {
            const [qx, qz] = this.at(sx, sz, yaw, px, pz);
            addThinPole(qx, qz, 0.05);
          }
        for (const px of [-0.6, 0.6]) {
          const [qx, qz] = this.at(sx, sz, yaw, px, 0);
          this.seat("swing", qx, qz, yaw + Math.PI, 0.5, 0.46, Q.swing, sx, sz);
        }
        const slidePaint = C(["#e83a3a", "#f2c200", "#1f8fd1", "#2bb673"][Math.floor(r() * 4)]);
        k.put(N.slideProto(slidePaint), lx, lz, yaw + Math.PI / 2);
        this.box(lx, lz, 0.4, 1.6, yaw + Math.PI / 2, 1.6);
        const [fx, fz] = this.at(x, z, yaw, 0.5, 3.4);
        if (this.ok(fx, fz, 1.5, 1.5, 2)) {
          k.put(Q.fort, fx, fz, yaw + Math.PI);
          this.circle(fx, fz, 1.45, 0.7);
          this.mark(fx, fz, 1.6);
        }
        const [px, pz] = this.at(x, z, yaw, -0.6, -2.4);
        k.put(Q.pulkka, px, pz, r() * 6, { paint: C(["#d12a2a", "#1f5fd1", "#2bb673", "#ff8a00"][Math.floor(r() * 4)]) });
        this.mark(x, z, NEED.playground - 0.5);
        this.count("playgrounds");
        return true;
      }
      case "snowman": {
        k.kBegin(x, z);
        k.put(P.snowman[Math.floor(r() * P.snowman.length)], x, z, yaw + (r() - 0.5));
        this.circle(x, z, 0.45, 1.6);
        k.kEnd("snowman", 0.5);
        const [wx, wz] = this.at(x, z, yaw, 0.4, -1.8);
        k.put(Q.wall, wx, wz, yaw + (r() - 0.5) * 0.4);
        this.box(wx, wz, 1.65, 0.28, yaw, 0.7);
        const [sx, sz] = this.at(x, z, yaw, 1.6, 0.6);
        k.kBegin(sx, sz);
        k.put(P.sledge, sx, sz, r() * 6, { paint: C(["#d12a2a", "#1f5fd1", "#2bb673", "#ff8a00"][Math.floor(r() * 4)]) });
        k.kEnd("sledge", 0.5);
        this.mark(x, z, NEED.snowman - 0.3);
        this.count("snowmen");
        return true;
      }
      case "picnic": {
        k.put(Q.picnic, x, z, yaw);
        this.box(x, z, 0.95, 0.85, yaw, 0.75);
        for (const [lz, f] of [
          [0.66, 0],
          [-0.66, Math.PI],
        ] as const) {
          const [sx, sz] = this.at(x, z, yaw, 0, lz);
          this.seat("picnic", sx, sz, yaw + f, 0.55, 1.8, Q.picnic, x, z);
        }
        this.mark(x, z, NEED.picnic);
        this.count("picnicTables");
        return true;
      }
      case "recycle": {
        if (r() < 0.5) {
          k.put(Q.waste, x, z, yaw);
          this.box(x, z, 1.6, 0.85, yaw, 1.9);
        } else {
          for (const lx of [-1.8, 0, 1.8]) {
            const [mx, mz] = this.at(x, z, yaw, lx, 0);
            k.put(P.molok, mx, mz, 0);
            this.circle(mx, mz, 0.8, 1.3);
          }
        }
        this.mark(x, z, NEED.recycle);
        this.count("recyclingPoints");
        return true;
      }
      case "bikes": {
        k.put(P.bikeRack, x, z, yaw);
        this.box(x, z, 1.45, 0.28, yaw, 0.7);
        this.mark(x, z, NEED.bikes);
        this.count("bikeRacks");
        return true;
      }
      case "benches": {
        for (const s of [-1, 1]) {
          const [bx, bz] = this.at(x, z, yaw, s * 1.15, 0);
          const by = yaw + (s < 0 ? Math.PI / 2 : -Math.PI / 2); // facing each other
          k.kBegin(bx, bz);
          k.put(theme === "square" || theme === "bar" ? P.benchFur : P.bench, bx, bz, by);
          this.box(bx, bz, 0.9, 0.3, by, 0.5);
          k.kEnd("bench", 0.35, by, 0.85);
        }
        const [ix, iz] = this.at(x, z, yaw, 0, 1.4);
        k.kBegin(ix, iz);
        k.put(P.bin, ix, iz, yaw);
        this.circle(ix, iz, 0.3, 1.0);
        k.kEnd("bin", 0.3);
        this.mark(x, z, NEED.benches);
        this.count("benchPairs");
        return true;
      }
      case "wood": {
        k.put(r() < 0.5 ? Q.logs : Q.woodpile, x, z, yaw);
        this.box(x, z, 1.2, 0.35, yaw, 1.3);
        this.mark(x, z, NEED.wood);
        this.count("woodStacks");
        return true;
      }
      case "skiRack": {
        k.kBegin(x, z);
        k.put(P.skiRack[Math.floor(r() * P.skiRack.length)], x, z, yaw);
        k.takeRack();
        this.box(x, z, 1.6, 0.35, yaw, 1.25);
        k.kEnd("rack", 0.4, yaw, 1.5);
        const [sx, sz] = this.at(x, z, yaw, 2.1, 0.8);
        if (this.ok(sx, sz, 0.5, 1.2, 1.5)) {
          k.put(P.kickSled, sx, sz, yaw + Math.PI / 2 + (r() - 0.5) * 0.4);
          k.takeable("kicksled", false);
        }
        this.mark(x, z, NEED.skiRack);
        this.count("skiRacks");
        return true;
      }
      case "sleds": {
        for (const lx of [-0.45, 0.45]) {
          const [sx, sz] = this.at(x, z, yaw, lx, 0);
          k.put(P.kickSled, sx, sz, yaw + (r() - 0.5) * 0.2);
          k.takeable("kicksled", false);
        }
        this.mark(x, z, NEED.sleds);
        this.count("kickSleds", 2);
        return true;
      }
      case "lights": {
        if (!this.lightPair(x, z, yaw + Math.PI / 2, 8 + r() * 3, r() < 0.7)) return false;
        this.count("lightStrings");
        return true;
      }
      case "board": {
        const face = this.boardFacing(x, z, yaw);
        k.put(Q.board, x, z, face);
        this.box(x, z, 0.85, 0.12, face, 2.2);
        this.mark(x, z, NEED.board);
        this.count("noticeBoards");
        return true;
      }
      case "pile": {
        // a plough pile: ploughed-out snow heaped at the edge (a physical snowbank)
        const s = 1.2 + r() * 0.8;
        k.put(P.snowPile, x, z, r() * 6, { s, dy: -0.1, layer: "bank" });
        k.put(P.snowPile, ...this.at(x, z, yaw, s * 1.1, s * 0.5), r() * 6, { s: s * 0.65, dy: -0.08, layer: "bank" });
        this.mark(x, z, 1.9 * s + 0.4);
        this.count("ploughPiles");
        return true;
      }
      case "hill": {
        // kids' sledging mound: a big physical snow heap with a toboggan at its foot
        k.put(P.snowPile, x, z, r() * 6, { s: 3.0, dy: -0.15, layer: "bank" });
        const [px, pz] = this.at(x, z, yaw, 0, 6.2);
        k.put(this.P2.pulkka, px, pz, yaw + Math.PI, { paint: C(["#d12a2a", "#1f5fd1", "#2bb673", "#ff8a00"][Math.floor(r() * 4)]) });
        this.mark(x, z, 6.0);
        this.count("sledHills");
        return true;
      }
      case "rink": {
        if (!a) return false;
        const ry = Math.atan2(a.ax, a.az) + Math.PI / 2; // long side along the area's long axis
        // every board corner must be on free ground
        for (const [lx, lz] of [
          [-RINK_W / 2 - 0.8, -RINK_D / 2 - 0.8],
          [RINK_W / 2 + 0.8, -RINK_D / 2 - 0.8],
          [-RINK_W / 2 - 0.8, RINK_D / 2 + 0.8],
          [RINK_W / 2 + 0.8, RINK_D / 2 + 0.8],
          [0, RINK_D / 2 + 2],
        ]) {
          const [cx, cz] = this.at(x, z, ry, lx, lz);
          if (!this.ok(cx, cz, 0.8)) return false;
        }
        k.put(Q.rink, x, z, ry, { dy: 0.01 });
        for (const [lx, lz, hw, hd] of N.rinkBoards(RINK_W, RINK_D, RINK_GATE)) {
          const [bx, bz] = this.at(x, z, ry, lx, lz);
          this.box(bx, bz, hw, hd, ry, 0.6);
        }
        // a light string across the rink between two corner posts, benches by the gate
        const [p0x, p0z] = this.at(x, z, ry, -RINK_W / 2 - 0.6, -RINK_D / 2 - 0.6);
        const [p1x, p1z] = this.at(x, z, ry, RINK_W / 2 + 0.6, RINK_D / 2 + 0.6);
        this.posts(
          [
            [p0x, p0z],
            [p1x, p1z],
          ],
          true,
        );
        for (const s of [-1, 1]) {
          const [bx, bz] = this.at(x, z, ry, s * 3.2, RINK_D / 2 + 1.6);
          if (!this.ok(bx, bz, 1.0, 1.2, 1.5)) continue;
          k.kBegin(bx, bz);
          k.put(P.benchFur, bx, bz, ry + Math.PI);
          this.box(bx, bz, 0.9, 0.3, ry + Math.PI, 0.5);
          k.kEnd("bench", 0.35, ry + Math.PI, 0.85);
        }
        k.glow.add(x, z, 10, 0.22);
        this.mark(x, z, NEED.rink);
        this.count("rinks");
        return true;
      }
      default:
        return this.vignette2(v, x, z, yaw, theme);
    }
  }

  /** Which way a notice board's face (its local +z) turns: to the nearest road or path within BOARD_ROAD_M, where
   * people pass, else the way `open` points (into the open yard). */
  private boardFacing(x: number, z: number, open: number): number {
    const k = this.k;
    const rd = k.q.nearestRoad(x, z);
    if (!rd || rd.edge > BOARD_ROAD_M) return open;
    let nx = -rd.dz,
      nz = rd.dx;
    if (!k.q.isOnRoad(x + nx * (rd.edge + 0.5), z + nz * (rd.edge + 0.5))) {
      nx = -nx;
      nz = -nz;
    }
    return Math.atan2(nx, nz);
  }

  /** Two light posts len apart across (x, z) along yaw, with a bulb string between (false if a post won't fit). */
  private lightPair(x: number, z: number, yaw: number, len: number, warm: boolean): boolean {
    const a = this.at(x, z, yaw, -len / 2, 0),
      b = this.at(x, z, yaw, len / 2, 0);
    if (!this.ok(a[0], a[1], 0.5, 1.2, 1.5) || !this.ok(b[0], b[1], 0.5, 1.2, 1.5)) return false;
    this.posts([a, b], warm);
    this.mark(x, z, 1.0);
    return true;
  }
  /** A light post with a bulb string to the nearest facade (6 - 15 m away, at eave height). */
  private canopy(x: number, z: number): boolean {
    const k = this.k;
    if (!this.ok(x, z, 0.6, PATH_GAP, 1.5)) return false;
    let best: [number, number, number] | null = null;
    const a0 = this.r() * Math.PI * 2;
    for (let i = 0; i < 12; i++) {
      const a = a0 + (i / 12) * Math.PI * 2,
        dx = Math.sin(a),
        dz = Math.cos(a);
      for (let d = 2; d <= 15; d += 0.5) {
        const px = x + dx * d,
          pz = z + dz * d;
        if (!k.q.nearBuilding(px, pz, 0.15)) continue;
        if (d >= 6 && (!best || d < best[2])) best = [px - dx * 0.2, pz - dz * 0.2, d];
        break;
      }
    }
    if (!best) return false;
    const gy = this.y(x, z);
    k.put(this.P2.post, x, z, 0);
    addThinPole(x, z, 0.09, "yardLightPost", true);
    k.occ.add(x, z, 0.6);
    const wy = Math.max(gy, this.y(best[0], best[1])) + 3.3;
    k.lights(new THREE.Vector3(x, gy + 2.95, z), new THREE.Vector3(best[0], wy, best[1]), true);
    const n = Math.ceil(best[2] / 4);
    for (let s = 0; s <= n; s++) k.glow.add(x + ((best[0] - x) * s) / n, z + ((best[1] - z) * s) / n, 3.2, 0.12);
    this.count("festoons");
    return true;
  }

  private posts(pts: [number, number][], warm: boolean): void {
    const k = this.k;
    for (const [px, pz] of pts) {
      k.put(this.P2.post, px, pz, 0);
      addThinPole(px, pz, 0.09, "yardLightPost", true);
      k.occ.add(px, pz, 0.6);
    }
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i],
        [bx, bz] = pts[i + 1];
      k.lights(new THREE.Vector3(ax, this.y(ax, az) + 2.95, az), new THREE.Vector3(bx, this.y(bx, bz) + 2.95, bz), warm);
      const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 4);
      for (let s = 0; s <= n; s++) k.glow.add(ax + ((bx - ax) * s) / n, az + ((bz - az) * s) / n, 3.2, 0.12);
    }
  }

  // ------------------------------------------------------------------ (yards2) cabin-yard + plaza vignettes
  private lantern(x: number, z: number): boolean {
    if (!this.ok(x, z, 0.4, PATH_GAP, 1.2)) return false;
    const k = this.k,
      yaw = this.r() * 6;
    k.put(this.P2.lanternLite, x, z, yaw);
    k.put(this.P2.lanternGlow, x, z, yaw, { layer: "glow" });
    this.circle(x, z, 0.4, 0.6);
    this.mark(x, z, 0.5);
    k.glow.add(x, z, 2.2, 0.3);
    this.count("lanterns");
    return true;
  }
  private paintPick(): THREE.Color {
    return C(["#d12a2a", "#1f5fd1", "#2bb673", "#ff8a00"][Math.floor(this.r() * 4)]);
  }
  /** nearest door within m: [door x, z, nx, nz, distance] */
  private nearestDoor(x: number, z: number, m: number): DoorInfo | null {
    let best: DoorInfo | null = null,
      bd = m;
    for (const d of this.k.doors) {
      const dd = Math.abs(d.x - x) + Math.abs(d.z - z);
      if (dd > m * 1.5) continue;
      const e = Math.hypot(d.x - x, d.z - z);
      if (e < bd) {
        bd = e;
        best = d;
      }
    }
    return best;
  }

  private vignette2(v: Vig, x: number, z: number, yaw: number, theme: Theme): boolean {
    const k = this.k,
      r = this.r,
      P = k.P,
      Q = this.P2;
    switch (v) {
      case "tarpCar": {
        k.put(N.tarpCarProto(Math.floor(r() * 4)), x, z, yaw);
        this.box(x, z, 0.95, 2.2, yaw, 1.5);
        this.mark(x, z, NEED.tarpCar - 0.2);
        this.count("tarpCars");
        return true;
      }
      case "dryer": {
        k.put(r() < 0.5 ? Q.dryer0 : Q.dryer1, x, z, r() * 6);
        addThinPole(x, z, 0.04, "yardDryer", true);
        this.circle(x, z, 1.3, 1.9);
        this.mark(x, z, 1.6);
        this.count("clothesDryers");
        return true;
      }
      case "shovel": {
        k.put(P.snowPile, x, z, r() * 6, { s: 1.0, dy: -0.1, layer: "bank" });
        const [sx, sz] = this.at(x, z, yaw, 0.2, 1.3);
        k.put(N.shovelProto(Math.floor(r() * 4)), sx, sz, yaw + Math.PI + (r() - 0.5) * 0.5);
        this.mark(x, z, 1.9);
        // a path dug from the heap towards the nearest door: low ridges either side
        const d = this.nearestDoor(x, z, 18);
        if (d) {
          const tx = d.x + d.nx * 1.5,
            tz = d.z + d.nz * 1.5,
            len = Math.hypot(tx - x, tz - z);
          const ux = (tx - x) / len,
            uz = (tz - z) / len;
          let n = 0;
          for (let s = 2.4; s < len - 1 && n < 10; s += 2.2)
            for (const side of [-1, 1]) {
              const px = x + ux * s - uz * side * 0.95,
                pz = z + uz * s + ux * side * 0.95;
              if (!this.ok(px, pz, 0.3, PATH_GAP, 1.0)) continue;
              k.put(this.P2.bank0, px, pz, Math.atan2(uz, -ux), { s: 0.6, dy: -0.04, layer: "bank" });
              this.mark(px, pz, 0.5);
              n++;
            }
        }
        this.count("shovelHeaps");
        return true;
      }
      case "igloo": {
        k.put(Q.igloo, x, z, yaw);
        this.circle(x, z, 1.35, 1.3);
        this.mark(x, z, NEED.igloo - 0.3);
        this.count("igloos");
        return true;
      }
      case "feeder": {
        k.put(Q.feeder, x, z, yaw);
        addThinPole(x, z, 0.05, "yardFeeder", true);
        this.circle(x, z, 0.3, 2.0);
        this.mark(x, z, 0.8);
        this.count("birdFeeders");
        return true;
      }
      case "saunaHeap": {
        k.put(P.snowPile, x, z, r() * 6, { s: 1.15, dy: -0.12, layer: "bank" });
        const [bx, bz] = this.at(x, z, yaw, 0.5, 1.7);
        k.put(Q.sauna, bx, bz, yaw);
        this.mark(x, z, NEED.saunaHeap - 0.2);
        this.count("saunaHeaps");
        return true;
      }
      case "sledCover": {
        k.put(N.sledCoverProto(Math.floor(r() * 4)), x, z, yaw);
        this.box(x, z, 0.55, 1.45, yaw, 1.1);
        this.mark(x, z, NEED.sledCover - 0.2);
        this.count("coveredSnowmobiles");
        return true;
      }
      case "oldPulkka": {
        k.put(Q.drift, x, z, yaw);
        k.put(Q.pulkka, x + 0.2, z, yaw + 0.4, { dy: -0.08, paint: this.paintPick() });
        this.mark(x, z, 0.9);
        this.count("buriedPulkkas");
        return true;
      }
      case "gateLantern": {
        const d = this.nearestDoor(x, z, 25);
        if (!d) return false;
        let n = 0;
        for (const side of [-1, 1]) {
          const px = d.x + d.nx * 3.2 - d.nz * side * 2.7,
            pz = d.z + d.nz * 3.2 + d.nx * side * 2.7;
          if (this.lantern(px, pz)) n++;
        }
        return n > 0;
      }
      case "lanternPair": {
        const a = this.at(x, z, yaw, -0.8, 0),
          b = this.at(x, z, yaw, 0.8, 0);
        const n = (this.lantern(a[0], a[1]) ? 1 : 0) + (this.lantern(b[0], b[1]) ? 1 : 0);
        return n > 0;
      }
      case "heap": {
        k.put(P.snowPile, x, z, r() * 6, { s: 0.8 + r() * 0.3, dy: -0.25, layer: "bank" });
        if (r() < 0.4) k.put(N.shovelProto(Math.floor(r() * 4)), ...this.at(x, z, yaw, 0.3, 0.9), yaw + Math.PI);
        this.mark(x, z, 1.3);
        this.count("heaps");
        return true;
      }
      case "snowFamily": {
        for (const [lx, lz, s] of [
          [-0.95, 0, 1],
          [0.35, 0.25, 0.8],
          [1.25, 0.5, 0.55],
        ] as const) {
          const [sx, sz] = this.at(x, z, yaw, lx, lz);
          k.kBegin(sx, sz);
          k.put(P.snowman[Math.floor(r() * P.snowman.length)], sx, sz, yaw + (r() - 0.5) * 0.6, { s });
          this.circle(sx, sz, 0.45 * s, 1.6 * s);
          k.kEnd("snowman", 0.5 * s);
        }
        const [px, pz] = this.at(x, z, yaw, 0.2, -1.4);
        k.put(Q.pulkka, px, pz, yaw + 1.2, { paint: this.paintPick() });
        this.mark(x, z, NEED.snowFamily - 0.3);
        this.count("snowFamilies");
        return true;
      }
      case "kiosk": {
        for (let i = 0; i + 1 < this.kiosks.length; i += 2) if (Math.hypot(this.kiosks[i] - x, this.kiosks[i + 1] - z) < 90) return false;
        if (this.kiosks.length >= 16) return false;
        const id = (this.kiosks.length / 2) % KIOSK_SIGNS.length;
        k.put(N.kioskProto(id + 11), x, z, yaw);
        const sunk = this.lastSink; // the sign hangs on the kiosk, lowered with it
        this.box(x, z, 1.25, 1.05, yaw, 2.7);
        const [sx, sz] = this.at(x, z, yaw, 0, 1.06);
        k.sign("kiosk" + id, 1.9, 0.4, sx, sz, this.y(x, z) + sunk + 2.3, yaw);
        k.glow.add(...this.at(x, z, yaw, 0, 1.6), 3, 0.12);
        this.kiosks.push(x, z);
        this.mark(x, z, NEED.kiosk - 0.2);
        this.count("kiosks");
        return true;
      }
      case "sledgePile": {
        for (let i = 0; i < 3; i++) k.put(Q.pulkka, ...this.at(x, z, yaw, -0.4, 0), yaw + (r() - 0.5) * 0.3, { dy: i * 0.15, paint: this.paintPick() });
        for (const lx of [0.45, 0.95]) {
          const [sx, sz] = this.at(x, z, yaw, lx, 0.1);
          k.kBegin(sx, sz);
          k.put(P.sledge, sx, sz, yaw + (r() - 0.5) * 0.3, { paint: this.paintPick() });
          k.kEnd("sledge", 0.5);
        }
        this.circle(...this.at(x, z, yaw, -0.4, 0), 0.5, 0.5);
        this.mark(x, z, NEED.sledgePile - 0.2);
        this.count("sledgePiles");
        return true;
      }
      case "mound": {
        k.put(P.snowPile, x, z, r() * 6, { s: 2.1, dy: -0.15, layer: "bank" });
        const [px, pz] = this.at(x, z, yaw, 0, 3.6);
        k.put(Q.pulkka, px, pz, yaw + Math.PI, { paint: this.paintPick() });
        this.mark(x, z, NEED.mound - 0.3);
        this.count("slideMounds");
        return true;
      }
      case "picnicZone": {
        for (const lx of [-1.4, 1.4]) {
          const [tx, tz] = this.at(x, z, yaw, lx, 0);
          k.put(Q.picnic, tx, tz, yaw);
          this.box(tx, tz, 0.95, 0.85, yaw, 0.75);
          for (const [lz, f] of [
            [0.66, 0],
            [-0.66, Math.PI],
          ] as const) {
            const [sx, sz] = this.at(tx, tz, yaw, 0, lz);
            this.seat("picnic", sx, sz, yaw + f, 0.55, 1.8, Q.picnic, tx, tz);
          }
        }
        const [ix, iz] = this.at(x, z, yaw, 0, 1.8);
        k.kBegin(ix, iz);
        k.put(P.bin, ix, iz, yaw);
        this.circle(ix, iz, 0.3, 1.0);
        k.kEnd("bin", 0.3);
        this.mark(x, z, NEED.picnicZone - 0.3);
        this.count("picnicZones");
        return true;
      }
      case "sculpture": {
        k.put(r() < 0.5 ? Q.bear : Q.deer, x, z, yaw);
        this.circle(x, z, 0.8, 2.0);
        this.mark(x, z, NEED.sculpture - 0.2);
        this.count("snowSculptures");
        return true;
      }
    }
    void theme;
    return false;
  }

  // ------------------------------------------------------------------ (yards2) centre fill: no bare patch over ~8 x 8 m
  private inCentre(x: number, z: number): boolean {
    if (Math.hypot(x - VX, z - VZ) < CENTRE_R) return true;
    for (const [vx, vz] of this.centreVenues) if (Math.hypot(x - vx, z - vz) < VENUE_YARD_R) return true;
    return false;
  }
  private fillCentre(grids: Grid[]): void {
    const k = this.k;
    for (const v of k.f.venues) if (Math.hypot(v.door[0] - VX, v.door[1] - VZ) < 450) this.centreVenues.push([v.door[0], v.door[1]]);
    const fill: Record<string, number> = (openYardStats.fill = {});
    this.pathEdges(fill);
    this.wallDressing(fill);
    for (const g of grids) {
      const x1 = g.x0 + g.nx * CELL,
        z1 = g.z0 + g.nz * CELL;
      const far = (px: number, pz: number) => Math.hypot(Math.min(x1, Math.max(g.x0, px)) - px, Math.min(z1, Math.max(g.z0, pz)) - pz);
      if (far(VX, VZ) > CENTRE_R && !this.centreVenues.some(([vx, vz]) => far(vx, vz) < VENUE_YARD_R)) continue;
      // the centre cells (plus a margin, so distances near the rim stay right)
      const only = new Uint8Array(g.flags.length),
        mine = new Uint8Array(g.flags.length);
      let any = false;
      for (let c = 0; c < g.flags.length; c++) {
        if (!(g.flags[c] & 2)) continue;
        const [x, z] = cellXZ(g, c);
        if (this.inCentre(x, z)) {
          mine[c] = only[c] = 1;
          any = true;
        }
      }
      if (!any) continue;
      for (let c = 0; c < g.flags.length; c++) {
        if (!mine[c]) continue;
        const i = c % g.nx,
          j = (c - i) / g.nx;
        for (let dj = -4; dj <= 4; dj++)
          for (let di = -4; di <= 4; di++) {
            const ii = i + di,
              jj = j + dj;
            if (ii >= 0 && jj >= 0 && ii < g.nx && jj < g.nz) only[jj * g.nx + ii] = 1;
          }
      }
      markEmpty(g, this.input, FILL_R, only);
      let list: number[] = [];
      for (let c = 0; c < g.flags.length; c++) if (g.flags[c] & 8 && mine[c]) list.push(c);
      list.sort((a, b) => g.dO[b] - g.dO[a] || a - b); // barest first: the big compositions go in the middles
      for (let round = 0; round < 4 && list.length; round++) {
        const left: number[] = [];
        for (const c of list) {
          const [x, z] = cellXZ(g, c);
          if (k.occ.hit(x, z, FILL_R - 0.7) || k.q.obstacleNear(x, z, FILL_R - 0.7)) continue;
          const v = this.fillAt(g, c, x, z, round);
          if (v) fill[v] = (fill[v] ?? 0) + 1;
          else left.push(c);
        }
        if (left.length === list.length) break;
        list = left;
      }
    }
  }
  /** Footpaths through the plazas (venue yards, the middle of Sirkka): low ploughed banks along both edges with
   *  gaps to step through, a snow lantern every few banks. The paths themselves stay clear. */
  private pathEdges(fill: Record<string, number>): void {
    const k = this.k;
    const plaza = (x: number, z: number) => this.plaza(x, z);
    let slot = 0;
    for (const rd of k.f.roads) {
      if (rd.kind !== "path") continue;
      let acc = 0;
      for (let i = 1; i < rd.points.length; i++) {
        const [x0, z0] = rd.points[i - 1],
          [x1, z1] = rd.points[i];
        const l = Math.hypot(x1 - x0, z1 - z0);
        if (l < 0.5) continue;
        const ux = (x1 - x0) / l,
          uz = (z1 - z0) / l;
        for (let t = (BANK_STEP - acc) % BANK_STEP; t < l; t += BANK_STEP) {
          const px = x0 + ux * t,
            pz = z0 + uz * t;
          if (!plaza(px, pz)) continue;
          slot++;
          this.r = rng(Math.abs(Math.round(px * 3.1 + pz * 7.7)) + 7);
          for (const side of [-1, 1]) {
            const off = rd.width / 2 + PATH_GAP + 0.6;
            const bx = px - uz * side * off,
              bz = pz + ux * side * off;
            if ((slot + (side > 0 ? 1 : 0)) % 4 === 0) {
              if (this.lantern(bx, bz)) fill.pathLantern = (fill.pathLantern ?? 0) + 1;
              continue;
            }
            const gap = PATH_GAP;
            if (
              !this.ok(bx, bz, 0.45, gap, 1.2) ||
              !this.ok(bx + ux * 1.1, bz + uz * 1.1, 0.35, gap, 1.2) ||
              !this.ok(bx - ux * 1.1, bz - uz * 1.1, 0.35, gap, 1.2)
            )
              continue;
            k.put(side < 0 ? this.P2.bank0 : this.P2.bank1, bx, bz, Math.atan2(-uz, ux) + (this.r() - 0.5) * 0.1, {
              s: 0.8 + this.r() * 0.25,
              dy: -0.05,
              layer: "bank",
            });
            this.mark(bx, bz, 0.6);
            this.mark(bx + ux * 1.1, bz + uz * 1.1, 0.45);
            this.mark(bx - ux * 1.1, bz - uz * 1.1, 0.45);
            fill.pathBank = (fill.pathBank ?? 0) + 1;
          }
        }
        acc = (acc + l) % BANK_STEP;
      }
    }
    this.count("pathBanks", fill.pathBank ?? 0);
  }
  private plaza(x: number, z: number): boolean {
    return (
      Math.hypot(x - VX, z - VZ) < PLAZA_R ||
      this.centreVenues.some(([vx, vz]) => Math.abs(vx - x) < PLAZA_VENUE_R && Math.abs(vz - z) < PLAZA_VENUE_R && Math.hypot(vx - x, vz - z) < PLAZA_VENUE_R)
    );
  }
  /** a wall-hugging spot (0.4 - 1.1 m off the wall): free, off door lines, off footpaths and roads */
  private wallOk(x: number, z: number, r: number): boolean {
    const k = this.k;
    if (k.occ.hit(x, z, r) || k.q.obstacleNear(x, z, r) || k.q.nearBuilding(x, z, 0.15) || k.q.isOnRoad(x, z)) return false;
    if (this.onDoorLine(x, z, r) || this.ko.hit(x, z, r) || k.q.pisteAt(x, z)) return false;
    if (k.keep.hit(x, z, r) || this.onPad(x, z, r)) return false;
    let skip = -1;
    for (let i = 0; i < 2; i++) {
      const rd = k.q.nearestRoad(x, z, skip);
      if (!rd) break;
      const road = k.f.roads[rd.owner];
      // walkers use a path's full width (npc/pedestrians.ts keeps them near its edges): stay off it
      if (rd.edge < (road.kind === "path" ? 0.15 : 0.6) + r) return false;
      skip = rd.owner;
    }
    return true;
  }
  /** Plaza walls: ski racks, kick-sled parking, benches, bikes against the facades; light strings across. */
  private wallDressing(fill: Record<string, number>): void {
    const k = this.k,
      P = k.P;
    const strings: number[] = [];
    let slot = 0;
    for (const b of k.f.buildings) {
      const pts = b.points,
        n = pts.length;
      if (n < 3) continue;
      if (!this.plaza(pts[0][0], pts[0][1]) && Math.hypot(pts[0][0] - VX, pts[0][1] - VZ) > PLAZA_R + 60) continue;
      for (let i = 0; i < n; i++) {
        const [ax, az] = pts[i],
          [bx, bz] = pts[(i + 1) % n];
        const L = Math.hypot(bx - ax, bz - az);
        if (L < 3.5) continue;
        const ux = (bx - ax) / L,
          uz = (bz - az) / L;
        let nx = -uz,
          nz = ux;
        if (k.q.nearBuilding((ax + bx) / 2 + nx * 0.6, (az + bz) / 2 + nz * 0.6, 0)) {
          nx = -nx;
          nz = -nz;
        }
        for (let t = 1.8; t < L - 1.8; t += WALL_STEP) {
          const wx = ax + ux * t,
            wz = az + uz * t;
          if (!this.plaza(wx, wz)) continue;
          slot++;
          this.r = rng(Math.abs(Math.round(wx * 5.3 + wz * 11.1)) + 3);
          const r = this.r;
          // a light string across to the facade opposite (no posts: nothing on the ground)
          if (strings.length < 400 && slot % 3 === 0) {
            for (let d = 6; d <= 44; d += 1) {
              const hx = wx + nx * d,
                hz = wz + nz * d;
              if (!k.q.nearBuilding(hx, hz, 0)) continue;
              let close = false;
              for (let s = 0; s < strings.length; s += 2)
                if (Math.hypot(strings[s] - wx, strings[s + 1] - wz) < 9 || Math.hypot(strings[s] - hx, strings[s + 1] - hz) < 9) {
                  close = true;
                  break;
                }
              if (d >= 10 && !close) {
                const h0 = Math.min(4.4, Math.max(3.4, b.height * 0.6));
                const y0 = this.y(wx, wz) + h0,
                  y1 = this.y(hx, hz) + h0 - 0.3;
                k.lights(new THREE.Vector3(wx + nx * 0.15, y0, wz + nz * 0.15), new THREE.Vector3(hx - nx * 0.2, y1, hz - nz * 0.2), r() < 0.75);
                for (let s = 0; s <= Math.ceil(d / 4); s++) k.glow.add(wx + (nx * d * s) / Math.ceil(d / 4), wz + (nz * d * s) / Math.ceil(d / 4), 3.2, 0.1);
                strings.push(wx, wz, hx, hz);
                fill.crossStrings = (fill.crossStrings ?? 0) + 1;
              }
              break;
            }
          }
          // something against the wall
          const u = r();
          if (u < 0.3) continue; // rhythm: not every bay
          const yaw = Math.atan2(nx, nz);
          const at = (lx: number, off: number): [number, number] => [wx + ux * lx + nx * off, wz + uz * lx + nz * off];
          const okRow = (half: number, off: number, rr = 0.35) => [-half, 0, half].every((lx) => this.wallOk(...at(lx, off), rr));
          let what = "";
          if (u < 0.5 && okRow(0.9, 0.75)) {
            const [px, pz] = at(0, 0.75);
            k.kBegin(px, pz);
            k.put(P.skiRack[Math.floor(r() * P.skiRack.length)], px, pz, yaw);
            k.takeRack();
            this.box(px, pz, 0.85, 0.35, yaw, 1.25);
            k.kEnd("rack", 0.4, yaw, 0.8);
            what = "wallRack";
          } else if (u < 0.72 && okRow(1.5, 0.6, 0.3)) {
            for (const lx of [-0.9, 0.9]) {
              const [px, pz] = at(lx, 0.6);
              k.put(P.kickSled, px, pz, Math.atan2(ux, uz) + (r() - 0.5) * 0.1);
              k.takeable("kicksled", false);
            }
            what = "wallSleds";
          } else if (u < 0.88 && okRow(1.2, 0.7)) {
            const [px, pz] = at(-0.3, 0.7);
            k.kBegin(px, pz);
            k.put(P.benchFur, px, pz, yaw);
            this.box(px, pz, 0.9, 0.3, yaw, 0.5);
            k.kEnd("bench", 0.35, yaw, 0.85);
            const [ix, iz] = at(1.0, 0.6);
            k.kBegin(ix, iz);
            k.put(P.bin, ix, iz, yaw);
            this.circle(ix, iz, 0.3, 1.0);
            k.kEnd("bin", 0.3);
            what = "wallBench";
          } else if (okRow(1.1, 0.75)) {
            const [px, pz] = at(0, 0.75);
            k.put(P.bikeRack, px, pz, yaw);
            this.box(px, pz, 1.2, 0.28, yaw, 0.7);
            what = "wallBikes";
          }
          if (!what) continue;
          for (const lx of [-1, 0, 1]) {
            const [mx, mz] = at(lx, 0.7);
            this.mark(mx, mz, 0.6);
          }
          fill[what] = (fill[what] ?? 0) + 1;
        }
      }
    }
  }
  private near(v: string, x: number, z: number, m: number): boolean {
    const l = this.recent.get(v);
    if (l)
      for (let i = 0; i < l.length; i += 2) if (Math.abs(l[i] - x) < m && Math.abs(l[i + 1] - z) < m && Math.hypot(l[i] - x, l[i + 1] - z) < m) return true;
    return false;
  }
  private remember(v: string, x: number, z: number): void {
    const l = this.recent.get(v);
    if (l) l.push(x, z);
    else this.recent.set(v, [x, z]);
  }
  /** Something fitting for the bare cell c at (x, z); returns what was placed. */
  private fillAt(g: Grid, c: number, x: number, z: number, round: number): string | null {
    const k = this.k;
    this.r = rng(Math.abs(Math.round(x * 13.7 + z * 5.3)) + 101 + round);
    const r = this.r;
    const bare = g.dO[c];
    // 1. right beside a door -> street line: lanterns flank it (the line stays clear)
    const dl = this.nearDoorLine(x, z, 3.4);
    if (dl) {
      const [px, pz, ux, uz] = dl;
      let n = 0;
      for (const s of [-1.8, 1.8]) for (const side of [-1, 1]) if (this.lantern(px + ux * s - uz * side * 2.7, pz + uz * s + ux * side * 2.7)) n++;
      if (n) return "doorLanterns";
    }
    // 2. by a footpath / street: a low ploughed bank along its edge and a lantern
    const rd = g.dR[c] < 5 ? k.q.nearestRoad(x, z) : null;
    if (rd && rd.edge < 4.5) {
      const kind = k.f.roads[rd.owner].kind;
      let nx = -rd.dz,
        nz = rd.dx;
      if (k.q.isOnRoad(x + nx * (rd.edge + 0.6), z + nz * (rd.edge + 0.6))) {
        nx = -nx;
        nz = -nz;
      }
      const off = (kind === "path" ? PATH_GAP : ROAD_GAP) + 0.75;
      const bx = x - nx * (rd.edge - off),
        bz = z - nz * (rd.edge - off);
      let n = 0;
      const by = Math.atan2(rd.dz, -rd.dx); // the bank's long side (local x) along the road
      for (const s of [-1.5, 1.5]) {
        const px = bx + rd.dx * s,
          pz = bz + rd.dz * s;
        if (
          !this.ok(px, pz, 0.5, kind === "path" ? PATH_GAP : ROAD_GAP, 1.2) ||
          !this.ok(px + rd.dx * 1.1, pz + rd.dz * 1.1, 0.4, kind === "path" ? PATH_GAP : ROAD_GAP, 1.2) ||
          !this.ok(px - rd.dx * 1.1, pz - rd.dz * 1.1, 0.4, kind === "path" ? PATH_GAP : ROAD_GAP, 1.2)
        )
          continue;
        k.put(s < 0 ? this.P2.bank0 : this.P2.bank1, px, pz, by + (r() - 0.5) * 0.15, { s: 0.85 + r() * 0.3, dy: -0.05, layer: "bank" });
        this.mark(px, pz, 0.7);
        this.mark(px + rd.dx * 1.1, pz + rd.dz * 1.1, 0.5);
        this.mark(px - rd.dx * 1.1, pz - rd.dz * 1.1, 0.5);
        n++;
      }
      if (this.lantern(bx + rd.dx * 4 + nx * 0.6, bz + rd.dz * 4 + nz * 0.6)) n++;
      if (n) {
        this.count("pathBanks");
        return "pathEdge";
      }
    }
    // 3. against a wall: a ski-rack row, kick-sled parking, a bench + bin, or firewood
    const w = g.dB[c] < 6.5 ? this.wallNormal(x, z, 6.5) : null;
    if (w && this.wallRow(x, z, w)) return "wallRow";
    // 4. open snow: a composed vignette by size, varied by what is nearby
    const pool = bare >= 7 ? FILL_BIG : bare >= 5 ? FILL_MID : FILL_SMALL;
    const off = Math.floor(r() * pool.length);
    const yaw0 = w ? Math.atan2(w[0], w[1]) : Math.floor(r() * 4) * (Math.PI / 2) + (r() - 0.5) * 0.4;
    for (let i = 0; i < pool.length; i++) {
      const v = pool[(off + i) % pool.length];
      if (v === "fire" && this.near("fire", x, z, 30)) continue;
      if (v !== "lanternPair" && v !== "heap" && this.near(v, x, z, 28)) continue;
      const need = NEED[v];
      for (const [jx, jz] of [
        [0, 0],
        [1.5, 0],
        [-1.5, 0],
        [0, 1.5],
        [0, -1.5],
      ]) {
        const px = x + jx,
          pz = z + jz;
        if (!this.ok(px, pz, need, ROAD_GAP, WALL_BAND)) continue;
        if (this.vignette(v, px, pz, yaw0, null, "square")) {
          this.remember(v, px, pz);
          openYardStats.vignettes[v] = (openYardStats.vignettes[v] ?? 0) + 1;
          // src/things reads the boards (and hot tubs) from the list, so a board in the centre fill is readable too
          if (v === "board")
            openYardStats.list.push({ id: -1, theme: "square", x: Math.round(px), z: Math.round(pz), area: 0, vig: [v], at: [Math.round(px), Math.round(pz)] });
          return v;
        }
      }
    }
    return null;
  }
  /** unit normal pointing away from the nearest wall within m, and the distance: [nx, nz, d] */
  private wallNormal(x: number, z: number, m: number): [number, number, number] | null {
    let best: [number, number, number] | null = null;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2,
        dx = Math.sin(a),
        dz = Math.cos(a);
      for (let d = 1; d <= m; d += 0.75) {
        if (!this.k.q.nearBuilding(x + dx * d, z + dz * d, 0.1)) continue;
        if (!best || d < best[2]) best = [-dx, -dz, d];
        break;
      }
    }
    return best;
  }
  private wallRow(x: number, z: number, w: [number, number, number]): boolean {
    const k = this.k,
      r = this.r,
      P = k.P;
    const [nx, nz, d] = w;
    const cx = x - nx * (d - 2.4),
      cz = z - nz * (d - 2.4);
    const tx = nz,
      tz = -nx,
      yaw = Math.atan2(nx, nz);
    const ends = [
      [cx + tx * 1.8, cz + tz * 1.8],
      [cx - tx * 1.8, cz - tz * 1.8],
      [cx, cz],
    ];
    if (!ends.every(([px, pz]) => this.ok(px, pz, 0.6, ROAD_GAP, 1.4))) return false;
    const u = r();
    const kind = this.near("rackRow", cx, cz, 14)
      ? u < 0.5
        ? "sleds"
        : u < 0.8
          ? "bench"
          : "wood"
      : u < 0.3
        ? "rackRow"
        : u < 0.75
          ? "sleds"
          : u < 0.9
            ? "bench"
            : "wood";
    if (kind === "rackRow") {
      for (const s of [-0.9, 0.9]) {
        const px = cx + tx * s,
          pz = cz + tz * s;
        k.kBegin(px, pz);
        k.put(P.skiRack[Math.floor(r() * P.skiRack.length)], px, pz, yaw);
        k.takeRack();
        this.box(px, pz, 0.85, 0.35, yaw, 1.25);
        k.kEnd("rack", 0.4, yaw, 0.8);
      }
      this.count("skiRacks", 2);
    } else if (kind === "sleds") {
      for (const s of [-1.35, -0.45, 0.45, 1.35]) {
        if (r() < 0.15) continue;
        const px = cx + tx * s,
          pz = cz + tz * s;
        k.put(P.kickSled, px, pz, yaw + (r() - 0.5) * 0.15);
        k.takeable("kicksled", false);
      }
      this.count("kickSledParking");
    } else if (kind === "bench") {
      k.kBegin(cx, cz);
      k.put(P.benchFur, cx, cz, yaw);
      this.box(cx, cz, 0.9, 0.3, yaw, 0.5);
      k.kEnd("bench", 0.35, yaw, 0.85);
      const px = cx + tx * 1.5,
        pz = cz + tz * 1.5;
      k.kBegin(px, pz);
      k.put(P.bin, px, pz, yaw);
      this.circle(px, pz, 0.3, 1.0);
      k.kEnd("bin", 0.3);
      this.count("wallBenches");
    } else {
      k.put(this.P2.logs, cx, cz, yaw);
      this.box(cx, cz, 1.05, 0.3, yaw, 1.2);
      this.count("woodStacks");
    }
    this.remember(kind, cx, cz);
    this.mark(cx, cz, 1.6);
    return true;
  }
  /** nearest point on a door -> street line within m: [px, pz, ux, uz] */
  private nearDoorLine(x: number, z: number, m: number): [number, number, number, number] | null {
    const cx = Math.floor(x / 8),
      cz = Math.floor(z / 8);
    let best: [number, number, number, number] | null = null,
      bd = m * m;
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++) {
        const s = this.doorSegs.get((cz + j) * 100003 + cx + i);
        if (!s) continue;
        for (let t = 0; t + 3 < s.length; t += 4) {
          const ax = s[t],
            az = s[t + 1],
            dx = s[t + 2] - ax,
            dz = s[t + 3] - az;
          const l2 = dx * dx + dz * dz || 1;
          const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
          const px = ax + dx * u,
            pz = az + dz * u,
            e = (px - x) ** 2 + (pz - z) ** 2;
          if (e < bd) {
            bd = e;
            const l = Math.sqrt(l2);
            best = [px, pz, dx / l, dz / l];
          }
        }
      }
    return best;
  }

  // ------------------------------------------------------------------ car park rows
  /** Park a row of cars along a service / street road edge inside the area; returns how many. */
  private carRow(a: Area, theme: Theme): number {
    const k = this.k,
      r = this.r,
      g = a.grid;
    const inArea = new Set(a.cells);
    const cellOf = (x: number, z: number) => {
      const i = Math.floor((x - g.x0) / CELL),
        j = Math.floor((z - g.z0) / CELL);
      return i < 0 || j < 0 || i >= g.nx || j >= g.nz ? -1 : j * g.nx + i;
    };
    const roads = k.f.roads;
    // candidate bay centres: area cells 2.0 - 3.4 m from a service / street road edge
    const cand: { x: number; z: number; owner: number; dx: number; dz: number; nx: number; nz: number }[] = [];
    for (const c of a.cells) {
      const e = g.dR[c];
      if (e < 2.0 || e > 3.6) continue;
      const own = g.road[c];
      if (own < 0 || (roads[own].kind !== "service" && roads[own].kind !== "street")) continue;
      const [x, z] = cellXZ(g, c);
      const rd = k.q.nearestRoad(x, z);
      if (!rd) continue;
      // normal away from the road: (-dz, dx) or its opposite, whichever points to us
      let nx = -rd.dz,
        nz = rd.dx;
      const probe = k.q.isOnRoad(x - nx * (rd.edge + 0.5), z - nz * (rd.edge + 0.5));
      if (!probe) {
        nx = -nx;
        nz = -nz;
      }
      const bx = x + nx * (2.7 - rd.edge),
        bz = z + nz * (2.7 - rd.edge); // snap to 2.7 m off the edge
      cand.push({ x: bx, z: bz, owner: rd.owner, dx: rd.dx, dz: rd.dz, nx, nz });
    }
    if (cand.length < 4) return 0;
    const isHotel = theme === "hotel";
    const C2 = k.cars;
    const parked: [number, number][] = [];
    let n = 0,
      run = 0;
    const max = 8;
    // walk the candidates in order along the first road direction so the row is contiguous
    const d0 = cand[0];
    cand.sort((p, q) => p.x * d0.dx + p.z * d0.dz - (q.x * d0.dx + q.z * d0.dz));
    for (const c of cand) {
      if (n >= max) break;
      if (parked.some(([px, pz]) => Math.hypot(px - c.x, pz - c.z) < 2.75)) continue;
      // the whole footprint must be in this empty area, off roads, clear of doors and buildings
      let fit =
        !k.occ.hit(c.x, c.z, 1.4) &&
        !k.q.obstacleNear(c.x, c.z, 1.3) &&
        !k.q.pisteAt(c.x, c.z) &&
        !this.onDoorLine(c.x, c.z, 1.2, 1.5) &&
        !this.ko.hit(c.x, c.z, 1.4);
      for (const [lx, lz] of [
        [-1.05, -2.3],
        [1.05, -2.3],
        [-1.05, 2.3],
        [1.05, 2.3],
        [0, 0],
      ]) {
        if (!fit) break;
        const px = c.x + c.dx * lx + c.nx * lz,
          pz = c.z + c.dz * lx + c.nz * lz;
        const cc = cellOf(px, pz);
        if (lz > -2 && (cc < 0 || !inArea.has(cc))) fit = false;
        else if (k.q.nearBuilding(px, pz, 0.8)) fit = false;
        else {
          const rd = k.q.nearestRoad(px, pz, c.owner);
          if (rd && rd.edge < 1.2) fit = false;
          if (k.q.isOnRoad(px, pz) && lz > -2) fit = false;
        }
      }
      const yaw = Math.atan2(c.nx, c.nz);
      // the door ways and counter queues stay empty, and the pad lies flat enough for a parked car
      if (fit && k.keep.hitBox(c.x, c.z, yaw, PAD_HW, PAD_HL)) fit = false;
      if (fit) {
        let lo = Infinity,
          hi = -Infinity;
        for (const [lx, lz] of [
          [-PAD_HW, -PAD_HL],
          [PAD_HW, -PAD_HL],
          [-PAD_HW, PAD_HL],
          [PAD_HW, PAD_HL],
        ]) {
          const h = this.y(c.x + c.dx * lx + c.nx * lz, c.z + c.dz * lx + c.nz * lz);
          lo = Math.min(lo, h);
          hi = Math.max(hi, h);
        }
        if (hi - lo > PAD_MAX_DROP) fit = false;
      }
      if (!fit) {
        run = 0;
        continue;
      }
      run++;
      k.parkingBays.push({ x: c.x, z: c.z, dx: c.dx, dz: c.dz, nx: c.nx, nz: c.nz });
      this.addPad(c);
      takeSpot(c.x, c.z, Math.hypot(PAD_HW, PAD_HL));
      parked.push([c.x, c.z]);
      if (run % 2 === 0) {
        const px = c.x + c.nx * 2.75 + c.dx * 1.35,
          pz = c.z + c.nz * 2.75 + c.dz * 1.35;
        if (!k.q.nearBuilding(px, pz, 0.3) && !k.occ.hit(px, pz, 0.2)) {
          k.kBegin(px, pz);
          k.put(k.P.heaterPost, px, pz, yaw + Math.PI);
          k.kEnd("heater", 0.15);
        }
      }
      if (r() < 0.78) {
        const paint = C(C2.colors[Math.floor(r() * C2.colors.length)]);
        const kr = r();
        const kind = kr < 0.1 ? "van" : kr < 0.17 ? "pickup" : "car";
        let pc = paint;
        if (kind === "car") {
          const w = isHotel ? C2.styleWHotel : C2.styleW;
          const u = r();
          const style = Math.max(
            0,
            w.findIndex((q) => u < q),
          );
          const er = r();
          const extra = er < (isHotel ? 0.6 : 0.35) ? 0 : er < 0.8 ? 1 : 2;
          const base = isHotel && style === 3 ? C2.rental[Math.floor(r() * C2.rental.length)] : "#" + paint.getHexString();
          pc = C(paintForVariant(base, style + N_CAR_STYLES * extra));
        }
        const sh = kind === "car" ? vehicleShape("car", carVariant("#" + pc.getHexString())) : vehicleShape(kind, 1);
        const back = Math.max(0, sh.foot![2] - 2.35);
        const px = c.x + c.nx * back,
          pz = c.z + c.nz * back;
        // wheels on the drawn pad, and a box with the roof and bonnet heights, as the props' own parked cars
        k.put(k.P.car(kind, pc), px, pz, yaw + (r() - 0.5) * 0.1, { paint: pc, dy: C2.padDeck });
        k.takeable(kind, true);
        const parkH = kind === "van" ? 2.0 : kind === "pickup" ? 1.85 : 1.45;
        const parkCk = kind === "van" ? 2 : kind === "pickup" ? 3 : 1;
        k.q.addBox(px, pz, 0.95, 2.3, yaw, parkH, parkCk);
        k.avoid.push(c.x, c.z, 3);
        k.count(kind === "van" ? "vans" : kind === "pickup" ? "pickups" : "cars");
        n++;
      }
      k.occ.add(c.x, c.z, 1.5);
    }
    if (!n) return 0;
    // the plough's pile at the end of the row
    const [ex, ez] = parked[parked.length - 1];
    const e = cand.find((c) => c.x === ex && c.z === ez)!;
    const px = ex + e.dx * 4.2 + e.nx * 1.0,
      pz = ez + e.dz * 4.2 + e.nz * 1.0;
    if (this.ok(px, pz, 2.0, 0.6, 1.0)) {
      const s = 1.3 + r() * 0.6;
      k.put(k.P.snowPile, px, pz, r() * 6, { s, dy: -0.1, layer: "bank" });
      this.mark(px, pz, 1.9 * s);
      this.count("ploughPiles");
    }
    this.count("carParks");
    this.count("carParkCars", n);
    return n;
  }
}

const RINK_W = 16,
  RINK_D = 10,
  RINK_GATE = 2;
