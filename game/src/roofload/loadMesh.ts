import * as THREE from "three";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Builder, type RoofInfo, SNOW, SNOW_SHADE } from "../world/roofs";
import { type Face, type LoadedRoof, partWidth } from "./faces";
import { snowfall } from "./snow";

const MIDDLE = [0, 0.25, 0.5, 0.75, 1];
const FIRST = [0, 0.08, 0.35, 0.7, 1];
const LAST = [0, 0.3, 0.65, 0.92, 1];
const CREASE = 0.7;
const SEEN_M = 420;
const OLD_LAYER = new THREE.Color("#b9c6d6");

/** The outline of the snow, from the ridge down and round its lip: `u` in runs (then lips), `h` in depths, `drop` in lips. */
const SKIN: { u: number; lip: number; h: number; drop: number }[] = [
  { u: 1, lip: 0, h: 0.94, drop: 0 },
  { u: 0.72, lip: 0, h: 1.02, drop: 0 },
  { u: 0.4, lip: 0, h: 0.97, drop: 0 },
  { u: 0.12, lip: 0, h: 1, drop: 0 },
  { u: 0, lip: 0.35, h: 0.88, drop: 0.25 },
  { u: 0, lip: 0.85, h: 0.58, drop: 0.7 },
  { u: 0, lip: 1, h: 0.12, drop: 1.1 },
  { u: 0, lip: 0.7, h: -0.12, drop: 1.05 },
  { u: 0, lip: 0.1, h: -0.16, drop: 0.2 },
];
const ON_ROOF = 4;

const uneven = (f: Face, s: number): number => {
  const w = s + f.x * 0.7 + f.z;
  return 1 + 0.07 * Math.sin(w * 0.9) + 0.05 * Math.sin(w * 2.3 + 1);
};
const lipOf = (f: Face, s: number, depth: number): number => (0.1 + 0.5 * depth) * (0.75 + 0.35 * Math.sin((s + f.z) * 1.1) + 0.2 * Math.sin((s + f.x) * 2.7));

function outline(f: Face, s: number, depth: number, thin: number): number[][] {
  const d = depth * uneven(f, s) * thin;
  const lip = lipOf(f, s, depth) * thin;
  return SKIN.map((p) => {
    const out = p.lip * lip,
      u = p.u * f.run;
    return [f.x + f.sx * s + f.nx * (out - u), f.eaveY + u * f.slope + p.h * d - p.drop * lip, f.z + f.sz * s + f.nz * (out - u)];
  });
}

function cutFace(b: Builder, f: Face, s: number, depth: number, age: number, day: number, side: number): void {
  const top = outline(f, s, depth, 1);
  const facing = [f.sx * side, 0, f.sz * side];
  const base = (i: number): number[] => [top[i][0], f.eaveY + SKIN[i].u * f.run * f.slope, top[i][2]];
  let from = 0,
    total = 0;
  for (let k = age - 1; k >= 0; k--) total += snowfall(day - k);
  for (let k = age - 1; k >= 0; k--) {
    const to = from + snowfall(day - k) / total;
    const at = (i: number, t: number): number[] => {
      const g = base(i);
      return [g[0], g[1] + (top[i][1] - g[1]) * t, g[2]];
    };
    const color = k % 2 ? OLD_LAYER : SNOW_SHADE;
    for (let i = 0; i < ON_ROOF - 1; i++) b.quadFacing(at(i, from), at(i + 1, from), at(i + 1, to), at(i, to), color, facing);
    from = to;
  }
  const root = base(ON_ROOF - 1);
  for (let i = ON_ROOF - 1; i < top.length - 1; i++) b.triFacing(root, top[i], top[i + 1], SNOW_SHADE, facing);
}

function layPart(b: Builder, f: Face, part: number, depths: readonly number[], age: number, day: number): void {
  const n = part - f.first,
    w = partWidth(f),
    depth = depths[part];
  const cols = n === 0 ? FIRST : n === f.parts - 1 ? LAST : MIDDLE;
  const rows = cols.map((c) => {
    const s = (n + c) * w;
    const end = (n === 0 && c === 0) || (n === f.parts - 1 && c === 1);
    return outline(f, s, depth, end ? 0.62 : 1);
  });
  const out = [f.nx, 1, f.nz];
  for (let c = 0; c + 1 < rows.length; c++)
    for (let i = 0; i + 1 < SKIN.length; i++) {
      const under = i >= SKIN.length - 2;
      b.quadFacing(rows[c][i], rows[c + 1][i], rows[c + 1][i + 1], rows[c][i + 1], i >= ON_ROOF + 1 ? SNOW_SHADE : SNOW, under ? [0, -1, 0] : out);
    }
  const ridge = f.eaveY + f.run * f.slope;
  const a = rows[0][0],
    z = rows[rows.length - 1][0];
  b.quadFacing([a[0], ridge, a[2]], [z[0], ridge, z[2]], z, a, SNOW_SHADE, [-f.nx, 0, -f.nz]);
  if (n === 0 || depths[part - 1] < depth - 0.05) cutFace(b, f, n * w, depth, age, day, -1);
  if (n === f.parts - 1 || depths[part + 1] < depth - 0.05) cutFace(b, f, (n + 1) * w, depth, age, day, 1);
}

export function loadGeometry(
  r: LoadedRoof,
  info: RoofInfo | undefined,
  ages: readonly number[],
  depths: readonly number[],
  day: number,
): THREE.BufferGeometry | null {
  const b = new Builder();
  for (const f of r.faces) for (let p = f.first; p < f.first + f.parts; p++) if (depths[p] > 0) layPart(b, f, p, depths, ages[p], day);
  if (!b.pos.length) return null;
  if (info?.bend) for (let i = 0; i < b.pos.length; i += 3) info.bend(b.pos, i);
  const flat = b.geometry();
  const smooth = toCreasedNormals(flat, CREASE);
  smooth.computeBoundingSphere();
  return smooth;
}

export class LoadView {
  private mesh: THREE.Mesh | null = null;

  constructor(
    private readonly parent: THREE.Object3D,
    private readonly material: THREE.Material,
    private readonly roof: LoadedRoof,
    private readonly info: RoofInfo | undefined,
  ) {}

  shape(ages: readonly number[], depths: readonly number[], day: number): void {
    this.dispose();
    const g = loadGeometry(this.roof, this.info, ages, depths, day);
    if (!g) return;
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.name = "roof-load";
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.parent.add(this.mesh);
  }

  cull(x: number, z: number): void {
    if (this.mesh) this.mesh.visible = Math.hypot(x - this.roof.x, z - this.roof.z) < SEEN_M;
  }

  dispose(): void {
    this.mesh?.removeFromParent();
    this.mesh?.geometry.dispose();
    this.mesh = null;
  }
}
