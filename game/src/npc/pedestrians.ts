/**
 * Village life: pedestrians walking the street edges, going in and out of venue doors,
 * groups chatting outside bars and clubs, kids with sledges, skiers carrying skis, late-night drunks.
 */
import * as THREE from "three";
import type { RoadKind, VenueData, World } from "../types";
import { idlePose, drunkOverlay, walkPose } from "./anim";
import { isApres, isNightlife, lodFor, streetLife, type Body, type Ctx } from "./common";
import { makeLook, type Outfit } from "./look";
import { newPose, type Look } from "./rig";
import { RoadNet, type Cursor } from "./roads";
import { angDiff, clamp, hash01, Rng } from "./rng";
import type { Role } from "./talk";

const MAX_PEDS = 130;
const SPAWN_R = 320;
const DESPAWN_R = 420;
const WALK_KINDS: RoadKind[] = ["main", "street", "path", "service"];
const KIND_W: Record<RoadKind, number> = { main: 0.7, street: 1, path: 0.9, service: 0.45, track: 0 };
const kindWeight = (k: RoadKind) => KIND_W[k];

interface Ped extends Body {
  active: boolean;
  look: Look;
  seed: number;
  /** 0 walking the network, 1 heading into a door, 2 coming out of a door, 3 paused */
  mode: 0 | 1 | 2 | 3;
  cur: Cursor;
  edge: number;
  inset: number;
  speed: number;
  phase: number;
  yaw: number;
  tx: number;
  tz: number;
  drunk: number;
  carry: boolean;
  sled: boolean;
  kid: boolean;
  leader: Ped | null;
  offLat: number;
  offBack: number;
  wait: number;
  doorT: number;
  dodge: number;
  talkT: number;
  lastVenue: number;
  moving: number;
}

interface Stander extends Body {
  look: Look;
  yaw: number;
  variant: number;
  seed: number;
  drunk: number;
  skis: boolean;
  talkYaw: number;
  talkT: number;
}

