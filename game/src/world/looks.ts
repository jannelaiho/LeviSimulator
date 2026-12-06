// (looks) Landmark and street-style dressing for town buildings, called from town.ts addBuilding().
//
// Reference photos were used for shapes, colours and proportions only; signs carry the game's parody names.
//  - pedestrian core (Keskuskuja / Torikuja / Levin tori / Hissitie): buildings fronting those streets get the
//    village style: alternating falu red / brown / ochre timber upper floors, white trim, a white rendered ground
//    floor with scattered dark stone shapes on a rough stone plinth, white balconies, some white arcades;
//  - Levin tori (the spawn hotel's square): 4-5 storeys, low gables with deep dark eaves, facades banded in brown
//    timber / white panel / dark slate over split stone, glass balconies, a vertical hotel blade sign;
//  - landmarks: Zero Point (three gables, red accents, lit sign, balcony), Mary's Chapel (white, free-standing
//    lattice bell tower), Hotel Levi Panorama (6 storeys, glazed stair core), Myllyn Pappa (sign cupola),
//    Old Pals (white balconies, black fascia, lantern), Bar Iihku (raised corner entrance, canopy, glazed terrace).
//
// Everything here draws with its own random streams (never the town's shared one), so adding it does not move any
// procedural door, icicle or prop elsewhere.
import * as THREE from "three";
import type { BuildingData, Pt, RoadData, VenueData } from "../types";
import { type MeshBuilder, Proto, box, cyl, place, rod } from "./mesh";
import { WallFrame, board, quadN } from "./buildingTrim";
import { ATLAS, type Builder, CELL_M, type RoofInfo, SNOW, gableSection } from "./roofs";
import type { GlowMap, LightSource } from "./lights";
import type { WorldQueries } from "./queries";
import { rng } from "./util";

const C = (h: string) => new THREE.Color(h);
export const LOOK = {
  white: C("#eceae4"),
  render: C("#e4e1d9"),
  speck: C("#4a4c50"),
  plinth: C("#45423f"),
  glassRail: C("#7d95a2"),
  slate: C("#2e3033"),
  stone: C("#bbb4a6"),
  orange: C("#d8762c"),
  fascia: C("#24262a"),
  red: C("#8e2a22"),
  yellow: C("#e2b23a"),
  glassDark: C("#2b3c4d"),
  glassLit: C("#e0a868"),
};

/** Stable 32-bit hash of a string (+ salt). */
export function hashStr(s: string, salt = 0): number {
  let h = (2166136261 ^ salt) >>> 0;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h >>> 0;
}
export const lookRng = (id: string, salt = 0): (() => number) => rng(hashStr(id, salt) ^ 0x5bd1e995);

// ------------------------------------------------------------------ pedestrian core streets

/** OSM street names of the pedestrian core (roads carry `name` since the audit's build). */
const CORE_NAMES = new Set(["Keskuskuja", "Torikuja", "Mariankuja", "Hiihtäjänkuja", "Levin tori", "Hissitie"]);
const CORE_C: [number, number] = [-1460, -1770];
const CORE_R = 330;

export class CoreStreets {
  /** segments [ax, az, bx, bz, halfWidth] */
  readonly segs: number[] = [];
  constructor(roads: RoadData[]) {
    for (const r of roads) {
      if (!r.name || !CORE_NAMES.has(r.name)) continue;
      for (let i = 1; i < r.points.length; i++) {
        const [ax, az] = r.points[i - 1],
          [bx, bz] = r.points[i];
        if (Math.hypot((ax + bx) / 2 - CORE_C[0], (az + bz) / 2 - CORE_C[1]) > CORE_R) continue;
        this.segs.push(ax, az, bx, bz, r.width / 2);
      }
    }
  }
  /** distance from (x, z) to the nearest core street centreline */
  dist(x: number, z: number): number {
    const s = this.segs;
    let best = Infinity;
    for (let i = 0; i < s.length; i += 5) {
      const ax = s[i],
        az = s[i + 1],
        dx = s[i + 2] - ax,
        dz = s[i + 3] - az;
      const l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
    }
    return best;
  }
  /** Walls (edge indices of an outward-oriented footprint, outward normal (-uz, ux)) facing a core street. */
  edges(pts: Pt[]): number[] {
    const out: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const [ax, az] = pts[i],
        [bx, bz] = pts[(i + 1) % pts.length];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 4) continue;
      const nx = -(bz - az) / len,
        nz = (bx - ax) / len;
      const mx = (ax + bx) / 2 + nx * 3.5,
        mz = (az + bz) / 2 + nz * 3.5;
      if (this.dist(mx, mz) < 6.5) out.push(i);
    }
    return out;
  }
}

/** Timber colour of a core-street building: falu red / warm brown / ochre, alternating by building. */
export function coreColor(id: string): THREE.Color {
  const k = hashStr(id, 7) % 3;
  return C(k === 0 ? "#7c2a20" : k === 1 ? "#6e4628" : "#a8742f");
}

/** Per-building style the town passes into its facade code. */
export interface LookStyle {
  /** core-street walls (edge indices) */
  core: Set<number>;
  /** whole building in the core style (white ground floor all round, white trim) */
  coreAll: boolean;
  levintori: boolean;
  r: () => number;
}

// ------------------------------------------------------------------ banded walls

/**
 * Walls like town.ts addWalls (same uv mapping, so the window atlas lines up), but split into rows (a ground-floor
 * band up to `split`) and columns of `colW` m, each coloured by `colorAt(edge, column, groundRow)`.
 */
export function bandedWalls(
  b: Builder,
  pts: Pt[],
  y0: number,
  y1: number,
  ground: number,
  split: number,
  colW: number,
  colorAt: (edge: number, col: number, low: boolean, len: number) => THREE.Color,
): void {
  let along = 0;
  const vs = 1 / (CELL_M * ATLAS);
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[(i + 1) % pts.length];
    const len = Math.hypot(bx - ax, bz - az);
    const u0 = Math.round(along / CELL_M) * CELL_M * vs;
    along += len + CELL_M;
    if (len < 1e-3) continue;
    const ux = (bx - ax) / len,
      uz = (bz - az) / len;
    const cuts = [0];
    if (colW > 0) for (let s = colW; s < len - 0.5; s += colW) cuts.push(s);
    cuts.push(len);
    const rows: [number, number, boolean][] =
      split > y0 + 0.1 && split < y1 - 0.1
        ? [
            [y0, split, true],
            [split, y1, false],
          ]
        : [[y0, y1, split >= y1]];
    for (let c = 0; c + 1 < cuts.length; c++) {
      const s0 = cuts[c],
        s1 = cuts[c + 1];
      const p0 = [ax + ux * s0, az + uz * s0],
        p1 = [ax + ux * s1, az + uz * s1];
      for (const [ya, yb, low] of rows) {
        const col = colorAt(i, c, low, len);
        const va = (ya - ground) * vs,
          vb = (yb - ground) * vs;
        b.quad([p0[0], ya, p0[1]], [p1[0], ya, p1[1]], [p1[0], yb, p1[1]], [p0[0], yb, p0[1]], col, [
          [u0 + s0 * vs, va],
          [u0 + s1 * vs, va],
          [u0 + s1 * vs, vb],
          [u0 + s0 * vs, vb],
        ]);
      }
    }
  }
}

