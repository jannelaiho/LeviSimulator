import * as THREE from "three";
import { touchesSolid } from "../world/standingRoom";
import type { SimState, Command } from "../sim";
import { inTheWay, type WayWorld } from "../world/wayFree";
import { registerAction } from "../player/actions";
import { setThinSolids } from "../world/thinSolids";
import { InstBatch } from "../events/props";
import { fortBlockGeo, fortChunkGeo, fortSnowMat } from "../snowball/forts";
import { audio } from "../audio";
import { currentVehicle } from "../sim/vehicle";
import { KEPT_LIFE_S, type KnockNet } from "../props/knockNet";
import {
  FORT_BD,
  FORT_BH,
  FORT_BW,
  FORT_COLS,
  FORT_KEEP_MIN,
  FORT_ROOM_CAP,
  FORT_ROOM_ID,
  FORT_SLOTS,
  breakBits,
  placedMask,
  slotPose,
  standingCount,
} from "../snowman/fortKeep";

type Told = "no" | "small" | "kept";
const toldBy = (d: number[]): Told => (standingCount(d[5], d[6]) >= FORT_KEEP_MIN ? "kept" : "small");
const roomKeeps = (f: BuiltFort): boolean => f.told === "kept" && standingCount(f.n, f.mask) >= FORT_KEEP_MIN;

export interface BuiltFort {
  key: string;
  owner: number;
  fid: number;
  x: number;
  z: number;
  yaw: number;
  n: number;
  mask: number;
  hits: Uint8Array;
  pose: Float32Array;
  born: number;
  told: Told;
  listed: boolean;
  myFid: number;
}

interface Chunk {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  spin: number;
  t: number;
}

const MAX_MINE = 2;
const MAX_ALL = 14;
const BLOCK_HP = 2;
const ADD_REACH = 2.4;
const FIRST_AHEAD = 1.3;
const BLOCK_R = 0.45;
/** the wire rounds positions, so a wall the builder just managed must not fail here */
const HEARD_BLOCK_R = BLOCK_R - 0.1;
const CHUNK_CAP = 120;
const CHUNK_LIFE = 25;
const CAR_KNOCK = 2;
const FIRM_HIT = 2;
const RUN_KNOCK = 5;
const SKI_KNOCK = 4.2;
const SLIDE_KNOCK = 1.6;
const REANNOUNCE_S = 20;

const _pose = [0, 0, 0, 0];
const _n = new THREE.Vector3();

export interface BuiltFortsOptions {
  scene: THREE.Scene;
  world: WayWorld;
  getState: () => SimState;
  commands: Command[];
  net: KnockNet | null;
  busy: () => boolean;
}

type Placement = { obstacleNear(x: number, z: number, r: number): boolean; nearBuilding(x: number, z: number, m: number): boolean };

export class BuiltForts {
  readonly list: BuiltFort[] = [];
  private nextFid = 1 + Math.floor(Math.random() * 1e6);
  private batch: InstBatch;
  private lumps: InstBatch;
  private chunks: Chunk[] = [];
  private dirty = true;
  private gone: number[] = [];
  /** in the room's list but not shown; they take up its places all the same */
  private readonly unseen = new Set<string>();
  private solids: number[] = [];
  private solidTops: number[] = [];
  private reT = REANNOUNCE_S;
  readonly stats = { placed: 0, broke: 0, sent: 0, recv: 0 };

  constructor(private o: BuiltFortsOptions) {
    const mat = fortSnowMat();
    this.batch = new InstBatch(fortBlockGeo(), mat, MAX_ALL * FORT_SLOTS, "snowfort-built");
    this.lumps = new InstBatch(fortChunkGeo(), mat, CHUNK_CAP * 3, "snowfort-built-lumps");
    o.scene.add(this.batch.mesh, this.lumps.mesh);
    registerAction({
      id: "snowfort:pack",
      priority: 108,
      ground: true,
      label: (s) => (this.canPack(s) ? (this.wallFor(s) ? "Add the snowball to your fort" : "Pack the snowball into a fort wall") : null),
      run: (s) => this.pack(s),
    });
    o.net?.onRejoin.push((same) => this.rejoin(same));
    o.net?.onListed.push(() => this.listed());
    o.net?.onEcho.push((d) => this.echo(d));
  }

  private rename(f: BuiltFort, owner: number, fid: number, myFid: number): void {
    f.owner = owner;
    f.fid = fid;
    f.myFid = myFid;
    f.key = owner === 0 ? `me:${fid}` : `${owner}:${fid}`;
  }

