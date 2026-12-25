import { freeAfterUpload } from "../render/freeAfterUpload";
import * as THREE from "three";
import { type ArtBend, artMaterial, artModel, artValue } from "../art/hooks";
import type { BuildingData, BuildingKind, Pt, VenueData, VenueKind, WorldFeatures } from "../types";
import { drawInCells } from "../render/cells";
import { KeepClear } from "./keepClear";
import type { Heightfield } from "./terrain";
import type { WorldQueries } from "./queries";
import { type GlowMap, type GlowUniforms, type LightSource, applyGlow, DEAD_LIGHT, haloPoints } from "./lights";
import { hotelBuilding, picked } from "../roofstairs/plan";
import { buildingClimb } from "../sim/climbShape";
import { drawRoofLower } from "./drawnRoofs";
import { type PlacedSign, placeSign, venueSignMesh, type VenueSignMeshes } from "./venueSigns";
import { signFixings } from "./venueSign/fixings";
import { SIGN_PAINT, signLayout } from "./venueSign/paint";
import { signSpec } from "./venueSign/spec";
import { VENUE_SIGNS } from "../../../places/levi/content/venueSigns";
import { Chunked, deferredMeshes, type MeshBuilder, Proto, box, cyl, place } from "./mesh";
import { FAR_PROPS } from "./farTris";
import { rng, signedArea, walkPolyline } from "./util";
import { WallFrame, board, ledge, logEnd, quadCols, quadN, windowKit } from "./buildingTrim";
import type { SnowFoot } from "./wallFoot";
import { type VenueFront, baseAround, shopOpening } from "./shopOpening";
import { ATLAS, deeperSnow, Builder, CELL_M, type RoofInfo, SNOW, SNOW_SHADE, buildRoof } from "./roofs";
import { solidToWalkers } from "./walkerSolids";
import { footprintRange, yardRange } from "./yards";
import { tuikkuSink } from "./tuikku";
import * as LK from "./looks";
import { BUILDING_ART } from "./buildingArt";
import { ParkingGroup } from "../render/parking";
import { roofColorFor, wallColorFor } from "./buildingLook";
import type { DoorInfo } from "./townTypes";
import { place as placeConfig } from "../place/index.ts";
export type { DoorInfo } from "./townTypes";

export const VILLAGE: [number, number] = [placeConfig.core.x, placeConfig.core.z];

const PALETTE: Record<BuildingKind, string[]> = {
  cabin: ["#5b3a24", "#4a2f1d", "#6e4529", "#7a2c20", "#3f2a1c", "#8a6a3a", "#5e4a33"],
  house: ["#8a3324", "#c9a24a", "#d9d3c4", "#5b3a24", "#4f5d6e", "#7d8a6a", "#6b2a20"],
  apartments: ["#6b4a33", "#8c5a3c", "#5a3a28", "#b8ab95", "#7a3428", "#4b3a2e"],
  hotel: ["#c7b796", "#5e412c", "#9b4a32", "#4a3b30", "#6d5a48"],
  commercial: ["#9b8f80", "#7c5a42", "#a8a39a", "#5b4636"],
  industrial: ["#6d6f73", "#7a6f63"],
  other: ["#7c6a58", "#8a8a8a"],
};
const ICE = new THREE.Color("#cfe6f5");
const WHITE_TRIM = new THREE.Color("#ece8de");
const WHITE = new THREE.Color(1, 1, 1);
const GLASS_LIT = new THREE.Color("#e0a868");
const _lo = new THREE.Color(),
  _hi = new THREE.Color();
const FLOOR_RAISE = 0.45;

const LAMP_ON = new THREE.Color("#ffd9a0");
const LAMP_OFF = new THREE.Color("#8f9396");

function snowPillow(w: number, d: number, h: number, x: number, y: number, z: number): { geo: THREE.BufferGeometry; color: THREE.Color }[] {
  const foot = h * 0.4;
  const cap = new THREE.CylinderGeometry(0.7, 1, h - foot, 4, 1)
    .rotateY(Math.PI / 4)
    .scale(w / Math.SQRT2, 1, d / Math.SQRT2)
    .translate(x, y + foot + (h - foot) / 2, z);
  return [
    { geo: box(w + 0.04, foot, d + 0.04, x, y + foot / 2, z), color: SNOW_SHADE },
    { geo: cap, color: SNOW },
  ];
}

function gradQuad(B: MeshBuilder, a: number[], b: number[], c: number[], d: number[], lo: THREE.Color, hi: THREE.Color, n: number[]): void {
  quadCols(B, a, b, c, d, lo, lo, hi, hi, n);
}
const GLASS_DARK = new THREE.Color("#2b3c4d");

const CURTAINS = ["#b8423a", "#d8c8a0", "#4f6f8f", "#e6e0d0", "#6f8a5a", "#c98a3a"];

function curtainPanels(ctx: CanvasRenderingContext2D, wx: number, wy: number, ww: number, wh: number, fabric: string, kind: number, glow = false): void {
  if (kind === 3) {
    ctx.fillStyle = glow ? "rgba(70,36,10,0.55)" : "rgba(235,228,212,0.85)";
    for (let y = wy; y < wy + wh * 0.5; y += 5) ctx.fillRect(wx, y, ww, 3);
    return;
  }
  const side = kind === 4 ? 0.34 : 0.2;
  ctx.fillStyle = glow ? "rgba(60,28,8,0.6)" : fabric;
  for (const x0 of [wx, wx + ww * (1 - side)]) {
    ctx.beginPath();
    ctx.moveTo(x0, wy);
    ctx.lineTo(x0 + ww * side, wy);
    ctx.lineTo(x0 + ww * side * (x0 === wx ? 0.55 : 1), wy + wh);
    ctx.lineTo(x0 + (x0 === wx ? 0 : ww * side * 0.45), wy + wh);
    ctx.closePath();
    ctx.fill();
  }
  if (!glow) {
    ctx.fillStyle = "rgba(0,0,0,0.18)";
    ctx.fillRect(wx, wy, ww, 3);
  }
}

function candleBridge(e: CanvasRenderingContext2D, wx: number, wy: number, ww: number, wh: number): void {
  const base = wy + wh - 4;
  const glow = e.createRadialGradient(wx + ww / 2, base - 8, 1, wx + ww / 2, base - 8, ww * 0.55);
  glow.addColorStop(0, "rgba(255,220,140,0.55)");
  glow.addColorStop(1, "rgba(255,220,140,0)");
  e.fillStyle = glow;
  e.fillRect(wx, wy + wh * 0.3, ww, wh * 0.7);
  e.fillStyle = "#7a5a2a";
  e.fillRect(wx + ww * 0.12, base, ww * 0.76, 3);
  for (let k = 0; k < 5; k++) {
    const cx = wx + ww * (0.2 + k * 0.15);
    const h = k === 2 ? 11 : 8 - Math.abs(2 - k);
    e.fillStyle = "#fff4d6";
    e.fillRect(cx - 1, base - h, 2.4, h);
    e.fillStyle = "#ffd070";
    e.beginPath();
    e.ellipse(cx, base - h - 2.5, 1.6, 3, 0, 0, Math.PI * 2);
    e.fill();
  }
}

function windowTextures(): { boards: THREE.CanvasTexture; logs: THREE.CanvasTexture; emissive: THREE.CanvasTexture; lit: boolean[]; rects: number[][] } {
  const px = 128;
  const size = px * ATLAS;
  const r = rng(99);
  const mk = () => {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    return c;
  };
  const cb = mk(),
    cl = mk(),
    ce = mk();
  const b = cb.getContext("2d")!,
    l = cl.getContext("2d")!,
    e = ce.getContext("2d")!;
  b.fillStyle = "#d4d4d4";
  b.fillRect(0, 0, size, size);
  for (let x = 0; x < size; x += 16) {
    b.fillStyle = `rgba(0,0,0,${0.03 + r() * 0.05})`;
    b.fillRect(x, 0, 16, size);
    b.fillStyle = "rgba(0,0,0,0.22)";
    b.fillRect(x, 0, 2, size);
    b.fillStyle = "rgba(255,255,255,0.10)";
    b.fillRect(x + 2, 0, 2, size);
  }
  const logH = px / 14;
  for (let y = 0; y < size; y += logH) {
    const g = l.createLinearGradient(0, y, 0, y + logH);
    g.addColorStop(0, "#5a5a5a");
    g.addColorStop(0.18, "#cfcfcf");
    g.addColorStop(0.5, "#e2e2e2");
    g.addColorStop(0.85, "#a8a8a8");
    g.addColorStop(1, "#3a3a3a");
    l.fillStyle = g;
    l.fillRect(0, y, size, logH);
  }
  for (let i = 0; i < 900; i++) {
    l.fillStyle = `rgba(60,40,20,${0.05 + r() * 0.1})`;
    l.fillRect(r() * size, Math.floor(r() * 14 * ATLAS) * logH + logH * (0.3 + r() * 0.4), 6 + r() * 40, 1.5);
  }
  e.fillStyle = "#000";
  e.fillRect(0, 0, size, size);

  const lit: boolean[] = new Array(ATLAS * ATLAS).fill(false);
  const rects: number[][] = Array.from({ length: ATLAS * ATLAS }, () => []);
  const m = CELL_M / px;
  for (let cy = 0; cy < ATLAS; cy++)
    for (let cx = 0; cx < ATLAS; cx++) {
      if ((cx === 0 && cy === 0) || r() < 0.16) continue;
      const x0 = cx * px,
        y0 = size - (cy + 1) * px;
      const twin = r() < 0.35;
      const wins: number[][] = twin
        ? [
            [x0 + 22, y0 + 30, 36, 56],
            [x0 + 70, y0 + 30, 36, 56],
          ]
        : [[x0 + 34, y0 + 26, 60, 64]];
      const isLit = r() < 0.6;
      lit[cy * ATLAS + cx] = isLit;
      for (const [wx, wy, ww, wh] of wins) rects[cy * ATLAS + cx].push((wx - x0) * m, (wx - x0 + ww) * m, CELL_M - (wy - y0 + wh) * m, CELL_M - (wy - y0) * m);
      const warm = ["#ffb85a", "#ffcf7a", "#ff9e48", "#ffe0a0", "#ffc36a"][Math.floor(r() * 5)];
      const alpha = 0.6 + r() * 0.4;
      const interior = Math.floor(r() * 5);
      const fabric = CURTAINS[Math.floor(r() * CURTAINS.length)];
      const drawn = r() < 0.5;
      for (const [wx, wy, ww, wh] of wins)
        for (const ctx of [b, l]) {
          ctx.fillStyle = "#f2efe6";
          ctx.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
          ctx.fillStyle = "rgba(0,0,0,0.3)";
          ctx.fillRect(wx - 6, wy + wh + 4, ww + 12, 3);
          const gl = ctx.createLinearGradient(0, wy, 0, wy + wh);
          gl.addColorStop(0, "#6f89a3");
          gl.addColorStop(0.55, "#3a4d63");
          gl.addColorStop(1, "#1d2937");
          ctx.fillStyle = gl;
          ctx.fillRect(wx, wy, ww, wh);
          ctx.fillStyle = "rgba(255,255,255,0.12)";
          ctx.beginPath();
          ctx.moveTo(wx + ww * 0.15, wy);
          ctx.lineTo(wx + ww * 0.55, wy);
          ctx.lineTo(wx + ww * 0.2, wy + wh);
          ctx.lineTo(wx, wy + wh);
          ctx.lineTo(wx, wy + wh * 0.5);
          ctx.closePath();
          ctx.fill();
          if (drawn || isLit) curtainPanels(ctx, wx, wy, ww, wh, fabric, interior);
          ctx.fillStyle = "#f2efe6";
          ctx.fillRect(wx + ww / 2 - 1.5, wy, 3, wh);
          ctx.fillRect(wx, wy + wh * 0.38, ww, 2.5);
        }
      for (const [wx, wy, ww, wh] of wins) {
        e.fillStyle = "#070b14";
        e.fillRect(wx, wy, ww, wh);
        if (!isLit) continue;
        const g = e.createRadialGradient(wx + ww / 2, wy + wh * 0.45, 2, wx + ww / 2, wy + wh * 0.55, wh * 0.85);
        g.addColorStop(0, warm);
        g.addColorStop(0.55, "#c98238");
        g.addColorStop(1, "#6a3d16");
        e.fillStyle = g;
        e.globalAlpha = alpha;
        e.fillRect(wx, wy, ww, wh);
        e.globalAlpha = 1;
        if (interior === 1) {
          e.fillStyle = "rgba(255,236,190,0.75)";
          e.beginPath();
          e.arc(wx + ww / 2, wy + wh * 0.3, ww * 0.2, 0, Math.PI * 2);
          e.fill();
        }
        if (interior === 2) {
          e.fillStyle = "rgba(30,14,4,0.5)";
          e.fillRect(wx + ww * 0.62, wy + wh * 0.5, ww * 0.3, wh * 0.5);
        }
        curtainPanels(e, wx, wy, ww, wh, fabric, interior, true);
        e.fillStyle = "#000";
        e.fillRect(wx + ww / 2 - 1.5, wy, 3, wh);
        e.fillRect(wx, wy + wh * 0.38, ww, 2.5);
        if (r() < 0.25) candleBridge(e, wx, wy, ww, wh);
      }
    }
  const mkTex = (c: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    freeAfterUpload(t);
    return t;
  };
  return { boards: mkTex(cb), logs: mkTex(cl), emissive: mkTex(ce), lit, rects };
}