/** Colour of a Levin tori facade band (column `c` of wall `edge`). */
export function toriBand(id: string, base: THREE.Color, edge: number, c: number, low: boolean, accent: boolean): THREE.Color {
  const h = (hashStr(id, edge * 131 + c * 7 + (low ? 3 : 0)) % 1000) / 1000;
  if (low) return accent ? LOOK.orange : h < 0.6 ? LOOK.stone : h < 0.8 ? LOOK.slate : base;
  return h < 0.55 ? base : h < 0.8 ? LOOK.white : LOOK.slate;
}

/** A dark irregular stone shape set into white render (wall frame F, centre s / y, size). */
export function speck(B: MeshBuilder, F: WallFrame, s: number, y: number, size: number, r: () => number): void {
  const n = [F.nx, 0, F.nz];
  const a = r() * Math.PI;
  const pt = (k: number): number[] => {
    const ang = a + k * (Math.PI / 2) + (r() - 0.5) * 0.9;
    const rad = size * (0.6 + r() * 0.6);
    return F.P(s + Math.cos(ang) * rad, y + Math.sin(ang) * rad * 0.85, 0.018, [0, 0, 0]);
  };
  const c = LOOK.speck.clone().multiplyScalar(0.8 + r() * 0.4);
  quadN(B, pt(0), pt(1), pt(2), pt(3), c, n);
}

// ------------------------------------------------------------------ hook context

export interface LookCtx {
  bd: BuildingData;
  pts: Pt[];
  ground: number;
  top: number;
  info: RoofInfo;
  walls: Builder;
  roofs: Builder;
  D: MeshBuilder;
  G: MeshBuilder;
  glow: GlowMap;
  q: WorldQueries;
  heightAt: (x: number, z: number) => number;
  doorEdge: number;
  doorS: number;
  doorY: number;
  venue?: VenueData;
  wall: THREE.Color;
  roofC: THREE.Color;
  r: () => number;
  balcony: (rail: THREE.Color) => Proto;
  /** a lit canvas sign set (one mesh, culled by distance with the venue signs) */
  addSign: (o: THREE.Object3D) => void;
  lights: LightSource[];
  core: Set<number>;
}

const m4 = new THREE.Matrix4();
const frameOf = (pts: Pt[], i: number): WallFrame => {
  const [ax, az] = pts[i],
    [bx, bz] = pts[(i + 1) % pts.length];
  return new WallFrame().set(ax, az, bx, bz);
};
const yawOf = (F: WallFrame) => Math.atan2(F.nx, F.nz);

/** Canvas sign set: quads (centre x/y/z, yaw facing, w/h) cut from one canvas row each; one mesh, emissive. */
export type SignItem = {
  draw: (g: CanvasRenderingContext2D, w: number, h: number) => void;
  px: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  w: number;
  h: number;
  both?: boolean;
};
export function canvasSigns(items: SignItem[], W = 512): THREE.Mesh {
  const rowH = items.map((it) => Math.max(16, Math.round((W * it.h) / it.w)));
  const H = rowH.reduce((a, b) => a + b, 0);
  const cv = document.createElement("canvas");
  cv.width = W;
  cv.height = Math.min(2048, H);
  const g = cv.getContext("2d")!;
  const pos: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  let y0 = 0;
  items.forEach((it, k) => {
    g.save();
    g.translate(0, y0);
    it.draw(g, W, rowH[k]);
    g.restore();
    const v0 = 1 - (y0 + rowH[k]) / cv.height,
      v1 = 1 - y0 / cv.height;
    const c = Math.cos(it.yaw),
      s = Math.sin(it.yaw);
    for (const side of it.both ? [1, -1] : [1]) {
      const base = pos.length / 3;
      // local +x along the sign, facing +z of yaw (mirrored quad for the back so the text reads correctly)
      for (const [lx, ly] of [
        [-0.5, -0.5],
        [0.5, -0.5],
        [0.5, 0.5],
        [-0.5, 0.5],
      ]) {
        const X = lx * it.w * side,
          Y = ly * it.h,
          Z = 0.02 * side;
        pos.push(it.x + X * c + Z * s, it.y + Y, it.z - X * s + Z * c);
      }
      uv.push(0, v0, 1, v0, 1, v1, 0, v1);
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    y0 += rowH[k];
  });
  // centre the geometry on the mesh position (town.ts culls signs by their position)
  let cx = 0,
    cy = 0,
    cz = 0;
  const nv = pos.length / 3;
  for (let i = 0; i < pos.length; i += 3) {
    cx += pos[i];
    cy += pos[i + 1];
    cz += pos[i + 2];
  }
  cx /= nv;
  cy /= nv;
  cz /= nv;
  for (let i = 0; i < pos.length; i += 3) {
    pos[i] -= cx;
    pos[i + 1] -= cy;
    pos[i + 2] -= cz;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, side: THREE.FrontSide });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(cx, cy, cz);
  mesh.name = "looks-signs";
  return mesh;
}

const font = (px: number) => `bold ${px}px 'Trebuchet MS', 'Segoe UI', sans-serif`;
function lettering(text: string, fg: string, bg: string | null, glow: string | null) {
  return (g: CanvasRenderingContext2D, w: number, h: number) => {
    if (bg) {
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
    }
    g.textAlign = "center";
    g.textBaseline = "middle";
    let px = Math.floor(h * 0.78);
    g.font = font(px);
    while (g.measureText(text).width > w * 0.92 && px > 8) g.font = font(--px);
    if (glow) {
      g.shadowColor = glow;
      g.shadowBlur = 12;
    }
    g.fillStyle = fg;
    g.fillText(text, w / 2, h / 2 + 2);
    g.shadowBlur = 0;
  };
}

// ------------------------------------------------------------------ street dressing (core)

/** Extra white balconies on a core-street wall of a building without its own (commercial / houses). */
export function coreBalconies(c: LookCtx, edge: number): void {
  const F = frameOf(c.pts, edge);
  if (F.len < 7 || c.bd.levels < 2) return;
  const bp = c.balcony(LOOK.white);
  const full = c.r() < 0.35; // some run the full width of the facade
  for (let k = 0; (k + 1) * CELL_M <= F.len; k++) {
    const s = (k + 0.5) * CELL_M;
    if (!full && (k % 3 === 1 || c.r() < 0.3)) continue;
    if (edge === c.doorEdge && Math.abs(s - c.doorS) < 2.2 && c.bd.levels < 2) continue;
    for (let lv = 1; lv < c.bd.levels && c.ground + lv * CELL_M < c.top - 1; lv++)
      c.D.add(bp, place(F.ax + F.ux * s, c.ground + lv * CELL_M + 0.05, F.az + F.uz * s, yawOf(F), 1.2, 1, 1, m4));
  }
}