  private rejoin(sameRoom: boolean): void {
    this.unseen.clear();
    for (let i = this.list.length - 1; i >= 0; i--) {
      const f = this.list[i];
      if (f.myFid) this.rename(f, 0, f.myFid, 0);
      if (f.owner !== 0) this.list.splice(i, 1);
      f.listed = false;
      // only a resume finds what the room does not keep still there, also after a second drop
      if (!sameRoom || (!this.o.net?.resumed && !roomKeeps(f))) f.told = "no";
    }
    this.dirty = true;
  }

  private listed(): void {
    this.gone.length = 0;
    // a full room shows a new fort without keeping it, so a missing one may still be standing
    const full = this.list.filter((f) => f.owner !== 0 || f.listed).length + this.unseen.size >= FORT_ROOM_CAP;
    for (const f of this.list.slice()) {
      if (f.owner === 0 && !f.listed) {
        if (!full && (roomKeeps(f) || (f.told !== "no" && this.o.net?.resumed))) {
          this.drop(f, false);
          continue;
        }
        f.told = "no";
      }
      this.announce(f);
    }
  }

  private echo(d: number[]): void {
    if (d[0] !== 7) return;
    const f = this.list.find((e) => (e.owner === 0 ? e.fid : e.myFid) === d[1]);
    if (!f) {
      if (this.gone.includes(d[1])) this.o.net?.send([9, d[1]], undefined, KEPT_LIFE_S);
      return;
    }
    f.told = toldBy(d);
    if (f.myFid) this.rename(f, 0, f.myFid, 0);
  }

  // the room's copy of an own fort goes by the room's id until the room has given it back
  private listedOwn(id: number, d: number[]): BuiltFort | undefined {
    const net = this.o.net;
    if (!net?.listing) return undefined;
    const f = this.list.find(
      (e) => e.owner === 0 && (id === net.selfId ? e.fid === d[1] : id === FORT_ROOM_ID && Math.round(e.x * 100) === d[2] && Math.round(e.z * 100) === d[3]),
    );
    if (!f) return undefined;
    f.listed = true;
    f.told = toldBy(d);
    if (id === FORT_ROOM_ID) this.rename(f, FORT_ROOM_ID, d[1], f.fid);
    return f;
  }

  private mine(): BuiltFort[] {
    return this.list.filter((f) => f.owner === 0);
  }

  canPack(s: SimState): boolean {
    const p = s.player;
    if (s.crime?.weapon?.id !== "snowball") return false;
    if (s.interior || s.blackout || p.mode !== "walk" || !p.grounded || p.speed > 2.5 || (s.brawl?.downT ?? 0) > 0) return false;
    if (p.bench || p.butt || this.o.busy()) return false;
    const w = this.o.world;
    if (p.onRoad || w.isOnRoad(p.x, p.z) || w.pisteAt(p.x, p.z)) return false;
    if (w.normalAt(p.x, p.z, _n).y < 0.94) return false;
    return !!this.wallFor(s) || this.newSpotFree(s);
  }

  private wallFor(s: SimState): BuiltFort | null {
    const p = s.player;
    for (const f of this.list) {
      if (f.owner !== 0 || f.n >= FORT_SLOTS) continue;
      slotPose(f.x, f.z, f.yaw, f.n, _pose);
      if (Math.hypot(_pose[0] - p.x, _pose[1] - p.z) < ADD_REACH) return f;
    }
    return null;
  }

  private spotFree(x: number, z: number): boolean {
    const w = this.o.world;
    const pl = (w as WayWorld & { placement?: Placement }).placement;
    if (pl && (pl.obstacleNear(x, z, BLOCK_R) || pl.nearBuilding(x, z, BLOCK_R))) return false;
    if (w.isOnRoad(x, z) || w.pisteAt(x, z) || inTheWay(w, x, z, BLOCK_R)) return false;
    for (const f of this.list) if (Math.hypot(f.x - x, f.z - z) < 4.5) return false;
    return true;
  }

  private wallInTheWay(x: number, z: number, yaw: number): boolean {
    for (let c = 0; c < FORT_COLS; c++) {
      slotPose(x, z, yaw, c, _pose);
      if (inTheWay(this.o.world, _pose[0], _pose[1], HEARD_BLOCK_R)) return true;
    }
    return false;
  }