const tmp = [0, 0, 0, 0];
const POS = new THREE.Vector3();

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
  private groupKeyHour = -1;
  private pose = newPose();
  private rng: Rng;
  private ambientT = 3;
  /** ambient chatter callback set by the system */
  onAmbient: ((x: number, y: number, z: number, role: Role) => void) | null = null;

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
      this.segW[s] = this.net.segL[s] * KIND_W[kind] * (0.15 + 3 * Math.exp(-d / 70));
    }
    this.venueCur = f.venues.map((v) => this.net.nearest(v.door[0], v.door[1], 40));
    for (let i = 0; i < MAX_PEDS; i++) this.peds.push(this.blank());
  }

  private blank(): Ped {
    return {
      active: false, x: 0, y: 0, z: 0, r: 0.35, h: 1.9, role: "tourist", look: makeLook(this.rng, "street"), seed: 0,
      mode: 0, cur: { r: 0, i: 0, dir: 1, t: 0 }, edge: 1, inset: 0.5, speed: 1.3, phase: 0, yaw: 0, tx: 0, tz: 0,
      drunk: 0, carry: false, sled: false, kid: false, leader: null, offLat: 0, offBack: 0, wait: 0, doorT: 0, dodge: 0,
      talkT: 0, lastVenue: -1, moving: 1,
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

  /** Configure a ped's personality for this hour. */
  private dress(p: Ped, hour: number, forceAdult = false): void {
    const r = this.rng;
    const night = isNightlife(hour);
    const day = hour >= 9 && hour < 17;
    const roll = r.next();
    p.kid = false;
    p.sled = false;
    p.carry = false;
    p.drunk = 0;
    let outfit: Outfit = "street";
    let role: Role = "tourist";
    const drunkP = night ? 0.3 : hour >= 17 ? 0.1 : 0.02;
    if (!forceAdult && day && roll < 0.12) {
      p.kid = true;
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
    p.speed = p.kid ? r.range(1.0, 1.35) : p.drunk > 0 ? r.range(0.75, 1.05) : r.range(1.15, 1.55);
    if (role === "local") p.speed *= 1.08; // locals walk with purpose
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
      if (avoidNear && d < 60) continue;
      p.cur = cur;
      p.x = tmp[0];
      p.z = tmp[1];
      return true;
    }
    return false;
  }

  private activate(p: Ped, c: Ctx, initial: boolean): void {
    const r = this.rng;
    this.dress(p, c.hour);
    p.seed = r.next() * 1000;
    p.leader = null;
    p.edge = r.chance(0.5) ? 1 : -1;
    p.inset = r.range(0.35, 1.1);
    p.phase = r.next() * 6.28;
    p.wait = 0;
    p.doorT = r.range(0.5, 2);
    p.dodge = 0;
    p.talkT = 0;
    p.lastVenue = -1;
    p.mode = 0;
    // 30%: come out of a venue door near the player (only for venues with a reachable street)
    let placed = false;
    if (!initial && r.chance(0.3)) {
      const vs = this.world.features.venues;
      const vi = r.int(vs.length);
      const v = vs[vi];
      const d = Math.hypot(v.door[0] - c.px, v.door[1] - c.pz);
      if (d < SPAWN_R && d > 12 && this.venueCur[vi]) {
        p.mode = 2;
        p.x = v.door[0];
        p.z = v.door[1];
        const cur = this.venueCur[vi]!;
        p.cur = { ...cur, dir: r.chance(0.5) ? 1 : -1 };
        if (p.cur.dir === -1) {
          p.cur.i += 1;
          p.cur.t = this.net.segLen({ ...cur, dir: 1 }) - cur.t;
          if (p.cur.i >= this.net.roads[p.cur.r].n) p.cur = { ...cur };
        }
        this.net.sample(p.cur, tmp);
        p.tx = tmp[0];
        p.tz = tmp[1];
        p.lastVenue = vi;
        placed = true;
      }
    }
    if (!placed && !this.spawnOnRoad(p, c, !initial)) return;
    p.y = this.world.heightAt(p.x, p.z);
    p.yaw = r.next() * 6.28;
    p.active = true;
    // couples / friend groups walk together
    if (!p.kid && r.chance(p.drunk > 0 ? 0.5 : 0.35)) {
      const n = r.chance(0.7) ? 1 : 2;
      for (let k = 0; k < n; k++) {
        const f = this.peds.find((q) => !q.active);
        if (!f) break;
        this.dress(f, c.hour, true);
        if (p.drunk > 0) {
          f.role = "drunk";
          f.drunk = r.range(0.4, 1);
        }
        f.seed = r.next() * 1000;
        f.leader = p;
        f.offLat = (k === 0 ? 0.75 : -0.75) * (p.edge > 0 ? -1 : 1);
        f.offBack = k === 0 ? r.range(-0.2, 0.3) : 0.6;
        f.x = p.x;
        f.z = p.z;
        f.y = p.y;
        f.yaw = p.yaw;
        f.phase = p.phase + r.range(0.5, 2.5);
        f.mode = p.mode;
        f.active = true;
        f.talkT = 0;
      }
      // the group moves at the slowest member's pace
    } else if (p.kid && r.chance(0.6)) {
      // kid with a parent
      const f = this.peds.find((q) => !q.active);
      if (f) {
        this.dress(f, c.hour, true);
        f.seed = r.next() * 1000;
        f.leader = p;
        f.offLat = 0.8 * (p.edge > 0 ? -1 : 1);
        f.offBack = 0.4;
        f.x = p.x;
        f.z = p.z;
        f.y = p.y;
        f.mode = p.mode;
        f.active = true;
      }
    }
  }

  private deactivate(p: Ped): void {
    p.active = false;
    for (const q of this.peds) if (q.leader === p) q.active = false;
  }

  update(c: Ctx): void {
    this.refreshNear(c);
    const hour = c.hour;
    const life = streetLife(hour);
    const density = clamp(this.nearSum / 9000, 0, 1);
    const target = Math.round(MAX_PEDS * life * density);
    let active = 0;
    for (const p of this.peds) if (p.active) active++;
    const initial = active === 0;
    // spawn a few per frame
    for (let k = 0; k < (initial ? MAX_PEDS : 3) && active < target; k++) {
      const p = this.peds.find((q) => !q.active);
      if (!p) break;
      this.activate(p, c, initial);
      if (p.active) {
        active++;
        for (const q of this.peds) if (q.leader === p) active++;
      }
    }

    const dt = c.dt;
    const venues = this.world.features.venues;
    for (const p of this.peds) {
      if (!p.active) continue;
      const dPl = Math.hypot(p.x - c.px, p.z - c.pz);
      if (dPl > DESPAWN_R || (active > target + 8 && dPl > 120 && p.leader === null)) {
        this.deactivate(p);
        active--;
        continue;
      }
      if (p.leader) continue; // followers are placed after their leader
      p.talkT -= dt;
      let spd = p.speed;
      // pause when talking to the player
      if (p.talkT > 0) spd = 0;
      // yield to the player: slow down and sidestep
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
        if (!ok && dPl > 80 && this.rng.chance(0.5)) {
          // dead end far away: just leave
          this.deactivate(p);
          active--;
          continue;
        }
        this.net.sample(p.cur, tmp);
        const road = this.net.roads[p.cur.r];
        const lat = Math.max(0, road.width / 2 - p.inset) * p.edge + p.dodge * -p.edge;
        let wob = 0;
        if (p.drunk > 0) wob = Math.sin(c.time * 0.9 + p.seed) * 0.9 * p.drunk + Math.sin(c.time * 2.3 + p.seed) * 0.25 * p.drunk;
        // right of travel = (-dirZ, dirX)
        const tx = tmp[0] - tmp[3] * (lat + wob);
        const tz = tmp[1] + tmp[2] * (lat + wob);
        const k = 1 - Math.exp(-5 * dt);
        mx = (tx - p.x) * k;
        mz = (tz - p.z) * k;
        // venue doors
        p.doorT -= dt;
        if (p.doorT <= 0) {
          p.doorT = 1;
          for (let vi = 0; vi < venues.length; vi++) {
            const v = venues[vi];
            if (vi === p.lastVenue) continue;
            if (Math.abs(v.door[0] - p.x) > 14 || Math.abs(v.door[1] - p.z) > 14) continue;
            if (this.rng.chance(this.enterChance(v, p, hour))) {
              p.mode = 1;
              p.tx = v.door[0];
              p.tz = v.door[1];
              p.lastVenue = vi;
            } else p.lastVenue = vi;
            break;
          }
        }
      } else if (p.mode === 1 || p.mode === 2) {
        const dx = p.tx - p.x, dz = p.tz - p.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.5) {
          if (p.mode === 1) {
            // went inside
            this.deactivate(p);
            active--;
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
      if (p.mode !== 0) {
        POS.set(p.x, 0, p.z);
        if (this.world.collide(POS, 0.3) && p.mode === 2) {
          p.x = POS.x;
          p.z = POS.z;
        }
      }
      p.y = this.world.heightAt(p.x, p.z);
      const m = Math.hypot(mx, mz);
      p.moving = dt > 0 ? m / dt : 0;
      if (m > 0.002) p.yaw += angDiff(p.yaw, Math.atan2(-mx, -mz)) * Math.min(1, dt * 8);
      if (p.talkT > 0) p.yaw += angDiff(p.yaw, Math.atan2(-(c.px - p.x), -(c.pz - p.z))) * Math.min(1, dt * 6);
      p.phase += p.moving * dt * (p.kid ? 3.4 : 2.6);
    }
    // followers
    for (const p of this.peds) {
      if (!p.active || !p.leader) continue;
      const L = p.leader;
      if (!L.active) {
        p.active = false;
        continue;
      }
      p.talkT -= dt;
      const fx = -Math.sin(L.yaw), fz = -Math.cos(L.yaw);
      const rx = Math.cos(L.yaw), rz = -Math.sin(L.yaw);
      const tx = L.x + rx * p.offLat - fx * p.offBack;
      const tz = L.z + rz * p.offLat - fz * p.offBack;
      const k = 1 - Math.exp(-4 * dt);
      const mx = (tx - p.x) * k, mz = (tz - p.z) * k;
      p.x += mx;
      p.z += mz;
      p.y = this.world.heightAt(p.x, p.z);
      p.moving = Math.max(L.moving * 0.9, dt > 0 ? Math.hypot(mx, mz) / dt : 0);
      if (p.talkT > 0) p.yaw += angDiff(p.yaw, Math.atan2(-(c.px - p.x), -(c.pz - p.z))) * Math.min(1, dt * 6);
      else p.yaw += angDiff(p.yaw, L.yaw + Math.sin(c.time * 0.3 + p.seed) * 0.35) * Math.min(1, dt * 5);
      p.phase += p.moving * dt * (p.kid ? 3.4 : 2.6);
    }

    this.updateGroups(c);

    // ambient chatter near the player
    this.ambientT -= dt;
    if (this.ambientT <= 0 && this.onAmbient) {
      this.ambientT = this.rng.range(4, 10);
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
        if (d < bd && d > 2.5 && this.rng.chance(0.3)) {
          bd = d;
          best = p;
        }
      }
      if (best && best.role) this.onAmbient(best.x, best.y + best.h, best.z, best.role);
    }
  }

  private enterChance(v: VenueData, p: Ped, hour: number): number {
    if (p.kid) return 0.05;
    const night = isNightlife(hour), apres = isApres(hour);
    switch (v.kind) {
      case "bar":
      case "club":
        return night || apres ? (p.drunk > 0 ? 0.6 : 0.4) : hour > 12 ? 0.15 : 0.03;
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

  // ------------------------------------------------------------ door groups
  private groupCount(v: VenueData, hour: number, vi: number): number {
    const h = Math.floor(hour);
    const night = isNightlife(hour), apres = isApres(hour);
    const r = hash01(vi, h, 7);
    switch (v.kind) {
      case "club":
        return night ? 2 + Math.floor(r * 3) : apres ? 1 + Math.floor(r * 2) : h >= 18 ? Math.floor(r * 2) : 0;
      case "bar":
        return apres ? 2 + Math.floor(r * 2) : night ? 1 + Math.floor(r * 3) : h >= 12 && h < 22 ? Math.floor(r * 2) : 0;
      case "restaurant":
      case "cafe":
        return h >= 11 && h < 23 ? (r < 0.45 ? 1 : 0) : 0;
      case "hotel":
        return h >= 8 && h < 24 ? (r < 0.5 ? 1 : 0) : 0;
      case "rental":
        return h >= 9 && h < 16 ? 1 : 0;
      default:
        return r < 0.25 && h >= 10 && h < 20 ? 1 : 0;
    }
  }

  private updateGroups(c: Ctx): void {
    const venues = this.world.features.venues;
    const h = Math.floor(c.hour);
    const want = new Set<string>();
    for (let vi = 0; vi < venues.length; vi++) {
      const v = venues[vi];
      const d = Math.hypot(v.door[0] - c.px, v.door[1] - c.pz);
      if (d > 260) continue;
      const n = this.groupCount(v, c.hour, vi);
      for (let g = 0; g < n; g++) want.add(`${vi}:${g}:${h}`);
    }
    for (const k of this.groups.keys()) if (!want.has(k)) this.groups.delete(k);
    for (const k of want) if (!this.groups.has(k)) this.groups.set(k, this.makeGroup(k, c.hour));
    this.groupKeyHour = h;
    // stander talk timers
    for (const g of this.groups.values())
      for (const s of g) {
        s.talkT -= c.dt;
        const target = s.talkT > 0 ? Math.atan2(-(c.px - s.x), -(c.pz - s.z)) : s.yaw;
        s.talkYaw += angDiff(s.talkYaw, target) * Math.min(1, c.dt * 5);
      }
  }

  private makeGroup(key: string, hour: number): Stander[] {
    const [vis, gs, hs] = key.split(":").map(Number);
    const v = this.world.features.venues[vis];
    const r = new Rng(Math.floor(hash01(vis, gs, hs) * 1e9));
    let ox = v.door[0] - v.x, oz = v.door[1] - v.z;
    const ol = Math.hypot(ox, oz) || 1;
    ox /= ol;
    oz /= ol;
    const tx = -oz, tz = ox;
    const side = gs === 0 ? r.range(-1.5, 1.5) : (gs % 2 ? 1 : -1) * (3 + gs * 2.2 + r.range(0, 1.5));
    let cx = v.door[0] + ox * r.range(2.5, 4) + tx * side;
    let cz = v.door[1] + oz * r.range(2.5, 4) + tz * side;
    POS.set(cx, 0, cz);
    for (let k = 0; k < 3; k++) {
      this.world.collide(POS, 1.6);
    }
    cx = POS.x;
    cz = POS.z;
    const night = isNightlife(hour), apres = isApres(hour);
    const n = v.kind === "rental" ? 2 + r.int(3) : 2 + r.int(night || apres ? 4 : 3);
    const out: Stander[] = [];
    const base = r.next() * 6.28;
    for (let i = 0; i < n; i++) {
      const a = base + (i / n) * Math.PI * 2 + r.range(-0.25, 0.25);
      const rad = 0.55 + n * 0.12 + r.range(0, 0.25);
      const x = cx + Math.cos(a) * rad, z = cz + Math.sin(a) * rad;
      const yaw = Math.atan2(-(cx - x), -(cz - z)) + r.range(-0.3, 0.3);
      const party = (v.kind === "bar" || v.kind === "club") && (night || apres);
      const drunk = party && r.chance(night ? 0.55 : 0.3) ? r.range(0.3, 1) : 0;
      const ski = v.kind === "rental" || (apres && r.chance(0.6));
      const role: Role = drunk > 0.5 ? "drunk" : party ? "partier" : v.kind === "rental" ? "skier" : r.chance(0.4) ? "local" : "tourist";
      const look = makeLook(r, ski ? "ski" : role === "local" ? "local" : "street");
      out.push({
        x, y: this.world.heightAt(x, z), z, r: 0.38, h: 1.95 * look.scale, role, look, yaw, talkYaw: yaw,
        variant: party ? (r.chance(0.65) ? 1 : 0) : r.pick([0, 0, 2, 3, 4]),
        seed: r.next() * 100, drunk, skis: v.kind === "rental" || (ski && r.chance(0.5)), talkT: 0,
        onTalk: undefined,
      });
      const s = out[out.length - 1];
      s.onTalk = () => {
        s.talkT = 6;
      };
    }
    return out;
  }

  // ------------------------------------------------------------ render + bodies
  render(c: Ctx): void {
    const pose = this.pose;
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
      const spd = p.moving;
      if (spd < 0.2) idlePose(pose, c.time, p.drunk > 0 ? 1 : 0, p.seed);
      else walkPose(pose, p.phase, spd);
      if (p.drunk > 0) drunkOverlay(pose, p.drunk, c.time, p.seed);
      if (p.carry) {
        pose.skis = 2;
        pose.shR = 0.35;
        pose.elbowR = 2.2;
        pose.armOutR = 0.25;
      }
      if (p.sled) {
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
        if (lod < 0) continue;
        idlePose(pose, c.time, s.talkT > 0 ? 0 : s.variant, s.seed);
        if (s.drunk > 0) drunkOverlay(pose, s.drunk * 0.8, c.time, s.seed);
        if (s.skis) {
          pose.skis = 2;
          pose.shR = 0.35;
          pose.elbowR = 2.2;
          pose.armOutR = 0.25;
          pose.cup = false;
        }
        c.batch.add(s.x, s.y, s.z, s.talkYaw, pose, s.look, lod);
      }
  }
}