function addWalls(b: Builder, pts: Pt[], y0: number, y1: number, ground: number, color: THREE.Color): void {
  const vs = 1 / (CELL_M * ATLAS);
  for (const { ax, az, bx, bz, len, u0 } of LK.wallRuns(pts)) {
    const u1 = u0 + len * vs;
    const v0 = (y0 - ground) * vs,
      v1 = (y1 - ground) * vs;
    b.quad([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], color, [
      [u0, v0],
      [u1, v0],
      [u1, v1],
      [u0, v1],
    ]);
  }
}

function protos() {
  const c = (h: string) => new THREE.Color(h);
  return {
    chimney: new Proto([
      { geo: box(0.7, 1, 0.7, 0, 0.5, 0), color: c("#5a4a42") },
      { geo: box(0.84, 0.14, 0.84, 0, 1.0, 0), color: c("#3b3330") },
      ...snowPillow(0.76, 0.76, 0.16, 0, 1.07, 0),
    ]),
    door: (leaf: THREE.Color) =>
      new Proto([
        { geo: box(1.25, 2.25, 0.1, 0, 1.12, 0.04), color: c("#e8e2d6") },
        { geo: box(1.0, 2.05, 0.12, 0, 1.03, 0.06), color: leaf },
        { geo: box(0.05, 0.05, 0.12, 0.38, 1.0, 0.14), color: c("#c8b070") },
      ]),
    signPosts: new Proto([-0.6, 0.6].map((x) => ({ geo: cyl(0.06, 0.06, POST_SIGN_UP_M, 6, x, POST_SIGN_UP_M / 2, 0), color: c("#3a2a1e") }))),
    porch: new Proto([
      { geo: box(2.4, 0.8, 1.72, 0, -0.25, 0.84), color: c("#4a3626") },
      ...snowPillow(2.42, 1.72, 0.18, 0, 0.15, 0.85),
      { geo: box(2.0, 0.6, 0.4, 0, -0.26, 1.9), color: c("#4a3626") },
    ]),
    canopy: new Proto([
      { geo: box(2.8, 0.14, 1.8, 0, 2.75, 0.9), color: c("#3a2a1e") },
      ...snowPillow(2.9, 1.9, 0.4, 0, 2.82, 0.92),
      { geo: cyl(0.07, 0.07, 2.75, 6, -1.25, 1.37, 1.65), color: c("#3a2a1e") },
      { geo: cyl(0.07, 0.07, 2.75, 6, 1.25, 1.37, 1.65), color: c("#3a2a1e") },
    ]),
    balcony: (rail: THREE.Color) =>
      new Proto([
        { geo: box(2.5, 0.14, 1.3, 0, 0, 0.65), color: c("#8a8580") },
        ...snowPillow(2.4, 1.2, 0.16, 0, 0.07, 0.62),
        { geo: box(2.5, 0.12, 0.04, 0, 0.5, 1.28), color: rail },
        ...[-1.24, 1.24].map((x) => ({ geo: box(0.06, 1.0, 1.3, x, 0.5, 0.66), color: rail })),
        { geo: box(2.56, 0.1, 0.12, 0, 1.0, 1.28), color: SNOW },
      ]),
    icicle: new Proto([{ geo: new THREE.ConeGeometry(0.045, 1, 3, 1, true).rotateX(Math.PI).translate(0, -0.5, 0), color: ICE }]),
    lampBox: new Proto([{ geo: box(0.2, 0.26, 0.12, 0, 0, 0.06), color: c("#ffd9a0") }]),
    glassDoor: new Proto([{ geo: box(1.6, 2.0, 0.06, 0, 1.05, 0.16), color: c("#ffc884") }]),
  };
}

const SIGN_COLORS: Record<VenueKind, string> = {
  bar: "#ff4fa3",
  club: "#b46bff",
  restaurant: "#ffcf5a",
  cafe: "#ffa24a",
  hotel: "#e8f1ff",
  shop: "#5ad1ff",
  rental: "#5aff8c",
  sauna: "#ff7a3a",
};

interface DetailChunk {
  mesh: THREE.Object3D;
  cx: number;
  cz: number;
  range: number;
  fine?: boolean;
}

const TRIM_CHUNK = 120;
const CHIMNEY_SUNK_M = 0.4;
/** Up to the lower edge of a sign. */
const SIGN_UP_M = 3.55;
/** A sign that would run into balconies stands on the front edge of the porch roof. */
const PORCH_SIGN_UP_M = 3.3,
  PORCH_SIGN_OUT_M = 1.5;
const HANG_UNDER_BOARD_M = 3.05;
/** With no board over the door the hanging sign can clear the snow on the porch. */
const HANG_OWN_M = 4;
/** A venue the map puts out in the open, with no house, has its sign on two posts. */
const POST_SIGN_UP_M = 1.55;
const CANOPY_FROM_M = 2.68;
const CANOPY_TO_M = 3.2;
/** How far below the top of the wall a roof edge can hang, and how far out it reaches past a sign on the wall. */
const EAVE_M = 0.5,
  EAVE_OUT_M = 0.9;

const CARRIAGEWAYS: ReadonlySet<string> = new Set(["main", "street", "service"]);
const LAMP_MOVES_M = [0, 4, -4, 8, -8, 12, -12, 16, -16];
const LAMP_APART_M = 8;
const PORCH_SIZES = [1, 0.85, 0.7, 0.55];
const DOOR_ROOM_M = [0.5, 1];
const EAVE_STEP_M = 0.4;
/** From a balcony's middle past its side, and past the eave of a house that stands against the end of the wall. */
const BALCONY_SIDE_M = 1.95;
const DOOR_IN_M = 1.5;

/** How much of a porch fits before a door that has another wall beside it or in front. */
function porchRoom(q: WorldQueries, x: number, z: number, nx: number, nz: number, half: number, deep: number): { across: number; out: number } | null {
  const free = (s: number, d: number) => !q.nearBuilding(x - nz * s + nx * d, z + nx * s + nz * d, 0);
  const fits = (across: number, out: number) =>
    [0.35, 0.7, 1].every(
      (k) => free(-half * across, Math.max(0.2, deep * out * k)) && free(half * across, Math.max(0.2, deep * out * k)) && free(0, deep * out * k),
    );
  for (const out of PORCH_SIZES) for (const across of PORCH_SIZES) if (fits(across, out)) return { across, out };
  return null;
}

/** A low roof reaches out over the door where the porch roof would be. */
function underOwnEave(eaves: readonly number[][], x: number, z: number, nx: number, nz: number, half: number, deep: number, y: number): boolean {
  return eaves.some(([ax, ay, az, bx, by, bz]) => {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / EAVE_STEP_M));
    for (let i = 0; i <= n; i++) {
      const dx = ax + ((bx - ax) * i) / n - x,
        dz = az + ((bz - az) * i) / n - z;
      const out = dx * nx + dz * nz;
      if (out > 0 && out < deep && Math.abs(dz * nx - dx * nz) < half && ay + ((by - ay) * i) / n < y) return true;
    }
    return false;
  });
}

/** A wall to put the door in when the one nearest the road has another house right before it. */
function doorOffWall(bd: BuildingData, q: WorldQueries): [number, number] | null {
  const pts = signedArea(bd.points) > 0 ? bd.points.slice().reverse() : bd.points;
  const walls = pts.map(([ax, az], i) => {
    const [bx, bz] = pts[(i + 1) % pts.length];
    const len = Math.hypot(bx - ax, bz - az);
    const nx = -(bz - az) / len,
      nz = (bx - ax) / len;
    const mx = (ax + bx) / 2,
      mz = (az + bz) / 2;
    const walled = DOOR_ROOM_M.some((d) => q.nearBuilding(mx + nx * d, mz + nz * d, 0));
    return { i, len, walled, edge: q.nearestRoad(mx + nx * 3, mz + nz * 3)?.edge ?? 20 };
  });
  const dealt = pickDoorEdge(pts, undefined, q, () => 0.5).best;
  if (dealt < 0 || !walls[dealt].walled) return null;
  const best = walls.filter((w) => !w.walled && w.len > 4).sort((a, b) => a.edge - b.edge)[0];
  return best ? [best.i, Math.max(best.len / 2, best.len - DOOR_IN_M)] : null;
}

