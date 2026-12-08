/**
 * Village life: pedestrians walking the street edges, going in and out of venue doors, groups
 * chatting outside bars and clubs, club queues and bouncers at night, outdoor bar staff, snow
 * shovellers, kids with sledges, skiers carrying skis, a guided tourist group with a flag, and late
 * at night: drunks making snow angels, hugging lamp posts, and a conga line between the bars.
 */
import { wxCrowd } from "../weather/runtime"; // (wx) (season) crowds follow the weather and the season
import * as THREE from "three";
import type { RoadKind, VenueData, World } from "../types";
import { crashPose, idlePose, drunkOverlay, stridePhase, gaitTrack, locoPose, newGait, type Gait } from "./anim"; // (gait) Gait driver
import { isApres, isNightlife, lodFor, spawnHidden, streetLife, unseen, unseenR, type Body, type BodyKind, type Ctx } from "./common"; // (popin) spawnHidden, unseenR
import type { Brawl } from "./fight";
import { bareLook, makeLook, type Outfit } from "./look";
import { newPose, type Look } from "./rig";
import { RoadNet, type Cursor } from "./roads";
import { angDiff, clamp, hash01, Rng } from "./rng";
import { CLUB_DOOR, clubConcept } from "../sim/clubs"; // (clubs) per-club door queues
import type { Role } from "./talk";
import { OUT as WALL, slideSolidMove, wallsOf, type WallMem, type Walls } from "./walls"; // (navcol) collision for every walker
import { Sitters, type SitState } from "./sitters"; // (npcsit) walkers sit on the outdoor seats
import type { Visit } from "./sitSchedule"; // (npcsit2)
import { smokeOverlay } from "./smoking"; // (bum2)
import { clearHeld, npcHandPose } from "../hands/npcActs";
import { isHotTubSeat } from "../world/seats";

const MAX_PEDS = 260;
const SPAWN_R = 340;
const DESPAWN_R = 440;
const VILLAGE = { x: -1450, z: -1800 };
const WALK_KINDS: RoadKind[] = ["main", "street", "path", "service"];
const KIND_W: Record<RoadKind, number> = { main: 0.7, street: 1, path: 0.9, service: 0.45, track: 0 };
const kindWeight = (k: RoadKind) => KIND_W[k];
const TRAIL = 96;
/** (popin) seconds of camera travel the spawn ring leads by (capped at LEAD_MAX m): a fast car finds people ahead, beyond draw distance */
const LEAD_S = 6;
const LEAD_MAX = 160;
const TRAIL_STEP = 0.35;

export interface Ped extends Body, WallMem {
  /** Debug: bare state of the look last submitted to the character batch. */
  renderedLookBare?: boolean;
  // (npcsit) exported for src/npc/sitters.ts
  active: boolean;
  /** (npcsit) seat being walked to / sat on (src/npc/sitters.ts), the next look round for one, the jump-up blend */
  st?: SitState | null;
  sitT?: number;
  stUp?: { ox: number; oz: number; yaw: number; h: number; t: number; k0: number } | null;
  look: Look;
  seed: number;
  /** 0 walking the network, 1 heading into a door, 2 coming out of a door */
  mode: 0 | 1 | 2;
  cur: Cursor;
  edge: number;
  inset: number;
  speed: number;
  phase: number;
  /** (gait) render-side locomotion driver (src/npc/anim.ts Gait): speed spring + phase from the actual displacement */
  gait?: Gait;
  tx: number;
  tz: number;
  carry: boolean;
  sled: boolean;
  leader: Ped | null;
  offLat: number;
  offBack: number;
  /** >0: follow the leader's breadcrumb trail this far back */
  trailD: number;
  trail: Float32Array | null;
  trailN: number;
  doorT: number;
  dodge: number;
  talkT: number;
  lastVenue: number;
  moving: number;
  /** special: conga line member / tour guide (flag) / tourist in a guided group */
  conga: boolean;
  guide: boolean;
  lifeT: number;
  pauseT: number;
  /** (conga) in the player's conga: where it joined from (drops out when the head leads it too far away) + how far */
  cgHX?: number;
  cgHZ?: number;
  cgR?: number;
  /** (social) walking with the player (src/social/npcs.ts sets the point to walk to every frame; null = normal life) */
  soc?: { x: number; z: number; spd: number; face?: boolean } | null;
}

type StandKind = "chat" | "bouncer" | "bartender" | "queue" | "shovel" | "angel" | "hug";
interface Stander extends Body {
  look: Look;
  /** facing at its post (the outdoor bar counter keeps it) */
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
const C = (h: string) => new THREE.Color(h);
const BLACK = C("#121316"),
  WHITE_C = C("#f2f2f2"),
  HIVIS = C("#ff7a00"),
  FLAGS = [C("#ffd400"), C("#e01e1e"), C("#1e6fe0"), C("#20c060")];

export class Pedestrians {
  readonly net: RoadNet;
  private peds: Ped[] = [];
  private segW: Float32Array;
  private venueCur: (Cursor | null)[];
  private near: number[] = [];
  private nearW: number[] = [];
  private nearSum = 0;
  private nearX = 1e9;
  private nearZ = 1e9;
  /** (popin) spawn-ring centre: the player, led ahead along the camera's velocity when moving fast (see LEAD_S) */
  private leadX = 0;
  private leadZ = 0;
  private groups = new Map<string, Stander[]>();
  private pose = newPose();
  private rng: Rng;
  private ambientT = 3;
  private lamps: number[] = [];
  private congaT = 0;
  private guideT = 0;
  onAmbient: ((x: number, y: number, z: number, role: Role) => void) | null = null;
  brawl: Brawl | null = null;

