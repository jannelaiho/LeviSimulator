import * as THREE from "three";
import { buildHelicopter, type Helicopter } from "./model";
import { SPOOL_DOWN_S } from "./pilot";
import { RotorVoice, rotorEngine } from "./rotorSound";
import type { HeliWire } from "./wire";
import { onPad, type Spot3 } from "./padShare";

/** metres from the camera beyond which a parked helicopter is taken away */
const PARK_GONE_M = 150;
/** metres over the ground beyond which a helicopter whose pilot stopped sending is taken away at once */
const AIR_GONE_M = 2;
/** seconds a pilot must stand on the pad to claim it: one who boards beside it is drawn gliding across it for a moment */
const CLAIM_S = 1;
/** how quickly the drawn tilt follows the wire, per second */
const TILT_K = 6;

export interface HeliPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly landed: boolean;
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
  /** where it was last seen and how fast it moves, m/s, for the sound */
  x: number;
  y: number;
  z: number;
  speed: number;
  climb: number;
  voice: RotorVoice | null;
}

const _cam = new THREE.Vector3();

export class RemoteHelis {
  readonly root = new THREE.Group();
  private shown = new Map<number, Shown>();
  private spare: Helicopter[] = [];
  private frameNo = 0;
  private claimT = 0;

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

  /** true once one with its pilot still aboard has stood on `pad` for a moment; any left standing there is taken away for it */
  claimed(pad: Spot3, dt: number): boolean {
    let flown = false;
    for (const s of this.shown.values()) if (s.landed && s.frame >= this.frameNo - 1 && onPad(pad, s)) flown = true;
    this.claimT = flown ? this.claimT + dt : 0;
    if (this.claimT < CLAIM_S) return false;
    for (const [id, s] of this.shown) if (s.frame < this.frameNo - 1 && onPad(pad, s)) this.drop(id, s);
    return true;
  }

  /** true while a pilot with a lower id than `selfId` stands where `h` does: of two who rented at once, the lower id keeps the pad */
  outranks(selfId: number, h: Spot3): boolean {
    for (const s of this.shown.values()) if (s.id < selfId && s.frame >= this.frameNo - 1 && onPad(h, s)) return true;
    return false;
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

  /** a pilot's pose this frame: x / z / yaw as remotes.ts interpolated them, `y` the skids' height */
  see(id: number, x: number, y: number, z: number, yaw: number, w: HeliWire, dt: number): void {
    let s = this.shown.get(id);
    if (!s) {
      const heli = this.spare.pop() ?? buildHelicopter();
      this.root.add(heli.group);
      s = { id, heli, yaw, landed: w.landed, frame: 0, rpm: w.rpm, pitch: w.pitch, roll: w.roll, air: 0, x, y, z, speed: 0, climb: 0, voice: null };
      this.shown.set(id, s);
    }
    s.frame = this.frameNo;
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

  frame(camera: THREE.Camera, dt: number): void {
    camera.getWorldPosition(_cam);
    for (const [id, s] of this.shown) {
      if (s.frame !== this.frameNo) {
        s.rpm = Math.max(0, s.rpm - dt / SPOOL_DOWN_S);
        if (s.air > AIR_GONE_M || _cam.distanceTo(s.heli.group.position) > PARK_GONE_M) {
          this.drop(id, s);
          continue;
        }
        const g = s.heli.group;
        if (s.air > 0.3) {
          g.position.y -= s.air;
          s.y -= s.air;
          g.rotation.set(0, g.rotation.y, 0, "YXZ");
          s.air = 0;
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
  }
}
