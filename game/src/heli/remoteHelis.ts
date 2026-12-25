import * as THREE from "three";
import { buildHelicopter, type Helicopter } from "./model";
import { ROTOR_R, SPOOL_DOWN_S, TALL_M } from "./pilot";
import { RotorVoice, rotorEngine } from "./rotorSound";
import type { Pose } from "./flight";
import { parkedFromWire } from "./proto";
import type { Tilted } from "./seats";
import type { HeliWire } from "./wire";
import type { Push } from "../world/liftLines";
import { CROWD_S, nearPad, onPad, type Spot3 } from "./padShare";

/** metres from the camera beyond which a parked helicopter is taken away */
const PARK_GONE_M = 150;
/** and within which one its owner reports is drawn */
const PARK_SEEN_M = 140;
/** seconds without a word from its owner after which a reported one counts as merely left behind */
const REPORT_S = 16;
/** metres a flown helicopter must be from where it was reported parked for the report to be out of date, and seconds a new report waits for the pilot to be drawn arriving there */
const REPORT_OLD_M = 15;
const REPORT_NEW_S = 1;
/** metres between two that are the same one, reported again under a new player id */
const SAME_M = 3;
/** metres over the ground beyond which a helicopter whose pilot stopped sending is taken away at once */
const AIR_GONE_M = 2;
/** how quickly the drawn tilt follows the wire, per second */
const TILT_K = 6;

export interface HeliPose extends Tilted {
  readonly landed: boolean;
}

interface Report extends Pose {
  age: number;
}

interface Shown {
  id: number;
  heli: Helicopter;
  yaw: number;
  landed: boolean;
  frame: number;
  rpm: number;
  pitch: number;
  roll: number;
  air: number;
  /** seconds it has been left with a pilot standing in its place */
  crowdT: number;
  /** where it was last seen and how fast it moves, m/s, for the sound */
  x: number;
  y: number;
  z: number;
  speed: number;
  climb: number;
  voice: RotorVoice | null;
}

const _cam = new THREE.Vector3();
const _at = new THREE.Vector3();
const STANDING: HeliWire = { pitch: 0, roll: 0, rpm: 0, landed: true };

export class RemoteHelis {
  readonly root = new THREE.Group();
  private shown = new Map<number, Shown>();
  private reports = new Map<number, Report>();
  private spare: Helicopter[] = [];
  private frameNo = 0;

  constructor(private heightAt: (x: number, z: number) => number) {
    this.root.name = "remote-helicopters";
  }

  get count(): number {
    return this.shown.size;
  }

  pose(id: number): HeliPose | null {
    return this.shown.get(id) ?? null;
  }

  /** true while the pilot of `id`'s helicopter is still at the controls (posed this frame or the one before) */
  flown(id: number): boolean {
    const s = this.shown.get(id);
    return !!s && s.frame >= this.frameNo - 1;
  }

  /** true while any of them, flown or left standing, is on or just above `pad` */
  occupies(pad: Spot3): boolean {
    for (const s of this.shown.values()) if (onPad(pad, s)) return true;
    return false;
  }

  /** true while a pilot sits in a helicopter standing where `h` does */
  crowds(h: Spot3): boolean {
    for (const s of this.shown.values()) if (s.landed && s.frame >= this.frameNo - 1 && onPad(h, s)) return true;
    return false;
  }

  /** true while a pilot with a lower id than `selfId` stands where `h` does: of two who rented at once, the lower id keeps the pad */
  outranks(selfId: number, h: Spot3): boolean {
    for (const s of this.shown.values()) if (s.id < selfId && s.landed && s.frame >= this.frameNo - 1 && onPad(h, s)) return true;
    return false;
  }

  /** adds every helicopter on the ground within `r` metres of x, z, its pilot in it or not */
  landedNear(x: number, z: number, r: number, out: { x: number; z: number }[]): void {
    for (const s of this.shown.values()) if (s.landed && Math.hypot(s.x - x, s.z - z) < r) out.push({ x: s.x, z: s.z });
  }

  eachLanded(fn: (at: Pose) => void): void {
    for (const s of this.shown.values()) if (s.landed && s.air <= AIR_GONE_M) fn(s);
  }

  /** tells `push` how far each one in the air moves the player's own at x, y, z out of its rotors */
  offFlying(x: number, y: number, z: number, selfId: number, push: Push): void {
    for (const s of this.shown.values()) {
      if (s.landed || s.frame < this.frameNo - 1 || Math.abs(y - s.y) >= TALL_M) continue;
      const dx = x - s.x,
        dz = z - s.z,
        d = Math.hypot(dx, dz);
      if (d >= ROTOR_R * 2) continue;
      // two in the very same place part ways by their ids
      if (d < 0.01) push(selfId < s.id ? ROTOR_R * 2 : -ROTOR_R * 2, 0);
      else push((dx / d) * (ROTOR_R * 2 - d), (dz / d) * (ROTOR_R * 2 - d));
    }
  }

  /** the pilot id of the nearest flown helicopter standing on its skids within `r` metres of x, z, or -1 */
  nearestLanded(x: number, z: number, r: number): number {
    let best = -1;
    let bd = r;
    for (const s of this.shown.values()) {
      if (!s.landed || s.frame < this.frameNo - 1) continue;
      const d = Math.hypot(s.x - x, s.z - z);
      if (d < bd) {
        bd = d;
        best = s.id;
      }
    }
    return best;
  }