  /** (navcol) building footprints for NPC collision (src/npc/walls.ts) */
  private walls: Walls;
  /** (npcsit) walkers sitting on benches / chairs (src/npc/sitters.ts) */
  readonly sit: Sitters;
  private lastCtx: Ctx | null = null;
  constructor(
    private world: World,
    seed: number,
  ) {
    this.walls = wallsOf(world);
    this.rng = new Rng(seed);
    const f = world.features;
    this.net = new RoadNet(f.roads, WALK_KINDS);
    this.sit = new Sitters(world, this.walls, this.net, new Rng(seed + 17), () => this.brawl); // (npcsit)
    this.sit.spawn = (x, z, yaw, v) => this.spawnSitter(x, z, yaw, v); // (npcsit2) scheduled sitters
    const n = this.net.segR.length;
    this.segW = new Float32Array(n);
    for (let s = 0; s < n; s++) {
      const kind = this.net.roads[this.net.segR[s]].kind;
      let d = 1e9;
      for (const v of f.venues) d = Math.min(d, Math.hypot(v.door[0] - this.net.segX[s], v.door[1] - this.net.segZ[s]));
      const centre = Math.hypot(this.net.segX[s] - VILLAGE.x, this.net.segZ[s] - VILLAGE.z);
      this.segW[s] = this.net.segL[s] * KIND_W[kind] * (0.15 + 3 * Math.exp(-d / 70) + 1.2 * Math.exp(-centre / 300));
    }
    this.venueCur = f.venues.map((v) => this.net.nearest(v.door[0], v.door[1], 40));
    for (let i = 0; i < MAX_PEDS; i++) this.peds.push(this.blank());
  }

  /** Street lamp positions (x, z pairs) for drunks to hug. */
  setLamps(xz: number[]): void {
    this.lamps = xz;
  }

  private blank(): Ped {
    return {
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
      pauseT: 0,
      friends: null,
      fight: null,
    };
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
    // (popin) the ring follows the lead point (== the player on foot)
    const vx = c.camVX ?? 0,
      vz = c.camVZ ?? 0,
      v = Math.hypot(vx, vz);
    const lead = v > 4 ? Math.min(LEAD_MAX, v * LEAD_S) / v : 0;
    this.leadX = c.px + vx * lead;
    this.leadZ = c.pz + vz * lead;
    if (Math.hypot(this.leadX - this.nearX, this.leadZ - this.nearZ) < 40) return;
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
    if (!forceAdult && day && roll < 0.12) {
      p.kind = "kid";
      outfit = "kid";
      role = "kid";
      p.sled = r.chance(0.7);
    } else if (roll < 0.12 + drunkP) {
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
      const d = Math.hypot(tmp[0] - this.nearX, tmp[1] - this.nearZ); // (popin) from the ring centre (lead point)
      if (d > SPAWN_R) continue;
      // (popin) out of sight now and over the next few seconds of camera travel, never within 60 m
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
        if (q.st || q.stUp) this.sit.forget(q); // (npcsit)
        return q;
      }
    return null;
  }

  private fromDoor(p: Ped, c: Ctx, vi: number): boolean {
    const v = this.world.features.venues[vi];
    const cur = this.venueCur[vi];
    if (!cur) return false;
    p.mode = 2;
    p.x = v.door[0];
    p.z = v.door[1];
    p.cur = { ...cur, dir: this.rng.chance(0.5) ? 1 : -1 };
    if (p.cur.dir === -1) {
      p.cur.i += 1;
      p.cur.t = this.net.segLen({ ...cur, dir: 1 }) - cur.t;
      if (p.cur.i >= this.net.roads[p.cur.r].n) p.cur = { ...cur };
    }
    this.net.sample(p.cur, tmp);
    p.tx = tmp[0];
    p.tz = tmp[1];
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
    p.fight = null;
    p.friends = null;
    if (p.st || p.stUp) this.sit.forget(p); // (npcsit)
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
      const d = Math.hypot(vs[vi].door[0] - c.px, vs[vi].door[1] - c.pz);
      // (popin) walking out of a door: only where nobody sees it pop out, or, on foot, close enough to read as
      // someone stepping out (a car at speed never sees people appear in doorways)
      if (d < SPAWN_R && d > 12 && this.doorOk(c, vs[vi].door[0], vs[vi].door[1])) placed = this.fromDoor(p, c, vi);
    }
    if (!placed && !this.spawnOnRoad(p, c, !initial)) return;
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

  /** (popin) May someone appear at this door now? Unseen (spawnHidden), or a slow camera within ~35 m of it. */
  private doorOk(c: Ctx, x: number, z: number): boolean {
    const y = this.world.heightAt(x, z);
    if (spawnHidden(c, x, y, z, 380, 0)) return true;
    const slow = (c.camVX ?? 0) ** 2 + (c.camVZ ?? 0) ** 2 < 9;
    return slow && Math.hypot(x - c.cam.x, z - c.cam.z) < 35;
  }