  private newSpotFree(s: SimState): boolean {
    const p = s.player;
    const x = p.x - Math.sin(p.yaw) * FIRST_AHEAD,
      z = p.z - Math.cos(p.yaw) * FIRST_AHEAD;
    for (let c = 0; c < FORT_COLS; c++) {
      slotPose(x, z, p.yaw, c, _pose);
      if (!this.spotFree(_pose[0], _pose[1]) || touchesSolid(this.o.world, _pose[0], _pose[1], BLOCK_R)) return false;
    }
    return true;
  }

  private pack(s: SimState): boolean {
    if (!this.canPack(s)) return false;
    let f = this.wallFor(s);
    const p = s.player;
    if (!f) {
      const old = this.mine();
      for (let i = 0; i <= old.length - MAX_MINE; i++) this.drop(old[i], true);
      // the sim never wraps yaw, and the wire takes -π..π
      const yaw = Math.round(Math.atan2(Math.sin(p.yaw), Math.cos(p.yaw)) * 1000) / 1000;
      f = this.add(0, this.nextFid++, p.x - Math.sin(yaw) * FIRST_AHEAD, p.z - Math.cos(yaw) * FIRST_AHEAD, yaw, 0, 0);
    }
    f.n++;
    this.stats.placed++;
    this.o.commands.push({ type: "crime", cmd: { a: "pack" } });
    slotPose(f.x, f.z, f.yaw, f.n - 1, _pose);
    audio.play("thump", { x: _pose[0], y: p.y + 0.3, z: _pose[1] }, { gain: 0.4, pitch: 0.9 });
    this.announce(f);
    this.dirty = true;
    return true;
  }

  private add(owner: number, fid: number, x: number, z: number, yaw: number, n: number, mask: number): BuiltFort {
    const f: BuiltFort = {
      key: owner === 0 ? `me:${fid}` : `${owner}:${fid}`,
      owner,
      fid,
      x,
      z,
      yaw,
      n,
      mask,
      hits: new Uint8Array(FORT_SLOTS),
      pose: new Float32Array(FORT_SLOTS * 4),
      born: performance.now(),
      told: "no",
      listed: false,
      myFid: 0,
    };
    const w = this.o.world;
    for (let i = 0; i < FORT_SLOTS; i++) {
      slotPose(x, z, yaw, i, _pose);
      f.pose[i * 4] = _pose[0];
      f.pose[i * 4 + 1] = w.heightAt(_pose[0], _pose[1]) + FORT_BH / 2 + _pose[3] * FORT_BH - 0.04;
      f.pose[i * 4 + 2] = _pose[1];
      f.pose[i * 4 + 3] = _pose[2];
    }
    this.list.push(f);
    this.dirty = true;
    return f;
  }

  private announce(f: BuiltFort): void {
    const net = this.o.net;
    if ((f.owner !== 0 && !f.myFid) || !net || net.listing || f.n === 0) return;
    this.stats.sent++;
    const fid = f.myFid || f.fid;
    net.send(
      () => (this.list.includes(f) ? [7, fid, Math.round(f.x * 100), Math.round(f.z * 100), Math.round(f.yaw * 1000), f.n, f.mask & placedMask(f.n)] : null),
      `fort:${fid}`,
      KEPT_LIFE_S,
    );
  }

  private drop(f: BuiltFort, tell: boolean): void {
    const i = this.list.indexOf(f);
    if (i >= 0) this.list.splice(i, 1);
    if (tell && f.owner === 0) {
      this.gone.push(f.fid);
      this.o.net?.send([9, f.fid], undefined, KEPT_LIFE_S);
    }
    this.dirty = true;
  }

  private keyOf(owner: number, fid: number): string {
    return owner === this.o.net?.selfId ? `me:${fid}` : `${owner}:${fid}`;
  }