function lampSpot(
  q: WorldQueries,
  keep: KeepClear,
  lamps: readonly number[],
  self: number,
  x: number,
  z: number,
  dx: number,
  dz: number,
  off: number,
): { x: number; z: number; side: 1 | -1 } {
  const offRoad = (lx: number, lz: number) => (q.nearestRoad(lx, lz, -1, CARRIAGEWAYS)?.edge ?? 1) >= 0.3;
  const alone = (lx: number, lz: number) => {
    for (let i = 0; i < lamps.length; i += 2) if (i !== self && Math.hypot(lamps[i] - lx, lamps[i + 1] - lz) < LAMP_APART_M) return false;
    return true;
  };
  const dealt = { x: x - dz * off, z: z + dx * off, side: 1 as const };
  if (offRoad(dealt.x, dealt.z)) return dealt;
  for (const along of LAMP_MOVES_M)
    for (const out of [off, off + 2.5])
      for (const side of [1, -1] as const) {
        const lx = x + dx * along - dz * out * side,
          lz = z + dz * along + dx * out * side;
        if (offRoad(lx, lz) && !q.nearBuilding(lx, lz, 1.5) && !keep.hit(lx, lz, 0.3) && alone(lx, lz)) return { x: lx, z: lz, side };
      }
  return dealt;
}

interface EdgeFrame {
  ax: number;
  az: number;
  ux: number;
  uz: number;
  nx: number;
  nz: number;
  len: number;
}

function edgeBalconies(
  bd: BuildingData,
  i: number,
  e: EdgeFrame,
  ground: number,
  top: number,
  color: THREE.Color,
  coreAll: boolean,
  doorEdge: number,
  doorS: number,
  D: MeshBuilder,
  P: ReturnType<typeof protos>,
  m: THREE.Matrix4,
  r: () => number,
  groundAt: (x: number, z: number) => number,
  q: WorldQueries,
  solid: boolean,
  balconies: number[],
): void {
  const lm = bd.landmark;
  const { ax, az, ux, uz, nx, nz, len } = e;
  const yaw = Math.atan2(nx, nz);
  let rail = r() < 0.5 ? color.clone().multiplyScalar(0.7) : new THREE.Color("#e2ded6");
  if (lm === "levintori") rail = LK.LOOK.glassRail;
  else if (coreAll || lm === "hulluporo") rail = lm === "hulluporo" ? new THREE.Color("#9a2a22") : LK.LOOK.white;
  const bp = P.balcony(rail);
  for (let k = 0; (k + 1) * CELL_M <= len; k++) {
    if ((k + i) % 2 || (i === doorEdge && Math.abs((k + 0.5) * CELL_M - doorS) < 3)) continue;
    const s = (k + 0.5) * CELL_M;
    const walled = [-1.3, 0, 1.3].some((o) => q.nearBuilding(ax + ux * (s + o) + nx * 1.3, az + uz * (s + o) + nz * 1.3, 0));
    const besideHouse = [-BALCONY_SIDE_M, BALCONY_SIDE_M].some((o) => {
      const at = s + o;
      return (at < 0 || at > len) && q.nearBuilding(ax + ux * at - nx * 0.3, az + uz * at - nz * 0.3, 0);
    });
    for (let lv = 1; lv < bd.levels && ground + lv * CELL_M < top - 1; lv++) {
      if (r() < 0.12 || walled || besideHouse) continue;
      D.add(bp, place(ax + ux * s, ground + lv * CELL_M + 0.05, az + uz * s, yaw, 1, 1, 1, m));
      if (!solid) continue;
      LK.balconyEave(q, m);
      if (lv === 1) {
        solidToWalkers(bp, m, groundAt);
        balconies.push(ax + ux * s + nx * 0.65, az + uz * s + nz * 0.65);
      }
    }
  }
}

function edgeGlow(e: EdgeFrame, u0: number, lit: boolean[], glow: GlowMap): void {
  const { ax, az, ux, uz, nx, nz, len } = e;
  for (let k = 0; (k + 1) * CELL_M <= len; k++) {
    const cxIdx = (((u0 + k) % ATLAS) + ATLAS) % ATLAS;
    if (!lit[cxIdx]) continue;
    const s = (k + 0.5) * CELL_M;
    glow.add(ax + ux * s + nx * 1.8, az + uz * s + nz * 1.8, 3.2, 0.3);
    glow.village?.add(ax + ux * s, az + uz * s, nx, nz, 6, 2.5, 0.64);
  }
}

function roofOverhang(bd: BuildingData, deep: boolean, shed: boolean, isLog: boolean): number {
  const lm = bd.landmark;
  if (deep) return lm === "chapel" ? 1.2 : 1.35;
  if (shed) return 0.3;
  if (isLog) return 0.85;
  if (bd.kind === "house") return 0.7;
  if (bd.kind === "industrial") return 0.4;
  if (bd.kind === "commercial") return 0.5;
  return 0.6;
}

function roofMaxRise(bd: BuildingData, deep: boolean, isLog: boolean): number {
  const lm = bd.landmark;
  if (deep && (lm === "chapel" || lm === "oldpals" || lm === "iihku")) return 8;
  if (isLog) return 6;
  if (bd.kind === "hotel") return 6;
  if (bd.kind === "apartments") return 5.2;
  if (bd.kind === "commercial") return 4.5;
  return 5.5;
}

function trimColorFor(bd: BuildingData, roofCol: THREE.Color, color: THREE.Color, isLog: boolean, trimPick: number, coreAll: boolean): THREE.Color {
  const lm = bd.landmark;
  const trimCol =
    lm === "glass" || lm === "station"
      ? roofCol.clone().multiplyScalar(0.9)
      : (bd.kind === "house" || bd.kind === "apartments") && trimPick < 0.45
        ? new THREE.Color("#e4dfd3")
        : isLog && trimPick < 0.3
          ? new THREE.Color("#ddd6c6")
          : color.clone().multiplyScalar(0.62);
  if (coreAll || lm === "oldpals") trimCol.copy(LK.LOOK.white);
  if (lm === "levintori") trimCol.copy(LK.LOOK.fascia);
  return trimCol;
}

function pickDoorEdge(pts: Pt[], venue: VenueData | undefined, q: WorldQueries, r: () => number): { best: number; bestT: number } {
  let best = -1,
    bestScore = Infinity,
    bestT = 0.5;
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i],
      [bx, bz] = pts[(i + 1) % pts.length];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 2.6) continue;
    const nx = -(bz - az) / len,
      nz = (bx - ax) / len;
    if (venue) {
      const t = Math.max(1.3 / len, Math.min(1 - 1.3 / len, ((venue.door[0] - ax) * (bx - ax) + (venue.door[1] - az) * (bz - az)) / (len * len)));
      const d = Math.hypot(ax + (bx - ax) * t - venue.door[0], az + (bz - az) * t - venue.door[1]);
      if (d < bestScore) {
        bestScore = d;
        best = i;
        bestT = t;
      }
    } else {
      const mx = (ax + bx) / 2 + nx * 3,
        mz = (az + bz) / 2 + nz * 3;
      const rd = q.nearestRoad(mx, mz);
      const s = (rd ? rd.edge : 20) - len * 0.05;
      if (s < bestScore) {
        bestScore = s;
        best = i;
        bestT = 0.3 + r() * 0.4;
      }
    }
  }
  return { best, bestT };
}

interface TrimCtx {
  fine: Chunked;
  rects: number[][];
  lit: boolean[];
  r: () => number;
}

export class Town {
  readonly group = new ParkingGroup();
  readonly wallMat: THREE.MeshLambertMaterial;
  readonly logMat: THREE.MeshLambertMaterial;
  readonly roofMat: THREE.MeshLambertMaterial;
  readonly detailMat: THREE.MeshLambertMaterial;
  readonly lampHeadMat: THREE.MeshBasicMaterial;
  private readonly lampHaloMat: THREE.PointsMaterial;
  private readonly lampMat: THREE.MeshBasicMaterial;
  private venueSigns: VenueSignMeshes | null = null;
  readonly venueSignsAt: PlacedSign[] = [];
  private signGlow: THREE.Points | null = null;
  lampCount = 0;
  readonly doors: DoorInfo[] = [];
  readonly snowFeet: SnowFoot[] = [];
  /** Venues whose building already carries its name over the door. */
  private readonly ownSigns = new Set<string>();
  private readonly porchSigns = new Set<string>();
  readonly venueFronts: VenueFront[] = [];
  readonly chimneys: number[] = [];
  readonly eaves: number[][] = [];
  lampMeshes: { poles: THREE.InstancedMesh; heads: THREE.InstancedMesh; halo: THREE.Points | null; yaw: number[] } | null = null;
  readonly lamps: number[] = [];
  /** Where the lamps stood before any was moved off a road; numbered things are placed around these, so their ids stay. */
  readonly dealtLamps: number[] = [];
  readonly balconies: number[] = [];
  private readonly offWall: [number, DoorInfo][] = [];

  /** Called once the yards are dealt: a door that faced a wall is in the list where it was dealt until then, so that no id in the yards moves. */
  settleDoors(): readonly DoorInfo[] {
    for (const [i, door] of this.offWall) this.doors[i] = door;
    return this.offWall.map(([, door]) => door);
  }
  readonly roofInfo = new Map<string, RoofInfo>();
  readonly windows = new Map<string, number[]>();
  private details: DetailChunk[] = [];
  private signs: THREE.Object3D[] = [];
  private coreStreets: LK.CoreStreets | null = null;
  private cur: LK.LookStyle | null = null;
  private lastDoor: [number, number] | null = null;
  private hanging: LK.SignItem[] = [];
  private lightsRef: LightSource[] = [];
  private hotel: string | null = null;

