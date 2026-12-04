/**
 * Village life: pedestrians walking the street edges, going in and out of venue doors, groups
 * chatting outside bars and clubs, club queues and bouncers at night, outdoor bar staff, snow
 * shovellers, kids with sledges, skiers carrying skis, a guided tourist group with a flag, and late
 * at night: drunks making snow angels, hugging lamp posts, and a conga line between the bars.
 */
import * as THREE from "three";
import type { RoadKind, VenueData, World } from "../types";
import { crashPose, idlePose, drunkOverlay, walkPose, stridePhase } from "./anim";
import { isApres, isNightlife, lodFor, streetLife, unseen, type Body, type BodyKind, type Ctx } from "./common";
import type { Brawl } from "./fight";
import { makeLook, type Outfit } from "./look";
import { newPose, type Look } from "./rig";
import { RoadNet, type Cursor } from "./roads";
import { angDiff, clamp, hash01, Rng } from "./rng";
import type { Role } from "./talk";

const MAX_PEDS = 260;
const SPAWN_R = 340;
const DESPAWN_R = 440;
const VILLAGE = { x: -1450, z: -1800 };
const WALK_KINDS: RoadKind[] = ["main", "street", "path", "service"];
const KIND_W: Record<RoadKind, number> = { main: 0.7, street: 1, path: 0.9, service: 0.45, track: 0 };
const kindWeight = (k: RoadKind) => KIND_W[k];
const TRAIL = 96;
const TRAIL_STEP = 0.35;

interface Ped extends Body {
  active: boolean;
  look: Look;
  seed: number;
  /** 0 walking the network, 1 heading into a door, 2 coming out of a door */
  mode: 0 | 1 | 2;
  cur: Cursor;
  edge: number;
  inset: number;
  speed: number;
  phase: number;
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
const BLACK = C("#121316"), WHITE_C = C("#f2f2f2"), HIVIS = C("#ff7a00"), FLAGS = [C("#ffd400"), C("#e01e1e"), C("#1e6fe0"), C("#20c060")];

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
  private groups = new Map<string, Stander[]>();
  private pose = newPose();
  private rng: Rng;
  private ambientT = 3;
  private lamps: number[] = [];
  private congaT = 0;
  private guideT = 0;
  onAmbient: ((x: number, y: number, z: number, role: Role) => void) | null = null;
  brawl: Brawl | null = null;

