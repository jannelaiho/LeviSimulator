// Sirkka village: buildings (walls with window atlas, snow-loaded roofs, chimneys, doors, balconies),
// street lamps and glowing venue signs.
import * as THREE from "three";
import type { BuildingData, BuildingKind, Pt, VenueData, VenueKind, WorldFeatures } from "../types";
import type { Heightfield } from "./terrain";
import type { WorldQueries } from "./queries";
import { type GlowMap, type GlowUniforms, type LightSource, applyGlow, haloPoints } from "./lights";
import { Chunked, type MeshBuilder, Proto, box, cyl, place } from "./mesh";
import { rng, signedArea, walkPolyline } from "./util";
import { WallFrame, board, ledge, logEnd, quadN, windowKit } from "./buildingTrim";
import { ATLAS, Builder, CELL_M, type RoofInfo, SNOW, buildRoof } from "./roofs";
import { footprintRange, yardRange } from "./yards";
import { ROOFSTAIRS_ENABLED, TUIKKU_ENABLED } from "../flags";
import { tuikkuSink } from "./tuikku"; // (tuikku)
import * as LK from "./looks"; // (looks)

/** Village centre (Sirkka) used for decoration density. */
export const VILLAGE: [number, number] = [-1450, -1800];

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
/** (sloped ground) ground floor above the uphill terrain, metres (plinth + floor structure). */
const FLOOR_RAISE = 0.45;

/** Quad with a vertical colour gradient (bottom edge a-b, top edge d-c), winding facing n. */
function gradQuad(B: MeshBuilder, a: number[], b: number[], c: number[], d: number[], lo: THREE.Color, hi: THREE.Color, n: number[]): void {
  const base = B.pos.length / 3;
  B.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2]);
  for (const col of [lo, lo, hi, hi]) {
    B.nor.push(n[0], n[1], n[2]);
    B.col.push(col.r, col.g, col.b);
  }
  if (B.withUv) B.uv.push(0, 0, 0, 0, 0, 0, 0, 0);
  if (B.withExtra) for (let i = 0; i < 16; i++) B.extra.push(0);
  const ux = b[0] - a[0],
    uy = b[1] - a[1],
    uz = b[2] - a[2];
  const vx = c[0] - a[0],
    vy = c[1] - a[1],
    vz = c[2] - a[2];
  const fx = uy * vz - uz * vy,
    fy = uz * vx - ux * vz,
    fz = ux * vy - uy * vx;
  if (fx * n[0] + fy * n[1] + fz * n[2] >= 0) B.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  else B.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
}
const GLASS_DARK = new THREE.Color("#2b3c4d");

/** Window atlas: board-siding and log colour maps (walls are tinted by vertex colour) + a shared emissive map. */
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
  // vertical board siding with battens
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
  // horizontal round logs: ~0.21 m each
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
  // wood grain / knots on logs
  for (let i = 0; i < 900; i++) {
    l.fillStyle = `rgba(60,40,20,${0.05 + r() * 0.1})`;
    l.fillRect(r() * size, Math.floor(r() * 14 * ATLAS) * logH + logH * (0.3 + r() * 0.4), 6 + r() * 40, 1.5);
  }
  e.fillStyle = "#000";
  e.fillRect(0, 0, size, size);

  const lit: boolean[] = new Array(ATLAS * ATLAS).fill(false);
  // glass rectangles per cell in metres from the cell's bottom-left corner: [x0, x1, y0, y1, ...]
  // (buildingTrim.ts puts 3D casings and sills around them)
  const rects: number[][] = Array.from({ length: ATLAS * ATLAS }, () => []);
  const m = CELL_M / px;
  for (let cy = 0; cy < ATLAS; cy++)
    for (let cx = 0; cx < ATLAS; cx++) {
      if ((cx === 0 && cy === 0) || r() < 0.16) continue;
      // canvas y grows down, texture v grows up: cell row cy is drawn from the bottom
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
      const curtains = r() < 0.45;
      for (const [wx, wy, ww, wh] of wins)
        for (const ctx of [b, l]) {
          ctx.fillStyle = "#f2efe6"; // white frame
          ctx.fillRect(wx - 5, wy - 5, ww + 10, wh + 10);
          ctx.fillStyle = "rgba(0,0,0,0.35)"; // sill shadow
          ctx.fillRect(wx - 7, wy + wh + 5, ww + 14, 4);
          ctx.fillStyle = "#1b2433";
          ctx.fillRect(wx, wy, ww, wh);
          ctx.fillStyle = "#f2efe6";
          ctx.fillRect(wx + ww / 2 - 2, wy, 4, wh);
          ctx.fillRect(wx, wy + wh * 0.38, ww, 3);
        }
      for (const [wx, wy, ww, wh] of wins) {
        e.fillStyle = "#070b14"; // dark glass still catches a little sky light
        e.fillRect(wx, wy, ww, wh);
        if (!isLit) continue;
        const g = e.createRadialGradient(wx + ww / 2, wy + wh * 0.7, 2, wx + ww / 2, wy + wh * 0.6, wh);
        g.addColorStop(0, warm);
        g.addColorStop(1, "#7a4a1a");
        e.fillStyle = g;
        e.globalAlpha = alpha;
        e.fillRect(wx, wy, ww, wh);
        e.globalAlpha = 1;
        e.fillStyle = "#000";
        e.fillRect(wx + ww / 2 - 2, wy, 4, wh);
        e.fillRect(wx, wy + wh * 0.38, ww, 3);
        if (curtains) {
          e.fillStyle = "rgba(0,0,0,0.55)";
          e.fillRect(wx, wy, ww * 0.2, wh);
          e.fillRect(wx + ww * 0.8, wy, ww * 0.2, wh);
        }
        // little advent candle-bridge silhouette in some windows (very Finnish in December)
        if (r() < 0.25) {
          e.fillStyle = "rgba(0,0,0,0.6)";
          e.fillRect(wx + ww * 0.15, wy + wh - 10, ww * 0.7, 8);
          e.fillStyle = "#fff2c0";
          for (let k = 0; k < 5; k++) e.fillRect(wx + ww * (0.22 + k * 0.14), wy + wh - 16 - Math.abs(2 - k) * -3, 3, 5);
        }
      }
    }
  const mkTex = (c: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    return t;
  };
  return { boards: mkTex(cb), logs: mkTex(cl), emissive: mkTex(ce), lit, rects };
}

