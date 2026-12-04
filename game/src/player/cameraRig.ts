/** Third-person orbit camera with drunk sway. */
import * as THREE from "three";
import type { PlayerState } from "../sim";

export class CameraRig {
  yaw = 0;
  pitch = 0.3;
  dist = 6;
  private idle = 0;
  private target = new THREE.Vector3();
  private pos = new THREE.Vector3();
  private initialised = false;

  constructor(private camera: THREE.PerspectiveCamera) {}

  snap(): void {
    this.initialised = false;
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
    this.yaw -= mouse.dx * 0.0025;
    this.pitch = THREE.MathUtils.clamp(this.pitch + mouse.dy * 0.0022, -0.25, 1.3);
    this.dist = THREE.MathUtils.clamp(this.dist * (1 + mouse.wheel * 0.12), 2.5, 40);

    // Auto-follow behind the skier / lift when the mouse is idle
    this.idle = mouse.dx !== 0 || mouse.dy !== 0 ? 0 : this.idle + dt;
    if ((p.mode === "ski" && p.speed > 3) || p.mode === "lift") {
      if (this.idle > 1.2) {
        let d = p.yaw - this.yaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        this.yaw += d * Math.min(1, dt * 2);
      }
    }

    let dist = p.mode === "lift" ? Math.max(this.dist, 9) : this.dist;
    // Don't put the camera inside a building: march out from the player and stop at the first wall
    if (blocked) {
      const sx = Math.sin(this.yaw) * Math.cos(this.pitch);
      const sz = Math.cos(this.yaw) * Math.cos(this.pitch);
      for (let i = 1; i <= 6; i++) {
        const d = (dist * i) / 6;
        if (blocked(px + sx * d, pz + sz * d)) {
          dist = Math.max(1.5, d - dist / 6);
          break;
        }
      }
    }
    this.target.set(px, py + (p.mode === "crashed" ? 0.6 : 1.5), pz);
    const cp = Math.cos(this.pitch);
    let cx = px + Math.sin(this.yaw) * cp * dist;
    let cz = pz + Math.cos(this.yaw) * cp * dist;
    let cy = this.target.y + Math.sin(this.pitch) * dist;
    const ground = heightAt(cx, cz) + 0.8;
    if (cy < ground) cy = ground;

    // Drunk sway of the camera position
    const d = intox / 100;
    if (d > 0.15) {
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
      if (this.pos.y < ground) this.pos.y = ground;
    }
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.target);
    if (d > 0.1) {
      const roll = Math.sin(time * 0.6) * 0.6 + Math.sin(time * 1.7) * 0.4;
      this.camera.rotateZ(roll * (d - 0.1) * 0.25);
    }
  }
}