  /** A line of people following the leader's exact path. */
  private startTrain(c: Ctx, kind: "conga" | "guide"): void {
    const vs = this.world.features.venues;
    let vi = -1;
    if (kind === "conga") {
      let bd = 260;
      for (let i = 0; i < vs.length; i++) {
        if (vs[i].kind !== "bar" && vs[i].kind !== "club") continue;
        const d = Math.hypot(vs[i].door[0] - c.px, vs[i].door[1] - c.pz);
        if (
          d < bd &&
          d > 15 &&
          this.venueCur[i] &&
          spawnHidden(c, vs[i].door[0], this.world.heightAt(vs[i].door[0], vs[i].door[1]), vs[i].door[1], 380, 0, 8)
        ) {
          // (popin) the whole train appears unseen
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
      } else {
        f.role = "tourist";
        f.look = makeLook(this.rng, this.rng.chance(0.4) ? "ski" : "street");
        f.trailD = 1.6 + this.rng.range(0, 4.5);
        f.offLat = this.rng.range(-1.1, 1.1);
      }
      f.phase = this.rng.next() * 6;
      group.push(f);
    }
    for (const g of group) g.friends = group;
  }

  private deactivate(p: Ped): void {
    p.active = false;
    p.fight = null;
    for (const q of this.peds)
      if (q.leader === p) {
        q.active = false;
        q.fight = null;
      }
  }

  update(c: Ctx): void {
    this.refreshNear(c);
    this.lastCtx = c; // (npcsit)
    this.sit.update(c); // (npcsit) walking to a seat / seated / getting up (fight states lift them off first)
    const hour = c.hour;
    const life = streetLife(hour);
    const density = clamp(this.nearSum / 9000, 0, 1);
    const target = Math.min(MAX_PEDS, Math.round(MAX_PEDS * life * density * c.budget * wxCrowd("ped"))); // (wx) (season)
    let active = 0;
    for (const p of this.peds) if (p.active) active++;
    // (popin) fill anywhere only right after a camera cut (c.fill); a crowd that ran down to zero (left the
    // village, early morning) refills out of sight like any other
    const initial = !!c.fill && active < target;
    for (let k = 0; k < (initial ? MAX_PEDS : 4) && active < target; k++) {
      const p = this.free();
      if (!p) break;
      this.activate(p, c, initial);
      active = this.activeCount;
    }
    // special trains
    const h = ((hour % 24) + 24) % 24;
    const nearVillage = Math.hypot(c.px - VILLAGE.x, c.pz - VILLAGE.z) < 800;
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

    const dt = c.dt;
    const venues = this.world.features.venues;
    for (const p of this.peds) {
      if (!p.active) continue;
      const dPl = Math.hypot(p.x - c.px, p.z - c.pz);
      const special = p.conga || p.guide;
      const dKeep = Math.min(dPl, Math.hypot(p.x - this.leadX, p.z - this.leadZ)); // (popin) people ahead of a fast car stay
      if (dKeep > DESPAWN_R || (!special && active > target + 8 && dPl > 120 && p.leader === null && !p.fight && !p.st && unseen(c, p.x, p.y, p.z))) {
        // (npcsit2) !p.st: scheduled sitters stay
        this.deactivate(p);
        active = this.activeCount;
        continue;
      }
      if (p.leader || p.fight || p.st) continue; // (npcsit) p.st: moved by src/npc/sitters.ts
      if (p.soc) {
        // (social) tagging along with the player: src/social/npcs.ts steers
        this.stepSocial(p, c, dt);
        continue;
      }
      p.talkT -= dt;
      p.lifeT += dt;
      if (p.conga && p.lifeT > 150 && dPl > 60 && unseen(c, p.x, p.y, p.z)) {
        this.deactivate(p);
        continue;
      }
      let spd = p.speed;
      if (p.talkT > 0) spd = 0;
      if (p.guide) {
        // the guide stops now and then to explain things, waving the flag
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

      let mx = 0,
        mz = 0;
      // (npcsit2) walkers no longer decide to sit on their own: src/npc/sitters.ts brings in the shared schedule's sitters
      if (p.mode === 0) {
        const ok = this.net.advance(p.cur, spd * dt, this.rng, kindWeight);
        // dead end: advance() has already turned the cursor round. Vanish only when unseen; in view just walk back.
        // (Never flip p.cur.dir again here: on a 2-point dead-end road that points the cursor past the last vertex,
        // sample() reads undefined and the ped's position goes NaN.)
        if (!ok && dPl > 80 && !special && this.rng.chance(0.5) && unseen(c, p.x, p.y, p.z)) {
          this.deactivate(p);
          continue;
        }
        this.net.sample(p.cur, tmp);
        const road = this.net.roads[p.cur.r];
        const lat = special ? 0.3 * p.edge : Math.max(0, road.width / 2 - p.inset) * p.edge + p.dodge * -p.edge;
        let wob = 0;
        const dr = p.drunk ?? 0;
        if (dr > 0 && !p.conga) wob = Math.sin(c.time * 0.9 + p.seed) * 0.9 * dr + Math.sin(c.time * 2.3 + p.seed) * 0.25 * dr;
        const tx = tmp[0] - tmp[3] * (lat + wob);
        const tz = tmp[1] + tmp[2] * (lat + wob);
        const k = 1 - Math.exp(-5 * dt);
        mx = (tx - p.x) * k;
        mz = (tz - p.z) * k;
        p.doorT -= dt;
        if (p.doorT <= 0 && !special) {
          p.doorT = 1;
          for (let vi = 0; vi < venues.length; vi++) {
            const v = venues[vi];
            if (vi === p.lastVenue) continue;
            if (Math.abs(v.door[0] - p.x) > 14 || Math.abs(v.door[1] - p.z) > 14) continue;
            if (this.rng.chance(this.enterChance(v, p, hour))) {
              p.mode = 1;
              p.tx = v.door[0];
              p.tz = v.door[1];
            }
            p.lastVenue = vi;
            break;
          }
        }
      } else {
        const dx = p.tx - p.x,
          dz = p.tz - p.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.5) {
          if (p.mode === 1) {
            this.deactivate(p);
            continue;
          }
          p.mode = 0;
        } else {
          const st = Math.min(d, spd * dt);
          mx = (dx / d) * st;
          mz = (dz / d) * st;
        }
      }
      // (navcol) solid buildings in every mode (road-edge walkers used to clip facades, door-goers cut building
      // corners); door-goers follow the wall round a corner. Only the last 1.2 m into the door is free (doorway).
      if (p.mode === 1 && Math.abs(p.tx - p.x) + Math.abs(p.tz - p.z) < 1.2) {
        p.x += mx;
        p.z += mz;
      } else slideSolidMove(this.world, this.walls, p, mx, mz, 0.3, p.y, p, dt);
      p.y = this.world.heightAt(p.x, p.z);
      const m = Math.hypot(mx, mz);
      p.moving = dt > 0 ? m / dt : 0;
      if (m > 0.002) p.yaw += angDiff(p.yaw, Math.atan2(-mx, -mz)) * Math.min(1, dt * 8);
      if (p.talkT > 0) p.yaw += angDiff(p.yaw, Math.atan2(-(c.px - p.x), -(c.pz - p.z))) * Math.min(1, dt * 6);
      p.phase += stridePhase((p.moving * dt) / (p.look?.scale ?? 1), p.moving / (p.look?.scale ?? 1)); // distance-driven: planted feet
      // breadcrumbs for trains
      if (p.trail) {
        const i = p.trailN % TRAIL;
        const lx = p.trail[i * 2],
          lz = p.trail[i * 2 + 1];
        if (Math.hypot(p.x - lx, p.z - lz) >= TRAIL_STEP) {
          p.trailN++;
          const j = p.trailN % TRAIL;
          p.trail[j * 2] = p.x;
          p.trail[j * 2 + 1] = p.z;
        }
      }
    }
    if (this.pcOn) this.updatePlayerConga(c); // (conga) the player's own conga line (phantom head + recruits)
    // followers
    for (const p of this.peds) {
      if (!p.active || !p.leader || p.fight || p.st) continue; // (npcsit)
      const L = p.leader;
      if (!L.active) {
        p.active = false;
        continue;
      }
      p.talkT -= dt;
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
        const dl = Math.hypot(dx, dz);
        if (dl > 1e-3) {
          fy = Math.atan2(-dx, -dz);
          tx += (-dz / dl) * p.offLat;
          tz += (dx / dl) * p.offLat;
        }
      } else {
        const fx = -Math.sin(L.yaw),
          fz = -Math.cos(L.yaw);
        const rx = Math.cos(L.yaw),
          rz = -Math.sin(L.yaw);
        tx = L.x + rx * p.offLat - fx * p.offBack;
        tz = L.z + rz * p.offLat - fz * p.offBack;
      }
      const k = 1 - Math.exp(-(p.conga ? 8 : 4) * dt);
      let mx = (tx - p.x) * k,
        mz = (tz - p.z) * k;
      if (L === this.pcLead) {
        // (conga) recruits walk up to the tail (no snapping) and never through a wall
        const m = Math.hypot(mx, mz),
          cap = 2.8 * dt;
        if (m > cap) {
          mx *= cap / m;
          mz *= cap / m;
        }
        POS.set(p.x + mx, 0, p.z + mz);
        if (this.world.collide(POS, 0.3)) {
          mx = POS.x - p.x;
          mz = POS.z - p.z;
        }
      }
      // (navcol) followers (groups, conga trains) slide along walls instead of cutting through them
      slideSolidMove(this.world, this.walls, p, mx, mz, 0.3, p.y, p, dt);
      p.y = this.world.heightAt(p.x, p.z);
      p.moving = Math.max(L.moving * 0.9, dt > 0 ? Math.hypot(mx, mz) / dt : 0);
      if (p.talkT > 0) p.yaw += angDiff(p.yaw, Math.atan2(-(c.px - p.x), -(c.pz - p.z))) * Math.min(1, dt * 6);
      else if (p.guide === false && L.guide && L.pauseT > 0) p.yaw += angDiff(p.yaw, Math.atan2(-(L.x - p.x), -(L.z - p.z))) * Math.min(1, dt * 3);
      else p.yaw += angDiff(p.yaw, fy + (p.conga ? 0 : Math.sin(c.time * 0.3 + p.seed) * 0.35)) * Math.min(1, dt * 5);
      p.phase += stridePhase((p.moving * dt) / (p.look?.scale ?? 1), p.moving / (p.look?.scale ?? 1)); // distance-driven: planted feet
    }

    this.separate(c);
    this.updateGroups(c);

    // ambient chatter near the player
    this.ambientT -= dt;
    if (this.ambientT <= 0 && this.onAmbient) {
      this.ambientT = this.rng.range(3, 8);
      let best: Body | null = null,
        bd = 18;
      for (const g of this.groups.values())
        for (const s of g) {
          const d = Math.hypot(s.x - c.px, s.z - c.pz);
          if (d < bd && d > 2.5 && this.rng.chance(0.5)) {
            bd = d;
            best = s;
          }
        }
      for (const p of this.peds) {
        if (!p.active) continue;
        const d = Math.hypot(p.x - c.px, p.z - c.pz);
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

  // ------------------------------------------------------------ standing groups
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
      const d = Math.hypot(v.door[0] - c.px, v.door[1] - c.pz);
      if (d > 270) continue;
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
      // drunks hugging lamp posts near the player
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
    // (popin) groups come and go only out of sight (or beyond draw distance): an hour tick, a budget change or
    // driving past used to swap whole bar fronts in plain view
    for (const [k, g] of this.groups) {
      if (want.has(k) || g.some((s) => s.fight)) continue;
      if (c.fill || g.every((s) => Math.hypot(s.x - c.cam.x, s.z - c.cam.z) > 390 || unseen(c, s.x, s.y, s.z))) this.groups.delete(k);
    }
    for (const k of want) if (!this.groups.has(k) && (c.fill || this.groupSpotHidden(c, k))) this.groups.set(k, this.makeGroup(k, hour));
    for (const g of this.groups.values())
      for (const s of g) {
        s.talkT -= c.dt;
        if (s.fight) continue;
        const target = s.talkT > 0 ? Math.atan2(-(c.px - s.x), -(c.pz - s.z)) : s.yaw;
        s.talkYaw += angDiff(s.talkYaw, target) * Math.min(1, c.dt * 5);
        // walk back home after a brawl
        const dx = s.hx - s.x,
          dz = s.hz - s.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.1) {
          const st = Math.min(d, 1.4 * c.dt);
          s.x += (dx / d) * st;
          s.z += (dz / d) * st;
          if (this.walls.pushOut(s.x, s.z, 0.3)) {
            // (navcol) walking home round a building, not through it
            s.x = WALL.x;
            s.z = WALL.z;
          }
          s.y = this.world.heightAt(s.x, s.z);
          s.talkYaw = Math.atan2(-dx, -dz);
        }
      }
  }

  /** (popin) Is the spot of group `key` (venue door + ~16 m of queue, or a lamp post) out of sight? */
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
    const ol = Math.hypot(ox, oz) || 1;
    ox /= ol;
    oz /= ol;
    const tx = -oz,
      tz = ox;
    const outYaw = Math.atan2(-ox, -oz);
    const place = (out: number, side: number, rad = 0.6) => {
      POS.set(v.door[0] + ox * out + tx * side, 0, v.door[1] + oz * out + tz * side);
      for (let k = 0; k < 3; k++) this.world.collide(POS, rad);
      return POS;
    };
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
        // customers at the counter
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
        // (clubs) queue length + dress code by club (sim/clubs.ts): long all-black queue at the techno door
        const club = v.kind === "club" && !/areena|arena/i.test(v.name) ? clubConcept(v.name) : null;
        const n = Math.round((6 + r.int(11)) * (club ? CLUB_DOOR[club].queue : 1));
        for (let i = 0; i < n; i++) {
          const p = place(1.8 + (i % 2) * 0.55, 2.2 + i * 0.75, 0.3);
          const look = makeLook(r, r.chance(0.2) ? "local" : "street");
          if (club === "techno" && r.chance(0.85)) look.jacket = look.pants = look.hat = C("#0e0e10"); // (clubs)
          out.push(
            this.stander(r, p.x + r.range(-0.1, 0.1), p.z, Math.atan2(tx, tz) + r.range(-0.4, 0.4), look, "queue", r.chance(0.4) ? "drunk" : "partier", {
              variant: r.pick([0, 2, 4, 1]),
              drunk: r.chance(0.5) ? r.range(0.2, 0.8) : 0,
            }),
          );
        }
        for (const s of out) s.friends = out;
        return out;
      }
      case "shovel": {
        const p = place(4.5, r.range(-5, 5), 0.8);
        const look = makeLook(r, "local");
        look.jacket = HIVIS;
        look.gear = C("#2a5aa8");
        look.hatType = r.chance(0.5) ? 2 : 0;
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
    // chatting group
    const side = g === 0 ? r.range(-1.5, 1.5) : (g % 2 ? 1 : -1) * (3 + g * 2.2 + r.range(0, 1.5));
    const centre = place(r.range(2.5, 4) + (g > 2 ? 2.5 : 0), side, 1.6);
    const cx = centre.x,
      cz = centre.z;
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
          variant: party ? (r.chance(0.65) ? 1 : 0) : r.pick([0, 0, 2, 3, 4]),
          drunk,
          skis: v.kind === "rental" || (ski && r.chance(0.5)),
        }),
      );
    }
    for (const s of out) s.friends = out;
    return out;
  }

  // ------------------------------------------------------------ (conga) the player's conga lines (src/player/conga.ts)
  /** (conga) phantom head of the player's conga (never in this.peds): it stands where the player is and lays the trail */
  private pcLead: Ped | null = null;
  private pcOn = false;
  private pcT = 0;
  private pcList: Ped[] = [];
  private pcLX = NaN;
  private pcLZ = 0;
  /** (conga) trail metres right behind the head taken by player members (NPCs queue after them) */
  pcOffset = 0;
  /** (conga) max NPCs in the player's line */
  pcCap = 14;
  /** (conga) 0..1 how keen people are to join right now (set by the glue from venue / hour / crowd) */
  pcMood = 0.5;
  /** (conga) someone joined / dropped out of the player's line (speech lines live in the glue) */
  onConga: ((ev: "join" | "leave", b: Body, why: "joined" | "far" | "stop") => void) | null = null;
  private pcTail = { x: 0, z: 0, d: 0, leader: null as unknown };

  /** (conga) start / stop the player's own conga line (stop: everybody drops out and wanders off). */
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
  /** (conga) NPCs in the player's line right now */
  get congaFollowers(): number {
    return this.pcList.length;
  }

  /** (congamusic) heads of the NPC conga lines (not the player's) within maxD of (x, z), for their tune (audio/congaMusic.ts) */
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

  /**
   * (conga) The tail of an NPC conga line (not the player's) within maxD of (x, z): where to stand, and the trail
   * distance behind its head a new member at the tail would take. The returned object is reused.
   */
  congaTail(x: number, z: number, maxD: number): { x: number; z: number; d: number; leader: unknown } | null {
    let best: Ped | null = null,
      bd = maxD,
      bD = 0,
      bx = 0,
      bz = 0;
    for (const L of this.peds) {
      if (!L.active || !L.conga || L.leader || !L.trail || L === this.pcLead) continue;
      if (Math.abs(L.x - x) > maxD + 30 || Math.abs(L.z - z) > maxD + 30) continue; // a line is < 30 m long
      let tail: Ped = L,
        td = 0;
      for (const q of this.peds) if (q.active && q.leader === L && q.trailD > td) (tail = q), (td = q.trailD);
      const d = Math.hypot(tail.x - x, tail.z - z);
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

  /** (conga) Point `d` metres back along an NPC conga head's trail (out = [x, z, yaw]); false when the line is gone. */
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
    out[2] = Math.hypot(dx, dz) > 1e-3 ? Math.atan2(-dx, -dz) : L.yaw;
    return true;
  }

  private updatePlayerConga(c: Ctx): void {
    const L = this.pcLead!;
    const dt = c.dt;
    // the phantom head is the player: lay breadcrumbs exactly like an NPC conga head
    if (Number.isNaN(this.pcLX)) {
      for (let i = 0; i < TRAIL; i++) {
        L.trail![i * 2] = c.px;
        L.trail![i * 2 + 1] = c.pz;
      }
      L.trailN = 0;
      this.pcLX = c.px;
      this.pcLZ = c.pz;
    }
    const mv = Math.hypot(c.px - this.pcLX, c.pz - this.pcLZ);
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
      const d = Math.hypot(L.x - lx, L.z - lz);
      if (d < TRAIL_STEP) break;
      // fast moves: lay evenly spaced crumbs so the distance-by-index stays right
      const k = TRAIL_STEP / d;
      L.trailN++;
      const j = L.trailN % TRAIL;
      tr[j * 2] = lx + (L.x - lx) * k;
      tr[j * 2 + 1] = lz + (L.z - lz) * k;
    }
    // members: drop the gone, ease everyone to their slot (head, players, then NPCs 0.72 m apart)
    let n = 0;
    for (let i = 0; i < this.pcList.length; i++) {
      const p = this.pcList[i];
      if (!p.active || p.leader !== L) continue;
      const far = Math.hypot(c.px - (p.cgHX ?? p.x), c.pz - (p.cgHZ ?? p.z)) > (p.cgR ?? 50);
      if (far && !p.fight) {
        this.pcRelease(p, "far");
        continue;
      }
      this.pcList[n++] = p;
      const want = this.pcOffset + 0.85 + (n - 1) * 0.72;
      p.trailD += clamp(want - p.trailD, -1.2 * dt, 1.2 * dt);
    }
    this.pcList.length = n;
    // recruiting: every ~1.3 s somebody near the tail may hop on (party people, the drunk, the bored)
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
      if (p.friends && p.friends[0] === p && p.friends.length > 1) continue; // a group's leader keeps its group
      const d = Math.hypot(p.x - tx, p.z - tz);
      if (d > 11) continue;
      const w = keen(p.role, p.drunk ?? 0) * (1.3 - d / 11) * this.rng.next() * (p.soc ? 4 : 1); // (social) your companions join more readily
      if (w > pw) (pw = w), (pick = p);
    }
    for (const g of this.groups.values())
      for (const s of g) {
        if (s.fight || (s.sk !== "chat" && s.sk !== "queue") || s.skis) continue;
        const d = Math.hypot(s.x - tx, s.z - tz);
        if (d > 11) continue;
        const w = keen(s.role, s.drunk) * 1.2 * (1.3 - d / 11) * this.rng.next();
        if (w > pw) (pw = w), (pick = s);
      }
    if (!pick || !this.rng.chance(clamp(pw * 1.6, 0, 0.85))) return;
    let p: Ped;
    if ((pick as Stander).sk) {
      // a stander leaves its group and becomes a walker in the line
      const s = pick as Stander;
      let f = this.free();
      if (!f) {
        // the crowd is at its cap: retire a far-away, unseen walker to make room
        for (const q of this.peds)
          if (q.active && !q.conga && !q.guide && !q.leader && !q.fight && !q.friends && Math.hypot(q.x - c.px, q.z - c.pz) > 120 && unseen(c, q.x, q.y, q.z)) {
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
    if (p.st) this.sit.standNow(p, p.st); // (npcsit) up off the bench to join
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

  /** (conga) one of ours drops out: back to the street (or in through the nearest door) */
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
      const d = Math.hypot(vs[i].door[0] - p.x, vs[i].door[1] - p.z);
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
      // nowhere sensible to go: back to where it joined from (and gone)
      p.mode = 1;
      p.tx = p.cgHX ?? p.x;
      p.tz = p.cgHZ ?? p.z;
    }
    this.onConga?.("leave", p, why);
  }

  // ------------------------------------------------------------ (social) companions (src/social/npcs.ts)
  /** (social) is b one of the street walkers (can tag along)? */
  socialIsPed(b: Body): b is Ped {
    return this.peds.includes(b as Ped);
  }
  /**
   * (social) b leaves its normal life to walk with the player: an active lone walker (or a follower in a group, who
   * splits off). Null: not a walker, a group's leader (keeps its group), in a conga / tour / fight / on a sled.
   */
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
  /** (social) back to the street (nearest walkway), or in through door (x, z) */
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
      p.mode = 1;
      p.tx = door ? door.x : p.x + this.rng.range(-40, 40);
      p.tz = door ? door.z : p.z + this.rng.range(-40, 40);
    }
  }
  /** (social) gone in through a door with the player: off the street (src/social/npcs.ts keeps who it was) */
  socialVanish(p: Ped): void {
    p.soc = null;
    if (p.active) this.deactivate(p);
  }
  /** (social) a companion steps out of a venue door with the player: a walker again, looking like before */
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
    const d = Math.hypot(dx, dz);
    let mx = 0,
      mz = 0;
    if (d > 0.25 && t.spd > 0) {
      const st = Math.min(d, t.spd * dt);
      mx = (dx / d) * st;
      mz = (dz / d) * st;
    }
    slideSolidMove(this.world, this.walls, p, mx, mz, 0.3, p.y, p, dt);
    p.y = this.world.heightAt(p.x, p.z);
    const m = Math.hypot(mx, mz);
    p.moving = dt > 0 ? m / dt : 0;
    if (m > 0.002) p.yaw += angDiff(p.yaw, Math.atan2(-mx, -mz)) * Math.min(1, dt * 8);
    else if (t.face || p.talkT > 0) p.yaw += angDiff(p.yaw, Math.atan2(-(c.px - p.x), -(c.pz - p.z))) * Math.min(1, dt * 4);
    p.phase += stridePhase((p.moving * dt) / (p.look?.scale ?? 1), p.moving / (p.look?.scale ?? 1));
  }

  // ------------------------------------------------------------ (npcsit) sitting
  /** debug / tests (window.__levi.npcs.pedestrians): n walkers near the player go and sit */
  sitNear(n: number, r = 40): number {
    return this.lastCtx ? this.sit.goNear(this.lastCtx, this.peds, n, r) : 0;
  }
  /**
   * (npcsit2) A walker for a scheduled visit (src/npc/sitSchedule.ts): looks, persona and pose seed from the visit's
   * seed (the same person on every screen), at (x, z) facing yaw. A free slot, else the farthest unseen plain walker
   * steps aside for it. Sitters (src/npc/sitters.ts) moves it until it is back on the street.
   */
  spawnSitter(x: number, z: number, yaw: number, v: Visit): Ped | null {
    const c = this.lastCtx;
    if (!c) return null;
    let p = this.free();
    if (!p) {
      let bd = 60;
      for (const q of this.peds) {
        if (!q.active || q.st || q.leader || q.conga || q.guide || q.fight || q.friends) continue;
        const d = Math.hypot(q.x - c.px, q.z - c.pz);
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
    p.seed = r.next() * 1000; // the seated pose's glances / sips follow it: the same on every screen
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
  /** debug / tests: the nearest plain walker to (x, z), for a test to walk into somebody */
  nearestWalker(x: number, z: number): Ped | null {
    let best: Ped | null = null,
      bd = Number.POSITIVE_INFINITY;
    for (const p of this.peds) {
      if (!p.active || p.st || p.leader || p.conga || p.guide || p.fight || p.kind !== "person") continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bd) (bd = d), (best = p);
    }
    return best;
  }
  /** debug / tests: a walker (the farthest from the player) is put straight onto a slot of `seat` */
  plantSitter(seat: Parameters<Sitters["plant"]>[2], i = -1, act?: Parameters<Sitters["plant"]>[4], dur?: number): string | null {
    const c = this.lastCtx;
    if (!c) return null;
    let best: Ped | null = null,
      bd = -1;
    for (const p of this.peds) {
      if (!p.active || p.st || p.leader || p.conga || p.guide || p.fight || p.kind !== "person") continue;
      if (this.peds.some((q) => q.active && q.leader === p)) continue;
      const d = Math.hypot(p.x - c.px, p.z - c.pz);
      if (d > bd) (bd = d), (best = p);
    }
    return best ? this.sit.plant(c, best, seat, i, act, dur) : null;
  }
  /** Debug / tests: the look most recently submitted to the character batch for this sitter. */
  renderedSitterBare(slot: string): boolean {
    for (const p of this.peds) if (p.st?.slot === slot) return p.renderedLookBare === true;
    return false;
  }
  private sitterLook(p: Ped): Look {
    return p.st?.phase === 2 && isHotTubSeat(p.st.seat) ? bareLook(p.look) : p.look;
  }

  // ------------------------------------------------------------ render + bodies
  /**
   * Crowd personal space: walkers near the player (where it shows) never stand inside each other.
   * Overlapping pairs are eased apart (a fraction of the overlap per frame, split evenly, never into a
   * wall); bodies in a fight are moved by src/npc/fight.ts instead. Spatial hash, O(n).
   */
  private separate(c: Ctx): void {
    const dt = c.dt;
    if (dt <= 0) return;
    const cell = 1;
    const grid = this.sepGrid;
    grid.clear();
    for (const p of this.peds) {
      if (!p.active || p.fight) continue;
      if (Math.abs(p.x - c.px) > 90 || Math.abs(p.z - c.pz) > 90) continue;
      const key = Math.floor(p.x / cell) * 65536 + Math.floor(p.z / cell);
      let a = grid.get(key);
      if (!a) grid.set(key, (a = []));
      a.push(p);
    }
    const k = 1 - Math.exp(-8 * dt); // gentle: ~8/s of the overlap
    for (const p of this.peds) {
      if (!p.active || p.fight) continue;
      if (Math.abs(p.x - c.px) > 90 || Math.abs(p.z - c.pz) > 90) continue;
      const gx = Math.floor(p.x / cell),
        gz = Math.floor(p.z / cell);
      for (let ix = gx - 1; ix <= gx + 1; ix++)
        for (let iz = gz - 1; iz <= gz + 1; iz++) {
          const a = grid.get(ix * 65536 + iz);
          if (!a) continue;
          for (const q of a) {
            if (q === p || q.seed < p.seed || (q.seed === p.seed && q.x <= p.x)) continue; // each pair once
            const dx = q.x - p.x,
              dz = q.z - p.z;
            // conga lines hold on to each other: let them stand a bit closer
            const min = (p.r + q.r) * (p.conga && q.conga ? 0.7 : 0.9);
            const d2 = dx * dx + dz * dz;
            if (d2 >= min * min) continue;
            let d = Math.sqrt(d2),
              nx: number,
              nz: number;
            if (d < 1e-4) {
              // exactly on top of each other: split along a fixed, deterministic axis
              nx = Math.cos(p.seed);
              nz = Math.sin(p.seed);
              d = 0;
            } else {
              nx = dx / d;
              nz = dz / d;
            }
            const m = ((min - d) * k) / 2;
            this.nudge(p, -nx * m, -nz * m);
            this.nudge(q, nx * m, nz * m);
          }
        }
    }
  }
  private sepGrid = new Map<number, Ped[]>();
  private nudge(p: Ped, mx: number, mz: number): void {
    if (!Number.isFinite(mx + mz)) return;
    if (p.st && p.st.phase > 0) return; // (npcsit) a sitter stays on its seat (the walker steps round it)
    // never nudged into (or out through) a building: a ped at a door just isn't moved this frame
    POS.set(p.x + mx, 0, p.z + mz);
    if (this.world.collide(POS, 0.3)) return;
    p.x += mx;
    p.z += mz;
    p.y = this.world.heightAt(p.x, p.z);
  }

  render(c: Ctx): void {
    const pose = this.pose;
    const B = this.brawl;
    for (const p of this.peds) {
      if (!p.active) continue;
      if (!p.onTalk) {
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
      c.bodies.push(p);
      c.obstacles.push(p.x, p.z);
      const lod = lodFor(c, p.x, p.y, p.z);
      if (lod < 0) continue;
      if (p.st && p.st.phase > 0) {
        // (npcsit) sitting down / seated / getting up (src/npc/sitters.ts); the gait tracker keeps up so standing up doesn't stride
        const gs = p.look?.scale ?? 1;
        if (c.dt > 0) gaitTrack((p.gait ??= newGait(p.phase)), p.x / gs, p.z / gs, p.yaw, c.dt, 0, 2.2);
        this.sit.pose(p, pose, c, lod);
        const hand = npcHandPose(p, pose); // handing the player something / taking it (src/hands)
        const look = this.sitterLook(p);
        p.renderedLookBare = look.bare === true;
        c.batch.add(p.x, p.y, p.z, p.yaw, pose, look, lod);
        if (hand) clearHeld(pose);
        continue;
      }
      if (B && B.pose(p, pose, c.time)) {
        // (npcsit) just jumped up off a seat: blend out of the seated pose, drawn from the seat towards where it stands
        const k = p.stUp ? this.sit.upBlend(p, pose, c) : 0;
        c.batch.add(p.x + (p.stUp?.ox ?? 0) * k, p.y, p.z + (p.stUp?.oz ?? 0) * k, p.yaw, pose, p.look, lod);
        continue;
      }
      if (p.stUp) p.stUp = null; // (npcsit)
      const dr = p.drunk ?? 0;
      // (gait) the cycle follows the ground actually covered (separation / door nudges included: no skating),
      // with a smoothed speed so stopping to talk / starting again blends instead of snapping to idle
      const gsc = p.look?.scale ?? 1;
      const g = (p.gait ??= newGait(p.phase));
      // (shoves / separation make a few quick steps, never a sprint: speed capped)
      if (c.dt > 0) gaitTrack(g, p.x / gsc, p.z / gsc, p.yaw, c.dt, 0, 2.2);
      // far figures (lod 2: one low-poly mesh, no legs) skip the cycle
      if (lod >= 2) idlePose(pose, c.time, 0, p.seed);
      else locoPose(pose, g, c.time, p.guide ? 0 : dr > 0 ? 1 : 0, p.seed);
      if (dr > 0) drunkOverlay(pose, dr * (p.conga ? 0.4 : 1), c.time, p.seed);
      if (p.conga) {
        // hands on the shoulders in front, kick on every fourth beat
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
        pose.armOutR = 0.1;
      } else if (p.carry) {
        pose.skis = 2;
        pose.shR = 0.35;
        pose.elbowR = 2.2;
        pose.armOutR = 0.25;
      } else if (p.sled) {
        pose.sled = true;
        pose.shR = 0.25;
        pose.elbowR = 0.2;
      } else smokeOverlay(p, pose, c, lod); // (bum2) smokers smoke now and then (src/npc/smoking.ts)
      const hand = npcHandPose(p, pose);
      c.batch.add(p.x, p.y, p.z, p.yaw, pose, p.look, lod);
      if (hand) clearHeld(pose);
    }
    for (const g of this.groups.values())
      for (const s of g) {
        c.bodies.push(s);
        const lod = lodFor(c, s.x, s.y, s.z);
        // the outdoor bar counter stays put at the bartender's post (turning to talk / fleeing a fight doesn't move it)
        if (s.sk === "bartender" && lodFor(c, s.hx, s.y, s.hz) >= 0) c.batch.addCounter(s.hx, this.world.heightAt(s.hx, s.hz), s.hz, s.hyaw ?? s.yaw);
        if (lod < 0) continue;
        if (B && B.pose(s, pose, c.time)) {
          c.batch.add(s.x, s.y, s.z, s.yaw, pose, s.look, lod);
          continue;
        }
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
            const ph = (c.time * 0.7 + s.seed) % 1;
            const scoop = ph < 0.55 ? ph / 0.55 : 1 - (ph - 0.55) / 0.45;
            pose.shovel = true;
            pose.torsoPitch = 0.65 - scoop * 0.5;
            pose.torsoYaw = scoop * 0.7;
            pose.crouch = 0.12 - scoop * 0.08;
            pose.kneeL = pose.kneeR = 0.45 - scoop * 0.3;
            pose.hipL = pose.hipR = 0.35 - scoop * 0.2;
            pose.shR = 0.7 + scoop * 0.5;
            pose.elbowR = 0.5;
            pose.poleR = -1.2 + scoop * 0.4;
            pose.shL = 0.95 + scoop * 0.4;
            pose.elbowL = 0.9;
            pose.armOutL = -0.3;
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
          default:
            idlePose(pose, c.time, s.talkT > 0 ? 0 : s.variant, s.seed);
            if (s.drunk > 0) drunkOverlay(pose, s.drunk * 0.8, c.time, s.seed);
            if (s.skis) {
              pose.skis = 2;
              pose.shR = 0.35;
              pose.elbowR = 2.2;
              pose.armOutR = 0.25;
              pose.cup = false;
            } else if (s.sk === "chat" || s.sk === "queue") smokeOverlay(s, pose, c, lod); // (bum2) the smoking area outside the door
        }
        const hand = npcHandPose(s, pose);
        c.batch.add(s.x, s.y, s.z, yaw, pose, s.look, lod);
        if (hand) clearHeld(pose);
      }
  }
}

export type { BodyKind };