  constructor(hf: Heightfield, f: WorldFeatures, q: WorldQueries, glow: GlowMap, lights: LightSource[], glowU: GlowUniforms) {
    this.group.name = "town";
    const walls = new Builder();
    const logs = new Builder();
    const roofs = new Builder();
    const det = new Chunked(300, hf.half, false, false, true);
    const glo = new Chunked(600, hf.half, false, false, true);
    const r = rng(42);
    const col = new THREE.Color();
    const P = protos();
    const tex = windowTextures();
    // separate rng so the facade trim never shifts the main sequence (door placement etc.)
    const trim: TrimCtx = { fine: new Chunked(TRIM_CHUNK, hf.half), rects: tex.rects, lit: tex.lit, r: rng(4242) };
    const venueByBuilding = new Map<string, VenueData>();
    for (const v of f.venues) {
      let best: BuildingData | null = null,
        bd = 30;
      for (const b of f.buildings) {
        const d = distToOutline(v.door[0], v.door[1], b.points);
        if (d < bd) {
          bd = d;
          best = b;
        }
      }
      if (best && !venueByBuilding.has(best.id)) venueByBuilding.set(best.id, v);
    }

    this.coreStreets = new LK.CoreStreets(f.roads);
    this.lightsRef = lights;
    this.hotel = hotelBuilding(f.buildings, f.venues);
    for (const bd of f.buildings) {
      const doorTo = venueByBuilding.has(bd.id) || bd.landmark ? null : doorOffWall(bd, q);
      if ((bd.was || doorTo) && !tuikkuSink(bd.id, hf.half)) {
        this.addRebuilt(bd, hf, q, walls, logs, roofs, det, glo, glow, col, r, P, tex.lit, trim, venueByBuilding.get(bd.id), doorTo);
        continue;
      }
      const tk = tuikkuSink(bd.id, hf.half),
        n0 = this.chimneys.length,
        f0 = this.venueFronts.length;
      this.addBuilding(
        bd,
        hf,
        q,
        tk?.walls ?? ((bd.logs ?? bd.kind === "cabin") ? logs : walls),
        tk?.roofs ?? roofs,
        tk?.det ?? det,
        tk?.glo ?? glo,
        glow,
        col,
        r,
        P,
        tex.lit,
        tk ? { ...trim, fine: tk.fine } : trim,
        venueByBuilding.get(bd.id),
      );
      if (tk) {
        this.chimneys.length = n0;
        const inside = venueByBuilding.get(bd.id);
        if (inside) this.ownSigns.add(inside.id);
        this.venueFronts.length = f0;
      }
    }

    this.wallMat = new THREE.MeshLambertMaterial({
      vertexColors: true,
      map: tex.boards,
      emissiveMap: tex.emissive,
      emissive: new THREE.Color(1, 1, 1),
      emissiveIntensity: 1.5,
    });
    this.logMat = this.wallMat.clone();
    this.logMat.map = tex.logs;
    applyGlow(this.wallMat, glowU, hf.half, { groundAttr: true, fade: 8, scale: 1.4 });
    applyGlow(this.logMat, glowU, hf.half, { groundAttr: true, fade: 8, scale: 1.4 });
    this.roofMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    applyGlow(this.roofMat, glowU, hf.half, { scale: 0.5 });
    const wallMesh = drawInCells(new THREE.Mesh(walls.geometry(), this.wallMat));
    const logMesh = drawInCells(new THREE.Mesh(logs.geometry(), this.logMat));
    const roofMesh = drawInCells(new THREE.Mesh(roofs.geometry(), this.roofMat));
    wallMesh.name = "buildings";
    logMesh.name = "log-cabins";
    roofMesh.name = "roofs";
    this.group.add(wallMesh, logMesh, roofMesh);

    this.detailMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    applyGlow(this.detailMat, glowU, hf.half, { scale: 1.2 });
    const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    const m4 = new THREE.Matrix4();
    for (const v of f.venues)
      if (!this.doors.some((d) => d.venue?.id === v.id)) {
        det.at(v.door[0], v.door[1]).add(P.signPosts, place(v.door[0], hf.heightAt(v.door[0], v.door[1]), v.door[1], 0, 1, 1, 1, m4));
        solidToWalkers(P.signPosts, m4, (x, z) => hf.heightAt(x, z));
      }
    this.lampMat = glowMat;
    const signs = this.venueSignsAt;
    signs.push(...this.placeVenueSigns(f.venues, hf, q));
    for (const it of signs) {
      const { solid, lit } = signFixings(it.spec.make, it.w, it.h, it.hold);
      place(it.x, it.y, it.z, it.yaw, 1, 1, 1, m4);
      det.at(it.x, it.z).add(new Proto(solid), m4);
      if (lit.length) glo.at(it.x, it.z).add(new Proto(lit), m4);
    }
    for (const k of det.map.keys()) {
      const [cx, cz] = det.centre(k);
      const m = deferredMeshes.mesh(det, k, this.detailMat, 1500, FAR_PROPS);
      m.name = "building-details";
      this.group.add(m);
      this.details.push({ mesh: m, cx, cz, range: 1500 });
    }
    for (const [k, b] of trim.fine.map) {
      const [cx, cz] = trim.fine.centre(k);
      const m = drawInCells(new THREE.Mesh(b.geometry(), this.detailMat));
      m.name = "building-trim";
      m.userData.noShadow = true;
      this.group.add(m);
      this.details.push({ mesh: m, cx, cz, range: BUILDING_ART.trimRangeM, fine: true });
    }
    for (const k of glo.map.keys()) {
      const [cx, cz] = glo.centre(k);
      const m = deferredMeshes.mesh(glo, k, glowMat, 1500);
      m.name = "building-lamps";
      this.group.add(m);
      this.details.push({ mesh: m, cx, cz, range: 1500 });
    }

    const lampPos: number[] = [];
    const lampDir: number[] = [];
    const lampRoad: number[] = [];
    for (const road of f.roads) {
      if (road.kind !== "main" && road.kind !== "street") continue;
      walkPolyline(road.points, 32, 8 + r() * 10, (x, z, dx, dz) => {
        const side = road.width / 2 + 1.2;
        const lx = x - dz * side,
          lz = z + dx * side;
        if (q.nearBuilding(lx, lz, 1.5)) return;
        this.dealtLamps.push(lx, lz);
        this.lamps.push(lx, lz);
        lampRoad.push(x, z, dx, dz, side);
      });
    }
    const keep = new KeepClear();
    keep.doors(this.doors, f.venues);
    for (let i = 0; i < this.lamps.length / 2; i++) {
      const [x, z, dx, dz, off] = lampRoad.slice(i * 5, i * 5 + 5);
      const at = lampSpot(q, keep, this.lamps, i * 2, x, z, dx, dz, off);
      this.lamps[i * 2] = at.x;
      this.lamps[i * 2 + 1] = at.z;
      lampPos.push(at.x, hf.heightAt(at.x, at.z), at.z);
      lampDir.push(dz * at.side, -dx * at.side);
    }
    const n = lampPos.length / 3;
    this.lampCount = n;
    const poleGeo = new THREE.CylinderGeometry(0.06, 0.1, 6.2, 6, 1, true).translate(0, 3.1, 0);
    const armGeo = new THREE.CylinderGeometry(0.035, 0.035, 1.0, 4, 1, true).rotateX(Math.PI / 2 - 0.25).translate(0, 6.25, 0.45);
    const poleMerged = mergeSimple([poleGeo, armGeo]);
    const headGeo = new THREE.BoxGeometry(0.32, 0.08, 0.62).translate(0, 6.33, 0.95);
    const poles = new THREE.InstancedMesh(poleMerged, new THREE.MeshLambertMaterial({ color: "#3b4048" }), n);
    this.lampHeadMat = new THREE.MeshBasicMaterial({ color: LAMP_ON, toneMapped: false });
    const heads = new THREE.InstancedMesh(headGeo, this.lampHeadMat, n);
    const m = new THREE.Matrix4();
    const halo: number[] = [];
    const lampYaw: number[] = [];
    const warm = new THREE.Color("#ffc27a");
    for (let i = 0; i < n; i++) {
      const x = lampPos[i * 3],
        y = lampPos[i * 3 + 1],
        z = lampPos[i * 3 + 2];
      const yaw = Math.atan2(lampDir[i * 2], lampDir[i * 2 + 1]);
      lampYaw.push(yaw);
      m.makeRotationY(yaw).setPosition(x, y, z);
      poles.setMatrixAt(i, m);
      heads.setMatrixAt(i, m);
      const hx = x + lampDir[i * 2] * 0.95,
        hz = z + lampDir[i * 2 + 1] * 0.95;
      halo.push(hx, y + 6.2, hz);
      glow.add(hx, hz, 14, 0.78);
      glow.village?.add(x, z, lampDir[i * 2], lampDir[i * 2 + 1], 17, 7.5, 0.73, true);
      lights.push({ x: hx, y: y + 5.8, z: hz, color: warm, intensity: 70, distance: 22, highNightScale: glow.village?.contains(hx, hz) ? 0.72 : 1 });
    }
    poles.computeBoundingSphere();
    heads.computeBoundingSphere();
    const lampHalo = haloPoints(halo, "#ffcf8a", 3.4);
    this.lampHaloMat = lampHalo.material as THREE.PointsMaterial;
    this.group.add(poles, heads, lampHalo);
    this.lampMeshes = { poles, heads, halo: lampHalo, yaw: lampYaw };

    const signHalo: number[] = [];
    const warmth = artValue("signLightWarmth", 0.5);
    for (const v of f.venues) {
      const { gx, gy, gz, dx, dz } = this.venueFront(v, hf);
      const c = new THREE.Color(SIGN_COLORS[v.kind] ?? "#ffffff").lerp(warm, warmth);
      lights.push({
        x: gx + dx * 1.5,
        y: gy + 3,
        z: gz + dz * 1.5,
        color: c,
        intensity: 90,
        distance: 18,
        highNightScale: glow.village?.contains(gx, gz) ? 0.66 : 1,
      });
      glow.add(gx + dx * 2, gz + dz * 2, 9, 0.8);
      glow.village?.add(gx, gz, dx, dz, 8, 3.7, 0.55);
      signHalo.push(gx + dx * 0.6, gy + 3.0, gz + dz * 0.6);
    }
    if (signs.length) {
      this.venueSigns = venueSignMesh(signs, artModel("signPaint")?.() ?? SIGN_PAINT);
      this.group.add(...this.venueSigns.meshes);
    }
    const signGlow = haloPoints(signHalo, "#ffb070", 5);
    artMaterial("signHalo", signGlow.material as THREE.PointsMaterial);
    this.group.add(signGlow);
    this.signGlow = signGlow;
    for (let i = 0; i < this.hanging.length; i += 12) {
      const sm = LK.canvasSigns(this.hanging.slice(i, i + 12), 128);
      this.group.add(sm);
      this.signs.push(sm);
    }
  }

  private venueFront(v: VenueData, hf: Heightfield) {
    const front = this.doors.find((d) => d.venue?.id === v.id);
    let dx = front?.nx ?? v.door[0] - v.x,
      dz = front?.nz ?? v.door[1] - v.z;
    const dl = Math.hypot(dx, dz) || 1;
    dx /= dl;
    dz /= dl;
    return {
      house: !!front,
      gx: front?.x ?? v.door[0] + dx * 0.4,
      gy: front?.y ?? hf.heightAt(v.door[0], v.door[1]),
      gz: front?.z ?? v.door[1] + dz * 0.4,
      dx,
      dz,
    };
  }

  private placeVenueSigns(venues: VenueData[], hf: Heightfield, q: WorldQueries): PlacedSign[] {
    return venues
      .filter((v) => !this.ownSigns.has(v.id))
      .map((venue) => {
        const { house, gx, gy, gz, dx, dz } = this.venueFront(venue, hf);
        const spec = signSpec(venue, VENUE_SIGNS);
        const on = !house ? "posts" : this.porchSigns.has(venue.id) ? "porch" : "wall";
        const y = gy + { posts: POST_SIGN_UP_M, porch: PORCH_SIGN_UP_M, wall: SIGN_UP_M }[on];
        const eave = this.venueFronts.find((d) => d.venue.id === venue.id)?.top ?? Infinity;
        const out = on === "porch" ? PORCH_SIGN_OUT_M : y + signLayout(spec).h > eave - EAVE_M ? EAVE_OUT_M : 0;
        return placeSign(
          { venue, spec, x: gx, y, z: gz, yaw: Math.atan2(dx, dz), out, on },
          (x, z) => !q.nearBuilding(x, z, 0.15),
          (x, z) => q.nearBuilding(x, z, 0),
        );
      });
  }

