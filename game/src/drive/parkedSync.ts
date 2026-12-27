import type { World } from "../types";
import type { SimState } from "../sim";
import type { FlipState, VehicleState } from "../sim/driveTypes";
import { driveOf } from "../sim/vehicle";
import { isMoving } from "../sim/vehicleBase";
import type { Net } from "../net";
import { senderNear } from "../net/heard";
import { PARK_RANGE_CM, PARK_STILL_MS, PK, releaseParked, wireToYaw, yawToWire, type WireParked } from "../net/protocol";
import { propsRegistry } from "../world/props";
import { PROP_KIND } from "./propKinds";
import type { DriveSystem } from ".";
import { wrapAngle } from "../math.ts";

const SEND_MS = 100;
// slightly under the sim's 80 m wakeProp range
const WAKE_RANGE = 75;
/** only from here can a car be taken from the player who drives it */
const TAKE_OVER_M = 100;
/** the room knows my new position by then */
const HEARD_S = 0.5;
/** a car closer than this to its own place counts as standing there */
const MOVED_M = 1;
/** more than I can say while a dead connection still looks alive */
const KNOWN_KEPT = 400;
const B = 101;

interface Track {
  key: string;
  sentAt: number;
  target: WireParked | null;
  heardAt?: number;
  wakeAt: number;
  owner?: number;
  driving?: boolean;
  /** what I last said of it may be unknown to the room, or overruled by now */
  sayAgain?: boolean;
  /** the room holds it as driven by me, so it hears from anywhere where I left it */
  held?: boolean;
  /** where the room last saw a car that it says I drive */
  roomPose?: WireParked;
  /** when I was last too far from it, or indoors, for the room to hear of it */
  awayAt?: number;
  /** the places the room may have for it if nobody else moved it: the last one heard and those I said since */
  known?: string[];
  /** I moved it, but the room has no place for it: it hears when I am near */
  untold?: boolean;
}

const keyOf = (p: WireParked): string => `${p.slice(0, 8).join(",")},${p[8] & ~PK.alarm}`;

function wireOf(propId: number, v: VehicleState): WireParked {
  const dn = v.dent ?? [0, 0, 0, 0];
  const q = (k: number) => Math.max(0, Math.min(100, Math.round((dn[k] ?? 0) * 100)));
  const bu = v.bumper ?? [0, 0];
  let flags = 0;
  if (isMoving(v)) flags |= PK.moving;
  if ((v.alarm ?? 0) > 0) flags |= PK.alarm;
  if (v.flip) flags |= PK.flip;
  if (v.airbag) flags |= PK.airbag;
  if (v.cracked) flags |= PK.cracked;
  flags |= ((bu[0] ?? 0) & 3) << 8;
  flags |= ((bu[1] ?? 0) & 3) << 10;
  const ang = (a: number) => Math.max(-700, Math.min(700, Math.round(Math.atan2(Math.sin(a), Math.cos(a)) * 100)));
  return [
    propId,
    Math.round(v.x * 100),
    Math.round(v.z * 100),
    yawToWire(v.yaw),
    Math.max(0, Math.min(200, Math.round(v.damage))),
    q(0) + q(1) * B + q(2) * B * B + q(3) * B * B * B,
    v.flip ? ang(v.flip.roll) : 0,
    v.flip ? ang(v.flip.pitch) : 0,
    flags,
  ];
}

export class ParkedSync {
  private tracks = new Map<number, Track>();
  private time = 0;
  private tok = 20;
  private sitsIn = -1;
  private justIn = false;
  readonly stats = { sent: 0, recv: 0, applied: 0 };

  constructor(
    private net: Net,
    private world: World,
    private drive: DriveSystem,
  ) {
    net.onParked = (id, p) => this.receive(id, id === 0 ? (p.map((n, i) => (i === 8 ? n & ~PK.alarm : n)) as WireParked) : p);
    net.onParkedLeave = (id) => this.release(id);
    net.onParkedAfresh = (mine) => this.afresh(mine);
  }

  /** Whether the room says that a car stands about here, also one my game has not put up yet, `but` for those it may ignore. */
  heardAt(x: number, z: number, m: number, but: (propId: number, x: number, z: number) => boolean): boolean {
    for (const [id, t] of this.tracks) {
      if (!t.target) continue;
      const tx = t.target[1] / 100;
      const tz = t.target[2] / 100;
      if (Math.hypot(tx - x, tz - z) < m && !but(id, tx, tz)) return true;
    }
    return false;
  }