  /** a message from player `id` about their empty helicopter; `rest` gives the height it stands at */
  hear(id: number, selfId: number, op: string, data: readonly unknown[], rest: (x: number, z: number) => number): void {
    if (id === selfId) return;
    // gone back to the company: the copy here stays until nobody is near enough to see it go
    if (op === "leave") this.reports.delete(id);
    const at = op === "mark" ? parkedFromWire(data) : null;
    if (!at) return;
    this.reports.set(id, { ...at, y: rest(at.x, at.z), age: 0 });
    for (const [other, s] of this.shown)
      if (other !== id && !this.flown(other) && !this.reports.has(other) && Math.hypot(s.x - at.x, s.z - at.z) < SAME_M) this.drop(other, s);
  }

  /** forgets what players who left the room reported: their ids are given to others */
  keepReports(players: { has(id: number): boolean }): void {
    for (const id of this.reports.keys()) if (!players.has(id)) this.reports.delete(id);
  }

  private add(id: number, x: number, y: number, z: number, yaw: number, w: HeliWire): Shown {
    const heli = this.spare.pop() ?? buildHelicopter();
    this.root.add(heli.group);
    const s: Shown = {
      id,
      heli,
      yaw,
      landed: w.landed,
      frame: -1,
      rpm: w.rpm,
      pitch: w.pitch,
      roll: w.roll,
      air: 0,
      crowdT: 0,
      x,
      y,
      z,
      speed: 0,
      climb: 0,
      voice: null,
    };
    this.shown.set(id, s);
    return s;
  }

  private stand(s: Shown, at: Pose): void {
    s.x = at.x;
    s.y = at.y;
    s.z = at.z;
    s.yaw = at.yaw;
    s.air = s.pitch = s.roll = 0;
    s.heli.group.visible = true;
    s.heli.group.position.set(at.x, at.y, at.z);
    s.heli.group.rotation.set(0, at.yaw, 0, "YXZ");
  }

  /** a pilot's pose this frame: x / z / yaw as remotes.ts interpolated them, `y` the skids' height */
  see(id: number, x: number, y: number, z: number, yaw: number, w: HeliWire, dt: number): void {
    const s = this.shown.get(id) ?? this.add(id, x, y, z, yaw, w);
    const r = this.reports.get(id);
    if (r && r.age > REPORT_NEW_S && Math.hypot(r.x - x, r.z - z) > REPORT_OLD_M) this.reports.delete(id);
    s.frame = this.frameNo;
    s.crowdT = 0;
    const k = 1 - Math.exp(-TILT_K * dt);
    s.pitch += (w.pitch - s.pitch) * k;
    s.roll += (w.roll - s.roll) * k;
    s.rpm = w.rpm;
    s.yaw = yaw;
    s.landed = w.landed;
    s.air = y - this.heightAt(x, z);
    if (dt > 0) {
      const kv = 1 - Math.exp(-4 * dt);
      s.speed += (Math.min(80, Math.hypot(x - s.x, z - s.z) / dt) - s.speed) * kv;
      s.climb += (Math.max(-20, Math.min(20, (y - s.y) / dt)) - s.climb) * kv;
    }
    s.x = x;
    s.y = y;
    s.z = z;
    const g = s.heli.group;
    g.visible = true;
    g.position.set(x, y, z);
    g.rotation.set(s.pitch, yaw, -s.roll, "YXZ");
  }

  /** `pad`: near it, one left standing goes when a pilot takes its place; `own`: the player's own helicopter while they sit in it on the ground */
  frame(camera: THREE.Camera, dt: number, pad: Spot3 | null, own: Spot3 | null): void {
    camera.getWorldPosition(_cam);
    for (const [id, r] of this.reports) {
      r.age += dt;
      if (r.age > REPORT_S) this.reports.delete(id);
      else if (!this.shown.has(id) && _cam.distanceTo(_at.set(r.x, r.y, r.z)) < PARK_SEEN_M) this.add(id, r.x, r.y, r.z, r.yaw, STANDING);
    }
    for (const [id, s] of this.shown) {
      if (s.frame !== this.frameNo) {
        const r = this.reports.get(id);
        if (r) this.stand(s, r);
        s.rpm = Math.max(0, s.rpm - dt / SPOOL_DOWN_S);
        s.crowdT = !r && nearPad(pad, s) && ((own && onPad(s, own)) || this.crowds(s)) ? s.crowdT + dt : 0;
        if (s.air > AIR_GONE_M || s.crowdT > CROWD_S || _cam.distanceTo(s.heli.group.position) > PARK_GONE_M) {
          this.drop(id, s);
          continue;
        }
        const g = s.heli.group;
        if (s.air > 0.3) {
          g.position.y -= s.air;
          s.y -= s.air;
          g.rotation.set(0, g.rotation.y, 0, "YXZ");
          s.air = s.pitch = s.roll = 0;
        }
        s.landed = true;
      }
      s.heli.spin(dt, s.rpm);
      this.sound(s, dt);
    }
    this.frameNo++;
  }

  private sound(s: Shown, dt: number): void {
    const e = rotorEngine();
    if (!e || s.rpm <= 0.01) {
      s.voice?.stop();
      s.voice = null;
      return;
    }
    s.voice ??= new RotorVoice(e, true);
    const parked = s.frame !== this.frameNo;
    s.voice.set(s.rpm, parked ? 0 : s.speed, parked ? 0 : s.climb, dt <= 0, s.heli.group.position);
  }

  private drop(id: number, s: Shown): void {
    s.voice?.stop();
    s.heli.group.removeFromParent();
    this.spare.push(s.heli);
    this.shown.delete(id);
  }

  clear(): void {
    for (const [id, s] of this.shown) this.drop(id, s);
    this.reports.clear();
  }
}
