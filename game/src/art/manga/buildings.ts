import * as THREE from "three";
import type { Pt } from "../../types";
import type { Builder } from "../../world/roofs";
import type { ArtBend, ArtValues } from "../hooks";

/** Snow on every roof, in metres. A roof never sinks further than this, so whoever climbs one still stands in snow, not on air. */
export const ROOF_SNOW_M = 0.75;
const MAX_DROP_M = ROOF_SNOW_M - 0.1;
/** Nothing below this moves: doors, shop windows and the walls people bump into stay where the game thinks they are. */
const STILL_M = 2.7;

type Cut = [x: number, y: number, z: number, at: number];

const stations = (long: number): number[] => (long < 9 ? [-0.4, 0.4] : long < 20 ? [-0.55, 0, 0.55] : [-0.66, -0.33, 0, 0.33, 0.66]);

/** The ridge hangs between its gables and pulls the eaves and the upper floors down with it. */
export function sagBuilding(pts: Pt[], ground: number, top: number): ArtBend {
  const x = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const z = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  let ax = 1,
    az = 0,
    best = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!,
      b = pts[(i + 1) % pts.length]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l > best) [best, ax, az] = [l, (b[0] - a[0]) / l, (b[1] - a[1]) / l];
  }
  let long = 1;
  for (const p of pts) long = Math.max(long, Math.abs((p[0] - x) * ax + (p[1] - z) * az));
  const wall = top - ground;
  const still = Math.min(STILL_M, wall * 0.85);
  const eaveDrop = Math.min(MAX_DROP_M, 0.7 * (wall - still));
  const ridgeDrop = Math.min(MAX_DROP_M, 0.35 + long * 0.08);
  const lift = Math.min(1, 0.3 + long * 0.07);
  const knots = [-1, ...stations(long), 1];
  /** Straight between the cuts, like the cut walls, so that a window frame stays on its window. */
  const mid = (u: number): number => {
    let k = 1;
    while (k < knots.length - 1 && u > knots[k]!) k++;
    const a = knots[k - 1]!,
      b = knots[k]!,
      t = Math.min(1, Math.max(0, (u - a) / (b - a)));
    return 1 - a * a + (a * a - b * b) * t;
  };
  let rise = 1;

  return {
    x,
    z,
    split(mesh, from, peak) {
      rise = Math.max(0.5, peak - top);
      const along: Cut[] = stations(long).map((s) => [ax, 0, az, x * ax + z * az + s * long]);
      slice(mesh, from, along, [
        [0, 1, 0, ground + still],
        ...(wall - still > 2 ? [[0, 1, 0, ground + (still + wall) / 2] satisfies Cut] : []),
        [0, 1, 0, top],
      ]);
    },
    move(pos, i) {
      const up = pos[i + 1]! - ground;
      if (up <= still) return;
      const hang = mid(((pos[i]! - x) * ax + (pos[i + 2]! - z) * az) / long);
      const w = Math.min(1, (up - still) / (wall - still));
      const r = Math.min(1, Math.max(0, up - wall) / rise);
      const pitched = Math.min(1, Math.max(0, rise - 1.6));
      pos[i + 1]! += -(eaveDrop * w * (1 - r) + ridgeDrop * r) * hang + lift * pitched * r * r * (1 - hang);
    },
  };
}

const VERT = 9;
const ON_CUT_M = 0.03;
const SLIVER_M = 0.07;

/** Cuts the triangles from vertex `from` on along whole planes, so that neighbours still meet after the bend. */
function slice(b: Builder, from: number, along: Cut[], across: Cut[]): void {
  const pos = b.pos.splice(from * 3),
    col = b.col.splice(from * 3),
    uv = b.uv.splice(from * 2),
    gnd = b.gnd.splice(from);
  let tris: number[][] = [];
  for (let t = 0; t < gnd.length; t += 3) {
    const v: number[] = [];
    for (let i = t; i < t + 3; i++)
      v.push(pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!, col[i * 3]!, col[i * 3 + 1]!, col[i * 3 + 2]!, uv[i * 2]!, uv[i * 2 + 1]!, gnd[i]!);
    if (!sliver(v)) tris.push(v);
  }
  for (const cut of along) tris = tris.flatMap((t) => cutTriangle(t, cut));
  for (const cut of across) tris = tris.flatMap((t) => (upright(t) ? cutTriangle(t, cut) : [t]));
  for (const t of tris)
    for (let o = 0; o < t.length; o += VERT) {
      b.pos.push(t[o]!, t[o + 1]!, t[o + 2]!);
      b.col.push(t[o + 3]!, t[o + 4]!, t[o + 5]!);
      b.uv.push(t[o + 6]!, t[o + 7]!);
      b.gnd.push(t[o + 8]!);
    }
}