  private addRebuilt(
    bd: BuildingData,
    hf: Heightfield,
    q: WorldQueries,
    walls: Builder,
    logs: Builder,
    roofs: Builder,
    det: Chunked,
    glo: Chunked,
    glow: GlowMap,
    col: THREE.Color,
    r: () => number,
    P: ReturnType<typeof protos>,
    lit: boolean[],
    trim: TrimCtx,
    venue: VenueData | undefined,
    doorTo: [number, number] | null,
  ): void {
    const old = { ...bd, ...bd.was, landmark: bd.was?.landmark ?? undefined, was: undefined } as BuildingData;
    // never built: deferred chunk builders only record what the old building would have added
    const sink = {
      walls: new Builder(),
      roofs: new Builder(),
      det: new Chunked(300, hf.half, false, false, true),
      glo: new Chunked(600, hf.half, false, false, true),
      fine: new Chunked(TRIM_CHUNK, hf.half, false, false, true),
    };
    const n0 = this.chimneys.length,
      f0 = this.venueFronts.length,
      e0 = this.eaves.length,
      h0 = this.hanging.length,
      l0 = this.lightsRef.length;
    this.lastDoor = null;
    this.sinking = true;
    this.addBuilding(old, hf, q, sink.walls, sink.roofs, sink.det, sink.glo, glow, col, r, P, lit, { ...trim, fine: sink.fine }, venue, undefined, false);
    this.sinking = false;
    const door = doorTo ?? this.lastDoor;
    this.chimneys.length = n0;
    this.venueFronts.length = f0;
    this.eaves.length = e0;
    this.hanging.length = h0;
    this.lightsRef.length = l0;
    const d1 = this.doors.length;
    const own = LK.lookRng(bd.id, 2);
    this.addBuilding(
      bd,
      hf,
      q,
      (bd.logs ?? bd.kind === "cabin") ? logs : walls,
      roofs,
      det,
      glo,
      glow,
      col,
      own,
      P,
      lit,
      { ...trim, r: LK.lookRng(bd.id, 3) },
      venue,
      door ?? undefined,
      true,
    );
    if (doorTo) this.offWall.push([d1 - 1, this.doors[d1]]);
    this.doors.length = d1;
  }
  private sinking = false;

  private addBuilding(...args: Parameters<Town["buildOne"]>): void {
    const bend = artModel("bendBuilding");
    if (!bend || args[0].points.length < 3) {
      this.buildOne(...args);
      return this.addOverhangs(args[0], args[2]);
    }
    const [bd, hf, q, walls, roofs, det, glo] = args;
    const fine = args[12].fine;
    const { low, high } = footprintRange(bd.points, hf);
    const ground = Math.min(high, low + 2.5) + FLOOR_RAISE;
    const w = bend(bd.points, ground, ground + Math.max(2.4, bd.height || bd.levels * 3 || 3), bd.id === this.hotel || picked(bd.id));
    const flat = [walls, roofs].map((b) => [b, b.pos.length] as const);
    const chunks = [det, glo, fine].map((c) => c.at(w.x, w.z)).map((b) => [b, b.mark()] as const);
    const signs = this.signs.length,
      hanging = this.hanging.length,
      eaves = this.eaves.length,
      smoke = this.chimneys.length;
    this.buildOne(...args);
    let peak = ground;
    for (let i = flat[1]![1] + 1; i < roofs.pos.length; i += 3) peak = Math.max(peak, roofs.pos[i]!);
    for (const [b, from] of flat) {
      w.split(b, from / 3, peak);
      for (let i = from; i < b.pos.length; i += 3) w.move(b.pos, i);
    }
    for (const [b, m] of chunks) b.bend(m, w.move);
    if (w.feet !== undefined && !this.sinking)
      drawRoofLower(
        buildingClimb(bd, (x, z) => hf.heightAt(x, z)),
        w.feet,
      );
    const roof = this.roofInfo.get(bd.id);
    if (roof)
      roof.bend = (pos, i) => {
        pos[i + 1]! += roof.deeper ?? 0;
        w.move(pos, i);
      };
    for (const e of this.eaves.splice(eaves)) this.eaves.push(...bendEave(e, w));
    const pot = roof?.chimneys[0];
    if (pot && this.chimneys.length > smoke) {
      const foot = [pot[0]!, pot[1]! - CHIMNEY_SUNK_M, pot[2]!];
      const was = foot[1]!;
      w.move(foot, 0);
      this.chimneys[smoke + 1]! += foot[1]! - was;
    }
    for (const o of this.signs.slice(signs)) this.bendSign(o.position, w, o.userData.foot);
    for (const o of this.hanging.slice(hanging)) this.bendSign(o, w);
    this.addOverhangs(bd, q, w);
  }

  private addOverhangs(bd: BuildingData, q: WorldQueries, bend?: ArtBend): void {
    const roof = this.sinking ? undefined : this.roofInfo.get(bd.id);
    if (!roof) return;
    for (const o of bend?.overhangs ?? roof.overhangs) {
      const edge = o.edge.slice();
      if (!bend?.overhangs) {
        bend?.move(edge, 0);
        bend?.move(edge, 3);
      }
      q.overhangs.add({ ...o, edge }, o.icicles ? (roof.icicle ?? 0) : 0);
    }
    roof.overhangs.length = 0;
  }

  private bendSign(at: { x: number; y: number; z: number }, w: ArtBend, foot = at.y): void {
    const p = [at.x, foot, at.z];
    w.move(p, 0);
    at.x = p[0]!;
    at.y += p[1]! - foot;
    at.z = p[2]!;
  }

  private buildOne(
    bd: BuildingData,
    hf: Heightfield,
    q: WorldQueries,
    walls: Builder,
    roofs: Builder,
    det: Chunked,
    glo: Chunked,
    glow: GlowMap,
    col: THREE.Color,
    r: () => number,
    P: ReturnType<typeof protos>,
    lit: boolean[],
    trim: TrimCtx,
    venue?: VenueData,
    forceDoor?: [number, number],
    rebuilt = false,
  ): void {
    let pts = bd.points;
    if (pts.length < 3) return;
    if (signedArea(pts) > 0) pts = pts.slice().reverse();
    const { low, high } = footprintRange(pts, hf);
    const ground = Math.min(high, low + 2.5) + FLOOR_RAISE;
    walls.ground = roofs.ground = low;
    const area = Math.abs(signedArea(pts));
    const height = Math.max(2.4, bd.height || bd.levels * 3 || 3);
    const pal = PALETTE[bd.kind] ?? PALETTE.other;
    // style: pedestrian-core walls, Levin tori bands. Never draws from `r` (keeps the shared sequence).
    const lm = bd.landmark;
    const coreEdges = this.coreStreets && !lm && bd.kind !== "cabin" && bd.kind !== "industrial" ? this.coreStreets.edges(pts) : [];
    const coreAll = coreEdges.length > 0 || lm === "iihku";
    const style: LK.LookStyle = {
      core: new Set(lm === "iihku" ? pts.map((_, i) => i) : coreEdges),
      coreAll,
      levintori: lm === "levintori",
      r: LK.lookRng(bd.id, 1),
    };
    this.cur = style;
    col.set(bd.wallColor ?? pal[Math.floor(r() * pal.length)]);
    if (coreAll && !lm) col.copy(LK.coreColor(bd.id));
    else if (!lm) col.set(wallColorFor(bd.id, bd.kind, bd.logs ?? bd.kind === "cabin") ?? col);
    col.multiplyScalar(0.92 + r() * 0.16);
    const color = col.clone();
    const top = ground + height;
    const banded = coreAll || lm === "levintori" || lm === "oldpals";
    if (!banded) addWalls(walls, pts, low - 0.5, top, ground, color);

    const isLog = bd.logs ?? bd.kind === "cabin";
    const roofCol = new THREE.Color(bd.roofColor ?? ["#2b2d30", "#3a3d42", "#4a3328"][Math.floor(r() * 3)]);
    const variedRoof = lm ? undefined : roofColorFor(bd.id, bd.kind);
    if (variedRoof) roofCol.set(variedRoof);
    const shed = area < 25;
    const pitch = bd.pitch ?? (bd.kind === "industrial" ? 12 : bd.kind === "cabin" || bd.kind === "house" || area < 160 ? 36 : 20);
    const trimPick = r();
    const bareR = r();
    const trimCol = trimColorFor(bd, roofCol, color, isLog, trimPick, coreAll);
    const deep = rebuilt && (lm === "levintori" || lm === "oldpals" || lm === "iihku" || lm === "chapel");
    const info = buildRoof(roofs, walls, pts, top, {
      shape: bd.roof ?? "gabled",
      pitch,
      roof: roofCol,
      trim: trimCol,
      wall: color.clone().multiplyScalar(isLog ? 0.92 : 0.97),
      overhang: roofOverhang(bd, deep, shed, isLog),
      maxRise: roofMaxRise(bd, deep, isLog),
      bare: pitch >= 30 && bareR < 0.35 && !shed ? 0.45 + bareR * 2.2 : 0,
      terrace: !!bd.terrace,
      sideScore: (x, z, nx, nz) => {
        const rd = q.nearestRoad(x + nx * 3, z + nz * 3);
        return rd ? rd.edge : 20;
      },
    });
    const infos: RoofInfo[] = [info];
    info.deeper = deeperSnow(pitch);
    if (!this.sinking) this.roofInfo.set(bd.id, info);

    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    const D = det.at(cx, cz),
      G = glo.at(cx, cz);
    const m = new THREE.Matrix4();
    const centreDist = Math.hypot(cx - VILLAGE[0], cz - VILLAGE[1]);

    this.addRoofDecor(bd, infos, isLog, D, P, m, centreDist, r);

    let { best, bestT } = forceDoor ? { best: -1, bestT: 0.5 } : pickDoorEdge(pts, venue, q, r);
    if (forceDoor) best = forceDoor[0];
    const { doorS, doorEdge, doorY } = this.placeDoor(bd, pts, best, bestT, venue, forceDoor, hf, q, ground, top, D, G, glow, P, m, r, info.eaves);

    const glaze = new Map<number, [number, number]>();
    if (bd.landmark === "glass" || bd.landmark === "station") this.glaze(bd, pts, ground, top, doorEdge, !!venue, D, G, glow, roofCol, glaze);
    if (bd.landmark === "chapel" && info.ridge) this.chapel(info, color, roofCol, D, G, glow, m);

    if (banded) {
      const split = lm === "oldpals" ? ground + 3.0 : ground + 3.0;
      const toriAccent = lm === "levintori" && venue?.kind === "hotel";
      const black = new THREE.Color("#18181a");
      LK.bandedWalls(walls, pts, low - 0.5, top, ground, split, lm === "levintori" ? 2 * CELL_M : 0, (e, c, lowRow, len) => {
        if (lm === "levintori")
          return LK.toriBand(bd.id, color, e, c, lowRow, toriAccent && e === doorEdge && Math.abs((c + 0.5) * 2 * CELL_M - Math.min(doorS, len)) < 3.2);
        if (lm === "oldpals") return lowRow ? black : color;
        return lowRow ? LK.LOOK.render : color;
      });
    }
    const lc: LK.LookCtx = {
      bd,
      pts,
      ground,
      top,
      info,
      walls,
      roofs,
      D,
      G,
      glow,
      q,
      heightAt: (x, z) => hf.heightAt(x, z),
      doorEdge,
      doorS,
      doorY,
      venue,
      wall: color,
      roofC: roofCol,
      r: style.r,
      balcony: P.balcony,
      lights: this.lightsRef,
      balconies: this.balconies,
      core: style.core,
      addSign: (o) => {
        this.group.add(o);
        this.signs.push(o);
      },
    };
    this.applyLooks(lc, bd, style, venue, doorEdge, rebuilt, coreAll);

    this.addFacade(bd, pts, hf, ground, top, color, D, trim, doorEdge, doorS, doorY, !!venue, { info, walls, glaze });

    if (!this.sinking) this.snowFeet.push({ pts, doorEdge, doorS });
    this.addEdgeDetails(bd, pts, hf, q, ground, top, color, rebuilt, coreAll, doorEdge, doorS, D, glow, P, m, lit, r);
  }

