/** Third-person orbit camera with drunk sway. */
import { prefs } from "../ui/prefs"; // (settings)
import * as THREE from "three";
import type { PlayerState } from "../sim";

export class CameraRig {
  yaw = 0;
  pitch = 0.3;
  dist = 6;
  private idle = 0;
  private target = new THREE.Vector3();
  /** look-at height above the player's feet, eased (drops smoothly when you fall over) */
  private lookH = 1.5;
  private pos = new THREE.Vector3();
  private initialised = false;
  /** eased unobstructed camera distance (snaps in, eases out) */
  private freeDist = NaN;

  /** (guns, src/player/guns.ts) 0..1 aiming down the sights: over-the-shoulder, closer, narrower FOV */
  aim = 0;
  private fovBase = 0;

  constructor(private camera: THREE.PerspectiveCamera) {}

  snap(): void {
    this.initialised = false;
    this.freeDist = NaN;
    this.lastX = NaN;
  }

  /** Auto-follow: swing the camera in behind the heading while moving (no mouse needed). */
  autoFollow = true;
  /** set by the interiors module: it feeds follow() with the indoor position instead */
  indoors = false;
  private lastX = NaN;
  private lastZ = 0;
  private moveSpeed = 0;
  follow(heading: number, x: number, z: number, dt: number, always = false): void {
    if (dt > 0 && Number.isFinite(this.lastX)) {
      const v = Math.hypot(x - this.lastX, z - this.lastZ) / dt;
      this.moveSpeed += (Math.min(v, 40) - this.moveSpeed) * Math.min(1, dt * 8);
    }
    this.lastX = x;
    this.lastZ = z;
    if (!this.autoFollow || this.idle < 0.8 || dt <= 0) return;
    if (!always && this.moveSpeed < 0.8) return;
    let d = heading - this.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    // walking back towards the camera: don't spin around
    if (!always && Math.abs(d) > 2.2) return;
    const rate = always ? 2 : 1.2 + Math.min(this.moveSpeed, 15) * 0.12;
    this.yaw += d * Math.min(1, dt * rate);
  }

