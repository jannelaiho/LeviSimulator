import type { Camera } from "three";

const MOVE = 1;
const TURN = 0.9999;
const FAR = 8;

export class ViewGate {
  private x = Number.NaN;
  private z = 0;
  private fx = 0;
  private fy = 0;
  private fz = 0;
  private far = 0;
  private key = 0;

  stale(camera: Camera, far: number, key = 0): boolean {
    const p = camera.position;
    const e = camera.matrixWorld.elements;
    if (
      Math.hypot(p.x - this.x, p.z - this.z) < MOVE &&
      e[8] * this.fx + e[9] * this.fy + e[10] * this.fz > TURN &&
      Math.abs(far - this.far) < FAR &&
      key === this.key
    )
      return false;
    this.x = p.x;
    this.z = p.z;
    this.fx = e[8];
    this.fy = e[9];
    this.fz = e[10];
    this.far = far;
    this.key = key;
    return true;
  }
}
