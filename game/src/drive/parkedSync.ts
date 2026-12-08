/**
 * (netsync) Parked cars knocked about, shared between the players in a room.
 *
 * Parked cars are static world props (src/world/props.ts, same ids on every client) until a moving car gets
 * close; then the sim wakes them into real vehicles (VehicleState.propId) that can be shoved, spun, dented and
 * flipped (sim/vehicle.ts, sim/carCrash.ts). Only the client whose sim did the shoving moves the car, so:
 *
 *  - sender: any change of a woken, never-entered prop car's pose / damage that our own sim produced is sent as
 *    ["k", ...WireParked] (on change, <= 10/s per car, plus the final resting pose);
 *  - receiver: the car is woken if needed and eased to the received pose (no local physics while following);
 *    if our own sim knocks it meanwhile (it goes loose), we take over and become the sender;
 *  - the room remembers resting poses, so late joiners get them in Welcome.parked (net calls onParked with id 0).
 *  - (carfix) a prop car we get into is sent once with PK.taken (receivers drop / hide their parked copy, see
 *    DriveSystem.netTaken) and, once we have left it and it has stopped, once more without it at the spot we left it
 *    (receivers wake it there). The room keeps the last one, so late joiners see it too.
 *
 * Wiring: CrashFx.connectNet creates it, CrashFx.update calls update() every frame.
 */
import type { World } from "../types";
import type { SimState } from "../sim";
import type { FlipState, VehicleState } from "../sim/driveTypes";
import { driveOf } from "../sim/vehicle";
import type { Net } from "../net";
import { PK, wireToYaw, yawToWire, type WireParked } from "../net/protocol";
import { propsRegistry } from "../world/props";
import type { DriveSystem } from ".";

const SEND_MS = 100;
/** wake a prop for a remote pose when the player is this close to it (the sim's wakeProp range is 80 m) */
const WAKE_RANGE = 75;
const B = 101;

interface Track {
  /** last pose we sent or received (quantized key); changes from it that we did not receive are ours to send */
  key: string;
  sentAt: number;
  /** remote pose we are easing towards (null = ours / at rest) */
  target: WireParked | null;
  wakeAt: number;
  /** remote driver whose taken pose currently hides this prop */
  owner?: number;
  /** (carfix) we told the room we are driving this prop car (PK.taken sent, its "left here" pose not yet) */
  driving?: boolean;
}

/** change key (the alarm running out on its own is not news) */
const keyOf = (p: WireParked): string => `${p.slice(0, 8).join(",")},${p[8] & ~PK.alarm}`;