  restsAway(propId: number, x: number, z: number, m: number): boolean {
    const p = this.tracks.get(propId)?.target;
    return !!p && !(p[8] & PK.moving) && Math.hypot(p[1] / 100 - x, p[2] / 100 - z) > m;
  }

  unreported(propId: number): boolean {
    const t = this.tracks.get(propId);
    return !!t && (!!t.driving || !!t.untold);
  }

  /** Says where a car stands before it is cleared away: the room may have forgotten it, and believes me about a far place only when it knows this one. */
  restate(v: VehicleState): boolean {
    if (!this.net.client.isOnline) return true;
    const w = wireOf(v.propId, v);
    if (this.tok < 1 || !this.net.sendParked(w)) return false;
    this.tok -= 1;
    this.stats.sent++;
    this.said(this.track(v.propId), w);
    return true;
  }

  private track(propId: number): Track {
    let t = this.tracks.get(propId);
    if (!t) this.tracks.set(propId, (t = { key: "", sentAt: -1, target: null, wakeAt: -1 }));
    return t;
  }

  /** Mine to report while I drive it and until I have said where it came to rest; after that it is a parked car like any other. */
  private mine(v: VehicleState, current: number): boolean {
    return v.id === current || !!this.tracks.get(v.propId)?.driving;
  }

  private receive(owner: number, p: WireParked): void {
    this.stats.recv++;
    if (owner && !this.free(owner, p)) return;
    const t = this.track(p[0]);
    t.untold = false;
    const taken = !!(p[8] & PK.taken);
    const place = keyOf(releaseParked(p));
    // somebody took or moved it before I could tell where I had left it
    if (t.driving && !t.held && p[0] !== this.sitsIn && (taken || !t.known?.includes(place))) t.driving = false;
    t.known = [place];
    if (t.driving && taken && !owner) {
      if (t.held) t.roomPose = p;
      return;
    }
    if (t.driving && !taken) t.sayAgain = true;
    t.key = keyOf(p);
    if (taken) {
      this.drive.netTaken.add(p[0]);
      t.owner = owner || undefined;
      t.target = null;
      return;
    }
    this.drive.netTaken.delete(p[0]);
    t.owner = undefined;
    t.target = p;
    t.heardAt = this.time;
  }

  private free(sender: number, p: WireParked): boolean {
    const driver = this.tracks.get(p[0])?.owner;
    if (!driver || driver === sender || !this.net.remotes.map.get(driver)?.cur) return true;
    return senderNear(this.net.remotes.map, driver, p[1] / 100, p[2] / 100, TAKE_OVER_M);
  }

  private release(owner: number): void {
    for (const [propId, t] of this.tracks) {
      if (t.owner !== owner) continue;
      this.drive.netTaken.delete(propId);
      t.owner = undefined;
      t.target = null;
      t.key = "";
    }
  }

  /** Another room, or the same one after a break: who drives what is told anew. `mine` are the cars the room holds as driven by me, null when it kept my place but does not say. */
  private afresh(mine: readonly number[] | null): void {
    this.drive.netTaken.clear();
    this.justIn = this.net.client.isOnline;
    for (const t of this.tracks.values()) {
      if (this.justIn) t.target = null;
      t.untold = false;
      t.owner = undefined;
      t.roomPose = undefined;
      t.held = !mine && t.driving;
      if (t.driving) t.sayAgain = true;
    }
    for (const propId of mine ?? []) {
      const t = this.track(propId);
      t.driving = t.held = true;
    }
  }

  /** Cars that stand away from their own place, by another room or from before this page, and that this room did not name. */
  private findUntold(vehicles: readonly VehicleState[]): void {
    const homes = propsRegistry.current?.takeables();
    if (!homes) return;
    this.justIn = false;
    for (const v of vehicles) {
      const home = v.propId >= 0 && !v.impounded ? homes[v.propId] : undefined;
      if (!home || Math.hypot(home.x - v.x, home.z - v.z) < MOVED_M) continue;
      const t = this.track(v.propId);
      t.untold = !t.target && !t.driving && !this.drive.netTaken.has(v.propId);
    }
  }

