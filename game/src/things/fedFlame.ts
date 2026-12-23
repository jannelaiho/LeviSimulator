import type * as THREE from "three";
import { flameMesh } from "../world/flame";
import type { SimState } from "../sim";
import { heatSources, type HeatSource } from "../world/heat";

const SHAPE: Partial<Record<HeatSource["kind"], { y: number; r: number; h: number }>> = {
  basket: { y: 0.95, r: 0.38, h: 1.25 },
  firepit: { y: 0.12, r: 0.5, h: 1.1 },
};
const SCAN_S = 0.5;
const SHOW_R = 60;
const FADE_S = 30;

export class FedFlame {
  readonly mesh: THREE.Mesh;
  private scanT = 0;
  private target: HeatSource | null = null;
  private until = 0;

  constructor(private heightAt: (x: number, z: number) => number) {
    this.mesh = flameMesh(1, 1);
    this.mesh.name = "things-fed-flame";
    this.mesh.visible = false;
  }

  update(dt: number, s: SimState): void {
    if ((this.scanT -= dt) <= 0) {
      this.scanT = SCAN_S;
      this.scan(s);
    }
    const h = this.target;
    const left = this.until - s.time;
    if (!h || left <= 0 || s.interior) {
      this.mesh.visible = false;
      return;
    }
    const shape = SHAPE[h.kind]!;
    const k = Math.min(1, left / FADE_S);
    const r = shape.r * (0.75 + 0.25 * k);
    this.mesh.scale.set(r, shape.h * (0.55 + 0.45 * k), r);
    this.mesh.position.set(h.x, this.heightAt(h.x, h.z) + shape.y, h.z);
    this.mesh.visible = true;
  }

  private scan(s: SimState): void {
    this.target = null;
    const fed = s.things?.fed;
    if (!fed) return;
    const p = s.player;
    let bd = SHOW_R;
    for (const h of heatSources()) {
      if (!SHAPE[h.kind]) continue;
      const t = fed[h.id];
      if (t === undefined || t <= s.time) continue;
      const d = Math.hypot(h.x - p.x, h.z - p.z);
      if (d < bd) {
        bd = d;
        this.target = h;
        this.until = t;
      }
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
  }
}
