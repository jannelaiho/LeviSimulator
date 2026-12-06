// (banks) Snow kicked up ploughing through snowbanks: puffs from boots wading / clambering, ski spray over a
// bank, a big burst for a face-plant into one, and the bow wave of a car or snowmobile hitting one.
// Render-only (Math.random is fine here); reads the sim state + world.snowBankAt.
import type * as THREE from "three";
import type { SimState } from "../sim";
import type { World } from "../types";
import { SnowPuffs } from "./snowPuff";

interface Walker {
  x: number;
  z: number;
  acc: number;
}

export class BankFx {
  readonly puffs: SnowPuffs;
  private me: Walker = { x: NaN, z: NaN, acc: 0 };
  private wasCrashed = false;
  private others = new Map<unknown, Walker>();
  private frame = 0;

  constructor(
    parent: THREE.Object3D,
    private world: World,
  ) {
    this.puffs = new SnowPuffs(parent, (x, z) => world.heightAt(x, z) + (world.snowBankAt?.(x, z) ?? 0));
  }

  private bank(x: number, z: number): number {
    return this.world.snowBankAt?.(x, z) ?? 0;
  }

  /** distance-paced puffs for a body moving through bank snow */
  private stride(w: Walker, x: number, z: number, every: number, amount: (d: number) => number, dirX: number, dirZ: number): void {
    const d = Number.isFinite(w.x) ? Math.hypot(x - w.x, z - w.z) : 0;
    w.x = x;
    w.z = z;
    if (d > 5) return;
    w.acc += d;
    if (w.acc < every) return;
    w.acc = 0;
    const h = this.bank(x, z);
    if (h < 0.08) return;
    this.puffs.spawn(x + dirX * 0.35, z + dirZ * 0.35, amount(h), dirX, dirZ);
  }

  update(
    dt: number,
    s: SimState,
    camera: THREE.Camera,
    remotes: Iterable<{ cur: { x: number; z: number; mode: string; speed: number } | null; visible: boolean; id: number }>,
  ): void {
    this.frame++;
    if (dt > 0) this.puffs.update(dt);
    if (!(dt > 0) || s.interior) return;
    const cam = camera.position;
    const p = s.player;
    const sp = Math.hypot(p.vx, p.vz);
    const dx = sp > 0.1 ? p.vx / sp : 0,
      dz = sp > 0.1 ? p.vz / sp : 0;
    const crashed = p.mode === "crashed";
    if (crashed && !this.wasCrashed) {
      // went down into a bank: a proper burst of snow
      const h = this.bank(p.x, p.z) || this.bank(p.x + dx * 0.8, p.z + dz * 0.8);
      if (h > 0.1) {
        this.puffs.spawn(p.x + dx * 0.6, p.z + dz * 0.6, 1.5, dx * 2, dz * 2);
        this.puffs.spawn(p.x + dx * 1.1, p.z + dz * 1.1, 1.0, dx, dz);
      }
    }
    this.wasCrashed = crashed;
    if (p.mode === "walk" && p.grounded && (p.wade ?? 0) > 0.15 && sp > 0.3) {
      this.stride(this.me, p.x, p.z, p.climb ? 0.25 : 0.7, (h) => 0.15 + Math.min(0.9, h * 0.5 + sp * 0.08) + (p.climb ? 0.3 : 0), dx, dz);
    } else if (p.mode === "ski" && p.grounded && (p.wade ?? 0) > 0.05 && sp > 2.5) {
      this.stride(this.me, p.x, p.z, 0.6, (h) => Math.min(1.5, 0.3 + h * 0.6 + sp * 0.05), dx, dz);
    } else {
      this.me.x = p.x;
      this.me.z = p.z;
    }
    // vehicles ploughing into a bank: bow wave off the front
    const drive = s.drive;
    if (drive)
      for (const v of drive.vehicles) {
        const b = v.bank ?? 0;
        if (b < 0.08 || Math.abs(v.speed) < 1.2) continue;
        if ((v.x - cam.x) ** 2 + (v.z - cam.z) ** 2 > 150 * 150) continue;
        if (Math.random() > dt * (4 + Math.abs(v.speed) * 1.2)) continue;
        const fx = -Math.sin(v.yaw) * Math.sign(v.speed),
          fz = -Math.cos(v.yaw) * Math.sign(v.speed);
        const len = v.kind === "snowmobile" || v.kind === "kicksled" ? 1.3 : 2.2;
        const side = (Math.random() - 0.5) * 1.6;
        this.puffs.spawn(
          v.x + fx * len - fz * side,
          v.z + fz * len + fx * side,
          Math.min(1.5, 0.4 + b * 0.8 + Math.abs(v.speed) * 0.05),
          fx * Math.abs(v.speed) * 0.4,
          fz * Math.abs(v.speed) * 0.4,
        );
      }
    // other players wading (derived locally from the bank field: no extra wire data)
    if ((this.frame & 1) === 0)
      for (const r of remotes) {
        const c = r.cur;
        if (!c || !r.visible || c.mode !== "walk" || c.speed < 0.5) continue;
        if ((c.x - cam.x) ** 2 + (c.z - cam.z) ** 2 > 60 * 60) continue;
        let w = this.others.get(r.id);
        if (!w) this.others.set(r.id, (w = { x: c.x, z: c.z, acc: 0 }));
        const ox = w.x,
          oz = w.z;
        const d = Math.hypot(c.x - ox, c.z - oz) || 1;
        this.stride(w, c.x, c.z, 0.7, (h) => 0.15 + Math.min(0.8, h * 0.5), (c.x - ox) / d, (c.z - oz) / d);
      }
    if ((this.frame & 511) === 0 && this.others.size > 64) this.others.clear();
  }
}