  update(s: SimState, dt: number): void {
    this.time += dt;
    const d = driveOf(s);
    const online = this.net.client.isOnline;
    this.tok = Math.min(20, this.tok + dt * 12);
    if (this.justIn && online) this.findUntold(d.vehicles);
    const seen = new Set<number>();
    this.sitsIn = -1;
    if (this.drive.netTaken.size) {
      const drop = d.vehicles.filter((v) => v.propId >= 0 && this.drive.netTaken.has(v.propId) && !this.mine(v, d.current));
      if (drop.length) {
        d.vehicles = d.vehicles.filter((v) => !drop.includes(v));
        d.taken = d.taken.filter((id) => !drop.some((v) => v.propId === id));
      }
    }
    for (const v of d.vehicles) {
      if (v.propId < 0) continue;
      seen.add(v.propId);
      if (v.id === d.current) this.sitsIn = v.propId;
      if (this.mine(v, d.current)) {
        this.sendTaken(v, v.id === d.current, online, s);
        continue;
      }
      const t = this.tracks.get(v.propId);
      if (t?.target) {
        if (v.loose) t.target = null;
        else {
          this.follow(v, t.target, dt, this.time - (t.heardAt ?? 0) > PARK_STILL_MS / 1000);
          continue;
        }
      }
      const w = wireOf(v.propId, v);
      const key = keyOf(w);
      if (!t) {
        const nt = this.track(v.propId);
        nt.key = v.loose ? "" : key;
        continue;
      }
      const untold = !!t.untold && !v.loose;
      if (untold && !this.waitedNear(s, v, t)) continue;
      if ((key === t.key && !untold) || !online || this.time - t.sentAt < SEND_MS / 1000 || this.tok < 1) continue;
      if (this.net.sendParked(w)) {
        this.tok -= 1;
        this.stats.sent++;
        if (untold) t.untold = false;
        t.key = key;
        this.said(t, w);
        t.sentAt = this.time;
      }
    }
    const p = s.player;
    for (const [propId, t] of this.tracks) {
      if (t.roomPose && !seen.has(propId)) this.giveBack(t, t.roomPose);
      if (!t.target || seen.has(propId)) continue;
      if (d.taken.includes(propId)) {
        if (!d.vehicles.some((q) => q.propId === propId)) t.target = null;
        continue;
      }
      const it = propsRegistry.current?.takeables()[propId];
      if (!it || !PROP_KIND[it.kind]) {
        t.target = null;
        continue;
      }
      const tx = t.target[1] / 100,
        tz = t.target[2] / 100;
      const away = Math.hypot(tx - it.x, tz - it.z) > 12;
      if (Math.hypot((away ? tx : it.x) - p.x, (away ? tz : it.z) - p.z) > WAKE_RANGE || this.time - t.wakeAt < 2) continue;
      this.wake(propId, t, t.target, false);
    }
  }

  private wake(propId: number, t: Track, target: WireParked, far: boolean): void {
    const it = propsRegistry.current?.takeables()[propId];
    const kind = it && PROP_KIND[it.kind];
    if (!kind) return;
    t.wakeAt = this.time;
    const tx = target[1] / 100,
      tz = target[2] / 100;
    if (Math.hypot(tx - it.x, tz - it.z) > 12)
      this.drive.queueDrive({ a: "wakeProp", propId, kind, x: tx, z: tz, yaw: wireToYaw(target[3]), color: it.color, far });
    else this.drive.queueDrive({ a: "wakeProp", propId, kind, x: it.x, z: it.z, yaw: it.yaw + Math.PI, color: it.color, far });
  }

  /** Puts up a car that stands elsewhere, however far, so that its own place is seen to be empty. */
  putUp(propId: number): void {
    const t = this.tracks.get(propId);
    if (t?.target) this.wake(propId, t, t.target, true);
  }

  private said(t: Track, w: WireParked): void {
    t.known ??= [];
    if (t.known.push(keyOf(releaseParked(w))) > KNOWN_KEPT) t.known.shift();
  }

  /** The save this page began with is older than the drive, so nobody has the car. */
  private giveBack(t: Track, pose: WireParked): void {
    if (this.tok < 1) return;
    const free = releaseParked(pose);
    if (!this.net.sendParked(free)) return;
    this.tok -= 1;
    this.stats.sent++;
    t.driving = t.held = false;
    t.roomPose = undefined;
    t.key = keyOf(free);
    this.said(t, free);
    t.target = free;
  }