/** A white colonnade (round columns, a deck on top) in front of a venue storefront: covered arcade. */
export function coreArcade(c: LookCtx): void {
  const F = frameOf(c.pts, c.doorEdge);
  if (F.len < 9) return;
  const dep = 1.7,
    y0 = c.ground + 3.0;
  const s0 = 0.4,
    s1 = F.len - 0.4;
  const colP = new Proto([
    { geo: cyl(0.14, 0.16, 1, 10, 0, 0.5, 0), color: LOOK.white },
    { geo: box(0.4, 0.12, 0.4, 0, 0.06, 0), color: LOOK.plinth },
  ]);
  for (let s = s0 + 0.3; s <= s1 - 0.29; s += 3) {
    if (Math.abs(s - c.doorS) < 1.7) continue;
    const x = F.ax + F.ux * s + F.nx * dep,
      z = F.az + F.uz * s + F.nz * dep;
    const g = c.heightAt(x, z);
    c.D.add(colP, place(x, g - 0.1, z, 0, 1, y0 - g + 0.1, 1, m4));
    c.q.addCircle(x, z, 0.2);
  }
  // deck: white slab with a balustrade, snow on top
  board(c.D, F, s0, s1, y0, y0 + 0.28, dep + 0.2, LOOK.white, 3);
  const n = [0, 1, 0];
  quadN(
    c.D,
    F.P(s0, y0 + 0.29, 0, [0, 0, 0]),
    F.P(s1, y0 + 0.29, 0, [0, 0, 0]),
    F.P(s1, y0 + 0.29, dep + 0.2, [0, 0, 0]),
    F.P(s0, y0 + 0.29, dep + 0.2, [0, 0, 0]),
    SNOW,
    n,
  );
  quadN(
    c.D,
    F.P(s0, y0 - 0.01, dep + 0.2, [0, 0, 0]),
    F.P(s1, y0 - 0.01, dep + 0.2, [0, 0, 0]),
    F.P(s1, y0 - 0.01, 0, [0, 0, 0]),
    F.P(s0, y0 - 0.01, 0, [0, 0, 0]),
    LOOK.white,
    [0, -1, 0],
  );
  board(c.D, F, s0, s1, y0 + 1.15, y0 + 1.25, dep + 0.15, LOOK.white, 3);
  for (let s = s0; s <= s1; s += 0.5) board(c.D, F, s - 0.03, s + 0.03, y0 + 0.28, y0 + 1.15, dep + 0.16, LOOK.white, 0);
  // spotlights under the deck
  for (let s = s0 + 1.5; s < s1; s += 3) c.glow.add(F.ax + F.ux * s + F.nx * 2.5, F.az + F.uz * s + F.nz * 2.5, 3.5, 0.3);
}

/** Bracket for a projecting (hanging) sign; returns the sign's centre and yaw (board perpendicular to the wall). */
export function hangingBracket(c: LookCtx): { x: number; y: number; z: number; yaw: number } | null {
  if (c.doorEdge < 0) return null;
  const F = frameOf(c.pts, c.doorEdge);
  const s = c.doorS + (c.doorS + 2.2 < F.len - 0.4 ? 1.9 : -1.9);
  const y = c.doorY + 3.55;
  const bracket = new Proto([
    { geo: box(0.05, 0.05, 1.15, 0, 0.42, 0.58), color: LOOK.fascia },
    { geo: rod(new THREE.Vector3(0, -0.1, 0.02), new THREE.Vector3(0, 0.4, 0.9), 0.022, 4), color: LOOK.fascia },
  ]);
  c.D.add(bracket, place(F.ax + F.ux * s, y, F.az + F.uz * s, yawOf(F), 1, 1, 1, m4));
  return { x: F.ax + F.ux * s + F.nx * 0.72, y: y + 0.02, z: F.az + F.uz * s + F.nz * 0.72, yaw: yawOf(F) + Math.PI / 2 };
}

