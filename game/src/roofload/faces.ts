import { roofPitch, roofSnow } from "../roofstairs/plan";
import type { GableTop } from "../sim/climbShape";
import type { BuildingData } from "../types";
import type { RoofInfo } from "../world/roofs";
import type { DoorInfo } from "../world/townTypes";

const PART_M = 3.4;
const FASCIA_M = 0.2;
const PARALLEL = 0.03;
const DOOR_OUT_M = 2.5;
const FEET_IN_M = 0.12;

/** One side of a gabled roof. `s` runs along the eave, `u` from the eave up to the ridge, both level metres. */
export interface Face {
  x: number;
  z: number;
  sx: number;
  sz: number;
  /** Down the roof, a unit vector. */
  nx: number;
  nz: number;
  length: number;
  run: number;
  slope: number;
  /** The top of the everyday snow at the eave. */
  eaveY: number;
  /** Its first part on the roof, and how many it has. */
  first: number;
  parts: number;
}

export interface RoofDoor {
  x: number;
  z: number;
  part: number;
}

export interface LoadedRoof {
  key: string;
  index: number;
  building: string;
  faces: Face[];
  parts: number;
  door: RoofDoor | null;
  x: number;
  z: number;
  reach: number;
}

function areaOf(points: readonly (readonly number[])[]): number {
  let a = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i],
      q = points[(i + 1) % points.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a) / 2;
}

/** Null when the building has no plain two-sided roof. */
export function planRoof(key: string, index: number, b: BuildingData, info: RoofInfo | undefined, doors: readonly DoorInfo[]): LoadedRoof | null {
  const r = info?.ridge;
  if (!info || !r || info.eaves.length !== 2) return null;
  const long = Math.hypot(r[3] - r[0], r[5] - r[2]);
  const ux = (r[3] - r[0]) / long,
    uz = (r[5] - r[2]) / long;
  const snow = roofSnow(roofPitch(b, areaOf(b.points)));
  const faces: Face[] = [];
  let first = 0;
  for (const e of info.eaves) {
    const length = Math.hypot(e[3] - e[0], e[5] - e[2]);
    const sx = (e[3] - e[0]) / length,
      sz = (e[5] - e[2]) / length;
    if (Math.abs(sx * uz - sz * ux) > PARALLEL) return null;
    const off = (e[0] - r[0]) * -uz + (e[2] - r[2]) * ux;
    const side = Math.sign(off),
      run = Math.abs(off);
    const eave = e[1] + FASCIA_M;
    const parts = Math.max(1, Math.round(length / PART_M));
    faces.push({ x: e[0], z: e[2], sx, sz, nx: -uz * side, nz: ux * side, length, run, slope: (r[1] - eave) / run, eaveY: eave + snow, first, parts });
    first += parts;
  }
  const x = (r[0] + r[3]) / 2,
    z = (r[2] + r[5]) / 2;
  return { key, index, building: b.id, faces, parts: first, door: doorUnder(faces, doors), x, z, reach: Math.hypot(long / 2, faces[0].run) };
}

function doorUnder(faces: readonly Face[], doors: readonly DoorInfo[]): RoofDoor | null {
  for (const f of faces)
    for (const d of doors) {
      const s = alongOf(f, d.x, d.z),
        u = upOf(f, d.x, d.z);
      if (s > 0 && s < f.length && u < DOOR_OUT_M && u > -DOOR_OUT_M && d.nx * f.nx + d.nz * f.nz > 0.9) return { x: d.x, z: d.z, part: partAt(f, s) };
    }
  return null;
}

export const alongOf = (f: Face, x: number, z: number): number => (x - f.x) * f.sx + (z - f.z) * f.sz;
export const upOf = (f: Face, x: number, z: number): number => -((x - f.x) * f.nx + (z - f.z) * f.nz);
export const partAt = (f: Face, s: number): number => f.first + Math.max(0, Math.min(f.parts - 1, Math.floor((s / f.length) * f.parts)));
export const partWidth = (f: Face): number => f.length / f.parts;
export const faceOf = (r: LoadedRoof, part: number): Face => (part >= r.faces[1].first ? r.faces[1] : r.faces[0]);
export const partMiddle = (f: Face, part: number): number => (part - f.first + 0.5) * partWidth(f);

/** The face of the roof over this point, or null beside the roof. */
export function faceAt(r: LoadedRoof, x: number, z: number): Face | null {
  for (const f of r.faces) {
    const u = upOf(f, x, z);
    if (u < 0 || u > f.run) continue;
    const s = alongOf(f, x, z);
    return s >= 0 && s <= f.length ? f : null;
  }
  return null;
}

export function gableOf(r: LoadedRoof, lift: (x: number, z: number) => number): GableTop {
  const f = r.faces[0];
  return { x: r.x, z: r.z, nx: f.nx, nz: f.nz, ridgeY: f.eaveY + f.run * f.slope - FEET_IN_M, eaveY: f.eaveY - FEET_IN_M, slope: f.slope, lift };
}
