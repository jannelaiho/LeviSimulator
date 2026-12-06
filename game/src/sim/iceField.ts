/**
 * Lake ice thickness field (pure, deterministic from features.lakes; no three.js, no SimState).
 * Shared by the sim (sim/ice.ts: cracking, breaking) and the renderer (player/ice.ts: thin-ice tint,
 * ice-fishing camps).
 *
 * Thickness in cm. Mostly thick (30-45 cm: ice roads and snowmobiles are a Lapland thing), thin near
 * inlets/outlets (currents), along reedy shore stretches, at random seeded patches, and rivers are thin overall.
 */
import type { LakeData, WorldFeatures } from "../types";

export interface ThinSpot {
  x: number;
  z: number;
  r: number;
  /** thickness at the centre (cm) */
  t: number;
  why: "inlet" | "outlet" | "patch" | "spring";
}

export interface FishCamp {
  x: number;
  z: number;
  yaw: number;
  holes: [number, number][];
}

export interface LakeInfo {
  lake: LakeData;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** base thickness (cm) */
  base: number;
  spots: ThinSpot[];
  /** per outline segment: reeds (thin ice within ~5 m of the shore) */
  reeds: boolean[];
  camp: FishCamp | null;
}

export interface IceField {
  lakes: LakeInfo[];
}

const cache = new WeakMap<WorldFeatures, IceField>();

function rng(seed: number): () => number {
  let s = seed | 0 || 1;
  return () => {
    let t = (s = (s + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function pointInPoly(x: number, z: number, pts: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i];
    const [xj, zj] = pts[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Distance to the shore and the index of the nearest outline segment. */
export function shoreDist(x: number, z: number, pts: [number, number][]): { d: number; seg: number } {
  let best = 1e9,
    seg = 0;
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[(i + 1) % pts.length];
    const dx = bx - ax,
      dz = bz - az;
    const L = dx * dx + dz * dz;
    const t = L < 1e-9 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L));
    const d = Math.hypot(x - ax - t * dx, z - az - t * dz);
    if (d < best) {
      best = d;
      seg = i;
    }
  }
  return { d: best, seg };
}

function build(f: WorldFeatures): IceField {
  const out: LakeInfo[] = [];
  for (const lake of f.lakes ?? []) {
    const pts = lake.outline;
    if (pts.length < 3) continue;
    const r = rng(hash(lake.id));
    let minX = 1e9,
      maxX = -1e9,
      minZ = 1e9,
      maxZ = -1e9;
    for (const [x, z] of pts) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
    const base = lake.kind === "river" ? 22 + r() * 6 : lake.kind === "pond" ? 28 + r() * 8 : 33 + r() * 9;
    const spots: ThinSpot[] = [];
    const inside = (x: number, z: number, margin: number) => pointInPoly(x, z, pts) && shoreDist(x, z, pts).d > margin;
    const randomInside = (margin: number): [number, number] | null => {
      for (let k = 0; k < 40; k++) {
        const x = minX + r() * (maxX - minX);
        const z = minZ + r() * (maxZ - minZ);
        if (inside(x, z, margin)) return [x, z];
      }
      return null;
    };
    // inlets / outlets: where another water body (a river, the next lake) joins
    for (const [x, z] of lake.inlets) spots.push({ x, z, r: 26 + r() * 10, t: 3 + r() * 3, why: "inlet" });
    // every bigger lake drains somewhere: a seeded outlet on the shore
    if (lake.kind === "lake" && lake.area > 20000 && lake.inlets.length < 2) {
      const n = lake.area > 150000 ? 2 : 1;
      for (let k = 0; k < n; k++) {
        const i = Math.floor(r() * pts.length);
        const [ax, az] = pts[i];
        const [bx, bz] = pts[(i + 1) % pts.length];
        spots.push({ x: (ax + bx) / 2, z: (az + bz) / 2, r: 20 + r() * 8, t: 4 + r() * 3, why: "outlet" });
      }
    }
    // random thin patches (springs, old snowmobile-melted slush, who knows)
    const patches = Math.max(lake.area < 3000 ? 0 : 1, Math.min(16, Math.round(lake.area / 22000)));
    for (let k = 0; k < patches; k++) {
      const at = randomInside(6);
      if (at) spots.push({ x: at[0], z: at[1], r: 6 + r() * 9, t: 3 + r() * 6, why: r() < 0.4 ? "spring" : "patch" });
    }
    // reedy shore stretches (~30% of the shoreline)
    const reeds: boolean[] = [];
    let on = r() < 0.3;
    for (let i = 0; i < pts.length; i++) {
      if (r() < 0.25) on = r() < 0.35;
      reeds.push(on);
    }
    // an ice-fishing camp on thick ice (bigger lakes)
    let camp: FishCamp | null = null;
    if (lake.area > 15000) {
      for (let k = 0; k < 30 && !camp; k++) {
        const at = randomInside(25);
        if (!at) break;
        if (spots.some((s) => Math.hypot(s.x - at[0], s.z - at[1]) < s.r + 12)) continue;
        const holes: [number, number][] = [];
        const n = 4 + Math.floor(r() * 4);
        for (let j = 0; j < n; j++) {
          const a = r() * Math.PI * 2,
            d = 2.5 + r() * 9;
          holes.push([at[0] + Math.cos(a) * d, at[1] + Math.sin(a) * d]);
        }
        camp = { x: at[0], z: at[1], yaw: r() * Math.PI * 2, holes };
      }
    }
    out.push({ lake, minX, maxX, minZ, maxZ, base, spots, reeds, camp });
  }
  return { lakes: out };
}

export function iceField(f: WorldFeatures): IceField {
  let c = cache.get(f);
  if (!c) {
    c = build(f);
    cache.set(f, c);
  }
  return c;
}

/** The lake at x,z (or null). */
export function lakeAt(f: WorldFeatures, x: number, z: number): LakeInfo | null {
  for (const L of iceField(f).lakes) {
    if (x < L.minX || x > L.maxX || z < L.minZ || z > L.maxZ) continue;
    if (pointInPoly(x, z, L.lake.outline)) return L;
  }
  return null;
}

const smooth = (e0: number, e1: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

export interface IceSample {
  /** thickness, cm */
  t: number;
  why: ThinSpot["why"] | "reeds" | "solid";
}

/** Ice thickness at a point of a lake (cm), with the reason it is thin. */
export function thicknessAt(L: LakeInfo, x: number, z: number, out: IceSample = { t: 0, why: "solid" }): IceSample {
  // gentle large-scale variation
  let t = L.base + 4 * Math.sin(x * 0.021 + z * 0.013) * Math.cos(z * 0.017 - x * 0.009);
  let why: IceSample["why"] = "solid";
  for (const s of L.spots) {
    const d = Math.hypot(x - s.x, z - s.z);
    if (d >= s.r) continue;
    const v = s.t + (t - s.t) * smooth(0.15, 1, d / s.r);
    if (v < t) {
      t = v;
      why = s.why;
    }
  }
  const sd = shoreDist(x, z, L.lake.outline);
  if (sd.d < 5 && L.reeds[sd.seg]) {
    const v = 8 + (t - 8) * smooth(1.5, 5, sd.d);
    if (v < t) {
      t = v;
      why = "reeds";
    }
  }
  out.t = t;
  out.why = why;
  return out;
}
