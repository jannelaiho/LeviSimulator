/**
 * Other players' helicopters: one model per pilot, placed from their wire state (wire.ts) as remotes.ts poses
 * them. When a pilot climbs out the helicopter stays parked where it landed, rotors winding down, until the camera
 * is far enough away that nobody sees it go; one that vanishes in the air (a lost connection) goes at once.
 * It draws only; flying is fly.feature.ts.
 */
import * as THREE from "three";
import { buildHelicopter, type Helicopter } from "./model";
import { SPOOL_DOWN_S } from "./pilot";
import type { HeliWire } from "./wire";

/** metres from the camera beyond which a parked helicopter is taken away */
const PARK_GONE_M = 150;
/** metres over the ground beyond which a helicopter whose pilot stopped sending is taken away at once */
const AIR_GONE_M = 2;
/** how quickly the drawn tilt follows the wire, per second */
const TILT_K = 6;

interface Shown {
  heli: Helicopter;
  frame: number;
  rpm: number;
  pitch: number;
  roll: number;
  /** the skids' height over the ground at the last pose sent */
  air: number;
}

const _cam = new THREE.Vector3();

export class RemoteHelis {
  readonly root = new THREE.Group();
  private shown = new Map<number, Shown>();
  private spare: Helicopter[] = [];
  private frameNo = 0;

  constructor(private heightAt: (x: number, z: number) => number) {
    this.root.name = "remote-helicopters";
  }

  get count(): number {
    return this.shown.size;
  }

  /** a pilot's pose this frame: x / z / yaw as remotes.ts interpolated them, `y` the skids' height */
  see(id: number, x: number, y: number, z: number, yaw: number, w: HeliWire, dt: number): void {
    let s = this.shown.get(id);
    if (!s) {
      const heli = this.spare.pop() ?? buildHelicopter();
      this.root.add(heli.group);
      s = { heli, frame: 0, rpm: w.rpm, pitch: w.pitch, roll: w.roll, air: 0 };
      this.shown.set(id, s);
    }
    s.frame = this.frameNo;
    const k = 1 - Math.exp(-TILT_K * dt);
    s.pitch += (w.pitch - s.pitch) * k;
    s.roll += (w.roll - s.roll) * k;
    s.rpm = w.rpm;
    s.air = y - this.heightAt(x, z);
    const g = s.heli.group;
    g.visible = true;
    g.position.set(x, y, z);
    g.rotation.set(s.pitch, yaw, -s.roll, "YXZ");
  }

  /** after the remote players were posed: spins the rotors and takes away the helicopters nobody flies */
  frame(camera: THREE.Camera, dt: number): void {
    camera.getWorldPosition(_cam);
    for (const [id, s] of this.shown) {
      if (s.frame !== this.frameNo) {
        s.rpm = Math.max(0, s.rpm - dt / SPOOL_DOWN_S);
        if (s.air > AIR_GONE_M || _cam.distanceTo(s.heli.group.position) > PARK_GONE_M) {
          this.drop(id, s);
          continue;
        }
        // parked: on its skids, level, wherever the last pose left it
        const g = s.heli.group;
        if (s.air > 0.3) {
          g.position.y -= s.air;
          g.rotation.set(0, g.rotation.y, 0, "YXZ");
          s.air = 0;
        }
      }
      s.heli.spin(dt, s.rpm);
    }
    this.frameNo++;
  }

  private drop(id: number, s: Shown): void {
    s.heli.group.removeFromParent();
    this.spare.push(s.heli);
    this.shown.delete(id);
  }

  clear(): void {
    for (const [id, s] of this.shown) this.drop(id, s);
  }
}