  constructor(private world: World, seed: number) {
    this.rng = new Rng(seed);
    const f = world.features;
    this.net = new RoadNet(f.roads, WALK_KINDS);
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
      active: false, x: 0, y: 0, z: 0, r: 0.35, h: 1.9, role: "tourist", look: makeLook(this.rng, "street"), seed: 0,
      mode: 0, cur: { r: 0, i: 0, dir: 1, t: 0 }, edge: 1, inset: 0.5, speed: 1.3, phase: 0, yaw: 0, tx: 0, tz: 0,
      drunk: 0, carry: false, sled: false, kind: "person", leader: null, offLat: 0, offBack: 0, trailD: 0, trail: null, trailN: 0,
      doorT: 0, dodge: 0, talkT: 0, lastVenue: -1, moving: 1, conga: false, guide: false, lifeT: 0, pauseT: 0, friends: null, fight: null,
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
    if (Math.hypot(c.px - this.nearX, c.pz - this.nearZ) < 40) return;
    this.nearX = c.px;
    this.nearZ = c.pz;
    this.net.segmentsNear(c.px, c.pz, SPAWN_R, this.near);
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
      let lo = 0, hi = this.nearW.length - 1;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (this.nearW[m] < x) lo = m + 1;
        else hi = m;
      }
      const s = this.near[lo];
      const cur = this.net.cursorAt(s, this.rng);
      this.net.sample(cur, tmp);
      const d = Math.hypot(tmp[0] - c.px, tmp[1] - c.pz);
      if (d > SPAWN_R) continue;
      if (avoidNear && (d < 60 || !unseen(c, tmp[0], this.world.heightAt(tmp[0], tmp[1]), tmp[1]))) continue;
      p.cur = cur;
      p.x = tmp[0];
      p.z = tmp[1];
      return true;
    }
    return false;
  }

  private free(): Ped | null {
    for (const q of this.peds) if (!q.active) return q;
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
      if (d < SPAWN_R && d > 12) placed = this.fromDoor(p, c, vi);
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

  /** A line of people following the leader's exact path. */
  private startTrain(c: Ctx, kind: "conga" | "guide"): void {
    const vs = this.world.features.venues;
    let vi = -1;
    if (kind === "conga") {
      let bd = 260;
      for (let i = 0; i < vs.length; i++) {
        if (vs[i].kind !== "bar" && vs[i].kind !== "club") continue;
        const d = Math.hypot(vs[i].door[0] - c.px, vs[i].door[1] - c.pz);
        if (d < bd && d > 15 && this.venueCur[i]) {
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
    for (const q of this.peds) if (q.leader === p) {
      q.active = false;
      q.fight = null;
    }
  }

  update(c: Ctx): void {
    this.refreshNear(c);
    const hour = c.hour;
    const life = streetLife(hour);
    const density = clamp(this.nearSum / 9000, 0, 1);
    const target = Math.round(MAX_PEDS * life * density * c.budget);
    let active = 0;
    for (const p of this.peds) if (p.active) active++;
    const initial = active === 0;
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
      if (dPl > DESPAWN_R || (!special && active > target + 8 && dPl > 120 && p.leader === null && !p.fight && unseen(c, p.x, p.y, p.z))) {
        this.deactivate(p);
        active = this.activeCount;
        continue;
      }
      if (p.leader || p.fight) continue;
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
      const toPx = c.px - p.x, toPz = c.pz - p.z;
      const fwdX = -Math.sin(p.yaw), fwdZ = -Math.cos(p.yaw);
      const ahead = toPx * fwdX + toPz * fwdZ;
      if (dPl < 3 && ahead > -0.5 && c.pmode === "walk") {
        spd *= clamp(dPl / 3, 0.3, 1);
        p.dodge = clamp(p.dodge + dt * 2.5, 0, 1.4);
      } else p.dodge = Math.max(0, p.dodge - dt * 0.6);

      let mx = 0, mz = 0;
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
        const dx = p.tx - p.x, dz = p.tz - p.z;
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
      p.x += mx;
      p.z += mz;
      if (p.mode === 2) {
        POS.set(p.x, 0, p.z);
        if (this.world.collide(POS, 0.3)) {
          p.x = POS.x;
          p.z = POS.z;
        }
      }
      p.y = this.world.heightAt(p.x, p.z);
      const m = Math.hypot(mx, mz);
      p.moving = dt > 0 ? m / dt : 0;
      if (m > 0.002) p.yaw += angDiff(p.yaw, Math.atan2(-mx, -mz)) * Math.min(1, dt * 8);
      if (p.talkT > 0) p.yaw += angDiff(p.yaw, Math.atan2(-(c.px - p.x), -(c.pz - p.z))) * Math.min(1, dt * 6);
      p.phase += stridePhase((p.moving * dt) / (p.look?.scale ?? 1), p.moving / (p.look?.scale ?? 1)); // distance-driven: planted feet
      // breadcrumbs for trains
      if (p.trail) {
        const i = p.trailN % TRAIL;
        const lx = p.trail[i * 2], lz = p.trail[i * 2 + 1];
        if (Math.hypot(p.x - lx, p.z - lz) >= TRAIL_STEP) {
          p.trailN++;
          const j = p.trailN % TRAIL;
          p.trail[j * 2] = p.x;
          p.trail[j * 2 + 1] = p.z;
        }
      }
    }
    // followers
    for (const p of this.peds) {
      if (!p.active || !p.leader || p.fight) continue;
      const L = p.leader;
      if (!L.active) {
        p.active = false;
        continue;
      }
      p.talkT -= dt;
      let tx: number, tz: number, fy = L.yaw;
      if (p.trailD > 0 && L.trail) {
        const back = Math.min(TRAIL - 2, Math.round(p.trailD / TRAIL_STEP));
        const i = (((L.trailN - back) % TRAIL) + TRAIL) % TRAIL;
        const j = (i + 1) % TRAIL;
        tx = L.trail[i * 2];
        tz = L.trail[i * 2 + 1];
        const dx = L.trail[j * 2] - tx, dz = L.trail[j * 2 + 1] - tz;
        const dl = Math.hypot(dx, dz);
        if (dl > 1e-3) {
          fy = Math.atan2(-dx, -dz);
          tx += (-dz / dl) * p.offLat;
          tz += (dx / dl) * p.offLat;
        }
      } else {
        const fx = -Math.sin(L.yaw), fz = -Math.cos(L.yaw);
        const rx = Math.cos(L.yaw), rz = -Math.sin(L.yaw);
        tx = L.x + rx * p.offLat - fx * p.offBack;
        tz = L.z + rz * p.offLat - fz * p.offBack;
      }
      const k = 1 - Math.exp(-(p.conga ? 8 : 4) * dt);
      const mx = (tx - p.x) * k, mz = (tz - p.z) * k;
      p.x += mx;
      p.z += mz;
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
      let best: Body | null = null, bd = 18;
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
        if ((best as Ped).conga) c.say(this.rng.pick(["Na na na na na na na NA!", "CONGA!", "Kippis! Hep!", "Left, right, KICK!"]), best.x, best.y + best.h + 0.3, best.z, true);
        else if ((best as Ped).guide) c.say(this.rng.pick(["…and this is where the reindeer cross!", "Follow the flag, please!", "Next stop: sauna!"]), best.x, best.y + best.h + 0.3, best.z, true);
        else if ((best as Stander).sk === "angel") c.say("*swish swish* Look, I'm an angel!", best.x, best.y + 1, best.z, true);
        else if ((best as Stander).sk === "hug") c.say(this.rng.pick(["You're my best friend, lamp.", "Don't leave me, pole…"]), best.x, best.y + best.h + 0.3, best.z, true);
        else this.onAmbient(best.x, best.y + best.h, best.z, best.role);
      }
    }
  }

  private enterChance(v: VenueData, p: Ped, hour: number): number {
    if (p.kind === "kid") return 0.05;
    const night = isNightlife(hour), apres = isApres(hour);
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
    const night = isNightlife(hour), apres = isApres(hour);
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
      const club = v.kind === "club", bar = v.kind === "bar";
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
        const lx = this.lamps[i], lz = this.lamps[i + 1];
        if (Math.abs(lx - c.px) > 200 || Math.abs(lz - c.pz) > 200) continue;
        if (hash01(i, h, 13) < 0.06) {
          want.add(`hug:${i}:0:${h}`);
          n++;
        }
      }
    }
    for (const k of this.groups.keys()) if (!want.has(k) && !this.groups.get(k)!.some((s) => s.fight)) this.groups.delete(k);
    for (const k of want) if (!this.groups.has(k)) this.groups.set(k, this.makeGroup(k, hour));
    for (const g of this.groups.values())
      for (const s of g) {
        s.talkT -= c.dt;
        if (s.fight) continue;
        const target = s.talkT > 0 ? Math.atan2(-(c.px - s.x), -(c.pz - s.z)) : s.yaw;
        s.talkYaw += angDiff(s.talkYaw, target) * Math.min(1, c.dt * 5);
        // walk back home after a brawl
        const dx = s.hx - s.x, dz = s.hz - s.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.1) {
          const st = Math.min(d, 1.4 * c.dt);
          s.x += (dx / d) * st;
          s.z += (dz / d) * st;
          s.y = this.world.heightAt(s.x, s.z);
          s.talkYaw = Math.atan2(-dx, -dz);
        }
      }
  }

  private stander(r: Rng, x: number, z: number, yaw: number, look: Look, sk: StandKind, role: Role, extra: Partial<Stander> = {}): Stander {
    const s: Stander = {
      x, y: this.world.heightAt(x, z), z, r: 0.38, h: 1.95 * look.scale, role, look, yaw, talkYaw: yaw, variant: 0,
      seed: r.next() * 100, drunk: 0, skis: false, talkT: 0, sk, hx: x, hz: z, hyaw: yaw, kind: "person", fight: null, friends: null,
      ...extra,
    };
    s.onTalk = () => {
      s.talkT = 6;
    };
    return s;
  }

  private makeGroup(key: string, hour: number): Stander[] {
    const [kind, vis, gs, hs] = key.split(":");
    const vi = Number(vis), g = Number(gs), h = Number(hs);
    const r = new Rng(Math.floor(hash01(vi, g * 31 + kind.length, h) * 1e9));
    const out: Stander[] = [];
    if (kind === "hug") {
      const lx = this.lamps[vi], lz = this.lamps[vi + 1];
      const a = r.next() * 6.28;
      const x = lx + Math.cos(a) * 0.3, z = lz + Math.sin(a) * 0.3;
      const look = makeLook(r, "street");
      out.push(this.stander(r, x, z, Math.atan2(-(lx - x), -(lz - z)), look, "hug", "drunk", { drunk: 1 }));
      return out;
    }
    const v = this.world.features.venues[vi];
    let ox = v.door[0] - v.x, oz = v.door[1] - v.z;
    const ol = Math.hypot(ox, oz) || 1;
    ox /= ol;
    oz /= ol;
    const tx = -oz, tz = ox;
    const outYaw = Math.atan2(-ox, -oz);
    const place = (out: number, side: number, rad = 0.6) => {
      POS.set(v.door[0] + ox * out + tx * side, 0, v.door[1] + oz * out + tz * side);
      for (let k = 0; k < 3; k++) this.world.collide(POS, rad);
      return POS;
    };
    const night = isNightlife(hour), apres = isApres(hour);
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
        const fx = -Math.sin(outYaw), fz = -Math.cos(outYaw);
        for (let i = 0; i < 1 + r.int(3); i++) {
          const lat = (i - 1) * 0.8;
          const x = p.x + fx * 1.6 + -fz * lat, z = p.z + fz * 1.6 + fx * lat;
          const lk = makeLook(r, r.chance(0.6) ? "ski" : "street");
          out.push(this.stander(r, x, z, outYaw + Math.PI, lk, "chat", "partier", { variant: 1, drunk: r.range(0, 0.5) }));
        }
        for (const s of out) s.friends = out;
        return out;
      }
      case "queue": {
        const n = Math.round(6 + r.int(11));
        for (let i = 0; i < n; i++) {
          const p = place(1.8 + (i % 2) * 0.55, 2.2 + i * 0.75, 0.3);
          const look = makeLook(r, r.chance(0.2) ? "local" : "street");
          out.push(this.stander(r, p.x + r.range(-0.1, 0.1), p.z, Math.atan2(tx, tz) + r.range(-0.4, 0.4), look, "queue",
            r.chance(0.4) ? "drunk" : "partier", { variant: r.pick([0, 2, 4, 1]), drunk: r.chance(0.5) ? r.range(0.2, 0.8) : 0 }));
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
    const cx = centre.x, cz = centre.z;
    const party = (v.kind === "bar" || v.kind === "club") && (night || apres);
    const n = v.kind === "rental" ? 2 + r.int(3) : 2 + r.int(party ? 6 : 3);
    const base = r.next() * 6.28;
    for (let i = 0; i < n; i++) {
      const a = base + (i / n) * Math.PI * 2 + r.range(-0.25, 0.25);
      const rad = 0.55 + n * 0.12 + r.range(0, 0.25);
      const x = cx + Math.cos(a) * rad, z = cz + Math.sin(a) * rad;
      const yaw = Math.atan2(-(cx - x), -(cz - z)) + r.range(-0.3, 0.3);
      const drunk = party && r.chance(night ? 0.55 : 0.3) ? r.range(0.3, 1) : 0;
      const ski = v.kind === "rental" || (apres && r.chance(0.6));
      const role: Role = drunk > 0.5 ? "drunk" : party ? "partier" : v.kind === "rental" ? "skier" : r.chance(0.4) ? "local" : "tourist";
      const look = makeLook(r, ski ? "ski" : role === "local" ? "local" : "street");
      out.push(this.stander(r, x, z, yaw, look, "chat", role, {
        variant: party ? (r.chance(0.65) ? 1 : 0) : r.pick([0, 0, 2, 3, 4]), drunk, skis: v.kind === "rental" || (ski && r.chance(0.5)),
      }));
    }
    for (const s of out) s.friends = out;
    return out;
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
      const gx = Math.floor(p.x / cell), gz = Math.floor(p.z / cell);
      for (let ix = gx - 1; ix <= gx + 1; ix++)
        for (let iz = gz - 1; iz <= gz + 1; iz++) {
          const a = grid.get(ix * 65536 + iz);
          if (!a) continue;
          for (const q of a) {
            if (q === p || q.seed < p.seed || (q.seed === p.seed && q.x <= p.x)) continue; // each pair once
            const dx = q.x - p.x, dz = q.z - p.z;
            // conga lines hold on to each other: let them stand a bit closer
            const min = (p.r + q.r) * (p.conga && q.conga ? 0.7 : 0.9);
            const d2 = dx * dx + dz * dz;
            if (d2 >= min * min) continue;
            let d = Math.sqrt(d2), nx: number, nz: number;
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
      }
      c.bodies.push(p);
      c.obstacles.push(p.x, p.z);
      const lod = lodFor(c, p.x, p.y, p.z);
      if (lod < 0) continue;
      if (B && B.pose(p, pose, c.time)) {
        c.batch.add(p.x, p.y, p.z, p.yaw, pose, p.look, lod);
        continue;
      }
      const spd = p.moving;
      const dr = p.drunk ?? 0;
      if (spd < 0.2) idlePose(pose, c.time, p.guide ? 0 : dr > 0 ? 1 : 0, p.seed);
      else walkPose(pose, p.phase, spd / (p.look?.scale ?? 1));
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
      }
      c.batch.add(p.x, p.y, p.z, p.yaw, pose, p.look, lod);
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
            }
        }
        c.batch.add(s.x, s.y, s.z, yaw, pose, s.look, lod);
      }
  }
}

export type { BodyKind };
