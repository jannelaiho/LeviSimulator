import * as THREE from "three";
import { hash01 } from "../npc/rng";
import { SNOW, SNOW_SHADE } from "../world/roofs";
import { alongOf, type Face, type LoadedRoof, partWidth } from "./faces";

const STEP_M = 0.55;
const NEAR_M = 0.15;
const FAR_M = 4.3;
const PEAK_M = 1.5;
const ACROSS = 8;
const EDGE_M = 0.7;
const ON_ROAD = 0.3;
const DOOR_HALF_M = 1;
const TROD = 0.1;
const SEEN_M = 160;

const smooth = (t: number): number => {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
};

/** How high the fallen snow lies `out` metres from the eave; `fell` is the depth that came down per part, 0 where none did. */
export function fallenHeight(f: Face, fell: readonly number[], s: number, out: number): number {
  const w = partWidth(f);
  let h = 0;
  for (let n = 0; n < f.parts; n++) {
    const depth = fell[f.first + n];
    if (!(depth > 0)) continue;
    const side = Math.min(s - n * w, (n + 1) * w - s);
    h = Math.max(h, Math.min(1.05, 0.3 + 0.6 * depth) * smooth((side + EDGE_M) / (2 * EDGE_M)));
  }
  return h * (out < PEAK_M ? 0.45 + 0.55 * smooth((out - NEAR_M) / (PEAK_M - NEAR_M)) : smooth((FAR_M - out) / (FAR_M - PEAK_M)));
}

export interface FallenGround {
  heightAt(x: number, z: number): number;
  isOnRoad(x: number, z: number): boolean;
}

function lay(f: Face, fell: readonly number[], g: FallenGround, trodAt: number): THREE.BufferGeometry {
  const n = Math.ceil(f.length / STEP_M);
  const pos: number[] = [],
    col: number[] = [],
    index: number[] = [];
  const c = new THREE.Color();
  for (let i = 0; i <= n; i++)
    for (let k = 0; k <= ACROSS; k++) {
      const s = (i / n) * f.length,
        out = NEAR_M + ((FAR_M - NEAR_M) * k) / ACROSS;
      const x = f.x + f.sx * s + f.nx * out,
        z = f.z + f.sz * s + f.nz * out;
      let h = fallenHeight(f, fell, s, out) * (0.7 + 0.6 * hash01(i, k, Math.round(f.x)));
      if (g.isOnRoad(x, z)) h *= ON_ROAD;
      if (Math.abs(s - trodAt) < DOOR_HALF_M) h *= TROD;
      pos.push(x, g.heightAt(x, z) + (h > 0.02 ? h : -0.08), z);
      c.lerpColors(SNOW_SHADE, SNOW, Math.min(1, 0.35 + h));
      col.push(c.r, c.g, c.b);
    }
  for (let i = 0; i < n; i++)
    for (let k = 0; k < ACROSS; k++) {
      const a = i * (ACROSS + 1) + k,
        b = a + ACROSS + 1;
      const up = f.sz * f.nx - f.sx * f.nz > 0;
      if (up) index.push(a, b, a + 1, a + 1, b, b + 1);
      else index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

export class FallenView {
  private meshes: THREE.Mesh[] = [];

  constructor(
    private readonly parent: THREE.Object3D,
    private readonly material: THREE.Material,
    private readonly roof: LoadedRoof,
    private readonly ground: FallenGround,
  ) {}

  shape(fell: readonly number[], doorFree: boolean): void {
    this.dispose();
    const { door } = this.roof;
    for (const f of this.roof.faces) {
      if (!fell.some((d, p) => d > 0 && p >= f.first && p < f.first + f.parts)) continue;
      const here = door && doorFree && door.part >= f.first && door.part < f.first + f.parts;
      const mesh = new THREE.Mesh(lay(f, fell, this.ground, here ? alongOf(f, door.x, door.z) : Number.NaN), this.material);
      mesh.name = "roof-fallen";
      mesh.receiveShadow = true;
      this.meshes.push(mesh);
      this.parent.add(mesh);
    }
  }

  cull(x: number, z: number): void {
    const seen = Math.hypot(x - this.roof.x, z - this.roof.z) < SEEN_M;
    for (const m of this.meshes) m.visible = seen;
  }

  dispose(): void {
    for (const m of this.meshes) {
      m.removeFromParent();
      m.geometry.dispose();
    }
    this.meshes = [];
  }
}
