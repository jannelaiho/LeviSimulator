import { wxCrowd } from "../weather/runtime";
import { venueHasTag } from "../place/venues";
import * as THREE from "three";
import { artValue } from "../art/hooks";
import type { RoadKind, VenueData, World } from "../types";
import { wadeAt } from "../fx/snowDepth";
import { IDLE_WARM_HANDS, crashPose, idlePose, drunkOverlay, stridePhase, gaitTrack, locoPose, newGait, type Gait } from "./anim";
import { shovelPose } from "../player/shovelPose";
import {
  type AllFields,
  withDecimals,
  isApres,
  isNightlife,
  lodFor,
  spawnHidden,
  streetLife,
  tierDt,
  unseen,
  unseenR,
  type Body,
  type BodyKind,
  type Ctx,
} from "./common";
import { skisOnShoulder } from "./equipment";
import type { Brawl } from "./fight";
import { bareLook, makeLook, type Outfit } from "./look";
import { speak, takePart } from "./converse";
import { newPose, type Look, type Pose } from "./rig";
import { RoadNet, type Cursor } from "./roads";
import { angDiff, clamp, hash01, Rng } from "./rng";
import { CLUB_DOOR, clubConcept } from "../sim/clubs";
import { CONGA_NPC_MAX } from "../sim/conga";
import type { Role } from "./talk";
import { noWall, OUT as WALL, slideSolidMove, wallsOf, type WallMem, type Walls } from "./walls";
import { Sitters, type SitState } from "./sitters";
import type { Visit } from "./sitSchedule";
import { smokeOverlay } from "./smoking";
import { clearHeld, npcHandPose } from "../hands/npcActs";
import { isHotTubSeat } from "../world/seats";
import { place } from "../place/index.ts";
import { dist2 } from "../sim/dist";
import { collideThin } from "../world/thinSolids";
import { boxPush } from "./boxPush";
import type { TeamWay } from "./teamWay";
import { CELL_M, Surroundings, type CarFoot, type CarSpot } from "./steerClear";

const MAX_PEDS = 260;
const SPAWN_R = 340;
const DESPAWN_R = 440;
const VILLAGE = { ...place.core };
const WALK_KINDS: RoadKind[] = ["main", "street", "path", "service"];
const KIND_W: Record<RoadKind, number> = { main: 0.7, street: 1, path: 0.9, service: 0.45, track: 0 };
const kindWeight = (k: RoadKind) => KIND_W[k];
const TRAIL = 96;
const LEAD_S = 6;
const LEAD_MAX = 160;
const TRAIL_STEP = 0.35;
/** m/s: a walker who fell behind their spot on the pavement (a wall, a fight, a spawn) hurries, never sprints */
const CATCH_UP = 2.2;
const FOLLOW_UP = 2.8;
const REJOIN = 8;

const STEP_FAR = 0.2;
/** real seconds: out of sight, a walker this old goes home and one who suits the hour takes the place */
const OUTING_S = 240;
const SHARED_DOOR_M = 9;
/** metres from the player within which walkers keep out of each other and of cars */
const APART_R = 90;
const BESIDE_CAR_M = 0.28;
const ASIDE_V = 1.5;
const STAND_ROOM_M = 0.38;
const CHAT_GAP_M = 3.6;
/** neighbours in a queue who talk with each other */
const QUEUE_TALK = 3;
/** Who is this near the middle of a runaway team's way goes out to the second distance, past the lane where cars go by, and waits there. */
const TEAM_NEAR_M = 2.1;
const TEAM_CLEAR_M = 3.4;
const TEAM_WAIT_M = 0.4;
/** m/s under which a walker counts as standing */
const STOOD = 0.1;

export interface Ped extends Body, WallMem {
  active: boolean;
  st?: SitState | null;
  sitT?: number;
  stUp?: { ox: number; oz: number; yaw: number; h: number; t: number; k0: number } | null;
  look: Look;
  seed: number;
  mode: 0 | 1 | 2;
  cur: Cursor;
  edge: number;
  inset: number;
  speed: number;
  phase: number;
  gait?: Gait;
  tx: number;
  tz: number;
  carry: boolean;
  sled: boolean;
  leader: Ped | null;
  offLat: number;
  offBack: number;
  rejoinT?: number;
  trailD: number;
  trail: Float32Array | null;
  trailN: number;
  doorT: number;
  dodge: number;
  talkT: number;
  lastVenue: number;
  moving: number;
  /** on the way out of a runaway team's way, or waiting for it to pass */
  yields: boolean;
  conga: boolean;
  guide: boolean;
  lifeT: number;
  stepAcc: number;
  pauseT: number;
  cgHX?: number;
  cgHZ?: number;
  cgR?: number;
  soc?: { x: number; z: number; spd: number; face?: boolean } | null;
  /** real seconds left to reach wayX, wayZ before they think of something else */
  wayT: number;
  wayX: number;
  wayZ: number;
  carLat: number;
  heldT: number;
  heldN: number;
  /** metres to the right of their way, to miss who or what is on it */
  aside: number;
  /** in the conga, but not out of the door yet */
  indoors: boolean;
}

type StandKind = "chat" | "bouncer" | "bartender" | "queue" | "shovel" | "angel" | "hug";
interface Stander extends Body {
  look: Look;
  hyaw?: number;
  variant: number;
  seed: number;
  drunk: number;
  skis: boolean;
  talkYaw: number;
  talkT: number;
  sk: StandKind;
  hx: number;
  hz: number;
}

const tmp = [0, 0, 0, 0];
const POS = new THREE.Vector3();
const WALL_PROBE = new THREE.Vector3();
const C = (h: string) => new THREE.Color(h);
const BLACK = C("#121316"),
  WHITE_C = C("#f2f2f2"),
  HIVIS = C("#ff7a00"),
  FLAGS = [C("#ffd400"), C("#e01e1e"), C("#1e6fe0"), C("#20c060")];

export interface PassingCars {
  /** Every vehicle in traffic within `r` metres, with its half width, front and back. */
  around(x: number, z: number, r: number, cars: CarSpot[], feet: CarFoot[]): void;
  /** How far out along (nx, nz) from (x, z) the side of a car reaches that is about to pass (px, pz) on the way (dx, dz); 0 when none comes as close as `side`. */
  reachPast(side: number, room: number, x: number, z: number, nx: number, nz: number, px: number, pz: number, dx: number, dz: number): number;
}

export class Pedestrians {
  readonly net: RoadNet;
  private peds: Ped[] = [];
  suppress: ((x: number, z: number) => boolean) | null = null;
  cars: PassingCars | null = null;
  team: TeamWay | null = null;
  private segW: Float32Array;
  private venueCur: (Cursor | null)[];
  private sharesDoor: boolean[];
  private near: number[] = [];
  private nearW: number[] = [];
  private nearSum = 0;
  private nearX = 1e9;
  private nearZ = 1e9;
  private leadX = 0;
  private leadZ = 0;
  private groups = new Map<string, Stander[]>();
  private pose = newPose();
  private rng: Rng;
  private ambientT = 3;
  private lamps: number[] = [];
  private readonly mvec = { x: 0, z: 0 };
  private congaT = 0;
  private guideT = 0;
  onAmbient: ((x: number, y: number, z: number, role: Role) => void) | null = null;
  brawl: Brawl | null = null;

  private walls: Walls;
  readonly sit: Sitters;
  private lastCtx: Ctx | null = null;
  constructor(
    private world: World,
    seed: number,
  ) {
    this.walls = wallsOf(world);
    this.rng = new Rng(seed);
    const f = world.features;
    this.net = new RoadNet(f.roads, WALK_KINDS, (ax, az, bx, bz) => this.wallAcross(ax, az, bx, bz));
    this.sit = new Sitters(world, this.walls, this.net, new Rng(seed + 17), () => this.brawl);
    this.sit.spawn = (x, z, yaw, v) => this.spawnSitter(x, z, yaw, v);
    const n = this.net.segR.length;
    this.segW = new Float32Array(n);
    for (let s = 0; s < n; s++) {
      const kind = this.net.roads[this.net.segR[s]].kind;
      let d = 1e9;
      for (const v of f.venues) d = Math.min(d, dist2(v.door[0] - this.net.segX[s], v.door[1] - this.net.segZ[s]));
      const centre = dist2(this.net.segX[s] - VILLAGE.x, this.net.segZ[s] - VILLAGE.z);
      this.segW[s] = this.net.segL[s] * KIND_W[kind] * (0.15 + 3 * Math.exp(-d / 70) + 1.2 * Math.exp(-centre / 300));
    }
    this.venueCur = f.venues.map((v) => this.net.nearest(v.door[0], v.door[1], 40));
    this.sharesDoor = f.venues.map((v, i) => f.venues.slice(0, i).some((o) => dist2(o.door[0] - v.door[0], o.door[1] - v.door[1]) < SHARED_DOOR_M));
    for (let i = 0; i < MAX_PEDS; i++) {
      const p = this.blank();
      p.stepAcc = ((i * 0.381966) % 1) * STEP_FAR;
      this.peds.push(p);
    }
  }

  private wallAcross(ax: number, az: number, bx: number, bz: number): boolean {
    const l = dist2(bx - ax, bz - az);
    let inside = 0;
    for (let d = 0; d <= l; d += 0.5) {
      WALL_PROBE.set(ax + ((bx - ax) * d) / l, 0, az + ((bz - az) * d) / l);
      inside = this.world.collide(WALL_PROBE, 0.3) ? inside + 1 : 0;
      if (inside >= 3) return true;
    }
    return false;
  }

  private headFor(p: Ped, mode: 1 | 2, x: number, z: number): void {
    p.mode = mode;
    p.tx = x;
    p.tz = z;
  }

  private wayClear(p: Ped, x: number, z: number): boolean {
    const l = dist2(x - p.x, z - p.z);
    for (let d = 0.8; d < l - 1.5; d += 0.8) {
      POS.set(p.x + ((x - p.x) * d) / l, 0, p.z + ((z - p.z) * d) / l);
      if (this.world.collide(POS, 0.3)) return false;
    }
    return true;
  }

  setLamps(xz: number[]): void {
    this.lamps = xz;
  }

  private blank(): Ped {
    return withDecimals(
      {
        active: false,
        x: 0,
        y: 0,
        z: 0,
        r: 0.35,
        h: 1.9,
        role: "tourist",
        look: makeLook(this.rng, "street"),
        seed: 0,
        mode: 0,
        cur: { r: 0, i: 0, dir: 1, t: 0 },
        edge: 1,
        inset: 0.5,
        speed: 1.3,
        phase: 0,
        yaw: 0,
        tx: 0,
        tz: 0,
        drunk: 0,
        carry: false,
        sled: false,
        kind: "person",
        leader: null,
        offLat: 0,
        offBack: 0,
        trailD: 0,
        trail: null,
        trailN: 0,
        doorT: 0,
        dodge: 0,
        talkT: 0,
        lastVenue: -1,
        moving: 1,
        conga: false,
        guide: false,
        lifeT: 0,
        stepAcc: 0,
        pauseT: 0,
        wayT: 0,
        wayX: 0,
        wayZ: 0,
        carLat: 0,
        heldT: 0,
        heldN: 0,
        aside: 0,
        yields: false,
        indoors: false,
        friends: null,
        fight: null,
        gait: undefined,
        onTalk: undefined,
        holdTalk: undefined,
        st: null,
        sitT: undefined,
        stUp: null,
        soc: null,
        rejoinT: 0,
        cgHX: undefined,
        cgHZ: undefined,
        cgR: undefined,
        ...noWall(),
        gaitUnit: undefined,
        noTalk: undefined,
        react: undefined,
        adopt: undefined,
      } satisfies AllFields<Ped>,
      ["mode", "edge", "lastVenue", "heldN", "trailN", "wallS"],
    );
  }