  receive(id: number, d: number[]): boolean {
    if (d[0] < 7 || d[0] > 10) return false;
    this.stats.recv++;
    if (d[0] === 7 && d.length >= 7) {
      const key = this.keyOf(id, d[1]);
      let f = this.listedOwn(id, d) ?? this.list.find((e) => e.key === key);
      if (!f) {
        const x = d[2] / 100,
          z = d[3] / 100;
        if (!Number.isFinite(x + z)) return true;
        if (this.wallInTheWay(x, z, d[4] / 1000)) {
          if (this.o.net?.listing) this.unseen.add(key);
          return true;
        }
        if (this.list.length >= MAX_ALL && !this.dropOldestRemote()) return true;
        const n = Math.max(0, Math.min(FORT_SLOTS, d[5])),
          mask = d[6] & placedMask(n);
        if (standingCount(n, mask) === 0) return true;
        const mine = id === this.o.net?.selfId;
        if (mine && this.gone.includes(d[1])) {
          this.o.net?.send([9, d[1]], undefined, KEPT_LIFE_S);
          return true;
        }
        f = this.add(mine ? 0 : id, d[1], x, z, d[4] / 1000, n, mask);
        f.listed = mine;
        if (mine) f.told = toldBy(d);
      }
      f.n = Math.max(f.n, Math.min(FORT_SLOTS, d[5]));
      this.knockBits(f, d[6], 0, 0, false);
      this.dirty = true;
    } else if (d[0] === 8 && d.length >= 4) {
      const f = this.list.find((e) => e.key === this.keyOf(d[1], d[2]));
      if (f) this.knockBits(f, d[3], 0, 0, false);
    } else if (d[0] === 9 && d.length >= 2) {
      const key = `${id}:${d[1]}`;
      this.unseen.delete(key);
      const f = this.list.find((e) => e.key === key);
      if (f) this.drop(f, false);
    } else if (d[0] === 10 && d.length >= 4 && id === FORT_ROOM_ID) {
      const key = this.keyOf(d[1], d[2]);
      if (this.unseen.delete(key) && d[3] > 0) this.unseen.add(`${FORT_ROOM_ID}:${d[3]}`);
      const f = this.list.find((e) => e.key === key);
      if (!f) return true;
      if (d[3] <= 0) this.drop(f, false);
      else {
        f.key = `${FORT_ROOM_ID}:${d[3]}`;
        f.owner = FORT_ROOM_ID;
        f.fid = d[3];
      }
    }
    return true;
  }

  private dropOldestRemote(): boolean {
    const p = this.o.getState().player;
    let best: BuiltFort | null = null;
    for (const f of this.list) if (f.owner !== 0 && Math.hypot(f.x - p.x, f.z - p.z) > 40 && (!best || f.born < best.born)) best = f;
    if (best) this.drop(best, false);
    return !!best;
  }

  private knockBits(f: BuiltFort, bits: number, fx: number, fz: number, relay: boolean): void {
    const fresh = bits & placedMask(f.n) & ~f.mask;
    if (!fresh) return;
    f.mask |= fresh;
    for (let i = 0; i < FORT_SLOTS; i++) if (fresh & (1 << i)) this.tumble(f, i, fx, fz);
    this.stats.broke++;
    this.dirty = true;
    const net = this.o.net;
    if (relay && net) net.send(() => [8, f.owner === 0 ? net.selfId : f.owner, f.fid, f.mask & placedMask(f.n)], `fortknock:${f.key}`, KEPT_LIFE_S);
    if (standingCount(f.n, f.mask) === 0) {
      if (f.myFid) this.gone.push(f.myFid);
      if (f.owner === 0) this.drop(f, true);
      else this.drop(f, false);
    }
  }

  private tumble(f: BuiltFort, i: number, fx: number, fz: number): void {
    if (this.chunks.length >= CHUNK_CAP) this.chunks.shift();
    this.chunks.push({
      x: f.pose[i * 4],
      y: f.pose[i * 4 + 1],
      z: f.pose[i * 4 + 2],
      vx: fx * 1.2 + (Math.random() - 0.5) * 0.6,
      vy: 0.8 + Math.random() * 0.6,
      vz: fz * 1.2 + (Math.random() - 0.5) * 0.6,
      spin: (Math.random() - 0.5) * 6,
      t: 0,
    });
  }

  breakSlot(f: BuiltFort, i: number, fx: number, fz: number, relay: boolean): void {
    audio.play("crunch", { x: f.pose[i * 4], y: f.pose[i * 4 + 1], z: f.pose[i * 4 + 2] }, { gain: 0.6, pitch: 0.7 });
    this.knockBits(f, breakBits(i), fx, fz, relay);
  }

  private standing(f: BuiltFort, i: number): boolean {
    return i < f.n && !(f.mask & (1 << i));
  }