  private addRoofDecor(
    bd: BuildingData,
    infos: RoofInfo[],
    isLog: boolean,
    D: MeshBuilder,
    P: ReturnType<typeof protos>,
    m: THREE.Matrix4,
    centreDist: number,
    r: () => number,
  ): void {
    for (const info of infos) {
      for (const ch of info.chimneys.slice(0, 1)) {
        if (bd.landmark === "chapel" || !(bd.kind === "cabin" || bd.kind === "house" || isLog || r() < 0.4)) continue;
        const [x, y, z, ty] = ch;
        D.add(P.chimney, place(x, y - CHIMNEY_SUNK_M, z, 0, 1, ty - y + CHIMNEY_SUNK_M, 1, m));
        this.chimneys.push(x, ty + 0.25, z);
      }
      let longest = 0;
      if (r() < 0.45)
        for (const e of info.eaves) {
          const len = Math.hypot(e[3] - e[0], e[5] - e[2]);
          for (let s = 0.3; s < len - 0.3; s += 0.35 + r() * 0.9) {
            const t = s / len;
            const L = 0.08 + r() * r() * 0.7;
            if (BUILDING_ART.trinkets) longest = Math.max(longest, L);
            if (BUILDING_ART.trinkets)
              D.add(P.icicle, place(e[0] + (e[3] - e[0]) * t, e[1] + (e[4] - e[1]) * t + 0.02, e[2] + (e[5] - e[2]) * t, 0, 1, L, 1, m));
          }
        }
      info.icicle = longest;
      if (centreDist < 420 && r() < 0.55) this.eaves.push(...info.eaves);
    }
  }

  private placeDoor(
    bd: BuildingData,
    pts: Pt[],
    best: number,
    bestT: number,
    venue: VenueData | undefined,
    forceDoor: [number, number] | undefined,
    hf: Heightfield,
    q: WorldQueries,
    ground: number,
    top: number,
    D: MeshBuilder,
    G: MeshBuilder,
    glow: GlowMap,
    P: ReturnType<typeof protos>,
    m: THREE.Matrix4,
    r: () => number,
    eaves: readonly number[][],
  ): { doorS: number; doorEdge: number; doorY: number } {
    let doorS = -1,
      doorEdge = -1,
      doorY = ground;
    if (best >= 0) {
      const [ax, az] = pts[best],
        [bx, bz] = pts[(best + 1) % pts.length];
      const len = Math.hypot(bx - ax, bz - az);
      let s = bestT * len;
      if (!venue && len > 4) s = Math.max(1.3, Math.min(len - 1.3, Math.round(s / CELL_M) * CELL_M));
      if (forceDoor) s = forceDoor[1];
      this.lastDoor = [best, s];
      doorS = s;
      doorEdge = best;
      const ux = (bx - ax) / len,
        uz = (bz - az) / len;
      const nx = -uz,
        nz = ux;
      const x = ax + ux * s,
        z = az + uz * s;
      const groundAt = (gx: number, gz: number): number => hf.heightAt(gx, gz);
      const y = groundAt(x + nx * 0.8, z + nz * 0.8);
      doorY = y;
      const yaw = Math.atan2(nx, nz);
      const leaf = new THREE.Color(["#3a2618", "#5a2a20", "#2f3a2c", "#4a3a2a", "#20262e"][Math.floor(r() * 5)]);
      let porch: DoorInfo["porch"];
      const canopy = (wide: number, deep: number, room: ReturnType<typeof porchRoom>): void => {
        if (!room) return;
        const sx = wide * room.across,
          sz = deep * room.out;
        if (underOwnEave(eaves, x, z, nx, nz, 1.45 * sx, 1.87 * sz, y + CANOPY_FROM_M)) return;
        porch = { half: 1.3 * sx, out: 1.72 * sz };
        D.add(P.canopy, place(x, y, z, yaw, sx, 1, sz, m));
        solidToWalkers(P.canopy, m, groundAt);
        q.addEave(x + nx * 0.93 * sz, z + nz * 0.93 * sz, yaw, 1.45 * sx, 0.95 * sz, y + CANOPY_FROM_M, y + CANOPY_TO_M);
      };
      if (venue) {
        D.add(P.door(new THREE.Color("#2a1e16")), place(x, y, z, yaw, 1.7, 1.1, 1, m));
        G.add(P.glassDoor, place(x, y, z, yaw, 1, 1, 1, m));
        canopy(1.25, 1.1, porchRoom(q, x, z, nx, nz, 1.75, 1.98));
        G.add(P.lampBox, place(x - ux * 1.2, y + 2.55, z - uz * 1.2, yaw, 1, 1, 1, m));
        G.add(P.lampBox, place(x + ux * 1.2, y + 2.55, z + uz * 1.2, yaw, 1, 1, 1, m));
        glow.add(x + nx * 2.5, z + nz * 2.5, 6, 0.35);
        glow.village?.add(x, z, nx, nz, 7.5, 3.2, 0.68);
      } else {
        D.add(P.door(leaf), place(x, y, z, yaw, 1, 1, 1, m));
        if (bd.kind === "cabin" || bd.kind === "house") {
          const room = porchRoom(q, x, z, nx, nz, 1.2, 2.1);
          if (room) {
            D.add(P.porch, place(x, y, z, yaw, room.across, 1, room.out, m));
            porch = { half: 1.2 * room.across, out: 2.1 * room.out };
          }
        } else if (bd.kind !== "industrial") canopy(0.9, 0.9, porchRoom(q, x, z, nx, nz, 1.26, 1.62));
        G.add(P.lampBox, place(x + ux * 0.85, y + 2.3, z + uz * 0.85, yaw, 1, 1, 1, m));
        glow.add(x + nx * 1.6, z + nz * 1.6, 4.5, 0.42);
      }
      this.doors.push({ x: x + nx * 0.4, z: z + nz * 0.4, y, nx, nz, kind: bd.kind, venue, porch });
      if (venue) this.venueFronts.push({ venue, pts, edge: best, doorS: s, base: y, top, kind: bd.kind });
    }
    return { doorS, doorEdge, doorY };
  }

  private applyLooks(
    lc: LK.LookCtx,
    bd: BuildingData,
    style: LK.LookStyle,
    venue: VenueData | undefined,
    doorEdge: number,
    rebuilt: boolean,
    coreAll: boolean,
  ): void {
    const lm = bd.landmark;
    if (this.sinking) {
    } else if (rebuilt) {
      if (lm === "zeropoint") LK.zeroPoint(lc);
      else if (lm === "chapel") LK.chapelTower(lc);
      else if (lm === "panorama") LK.panorama(lc);
      else if (lm === "oldpals") LK.oldPals(lc);
      else if (lm === "iihku") LK.iihku(lc);
      else if (lm === "levintori") LK.hotelBlade(lc);
      if (venue && (lm === "oldpals" || lm === "iihku")) this.ownSigns.add(venue.id);
      if (venue && lm === "levintori") this.porchSigns.add(venue.id);
    }
    if (lm === "myllyn") LK.myllyn(lc);
    if (coreAll && !lm && !this.sinking) {
      if (bd.kind !== "apartments" && bd.kind !== "hotel") for (const e of style.core) LK.coreBalconies(lc, e);
      if (venue && style.core.has(doorEdge) && LK.hashStr(bd.id, 11) % 100 < 40) LK.coreArcade(lc);
    }
    if (venue && (coreAll || lm === "oldpals") && lm !== "iihku" && !this.sinking) {
      const at = LK.hangingBracket(lc, this.ownSigns.has(venue.id) ? HANG_OWN_M : HANG_UNDER_BOARD_M);
      if (at) this.hanging.push(LK.hangingSignItem(venue.kind, LK.hashStr(bd.id, 5) % 2 === 0, at));
    }
  }

  private addEdgeDetails(
    bd: BuildingData,
    pts: Pt[],
    hf: Heightfield,
    q: WorldQueries,
    ground: number,
    top: number,
    color: THREE.Color,
    rebuilt: boolean,
    coreAll: boolean,
    doorEdge: number,
    doorS: number,
    D: MeshBuilder,
    glow: GlowMap,
    P: ReturnType<typeof protos>,
    m: THREE.Matrix4,
    lit: boolean[],
    r: () => number,
  ): void {
    const lm = bd.landmark;
    const vs = CELL_M;
    let along = 0;
    let longest = 0;
    for (let i = 0; i < pts.length; i++)
      longest = Math.max(longest, Math.hypot(pts[(i + 1) % pts.length][0] - pts[i][0], pts[(i + 1) % pts.length][1] - pts[i][1]));
    for (let i = 0; i < pts.length; i++) {
      const [ax, az] = pts[i],
        [bx, bz] = pts[(i + 1) % pts.length];
      const len = Math.hypot(bx - ax, bz - az);
      const u0 = Math.round(along / vs);
      along += len + CELL_M;
      if (len < 0.5) continue;
      const ux = (bx - ax) / len,
        uz = (bz - az) / len;
      const nx = -uz,
        nz = ux;
      const e: EdgeFrame = { ax, az, ux, uz, nx, nz, len };
      const balconyEdge =
        (bd.kind === "apartments" || bd.kind === "hotel" || (rebuilt && lm === "levintori")) && bd.levels >= 2 && len >= 7 && len >= longest * 0.6;
      if (balconyEdge)
        edgeBalconies(bd, i, e, ground, top, color, coreAll, doorEdge, doorS, D, P, m, r, (x, z) => hf.heightAt(x, z), q, !this.sinking, this.balconies);
      if (bd.kind !== "industrial") edgeGlow(e, u0, lit, glow);
    }
  }