/** Round or rectangular hanging sign with the venue's (parody) name. */
export function hangingSignItem(name: string, round: boolean, at: { x: number; y: number; z: number; yaw: number }) {
  return {
    draw: (g: CanvasRenderingContext2D, w: number, h: number) => {
      g.fillStyle = "#16130f";
      if (round) {
        g.beginPath();
        g.arc(w / 2, h / 2, h / 2 - 2, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = "#d9b45a";
        g.lineWidth = 6;
        g.stroke();
      } else {
        g.fillRect(0, 0, w, h);
        g.strokeStyle = "#d9b45a";
        g.lineWidth = 8;
        g.strokeRect(6, 6, w - 12, h - 12);
      }
      const words = name
        .replace(/\(.*\)/, "")
        .trim()
        .split(/\s+/)
        .slice(0, 3);
      g.fillStyle = "#f3e2b0";
      g.textAlign = "center";
      g.textBaseline = "middle";
      const lh = (h * (round ? 0.62 : 0.8)) / words.length;
      words.forEach((wd, i) => {
        let px = Math.floor(lh * 0.8);
        g.font = font(px);
        while (g.measureText(wd).width > w * (round ? 0.66 : 0.86) && px > 8) g.font = font(--px);
        g.fillText(wd, w / 2, h / 2 + (i - (words.length - 1) / 2) * lh);
      });
    },
    px: 0,
    x: at.x,
    y: at.y - 0.45,
    z: at.z,
    yaw: at.yaw,
    w: round ? 0.85 : 1.1,
    h: round ? 0.85 : 0.7,
    both: true,
  };
}

// ------------------------------------------------------------------ landmarks

/** Zero Point: three parallel gables towards the street, red accent panels, yellow window surrounds, lit sign, balcony. */
export function zeroPoint(c: LookCtx): void {
  const { pts } = c;
  // the long wall facing the nearest road (the lift street) carries the three gable ends
  let best = -1,
    bs = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const F = frameOf(pts, i);
    if (F.len < 25) continue;
    const rd = c.q.nearestRoad(F.ax + (F.ux * F.len) / 2 + F.nx * 4, F.az + (F.uz * F.len) / 2 + F.nz * 4);
    const sc = rd ? rd.edge : 50;
    if (sc < bs) {
      bs = sc;
      best = i;
    }
  }
  if (best < 0) return;
  const F = frameOf(pts, best);
  const n = pts.length;
  const adj = (i: number) => {
    const G = frameOf(pts, i);
    return Math.abs(G.ux * F.nx + G.uz * F.nz) * G.len;
  };
  const depth = Math.max(8, Math.min(adj((best + n - 1) % n), adj((best + 1) % n)));
  // frame: A inwards (ridge direction), B along the street wall
  const f = { ax: -F.nx, az: -F.nz, bx: F.ux, bz: F.uz };
  const a0 = F.ax * f.ax + F.az * f.az,
    b0 = F.ax * f.bx + F.az * f.bz;
  const w = F.len / 3,
    pitch = 32;
  const style = { shape: "gabled" as const, pitch, roof: c.roofC, trim: LOOK.fascia, wall: c.wall, overhang: 0.55, maxRise: 6, bare: 0, terrace: false };
  for (let k = 0; k < 3; k++) {
    const rise = (w / 2) * Math.tan((pitch * Math.PI) / 180);
    gableSection(c.roofs, c.walls, c.info, f, a0 - 0.3, a0 + depth, b0 + k * w, b0 + (k + 1) * w, c.top + 0.05, rise, style);
  }
  // red accent panels at the gable junctions and round the right-hand entrance; yellow window surrounds
  for (const s of [w, 2 * w]) board(c.D, F, s - 0.7, s + 0.7, c.ground + 0.3, c.top, 0.06, LOOK.red);
  board(c.D, F, 2.6 * w, 3 * w - 0.4, c.ground + 0.3, c.ground + 3.1, 0.05, LOOK.red, 1);
  for (const [s, y] of [
    [0.3 * w, c.ground + 3.8],
    [0.68 * w, c.ground + 3.8],
    [1.4 * w, c.ground + 4.0],
  ] as const) {
    const ww = 2.2,
      hh = 1.4,
      t = 0.16;
    board(c.D, F, s - ww / 2 - t, s + ww / 2 + t, y - t, y, 0.12, LOOK.yellow);
    board(c.D, F, s - ww / 2 - t, s + ww / 2 + t, y + hh, y + hh + t, 0.12, LOOK.yellow);
    board(c.D, F, s - ww / 2 - t, s - ww / 2, y, y + hh, 0.12, LOOK.yellow);
    board(c.D, F, s + ww / 2, s + ww / 2 + t, y, y + hh, 0.12, LOOK.yellow);
    quadN(
      c.G,
      F.P(s - ww / 2, y, 0.04, [0, 0, 0]),
      F.P(s + ww / 2, y, 0.04, [0, 0, 0]),
      F.P(s + ww / 2, y + hh, 0.04, [0, 0, 0]),
      F.P(s - ww / 2, y + hh, 0.04, [0, 0, 0]),
      LOOK.glassLit.clone().multiplyScalar(0.55),
      [F.nx, 0, F.nz],
    );
  }
  // the balcony (Christmas Peace is declared from it) on the right-hand gable
  const bs2 = 2.5 * w;
  c.D.add(c.balcony(LOOK.white), place(F.ax + F.ux * bs2, c.ground + 3.45, F.az + F.uz * bs2, yawOf(F), 2.2, 1, 1.1, m4));
  // lit name sign on the middle gable: red / white letters
  const sx = F.ax + F.ux * 1.5 * w + F.nx * 0.1,
    sz = F.az + F.uz * 1.5 * w + F.nz * 0.1;
  c.addSign(
    canvasSigns([
      {
        draw: (g, W, H) => {
          g.textAlign = "center";
          g.textBaseline = "middle";
          let px = Math.floor(H * 0.8);
          g.font = font(px);
          while (g.measureText("NOLLA POINT").width > W * 0.94) g.font = font(--px);
          const tw = g.measureText("NOLLA POINT").width,
            wa = g.measureText("NOLLA ").width;
          g.shadowBlur = 14;
          g.textAlign = "left";
          g.shadowColor = "#ffffff";
          g.fillStyle = "#ffffff";
          g.fillText("NOLLA", W / 2 - tw / 2, H / 2 + 2);
          g.shadowColor = "#ff3020";
          g.fillStyle = "#ff3a26";
          g.fillText("POINT", W / 2 - tw / 2 + wa, H / 2 + 2);
        },
        px: 0,
        x: sx,
        y: c.ground + 5.6,
        z: sz,
        yaw: yawOf(F),
        w: 7.5,
        h: 1.0,
      },
    ]),
  );
  c.glow.add(sx + F.nx * 4, sz + F.nz * 4, 9, 0.35);
  c.lights.push({ x: sx + F.nx * 2, y: c.ground + 5.2, z: sz + F.nz * 2, color: C("#ffb0a0"), intensity: 50, distance: 16 });
}

/** Mary's Chapel: a free-standing slender white lattice bell tower beside the chapel (the ridge belfry is gone). */
export function chapelTower(c: LookCtx): void {
  const ridge = c.info.ridge;
  if (!ridge) return;
  const [x0, , z0, x1, , z1] = ridge;
  const L = Math.hypot(x1 - x0, z1 - z0) || 1;
  const dx = (x1 - x0) / L,
    dz = (z1 - z0) / L;
  // candidates: beyond either gable end, a little to the side; keep the one farthest from the door, off roads
  let at: [number, number] | null = null,
    bestS = -Infinity;
  const door = c.doorEdge >= 0 ? frameOf(c.pts, c.doorEdge).P(c.doorS, 0, 0, [0, 0, 0]) : [x0, 0, z0];
  for (const [ex, ez, sgn] of [
    [x0, z0, -1],
    [x1, z1, 1],
  ] as const)
    for (const side of [-1, 1]) {
      for (const out of [6, 8, 10]) {
        const x = ex + dx * sgn * out - dz * side * 3,
          z = ez + dz * sgn * out + dx * side * 3;
        if (c.q.nearBuilding(x, z, 1.4) || c.q.isOnRoad(x, z)) continue;
        const sc = Math.hypot(x - door[0], z - door[2]) - out * 0.3;
        if (sc > bestS) {
          bestS = sc;
          at = [x, z];
        }
        break;
      }
    }
  if (!at) return;
  const [tx, tz] = at;
  const g = c.heightAt(tx, tz);
  const H = 12.5,
    hw = 0.62,
    parts: { geo: THREE.BufferGeometry; color: THREE.Color }[] = [];
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const corners = [
    [-hw, -hw],
    [hw, -hw],
    [hw, hw],
    [-hw, hw],
  ];
  for (const [x, z] of corners) parts.push({ geo: box(0.13, H, 0.13, x, H / 2, z), color: LOOK.white });
  for (let y = 1.5; y < H - 2; y += 1.5) {
    for (let k = 0; k < 4; k++) {
      const [ax, az] = corners[k],
        [bx, bz] = corners[(k + 1) % 4];
      parts.push({ geo: rod(V(ax, y, az), V(bx, y, bz), 0.035, 3), color: LOOK.white });
      parts.push({ geo: rod(V(ax, y, az), V(bx, y + 1.5, bz), 0.03, 3), color: LOOK.white });
    }
  }
  // bell chamber, bell, pyramid cap, cross
  parts.push({ geo: box(1.5, 0.12, 1.5, 0, H - 2.2, 0), color: LOOK.white });
  parts.push({ geo: cyl(0.18, 0.42, 0.6, 8, 0, H - 1.3, 0), color: C("#7a5a2a") });
  parts.push({ geo: new THREE.ConeGeometry(1.08, 1.5, 4, 1).rotateY(Math.PI / 4).translate(0, H + 0.75, 0), color: LOOK.white });
  parts.push({ geo: new THREE.ConeGeometry(0.85, 0.6, 4, 1).rotateY(Math.PI / 4).translate(0, H + 0.3, 0), color: SNOW });
  parts.push({ geo: box(0.08, 1.0, 0.08, 0, H + 1.9, 0), color: LOOK.white });
  parts.push({ geo: box(0.5, 0.08, 0.08, 0, H + 2.1, 0), color: LOOK.white });
  parts.push({ geo: box(1.7, 0.25, 1.7, 0, 0.0, 0), color: LOOK.plinth });
  c.D.add(new Proto(parts), place(tx, g, tz, Math.atan2(dx, dz), 1, 1, 1, m4));
  c.q.addCircle(tx, tz, 0.95);
  c.glow.add(tx, tz, 5, 0.25);
}

