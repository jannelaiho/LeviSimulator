/**
 * The bigger flame of a fire you threw a log on: one flame mesh shown over the nearest fed fire basket or fire pit
 * while the log burns. Fed fires are local to each player, so this is not part of the world's merged flames.
 * It does not draw kotas, laavus or grills, whose fires sit inside or under something.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { SimState } from "../sim";
import { heatSources, type HeatSource } from "../world/heat";

/** flame base above the ground (m) and size, by kind */
const SHAPE: Partial<Record<HeatSource["kind"], { y: number; r: number; h: number }>> = {
  basket: { y: 0.95, r: 0.38, h: 1.25 },
  firepit: { y: 0.12, r: 0.5, h: 1.1 },
};
/** seconds between looks for the nearest fed fire */
const SCAN_S = 0.5;
/** metres: farther fed fires are not drawn */
const SHOW_R = 60;
/** game seconds over which a fed log burns down to the ordinary flame */
const FADE_S = 30;

function cone(r: number, h: number, seg: number, color: string, turn = 0, dx = 0): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(r, h, seg, 1, true).rotateY(turn).translate(dx, h / 2, 0);
  const c = new THREE.Color(color);
  const n = g.getAttribute("position").count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.deleteAttribute("uv");
  g.deleteAttribute("normal");
  return g;
}

export class FedFlame {
  readonly mesh: THREE.Mesh;
  private scanT = 0;
  private target: HeatSource | null = null;
  private until = 0;
  private clock = 0;

  constructor(private heightAt: (x: number, z: number) => number) {
    // unit height: scaled to the fire's size when placed (same three-layer flame as the world's fire baskets)
    const parts = [cone(1, 1, 7, "#c83c08"), cone(0.75, 0.8, 6, "#e0640e", 0.5, 0.15), cone(0.45, 0.5, 6, "#ffc04a")];
    const geo = mergeGeometries(parts, false)!;
    for (const p of parts) p.dispose();
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      toneMapped: false,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.name = "things-fed-flame";
    this.mesh.visible = false;
  }

  update(dt: number, s: SimState): void {
    this.clock += dt;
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
    // a fresh log roars, then sinks back towards the ordinary flame over the last FADE_S
    const k = Math.min(1, left / FADE_S);
    const flick = 1 + 0.16 * Math.sin(this.clock * 11) + 0.08 * Math.sin(this.clock * 23 + 1.3);
    const r = shape.r * (0.75 + 0.25 * k);
    this.mesh.scale.set(r, shape.h * (0.55 + 0.45 * k) * flick, r);
    this.mesh.rotation.y = this.clock * 0.7;
    this.mesh.position.set(h.x, this.heightAt(h.x, h.z) + shape.y, h.z);
    this.mesh.visible = true;
  }

  /** the nearest fire with a log still burning that this mesh can draw */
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
    (this.mesh.material as THREE.Material).dispose();
  }
}
