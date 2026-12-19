import type * as THREE from "three";

const INTERVAL_MS = 50;
const MOVE_M2 = 3 * 3;
const TURN_COS = Math.cos((3 * Math.PI) / 180);

export class CameraGate {
  private x = Infinity;
  private y = 0;
  private z = 0;
  private fx = 0;
  private fy = 0;
  private fz = 0;
  private at = -Infinity;

  open(camera: THREE.Camera, now: number): boolean {
    const e = camera.matrixWorld.elements;
    const p = camera.position;
    const dx = p.x - this.x,
      dy = p.y - this.y,
      dz = p.z - this.z;
    const same = e[8] * this.fx + e[9] * this.fy + e[10] * this.fz >= TURN_COS;
    if (now - this.at < INTERVAL_MS && same && dx * dx + dy * dy + dz * dz < MOVE_M2) return false;
    this.at = now;
    this.x = p.x;
    this.y = p.y;
    this.z = p.z;
    this.fx = e[8];
    this.fy = e[9];
    this.fz = e[10];
    return true;
  }
}