/** Hotel Levi Panorama: a glazed stair core on the longest wall and a glazed top floor. */
export function panorama(c: LookCtx): void {
  const { pts } = c;
  let li = 0,
    ll = 0;
  for (let i = 0; i < pts.length; i++) {
    const F = frameOf(pts, i);
    if (F.len > ll && i !== c.doorEdge) {
      ll = F.len;
      li = i;
    }
  }
  const F = frameOf(pts, li);
  const s = F.len / 2,
    w = 4.4,
    d = 1.6,
    y0 = c.ground,
    y1 = c.top + 1.6;
  const n = [F.nx, 0, F.nz];
  const P = (ss: number, y: number, dd: number) => F.P(ss, y, dd, [0, 0, 0]);
  // glass faces (front lit in bands = stair landings), sides dark
  for (let y = y0 + 0.4; y < y1 - 0.3; y += 3.1) {
    const yt = Math.min(y1 - 0.3, y + 2.8);
    quadN(c.G, P(s - w / 2, y, d), P(s + w / 2, y, d), P(s + w / 2, yt, d), P(s - w / 2, yt, d), LOOK.glassLit.clone().multiplyScalar(0.42), n);
  }
  const sideN0 = [-F.ux, 0, -F.uz],
    sideN1 = [F.ux, 0, F.uz];
  quadN(c.D, P(s - w / 2, y0, 0), P(s - w / 2, y0, d), P(s - w / 2, y1, d), P(s - w / 2, y1, 0), LOOK.glassDark, sideN0);
  quadN(c.D, P(s + w / 2, y0, d), P(s + w / 2, y0, 0), P(s + w / 2, y1, 0), P(s + w / 2, y1, d), LOOK.glassDark, sideN1);
  // mullions, landings and the cap
  for (let k = 0; k <= 4; k++) board(c.D, F, s - w / 2 + (k * w) / 4 - 0.05, s - w / 2 + (k * w) / 4 + 0.05, y0, y1, d + 0.06, LOOK.fascia, 0);
  for (let y = y0 + 3.1; y < y1; y += 3.1) board(c.D, F, s - w / 2, s + w / 2, y - 0.1, y + 0.1, d + 0.06, LOOK.fascia, 0);
  c.D.add(
    new Proto([
      { geo: box(w + 0.4, 0.3, d + 0.4, 0, 0.15, (d + 0.4) / 2 - 0.2), color: LOOK.white },
      { geo: box(w + 0.3, 0.12, d + 0.3, 0, 0.36, (d + 0.3) / 2 - 0.15), color: SNOW },
    ]),
    place(F.ax + F.ux * s, y1, F.az + F.uz * s, yawOf(F), 1, 1, 1, m4),
  );
  c.q.addBox(F.ax + F.ux * s + (F.nx * d) / 2, F.az + F.uz * s + (F.nz * d) / 2, w / 2, d / 2, yawOf(F));
  c.glow.add(F.ax + F.ux * s + F.nx * 4, F.az + F.uz * s + F.nz * 4, 8, 0.35);
  // glazed top floor: dark glass band with white rails round the long walls
  for (let i = 0; i < pts.length; i++) {
    const E = frameOf(pts, i);
    if (E.len < 8) continue;
    const yb = c.top - 2.9,
      yt = c.top - 0.35;
    quadN(
      c.D,
      E.P(0.4, yb, 0.03, [0, 0, 0]),
      E.P(E.len - 0.4, yb, 0.03, [0, 0, 0]),
      E.P(E.len - 0.4, yt, 0.03, [0, 0, 0]),
      E.P(0.4, yt, 0.03, [0, 0, 0]),
      LOOK.glassDark,
      [E.nx, 0, E.nz],
    );
    for (let k = 0; k * 1.6 < E.len - 0.8; k++) {
      const ss = 0.4 + k * 1.6;
      if ((k + i) % 3 === 0)
        quadN(
          c.G,
          E.P(ss + 0.1, yb + 0.2, 0.05, [0, 0, 0]),
          E.P(ss + 1.5, yb + 0.2, 0.05, [0, 0, 0]),
          E.P(ss + 1.5, yt - 0.3, 0.05, [0, 0, 0]),
          E.P(ss + 0.1, yt - 0.3, 0.05, [0, 0, 0]),
          LOOK.glassLit.clone().multiplyScalar(0.35),
          [E.nx, 0, E.nz],
        );
      board(c.D, E, ss - 0.04, ss + 0.04, yb, yt, 0.07, LOOK.fascia, 0);
    }
    board(c.D, E, 0.2, E.len - 0.2, yb - 0.18, yb, 0.1, LOOK.white, 0);
  }
}