  get activeCount(): number {
    let n = 0;
    for (const p of this.peds) if (p.active) n++;
    return n;
  }
  get standerCount(): number {
    let n = 0;
    for (const g of this.groups.values()) n += g.length;
    return n;
  }
  get congaCount(): number {
    let n = 0;
    for (const p of this.peds) if (p.active && p.conga) n++;
    return n;
  }

  private refreshNear(c: Ctx): void {
    const vx = c.camVX ?? 0,
      vz = c.camVZ ?? 0,
      v = dist2(vx, vz);
    const lead = v > 4 ? Math.min(LEAD_MAX, v * LEAD_S) / v : 0;
    this.leadX = c.px + vx * lead;
    this.leadZ = c.pz + vz * lead;
    if (dist2(this.leadX - this.nearX, this.leadZ - this.nearZ) < 40) return;
    this.nearX = this.leadX;
    this.nearZ = this.leadZ;
    this.net.segmentsNear(this.nearX, this.nearZ, SPAWN_R, this.near);
    this.nearW.length = 0;
    let sum = 0;
    for (const s of this.near) {
      sum += this.segW[s];
      this.nearW.push(sum);
    }
    this.nearSum = sum;
  }

  private dress(p: Ped, hour: number, forceAdult = false): void {
    const r = this.rng;
    const night = isNightlife(hour);
    const day = hour >= 9 && hour < 17;
    const roll = r.next();
    p.kind = "person";
    p.sled = false;
    p.carry = false;
    p.drunk = 0;
    p.conga = false;
    p.guide = false;
    p.trailD = 0;
    p.trail = null;
    let outfit: Outfit = "street";
    let role: Role = "tourist";
    const drunkP = night ? 0.35 : hour >= 17 ? 0.12 : 0.02;
    const kidP = day && !forceAdult ? 0.12 : 0;
    if (roll < kidP) {
      p.kind = "kid";
      outfit = "kid";
      role = "kid";
      p.sled = r.chance(0.7);
    } else if (roll < kidP + drunkP) {
      role = "drunk";
      p.drunk = r.range(0.5, 1);
    } else if (day && roll < 0.42 + drunkP) {
      outfit = "ski";
      role = r.chance(0.15) ? "instructor" : "skier";
      p.carry = r.chance(0.75);
    } else if (r.chance(0.35)) {
      outfit = "local";
      role = "local";
    } else if (isApres(hour) && r.chance(0.3)) {
      role = "partier";
      outfit = r.chance(0.5) ? "ski" : "street";
    }
    p.role = role;
    p.look = makeLook(r, outfit);
    p.speed = p.kind === "kid" ? r.range(1.0, 1.35) : p.drunk! > 0 ? r.range(0.75, 1.05) : r.range(1.15, 1.55);
    if (role === "local") p.speed *= 1.08;
    p.h = 1.95 * p.look.scale;
  }