  private addFacade(
    bd: BuildingData,
    pts: Pt[],
    hf: Heightfield,
    ground: number,
    top: number,
    color: THREE.Color,
    D: MeshBuilder,
    t: TrimCtx,
    doorEdge: number,
    doorS: number,
    doorY: number,
    venue: boolean,
    ex: { info: RoofInfo; walls: Builder; glaze: Map<number, [number, number]> },
  ): void {
    const r = t.r;
    const kind = bd.kind;
    const { trimC, sillC, plinthC, cornerCL, beltC, logSide, logGrain } = this.facadeColours(bd, color, r);
    const belt = (kind === "apartments" || kind === "hotel" || kind === "commercial") && bd.levels >= 2;

    const Fn = t.fine.at(pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length);
    const F = new WallFrame();
    const n = pts.length;
    const plinthTop = ground + 0.3;
    const logH = CELL_M / 14;
    let along = 0;
    for (let i = 0; i < n; i++) {
      const [ax, az] = pts[i],
        [bx, bz] = pts[(i + 1) % n];
      F.set(ax, az, bx, bz);
      const len = F.len;
      const u0 = Math.round(along / CELL_M);
      along += len + CELL_M;
      if (len < 0.5) continue;
      const [cx, cz] = pts[(i + 2) % n];
      const nl = Math.hypot(cx - bx, cz - bz) || 1;
      const convexEnd = ((cx - bx) * F.nx + (cz - bz) * F.nz) / nl < -0.3;
      const [px, pz] = pts[(i + n - 1) % n];
      const pl = Math.hypot(ax - px, az - pz) || 1;
      const convexStart = ((ax - px) / pl) * F.nx + ((az - pz) / pl) * F.nz > 0.3;
      const isDoor = i === doorEdge;
      const store = venue && isDoor;
      const doorW = venue ? 1.15 : 0.75;

      const ext0 = convexStart ? -0.09 : 0,
        ext1 = convexEnd ? len + 0.09 : len;
      const plinthSegs: [number, number][] = isDoor
        ? [
            [ext0, doorS - doorW],
            [doorS + doorW, ext1],
          ]
        : [[ext0, ext1]];
      const opening = store ? shopOpening({ pts, edge: i, doorS, base: doorY, top }) : null;
      for (const [s0, s1] of plinthSegs)
        if (s1 - s0 > 0.2)
          for (const [a, b, y0, y1] of baseAround(s0, s1, ground - 2.5 - FLOOR_RAISE - 0.4, plinthTop, opening))
            ledge(D, F, a, b, y0, y1, 0.09, plinthC, false);

      if (cornerCL && len > 1) {
        const w = kind === "house" ? 0.2 : 0.32,
          dep = kind === "house" ? 0.045 : 0.07;
        const yb = plinthTop,
          yt = top - 0.02;
        if (convexStart) board(D, F, -dep, w, yb, yt, dep, cornerCL);
        if (convexEnd) board(D, F, len - w, len + dep, yb, yt, dep, cornerCL);
      }

      if (BUILDING_ART.trinkets && (bd.logs ?? kind === "cabin") && len > 1.5) {
        const k0 = Math.ceil((plinthTop - ground) / logH),
          k1 = Math.floor((top - ground) / logH) - 1;
        for (let k = k0; k <= k1; k++) {
          const y = ground + (k + 0.5) * logH;
          if (convexStart && k % 2 === 0) logEnd(Fn, F, 0.1, -0.3, y, -0.02, logH * 0.56, logSide, logGrain);
          if (convexEnd && k % 2 === 1) logEnd(Fn, F, len - 0.1, len + 0.3, y, -0.02, logH * 0.56, logSide, logGrain);
        }
      }

      if (belt && len > 2) {
        for (let lv = 1; ground + lv * CELL_M < top - 1; lv++) {
          const y = ground + lv * CELL_M;
          const segs: [number, number][] =
            store && y - 0.16 < doorY + 2.8
              ? [
                  [0, doorS - 8.4],
                  [doorS + 8.4, len],
                ]
              : [[0, len]];
          for (const [a, b] of segs) {
            const s0 = Math.max(0, a),
              s1 = Math.min(len, b);
            if (b - a <= 0.5) continue;
            ledge(D, F, s0, s1, y - 0.16, y - 0.04, 0.08, beltC, true);
          }
        }
      }

      if (kind === "industrial") continue;
      this.facadeWindows(bd, hf, t, Fn, F, i, u0, len, ground, top, doorY, doorS, doorW, isDoor, store, trimC, sillC, ex.glaze);
    }
    if (kind !== "industrial" && bd.landmark !== "chapel") this.gableWindows(ex.info, ex.walls, Fn, t, trimC, sillC, bd.landmark === "station");
  }

  private facadeColours(bd: BuildingData, color: THREE.Color, r: () => number) {
    const kind = bd.kind;
    const pick = (opts: [number, string | THREE.Color][]): THREE.Color => {
      let x = r();
      for (const [w, c] of opts) {
        if ((x -= w) < 0) return typeof c === "string" ? new THREE.Color(c) : c.clone();
      }
      const c = opts[opts.length - 1][1];
      return typeof c === "string" ? new THREE.Color(c) : c.clone();
    };
    const dark = color.clone().multiplyScalar(0.72);
    const light = color.clone().lerp(WHITE_TRIM, 0.45);
    const trimC =
      kind === "cabin"
        ? pick([
            [0.55, "#e6e0d2"],
            [0.25, dark],
            [0.2, "#4d5e46"],
          ])
        : kind === "house"
          ? pick([
              [0.75, "#ebe6dc"],
              [0.25, dark],
            ])
          : kind === "apartments" || kind === "hotel"
            ? pick([
                [0.5, "#e2ded6"],
                [0.3, light],
                [0.2, dark],
              ])
            : pick([
                [0.6, "#5a5e65"],
                [0.4, "#dcd8d0"],
              ]);
    const sillC = trimC.clone().multiplyScalar(0.92);
    const plinthC = new THREE.Color(kind === "cabin" ? "#57534f" : "#8c8882").multiplyScalar(0.85 + r() * 0.25);
    const cornerC =
      kind === "house"
        ? trimC
        : kind === "apartments" || kind === "hotel" || kind === "commercial"
          ? r() < 0.5
            ? trimC
            : color.clone().multiplyScalar(0.78)
          : null;
    const beltC = r() < 0.5 ? trimC.clone().multiplyScalar(0.95) : color.clone().multiplyScalar(0.72);
    const st = this.cur;
    if (st?.coreAll || bd.landmark === "oldpals") {
      trimC.copy(LK.LOOK.white);
      sillC.copy(LK.LOOK.white).multiplyScalar(0.92);
      plinthC.copy(LK.LOOK.plinth);
    }
    if (st?.levintori) {
      trimC.set("#555a62");
      sillC.set("#555a62");
      plinthC.copy(LK.LOOK.stone);
    }
    if (bd.landmark === "hulluporo") beltC.set("#8e2a22");
    const cornerCL = st?.coreAll || bd.landmark === "oldpals" ? LK.LOOK.white : cornerC;
    const logSide = color.clone().multiplyScalar(1.05);
    const logGrain = color.clone().lerp(new THREE.Color("#c9a06a"), 0.55);
    return { trimC, sillC, plinthC, cornerCL, beltC, logSide, logGrain };
  }

  private facadeWindows(
    bd: BuildingData,
    hf: Heightfield,
    t: TrimCtx,
    Fn: MeshBuilder,
    F: WallFrame,
    i: number,
    u0: number,
    len: number,
    ground: number,
    top: number,
    doorY: number,
    doorS: number,
    doorW: number,
    isDoor: boolean,
    store: boolean,
    trimC: THREE.Color,
    sillC: THREE.Color,
    glaze: Map<number, [number, number]>,
  ): void {
    for (let k = 0; k * CELL_M < len; k++) {
      const col = (((u0 + k) % ATLAS) + ATLAS) % ATLAS;
      for (let row = 0; ground + row * CELL_M < top; row++) {
        const rc = t.rects[(row % ATLAS) * ATLAS + col];
        for (let j = 0; j < rc.length; j += 4) {
          const gx0 = k * CELL_M + rc[j],
            gx1 = k * CELL_M + rc[j + 1];
          const gy0 = ground + row * CELL_M + rc[j + 2],
            gy1 = ground + row * CELL_M + rc[j + 3];
          if (gx0 < 0.3 || gx1 > len - 0.3 || gy1 + 0.3 > top) continue;
          if (isDoor && gx1 + 0.2 > doorS - doorW && gx0 - 0.2 < doorS + doorW && gy0 < doorY + 2.5) continue;
          if (store && gx1 > doorS - 8.4 && gx0 < doorS + 8.4 && gy0 < doorY + 2.8) continue;
          const sm = (gx0 + gx1) / 2;
          const h = hf.heightAt(F.ax + F.ux * sm + F.nx, F.az + F.uz * sm + F.nz);
          if (gy0 < h + 0.55) continue;
          const gz = glaze.get(i);
          if (gz && gy1 > gz[0] - 0.3 && gy0 < gz[1] + 0.3) continue;
          windowKit(Fn, F, gx0, gx1, gy0, gy1, trimC, sillC);
          if (!this.sinking) {
            let wl = this.windows.get(bd.id);
            if (!wl) this.windows.set(bd.id, (wl = []));
            wl.push(F.ax + F.ux * gx0, F.az + F.uz * gx0, F.ax + F.ux * gx1, F.az + F.uz * gx1, gy0, gy1);
          }
        }
      }
    }
  }

  private gableWindows(info: RoofInfo, walls: Builder, Fn: MeshBuilder, t: TrimCtx, trimC: THREE.Color, sillC: THREE.Color, skip: boolean): void {
    if (skip) return;
    const F = new WallFrame();
    const vs = 1 / (CELL_M * ATLAS);
    for (const g of info.gables) {
      if (g.rise < (g.dormer ? 1.3 : 1.8) || g.half < 1.5) continue;
      let k = -1;
      for (let tries = 0; tries < 24 && k < 0; tries++) {
        const c = Math.floor(t.r() * ATLAS * ATLAS);
        const n = t.rects[c].length / 4;
        if (n === 1 || (n === 2 && g.half > 3.2 && !g.dormer)) k = c;
      }
      if (k < 0) continue;
      const rc = t.rects[k];
      const cx = k % ATLAS,
        cy = Math.floor(k / ATLAS);
      let lo = Infinity,
        hi = -Infinity,
        l = Infinity,
        rr = -Infinity;
      for (let j = 0; j < rc.length; j += 4) {
        lo = Math.min(lo, rc[j + 2]);
        hi = Math.max(hi, rc[j + 3]);
        l = Math.min(l, rc[j]);
        rr = Math.max(rr, rc[j + 1]);
      }
      const sc = g.dormer ? 0.7 : 0.85;
      const yb = g.y + (g.dormer ? 0.3 : Math.max(0.45, g.rise * 0.16));
      const yt = yb + (hi - lo) * sc;
      const wHalf = ((rr - l) * sc) / 2 + 0.3;
      if (yt > g.y + g.rise - 0.4 || g.half * (1 - (yt + 0.15 - g.y) / g.rise) < wHalf) continue;
      const ux = g.nz,
        uz = -g.nx;
      F.set(g.x - ux * g.half, g.z - uz * g.half, g.x + ux * g.half, g.z + uz * g.half);
      const mid = (l + rr) / 2;
      for (let j = 0; j < rc.length; j += 4) {
        const s0 = g.half + (rc[j] - mid) * sc,
          s1 = g.half + (rc[j + 1] - mid) * sc;
        const y0 = yb + (rc[j + 2] - lo) * sc,
          y1 = yb + (rc[j + 3] - lo) * sc;
        const u0 = (cx * CELL_M + rc[j]) * vs,
          u1 = (cx * CELL_M + rc[j + 1]) * vs;
        const v0 = (cy * CELL_M + rc[j + 2]) * vs,
          v1 = (cy * CELL_M + rc[j + 3]) * vs;
        walls.quad(F.P(s0, y0, 0.012, [0, 0, 0]), F.P(s1, y0, 0.012, [0, 0, 0]), F.P(s1, y1, 0.012, [0, 0, 0]), F.P(s0, y1, 0.012, [0, 0, 0]), WHITE, [
          [u0, v0],
          [u1, v0],
          [u1, v1],
          [u0, v1],
        ]);
        windowKit(Fn, F, s0, s1, y0, y1, trimC, sillC);
      }
    }
  }