/** Myllyn Pappa: square sign cupola with a dark pyramid roof and a weather vane on the roof; red door columns. */
export function myllyn(c: LookCtx): void {
  const ridge = c.info.ridge;
  const cx = ridge ? (ridge[0] + ridge[3]) / 2 : c.pts.reduce((a, p) => a + p[0], 0) / c.pts.length;
  const cz = ridge ? (ridge[2] + ridge[5]) / 2 : c.pts.reduce((a, p) => a + p[1], 0) / c.pts.length;
  const y = c.info.ridgeY - 1.2;
  const sw = 3.0,
    sh = 2.6;
  const roofDark = C("#2a2421");
  c.D.add(
    new Proto([
      { geo: box(sw, sh, sw, 0, sh / 2, 0), color: C("#bfb39a") },
      { geo: box(sw + 0.2, 0.18, sw + 0.2, 0, sh, 0), color: LOOK.white },
      { geo: new THREE.ConeGeometry(sw * 0.82, 2.2, 4, 1).rotateY(Math.PI / 4).translate(0, sh + 1.1, 0), color: roofDark },
      { geo: new THREE.ConeGeometry(sw * 0.6, 0.9, 4, 1).rotateY(Math.PI / 4).translate(0, sh + 0.55, 0), color: SNOW },
      { geo: box(0.06, 1.4, 0.06, 0, sh + 2.6, 0), color: C("#202020") },
      { geo: box(0.9, 0.35, 0.03, 0.3, sh + 3.0, 0), color: C("#202020") }, // vane
      { geo: box(0.7, 0.04, 0.04, 0, sh + 2.5, 0), color: C("#202020") },
      { geo: box(0.04, 0.04, 0.7, 0, sh + 2.5, 0), color: C("#202020") },
    ]),
    place(cx, y, cz, 0, 1, 1, 1, m4),
  );
  const name = (c.venue?.name ?? "Myllyn Pappa").toUpperCase();
  const items = [0, 1, 2, 3].map((k) => {
    const yaw = (k * Math.PI) / 2;
    return {
      draw: lettering(name, "#ffe7b0", "#3a1a12", "#ffb050"),
      px: 0,
      x: cx + Math.sin(yaw) * (sw / 2 + 0.03),
      y: y + sh * 0.55,
      z: cz + Math.cos(yaw) * (sw / 2 + 0.03),
      yaw,
      w: sw * 0.9,
      h: 0.75,
    };
  });
  c.addSign(canvasSigns(items));
  if (c.doorEdge >= 0) {
    const F = frameOf(c.pts, c.doorEdge);
    for (const ds of [-1.3, 1.3]) {
      const s = c.doorS + ds;
      const x = F.ax + F.ux * s + F.nx * 1.65,
        z = F.az + F.uz * s + F.nz * 1.65;
      c.D.add(
        new Proto([
          { geo: cyl(0.13, 0.13, 2.75, 8, 0, 1.37, 0), color: C("#9c2a20") },
          { geo: box(0.4, 0.5, 0.4, 0, 0.25, 0), color: C("#77726a") },
        ]),
        place(x, c.doorY, z, 0, 1, 1, 1, m4),
      );
    }
  }
}

/** Old Pals (corner pub on Keskuskuja): black-and-gold pub front all round the ground floor (fascia with gold lines,
 * small awnings, lit small-pane windows with a round emblem decal, lanterns), a grey slate corner pier, white
 * balconies (stacked on the street gable, a projecting braced one on the corner side) and a black ladder. */