  private spawnOnRoad(p: Ped, c: Ctx, avoidNear: boolean): boolean {
    if (this.nearSum <= 0) return false;
    for (let tries = 0; tries < 6; tries++) {
      const x = this.rng.next() * this.nearSum;
      let lo = 0,
        hi = this.nearW.length - 1;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (this.nearW[m] < x) lo = m + 1;
        else hi = m;
      }
      const s = this.near[lo];
      const cur = this.net.cursorAt(s, this.rng);
      this.net.sample(cur, tmp);
      const d = dist2(tmp[0] - this.nearX, tmp[1] - this.nearZ);
      if (d > SPAWN_R) continue;
      // out of sight now and over the next few seconds of camera travel, never within 60 m
      if (avoidNear && !spawnHidden(c, tmp[0], this.world.heightAt(tmp[0], tmp[1]), tmp[1], 380, 60)) continue;
      p.cur = cur;
      p.x = tmp[0];
      p.z = tmp[1];
      return true;
    }
    return false;
  }

  private free(): Ped | null {
    for (const q of this.peds)
      if (!q.active) {
        if (q.st || q.stUp) this.sit.forget(q);
        return q;
      }
    return null;
  }

  private fromDoor(p: Ped, c: Ctx, vi: number): boolean {
    const v = this.world.features.venues[vi];
    const cur = this.venueCur[vi];
    if (!cur) return false;
    p.x = v.door[0];
    p.z = v.door[1];
    p.cur = { ...cur, dir: this.rng.chance(0.5) ? 1 : -1 };
    if (p.cur.dir === -1) {
      p.cur.i += 1;
      p.cur.t = this.net.segLen({ ...cur, dir: 1 }) - cur.t;
      if (p.cur.i >= this.net.roads[p.cur.r].n) p.cur = { ...cur };
    }
    this.net.sample(p.cur, tmp);
    this.headFor(p, 2, tmp[0], tmp[1]);
    p.lastVenue = vi;
    void c;
    return true;
  }

  private base(p: Ped): void {
    p.seed = this.rng.next() * 1000;
    p.leader = null;
    p.edge = this.rng.chance(0.5) ? 1 : -1;
    p.inset = this.rng.range(0.35, 1.1);
    p.phase = this.rng.next() * 6.28;
    p.doorT = this.rng.range(0.5, 2);
    p.dodge = 0;
    p.talkT = 0;
    p.lastVenue = -1;
    p.mode = 0;
    p.lifeT = 0;
    p.pauseT = 0;
    p.wayX = NaN;
    p.carLat = 0;
    p.heldT = 0;
    p.heldN = 0;
    p.aside = 0;
    p.yields = false;
    p.indoors = false;
    p.fight = null;
    p.friends = null;
    if (p.st || p.stUp) this.sit.forget(p);
    p.sitT = undefined;
  }

  private follower(L: Ped, c: Ctx, adult = true): Ped | null {
    const f = this.free();
    if (!f) return null;
    this.dress(f, c.hour, adult);
    this.base(f);
    f.leader = L;
    f.x = L.x;
    f.z = L.z;
    f.y = L.y;
    f.yaw = L.yaw;
    f.mode = L.mode;
    f.active = true;
    return f;
  }

  private activate(p: Ped, c: Ctx, initial: boolean): void {
    const r = this.rng;
    this.dress(p, c.hour);
    this.base(p);
    let placed = false;
    if (!initial && r.chance(0.3)) {
      const vs = this.world.features.venues;
      const vi = r.int(vs.length);
      const d = dist2(vs[vi].door[0] - c.px, vs[vi].door[1] - c.pz);
      // someone stepping out (a car at speed never sees people appear in doorways)
      if (d < SPAWN_R && d > 12 && this.doorOk(c, vs[vi].door[0], vs[vi].door[1])) placed = this.fromDoor(p, c, vi);
    }
    if (!placed && !this.spawnOnRoad(p, c, !initial)) return;
    if (this.suppress?.(p.x, p.z)) return;
    p.y = this.world.heightAt(p.x, p.z);
    p.yaw = r.next() * 6.28;
    p.active = true;
    const group: Ped[] = [p];
    if (p.kind !== "kid" && r.chance(p.drunk! > 0 ? 0.5 : 0.38)) {
      const n = r.chance(0.65) ? 1 : 2 + r.int(2);
      for (let k = 0; k < n; k++) {
        const f = this.follower(p, c);
        if (!f) break;
        if (p.drunk! > 0) {
          f.role = "drunk";
          f.drunk = r.range(0.4, 1);
        }
        f.offLat = (k % 2 === 0 ? 0.75 : -0.75) * (p.edge > 0 ? -1 : 1) * (1 + Math.floor(k / 2) * 0.2);
        f.offBack = Math.floor(k / 2) * 0.9 + r.range(-0.2, 0.3);
        f.phase = p.phase + r.range(0.5, 2.5);
        group.push(f);
      }
    } else if (p.kind === "kid" && r.chance(0.6)) {
      const f = this.follower(p, c);
      if (f) {
        f.offLat = 0.8 * (p.edge > 0 ? -1 : 1);
        f.offBack = 0.4;
        group.push(f);
      }
    }
    if (group.length > 1) for (const g of group) g.friends = group;
  }

  private doorOk(c: Ctx, x: number, z: number): boolean {
    const y = this.world.heightAt(x, z);
    if (spawnHidden(c, x, y, z, 380, 0)) return true;
    const slow = (c.camVX ?? 0) ** 2 + (c.camVZ ?? 0) ** 2 < 9;
    return slow && dist2(x - c.cam.x, z - c.cam.z) < 35;
  }

  private startTrain(c: Ctx, kind: "conga" | "guide"): void {
    const vs = this.world.features.venues;
    let vi = -1;
    if (kind === "conga") {
      let bd = 260;
      for (let i = 0; i < vs.length; i++) {
        if (vs[i].kind !== "bar" && vs[i].kind !== "club") continue;
        const d = dist2(vs[i].door[0] - c.px, vs[i].door[1] - c.pz);
        if (
          d < bd &&
          d > 15 &&
          this.venueCur[i] &&
          spawnHidden(c, vs[i].door[0], this.world.heightAt(vs[i].door[0], vs[i].door[1]), vs[i].door[1], 380, 0, 8)
        ) {
          bd = d;
          vi = i;
        }
      }
      if (vi < 0) return;
    }
    const L = this.free();
    if (!L) return;
    this.dress(L, c.hour, true);
    this.base(L);
    if (kind === "conga") {
      if (!this.fromDoor(L, c, vi)) return;
      L.conga = true;
      L.drunk = 0.4;
      L.role = "partier";
      L.speed = 0.85;
    } else {
      if (!this.spawnOnRoad(L, c, true)) return;
      L.guide = true;
      L.role = "local";
      L.look = makeLook(this.rng, "local");
      L.look.gear = this.rng.pick(FLAGS);
      L.speed = 0.95;
    }
    L.y = this.world.heightAt(L.x, L.z);
    L.active = true;
    L.trail = new Float32Array(TRAIL * 2);
    for (let i = 0; i < TRAIL; i++) {
      L.trail[i * 2] = L.x;
      L.trail[i * 2 + 1] = L.z;
    }
    L.trailN = 0;
    const n = kind === "conga" ? 9 + this.rng.int(8) : 6 + this.rng.int(6);
    const group: Ped[] = [L];
    for (let k = 0; k < n; k++) {
      const f = this.follower(L, c);
      if (!f) break;
      if (kind === "conga") {
        f.conga = true;
        f.role = this.rng.chance(0.5) ? "drunk" : "partier";
        f.drunk = this.rng.range(0.3, 0.9);
        f.trailD = (k + 1) * 0.72;
        f.offLat = 0;
        f.indoors = true;
      } else {
        f.role = "tourist";
        f.look = makeLook(this.rng, this.rng.chance(0.4) ? "ski" : "street");
        f.trailD = 1.6 + (k >> 1) * 1.05 + this.rng.range(-0.1, 0.1);
        f.offLat = (k % 2 ? 0.6 : -0.6) + this.rng.range(-0.15, 0.15);
      }
      f.phase = this.rng.next() * 6;
      group.push(f);
    }
    const out = group.filter((g) => !g.indoors);
    for (const g of out) g.friends = out;
  }

  private deactivate(p: Ped): void {
    p.active = p.indoors = false;
    p.fight = null;
    for (const q of this.peds)
      if (q.leader === p) {
        q.active = q.indoors = false;
        q.fight = null;
      }
  }

  update(c: Ctx): void {
    this.refreshNear(c);
    this.lastCtx = c;
    this.sit.update(c);
    const hour = c.hour;
    const life = streetLife(hour);
    const density = clamp(this.nearSum / 9000, 0, 1);
    const target = Math.min(MAX_PEDS, Math.round(MAX_PEDS * life * density * c.budget * wxCrowd("ped")));
    let active = 0;
    for (const p of this.peds) if (p.active) active++;
    const initial = !!c.fill && active < target;
    for (let k = 0; k < (initial ? MAX_PEDS : 4) && active < target; k++) {
      const p = this.free();
      if (!p) break;
      this.activate(p, c, initial);
      active = this.activeCount;
    }
    this.startEvents(c, hour);

    const dt = c.dt;
    this.lookRound(c);
    for (const p of this.peds) {
      if (!p.active) continue;
      const dPl = dist2(p.x - c.px, p.z - c.pz);
      const special = p.conga || p.guide;
      const dKeep = Math.min(dPl, dist2(p.x - this.leadX, p.z - this.leadZ));
      const ceded = !special && p.leader === null && !p.fight && !p.st && !!this.suppress?.(p.x, p.z);
      if (
        dKeep > DESPAWN_R ||
        ((ceded ||
          (!special &&
            !p.leader &&
            !p.fight &&
            !p.st &&
            !p.soc &&
            ((active > target + 8 && dPl > 120) || (p.lifeT > OUTING_S && dPl > 60 && p.talkT <= 0) || (p.heldN > 1 && dPl > 15)))) &&
          unseen(c, p.x, p.y, p.z))
      ) {
        this.deactivate(p);
        active = this.activeCount;
        continue;
      }
      if (p.leader) continue;
      const sdt = this.stepDt(p, dPl, !!special, dt);
      if (sdt > 0 && !this.letTeamBy(p, sdt)) this.stepWalker(c, p, dPl, !!special, sdt, hour);
    }
    if (this.pcOn) this.updatePlayerConga(c);
    for (const p of this.peds) {
      if (!p.active || !p.leader || p.fight || p.st) continue;
      const sdt = this.stepDt(p, dist2(p.x - c.px, p.z - c.pz), !!(p.conga || p.guide), dt);
      if (sdt > 0 && !this.letTeamBy(p, sdt)) this.stepFollower(c, p, p.leader, sdt);
    }

    this.keepApart(c);
    this.updateGroups(c);

    this.ambientChatter(c, dt);
  }

  private stepDt(p: Ped, dPl: number, special: boolean, dt: number): number {
    if (special || p.fight || p.st || p.talkT > 0) {
      p.stepAcc = 0;
      return dt;
    }
    return tierDt(p, dPl, dt, STEP_FAR);
  }

  private startEvents(c: Ctx, hour: number): void {
    const h = ((hour % 24) + 24) % 24;
    const nearVillage = dist2(c.px - VILLAGE.x, c.pz - VILLAGE.z) < 800;
    this.congaT -= c.dt;
    this.guideT -= c.dt;
    if (this.congaT <= 0 && h >= 0.5 && h < 2.25 && nearVillage && !this.peds.some((p) => p.active && p.conga)) {
      this.congaT = 30;
      this.startTrain(c, "conga");
    }
    if (this.guideT <= 0 && h >= 10 && h < 16 && nearVillage && !this.peds.some((p) => p.active && p.guide)) {
      this.guideT = 45;
      this.startTrain(c, "guide");
    }
  }

  /** `far`: metres of their way still to go, 0 for someone who stands. */
  private stepAside(p: Ped, x: number, z: number, fx: number, fz: number, wide: number, far: number, dt: number): void {
    const want = far > 0 && this.apart(p) ? this.round.aside(p, x, z, fx, fz, wide, p.aside, far) : 0;
    const most = ASIDE_V * dt;
    p.aside += clamp(want - p.aside, -most, most);
  }

  /** Backs out of the way of a runaway team, facing it, and stands there until it has passed. */
  private letTeamBy(p: Ped, dt: number): boolean {
    const { team } = this;
    const near = team && !team.empty && !p.fight && !p.st && !p.indoors;
    const away = near ? team.near(p.x, p.z, p.yields ? TEAM_CLEAR_M + TEAM_WAIT_M : TEAM_NEAR_M) : Infinity;
    p.yields = away < Infinity;
    if (!team || !p.yields) return false;
    const { x, z } = team.out;
    const step = clamp(TEAM_CLEAR_M - away, 0, CATCH_UP * dt);
    const x0 = p.x,
      z0 = p.z;
    if (step > 0) slideSolidMove(this.world, this.walls, p, x * step, z * step, 0.3, p.y, p, dt);
    p.y = this.world.heightAt(p.x, p.z);
    const moved = dist2(p.x - x0, p.z - z0);
    p.moving = moved / dt;
    p.yaw += angDiff(p.yaw, Math.atan2(x, z)) * Math.min(1, dt * 8);
    const size = p.look?.scale ?? 1;
    p.phase -= stridePhase(moved / size, p.moving / size);
    return true;
  }

  private stepWalker(c: Ctx, p: Ped, dPl: number, special: boolean, dt: number, hour: number): void {
    if (p.leader || p.fight || p.st) return;
    if (p.soc) {
      this.stepSocial(p, c, dt);
      return;
    }
    p.talkT -= dt;
    p.lifeT += dt;
    if (p.conga && p.lifeT > 150 && dPl > 60 && unseen(c, p.x, p.y, p.z)) {
      this.deactivate(p);
      return;
    }
    let spd = p.speed;
    if (p.talkT > 0) spd = 0;
    if (p.guide) {
      p.pauseT -= dt;
      if (p.pauseT < -25) p.pauseT = 6;
      if (p.pauseT > 0) spd = 0;
    }
    const toPx = c.px - p.x,
      toPz = c.pz - p.z;
    const fwdX = -Math.sin(p.yaw),
      fwdZ = -Math.cos(p.yaw);
    const ahead = toPx * fwdX + toPz * fwdZ;
    if (dPl < 3 && ahead > -0.5 && c.pmode === "walk") {
      spd *= clamp(dPl / 3, 0.3, 1);
      p.dodge = clamp(p.dodge + dt * 2.5, 0, 1.4);
    } else p.dodge = Math.max(0, p.dodge - dt * 0.6);

    this.mvec.x = 0;
    this.mvec.z = 0;
    if (p.mode === 0) {
      if (!this.roadMove(c, p, spd, fwdX, fwdZ, dPl, special, dt, hour)) return;
    } else if (!this.targetMove(p, spd, dt)) return;
    const { x: mx, z: mz } = this.mvec;
    const x0 = p.x,
      z0 = p.z;
    if (p.mode === 1 && Math.abs(p.tx - p.x) + Math.abs(p.tz - p.z) < 1.2) {
      p.x += mx;
      p.z += mz;
    } else slideSolidMove(this.world, this.walls, p, mx, mz, 0.3, p.y, p, dt);
    p.y = this.world.heightAt(p.x, p.z);
    if (p.mode === 0 && !special) this.tryOtherSide(p, spd, dist2(p.x - x0, p.z - z0), dt);
    const m = dist2(mx, mz);
    p.moving = dt > 0 ? m / dt : 0;
    if (m > 0.002) p.yaw += angDiff(p.yaw, Math.atan2(-mx, -mz)) * Math.min(1, dt * 8);
    if (p.talkT > 0) p.yaw += angDiff(p.yaw, Math.atan2(-(c.px - p.x), -(c.pz - p.z))) * Math.min(1, dt * 6);
    p.phase += stridePhase((p.moving * dt) / (p.look?.scale ?? 1), p.moving / (p.look?.scale ?? 1));
    if (p.trail) {
      const i = p.trailN % TRAIL;
      const lx = p.trail[i * 2],
        lz = p.trail[i * 2 + 1];
      if (dist2(p.x - lx, p.z - lz) >= TRAIL_STEP) {
        p.trailN++;
        const j = p.trailN % TRAIL;
        p.trail[j * 2] = p.x;
        p.trail[j * 2 + 1] = p.z;
      }
    }
  }

  /** Held up by a wall at this edge of the road: walk on along the other one, or, when that is no better, from a clear spot nearby. */
  private tryOtherSide(p: Ped, spd: number, moved: number, dt: number): void {
    p.heldT = spd > 0.3 && moved < 0.2 * spd * dt ? p.heldT + dt : 0;
    if (p.heldT < 3) return;
    p.heldT = 0;
    p.edge = -p.edge;
    if (++p.heldN < 2) return;
    const from = this.rng.next() * Math.PI * 2;
    for (let k = 0; k < 8; k++) {
      const a = from + (k * Math.PI) / 4;
      const x = p.x + Math.cos(a) * 9,
        z = p.z + Math.sin(a) * 9;
      if (!this.wayClear(p, x, z)) continue;
      this.headFor(p, 2, x, z);
      return;
    }
  }

  private roadMove(c: Ctx, p: Ped, spd: number, fwdX: number, fwdZ: number, dPl: number, special: boolean, dt: number, hour: number): boolean {
    const venues = this.world.features.venues;
    this.net.sample(p.cur, tmp);
    const far = dist2(tmp[0] - p.x, tmp[1] - p.z) > REJOIN + this.net.roads[p.cur.r].width / 2;
    p.rejoinT = (p.rejoinT ?? 0) - dt;
    if (far && p.rejoinT <= 0) {
      p.rejoinT = 2;
      const cur = this.net.nearest(p.x, p.z, 40);
      if (cur) {
        this.net.sample(cur, tmp);
        if (tmp[2] * fwdX + tmp[3] * fwdZ < 0) {
          cur.t = this.net.segLen(cur) - cur.t;
          cur.i++;
          cur.dir = -1;
        }
        p.cur = cur;
      }
    }
    const ok = this.net.advance(p.cur, far ? 0 : spd * dt, this.rng, kindWeight);
    // Never flip p.cur.dir again here: on a 2-point dead-end road that points the cursor past the last vertex and the position goes NaN.
    if (!ok && dPl > 80 && !special && this.rng.chance(0.5) && unseen(c, p.x, p.y, p.z)) {
      this.deactivate(p);
      return false;
    }
    this.net.sample(p.cur, tmp);
    const road = this.net.roads[p.cur.r];
    const side = Math.max(0, road.width / 2 - p.inset);
    let past = 0;
    if (!special && this.cars && dPl < 120) {
      const reach = this.cars.reachPast(side, road.width / 2 + 1.3, tmp[0], tmp[1], -tmp[3] * p.edge, tmp[2] * p.edge, p.x, p.z, tmp[2], tmp[3]);
      if (reach > side) past = reach - side;
    }
    p.carLat = past > p.carLat ? past : Math.max(past, p.carLat - dt * 0.8);
    const lat = special ? 0.3 * p.edge : (side + p.carLat) * p.edge + p.dodge * -p.edge;
    let wob = 0;
    const dr = p.drunk ?? 0;
    if (dr > 0 && !p.conga) wob = Math.sin(c.time * 0.9 + p.seed) * 0.9 * dr + Math.sin(c.time * 2.3 + p.seed) * 0.25 * dr;
    const laneX = tmp[0] - tmp[3] * (lat + wob),
      laneZ = tmp[1] + tmp[2] * (lat + wob);
    this.stepAside(p, laneX, laneZ, tmp[2], tmp[3], p.guide ? 0.6 : p.conga ? 0.25 : 0, spd > 0 ? Infinity : 0, dt);
    const tx = laneX - tmp[3] * p.aside;
    const tz = laneZ + tmp[2] * p.aside;
    const k = 1 - Math.exp(-5 * dt);
    this.mvec.x = (tx - p.x) * k;
    this.mvec.z = (tz - p.z) * k;
    const step = dist2(this.mvec.x, this.mvec.z);
    if (step > CATCH_UP * dt) {
      this.mvec.x *= (CATCH_UP * dt) / step;
      this.mvec.z *= (CATCH_UP * dt) / step;
    }
    p.doorT -= dt;
    if (p.doorT <= 0 && !special) {
      p.doorT = 1;
      for (let vi = 0; vi < venues.length; vi++) {
        const v = venues[vi];
        if (vi === p.lastVenue) continue;
        if (Math.abs(v.door[0] - p.x) > 14 || Math.abs(v.door[1] - p.z) > 14) continue;
        if (this.rng.chance(this.enterChance(v, p, hour)) && this.wayClear(p, v.door[0], v.door[1])) this.headFor(p, 1, v.door[0], v.door[1]);
        p.lastVenue = vi;
        break;
      }
    }
    return true;
  }

  private targetMove(p: Ped, spd: number, dt: number): boolean {
    const dx = p.tx - p.x,
      dz = p.tz - p.z;
    const d = dist2(dx, dz);
    if (p.tx !== p.wayX || p.tz !== p.wayZ) {
      p.wayX = p.tx;
      p.wayZ = p.tz;
      p.wayT = (1.5 * d) / p.speed + 4;
    }
    p.wayT -= (dt * spd) / p.speed;
    if (d < 0.5) {
      if (p.mode === 1) {
        this.sendInAfter(p);
        this.deactivate(p);
        return false;
      }
      p.mode = 0;
    } else if (p.wayT <= 0) {
      const cur = this.net.nearest(p.x, p.z, 40);
      if (cur) p.cur = cur;
      p.mode = 0;
      p.wayX = NaN;
    } else {
      const st = Math.min(d, spd * dt);
      const fx = dx / d,
        fz = dz / d;
      p.aside = 0;
      this.stepAside(p, p.x, p.z, fx, fz, 0, spd > 0 ? d - 0.5 : 0, Infinity);
      const l = dist2(1, p.aside);
      this.mvec.x = ((fx - fz * p.aside) / l) * st;
      this.mvec.z = ((fz + fx * p.aside) / l) * st;
    }
    return true;
  }

  private sendInAfter(L: Ped): void {
    for (const q of this.peds) {
      if (!q.active || q.leader !== L || q.fight || q.st) continue;
      q.leader = null;
      q.friends = null;
      this.headFor(q, 1, L.tx, L.tz);
    }
  }

  private stepFollower(c: Ctx, p: Ped, L: Ped, dt: number): void {
    if (!L.active) {
      p.active = p.indoors = false;
      return;
    }
    p.talkT -= dt;
    if (p.indoors) {
      if (L.trailN * TRAIL_STEP < p.trailD) return;
      p.indoors = false;
      p.friends = L.friends;
      p.friends?.push(p);
    }
    let tx: number,
      tz: number,
      fy = L.yaw;
    if (p.trailD > 0 && L.trail) {
      const back = Math.min(TRAIL - 2, Math.round(p.trailD / TRAIL_STEP));
      const i = (((L.trailN - back) % TRAIL) + TRAIL) % TRAIL;
      const j = (i + 1) % TRAIL;
      tx = L.trail[i * 2];
      tz = L.trail[i * 2 + 1];
      const dx = L.trail[j * 2] - tx,
        dz = L.trail[j * 2 + 1] - tz;
      const dl = dist2(dx, dz);
      if (dl > 1e-3) {
        fy = Math.atan2(-dx, -dz);
        tx += (-dz / dl) * p.offLat;
        tz += (dx / dl) * p.offLat;
      }
      p.aside = 0;
    } else {
      const fx = -Math.sin(L.yaw),
        fz = -Math.cos(L.yaw);
      const rx = Math.cos(L.yaw),
        rz = -Math.sin(L.yaw);
      const file = Math.min(1, L.carLat * 2);
      const lat = p.offLat * (1 - file),
        back = file > 0 ? p.offBack + (0.9 * Math.max(1, L.friends?.indexOf(p) ?? 1) - p.offBack) * file : p.offBack;
      tx = L.x + rx * lat - fx * back;
      tz = L.z + rz * lat - fz * back;
      this.stepAside(p, tx, tz, fx, fz, 0, L.moving > STOOD ? Infinity : 0, dt);
      tx -= fz * p.aside;
      tz += fx * p.aside;
    }
    const k = 1 - Math.exp(-(p.conga ? 8 : 4) * dt);
    let mx = (tx - p.x) * k,
      mz = (tz - p.z) * k;
    const fm = dist2(mx, mz),
      cap = (L === this.pcLead ? FOLLOW_UP : CATCH_UP) * dt;
    if (fm > cap) {
      mx *= cap / fm;
      mz *= cap / fm;
    }
    if (L === this.pcLead) {
      // a conga's recruits never go through a wall
      POS.set(p.x + mx, 0, p.z + mz);
      if (this.world.collide(POS, 0.3)) {
        mx = POS.x - p.x;
        mz = POS.z - p.z;
      }
    }
    slideSolidMove(this.world, this.walls, p, mx, mz, 0.3, p.y, p, dt);
    p.y = this.world.heightAt(p.x, p.z);
    p.moving = Math.max(L.moving * 0.9, dt > 0 ? dist2(mx, mz) / dt : 0);
    if (p.talkT > 0) p.yaw += angDiff(p.yaw, Math.atan2(-(c.px - p.x), -(c.pz - p.z))) * Math.min(1, dt * 6);
    else if (p.guide === false && L.guide && L.pauseT > 0) p.yaw += angDiff(p.yaw, Math.atan2(-(L.x - p.x), -(L.z - p.z))) * Math.min(1, dt * 3);
    else p.yaw += angDiff(p.yaw, fy + (p.conga ? 0 : Math.sin(c.time * 0.3 + p.seed) * 0.35)) * Math.min(1, dt * 5);
    p.phase += stridePhase((p.moving * dt) / (p.look?.scale ?? 1), p.moving / (p.look?.scale ?? 1));
  }

  private ambientChatter(c: Ctx, dt: number): void {
    this.ambientT -= dt;
    if (this.ambientT <= 0 && this.onAmbient) {
      this.ambientT = this.rng.range(3, 8);
      let best: Body | null = null,
        bd = 18;
      for (const g of this.groups.values())
        for (const s of g) {
          const d = dist2(s.x - c.px, s.z - c.pz);
          if (d < bd && d > 2.5 && this.rng.chance(0.5)) {
            bd = d;
            best = s;
          }
        }
      for (const p of this.peds) {
        if (!p.active || p.indoors) continue;
        const d = dist2(p.x - c.px, p.z - c.pz);
        if (d < bd && d > 2.5 && this.rng.chance(p.conga ? 0.8 : 0.3)) {
          bd = d;
          best = p;
        }
      }
      if (best && best.role) {
        if ((best as Ped).conga)
          c.say(this.rng.pick(["Na na na na na na na NA!", "CONGA!", "Kippis! Hep!", "Left, right, KICK!"]), best.x, best.y + best.h + 0.3, best.z, true);
        else if ((best as Ped).guide)
          c.say(
            this.rng.pick(["…and this is where the reindeer cross!", "Follow the flag, please!", "Next stop: sauna!"]),
            best.x,
            best.y + best.h + 0.3,
            best.z,
            true,
          );
        else if ((best as Stander).sk === "angel") c.say("*swish swish* Look, I'm an angel!", best.x, best.y + 1, best.z, true);
        else if ((best as Stander).sk === "hug")
          c.say(this.rng.pick(["You're my best friend, lamp.", "Don't leave me, pole…"]), best.x, best.y + best.h + 0.3, best.z, true);
        else this.onAmbient(best.x, best.y + best.h, best.z, best.role);
      }
    }
  }

  private enterChance(v: VenueData, p: Ped, hour: number): number {
    if (p.kind === "kid") return 0.05;
    const night = isNightlife(hour),
      apres = isApres(hour);
    switch (v.kind) {
      case "bar":
      case "club":
        return night || apres ? ((p.drunk ?? 0) > 0 ? 0.6 : 0.4) : hour > 12 ? 0.15 : 0.03;
      case "restaurant":
      case "cafe":
        return hour > 11 && hour < 22 ? 0.25 : 0.05;
      case "hotel":
        return 0.2;
      case "rental":
        return hour > 8 && hour < 17 ? 0.3 : 0;
      default:
        return 0.15;
    }
  }

  private groupCount(v: VenueData, hour: number, vi: number): number {
    const h = Math.floor(hour);
    const night = isNightlife(hour),
      apres = isApres(hour);
    const r = hash01(vi, h, 7);
    switch (v.kind) {
      case "club":
        return night ? 3 + Math.floor(r * 3) : apres ? 2 + Math.floor(r * 2) : h >= 18 ? 1 + Math.floor(r * 2) : 0;
      case "bar":
        return apres ? 3 + Math.floor(r * 2) : night ? 2 + Math.floor(r * 3) : h >= 12 && h < 22 ? 1 + Math.floor(r * 2) : 0;
      case "restaurant":
      case "cafe":
        return h >= 11 && h < 23 ? (r < 0.6 ? 1 + Math.floor(r * 2) : 0) : 0;
      case "hotel":
        return h >= 8 && h < 24 ? (r < 0.6 ? 1 : 0) : 0;
      case "rental":
        return h >= 9 && h < 16 ? 2 : 0;
      default:
        return r < 0.3 && h >= 10 && h < 20 ? 1 : 0;
    }
  }

  private updateGroups(c: Ctx): void {
    const venues = this.world.features.venues;
    const hour = c.hour;
    const h = Math.floor(hour);
    const hh = ((hour % 24) + 24) % 24;
    const want = new Set<string>();
    const lateNight = hh >= 0 && hh < 4;
    for (let vi = 0; vi < venues.length; vi++) {
      const v = venues[vi];
      const d = dist2(v.door[0] - c.px, v.door[1] - c.pz);
      if (d > 270 || this.sharesDoor[vi]) continue;
      const n = Math.round(this.groupCount(v, hour, vi) * (0.5 + 0.5 * c.budget));
      for (let g = 0; g < n; g++) want.add(`chat:${vi}:${g}:${h}`);
      const club = v.kind === "club",
        bar = v.kind === "bar";
      if ((club && (hh >= 21 || hh < 4)) || (bar && (hh >= 22 || hh < 3))) want.add(`bouncer:${vi}:0:${h}`);
      if (club && (hh >= 22 || hh < 3)) want.add(`queue:${vi}:0:${h}`);
      if (bar && hh >= 12 && hh < 20 && hash01(vi, 3) < 0.7) want.add(`bartender:${vi}:0:0`);
      if ((v.kind === "hotel" || v.kind === "restaurant" || v.kind === "shop") && hh >= 7 && hh < 16 && hash01(vi, h, 5) < 0.4) want.add(`shovel:${vi}:0:${h}`);
      if ((club || bar) && lateNight) {
        if (hash01(vi, h, 9) < 0.6) want.add(`angel:${vi}:0:${h}`);
        if (hash01(vi, h, 11) < 0.35) want.add(`angel:${vi}:1:${h}`);
      }
    }
    if (lateNight && this.lamps.length) {
      let n = 0;
      for (let i = 0; i < this.lamps.length && n < 3; i += 2) {
        const lx = this.lamps[i],
          lz = this.lamps[i + 1];
        if (Math.abs(lx - c.px) > 200 || Math.abs(lz - c.pz) > 200) continue;
        if (hash01(i, h, 13) < 0.06) {
          want.add(`hug:${i}:0:${h}`);
          n++;
        }
      }
    }
    for (const [k, g] of this.groups) {
      if (want.has(k) || g.some((s) => s.fight)) continue;
      if (c.fill || g.every((s) => dist2(s.x - c.cam.x, s.z - c.cam.z) > 390 || unseen(c, s.x, s.y, s.z))) this.groups.delete(k);
    }
    for (const k of want) if (!this.groups.has(k) && (c.fill || this.groupSpotHidden(c, k))) this.groups.set(k, this.settle(this.makeGroup(k, hour)));
    for (const g of this.groups.values())
      for (const s of g) {
        s.talkT -= c.dt;
        if (s.fight) continue;
        const target = s.talkT > 0 ? Math.atan2(-(c.px - s.x), -(c.pz - s.z)) : s.yaw;
        s.talkYaw += angDiff(s.talkYaw, target) * Math.min(1, c.dt * 5);
        const dx = s.hx - s.x,
          dz = s.hz - s.z;
        const d = dist2(dx, dz);
        if (d > 0.1) {
          const st = Math.min(d, 1.4 * c.dt);
          s.x += (dx / d) * st;
          s.z += (dz / d) * st;
          if (this.walls.pushOut(s.x, s.z, 0.3)) {
            s.x = WALL.x;
            s.z = WALL.z;
          }
          s.y = this.world.heightAt(s.x, s.z);
          s.talkYaw = Math.atan2(-dx, -dz);
        }
      }
  }

  private groupSpotHidden(c: Ctx, key: string): boolean {
    const i = key.indexOf(":");
    const kind = key.slice(0, i),
      vi = Number(key.slice(i + 1, key.indexOf(":", i + 1)));
    let x: number,
      z: number,
      r = 16;
    if (kind === "hug") {
      x = this.lamps[vi];
      z = this.lamps[vi + 1];
      r = 1;
    } else {
      const v = this.world.features.venues[vi];
      if (!v) return true;
      x = v.door[0];
      z = v.door[1];
    }
    if (x === undefined || z === undefined) return true;
    return unseenR(c, x, this.world.heightAt(x, z), z, 380, r);
  }

  private stander(r: Rng, x: number, z: number, yaw: number, look: Look, sk: StandKind, role: Role, extra: Partial<Stander> = {}): Stander {
    const s: Stander = {
      x,
      y: this.world.heightAt(x, z),
      z,
      r: 0.38,
      h: 1.95 * look.scale,
      role,
      look,
      yaw,
      talkYaw: yaw,
      variant: 0,
      seed: r.next() * 100,
      drunk: 0,
      skis: false,
      talkT: 0,
      sk,
      hx: x,
      hz: z,
      hyaw: yaw,
      kind: "person",
      fight: null,
      friends: null,
      ...extra,
    };
    s.onTalk = () => {
      s.talkT = 6;
    };
    s.holdTalk = (t) => {
      s.talkT = Math.max(s.talkT, t);
    };
    return s;
  }

  private atDoor(v: VenueData, out: number, side: number, rad: number): THREE.Vector3 {
    let ox = v.door[0] - v.x,
      oz = v.door[1] - v.z;
    const ol = dist2(ox, oz) || 1;
    ox /= ol;
    oz /= ol;
    POS.set(v.door[0] + ox * out - oz * side, 0, v.door[1] + oz * out + ox * side);
    for (let k = 0; k < 3; k++) this.world.collide(POS, rad);
    return POS;
  }

  private onCarRoad(x: number, z: number): boolean {
    for (const s of this.net.segmentsNear(x, z, 80)) {
      const road = this.net.roads[this.net.segR[s]];
      if (road.kind !== "main" && road.kind !== "street") continue;
      const i = this.net.segI[s] * 2;
      const ax = road.pts[i],
        az = road.pts[i + 1];
      const dx = road.pts[i + 2] - ax,
        dz = road.pts[i + 3] - az;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
      if (dist2(x - ax - dx * t, z - az - dz * t) < road.width / 2 + 1) return true;
    }
    return false;
  }

  /** x, z pairs of the chatting groups 0 to g, the same on every screen; NaN where the yard has no room for one more. */
  private chatSpots(vi: number, g: number, h: number): number[] {
    const v = this.world.features.venues[vi];
    const bar = v.kind === "bar",
      club = v.kind === "club";
    const taken: number[] = [],
      out: number[] = [];
    let p: THREE.Vector3;
    if (bar) taken.push((p = this.atDoor(v, 4, 3.5, 1.2)).x, p.z);
    if (bar || club) taken.push((p = this.atDoor(v, 1.3, -1.4, 0.4)).x, p.z);
    if (club) for (let side = 2.2; side < 15; side += 2.5) taken.push((p = this.atDoor(v, 2, side, 0.3)).x, p.z);
    for (let i = 0; i <= g; i++) {
      const r = new Rng(Math.floor(hash01(vi, i * 31 + 5, h) * 1e9));
      const way = i % 2 ? 1 : -1;
      const back = r.range(2.8, 4) + (i > 2 ? 2.5 : 0);
      let x = NaN,
        z = NaN;
      for (let k = 0; k < 10; k++) {
        const side = i === 0 && k === 0 ? r.range(-1.5, 1.5) : (k % 2 ? -way : way) * (3 + i * 2.2 + (k >> 1) * 1.8);
        p = this.atDoor(v, back + (k > 5 ? 3 : 0), side, 1.6);
        let free = true;
        for (let q = 0; q < taken.length; q += 2) if (dist2(taken[q] - p.x, taken[q + 1] - p.z) < CHAT_GAP_M) free = false;
        if (!free || this.onCarRoad(p.x, p.z)) continue;
        x = p.x;
        z = p.z;
        taken.push(x, z);
        break;
      }
      out.push(x, z);
    }
    return out;
  }

  /** Nobody of a crowd stands in a wall, a thing in the yard or the road. */
  private settle(group: Stander[]): Stander[] {
    let n = 0;
    for (const s of group) {
      if (s.sk !== "hug") {
        POS.set(s.x, 0, s.z);
        this.world.collide(POS, STAND_ROOM_M);
        if (collideThin(POS, STAND_ROOM_M)) this.world.collide(POS, STAND_ROOM_M);
        s.x = s.hx = POS.x;
        s.z = s.hz = POS.z;
        s.y = this.world.heightAt(s.x, s.z);
        if (this.onCarRoad(s.x, s.z)) continue;
      }
      group[n++] = s;
    }
    group.length = n;
    return group;
  }

  private makeGroup(key: string, hour: number): Stander[] {
    const [kind, vis, gs, hs] = key.split(":");
    const vi = Number(vis),
      g = Number(gs),
      h = Number(hs);
    const r = new Rng(Math.floor(hash01(vi, g * 31 + kind.length, h) * 1e9));
    const out: Stander[] = [];
    if (kind === "hug") {
      const lx = this.lamps[vi],
        lz = this.lamps[vi + 1];
      const a = r.next() * 6.28;
      const x = lx + Math.cos(a) * 0.3,
        z = lz + Math.sin(a) * 0.3;
      const look = makeLook(r, "street");
      out.push(this.stander(r, x, z, Math.atan2(-(lx - x), -(lz - z)), look, "hug", "drunk", { drunk: 1 }));
      return out;
    }
    const v = this.world.features.venues[vi];
    let ox = v.door[0] - v.x,
      oz = v.door[1] - v.z;
    const ol = dist2(ox, oz) || 1;
    ox /= ol;
    oz /= ol;
    const tx = -oz,
      tz = ox;
    const outYaw = Math.atan2(-ox, -oz);
    const place = (out: number, side: number, rad = 0.6) => this.atDoor(v, out, side, rad);
    const night = isNightlife(hour),
      apres = isApres(hour);
    switch (kind) {
      case "bouncer": {
        const p = place(1.3, -1.4, 0.4);
        const look = makeLook(r, "local");
        look.jacket = BLACK;
        look.pants = BLACK;
        look.hat = BLACK;
        look.hatType = 0;
        look.scale = 1.16;
        look.bulk = 1.3;
        out.push(this.stander(r, p.x, p.z, outYaw, look, "bouncer", "bouncer", { kind: "bouncer", variant: 2, r: 0.5 }));
        return out;
      }
      case "bartender": {
        const p = place(4, 3.5, 1.2);
        const look = makeLook(r, "street");
        look.jacket = BLACK;
        look.scarf = WHITE_C;
        look.hatType = 0;
        out.push(this.stander(r, p.x, p.z, outYaw, look, "bartender", "bartender", { variant: 1 }));
        const fx = -Math.sin(outYaw),
          fz = -Math.cos(outYaw);
        for (let i = 0; i < 1 + r.int(3); i++) {
          const lat = (i - 1) * 0.8;
          const x = p.x + fx * 1.6 + -fz * lat,
            z = p.z + fz * 1.6 + fx * lat;
          const lk = makeLook(r, r.chance(0.6) ? "ski" : "street");
          out.push(this.stander(r, x, z, outYaw + Math.PI, lk, "chat", "partier", { variant: 1, drunk: r.range(0, 0.5) }));
        }
        for (const s of out) s.friends = out;
        return out;
      }
      case "queue": {
        const club = v.kind === "club" && !venueHasTag(v.id, "arena") ? clubConcept(v.name, v.id) : null;
        const n = Math.round((6 + r.int(11)) * (club ? CLUB_DOOR[club].queue : 1));
        for (let i = 0; i < n; i++) {
          const p = place(1.8 + (i % 2) * 0.55, 2.2 + i * 0.75, 0.3);
          const look = makeLook(r, r.chance(0.2) ? "local" : "street");
          if (club === "techno" && r.chance(0.85)) look.jacket = look.pants = look.hat = C("#0e0e10");
          out.push(
            this.stander(r, p.x + r.range(-0.1, 0.1), p.z, Math.atan2(tx, tz) + r.range(-0.4, 0.4), look, "queue", r.chance(0.4) ? "drunk" : "partier", {
              variant: r.pick([0, 2, IDLE_WARM_HANDS, 1, 4]),
              drunk: r.chance(0.5) ? r.range(0.2, 0.8) : 0,
            }),
          );
        }
        for (const s of out) s.friends = out;
        return out;
      }
      case "shovel": {
        const chats = this.chatSpots(vi, 1, h);
        let p = place(4.5, r.range(-5, 5), 0.8);
        const inWay = () => this.onCarRoad(p.x, p.z) || chats.some((x, i) => !(i % 2) && dist2(x - p.x, chats[i + 1] - p.z) < 2.6);
        for (let k = 0; k < 12 && inWay(); k++) p = place(k < 6 ? 5.5 + k : 1.5 + (k - 6) * 0.5, r.range(-6, 6), 0.8);
        if (this.onCarRoad(p.x, p.z)) return out;
        const look = makeLook(r, "local");
        look.jacket = HIVIS;
        look.gear = C("#2a5aa8");
        look.hatType = r.chance(0.5) ? 2 : 0;
        const drawn = artValue("snowShoveller", look);
        if (drawn !== look) look.drawnAs = drawn;
        out.push(this.stander(r, p.x, p.z, outYaw + r.range(-1, 1), look, "shovel", "local"));
        return out;
      }
      case "angel": {
        const p = place(8 + r.range(0, 4), (g ? 1 : -1) * r.range(5, 11), 1);
        const look = makeLook(r, "street");
        out.push(this.stander(r, p.x, p.z, r.next() * 6.28, look, "angel", "drunk", { drunk: 1, h: 0.6 }));
        return out;
      }
    }
    const spots = this.chatSpots(vi, g, h);
    const cx = spots[g * 2],
      cz = spots[g * 2 + 1];
    if (Number.isNaN(cx)) return out;
    const party = (v.kind === "bar" || v.kind === "club") && (night || apres);
    const n = v.kind === "rental" ? 2 + r.int(3) : 2 + r.int(party ? 6 : 3);
    const base = r.next() * 6.28;
    for (let i = 0; i < n; i++) {
      const a = base + (i / n) * Math.PI * 2 + r.range(-0.25, 0.25);
      const rad = 0.55 + n * 0.12 + r.range(0, 0.25);
      const x = cx + Math.cos(a) * rad,
        z = cz + Math.sin(a) * rad;
      const yaw = Math.atan2(-(cx - x), -(cz - z)) + r.range(-0.3, 0.3);
      const drunk = party && r.chance(night ? 0.55 : 0.3) ? r.range(0.3, 1) : 0;
      const ski = v.kind === "rental" || (apres && r.chance(0.6));
      const role: Role = drunk > 0.5 ? "drunk" : party ? "partier" : v.kind === "rental" ? "skier" : r.chance(0.4) ? "local" : "tourist";
      const look = makeLook(r, ski ? "ski" : role === "local" ? "local" : "street");
      out.push(
        this.stander(r, x, z, yaw, look, "chat", role, {
          variant: party ? (r.chance(0.65) ? 1 : 0) : r.pick([0, 0, 2, 3, IDLE_WARM_HANDS]),
          drunk,
          skis: v.kind === "rental" || (ski && r.chance(0.5)),
        }),
      );
    }
    for (const s of out) s.friends = out;
    return out;
  }

  /** phantom head of the player's conga (never in this.peds): it stands where the player is and lays the trail */
  private pcLead: Ped | null = null;
  private pcOn = false;
  private pcT = 0;
  private pcList: Ped[] = [];
  private pcLX = NaN;
  private pcLZ = 0;
  pcOffset = 0;
  pcCap = CONGA_NPC_MAX;
  pcMood = 0.5;
  onConga: ((ev: "join" | "leave", b: Body, why: "joined" | "far" | "stop") => void) | null = null;
  private pcTail = { x: 0, z: 0, d: 0, leader: null as unknown };

  leadConga(on: boolean): void {
    if (on === this.pcOn) return;
    this.pcOn = on;
    this.pcLX = NaN;
    if (!on) {
      for (const p of this.pcList) this.pcRelease(p, "stop");
      this.pcList.length = 0;
      return;
    }
    if (!this.pcLead) {
      const L = this.blank();
      L.trail = new Float32Array(TRAIL * 2);
      L.conga = true;
      this.pcLead = L;
    }
    const L = this.pcLead;
    L.active = true;
    L.trailN = 0;
    L.moving = 0;
    L.guide = false;
    L.pauseT = 0;
    this.pcT = 1.5;
  }
  get congaFollowers(): number {
    return this.pcList.length;
  }

  congaHeads(x: number, z: number, maxD: number, out: { ped: unknown; x: number; y: number; z: number; seed: number }[]): number {
    let n = 0;
    for (const L of this.peds) {
      if (!L.active || !L.conga || L.leader || !L.trail || L === this.pcLead) continue;
      if (Math.abs(L.x - x) > maxD || Math.abs(L.z - z) > maxD) continue;
      const o = out[n] ?? (out[n] = { ped: null, x: 0, y: 0, z: 0, seed: 0 });
      o.ped = L;
      o.x = L.x;
      o.y = L.y;
      o.z = L.z;
      o.seed = Math.round(L.seed * 1000);
      if (++n >= 4) break;
    }
    return n;
  }

  congaTail(x: number, z: number, maxD: number): { x: number; z: number; d: number; leader: unknown } | null {
    let best: Ped | null = null,
      bd = maxD,
      bD = 0,
      bx = 0,
      bz = 0;
    for (const L of this.peds) {
      if (!L.active || !L.conga || L.leader || !L.trail || L === this.pcLead) continue;
      if (Math.abs(L.x - x) > maxD + 30 || Math.abs(L.z - z) > maxD + 30) continue;
      let tail: Ped = L,
        td = 0;
      for (const q of this.peds) if (q.active && q.leader === L && q.trailD > td) (tail = q), (td = q.trailD);
      const d = dist2(tail.x - x, tail.z - z);
      if (d < bd) (bd = d), (best = L), (bD = td), (bx = tail.x), (bz = tail.z);
    }
    if (!best) return null;
    const o = this.pcTail;
    o.x = bx;
    o.z = bz;
    o.d = bD;
    o.leader = best;
    return o;
  }

  congaTrailAt(leader: unknown, d: number, out: number[]): boolean {
    const L = leader as Ped;
    if (!L || !L.active || !L.trail || !this.peds.includes(L)) return false;
    const f = Math.min(TRAIL - 3, d / TRAIL_STEP);
    const b = Math.floor(f),
      u = f - b;
    const i = (((L.trailN - b) % TRAIL) + TRAIL) % TRAIL,
      j = (((L.trailN - b - 1) % TRAIL) + TRAIL) % TRAIL;
    const ax = L.trail[i * 2],
      az = L.trail[i * 2 + 1],
      bx = L.trail[j * 2],
      bz = L.trail[j * 2 + 1];
    out[0] = ax + (bx - ax) * u;
    out[1] = az + (bz - az) * u;
    const dx = ax - bx,
      dz = az - bz;
    out[2] = dist2(dx, dz) > 1e-3 ? Math.atan2(-dx, -dz) : L.yaw;
    return true;
  }

  private updatePlayerConga(c: Ctx): void {
    const L = this.pcLead!;
    const dt = c.dt;
    if (Number.isNaN(this.pcLX)) {
      for (let i = 0; i < TRAIL; i++) {
        L.trail![i * 2] = c.px;
        L.trail![i * 2 + 1] = c.pz;
      }
      L.trailN = 0;
      this.pcLX = c.px;
      this.pcLZ = c.pz;
    }
    const mv = dist2(c.px - this.pcLX, c.pz - this.pcLZ);
    L.moving = dt > 0 ? L.moving + (mv / dt - L.moving) * Math.min(1, dt * 6) : L.moving;
    this.pcLX = L.x = c.px;
    this.pcLZ = L.z = c.pz;
    L.y = c.py;
    L.yaw = c.pyaw;
    const tr = L.trail!;
    for (let guard = 0; guard < 8; guard++) {
      const i = L.trailN % TRAIL;
      const lx = tr[i * 2],
        lz = tr[i * 2 + 1];
      const d = dist2(L.x - lx, L.z - lz);
      if (d < TRAIL_STEP) break;
      const k = TRAIL_STEP / d;
      L.trailN++;
      const j = L.trailN % TRAIL;
      tr[j * 2] = lx + (L.x - lx) * k;
      tr[j * 2 + 1] = lz + (L.z - lz) * k;
    }
    let n = 0;
    for (let i = 0; i < this.pcList.length; i++) {
      const p = this.pcList[i];
      if (!p.active || p.leader !== L) continue;
      const far = dist2(c.px - (p.cgHX ?? p.x), c.pz - (p.cgHZ ?? p.z)) > (p.cgR ?? 50);
      if (far && !p.fight) {
        this.pcRelease(p, "far");
        continue;
      }
      this.pcList[n++] = p;
      const want = this.pcOffset + 0.85 + (n - 1) * 0.72;
      p.trailD += clamp(want - p.trailD, -1.2 * dt, 1.2 * dt);
    }
    this.pcList.length = n;
    this.pcT -= dt;
    if (this.pcT > 0 || n >= this.pcCap || dt <= 0) return;
    this.pcT = this.rng.range(0.9, 1.8);
    const back = Math.min(TRAIL - 3, (this.pcOffset + 0.85 + n * 0.72) / TRAIL_STEP);
    const ti = (((L.trailN - Math.round(back)) % TRAIL) + TRAIL) % TRAIL;
    const tx = tr[ti * 2],
      tz = tr[ti * 2 + 1];
    const keen = (r: Role | null, drunk: number) =>
      this.pcMood *
      (r === "partier" ? 1.5 : r === "drunk" ? 1.7 : r === "local" ? 0.35 : r === "skier" || r === "instructor" ? 0.7 : r === "kid" ? 0 : 1) *
      (0.45 + drunk);
    let pick: Ped | Stander | null = null,
      pw = 0;
    for (const p of this.peds) {
      if (!p.active || p.conga || p.guide || p.fight || p.kind !== "person" || p.mode !== 0 || p.sled) continue;
      if (p.friends && p.friends[0] === p && p.friends.length > 1) continue;
      const d = dist2(p.x - tx, p.z - tz);
      if (d > 11) continue;
      const w = keen(p.role, p.drunk ?? 0) * (1.3 - d / 11) * this.rng.next() * (p.soc ? 4 : 1);
      if (w > pw) (pw = w), (pick = p);
    }
    for (const g of this.groups.values())
      for (const s of g) {
        if (s.fight || (s.sk !== "chat" && s.sk !== "queue") || s.skis) continue;
        const d = dist2(s.x - tx, s.z - tz);
        if (d > 11) continue;
        const w = keen(s.role, s.drunk) * 1.2 * (1.3 - d / 11) * this.rng.next();
        if (w > pw) (pw = w), (pick = s);
      }
    if (!pick || !this.rng.chance(clamp(pw * 1.6, 0, 0.85))) return;
    let p: Ped;
    if ((pick as Stander).sk) {
      const s = pick as Stander;
      let f = this.free();
      if (!f) {
        for (const q of this.peds)
          if (q.active && !q.conga && !q.guide && !q.leader && !q.fight && !q.friends && dist2(q.x - c.px, q.z - c.pz) > 120 && unseen(c, q.x, q.y, q.z)) {
            this.deactivate(q);
            f = q;
            break;
          }
      }
      if (!f) return;
      for (const g of this.groups.values()) {
        const k = g.indexOf(s);
        if (k >= 0) {
          g.splice(k, 1);
          break;
        }
      }
      f.x = s.x;
      f.z = s.z;
      f.y = s.y;
      f.yaw = s.talkYaw;
      f.h = s.h;
      f.r = 0.35;
      f.look = s.look;
      f.role = s.role;
      f.drunk = s.drunk;
      f.kind = "person";
      f.seed = s.seed;
      f.mode = 0;
      f.carry = f.sled = f.guide = false;
      f.trail = null;
      f.talkT = 0;
      f.lifeT = 0;
      f.fight = null;
      f.friends = null;
      f.aside = 0;
      f.onTalk = f.holdTalk = undefined;
      f.active = true;
      p = f;
    } else {
      p = pick as Ped;
      if (p.friends) {
        const k = p.friends.indexOf(p);
        if (k >= 0) p.friends.splice(k, 1);
        p.friends = null;
      }
    }
    if (p.st) this.sit.standNow(p, p.st);
    p.leader = L;
    p.conga = true;
    p.offLat = 0;
    p.trailD = Math.max(this.pcOffset + 0.85 + n * 0.72, 0.85);
    p.cgHX = p.x;
    p.cgHZ = p.z;
    p.cgR = this.rng.range(35, 70);
    p.speed = 0.85;
    this.pcList.push(p);
    this.onConga?.("join", p, "joined");
  }

  private pcRelease(p: Ped, why: "far" | "stop"): void {
    if (!p.active) return;
    p.leader = null;
    p.conga = false;
    p.trailD = 0;
    p.friends = null;
    p.lifeT = 0;
    p.dodge = 0;
    const vs = this.world.features.venues;
    let door = -1,
      dd = 22;
    for (let i = 0; i < vs.length; i++) {
      const d = dist2(vs[i].door[0] - p.x, vs[i].door[1] - p.z);
      if (d < dd) (dd = d), (door = i);
    }
    const cur = door < 0 || this.rng.chance(0.4) ? this.net.nearest(p.x, p.z, 40) : null;
    if (cur) {
      p.cur = cur;
      p.mode = 0;
      p.edge = this.rng.chance(0.5) ? 1 : -1;
    } else if (door >= 0) {
      p.mode = 1;
      p.tx = vs[door].door[0];
      p.tz = vs[door].door[1];
      p.lastVenue = door;
    } else {
      p.mode = 1;
      p.tx = p.cgHX ?? p.x;
      p.tz = p.cgHZ ?? p.z;
    }
    this.onConga?.("leave", p, why);
  }

  socialIsPed(b: Body): b is Ped {
    return this.peds.includes(b as Ped);
  }
  socialClaim(b: Body): Ped | null {
    const p = b as Ped;
    if (!this.socialIsPed(b) || !p.active || p.conga || p.guide || p.fight || p.sled || p.kind !== "person") return null;
    if (p.friends && p.friends.length > 1 && p.friends[0] === p) return null;
    if (p.st) this.sit.standNow(p, p.st);
    if (p.friends) {
      const k = p.friends.indexOf(p);
      if (k >= 0) p.friends.splice(k, 1);
      p.friends = null;
    }
    p.leader = null;
    p.trailD = 0;
    p.mode = 0;
    p.talkT = 0;
    p.soc = { x: p.x, z: p.z, spd: 0, face: true };
    return p;
  }
  socialRelease(p: Ped, door?: { x: number; z: number } | null): void {
    p.soc = null;
    if (!p.active) return;
    p.lifeT = 0;
    p.dodge = 0;
    const cur = door ? null : this.net.nearest(p.x, p.z, 40);
    if (cur) {
      p.cur = cur;
      p.mode = 0;
      p.edge = this.rng.chance(0.5) ? 1 : -1;
    } else {
      this.headFor(p, 1, door ? door.x : p.x + this.rng.range(-40, 40), door ? door.z : p.z + this.rng.range(-40, 40));
    }
  }
  socialVanish(p: Ped): void {
    p.soc = null;
    if (p.active) this.deactivate(p);
  }
  socialRevive(x: number, z: number, who: { look: Look; role: Role | null; drunk: number; h: number; seed: number }): Ped | null {
    const f = this.free();
    if (!f) return null;
    this.base(f);
    f.look = who.look;
    f.role = who.role;
    f.drunk = who.drunk;
    f.h = who.h;
    f.r = 0.35;
    f.seed = who.seed;
    f.kind = "person";
    f.x = x;
    f.z = z;
    f.y = this.world.heightAt(x, z);
    f.carry = f.sled = f.guide = f.conga = false;
    f.trail = null;
    f.trailD = 0;
    f.speed = 1.3;
    f.onTalk = f.holdTalk = undefined;
    f.soc = { x, z, spd: 0, face: true };
    f.active = true;
    return f;
  }
  private stepSocial(p: Ped, c: Ctx, dt: number): void {
    const t = p.soc!;
    p.talkT -= dt;
    p.lifeT += dt;
    const dx = t.x - p.x,
      dz = t.z - p.z;
    const d = dist2(dx, dz);
    let mx = 0,
      mz = 0;
    if (d > 0.25 && t.spd > 0) {
      const st = Math.min(d, t.spd * dt);
      mx = (dx / d) * st;
      mz = (dz / d) * st;
    }
    slideSolidMove(this.world, this.walls, p, mx, mz, 0.3, p.y, p, dt);
    p.y = this.world.heightAt(p.x, p.z);
    const m = dist2(mx, mz);
    p.moving = dt > 0 ? m / dt : 0;
    if (m > 0.002) p.yaw += angDiff(p.yaw, Math.atan2(-mx, -mz)) * Math.min(1, dt * 8);
    else if (t.face || p.talkT > 0) p.yaw += angDiff(p.yaw, Math.atan2(-(c.px - p.x), -(c.pz - p.z))) * Math.min(1, dt * 4);
    p.phase += stridePhase((p.moving * dt) / (p.look?.scale ?? 1), p.moving / (p.look?.scale ?? 1));
  }

  spawnSitter(x: number, z: number, yaw: number, v: Visit): Ped | null {
    const c = this.lastCtx;
    if (!c) return null;
    let p = this.free();
    if (!p) {
      let bd = 60;
      for (const q of this.peds) {
        if (!q.active || q.st || q.leader || q.conga || q.guide || q.fight || q.friends) continue;
        const d = dist2(q.x - c.px, q.z - c.pz);
        if (d > bd && unseen(c, q.x, q.y, q.z)) (bd = d), (p = q);
      }
      if (!p) return null;
      this.deactivate(p);
      if (p.st || p.stUp) this.sit.forget(p);
    }
    const r = new Rng(v.seed);
    p.kind = v.role === "kid" ? "kid" : "person";
    p.sled = false;
    p.carry = false;
    p.drunk = v.drunk;
    p.conga = false;
    p.guide = false;
    p.trailD = 0;
    p.trail = null;
    p.role = v.role;
    p.look = makeLook(r, v.outfit);
    p.speed = p.kind === "kid" ? r.range(1.0, 1.35) : v.drunk > 0 ? r.range(0.75, 1.05) : r.range(1.15, 1.55);
    p.h = 1.95 * p.look.scale;
    this.base(p);
    p.seed = r.next() * 1000;
    p.x = x;
    p.z = z;
    p.y = this.world.heightAt(x, z);
    p.yaw = yaw;
    const cur = this.net.nearest(x, z, 60) ?? this.net.nearest(x, z, 300);
    if (cur) p.cur = cur;
    p.mode = 2;
    p.tx = x;
    p.tz = z;
    p.moving = 0;
    p.active = true;
    return p;
  }
  shareable(fn: (p: Ped) => void): void {
    for (const p of this.peds) if (p.active && !p.st && !p.stUp && !p.fight && !p.conga && !p.guide && !p.trail) fn(p);
  }

  adopt(x: number, z: number, yaw: number, look: Look): Ped | null {
    const c = this.lastCtx;
    const p = this.free();
    if (!c || !p) return null;
    this.base(p);
    p.kind = "person";
    p.role = "tourist";
    p.sled = false;
    p.carry = false;
    p.drunk = 0;
    p.conga = false;
    p.guide = false;
    p.trailD = 0;
    p.trail = null;
    p.look = look;
    p.h = 1.95 * look.scale;
    p.speed = this.rng.range(1.15, 1.5);
    p.x = x;
    p.z = z;
    p.y = this.world.heightAt(x, z);
    p.yaw = yaw;
    const cur = this.net.nearest(x, z, 40) ?? this.net.nearest(x, z, 300);
    if (!cur) return null;
    {
      this.net.sample(cur, tmp);
      if (tmp[2] * -Math.sin(yaw) + tmp[3] * -Math.cos(yaw) < 0) {
        const t = this.net.segLen(cur) - cur.t;
        cur.i += cur.dir;
        cur.dir = -cur.dir as 1 | -1;
        cur.t = Math.max(0, t);
      }
      p.cur = cur;
      p.mode = 0;
    }
    p.moving = 0;
    p.active = true;
    return p;
  }

  handOff(p: Ped): void {
    for (const q of this.peds)
      if (q.active && q.leader === p) {
        q.leader = null;
        const cur = this.net.nearest(q.x, q.z, 40) ?? this.net.nearest(q.x, q.z, 300);
        if (cur) {
          q.cur = cur;
          q.mode = 0;
        } else q.active = false;
      }
    if (p.friends) {
      const i = p.friends.indexOf(p);
      if (i >= 0) p.friends.splice(i, 1);
    }
    p.friends = null;
    p.active = false;
    p.fight = null;
  }

  private sitterLook(p: Ped): Look {
    return p.st?.phase === 2 && isHotTubSeat(p.st.seat) ? bareLook(p.look) : p.look;
  }

  private readonly round = new Surroundings();
  private readonly strangers: Body[] = [];
  private readonly me: Body = { x: 0, y: 0, z: 0, yaw: 0, r: 0.35, h: 1.9, role: null };
  private aroundX = 0;
  private aroundZ = 0;
  private listed = 0;

  private apart(p: Body): boolean {
    return Math.abs(p.x - this.aroundX) <= APART_R && Math.abs(p.z - this.aroundZ) <= APART_R;
  }

  private lookRound(c: Ctx): void {
    this.aroundX = c.px;
    this.aroundZ = c.pz;
    const round = this.round;
    round.clear();
    for (const p of this.peds) if (p.active && !p.fight && !p.indoors && this.apart(p)) round.add(p, true);
    for (const p of this.peds) if (p.active && p.fight && p.fight.mode !== "air" && this.apart(p)) round.add(p, false);
    for (const g of this.groups.values()) for (const s of g) if (s.fight?.mode !== "air" && this.apart(s)) round.add(s, false);
    for (const b of this.strangers) if (this.apart(b)) round.add(b, false);
    if (c.pmode === "walk") {
      this.me.x = c.px;
      this.me.y = c.py;
      this.me.z = c.pz;
      round.add(this.me, false);
    }
    round.done();
    this.cars?.around(c.px, c.pz, APART_R, round.cars, round.feet);
  }

  /** Notes who else is out, once all have moved: everybody in `bodies` but the walkers and the crowds. */
  meet(bodies: readonly Body[]): void {
    let n = 0;
    for (let i = this.listed; i < bodies.length; i++) {
      const b = bodies[i];
      if (b.role !== "driver" && !("vmax" in b)) this.strangers[n++] = b;
    }
    this.strangers.length = n;
  }

  private keepApart(c: Ctx): void {
    if (c.dt <= 0) return;
    const round = this.round;
    const k = 1 - Math.exp(-14 * c.dt);
    for (let i = 0; i < round.movable; i++) {
      const p = round.bodies[i] as Ped;
      if (!p.active) continue;
      const gx = Math.floor(p.x / CELL_M),
        gz = Math.floor(p.z / CELL_M);
      for (let ix = gx - 1; ix <= gx + 1; ix++)
        for (let iz = gz - 1; iz <= gz + 1; iz++)
          for (let j = round.first(ix, iz); j >= 0; j = round.after(j, ix, iz)) if (j > i) this.part(p, round.bodies[j], j < round.movable, k);
      this.leaveCars(p);
      this.leavePosts(p);
    }
  }

  private part(p: Ped, b: Body, walks: boolean, k: number): void {
    if (Math.abs(p.y - b.y) > 1.5) return;
    const q = b as Ped;
    if (walks && !q.active) return;
    const min = (p.r + Math.min(b.r, 0.9)) * (walks && p.conga && q.conga ? 0.7 : 0.9);
    const dx = b.x - p.x,
      dz = b.z - p.z;
    const d2 = dx * dx + dz * dz;
    if (d2 >= min * min) return;
    const d = Math.sqrt(d2);
    const nx = d < 1e-4 ? Math.cos(p.seed) : dx / d,
      nz = d < 1e-4 ? Math.sin(p.seed) : dz / d;
    const gives = walks && !(q.st && q.st.phase > 0);
    const m = (min - d) * k * (gives ? 0.5 : 1);
    this.nudge(p, -nx * m, -nz * m);
    if (gives) this.nudge(q, nx * m, nz * m);
  }

  private leaveCars(p: Ped): void {
    if (p.st && p.st.phase > 0) return;
    const { cars, feet } = this.round;
    for (let i = 0; i < cars.length; i++) {
      const v = cars[i];
      if (Math.abs(p.x - v.x) > 8 || Math.abs(p.z - v.z) > 8) continue;
      POS.set(p.x, 0, p.z);
      if (!boxPush(POS, v.x, v.z, v.yaw, feet[i], BESIDE_CAR_M, v.v)) continue;
      const out = Math.min(1, 0.12 / dist2(POS.x - p.x, POS.z - p.z));
      this.nudge(p, (POS.x - p.x) * out, (POS.z - p.z) * out);
    }
  }

  private leavePosts(p: Ped): void {
    POS.set(p.x, 0, p.z);
    if (!collideThin(POS, 0.2)) return;
    const out = Math.min(1, 0.12 / (dist2(POS.x - p.x, POS.z - p.z) || 1));
    const mx = (POS.x - p.x) * out,
      mz = (POS.z - p.z) * out;
    // slides round: pushed straight back, somebody who walks at a post would stay there
    const side = mz * Math.sin(p.yaw) - mx * Math.cos(p.yaw) >= 0 ? 0.8 : -0.8;
    this.nudge(p, mx - mz * side, mz + mx * side);
  }

  private nudge(p: Ped, mx: number, mz: number): void {
    if (!Number.isFinite(mx + mz)) return;
    if (p.st && p.st.phase > 0) return;
    // never nudged into (or out through) a building: a ped at a door just isn't moved this frame
    POS.set(p.x + mx, 0, p.z + mz);
    if (this.world.collide(POS, 0.3)) return;
    p.x += mx;
    p.z += mz;
    p.y = this.world.heightAt(p.x, p.z);
  }

  render(c: Ctx): void {
    for (const p of this.peds) if (p.active && !p.indoors) this.renderPed(c, p);
    for (const g of this.groups.values()) for (const s of g) this.renderGroupMember(c, s);
    this.listed = c.bodies.length;
  }

  private bindTalk(p: Ped): void {
    const pp = p;
    p.onTalk = () => {
      pp.talkT = 5;
      if (pp.leader) pp.leader.talkT = 5;
      for (const q of this.peds) if (q.leader === pp) q.talkT = 5;
    };
    p.holdTalk = (t) => {
      pp.talkT = Math.max(pp.talkT, t);
      if (pp.leader) pp.leader.talkT = Math.max(pp.leader.talkT, t);
      for (const q of this.peds) if (q.leader === pp) q.talkT = Math.max(q.talkT, t);
    };
  }

  private renderPed(c: Ctx, p: Ped): void {
    const pose = this.pose;
    const B = this.brawl;
    if (!p.onTalk) this.bindTalk(p);
    c.bodies.push(p);
    c.obstacles.push(p.x, p.z);
    const lod = lodFor(c, p.x, p.y, p.z);
    if (lod < 0) return;
    if (p.st && p.st.phase > 0) {
      const gs = p.look?.scale ?? 1;
      if (c.dt > 0) gaitTrack((p.gait ??= newGait(p.phase)), p.x / gs, p.z / gs, p.yaw, c.dt, 0, 2.2);
      this.sit.pose(p, pose, c, lod);
      const hand = npcHandPose(p, pose);
      const look = this.sitterLook(p);
      c.batch.add(p.x, p.y, p.z, p.yaw, pose, look, lod);
      if (hand) clearHeld(pose);
      return;
    }
    if (B && B.pose(p, pose, c.time)) {
      const k = p.stUp ? this.sit.upBlend(p, pose, c) : 0;
      c.batch.add(p.x + (p.stUp?.ox ?? 0) * k, p.y, p.z + (p.stUp?.oz ?? 0) * k, p.yaw, pose, p.look, lod);
      return;
    }
    if (p.stUp) p.stUp = null;
    this.walkerPose(c, p, lod);
  }

  private walkerPose(c: Ctx, p: Ped, lod: number): void {
    const pose = this.pose;
    const dr = p.drunk ?? 0;
    const gsc = p.look?.scale ?? 1;
    const g = (p.gait ??= newGait(p.phase));
    // (shoves / separation make a few quick steps, never a sprint: speed capped)
    if (c.dt > 0) gaitTrack(g, p.x / gsc, p.z / gsc, p.yaw, c.dt, wadeAt(p.x, p.z), 2.2, p.y / gsc);
    if (lod >= 2) idlePose(pose, c.time, 5, p.seed);
    else {
      locoPose(pose, g, c.time, p.guide ? 0 : dr > 0 ? 1 : 5, p.seed);
      if (p.talkT > 0 && g.speed < STOOD) speak(pose, c.time, p.seed);
    }
    if (dr > 0) drunkOverlay(pose, dr * (p.conga ? 0.4 : 1), c.time, p.seed);
    if (p.conga) {
      const beat = c.time * 2.2 + (p.trailD || 0) * 0.3;
      pose.shL = pose.shR = 1.35;
      pose.elbowL = pose.elbowR = 0.35;
      pose.armOutL = pose.armOutR = -0.12;
      pose.torsoRoll = Math.sin(beat * Math.PI) * 0.15;
      pose.rootRoll += Math.sin(beat * Math.PI) * 0.06;
      const kick = Math.max(0, Math.sin(beat * Math.PI * 0.5)) ** 8;
      if (Math.floor(beat / 2) % 2 === 0) pose.legOutL += kick * 0.7;
      else pose.legOutR += kick * 0.7;
      if (!p.leader) {
        pose.shL = 2.6 + Math.sin(c.time * 6) * 0.3;
        pose.shR = 2.6 - Math.sin(c.time * 6) * 0.3;
      }
    } else if (p.guide) {
      pose.flag = true;
      pose.shR = 2.9 + (p.pauseT > 0 ? Math.sin(c.time * 4) * 0.25 : 0);
      pose.elbowR = 0.15;
      pose.armOutR = 0.36;
    } else if (p.carry) {
      skisOnShoulder(pose);
    } else if (p.sled) {
      pose.sled = true;
      pose.shR = 0.25;
      pose.elbowR = 0.2;
    } else smokeOverlay(p, pose, c, lod);
    const hand = npcHandPose(p, pose);
    c.batch.add(p.x, p.y, p.z, p.yaw, pose, p.look, lod);
    if (hand) clearHeld(pose);
  }

  private renderGroupMember(c: Ctx, s: Stander): void {
    const pose = this.pose;
    const B = this.brawl;
    c.bodies.push(s);
    const lod = lodFor(c, s.x, s.y, s.z);
    if (s.sk === "bartender" && lodFor(c, s.hx, s.y, s.hz) >= 0) c.batch.addCounter(s.hx, this.world.heightAt(s.hx, s.hz), s.hz, s.hyaw ?? s.yaw);
    if (lod < 0) return;
    if (B && B.pose(s, pose, c.time)) {
      c.batch.add(s.x, s.y, s.z, s.yaw, pose, s.look, lod);
      return;
    }
    const yaw = this.groupPose(c, s, lod);
    const hand = npcHandPose(s, pose);
    c.batch.add(s.x, s.y, s.z, yaw, pose, s.look, lod);
    if (hand) clearHeld(pose);
  }

  private company(s: Stander, pose: Pose, t: number): void {
    if (s.talkT > 0) speak(pose, t, s.seed);
    else if (s.friends) {
      const at = s.friends.indexOf(s);
      const most = s.sk === "queue" ? QUEUE_TALK : s.friends.length;
      const from = at - (at % most);
      takePart(pose, t, (s.friends[from] as Stander).seed, s.friends, from, Math.min(most, s.friends.length - from), at - from, s.talkYaw, s.seed);
    }
  }

  private groupPose(c: Ctx, s: Stander, lod: number): number {
    const pose = this.pose;
    let yaw = s.talkYaw;
    switch (s.sk) {
      case "angel": {
        crashPose(pose, 0, c.time, 0);
        const w = (1 + Math.sin(c.time * 3 + s.seed)) / 2;
        pose.armOutL = pose.armOutR = 0.3 + w * 1.6;
        pose.shL = pose.shR = 0.2;
        pose.legOutL = pose.legOutR = 0.08 + w * 0.4;
        pose.hipL = pose.hipR = 0;
        pose.kneeL = pose.kneeR = 0.05;
        pose.rootY = 0.12;
        break;
      }
      case "hug": {
        idlePose(pose, c.time, 0, s.seed);
        drunkOverlay(pose, 0.6, c.time, s.seed);
        pose.shL = pose.shR = 1.3;
        pose.armOutL = pose.armOutR = -0.3;
        pose.elbowL = pose.elbowR = 1.1;
        pose.torsoPitch = 0.2;
        pose.headYaw = 0.9;
        pose.headPitch = 0.1;
        pose.rootRoll = Math.sin(c.time * 0.8 + s.seed) * 0.1;
        yaw = s.yaw + Math.sin(c.time * 0.5 + s.seed) * 0.4;
        break;
      }
      case "shovel": {
        idlePose(pose, c.time, 0, s.seed);
        shovelPose(pose, (c.time * 0.7 + s.seed) % 1, s.look.scale, s.look.bulk);
        break;
      }
      case "bouncer":
        idlePose(pose, c.time, 2, s.seed);
        pose.crouch = 0;
        pose.headYaw *= 0.4;
        break;
      case "bartender":
        idlePose(pose, c.time, 1, s.seed);
        pose.counter = true;
        pose.shR = 0.9 + Math.max(0, Math.sin(c.time * 0.6 + s.seed)) * 0.4;
        pose.elbowR = 1.0;
        break;
      default: {
        const warmingWithGear = s.variant === IDLE_WARM_HANDS && (s.skis || s.look.bare);
        const calm = warmingWithGear || s.variant === 0 || s.talkT > 0;
        idlePose(pose, c.time, calm ? 5 : s.variant, s.seed);
        if (s.drunk > 0) drunkOverlay(pose, s.drunk * 0.8, c.time, s.seed);
        if (s.skis) {
          skisOnShoulder(pose);
          pose.cup = false;
        }
        if (lod < 2) this.company(s, pose, c.time);
        if (!s.skis && (s.sk === "chat" || s.sk === "queue")) smokeOverlay(s, pose, c, lod);
      }
    }
    return yaw;
  }
}

export type { BodyKind };