/** The painted edge between roof and snow is a hand wide: the pen never sees it. */
function sliver(t: number[]): boolean {
  const e = [0, 1, 2].map((k) => {
    const n = (k + 1) % 3;
    return [t[n * VERT]! - t[k * VERT]!, t[n * VERT + 1]! - t[k * VERT + 1]!, t[n * VERT + 2]! - t[k * VERT + 2]!] as const;
  });
  const [u, v] = [e[0]!, e[1]!];
  const area2 = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]);
  return area2 < SLIVER_M * Math.max(...e.map((s) => Math.hypot(...s)));
}

/** Roof slopes only need cutting along the ridge: seen from above, a wall has no area. */
function upright(t: number[]): boolean {
  const ux = t[VERT]! - t[0]!,
    uz = t[VERT + 2]! - t[2]!,
    vx = t[2 * VERT]! - t[0]!,
    vz = t[2 * VERT + 2]! - t[2]!;
  return Math.abs(ux * vz - uz * vx) < 0.02;
}

function cutTriangle(t: number[], [x, y, z, at]: Cut): number[][] {
  const d = [0, 1, 2].map((k) => {
    const v = t[k * VERT]! * x + t[k * VERT + 1]! * y + t[k * VERT + 2]! * z - at;
    return Math.abs(v) < ON_CUT_M ? 0 : v;
  });
  if (Math.min(...d) >= 0 || Math.max(...d) <= 0) return [t];
  const sides: number[][] = [[], []];
  for (let k = 0; k < 3; k++) {
    const n = (k + 1) % 3;
    const p = t.slice(k * VERT, k * VERT + VERT);
    if (d[k]! >= 0) sides[0]!.push(...p);
    if (d[k]! <= 0) sides[1]!.push(...p);
    if (d[k]! * d[n]! >= 0) continue;
    const f = d[k]! / (d[k]! - d[n]!);
    const m = p.map((v, i) => v + (t[n * VERT + i]! - v) * f);
    for (const s of sides) s.push(...m);
  }
  return sides.flatMap((s) => {
    const out: number[][] = [];
    for (let k = 2; k * VERT < s.length; k++) out.push([...s.slice(0, VERT), ...s.slice((k - 1) * VERT, (k + 1) * VERT)]);
    return out;
  });
}

const hash = (id: string): number => {
  let h = 7;
  for (let i = 0; i < id.length; i++) h = (Math.imul(h, 31) + id.charCodeAt(i)) >>> 0;
  return (h ^ (h >>> 13)) >>> 0;
};

/** The screen reads brightness as sqrt of the colour: up to 0.17 is solid ink, around 0.3 has a paper side in the sun. */
const INK_WALL = 0.13;
const WOOD_WALL = 0.31;
const PAPER_WALL = 0.8;

const brightness = (c: THREE.Color): number => 0.32 * Math.sqrt(c.r) + 0.53 * Math.sqrt(c.g) + 0.15 * Math.sqrt(c.b);

/** Three kinds of house instead of thirty paints: black, bare wood and, now and then, white. */
function wallColor(id: string, today: THREE.Color): THREE.Color {
  const n = hash(id) % 20;
  const pale = brightness(today) > 0.8;
  const to = pale && n < 5 ? PAPER_WALL : n % 2 ? INK_WALL : WOOD_WALL;
  return today.clone().multiplyScalar((to / Math.max(0.05, brightness(today))) ** 2);
}

/** Window frames and corner boards have to stand out from the wall they are on. */
const trimColor = (wall: THREE.Color): THREE.Color => new THREE.Color(brightness(wall) > 0.6 ? "#15171a" : "#f4f6f8");

export const mangaBuildings: ArtValues["buildings"] = { wallColor, trimColor, ledgeM: 5, trinkets: false, trimRangeM: 130 };