  /** The room refuses a parked car from somebody indoors or far from it, unless it holds the car as theirs. */
  private heardFrom(s: SimState, v: VehicleState): boolean {
    return !s.interior && Math.hypot(s.player.x - v.x, s.player.z - v.z) * 100 < PARK_RANGE_CM - 1000;
  }

  private waitedNear(s: SimState, v: VehicleState, t: Track): boolean {
    if (!this.heardFrom(s, v)) t.awayAt = this.time;
    return t.awayAt === undefined || this.time - t.awayAt >= HEARD_S;
  }

  private sendTaken(v: VehicleState, driving: boolean, online: boolean, s: SimState): void {
    const t = this.track(v.propId);
    if (!online || this.tok < 1 || this.time - t.sentAt < SEND_MS / 1000) return;
    if (driving === !!t.driving && !(driving && t.sayAgain)) return;
    if (!driving && isMoving(v)) return;
    if (!driving && !t.held) {
      if (!this.waitedNear(s, v, t)) return;
    }
    const w = wireOf(v.propId, v);
    w[8] &= ~(PK.moving | PK.alarm);
    if (driving) w[8] |= PK.taken;
    if (!this.net.sendParked(w)) return;
    this.tok -= 1;
    this.stats.sent++;
    t.sentAt = this.time;
    t.key = keyOf(w);
    this.said(t, w);
    t.target = null;
    t.driving = driving;
    t.sayAgain = t.untold = false;
    t.held = driving;
    t.roomPose = undefined;
    t.owner = undefined;
    this.drive.netTaken.delete(v.propId);
  }

  private follow(v: VehicleState, r: WireParked, dt: number, still: boolean): void {
    const [, xc, zc, yq, dmg, dent, roll, pitch, flags] = r;
    const tx = xc / 100,
      tz = zc / 100,
      tyaw = wireToYaw(yq);
    const far = Math.hypot(tx - v.x, tz - v.z) > 12;
    const k = far ? 1 : 1 - Math.exp(-dt * 12);
    v.x += (tx - v.x) * k;
    v.z += (tz - v.z) * k;
    v.yaw += wrapAngle(tyaw - v.yaw) * k;
    v.vx = v.vz = v.speed = 0;
    v.spinV = 0;
    v.loose = false;
    v.air = false;
    v.y = this.world.heightAt(v.x, v.z);
    if (dmg > v.damage) v.damage = dmg;
    const dn = [dent % B, Math.floor(dent / B) % B, Math.floor(dent / (B * B)) % B, Math.floor(dent / (B * B * B)) % B].map((n) => n / 100);
    v.dent = (v.dent ?? [0, 0, 0, 0]).map((o, i) => Math.max(o, dn[i]));
    const bu = [(flags >> 8) & 3, (flags >> 10) & 3];
    v.bumper = (v.bumper ?? [0, 0]).map((o, i) => Math.max(o, bu[i]));
    if (flags & PK.airbag) v.airbag = true;
    if (flags & PK.cracked) v.cracked = true;
    if (flags & PK.alarm) {
      if (!v.alarm || v.alarm <= 0) v.alarm = 6;
    }
    if (flags & PK.flip) {
      const f: FlipState = v.flip ?? { roll: 0, pitch: 0, vr: 0, vp: 0, rest: true, push: 0, q: 0 };
      f.roll += wrapAngle(roll / 100 - f.roll) * k;
      f.pitch += wrapAngle(pitch / 100 - f.pitch) * k;
      f.vr = f.vp = 0;
      f.rest = true;
      v.flip = f;
    } else v.flip = null;
    const done = Math.hypot(tx - v.x, tz - v.z) < 0.01 && Math.abs(wrapAngle(tyaw - v.yaw)) < 0.002;
    if (done && (still || !(flags & PK.moving))) {
      v.x = tx;
      v.z = tz;
      v.yaw = tyaw;
      if (v.flip) {
        v.flip.roll = roll / 100;
        v.flip.pitch = pitch / 100;
      }
      this.stats.applied++;
      const t = this.tracks.get(v.propId);
      if (t) {
        t.target = null;
        t.key = keyOf(wireOf(v.propId, v));
      }
    }
  }
}