export function oldPals(c: LookCtx): void {
  if (c.doorEdge < 0) return;
  const { pts } = c;
  const gold = C("#c9a24a"),
    black = C("#151517"),
    slate = C("#55595e");
  const yb = c.doorY;
  const items: SignItem[] = [];
  const emblem = (g: CanvasRenderingContext2D, w: number, h: number) => {
    g.fillStyle = "rgba(255,255,255,0.92)";
    g.beginPath();
    g.arc(w / 2, h / 2, h / 2 - 3, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#151517";
    g.beginPath();
    g.arc(w / 2, h / 2, h / 2 - 12, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#ffffff";
    g.font = font(Math.floor(h * 0.16));
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("OLD PALS", w / 2, h / 2 - h * 0.14);
    g.fillText("est. pint", w / 2, h / 2 + h * 0.16);
    g.beginPath();
    g.moveTo(w * 0.3, h / 2);
    g.lineTo(w * 0.7, h / 2);
    g.strokeStyle = "#ffffff";
    g.lineWidth = 3;
    g.stroke();
  };
  for (let i = 0; i < pts.length; i++) {
    const F = frameOf(pts, i);
    if (F.len < 3) continue;
    const yaw = yawOf(F);
    // fascia band with gold borders
    board(c.D, F, 0.1, F.len - 0.1, yb + 2.95, yb + 3.55, 0.14, black);
    board(c.D, F, 0.15, F.len - 0.15, yb + 3.02, yb + 3.06, 0.16, gold, 0);
    board(c.D, F, 0.15, F.len - 0.15, yb + 3.44, yb + 3.48, 0.16, gold, 0);
    if (F.len > 6)
      items.push({
        draw: lettering("OLD PALS  ·  PUB", "#e2bf62", null, "#ffcf70"),
        px: 0,
        x: F.ax + (F.ux * F.len) / 2 + F.nx * 0.2,
        y: yb + 3.25,
        z: F.az + (F.uz * F.len) / 2 + F.nz * 0.2,
        yaw,
        w: Math.min(6, F.len * 0.55),
        h: 0.42,
      });
    // windows: black-mullioned small panes, warm light, emblem decal; awning above; lantern between
    for (let s = 1.6; s < F.len - 1.2; s += 2.6) {
      if (i === c.doorEdge && Math.abs(s - c.doorS) < 1.6) continue;
      const w0 = s - 0.75,
        w1 = s + 0.75,
        y0 = yb + 0.75,
        y1 = yb + 2.55;
      quadN(
        c.G,
        F.P(w0, y0, 0.05, [0, 0, 0]),
        F.P(w1, y0, 0.05, [0, 0, 0]),
        F.P(w1, y1, 0.05, [0, 0, 0]),
        F.P(w0, y1, 0.05, [0, 0, 0]),
        LOOK.glassLit.clone().multiplyScalar(0.7),
        [F.nx, 0, F.nz],
      );
      for (let k = 0; k <= 3; k++) board(c.D, F, w0 + (k * 1.5) / 3 - 0.03, w0 + (k * 1.5) / 3 + 0.03, y0, y1, 0.08, black, 0);
      for (let k = 0; k <= 4; k++) board(c.D, F, w0, w1, y0 + (k * 1.8) / 4 - 0.03, y0 + (k * 1.8) / 4 + 0.03, 0.08, black, 0);
      board(c.D, F, w0 - 0.1, w1 + 0.1, y1 + 0.05, y1 + 0.2, 0.45, black, 3);
      board(c.D, F, w0 - 0.12, w1 + 0.12, yb + 0.05, y0, 0.06, C("#3b3a38"));
      items.push({ draw: emblem, px: 0, x: F.ax + F.ux * s + F.nx * 0.1, y: yb + 1.55, z: F.az + F.uz * s + F.nz * 0.1, yaw, w: 0.6, h: 0.6 });
      const ls = s + 1.3;
      if (ls < F.len - 0.5) {
        c.D.add(
          new Proto([
            { geo: box(0.2, 0.32, 0.2, 0, 0, 0.18), color: black },
            { geo: new THREE.ConeGeometry(0.17, 0.14, 4).rotateY(Math.PI / 4).translate(0, 0.23, 0.18), color: black },
          ]),
          place(F.ax + F.ux * ls, yb + 2.2, F.az + F.uz * ls, yaw, 1, 1, 1, m4),
        );
        c.G.add(
          new Proto([{ geo: box(0.14, 0.24, 0.14, 0, 0, 0.18), color: C("#ffcf80") }]),
          place(F.ax + F.ux * ls, yb + 2.2, F.az + F.uz * ls, yaw, 1, 1, 1, m4),
        );
      }
    }
    c.glow.add(F.ax + (F.ux * F.len) / 2 + F.nx * 2, F.az + (F.uz * F.len) / 2 + F.nz * 2, Math.min(9, F.len / 2), 0.35);
  }
  // slate corner pier at the convex corner nearest the door edge's far end
  const D0 = frameOf(pts, c.doorEdge),
    Dn = frameOf(pts, (c.doorEdge + 1) % pts.length);
  const pierS = c.doorS < D0.len / 2 ? D0.len : D0.len;
  board(c.D, D0, pierS - 1.0, pierS + 0.12, c.ground - 0.4, c.ground + 3.6, 0.12, slate);
  board(c.D, Dn, -0.12, 1.0, c.ground - 0.4, c.ground + 3.6, 0.12, slate);
  for (let y = c.ground; y < c.ground + 3.6; y += 0.22) {
    board(c.D, D0, pierS - 1.0, pierS + 0.12, y, y + 0.03, 0.135, C("#3c3f43"), 0);
    board(c.D, Dn, -0.12, 1.0, y, y + 0.03, 0.135, C("#3c3f43"), 0);
  }
  // box sign on the corner
  const cx = D0.ax + D0.ux * D0.len,
    cz = D0.az + D0.uz * D0.len;
  const bx = cx + (D0.nx + Dn.nx) * 0.55,
    bz = cz + (D0.nz + Dn.nz) * 0.55;
  items.push({
    draw: lettering("PUB", "#e2bf62", "#151517", null),
    px: 0,
    x: bx,
    y: yb + 4.1,
    z: bz,
    yaw: Math.atan2(D0.ux, D0.uz),
    w: 0.9,
    h: 0.6,
    both: true,
  });
  c.D.add(new Proto([{ geo: box(0.16, 0.66, 0.96, 0, 0, 0), color: black }]), place(bx, yb + 4.1, bz, Math.atan2(D0.nx, D0.nz) + Math.PI / 2, 1, 1, 1, m4));
  c.addSign(canvasSigns(items));
  // balconies: stacked recessed-look pair on the longest other wall (the gable street side), braced one on the corner side
  let gi = -1,
    gl = 0;
  for (let i = 0; i < pts.length; i++) {
    const F = frameOf(pts, i);
    if (i !== c.doorEdge && F.len > gl) {
      gl = F.len;
      gi = i;
    }
  }
  const white = LOOK.white;
  if (gi >= 0) {
    const G = frameOf(pts, gi);
    const s = G.len * 0.35;
    for (const lv of [1, 2])
      if (c.ground + lv * CELL_M < c.top + 2.5)
        c.D.add(c.balcony(white), place(G.ax + G.ux * s, c.ground + lv * CELL_M + 0.4, G.az + G.uz * s, yawOf(G), 1.4, 1, 0.9, m4));
    // black fire-escape ladder beside them
    const ls = s + 2.1;
    c.D.add(
      new Proto([
        { geo: box(0.04, 6.5, 0.04, -0.22, 3.25, 0.25), color: black },
        { geo: box(0.04, 6.5, 0.04, 0.22, 3.25, 0.25), color: black },
        ...Array.from({ length: 21 }, (_, k) => ({ geo: box(0.44, 0.03, 0.03, 0, 0.6 + k * 0.28, 0.25), color: black })),
      ]),
      place(G.ax + G.ux * ls, c.ground + 1.2, G.az + G.uz * ls, yawOf(G), 1, 1, 1, m4),
    );
  }
  const s2 = D0.len * 0.62;
  c.D.add(
    new Proto([
      { geo: box(4.4, 0.35, 1.5, 0, -0.2, 0.75), color: C("#4a3020") },
      { geo: rod(new THREE.Vector3(2.15, 0, 1.45), new THREE.Vector3(2.15, 2.6, 1.45), 0.08, 4), color: white },
      { geo: rod(new THREE.Vector3(2.15, 1.2, 1.45), new THREE.Vector3(0.9, 2.6, 1.45), 0.06, 4), color: white },
    ]),
    place(D0.ax + D0.ux * s2, c.ground + CELL_M + 0.4, D0.az + D0.uz * s2, yawOf(D0), 1, 1, 1, m4),
  );
  c.D.add(c.balcony(white), place(D0.ax + D0.ux * s2, c.ground + CELL_M + 0.45, D0.az + D0.uz * s2, yawOf(D0), 1.75, 1, 1.15, m4));
}

/** Bar Iihku: raised corner entrance (steps, steel rails), canopy with spotlights on a speckled white post, glazed
 * terrace with a railed roof balcony, box sign + canopy lettering + round emblem. */
export function iihku(c: LookCtx): void {
  if (c.doorEdge < 0) return;
  const F = frameOf(c.pts, c.doorEdge);
  const s = c.doorS,
    y = c.doorY,
    yaw = yawOf(F);
  const X = (ss: number, d: number) => F.ax + F.ux * ss + F.nx * d,
    Z = (ss: number, d: number) => F.az + F.uz * ss + F.nz * d;
  // steps (visual: three 0.15 m treads and a landing; the door stays at street level for the prompt)
  const wood = C("#7a5a3a"),
    steel = C("#b9bec4");
  const parts: { geo: THREE.BufferGeometry; color: THREE.Color }[] = [];
  parts.push({ geo: box(2.6, 0.45, 1.0, 0, 0.225, 0.5), color: LOOK.render });
  parts.push({ geo: box(2.62, 0.05, 1.02, 0, 0.47, 0.5), color: SNOW });
  for (let k = 0; k < 3; k++) {
    const h = 0.15 * (k + 1),
      dz = 1.0 + (2 - k) * 0.32;
    parts.push({ geo: box(2.4, h, 0.32, 0, h / 2, dz + 0.16), color: k === 2 ? wood : LOOK.render });
    parts.push({ geo: box(2.42, 0.05, 0.33, 0, h + 0.02, dz + 0.16), color: wood });
  }
  for (const sx of [-1.15, 1.15]) {
    parts.push({ geo: rod(new THREE.Vector3(sx, 0.95, 2.0), new THREE.Vector3(sx, 1.4, 0.4), 0.025, 4), color: steel });
    parts.push({ geo: box(0.04, 0.95, 0.04, sx, 0.47, 2.0), color: steel });
    parts.push({ geo: box(0.04, 0.95, 0.04, sx, 0.92, 0.4), color: steel });
  }
  // canopy on a white square post, spotlights
  parts.push({ geo: box(3.4, 0.35, 2.4, 0, 3.15, 1.2), color: LOOK.white });
  parts.push({ geo: box(3.42, 0.14, 2.42, 0, 3.39, 1.2), color: SNOW });
  parts.push({ geo: box(0.42, 3.0, 0.42, 1.45, 1.5, 2.15), color: LOOK.render });
  c.D.add(new Proto(parts), place(X(s, 0), y, Z(s, 0), yaw, 1, 1, 1, m4));
  c.q.addCircle(X(s + 1.45, 2.15), Z(s + 1.45, 2.15), 0.3);
  for (const k of [-1, 0, 1])
    c.G.add(new Proto([{ geo: box(0.14, 0.03, 0.14, 0, 0, 0), color: C("#fff3d0") }]), place(X(s + k, 1.4), y + 2.96, Z(s + k, 1.4), yaw, 1, 1, 1, m4));
  c.glow.add(X(s, 2.5), Z(s, 2.5), 5, 0.5);
  // stone shapes on the post
  const PF = new WallFrame().set(X(s + 1.24, 2.37), Z(s + 1.24, 2.37), X(s + 1.66, 2.37), Z(s + 1.66, 2.37));
  for (let k = 0; k < 5; k++) speck(c.D, PF, 0.21, y + 0.4 + k * 0.5, 0.09, c.r);
  // glazed terrace (winter garden) on white posts left of the steps, railed balcony on its roof
  const t1 = s - 1.9,
    t0 = Math.max(0.3, t1 - 4.2);
  if (t1 - t0 > 2) {
    const tm = (t0 + t1) / 2,
      tw = t1 - t0,
      td = 2.8,
      th = 3.0;
    const tp: { geo: THREE.BufferGeometry; color: THREE.Color }[] = [
      { geo: box(tw, 0.8, td, 0, 0.4, td / 2), color: LOOK.white }, // board skirt
      { geo: box(tw - 0.1, th - 0.9, td - 0.1, 0, 0.8 + (th - 0.9) / 2, td / 2), color: LOOK.glassDark },
      { geo: box(tw + 0.3, 0.3, td + 0.3, 0, th, td / 2), color: LOOK.white },
      { geo: box(tw + 0.32, 0.1, td + 0.32, 0, th + 0.2, td / 2), color: SNOW },
      { geo: box(tw + 0.3, 0.08, 0.06, 0, th + 1.15, td + 0.12), color: LOOK.white },
    ];
    for (const px of [-tw / 2, -tw / 6, tw / 6, tw / 2]) tp.push({ geo: box(0.16, th, 0.16, px, th / 2, td), color: LOOK.white });
    for (let k = 0; k < 14; k++) tp.push({ geo: box(0.05, 0.95, 0.05, -tw / 2 + (k + 0.5) * (tw / 14), th + 0.65, td + 0.12), color: LOOK.white });
    c.D.add(new Proto(tp), place(X(tm, 0), y, Z(tm, 0), yaw, 1, 1, 1, m4));
    c.G.add(
      new Proto([{ geo: box(tw - 0.3, 1.2, 0.05, 0, 1.6, td - 0.02), color: LOOK.glassLit.clone().multiplyScalar(0.45) }]),
      place(X(tm, 0), y, Z(tm, 0), yaw, 1, 1, 1, m4),
    );
    c.q.addBox(X(tm, td / 2), Z(tm, td / 2), tw / 2, td / 2, yaw, th + 0.3);
  }
  // signs: box sign "BAR" on the corner, canopy lettering, round emblem
  const name = (c.venue?.name ?? "Bar Iihku").replace(/^Bar\s+/i, "").toUpperCase();
  c.addSign(
    canvasSigns([
      { draw: lettering("BAR", "#ffffff", "#141414", null), px: 0, x: X(s - 1.9, 2.42), y: y + 3.75, z: Z(s - 1.9, 2.42), yaw, w: 1.0, h: 0.55 },
      { draw: lettering(name, "#ffffff", null, "#e8f0ff"), px: 0, x: X(s - 0.3, 2.43), y: y + 3.15, z: Z(s - 0.3, 2.43), yaw, w: 2.4, h: 0.42 },
      {
        draw: (g, w, h) => {
          g.fillStyle = "#121212";
          g.beginPath();
          g.arc(w / 2, h / 2, h / 2 - 2, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = "#f0c020";
          g.beginPath(); // made-up emblem: a tilted yellow snowflake-leaf
          g.ellipse(w / 2 + 6, h / 2, h * 0.3, h * 0.17, -0.7, 0, Math.PI * 2);
          g.fill();
          g.strokeStyle = "#121212";
          g.lineWidth = 6;
          for (let k = -2; k <= 2; k++) {
            g.beginPath();
            g.moveTo(w / 2 - h * 0.18 + k * 8, h / 2 + h * 0.18 + k * 8);
            g.lineTo(w / 2 + h * 0.2 + k * 8, h / 2 - h * 0.2 + k * 8);
            g.stroke();
          }
        },
        px: 0,
        x: X(s + 1.25, 2.44),
        y: y + 3.3,
        z: Z(s + 1.25, 2.44),
        yaw,
        w: 1.15,
        h: 1.15,
      },
    ]),
  );
  c.lights.push({ x: X(s, 2.5), y: y + 2.6, z: Z(s, 2.5), color: C("#ffe2b0"), intensity: 45, distance: 12 });
}

/** Levin tori hotel: a vertical blade sign on the corner of the hotel facade nearest the square. */
export function hotelBlade(c: LookCtx): void {
  if (c.doorEdge < 0 || !c.venue || c.venue.kind !== "hotel") return;
  const F = frameOf(c.pts, c.doorEdge);
  const end = c.doorS < F.len / 2 ? 0.25 : F.len - 0.25;
  const x = F.ax + F.ux * end + F.nx * 0.75,
    z = F.az + F.uz * end + F.nz * 0.75;
  const name = c.venue.name
    .replace(/\(.*\)/, "")
    .replace(/\s+Levi\s*$/i, "")
    .trim()
    .toUpperCase()
    .split("")
    .join(" ");
  const H = Math.min(7, c.top - c.ground - 5);
  c.D.add(new Proto([{ geo: box(0.12, H + 0.3, 0.9, 0, 0, 0), color: LOOK.fascia }]), place(x, c.ground + 4.2 + H / 2, z, yawOf(F), 1, 1, 1, m4));
  c.addSign(
    canvasSigns([
      {
        draw: (g, w, h) => {
          g.fillStyle = "#1b1d21";
          g.fillRect(0, 0, w, h);
          g.save();
          g.translate(w / 2, h / 2);
          g.rotate(-Math.PI / 2);
          lettering(name, "#ffffff", null, "#bcd4ff")(g as CanvasRenderingContext2D, h, w);
          g.restore();
        },
        // the board is perpendicular to the wall: its face looks along the wall
        px: 0,
        x,
        y: c.ground + 4.2 + H / 2,
        z,
        yaw: Math.atan2(F.ux, F.uz),
        w: 0.85,
        h: H,
        both: true,
      },
    ]),
  );
}