  hit(x: number, y: number, z: number, r: number, n: THREE.Vector3): number {
    for (let k = 0; k < this.list.length; k++) {
      const f = this.list[k];
      if (Math.abs(f.x - x) > 6 || Math.abs(f.z - z) > 6) continue;
      for (let i = 0; i < f.n; i++) {
        if (!this.standing(f, i)) continue;
        const bx = f.pose[i * 4],
          by = f.pose[i * 4 + 1],
          bz = f.pose[i * 4 + 2],
          yaw = f.pose[i * 4 + 3];
        const c = Math.cos(yaw),
          sn = Math.sin(yaw);
        const dx = x - bx,
          dz = z - bz;
        const lx = dx * c - dz * sn,
          lz = dx * sn + dz * c,
          ly = y - by;
        const hx = FORT_BW / 2 + r,
          hz = FORT_BD / 2 + r,
          hy = FORT_BH / 2 + r;
        if (Math.abs(lx) > hx || Math.abs(lz) > hz || Math.abs(ly) > hy) continue;
        const px = hx - Math.abs(lx),
          pz = hz - Math.abs(lz),
          py = hy - Math.abs(ly);
        if (py < px && py < pz) n.set(0, Math.sign(ly) || 1, 0);
        else if (pz < px) {
          const sz = Math.sign(lz) || 1;
          n.set(sn * sz, 0, c * sz);
        } else {
          const sx = Math.sign(lx) || 1;
          n.set(c * sx, 0, -sn * sx);
        }
        return k * FORT_SLOTS + i;
      }
    }
    return -1;
  }

  inFort(x: number, z: number): boolean {
    for (const f of this.list) {
      if (Math.abs(f.x - x) > 5 || Math.abs(f.z - z) > 5) continue;
      for (let i = 0; i < Math.min(f.n, FORT_COLS); i++) if (this.standing(f, i) && Math.hypot(f.pose[i * 4] - x, f.pose[i * 4 + 2] - z) < FORT_BW) return true;
    }
    return false;
  }

  damage(idx: number, dmg: number, fx: number, fz: number, mine: boolean): boolean {
    const f = this.list[Math.floor(idx / FORT_SLOTS)];
    const i = idx % FORT_SLOTS;
    if (!mine || !f || !this.standing(f, i)) return false;
    f.hits[i] = Math.min(255, f.hits[i] + dmg);
    if (f.hits[i] < BLOCK_HP) return false;
    this.breakSlot(f, i, fx, fz, mine);
    return true;
  }

  strike(x: number, y: number, z: number, fx: number, fz: number, reach: number, impulse: number, kick: boolean): boolean {
    for (let d = 0; d <= reach + 1e-6; d += 0.15) {
      const idx = this.columnBlock(x + fx * d, y, z + fz * d, kick);
      if (idx < 0) continue;
      const f = this.list[Math.floor(idx / FORT_SLOTS)],
        i = idx % FORT_SLOTS;
      const at = { x: f.pose[i * 4], y: f.pose[i * 4 + 1], z: f.pose[i * 4 + 2] };
      if (!this.damage(idx, impulse >= FIRM_HIT ? BLOCK_HP : 1, fx, fz, true)) audio.play("thump", at, { gain: 0.5, pitch: 0.9 });
      return true;
    }
    return false;
  }

  private columnBlock(x: number, y: number, z: number, lowest: boolean): number {
    for (let k = 0; k < this.list.length; k++) {
      const f = this.list[k];
      if (Math.abs(f.x - x) > 6 || Math.abs(f.z - z) > 6 || Math.abs(f.pose[1] - y) > 1.6) continue;
      let found = -1;
      for (let i = 0; i < f.n; i++) {
        if (!this.standing(f, i)) continue;
        const dx = x - f.pose[i * 4],
          dz = z - f.pose[i * 4 + 2],
          c = Math.cos(f.pose[i * 4 + 3]),
          sn = Math.sin(f.pose[i * 4 + 3]);
        if (Math.abs(dx * c - dz * sn) > FORT_BW / 2 || Math.abs(dx * sn + dz * c) > FORT_BD / 2) continue;
        found = i;
        if (lowest) break;
      }
      if (found >= 0) return k * FORT_SLOTS + found;
    }
    return -1;
  }