function addWalls(b: Builder, pts: Pt[], y0: number, y1: number, ground: number, color: THREE.Color): void {
  let along = 0;
  const vs = 1 / (CELL_M * ATLAS);
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[(i + 1) % pts.length];
    const len = Math.hypot(bx - ax, bz - az);
    // snap texture so each wall starts on a cell boundary (windows don't get cut at corners)
    const u0 = Math.round(along / CELL_M) * CELL_M * vs;
    const u1 = u0 + len * vs;
    along += len + CELL_M;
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

export interface DoorInfo {
  x: number;
  z: number;
  y: number;
  nx: number;
  nz: number; // outward normal (towards the street)
  kind: BuildingKind;
  venue?: VenueData;
}

/** The street wall of a venue building (venueWindows.ts cuts shop windows into it). */
export interface VenueFront {
  venue: VenueData;
  /** footprint (outward normal of edge a->b is (-uz, ux)), door edge index, door position along it */
  pts: Pt[];
  edge: number;
  doorS: number;
  /** floor level at the door, wall top */
  base: number;
  top: number;
  kind: BuildingKind;
}

// ---------------- detail prototypes (local: x along wall, z outwards, y up from ground) ----------------
function protos() {
  const c = (h: string) => new THREE.Color(h);
  return {
    chimney: new Proto([
      { geo: box(0.7, 1, 0.7, 0, 0.5, 0), color: c("#5a4a42") },
      { geo: box(0.84, 0.14, 0.84, 0, 1.0, 0), color: c("#3b3330") },
      { geo: box(0.8, 0.16, 0.8, 0, 1.12, 0), color: SNOW },
    ]),
    door: (leaf: THREE.Color) =>
      new Proto([
        { geo: box(1.25, 2.25, 0.1, 0, 1.12, 0.04), color: c("#e8e2d6") },
        { geo: box(1.0, 2.05, 0.12, 0, 1.03, 0.06), color: leaf },
        { geo: box(0.05, 0.05, 0.12, 0.38, 1.0, 0.14), color: c("#c8b070") },
      ]),
    porch: new Proto([
      { geo: box(2.4, 0.3, 1.7, 0, 0.0, 0.85), color: c("#4a3626") },
      { geo: box(2.42, 0.1, 1.72, 0, 0.19, 0.85), color: SNOW },
      { geo: box(2.0, 0.18, 0.4, 0, -0.05, 1.9), color: c("#4a3626") },
    ]),
    canopy: new Proto([
      { geo: box(2.8, 0.14, 1.8, 0, 2.75, 0.9), color: c("#3a2a1e") },
      { geo: box(2.9, 0.26, 1.9, 0, 2.95, 0.92), color: SNOW },
      { geo: cyl(0.07, 0.07, 2.75, 6, -1.25, 1.37, 1.65), color: c("#3a2a1e") },
      { geo: cyl(0.07, 0.07, 2.75, 6, 1.25, 1.37, 1.65), color: c("#3a2a1e") },
    ]),
    balcony: (rail: THREE.Color) =>
      new Proto([
        { geo: box(2.5, 0.14, 1.3, 0, 0, 0.65), color: c("#8a8580") },
        { geo: box(2.4, 0.1, 1.2, 0, 0.12, 0.62), color: SNOW },
        // slatted railing you can see through
        { geo: box(2.5, 0.12, 0.04, 0, 0.5, 1.28), color: rail },
        ...[-1.22, 1.22].map((x) => ({ geo: box(0.06, 1.0, 1.3, x, 0.5, 0.65), color: rail })),
        { geo: box(2.56, 0.1, 0.12, 0, 1.0, 1.28), color: SNOW },
      ]),
    icicle: new Proto([{ geo: new THREE.ConeGeometry(0.045, 1, 3, 1, true).rotateX(Math.PI).translate(0, -0.5, 0), color: ICE }]),
    lampBox: new Proto([{ geo: box(0.2, 0.26, 0.12, 0, 0, 0.06), color: c("#ffd9a0") }]),
    glassDoor: new Proto([{ geo: box(1.6, 2.0, 0.06, 0, 1.05, 0.16), color: c("#ffc884") }]), // sits in front of the leaf (front face 0.19 vs 0.12): no z-fighting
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

function signMesh(v: VenueData): THREE.Mesh {
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d")!;
  const font = "bold 64px 'Trebuchet MS', 'Segoe UI', sans-serif";
  ctx.font = font;
  const tw = Math.ceil(ctx.measureText(v.name).width);
  c.width = tw + 80;
  c.height = 112;
  const color = SIGN_COLORS[v.kind] ?? "#ffffff";
  ctx.fillStyle = "#1a1410";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = color;
  ctx.lineWidth = 5;
  ctx.shadowColor = color;
  ctx.shadowBlur = 14;
  ctx.strokeRect(8, 8, c.width - 16, c.height - 16);
  ctx.font = font;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = color;
  ctx.fillText(v.name, c.width / 2, c.height / 2 + 3);
  ctx.shadowBlur = 0;
  ctx.fillStyle = "rgba(255,255,255,0.75)";
  ctx.fillText(v.name, c.width / 2, c.height / 2 + 3);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const h = 1.1;
  const w = (h * c.width) / c.height;
  // Two front-facing planes back to back, so the text reads correctly from both sides.
  const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.FrontSide, toneMapped: false, fog: true });
  const geo = new THREE.PlaneGeometry(w, h);
  const front = new THREE.Mesh(geo, mat);
  const back = new THREE.Mesh(geo, mat);
  back.rotation.y = Math.PI;
  front.add(back);
  return front;
}

interface DetailChunk {
  mesh: THREE.Object3D;
  cx: number;
  cz: number;
  /** view distance (m); fine facade trim also scales with the quality tier */
  range: number;
  fine?: boolean;
}

/** Fine facade trim (window casings, sills, log corners): chunk size and view distance at yardRange 1. */
const TRIM_CHUNK = 120;
const TRIM_RANGE = 280;

/** Per-build inputs for the facade trim pass. */
interface TrimCtx {
  fine: Chunked;
  rects: number[][];
  lit: boolean[];
  r: () => number;
}

export class Town {
  readonly group = new THREE.Group();
  readonly wallMat: THREE.MeshLambertMaterial;
  readonly logMat: THREE.MeshLambertMaterial;
  readonly roofMat: THREE.MeshLambertMaterial;
  readonly detailMat: THREE.MeshLambertMaterial;
  readonly lampHeadMat: THREE.MeshBasicMaterial;
  lampCount = 0;
  /** One entrance per building (street side); venue entrances carry the venue. */
  readonly doors: DoorInfo[] = [];
  /** Street walls of venue buildings. */
  readonly venueFronts: VenueFront[] = [];
  /** Chimney tops [x, y, z] (for smoke). */
  readonly chimneys: number[] = [];
  /** Eave lines near the village centre for Christmas lights: [x0,y0,z0,x1,y1,z1]. */
  readonly eaves: number[][] = [];
  /** Street lamp instanced meshes (knocking lamps over, see Props.detachKnockable). */
  lampMeshes: { poles: THREE.InstancedMesh; heads: THREE.InstancedMesh; halo: THREE.Points | null; yaw: number[] } | null = null;
  /** Street lamp positions (x, z) so props can keep clear. */
  readonly lamps: number[] = [];
  /** Each building's drawn roof (eave lines, ridge), by building id: roof stairs and ladders meet it (src/roofstairs). */
  readonly roofInfo = new Map<string, RoofInfo>();
  /** the wall windows drawn on each building (by id): x0, z0, x1, z1, y0, y1 per window, along the wall's face */
  readonly windows = new Map<string, number[]>();
  private details: DetailChunk[] = [];
  private signs: THREE.Object3D[] = [];
  // (looks) pedestrian-core streets, per-building style, the door the draw-parity pass chose, hanging signs, lights
  private coreStreets: LK.CoreStreets | null = null;
  private cur: LK.LookStyle | null = null;
  private lastDoor: [number, number] | null = null;
  private hanging: LK.SignItem[] = [];
  private lightsRef: LightSource[] = [];

  constructor(hf: Heightfield, f: WorldFeatures, q: WorldQueries, glow: GlowMap, lights: LightSource[], glowU: GlowUniforms) {
    this.group.name = "town";
    const walls = new Builder();
    const logs = new Builder();
    const roofs = new Builder();
    const det = new Chunked(300, hf.half); // (perf) was 600: smaller chunks cull far better in the shadow pass
    const glo = new Chunked(600, hf.half);
    const r = rng(42);
    const col = new THREE.Color();
    const P = protos();
    const tex = windowTextures();
    // separate rng so the facade trim never shifts the main sequence (door placement etc.)
    const trim: TrimCtx = { fine: new Chunked(TRIM_CHUNK, hf.half), rects: tex.rects, lit: tex.lit, r: rng(4242) };
    const venueByBuilding = new Map<string, VenueData>();
    for (const v of f.venues) {
      // venue -> building whose outline is nearest the door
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

    this.coreStreets = new LK.CoreStreets(f.roads); // (looks)
    this.lightsRef = lights; // (looks)
    for (const bd of f.buildings) {
      if (bd.was && !(TUIKKU_ENABLED && tuikkuSink(bd.id, hf.half))) {
        this.addRebuilt(bd, hf, q, walls, logs, roofs, det, glo, glow, col, r, P, tex.lit, trim, venueByBuilding.get(bd.id));
        continue;
      } // (looks)
      const tk = TUIKKU_ENABLED ? tuikkuSink(bd.id, hf.half) : null,
        n0 = this.chimneys.length,
        f0 = this.venueFronts.length; // (tuikku) drawn by world/tuikku.ts: same random draws, output dropped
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
      ); // (tuikku) tk sinks
      if (tk) {
        this.chimneys.length = n0;
        this.venueFronts.length = f0;
      } // (tuikku)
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
    const wallMesh = new THREE.Mesh(walls.geometry(), this.wallMat);
    const logMesh = new THREE.Mesh(logs.geometry(), this.logMat);
    const roofMesh = new THREE.Mesh(roofs.geometry(), this.roofMat);
    wallMesh.name = "buildings";
    logMesh.name = "log-cabins";
    roofMesh.name = "roofs";
    this.group.add(wallMesh, logMesh, roofMesh);

    // ---- building details (doors, chimneys, balconies, porches, icicles) chunked for distance culling
    this.detailMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    applyGlow(this.detailMat, glowU, hf.half, { scale: 1.2 });
    const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    for (const [k, b] of det.map) {
      const [cx, cz] = det.centre(k);
      const m = new THREE.Mesh(b.geometry(), this.detailMat);
      m.name = "building-details";
      this.group.add(m);
      this.details.push({ mesh: m, cx, cz, range: 1500 });
    }
    for (const [k, b] of trim.fine.map) {
      const [cx, cz] = trim.fine.centre(k);
      const m = new THREE.Mesh(b.geometry(), this.detailMat);
      m.name = "building-trim";
      m.userData.noShadow = true; // sills/casings are too small for the 1024 shadow map to resolve
      this.group.add(m);
      this.details.push({ mesh: m, cx, cz, range: TRIM_RANGE, fine: true });
    }
    for (const [k, b] of glo.map) {
      const [cx, cz] = glo.centre(k);
      const m = new THREE.Mesh(b.geometry(), glowMat);
      m.name = "building-lamps";
      this.group.add(m);
      this.details.push({ mesh: m, cx, cz, range: 1500 });
    }

    // ---- street lamps along main roads and streets
    const lampPos: number[] = [];
    const lampDir: number[] = [];
    for (const road of f.roads) {
      if (road.kind !== "main" && road.kind !== "street") continue;
      walkPolyline(road.points, 32, 8 + r() * 10, (x, z, dx, dz) => {
        const side = road.width / 2 + 1.2;
        const lx = x - dz * side,
          lz = z + dx * side;
        if (q.nearBuilding(lx, lz, 1.5)) return;
        lampPos.push(lx, hf.heightAt(lx, lz), lz);
        lampDir.push(dz, -dx);
        this.lamps.push(lx, lz);
      });
    }
    const n = lampPos.length / 3;
    this.lampCount = n;
    // modern LED street lamp: slim pole, curved arm, flat head
    const poleGeo = new THREE.CylinderGeometry(0.06, 0.1, 6.2, 6, 1, true).translate(0, 3.1, 0);
    const armGeo = new THREE.CylinderGeometry(0.035, 0.035, 1.0, 4, 1, true).rotateX(Math.PI / 2 - 0.25).translate(0, 6.25, 0.45);
    const poleMerged = mergeSimple([poleGeo, armGeo]);
    const headGeo = new THREE.BoxGeometry(0.32, 0.08, 0.62).translate(0, 6.33, 0.95);
    const poles = new THREE.InstancedMesh(poleMerged, new THREE.MeshLambertMaterial({ color: "#3b4048" }), n);
    this.lampHeadMat = new THREE.MeshBasicMaterial({ color: "#ffd9a0", toneMapped: false });
    const heads = new THREE.InstancedMesh(headGeo, this.lampHeadMat, n);
    const m = new THREE.Matrix4();
    const halo: number[] = [];
    const lampYaw: number[] = [];
    const warm = new THREE.Color("#ffc27a");
    for (let i = 0; i < n; i++) {
      const x = lampPos[i * 3],
        y = lampPos[i * 3 + 1],
        z = lampPos[i * 3 + 2];
      // head points towards the road
      const yaw = Math.atan2(lampDir[i * 2], lampDir[i * 2 + 1]);
      lampYaw.push(yaw);
      m.makeRotationY(yaw).setPosition(x, y, z);
      poles.setMatrixAt(i, m);
      heads.setMatrixAt(i, m);
      const hx = x + lampDir[i * 2] * 0.95,
        hz = z + lampDir[i * 2 + 1] * 0.95;
      halo.push(hx, y + 6.2, hz);
      glow.add(hx, hz, 14, 0.78);
      lights.push({ x: hx, y: y + 5.8, z: hz, color: warm, intensity: 70, distance: 22 });
    }
    poles.computeBoundingSphere();
    heads.computeBoundingSphere();
    const lampHalo = haloPoints(halo, "#ffcf8a", 3.4);
    this.group.add(poles, heads, lampHalo);
    this.lampMeshes = { poles, heads, halo: lampHalo, yaw: lampYaw };

    // ---- venue signs
    const signHalo: number[] = [];
    for (const v of f.venues) {
      let dx = v.door[0] - v.x,
        dz = v.door[1] - v.z;
      const dl = Math.hypot(dx, dz) || 1;
      dx /= dl;
      dz /= dl;
      const gx = v.door[0] + dx * 0.4,
        gz = v.door[1] + dz * 0.4;
      const gy = hf.heightAt(v.door[0], v.door[1]);
      const sign = signMesh(v);
      sign.position.set(gx, gy + 3.8, gz);
      sign.rotation.y = Math.atan2(dx, dz);
      sign.name = "sign:" + v.id;
      this.group.add(sign);
      this.signs.push(sign);
      const c = new THREE.Color(SIGN_COLORS[v.kind] ?? "#ffffff").lerp(warm, 0.5);
      lights.push({ x: gx + dx * 1.5, y: gy + 3, z: gz + dz * 1.5, color: c, intensity: 90, distance: 18 });
      glow.add(gx + dx * 2, gz + dz * 2, 9, 0.8);
      signHalo.push(gx + dx * 0.6, gy + 3.0, gz + dz * 0.6);
    }
    this.group.add(haloPoints(signHalo, "#ffb070", 5));
    // (looks) projecting hanging signs of the pedestrian-core venues, a few per canvas
    for (let i = 0; i < this.hanging.length; i += 12) {
      const sm = LK.canvasSigns(this.hanging.slice(i, i + 12), 128);
      this.group.add(sm);
      this.signs.push(sm);
    }
  }

  /**
   * (looks) A landmark rebuilt by the (looks) pass: first its old shape (`bd.was`) is drawn into throwaway builders with
   * the town's shared random stream, so every later building, door and prop comes out exactly as before; then the new
   * shape is drawn with its own stream, keeping the door the first pass chose.
   */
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
    venue?: VenueData,
  ): void {
    const old = { ...bd, ...bd.was, landmark: bd.was?.landmark ?? undefined, was: undefined } as BuildingData;
    const sink = {
      walls: new Builder(),
      roofs: new Builder(),
      det: new Chunked(300, hf.half),
      glo: new Chunked(600, hf.half),
      fine: new Chunked(TRIM_CHUNK, hf.half),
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
    const door = this.lastDoor;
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
    this.doors.length = d1; // the door is the first pass's (same place: forced)
  }
  /** (looks) true while the draw-parity pass runs: no collisions, lights or signs from it */
  private sinking = false;

  private addBuilding(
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
    rebuilt = false, // (looks)
  ): void {
    let pts = bd.points;
    if (pts.length < 3) return;
    // outward normal of edge (dx,dz) is (-dz,dx) when the signed area is negative
    if (signedArea(pts) > 0) pts = pts.slice().reverse();
    // (sloped ground) sample the whole perimeter, not just the corners. The floor sits at the uphill
    // edge (capped on steep plots) and is raised a little like real Lapland houses; the downhill side
    // shows a taller plinth instead of the walls (and windows) disappearing into the slope.
    const { low, high } = footprintRange(pts, hf);
    const ground = Math.min(high, low + 2.5) + FLOOR_RAISE;
    walls.ground = roofs.ground = low;
    const area = Math.abs(signedArea(pts));
    const height = Math.max(2.4, bd.height || bd.levels * 3 || 3);
    const pal = PALETTE[bd.kind] ?? PALETTE.other;
    // (looks) style: pedestrian-core walls, Levin tori bands. Never draws from `r` (keeps the shared sequence).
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
    if (coreAll && !lm) col.copy(LK.coreColor(bd.id)); // (looks)
    col.multiplyScalar(0.92 + r() * 0.16);
    const color = col.clone();
    const top = ground + height;
    const banded = coreAll || lm === "levintori" || lm === "oldpals"; // (looks) walls drawn after the door is known
    if (!banded) addWalls(walls, pts, low - 0.5, top, ground, color); // (sloped ground)

    // ---- roof (roofs.ts): form, pitch and colours from tools/build_buildings.py
    const isLog = bd.logs ?? bd.kind === "cabin";
    const roofCol = new THREE.Color(bd.roofColor ?? ["#2b2d30", "#3a3d42", "#4a3328"][Math.floor(r() * 3)]);
    const shed = area < 25;
    const pitch = bd.pitch ?? (bd.kind === "industrial" ? 12 : bd.kind === "cabin" || bd.kind === "house" || area < 160 ? 36 : 20);
    const trimPick = r();
    const trimCol =
      bd.landmark === "glass" || bd.landmark === "station"
        ? roofCol.clone().multiplyScalar(0.9)
        : (bd.kind === "house" || bd.kind === "apartments") && trimPick < 0.45
          ? new THREE.Color("#e4dfd3")
          : isLog && trimPick < 0.3
            ? new THREE.Color("#ddd6c6")
            : color.clone().multiplyScalar(0.62);
    const bareR = r();
    if (coreAll || lm === "oldpals") trimCol.copy(LK.LOOK.white); // (looks) white fascias / verges
    if (lm === "levintori") trimCol.copy(LK.LOOK.fascia);
    const deep = rebuilt && (lm === "levintori" || lm === "oldpals" || lm === "iihku" || lm === "chapel"); // (looks) deep eaves (rebuilt only)
    const info = buildRoof(roofs, walls, pts, top, {
      shape: bd.roof ?? "gabled",
      pitch,
      roof: roofCol,
      trim: trimCol,
      wall: color.clone().multiplyScalar(isLog ? 0.92 : 0.97),
      overhang: deep
        ? lm === "chapel"
          ? 1.2
          : 1.35
        : shed
          ? 0.3
          : isLog
            ? 0.85
            : bd.kind === "house"
              ? 0.7
              : bd.kind === "industrial"
                ? 0.4
                : bd.kind === "commercial"
                  ? 0.5
                  : 0.6,
      maxRise:
        deep && (lm === "chapel" || lm === "oldpals" || lm === "iihku")
          ? 8
          : isLog
            ? 6
            : bd.kind === "hotel"
              ? 6
              : bd.kind === "apartments"
                ? 5.2
                : bd.kind === "commercial"
                  ? 4.5
                  : 5.5,
      // steep metal roofs shed their snow at the eaves on some houses
      bare: pitch >= 30 && bareR < 0.35 && !shed ? 0.45 + bareR * 2.2 : 0,
      terrace: !!bd.terrace,
      sideScore: (x, z, nx, nz) => {
        const rd = q.nearestRoad(x + nx * 3, z + nz * 3);
        return rd ? rd.edge : 20;
      },
    });
    const infos: RoofInfo[] = [info];
    if (ROOFSTAIRS_ENABLED && !this.sinking) this.roofInfo.set(bd.id, info);

    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    const D = det.at(cx, cz),
      G = glo.at(cx, cz);
    const m = new THREE.Matrix4();
    const centreDist = Math.hypot(cx - VILLAGE[0], cz - VILLAGE[1]);

    // chimneys (cabins and houses always, others sometimes) + icicles + eave lights
    for (const info of infos) {
      for (const ch of info.chimneys.slice(0, 1)) {
        if (bd.landmark === "chapel" || !(bd.kind === "cabin" || bd.kind === "house" || isLog || r() < 0.4)) continue;
        const [x, y, z, ty] = ch;
        D.add(P.chimney, place(x, y - 0.4, z, 0, 1, ty - y + 0.4, 1, m));
        this.chimneys.push(x, ty + 0.25, z);
      }
      if (r() < 0.45)
        for (const e of info.eaves) {
          const len = Math.hypot(e[3] - e[0], e[5] - e[2]);
          for (let s = 0.3; s < len - 0.3; s += 0.35 + r() * 0.9) {
            const t = s / len;
            const L = 0.08 + r() * r() * 0.7;
            D.add(P.icicle, place(e[0] + (e[3] - e[0]) * t, e[1] + (e[4] - e[1]) * t + 0.02, e[2] + (e[5] - e[2]) * t, 0, 1, L, 1, m));
          }
        }
      if (centreDist < 420 && r() < 0.55) this.eaves.push(...info.eaves);
    }

    // ---- entrance: venue door or the wall facing the nearest road
    let best = -1,
      bestScore = Infinity,
      bestT = 0.5;
    if (!forceDoor)
      for (let i = 0; i < pts.length; i++) {
        // (looks) forced: the draw-parity pass already chose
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
    if (forceDoor) best = forceDoor[0]; // (looks)
    let doorS = -1,
      doorEdge = -1,
      doorY = ground;
    if (best >= 0) {
      const [ax, az] = pts[best],
        [bx, bz] = pts[(best + 1) % pts.length];
      const len = Math.hypot(bx - ax, bz - az);
      // snap the door between window cells (cell boundaries are every 3 m along the wall)
      let s = bestT * len;
      if (!venue && len > 4) s = Math.max(1.3, Math.min(len - 1.3, Math.round(s / CELL_M) * CELL_M));
      if (forceDoor) s = forceDoor[1]; // (looks)
      this.lastDoor = [best, s]; // (looks)
      doorS = s;
      doorEdge = best;
      const ux = (bx - ax) / len,
        uz = (bz - az) / len;
      const nx = -uz,
        nz = ux;
      const x = ax + ux * s,
        z = az + uz * s;
      const y = hf.heightAt(x + nx * 0.8, z + nz * 0.8);
      doorY = y;
      const yaw = Math.atan2(nx, nz);
      const leaf = new THREE.Color(["#3a2618", "#5a2a20", "#2f3a2c", "#4a3a2a", "#20262e"][Math.floor(r() * 5)]);
      if (venue) {
        D.add(P.door(new THREE.Color("#2a1e16")), place(x, y, z, yaw, 1.7, 1.1, 1, m));
        G.add(P.glassDoor, place(x, y, z, yaw, 1, 1, 1, m));
        D.add(P.canopy, place(x, y, z, yaw, 1.25, 1, 1.1, m));
        G.add(P.lampBox, place(x - ux * 1.2, y + 2.55, z - uz * 1.2, yaw, 1, 1, 1, m));
        G.add(P.lampBox, place(x + ux * 1.2, y + 2.55, z + uz * 1.2, yaw, 1, 1, 1, m));
        glow.add(x + nx * 2.5, z + nz * 2.5, 6, 0.35);
      } else {
        D.add(P.door(leaf), place(x, y, z, yaw, 1, 1, 1, m));
        if (bd.kind === "cabin" || bd.kind === "house") D.add(P.porch, place(x, y, z, yaw, 1, 1, 1, m));
        else if (bd.kind !== "industrial") D.add(P.canopy, place(x, y, z, yaw, 0.9, 1, 0.9, m));
        G.add(P.lampBox, place(x + ux * 0.85, y + 2.3, z + uz * 0.85, yaw, 1, 1, 1, m));
        glow.add(x + nx * 1.6, z + nz * 1.6, 4.5, 0.42);
      }
      this.doors.push({ x: x + nx * 0.4, z: z + nz * 0.4, y, nx, nz, kind: bd.kind, venue });
      if (venue) this.venueFronts.push({ venue, pts, edge: best, doorS: s, base: y, top, kind: bd.kind });
    }

    // ---- landmarks: glazed fronts (shopping blocks, gondola stations, modern hotels), chapel belfry
    const glaze = new Map<number, [number, number]>();
    if (bd.landmark === "glass" || bd.landmark === "station") this.glaze(bd, pts, ground, top, doorEdge, !!venue, D, G, glow, roofCol, glaze);
    if (bd.landmark === "chapel" && info.ridge) this.chapel(info, color, roofCol, D, G, glow, m);

    // ---- (looks) banded / core-street walls (after the door, so accents can sit by it), landmark dressing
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
      core: style.core,
      addSign: (o) => {
        this.group.add(o);
        this.signs.push(o);
      },
    };
    if (this.sinking) {
      /* draw-parity pass: nothing that registers collisions / signs */
    } else if (rebuilt) {
      if (lm === "zeropoint") LK.zeroPoint(lc);
      else if (lm === "chapel") LK.chapelTower(lc);
      else if (lm === "panorama") LK.panorama(lc);
      else if (lm === "oldpals") LK.oldPals(lc);
      else if (lm === "iihku") LK.iihku(lc);
      else if (lm === "levintori") LK.hotelBlade(lc);
    }
    if (lm === "myllyn") LK.myllyn(lc);
    if (coreAll && !lm && !this.sinking) {
      if (bd.kind !== "apartments" && bd.kind !== "hotel") for (const e of style.core) LK.coreBalconies(lc, e);
      if (venue && style.core.has(doorEdge) && LK.hashStr(bd.id, 11) % 100 < 40) LK.coreArcade(lc);
    }
    if (venue && (coreAll || lm === "oldpals") && lm !== "iihku" && !this.sinking) {
      const at = LK.hangingBracket(lc);
      if (at) this.hanging.push(LK.hangingSignItem(venue.name, LK.hashStr(bd.id, 5) % 2 === 0, at));
    }

    this.addFacade(bd, pts, hf, ground, top, color, D, trim, doorEdge, doorS, doorY, !!venue, { info, walls, glaze });

    // ---- balconies on apartments and hotels; snow drift along the walls; window light spill
    const vs = CELL_M;
    let along = 0;
    let longest = 0;
    for (let i = 0; i < pts.length; i++)
      longest = Math.max(longest, Math.hypot(pts[(i + 1) % pts.length][0] - pts[i][0], pts[(i + 1) % pts.length][1] - pts[i][1]));
    for (let i = 0; i < pts.length; i++) {
      const [ax, az] = pts[i],
        [bx, bz] = pts[(i + 1) % pts.length];
      const len = Math.hypot(bx - ax, bz - az);
      const u0 = Math.round(along / vs); // atlas column of the first cell on this wall
      along += len + CELL_M;
      if (len < 0.5) continue;
      const ux = (bx - ax) / len,
        uz = (bz - az) / len;
      const nx = -uz,
        nz = ux;
      const yaw = Math.atan2(nx, nz);
      if ((bd.kind === "apartments" || bd.kind === "hotel" || (rebuilt && lm === "levintori")) && bd.levels >= 2 && len >= 7 && len >= longest * 0.6) {
        let rail = r() < 0.5 ? color.clone().multiplyScalar(0.7) : new THREE.Color("#e2ded6");
        if (lm === "levintori")
          rail = LK.LOOK.glassRail; // (looks)
        else if (coreAll || lm === "hulluporo") rail = lm === "hulluporo" ? new THREE.Color("#9a2a22") : LK.LOOK.white; // (looks)
        const bp = P.balcony(rail);
        for (let k = 0; (k + 1) * CELL_M <= len; k++) {
          if ((k + i) % 2 || (i === doorEdge && Math.abs((k + 0.5) * CELL_M - doorS) < 3)) continue;
          const s = (k + 0.5) * CELL_M;
          for (let lv = 1; lv < bd.levels && ground + lv * CELL_M < top - 1; lv++) {
            if (r() < 0.12) continue;
            D.add(bp, place(ax + ux * s, ground + lv * CELL_M + 0.05, az + uz * s, yaw, 1, 1, 1, m));
          }
        }
      }
      // snow drift skirt (skip the doorway)
      const segs: [number, number][] =
        i === doorEdge
          ? [
              [0, doorS - 1.0],
              [doorS + 1.0, len],
            ]
          : [[0, len]];
      for (const [s0, s1] of segs) {
        if (s1 - s0 < 0.4) continue;
        const p0x = ax + ux * s0,
          p0z = az + uz * s0,
          p1x = ax + ux * s1,
          p1z = az + uz * s1;
        const h0 = hf.heightAt(p0x, p0z),
          h1 = hf.heightAt(p1x, p1z);
        const w = 0.9;
        const o0x = p0x + nx * w,
          o0z = p0z + nz * w,
          o1x = p1x + nx * w,
          o1z = p1z + nz * w;
        D.tri([p0x, h0 + 0.45, p0z], [o0x, hf.heightAt(o0x, o0z) - 0.05, o0z], [o1x, hf.heightAt(o1x, o1z) - 0.05, o1z], SNOW);
        D.tri([p0x, h0 + 0.45, p0z], [o1x, hf.heightAt(o1x, o1z) - 0.05, o1z], [p1x, h1 + 0.45, p1z], SNOW);
      }
      // light spill from lit ground-floor windows onto the snow
      if (bd.kind !== "industrial")
        for (let k = 0; (k + 1) * CELL_M <= len; k++) {
          const cxIdx = (((u0 + k) % ATLAS) + ATLAS) % ATLAS;
          if (!lit[cxIdx]) continue;
          const s = (k + 0.5) * CELL_M;
          glow.add(ax + ux * s + nx * 1.8, az + uz * s + nz * 1.8, 3.2, 0.3);
        }
    }
  }

  /**
   * Facade relief (buildingTrim.ts): plinth, corner boards / log-corner notches, floor belts (coarse
   * detail chunks) and window casings with snowy sills (fine chunks, short view distance). Venue
   * storefronts are left bare: venueWindows.ts cuts the wall there and frames them itself.
   */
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
    const pick = (opts: [number, string | THREE.Color][]): THREE.Color => {
      let x = r();
      for (const [w, c] of opts) {
        if ((x -= w) < 0) return typeof c === "string" ? new THREE.Color(c) : c.clone();
      }
      const c = opts[opts.length - 1][1];
      return typeof c === "string" ? new THREE.Color(c) : c.clone();
    };
    const dark = color.clone().multiplyScalar(0.55);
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
                [0.6, "#3a3d42"],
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
    const belt = (kind === "apartments" || kind === "hotel" || kind === "commercial") && bd.levels >= 2;
    const beltC = r() < 0.5 ? trimC.clone().multiplyScalar(0.95) : color.clone().multiplyScalar(0.72);
    // (looks) style overrides, after every draw from the trim stream
    const st = this.cur;
    if (st?.coreAll || bd.landmark === "oldpals") {
      trimC.copy(LK.LOOK.white);
      sillC.copy(LK.LOOK.white).multiplyScalar(0.92);
      plinthC.copy(LK.LOOK.plinth);
    }
    if (st?.levintori) {
      trimC.set("#2a2c30");
      sillC.set("#2a2c30");
      plinthC.copy(LK.LOOK.stone);
    }
    if (bd.landmark === "hulluporo") beltC.set("#8e2a22");
    const cornerCL = st?.coreAll || bd.landmark === "oldpals" ? LK.LOOK.white : cornerC;
    const logSide = color.clone().multiplyScalar(1.05);
    const logGrain = color.clone().lerp(new THREE.Color("#c9a06a"), 0.55);

    const Fn = t.fine.at(pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length);
    const F = new WallFrame();
    const n = pts.length;
    const plinthTop = ground + 0.3; // (sloped ground) floor is already raised by FLOOR_RAISE
    const logH = CELL_M / 14; // log course height of the log texture
    let along = 0;
    for (let i = 0; i < n; i++) {
      const [ax, az] = pts[i],
        [bx, bz] = pts[(i + 1) % n];
      F.set(ax, az, bx, bz);
      const len = F.len;
      const u0 = Math.round(along / CELL_M); // atlas column of this wall's first cell (as addWalls)
      along += len + CELL_M;
      if (len < 0.5) continue;
      // corners: convex if the next wall turns inwards (away from this wall's outward normal)
      const [cx, cz] = pts[(i + 2) % n];
      const nl = Math.hypot(cx - bx, cz - bz) || 1;
      const convexEnd = ((cx - bx) * F.nx + (cz - bz) * F.nz) / nl < -0.3;
      const [px, pz] = pts[(i + n - 1) % n];
      const pl = Math.hypot(ax - px, az - pz) || 1;
      const convexStart = ((ax - px) / pl) * F.nx + ((az - pz) / pl) * F.nz > 0.3;
      const isDoor = i === doorEdge;
      const store = venue && isDoor; // storefront band of a venue (cut by venueWindows)
      const doorW = venue ? 1.15 : 0.75;

      // plinth (concrete / stone foundation), wraps the corners, gap at the door
      const ext0 = convexStart ? -0.09 : 0,
        ext1 = convexEnd ? len + 0.09 : len;
      const plinthSegs: [number, number][] = isDoor
        ? [
            [ext0, doorS - doorW],
            [doorS + doorW, ext1],
          ]
        : [[ext0, ext1]];
      for (const [s0, s1] of plinthSegs) if (s1 - s0 > 0.2) ledge(D, F, s0, s1, ground - 2.5 - FLOOR_RAISE - 0.4, plinthTop, 0.09, plinthC, false); // (sloped ground) reaches the downhill terrain

      // corner boards (L: one board per wall at each convex corner)
      if (cornerCL && len > 1) {
        const w = kind === "house" ? 0.2 : 0.32,
          dep = kind === "house" ? 0.045 : 0.07;
        const yb = plinthTop,
          yt = top - 0.02;
        if (convexStart) board(D, F, -dep, w, yb, yt, dep, cornerCL);
        if (convexEnd) board(D, F, len - w, len + dep, yb, yt, dep, cornerCL);
      }

      // log-cabin corner notches: alternate courses stick out past the corner
      if ((bd.logs ?? kind === "cabin") && len > 1.5) {
        const k0 = Math.ceil((plinthTop - ground) / logH),
          k1 = Math.floor((top - ground) / logH) - 1;
        for (let k = k0; k <= k1; k++) {
          const y = ground + (k + 0.5) * logH;
          // even courses belong to this wall at its start corner, odd ones at its end corner
          if (convexStart && k % 2 === 0) logEnd(Fn, F, 0.1, -0.3, y, -0.02, logH * 0.56, logSide, logGrain);
          if (convexEnd && k % 2 === 1) logEnd(Fn, F, len - 0.1, len + 0.3, y, -0.02, logH * 0.56, logSide, logGrain);
        }
      }

      // floor belts with snow on top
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
          for (const [s0, s1] of segs) if (s1 - s0 > 0.5) ledge(D, F, Math.max(0, s0), Math.min(len, s1), y - 0.16, y - 0.04, 0.08, beltC, true);
        }
      }

      // (looks) dark stone shapes in the white rendered ground floor of core-street walls, clear of windows and doors
      if (st?.core.has(i) && len > 1.5) {
        const sr = st.r;
        const rects: number[] = [];
        for (let k = 0; k * CELL_M < len; k++) {
          const rc = t.rects[(((u0 + k) % ATLAS) + ATLAS) % ATLAS];
          for (let j = 0; j < rc.length; j += 4) rects.push(k * CELL_M + rc[j], k * CELL_M + rc[j + 1], ground + rc[j + 2], ground + rc[j + 3]);
        }
        const nS = Math.min(60, Math.round(len * 1.6));
        for (let k = 0; k < nS; k++) {
          const s = 0.3 + sr() * (len - 0.6),
            y = plinthTop + 0.15 + sr() * (2.55 - 0.15);
          let hit = isDoor && Math.abs(s - doorS) < doorW + 0.3 && y < doorY + 2.6;
          if (store && Math.abs(s - doorS) < 8.6) hit = hit || y < doorY + 2.9;
          for (let j = 0; j < rects.length && !hit; j += 4)
            if (s > rects[j] - 0.25 && s < rects[j + 1] + 0.25 && y > rects[j + 2] - 0.25 && y < rects[j + 3] + 0.25) hit = true;
          if (!hit) LK.speck(Fn, F, s, y, 0.11 + sr() * 0.09, sr);
        }
      }
      // windows: the atlas cells this wall shows (same mapping as addWalls)
      if (kind === "industrial") continue;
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
            if (gy0 < h + 0.55) continue; // buried in the drift / uphill ground
            const gz = ex.glaze.get(i);
            if (gz && gy1 > gz[0] - 0.3 && gy0 < gz[1] + 0.3) continue; // behind a glass front
            windowKit(Fn, F, gx0, gx1, gy0, gy1, trimC, sillC);
            if (ROOFSTAIRS_ENABLED && !this.sinking) {
              let wl = this.windows.get(bd.id);
              if (!wl) this.windows.set(bd.id, (wl = []));
              wl.push(F.ax + F.ux * gx0, F.az + F.uz * gx0, F.ax + F.ux * gx1, F.az + F.uz * gx1, gy0, gy1);
            }
          }
        }
      }
    }
    if (kind !== "industrial" && bd.landmark !== "chapel") this.gableWindows(ex.info, ex.walls, Fn, t, trimC, sillC, bd.landmark === "station");
  }

  /**
   * Loft windows in the gable ends. The glass is a quad of the wall atlas (so it lights up at night like the
   * other windows) with 3D casings and a snowy sill from buildingTrim.
   */
  private gableWindows(info: RoofInfo, walls: Builder, Fn: MeshBuilder, t: TrimCtx, trimC: THREE.Color, sillC: THREE.Color, skip: boolean): void {
    if (skip) return;
    const F = new WallFrame();
    const vs = 1 / (CELL_M * ATLAS);
    for (const g of info.gables) {
      if (g.rise < (g.dormer ? 1.3 : 1.8) || g.half < 1.5) continue;
      // atlas cell with glass; single windows for narrow gables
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
      // wall frame along the gable base with its normal pointing out of the gable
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

  /** Curtain-wall glazing with mullions and transoms; ground floors lit (glow chunk), upper floors dark glass. */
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
      if (venue && i === doorEdge) continue; // venueWindows.ts owns that storefront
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
      // lit ground floor, dark glass above
      const split = Math.min(y1, ground + 3.1);
      const nm = Math.max(1, Math.round((s1 - s0) / 1.6));
      for (let k = 0; k < nm; k++) {
        // one pane per bay: warm interior light, brighter low down (shelves/tables), darker towards the ceiling
        const p0 = s0 + ((s1 - s0) * k) / nm,
          p1 = s0 + ((s1 - s0) * (k + 1)) / nm;
        const lit = 0.3 + 0.4 * Math.abs(Math.sin((i + 1) * 12.9898 + k * 78.233));
        _lo.copy(GLASS_LIT).multiplyScalar(lit);
        _hi.copy(GLASS_LIT).multiplyScalar(lit * 0.38);
        gradQuad(G, F.P(p0, y0, 0.03, a), F.P(p1, y0, 0.03, b), F.P(p1, split, 0.03, c), F.P(p0, split, 0.03, d), _lo, _hi, n);
      }
      if (y1 > split + 0.1) quadN(D, F.P(s0, split, 0.03, a), F.P(s1, split, 0.03, b), F.P(s1, y1, 0.03, c), F.P(s0, y1, 0.03, d), GLASS_DARK, n);
      // frame: mullions every ~1.6 m, transoms per storey
      for (let k = 0; k <= nm; k++) {
        const s = s0 + ((s1 - s0) * k) / nm;
        board(D, F, s - 0.05, s + 0.05, y0 - 0.06, y1 + 0.06, 0.09, mull);
      }
      for (let y = y0; y <= y1 + 0.01; y += Math.max(1, (y1 - y0) / Math.max(1, Math.round((y1 - y0) / 3.1))))
        board(D, F, s0, s1, y - 0.05, y + 0.05, 0.085, mull, 0);
      board(D, F, s0, s1, y1 - 0.05, y1 + 0.06, 0.085, mull, 0);
      for (let s = s0 + 2; s < s1 - 1; s += 4) glow.add(ax + F.ux * s + F.nx * 2, az + F.uz * s + F.nz * 2, 5, 0.3);
    }
  }

  /** Small chapel: a big glazed gable towards the fell ((looks) the ridge belfry is no longer drawn). */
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
    void pz; // (looks) the real chapel has no ridge belfry: a free-standing lattice tower (looks.ts chapelTower)
    // glazed gable at the far end of the ridge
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

  setNight(n: number): void {
    this.wallMat.emissiveIntensity = this.logMat.emissiveIntensity = 0.8 + 1.0 * n;
    // Not physical: lift the (dark) wall albedo a bit at night so streets stay readable.
    this.wallMat.color.setScalar(1.15 + 0.75 * n);
    this.logMat.color.setScalar(1.25 + 0.9 * n);
    this.roofMat.color.setScalar(1 + 0.15 * n);
    this.detailMat.color.setScalar(1 + 0.6 * n);
  }

  update(camera: THREE.Camera): void {
    const p = camera.position;
    const k = yardRange.scale;
    for (const d of this.details) d.mesh.visible = Math.hypot(d.cx - p.x, d.cz - p.z) < (d.fine ? d.range * k : d.range);
    for (const s of this.signs) s.visible = Math.hypot(s.position.x - p.x, s.position.z - p.z) < 600;
  }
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