function wireOf(propId: number, v: VehicleState): WireParked {
  const dn = v.dent ?? [0, 0, 0, 0];
  const q = (k: number) => Math.max(0, Math.min(100, Math.round((dn[k] ?? 0) * 100)));
  const bu = v.bumper ?? [0, 0];
  let flags = 0;
  if (v.loose || (v.flip && !v.flip.rest) || v.air) flags |= PK.moving;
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

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class ParkedSync {
  private tracks = new Map<number, Track>();
  private time = 0;
  /** all cars together stay under the server's PARK_RATE (token bucket, 12/s burst 20) */
  private tok = 20;
  /** stats for debugging / tests (window.__levi?.impacts …) */
  readonly stats = { sent: 0, recv: 0, applied: 0 };

  constructor(
    private net: Net,
    private world: World,
    private drive: DriveSystem,
  ) {
    // id 0 = the room's memory on join: that alarm went off long ago
    net.onParked = (id, p) => this.receive(id, id === 0 ? (p.map((n, i) => (i === 8 ? n & ~PK.alarm : n)) as WireParked) : p);
    net.onParkedLeave = (id) => this.release(id);
  }

  private track(propId: number): Track {
    let t = this.tracks.get(propId);
    if (!t) this.tracks.set(propId, (t = { key: "", sentAt: -1, target: null, wakeAt: -1 }));
    return t;
  }

  private receive(owner: number, p: WireParked): void {
    this.stats.recv++;
    const t = this.track(p[0]);
    t.key = keyOf(p);
    // (carfix) someone else is driving it: no parked copy here (dropped in update) until they leave it somewhere
    if (p[8] & PK.taken) {
      this.drive.netTaken.add(p[0]);
      t.owner = owner || undefined;
      t.target = null;
      return;
    }
    this.drive.netTaken.delete(p[0]);
    t.owner = undefined;
    t.target = p;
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

  update(s: SimState, dt: number): void {
    this.time += dt;
    const d = driveOf(s);
    const online = this.net.client.isOnline;
    this.tok = Math.min(20, this.tok + dt * 12);
    const seen = new Set<number>();
    // (carfix) our parked copy of a car another player is driving: drop it (and its d.taken mark, so it can wake again)
    if (this.drive.netTaken.size) {
      const drop = d.vehicles.filter((v) => v.propId >= 0 && this.drive.netTaken.has(v.propId) && !v.entered && v.id !== d.current);
      if (drop.length) {
        d.vehicles = d.vehicles.filter((v) => !drop.includes(v));
        d.taken = d.taken.filter((id) => !drop.some((v) => v.propId === id));
      }
    }
    for (const v of d.vehicles) {
      if (v.propId < 0) continue;
      seen.add(v.propId);
      // a car somebody has sat in (us: it's ours now) is not a parked prop any more
      if (v.entered || v.id === d.current) {
        this.sendTaken(v, v.id === d.current, online); // (carfix)
        continue;
      }
      const t = this.tracks.get(v.propId);
      if (t?.target) {
        if (v.loose)
          t.target = null; // our own sim knocked it: we own it now (sent below)
        else {
          this.follow(v, t.target, dt);
          continue;
        }
      }
      const w = wireOf(v.propId, v);
      const key = keyOf(w);
      if (!t) {
        // first sight (just woken / loaded from the save): remember, only send if it is already moving
        const nt = this.track(v.propId);
        nt.key = v.loose ? "" : key;
        continue;
      }
      if (key === t.key || !online || this.time - t.sentAt < SEND_MS / 1000 || this.tok < 1) continue;
      if (this.net.sendParked(w)) {
        this.tok -= 1;
        this.stats.sent++;
        t.key = key;
        t.sentAt = this.time;
      }
    }
    // remote poses for props we haven't woken yet: wake them once we're close
    const p = s.player;
    for (const [propId, t] of this.tracks) {
      if (!t.target || seen.has(propId)) continue;
      if (d.taken.includes(propId)) {
        // taken but not a vehicle any more (driven off and gone): nothing to move
        if (!d.vehicles.some((q) => q.propId === propId)) t.target = null;
        continue;
      }
      const it = propsRegistry.current?.takeables()[propId];
      if (!it || (it.kind !== "car" && it.kind !== "van" && it.kind !== "pickup" && it.kind !== "snowmobile")) {
        // (vehicles) + parked pickups
        t.target = null;
        continue;
      }
      // (carfix) wake it where the pose says (a car left far from its spot), not only at its original spot
      const tx = t.target[1] / 100,
        tz = t.target[2] / 100;
      const away = Math.hypot(tx - it.x, tz - it.z) > 12;
      if (Math.hypot((away ? tx : it.x) - p.x, (away ? tz : it.z) - p.z) > WAKE_RANGE || this.time - t.wakeAt < 2) continue;
      t.wakeAt = this.time;
      if (away) this.drive.queueDrive({ a: "wakeProp", propId, kind: it.kind, x: tx, z: tz, yaw: wireToYaw(t.target[3]), color: it.color });
      else this.drive.queueDrive({ a: "wakeProp", propId, kind: it.kind, x: it.x, z: it.z, yaw: it.yaw + Math.PI, color: it.color });
    }
  }

  /**
   * (carfix) A prop car we sit in / sat in: PK.taken once when we drive it, then (out, stopped) one plain pose where we
   * left it. Cars entered in an earlier session are not announced (only transitions seen this session).
   */
  private sendTaken(v: VehicleState, driving: boolean, online: boolean): void {
    const t = this.track(v.propId);
    if (!online || this.tok < 1 || this.time - t.sentAt < SEND_MS / 1000) return;
    if (driving === !!t.driving) return;
    if (!driving && (Math.abs(v.speed) > 0.1 || v.rolling || v.loose || v.air)) return; // wait until it has stopped
    const w = wireOf(v.propId, v);
    w[8] &= ~(PK.moving | PK.alarm);
    if (driving) w[8] |= PK.taken;
    if (!this.net.sendParked(w)) return;
    this.tok -= 1;
    this.stats.sent++;
    t.sentAt = this.time;
    t.key = keyOf(w);
    t.target = null;
    t.driving = driving;
  }

  /** Ease a woken car to a remote pose; damage / dents / flags apply at once. */
  private follow(v: VehicleState, r: WireParked, dt: number): void {
    const [, xc, zc, yq, dmg, dent, roll, pitch, flags] = r;
    const tx = xc / 100,
      tz = zc / 100,
      tyaw = wireToYaw(yq);
    const far = Math.hypot(tx - v.x, tz - v.z) > 12;
    const k = far ? 1 : 1 - Math.exp(-dt * 12);
    v.x += (tx - v.x) * k;
    v.z += (tz - v.z) * k;
    v.yaw += wrap(tyaw - v.yaw) * k;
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
      f.roll += wrap(roll / 100 - f.roll) * k;
      f.pitch += wrap(pitch / 100 - f.pitch) * k;
      f.vr = f.vp = 0;
      f.rest = true; // no local tumbling: the sender's sim does that
      v.flip = f;
    } else v.flip = null;
    const done = Math.hypot(tx - v.x, tz - v.z) < 0.01 && Math.abs(wrap(tyaw - v.yaw)) < 0.002;
    if (done && !(flags & PK.moving)) {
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
        t.key = keyOf(wireOf(v.propId, v)); // whatever we now hold counts as received (no echo)
      }
    }
  }
}