  private ram(x: number, z: number, r: number, ux: number, uz: number): boolean {
    let any = false;
    for (let k = this.list.length - 1; k >= 0; k--) {
      const f = this.list[k];
      if (Math.abs(f.x - x) > 6 || Math.abs(f.z - z) > 6) continue;
      let bits = 0;
      for (let i = 0; i < f.n; i++) if (this.standing(f, i) && Math.hypot(f.pose[i * 4] - x, f.pose[i * 4 + 2] - z) < r + FORT_BD / 2) bits |= breakBits(i);
      if (bits) {
        const at = bits & -bits;
        const i = 31 - Math.clz32(at);
        audio.play("crunch", { x: f.pose[i * 4], y: f.pose[i * 4 + 1], z: f.pose[i * 4 + 2] }, { gain: 0.7, pitch: 0.6 });
        this.knockBits(f, bits, ux, uz, true);
        any = true;
      }
    }
    return any;
  }

  tick(s: SimState): void {
    if (!this.list.length || s.interior) return;
    const p = s.player;
    const v = Math.hypot(p.vx, p.vz);
    if (p.mode === "drive") {
      const car = currentVehicle(s);
      if (car && Math.abs(car.speed) > CAR_KNOCK) {
        const cl = Math.hypot(car.vx, car.vz) || 1;
        this.ram(car.x + (car.vx / cl) * 1.2, car.z + (car.vz / cl) * 1.2, 1.1, car.vx / cl, car.vz / cl);
      }
      return;
    }
    if (v < SLIDE_KNOCK) return;
    const ux = p.vx / v,
      uz = p.vz / v;
    const sliding = p.mode === "crashed" || (p.mode === "ski" && p.butt);
    if (sliding || (p.mode === "ski" && v >= SKI_KNOCK) || (p.mode === "walk" && v >= RUN_KNOCK)) {
      this.ram(p.x + ux * 0.4, p.z + uz * 0.4, 0.45, ux, uz);
    }
  }

  frame(dt: number): void {
    if ((this.reT -= dt) <= 0) {
      this.reT = REANNOUNCE_S;
      for (const f of this.list) this.announce(f);
    }
    const moving = this.chunks.length > 0;
    if (!this.dirty && !moving) return;
    if (this.dirty) this.publishSolids();
    this.dirty = false;
    this.batch.begin();
    for (const f of this.list) {
      for (let i = 0; i < f.n; i++) if (this.standing(f, i)) this.batch.add(f.pose[i * 4], f.pose[i * 4 + 1], f.pose[i * 4 + 2], f.pose[i * 4 + 3]);
    }
    this.batch.end();
    this.lumps.begin();
    const w = this.o.world;
    for (let i = this.chunks.length - 1; i >= 0; i--) {
      const c = this.chunks[i];
      c.t += dt;
      if (c.t > CHUNK_LIFE) {
        this.chunks.splice(i, 1);
        continue;
      }
      const g = w.heightAt(c.x, c.z) + 0.12;
      if (c.y > g) {
        c.vy -= 9.81 * dt;
        c.x += c.vx * dt;
        c.z += c.vz * dt;
        c.y = Math.max(g, c.y + c.vy * dt);
      }
      // the last seconds they slump into the snow
      const sink = Math.max(0, c.t - (CHUNK_LIFE - 3)) * 0.08;
      const sc = Math.max(0.55, 1 - c.t * 0.02);
      for (let k = 0; k < 3; k++) {
        const a = c.spin + k * 2.1;
        this.lumps.add(c.x + Math.cos(a) * 0.22, c.y - 0.1 - sink + (k === 2 ? 0.08 : 0), c.z + Math.sin(a) * 0.22, a, sc * (0.8 + k * 0.15));
      }
    }
    this.lumps.end();
  }

  private publishSolids(): void {
    const out = this.solids;
    const tops = this.solidTops;
    out.length = tops.length = 0;
    for (const f of this.list)
      for (let i = 0; i < Math.min(f.n, FORT_COLS); i++)
        if (this.standing(f, i)) {
          out.push(f.pose[i * 4], f.pose[i * 4 + 2], FORT_BW / 2, FORT_BD / 2, f.pose[i * 4 + 3]);
          tops.push(this.columnTop(f, i));
        }
    setThinSolids("snowfort:built", out, undefined, tops);
  }

  private columnTop(f: BuiltFort, column: number): number {
    let top = Number.NEGATIVE_INFINITY;
    for (let i = column; i < f.n; i += FORT_COLS) if (this.standing(f, i)) top = f.pose[i * 4 + 1] + FORT_BH / 2;
    return top;
  }

  debug(): { key: string; x: number; z: number; n: number; standing: number }[] {
    return this.list.map((f) => ({ key: f.key, x: f.x, z: f.z, n: f.n, standing: standingCount(f.n, f.mask) }));
  }
}