  update(
    px: number,
    py: number,
    pz: number,
    p: PlayerState,
    mouse: { dx: number; dy: number; wheel: number },
    dt: number,
    time: number,
    intox: number,
    heightAt: (x: number, z: number) => number,
    blocked?: (x: number, z: number) => boolean,
  ): void {
    const aim = this.aim;
    this.yaw -= mouse.dx * 0.0025 * (1 - aim * 0.45);
    this.pitch = THREE.MathUtils.clamp(this.pitch + mouse.dy * 0.0022 * (1 - aim * 0.45), -0.25 - aim * 0.5, 1.3);
    this.dist = THREE.MathUtils.clamp(this.dist * (1 + mouse.wheel * 0.12), 2.5, 40);

    this.idle = mouse.dx !== 0 || mouse.dy !== 0 ? 0 : this.idle + dt;
    if (!this.indoors && (p.mode === "walk" || p.mode === "ski" || p.mode === "lift")) this.follow(p.yaw, px, pz, dt, p.mode === "lift");

    let dist = p.mode === "lift" ? Math.max(this.dist, 9) : this.dist;
    if (aim > 0) dist += (2.1 - dist) * aim; // (guns) in close over the shoulder
    this.lookH += ((p.mode === "crashed" ? 0.7 : 1.5) - this.lookH) * (1 - Math.exp(-3.5 * dt));
    // Don't put the camera inside a building or behind a hill: march out from the player (~0.35 m
    // steps) and stop just before the first wall, or where the line of sight dips into the terrain.
    {
      const cp0 = Math.cos(this.pitch);
      const sx = Math.sin(this.yaw) * cp0;
      const sz = Math.cos(this.yaw) * cp0;
      const sy = Math.sin(this.pitch);
      const y0 = py + this.lookH;
      const steps = Math.min(48, Math.max(6, Math.ceil(dist / 0.35)));
      // where the camera ends up vertically (raised off the ground) -> the actual line of sight
      const camY = Math.max(y0 + sy * dist, heightAt(px + sx * dist, pz + sz * dist) + 0.8);
      const slope = (camY - y0) / dist;
      let free = dist;
      for (let i = 1; i <= steps; i++) {
        const d = (dist * i) / steps;
        const x = px + sx * d;
        const z = pz + sz * d;
        const wall = blocked ? blocked(x, z) : false;
        // terrain: only beyond the first couple of metres (the slope under your own feet doesn't count)
        const hill = d > 2 && d < dist - 0.5 && y0 + slope * d < heightAt(x, z) + 0.25;
        if (wall || hill) {
          free = Math.max(wall ? 0.45 : 1.8, (dist * (i - 1)) / steps - 0.15);
          break;
        }
      }
      // pull in at once, ease back out (no popping in and out as you walk past a corner)
      if (!Number.isFinite(this.freeDist)) this.freeDist = free;
      this.freeDist = free < this.freeDist ? free : this.freeDist + (free - this.freeDist) * (1 - Math.exp(-2.5 * dt));
      dist = Math.min(dist, this.freeDist);
    }
    this.target.set(px, py + this.lookH, pz);
    if (aim > 0) {
      // (guns) over the right shoulder
      this.target.x += Math.cos(this.yaw) * 0.6 * aim;
      this.target.z -= Math.sin(this.yaw) * 0.6 * aim;
      this.target.y += 0.1 * aim;
    }
    const cp = Math.cos(this.pitch);
    let cx = px + Math.sin(this.yaw) * cp * dist;
    let cz = pz + Math.cos(this.yaw) * cp * dist;
    let cy = this.target.y + Math.sin(this.pitch) * dist;
    const ground = heightAt(cx, cz) + 0.8;
    if (cy < ground) cy = ground;

    // Drunk sway of the camera position
    const d = intox / 100;
    if (d > 0.15 && prefs.shake) { // (settings) "Camera sway" off = steady camera
      const a = (d - 0.15) * 1.2;
      cx += Math.sin(time * 0.9) * a;
      cy += Math.sin(time * 1.3 + 1) * a * 0.4;
      cz += Math.cos(time * 0.7) * a;
    }

    if (!this.initialised) {
      this.pos.set(cx, cy, cz);
      this.initialised = true;
    } else {
      const k = 1 - Math.exp(-12 * dt);
      this.pos.x += (cx - this.pos.x) * k;
      this.pos.y += (cy - this.pos.y) * k;
      this.pos.z += (cz - this.pos.z) * k;
      // the smoothed position must not lag through a wall: never farther out than the free distance
      const ox = this.pos.x - px, oz = this.pos.z - pz;
      const oh = Math.hypot(ox, oz);
      const maxH = Math.cos(this.pitch) * dist + 0.15;
      if (oh > maxH && oh > 1e-3) {
        this.pos.x = px + (ox / oh) * maxH;
        this.pos.z = pz + (oz / oh) * maxH;
      }
      const g2 = heightAt(this.pos.x, this.pos.z) + 0.8;
      if (this.pos.y < g2) this.pos.y = g2;
    }
    this.camera.position.copy(this.pos);
    if (aim > 0) {
      // (guns) shift sideways with the target: over the right shoulder (not smoothed: no lag when you turn)
      this.camera.position.x += Math.cos(this.yaw) * 0.6 * aim;
      this.camera.position.z -= Math.sin(this.yaw) * 0.6 * aim;
    }
    this.camera.lookAt(this.target);
    // (guns) narrower field of view while aiming; restored when done
    if (aim > 0.001) {
      if (!this.fovBase) this.fovBase = this.camera.fov;
      const f = this.fovBase * (1 - 0.28 * aim);
      if (Math.abs(this.camera.fov - f) > 0.01) {
        this.camera.fov = f;
        this.camera.updateProjectionMatrix();
      }
    } else if (this.fovBase) {
      this.camera.fov = this.fovBase;
      this.camera.updateProjectionMatrix();
      this.fovBase = 0;
    }
    if (d > 0.1) {
      const roll = Math.sin(time * 0.6) * 0.6 + Math.sin(time * 1.7) * 0.4;
      this.camera.rotateZ(roll * (d - 0.1) * 0.25);
    }
  }
}
