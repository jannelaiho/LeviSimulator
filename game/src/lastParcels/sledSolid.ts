import type { ExtraSolids } from "../world";

const HALF_W = 0.4;
const BACK_M = -0.9;
const FRONT_M = 1.3;
const HALF_L = (FRONT_M - BACK_M) / 2;
const MID_M = (FRONT_M + BACK_M) / 2;
const TOP_M = 1.4;
const ARRIVE_ROOM_M = 0.6;

export class SledSolid implements ExtraSolids {
  private on = false;
  private x = 0;
  private z = 0;
  private base = 0;
  private sin = 0;
  private cos = 1;

  /** It turns solid only once the player is clear of it, so arriving never shoves or shuts in anybody. */
  place(x: number, y: number, z: number, yaw: number, playerX: number, playerZ: number): void {
    this.sin = Math.sin(yaw);
    this.cos = Math.cos(yaw);
    this.x = x + this.sin * MID_M;
    this.z = z + this.cos * MID_M;
    this.base = y;
    this.on ||= !this.touches(playerX, playerZ, ARRIVE_ROOM_M);
  }

  remove(): void {
    this.on = false;
  }

  private touches(x: number, z: number, r: number): boolean {
    const rx = x - this.x,
      rz = z - this.z;
    const dx = Math.max(0, Math.abs(rx * this.cos - rz * this.sin) - HALF_W);
    const dz = Math.max(0, Math.abs(rx * this.sin + rz * this.cos) - HALF_L);
    return dx * dx + dz * dz < r * r;
  }

  near(x: number, z: number, r: number): boolean {
    return this.on && this.touches(x, z, r);
  }

  collide(pos: { x: number; z: number }, r: number, feetY: number | undefined): boolean {
    if (!this.on || (feetY !== undefined && feetY >= this.base + TOP_M)) return false;
    const rx = pos.x - this.x,
      rz = pos.z - this.z;
    let lx = rx * this.cos - rz * this.sin,
      lz = rx * this.sin + rz * this.cos;
    if (Math.abs(lx) >= HALF_W + r || Math.abs(lz) >= HALF_L + r) return false;
    const cx = Math.max(-HALF_W, Math.min(HALF_W, lx)),
      cz = Math.max(-HALF_L, Math.min(HALF_L, lz));
    const d = Math.hypot(lx - cx, lz - cz);
    if (d > 1e-6) {
      if (d >= r) return false;
      lx = cx + ((lx - cx) / d) * r;
      lz = cz + ((lz - cz) / d) * r;
    } else if (HALF_W - Math.abs(lx) < HALF_L - Math.abs(lz)) lx = Math.sign(lx || 1) * (HALF_W + r);
    else lz = Math.sign(lz || 1) * (HALF_L + r);
    pos.x = this.x + lx * this.cos + lz * this.sin;
    pos.z = this.z - lx * this.sin + lz * this.cos;
    return true;
  }

  climbShapes(_x: number, _z: number, _r: number, _out: unknown, n: number): number {
    return n;
  }
}