  private glaze(
    bd: BuildingData,
    pts: Pt[],
    ground: number,
    top: number,
    doorEdge: number,
    venue: boolean,
    D: MeshBuilder,
    G: MeshBuilder,
    glow: GlowMap,
    frameC: THREE.Color,
    out: Map<number, [number, number]>,
  ): void {
    const station = bd.landmark === "station";
    let longest = 0;
    for (let i = 0; i < pts.length; i++)
      longest = Math.max(longest, Math.hypot(pts[(i + 1) % pts.length][0] - pts[i][0], pts[(i + 1) % pts.length][1] - pts[i][1]));
    const F = new WallFrame();
    const n = [0, 0, 0],
      a = [0, 0, 0],
      b = [0, 0, 0],
      c = [0, 0, 0],
      d = [0, 0, 0];
    const mull = frameC.clone().lerp(new THREE.Color("#2a2a2a"), 0.5);
    for (let i = 0; i < pts.length; i++) {
      const [ax, az] = pts[i],
        [bx, bz] = pts[(i + 1) % pts.length];
      F.set(ax, az, bx, bz);
      const len = F.len;
      if (len < 5) continue;
      if (venue && i === doorEdge) continue;
      const tall = station || (bd.levels >= 3 && len >= longest * 0.8);
      const y0 = ground + 0.7,
        y1 = tall ? top - 0.45 : Math.min(top - 0.45, ground + 3.1);
      if (y1 - y0 < 1.5) continue;
      out.set(i, [y0, y1]);
      const s0 = 0.45,
        s1 = len - 0.45;
      n[0] = F.nx;
      n[1] = 0;
      n[2] = F.nz;
      const split = Math.min(y1, ground + 3.1);
      const nm = Math.max(1, Math.round((s1 - s0) / 1.6));
      for (let k = 0; k < nm; k++) {
        const p0 = s0 + ((s1 - s0) * k) / nm,
          p1 = s0 + ((s1 - s0) * (k + 1)) / nm;
        const lit = 0.3 + 0.4 * Math.abs(Math.sin((i + 1) * 12.9898 + k * 78.233));
        _lo.copy(GLASS_LIT).multiplyScalar(lit);
        _hi.copy(GLASS_LIT).multiplyScalar(lit * 0.38);
        gradQuad(G, F.P(p0, y0, 0.03, a), F.P(p1, y0, 0.03, b), F.P(p1, split, 0.03, c), F.P(p0, split, 0.03, d), _lo, _hi, n);
      }
      if (y1 > split + 0.1) quadN(D, F.P(s0, split, 0.03, a), F.P(s1, split, 0.03, b), F.P(s1, y1, 0.03, c), F.P(s0, y1, 0.03, d), GLASS_DARK, n);
      for (let k = 0; k <= nm; k++) {
        const s = s0 + ((s1 - s0) * k) / nm;
        board(D, F, s - 0.05, s + 0.05, y0 - 0.06, y1 + 0.06, 0.09, mull);
      }
      for (let y = y0; y <= y1 + 0.01; y += Math.max(1, (y1 - y0) / Math.max(1, Math.round((y1 - y0) / 3.1))))
        board(D, F, s0, s1, y - 0.05, y + 0.05, 0.085, mull, 0);
      board(D, F, s0, s1, y1 - 0.05, y1 + 0.06, 0.085, mull, 0);
      for (let s = s0 + 2; s < s1 - 1; s += 4) {
        const x = ax + F.ux * s,
          z = az + F.uz * s;
        glow.add(x + F.nx * 2, z + F.nz * 2, 5, 0.3);
        glow.village?.add(x, z, F.nx, F.nz, 9, 3.6, 0.74);
      }
    }
  }

  private chapel(info: RoofInfo, wall: THREE.Color, roofC: THREE.Color, D: MeshBuilder, G: MeshBuilder, glow: GlowMap, m: THREE.Matrix4): void {
    const [x0, , z0, x1, , z1] = info.ridge!;
    const L = Math.hypot(x1 - x0, z1 - z0) || 1;
    const dx = (x1 - x0) / L,
      dz = (z1 - z0) / L;
    const px = x0 + dx * 1.6,
      pz = z0 + dz * 1.6;
    const belfry = new Proto([
      { geo: box(1.6, 3.4, 1.6, 0, 1.7, 0), color: wall },
      { geo: box(1.64, 0.9, 0.5, 0, 2.6, 0), color: new THREE.Color("#1d1814") },
      { geo: box(0.5, 0.9, 1.64, 0, 2.6, 0), color: new THREE.Color("#1d1814") },
      { geo: box(1.9, 0.14, 1.9, 0, 3.45, 0), color: roofC },
      { geo: new THREE.ConeGeometry(1.32, 3.6, 4, 1).rotateY(Math.PI / 4).translate(0, 3.52 + 1.8, 0), color: roofC },
      { geo: new THREE.ConeGeometry(1.0, 1.2, 4, 1).rotateY(Math.PI / 4).translate(0, 3.62 + 0.6, 0), color: SNOW },
      { geo: box(0.09, 1.2, 0.09, 0, 7.6, 0), color: new THREE.Color("#d9cfae") },
      { geo: box(0.6, 0.09, 0.09, 0, 7.85, 0), color: new THREE.Color("#d9cfae") },
    ]);
    void belfry;
    void px;
    void pz;
    let g = info.gables[0],
      gd = -Infinity;
    for (const q of info.gables) {
      const s = (q.x - x0) * dx + (q.z - z0) * dz;
      if (s > gd) {
        gd = s;
        g = q;
      }
    }
    if (!g) return;
    const ux = g.nz,
      uz = -g.nx;
    const F = new WallFrame().set(g.x - ux * g.half, g.z - uz * g.half, g.x + ux * g.half, g.z + uz * g.half);
    const n = [F.nx, 0, F.nz];
    const yb = g.y - 1.6,
      ya = g.y + g.rise - 0.7;
    const w = g.half - 0.5;
    const a = F.P(g.half - w, yb, 0.04, [0, 0, 0]),
      b = F.P(g.half + w, yb, 0.04, [0, 0, 0]);
    const tl = F.P(g.half - w, g.y + 0.1, 0.04, [0, 0, 0]),
      tr = F.P(g.half + w, g.y + 0.1, 0.04, [0, 0, 0]);
    const apex = F.P(g.half, ya, 0.04, [0, 0, 0]);
    _lo.copy(GLASS_LIT).multiplyScalar(0.75);
    _hi.copy(GLASS_LIT).multiplyScalar(0.3);
    gradQuad(G, a, b, tr, tl, _lo, _hi, n);
    _lo.copy(GLASS_LIT).multiplyScalar(0.22);
    G.tri(tl, tr, apex, _lo);
    G.tri(tl, apex, tr, _lo);
    const mull = wall.clone().multiplyScalar(0.7);
    for (let k = -3; k <= 3; k++) {
      const s = g.half + (w * k) / 3.5;
      const ytop = g.y + 0.1 + (ya - g.y - 0.1) * (1 - Math.abs(s - g.half) / w);
      board(D, F, s - 0.06, s + 0.06, yb, ytop, 0.08, mull);
    }
    board(D, F, g.half - w, g.half + w, g.y + 0.05, g.y + 0.18, 0.08, mull, 0);
    glow.add(g.x + g.nx * 3, g.z + g.nz * 3, 7, 0.4);
  }

  /** `on` is 0 in a power cut: the houses and signs go out, whatever the hour. `n` is the lit night, 0 in a cut; `dark` is the sky's. */
  setNight(n: number, streetLamps: number, on: number, dark: number): void {
    this.lampHeadMat.color.copy(LAMP_OFF).lerp(LAMP_ON, streetLamps);
    this.lampHaloMat.opacity = streetLamps;
    this.lampMat.color.setScalar(DEAD_LIGHT + (1 - DEAD_LIGHT) * on);
    if (this.signGlow) this.signGlow.visible = on > 0.5;
    this.venueSigns?.light(dark, on);
    this.wallMat.emissiveIntensity = this.logMat.emissiveIntensity = (0.8 + 1.0 * n) * on;
    this.wallMat.color.setScalar(1.15 + 0.75 * n);
    this.logMat.color.setScalar(1.25 + 0.9 * n);
    this.roofMat.color.setScalar(1 + 0.15 * n);
    this.detailMat.color.setScalar(1 + 0.6 * n);
  }

  update(camera: THREE.Camera): void {
    const p = camera.position;
    const k = yardRange.scale;
    for (const d of this.details) deferredMeshes.show(d.mesh, Math.hypot(d.cx - p.x, d.cz - p.z) < (d.fine ? d.range * k : d.range));
    for (const s of this.signs) s.visible = Math.hypot(s.position.x - p.x, s.position.z - p.z) < 600;
  }
}

const EAVE_PIECE_M = 3;

function bendEave(e: number[], w: ArtBend): number[][] {
  const n = Math.max(1, Math.ceil(Math.hypot(e[3]! - e[0]!, e[5]! - e[2]!) / EAVE_PIECE_M));
  const at = (k: number): number[] => {
    const p = [0, 1, 2].map((c) => e[c]! + ((e[c + 3]! - e[c]!) * k) / n);
    w.move(p, 0);
    return p;
  };
  return Array.from({ length: n }, (_, k) => [...at(k), ...at(k + 1)]);
}

function distToOutline(x: number, z: number, pts: Pt[]): number {
  let best = Infinity;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const ax = pts[j][0],
      az = pts[j][1],
      bx = pts[i][0],
      bz = pts[i][1];
    const dx = bx - ax,
      dz = bz - az;
    const l2 = dx * dx + dz * dz;
    let t = l2 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
  }
  return best;
}

function mergeSimple(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [],
    nor: number[] = [];
  for (const g0 of geos) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    const pa = g.getAttribute("position"),
      na = g.getAttribute("normal");
    for (let i = 0; i < pa.count; i++) {
      pos.push(pa.getX(i), pa.getY(i), pa.getZ(i));
      nor.push(na.getX(i), na.getY(i), na.getZ(i));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  return g;
}
