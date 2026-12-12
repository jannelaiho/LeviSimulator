// The "LEVI · RINNEKARTTA / SLOPE MAP" info board: an illustrated oblique panorama of the real
import * as THREE from "three";
import type { Heightfield } from "./terrain";
import { DIFFICULTY_COLOR, type Difficulty, type LiftData, type PisteData, type Pt, type WorldFeatures } from "../types";

export const SM_W = 2048;
export const SM_BOARD_H = 1434;
export const SM_H = 1536;
export const SM_PIN: [number, number, number, number] = [0, SM_BOARD_H + 2, 360, 98];

const HEAD = 132;
const FOOT = 34;
const MAP_TOP = HEAD,
  MAP_BOT = SM_BOARD_H - FOOT;
const FONT = "'Trebuchet MS', 'Segoe UI', Arial, sans-serif";
const font = (px: number, w: "bold" | "normal" | "italic" | "bold italic" = "bold") => `${w} ${px}px ${FONT}`;

export interface SlopeMapView {
  project(x: number, z: number, h?: number): [number, number, number];
  /** texture UV (0..1, v up, as THREE uses it with flipY) of a world point */
  uv(x: number, z: number): [number, number];
  /** px per metre horizontally */
  S: number;
  az: number;
  readonly _: Internals;
}

interface ViewOpts {
  az?: number;
  elev?: number;
  exag?: number;
}

export function slopeMapView(hf: Heightfield, f: WorldFeatures, o: ViewOpts = {}): SlopeMapView {
  const az = o.az ?? 0.62,
    elev = o.elev ?? 0.56,
    exag = o.exag ?? 2.4;
  const fx = Math.sin(az),
    fz = Math.cos(az);
  const rx = -Math.cos(az),
    rz = Math.sin(az);
  const se = Math.sin(elev),
    ce = Math.cos(elev) * exag;
  const h0 = 180;
  const pts: Pt[] = [];
  for (const p of f.pistes) if (p.type === "downhill" || p.type === "snow_park") pts.push(...p.points);
  for (const l of f.lifts) pts.push(...l.points);
  for (const s of f.spawns) pts.push([s.x, s.z]);
  let a0 = Infinity,
    a1 = -Infinity,
    b0 = Infinity,
    b1 = -Infinity;
  for (const [x, z] of pts) {
    const a = x * rx + z * rz,
      t = x * fx + z * fz;
    const b = t * se + (hf.heightAt(x, z) - h0) * ce; // "up" in metres
    a0 = Math.min(a0, a);
    a1 = Math.max(a1, a);
    b0 = Math.min(b0, b);
    b1 = Math.max(b1, b);
  }
  const padX = 120,
    padTop = 90,
    padBot = 60;
  const S = Math.min((SM_W - 2 * padX) / (a1 - a0), (MAP_BOT - MAP_TOP - padTop - padBot) / (b1 - b0));
  const ox = SM_W / 2 - (S * (a0 + a1)) / 2;
  const oy = MAP_BOT - padBot + S * b0 - (MAP_BOT - MAP_TOP - padTop - padBot - S * (b1 - b0)) / 2;
  const project = (x: number, z: number, h = hf.heightAt(x, z)): [number, number, number] => {
    const t = x * fx + z * fz;
    return [ox + S * (x * rx + z * rz), oy - S * (t * se + (h - h0) * ce), t];
  };
  return {
    project,
    uv: (x, z) => {
      const [px, py] = project(x, z);
      return [px / SM_W, 1 - py / SM_H];
    },
    S,
    az,
    ...{ _: { fx, fz, rx, rz, se, ce, h0, ox, oy } },
  };
}

interface Internals {
  fx: number;
  fz: number;
  rx: number;
  rz: number;
  se: number;
  ce: number;
  h0: number;
  ox: number;
  oy: number;
}

export interface XcLine {
  xs: Float32Array;
  zs: Float32Array;
  lit: boolean;
}

export interface SlopeMapInput {
  hf: Heightfield;
  f: WorldFeatures;
  view: SlopeMapView;
  /** forest density 0..1 (Forest.densityAt) */
  forest: (x: number, z: number) => number;
  xc: XcLine[];
  scale: number;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const len = (p: Pt[]) => {
  let s = 0;
  for (let i = 1; i < p.length; i++) s += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
  return s;
};
const DIFF_FI: [Difficulty, string, string][] = [
  ["novice", "Helppo", "Easy"],
  ["easy", "Keskivaikea", "Intermediate"],
  ["intermediate", "Vaikea", "Difficult"],
  ["advanced", "Erittäin vaikea", "Expert"],
];

/** Draws the whole board into `canvas` in one go. Returns the main-thread time (ms). */
export function drawSlopeMap(canvas: HTMLCanvasElement, inp: SlopeMapInput): number {
  const it = slopeMapSteps(canvas, inp);
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}

/** Same, time-sliced: runs ~budgetMs of work per macrotask so start-up never stalls; done(ms of real work). */
export function drawSlopeMapSliced(canvas: HTMLCanvasElement, inp: SlopeMapInput, done: (ms: number) => void, budgetMs = 8): void {
  const it = slopeMapSteps(canvas, inp);
  let work = 0;
  const tick = () => {
    const t = performance.now();
    let r = it.next();
    while (!r.done && performance.now() - t < budgetMs) r = it.next();
    work += performance.now() - t;
    if (r.done) done(work);
    else setTimeout(tick, 0);
  };
  setTimeout(tick, 0);
}

const G = 512;
const GN = G + 1;
const EDGE = 420;
const LEG = { x: 26, y: MAP_BOT - 290, w: 520, h: 270 };
const NA = { x: SM_W - 96, y: MAP_TOP + 84 };
const scaleBarMetres = (S: number) => (S * 1000 > 420 ? 500 : 1000);
const col = (d: Difficulty) => DIFFICULTY_COLOR[d] ?? "#888";
const transfer = (p: PisteData) => /siirtym/i.test(p.name);
const isBig = (l: LiftData) => l.type === "gondola" || l.type === "chair_lift";

interface Clock {
  tp: number;
  tm: number;
  paused: number;
  marks: string[];
}
/** What every drawing stage shares. */
interface Base {
  inp: SlopeMapInput;
  g: CanvasRenderingContext2D;
  half: number;
  cellG: number;
  clock: Clock;
}
interface Grid {
  cr: Float32Array;
  cgr: Float32Array;
  cb: Float32Array;
}
interface Raster {
  zbuf: Float32Array;
  img: ImageData;
  RW: number;
  RH: number;
  RS: number;
}
interface Ink {
  P: (x: number, z: number, h?: number) => [number, number, number];
  inMap: (y: number) => boolean;
  visible: (x: number, y: number, t: number) => boolean;
  line: (pts: Pt[], style: (hidden: boolean) => void, drawHidden?: boolean) => void;
}
interface Layout {
  free: (x0: number, y0: number, x1: number, y1: number) => boolean;
  reserve: (x0: number, y0: number, x1: number, y1: number) => void;
  haloText: (s: string, x: number, y: number, px: number, color: string, w?: "bold" | "normal" | "italic" | "bold italic", rot?: number, halo?: string) => void;
  textBox: (s: string, x: number, y: number, px: number) => readonly [number, number, number, number];
  place: (s: string, sub: string | null, x: number, z: number, px: number, color: string, dy?: number, h?: number) => void;
}

const markClock = (k: Clock, n: string) => {
  const t = performance.now();
  k.marks.push(n + " " + Math.round(t - k.tm));
  k.tm = t;
  k.tp = t;
};
const resumeClock = (k: Clock) => {
  const t = performance.now();
  k.paused += t - k.tp;
  k.tm += t - k.tp;
};
/** Hands the thread back mid-stage without counting the wait as work. */
function* breather(c: Base): Generator<void> {
  c.clock.tp = performance.now();
  yield;
  resumeClock(c.clock);
}

function sortedDownhill(f: WorldFeatures): PisteData[] {
  const order: Difficulty[] = ["novice", "easy", "intermediate", "advanced", "expert"];
  const downhill = f.pistes.filter((p) => (p.type === "downhill" || p.type === "snow_park") && p.points.length >= 2);
  return downhill.sort((a, b) => order.indexOf(a.difficulty) - order.indexOf(b.difficulty));
}

function* slopeMapSteps(canvas: HTMLCanvasElement, inp: SlopeMapInput): Generator<void, number> {
  const t0 = performance.now();
  const { hf, f, scale } = inp;
  const cw = Math.round(SM_W * scale),
    ch = Math.round(SM_H * scale);
  if (canvas.width !== cw || canvas.height !== ch) {
    canvas.width = cw;
    canvas.height = ch;
  }
  const g = canvas.getContext("2d")!;
  g.setTransform(scale, 0, 0, scale, 0, 0);
  g.clearRect(0, 0, SM_W, SM_H);
  const half = hf.half;
  const clock: Clock = { tp: 0, tm: performance.now(), paused: 0, marks: [] };
  const c: Base = { inp, g, half, cellG: (2 * half) / G, clock };
  const stage = (name: string) => markClock(clock, name);

  const mpx = drawMask(c);
  stage("mask");
  yield;
  resumeClock(clock);
  const grid = yield* shadeGrid(c, mpx);
  stage("grid");
  yield;
  resumeClock(clock);
  const raster = yield* rasterTerrain(c, grid);
  stage("raster");
  yield;
  resumeClock(clock);
  drawSkyAndTerrain(c, raster);
  stage("blit");
  yield;
  resumeClock(clock);
  const ink = makeInk(c, raster);
  yield* drawTrees(c, ink, mpx);
  stage("trees");
  yield;
  resumeClock(clock);
  drawLakesRoadsBuildings(c, ink);
  stage("lakes/roads/bld");
  yield;
  resumeClock(clock);
  drawCrossCountry(c, ink);
  stage("xc");
  yield;
  resumeClock(clock);
  const downhill = sortedDownhill(f);
  drawPistes(c, ink, downhill);
  stage("pistes");
  yield;
  resumeClock(clock);
  drawLifts(c, ink);
  stage("lifts");
  yield;
  resumeClock(clock);
  const lay = makeLayout(c, ink);
  drawPlaceNames(c, ink, lay);
  const liftNo = drawLiftLabels(c, ink, lay);
  drawPisteLabels(c, ink, lay, downhill);
  stage("labels");
  yield;
  resumeClock(clock);
  drawHeader(g);
  drawFooter(g);
  drawCompassAndScale(c, ink, lay);
  drawLegend(g);
  drawLiftList(g, liftNo);
  drawBorder(g);
  stage("deco");
  yield;
  resumeClock(clock);
  drawYouAreHere(g);

  const tAll = performance.now() - t0 - clock.paused;
  console.info("[world] slope map", Math.round(tAll), "ms", clock.marks.join(", "));
  return tAll;
}

/** Where pistes (red) and lakes (blue) are, on a coarse grid over the whole world. */
function drawMask(c: Base): Uint8ClampedArray {
  const { f } = c.inp;
  const { half } = c;
  const mc = document.createElement("canvas");
  mc.width = mc.height = G;
  const mg = mc.getContext("2d", { willReadFrequently: true })!;
  mg.fillStyle = "#000";
  mg.fillRect(0, 0, G, G);
  mg.setTransform(G / (2 * half), 0, 0, G / (2 * half), G / 2, G / 2);
  mg.globalCompositeOperation = "lighter";
  mg.lineCap = mg.lineJoin = "round";
  mg.strokeStyle = "#ff0000";
  mg.fillStyle = "#ff0000";
  for (const p of f.pistes) {
    if (p.type !== "downhill" && p.type !== "snow_park") continue;
    mg.beginPath();
    p.points.forEach(([x, z], i) => (i ? mg.lineTo(x, z) : mg.moveTo(x, z)));
    if (p.area) mg.fill();
    else {
      mg.lineWidth = 42;
      mg.stroke();
    }
  }
  mg.fillStyle = "#0000ff";
  for (const l of f.lakes ?? []) {
    mg.beginPath();
    l.outline.forEach(([x, z], i) => (i ? mg.lineTo(x, z) : mg.moveTo(x, z)));
    mg.fill();
  }
  return mg.getImageData(0, 0, G, G).data;
}

/** Terrain colour per grid point: hill shading, forest, piste and lake tints. */
function* shadeGrid(c: Base, mpx: Uint8ClampedArray): Generator<void, Grid> {
  const { inp, half, cellG } = c;
  const { hf } = inp;
  const V = inp.view._;
  const cr = new Float32Array(GN * GN),
    cgr = new Float32Array(GN * GN),
    cb = new Float32Array(GN * GN);
  const hs = hf.n > 1 ? (hf.n - 1) / G : 1;
  const hn = hf.n,
    hh = hf.h;
  const hAt = (gx: number, gz: number) => {
    let ix = Math.round(gx * hs),
      iz = Math.round(gz * hs);
    ix = ix < 0 ? 0 : ix > hn - 1 ? hn - 1 : ix;
    iz = iz < 0 ? 0 : iz > hn - 1 ? hn - 1 : iz;
    return hh[iz * hn + ix];
  };
  let lx = -V.rx * 0.62 - V.fx * 0.25,
    lz = -V.rz * 0.62 - V.fz * 0.25,
    ly = 0.62;
  const ll = Math.sqrt(lx * lx + ly * ly + lz * lz);
  lx /= ll;
  ly /= ll;
  lz /= ll;
  const ny0 = 2 * cellG;
  for (let gz = 0; gz < GN; gz++) {
    const z = -half + gz * cellG;
    for (let gx = 0; gx < GN; gx++) {
      const dx = (hAt(gx + 1, gz) - hAt(gx - 1, gz)) * 2.4,
        dz = (hAt(gx, gz + 1) - hAt(gx, gz - 1)) * 2.4;
      const nl = 1 / Math.sqrt(dx * dx + ny0 * ny0 + dz * dz);
      let d = (-dx * lx + ny0 * ly - dz * lz) * nl;
      d = d < 0 ? 0 : d;
      const lit = d * (0.85 + 0.15 * d) * 1.08;
      let r = 122 + 133 * lit,
        gg = 146 + 107 * lit,
        b = 196 + 54 * lit;
      const x = -half + gx * cellG;
      const mi = ((gz < G ? gz : G - 1) * G + (gx < G ? gx : G - 1)) * 4;
      const piste = mpx[mi] / 255,
        lake = mpx[mi + 2] / 255;
      const fd = Math.min(1, inp.forest(x, z) * 1.1) * (1 - piste);
      if (fd > 0.02) {
        const k = 0.35 + 0.65 * lit;
        const cov = fd * 0.8;
        r = lerp(r, 44 * k + 34, cov);
        gg = lerp(gg, 78 * k + 42, cov);
        b = lerp(b, 70 * k + 50, cov);
      }
      if (piste > 0) {
        r += 14 * piste;
        gg += 12 * piste;
        b += 8 * piste;
      }
      if (lake > 0) {
        r = lerp(r, 196, lake);
        gg = lerp(gg, 220, lake);
        b = lerp(b, 236, lake);
      }
      const i = gz * GN + gx;
      cr[i] = r;
      cgr[i] = gg;
      cb[i] = b;
    }
    if ((gz & 63) === 63) {
      yield* breather(c);
    }
  }

  return { cr, cgr, cb };
}

/** Marches one ray per screen column across the terrain, painting the shaded colour into a buffer. */
function* rasterTerrain(c: Base, grid: Grid): Generator<void, Raster> {
  const { inp, half, cellG } = c;
  const { hf, view, scale } = inp;
  const { cr, cgr, cb } = grid;
  const V = view._;
  const RS = 0.5 * scale;
  const RW = Math.round(SM_W * RS),
    RH = Math.round(SM_BOARD_H * RS);
  const img = new ImageData(RW, RH);
  const px32 = new Uint32Array(img.data.buffer);
  const zbuf = new Float32Array(RW * RH).fill(Infinity);
  const S = view.S;
  const dt = 0.9 / (S * RS * V.se);
  const ry0 = MAP_TOP * RS;
  const haze = [227, 236, 246];
  const tNear = -half * (Math.abs(V.fx) + Math.abs(V.fz)),
    tSpan = 2 * -tNear;
  const inv = 1 / cellG;
  for (let i = 0; i < RW; i++) {
    if ((i & 127) === 127) {
      yield* breather(c);
    }
    const a = ((i + 0.5) / RS - V.ox) / S; // metres along screen-right
    const bx = a * V.rx,
      bz = a * V.rz;
    // t-range where the ray stays inside the world square
    let t0r = -Infinity,
      t1r = Infinity;
    for (const [o, d] of [
      [bx, V.fx],
      [bz, V.fz],
    ]) {
      if (Math.abs(d) < 1e-6) {
        if (Math.abs(o) > half) {
          t0r = 1;
          t1r = 0;
        }
        continue;
      }
      const ta = (-half - o) / d,
        tb = (half - o) / d;
      t0r = Math.max(t0r, Math.min(ta, tb));
      t1r = Math.min(t1r, Math.max(ta, tb));
    }
    let ybuf = RH,
      first = true;
    for (let t = t0r; t <= t1r; t += dt) {
      const x = bx + t * V.fx,
        z = bz + t * V.fz;
      const h = hf.heightAt(x, z);
      const y = (V.oy - S * (t * V.se + (h - V.h0) * V.ce)) * RS;
      if (first) {
        first = false;
        ybuf = Math.min(RH, Math.ceil(y) + 1);
      } // entering at the near edge: don't smear down
      if (y >= ybuf) continue;
      const yTop = y > 0 ? Math.ceil(y) : 0;
      if (yTop >= ybuf) continue;
      let gx = (x + half) * inv,
        gz = (z + half) * inv;
      gx = gx < 0 ? 0 : gx > G - 0.001 ? G - 0.001 : gx;
      gz = gz < 0 ? 0 : gz > G - 0.001 ? G - 0.001 : gz;
      const ix = gx | 0,
        iz = gz | 0,
        ux = gx - ix,
        uz = gz - iz;
      const k00 = iz * GN + ix,
        k01 = k00 + 1,
        k10 = k00 + GN,
        k11 = k10 + 1;
      const w00 = (1 - ux) * (1 - uz),
        w01 = ux * (1 - uz),
        w10 = (1 - ux) * uz,
        w11 = ux * uz;
      let r = cr[k00] * w00 + cr[k01] * w01 + cr[k10] * w10 + cr[k11] * w11;
      let gg = cgr[k00] * w00 + cgr[k01] * w01 + cgr[k10] * w10 + cgr[k11] * w11;
      let b = cb[k00] * w00 + cb[k01] * w01 + cb[k10] * w10 + cb[k11] * w11;
      let hz = (t - tNear) / tSpan;
      hz = hz < 0 ? 0 : hz > 1 ? 1 : hz;
      hz = hz * hz * 0.5;
      const e = half - Math.max(Math.abs(x), Math.abs(z));
      if (e < EDGE) hz = Math.max(hz, 1 - (e / EDGE) * (e / EDGE) * (3 - (2 * e) / EDGE));
      r = lerp(r, haze[0], hz);
      gg = lerp(gg, haze[1], hz);
      b = lerp(b, haze[2], hz);
      const c = (0xff000000 | ((b > 255 ? 255 : b) << 16) | ((gg > 255 ? 255 : gg) << 8) | (r > 255 ? 255 : r)) >>> 0;
      for (let j = yTop; j < ybuf; j++) {
        const o = j * RW + i;
        px32[o] = c;
        zbuf[o] = t;
      }
      ybuf = yTop;
      if (ybuf <= ry0) break;
    }
  }

  return { zbuf, img, RW, RH, RS };
}

function drawSkyAndTerrain(c: Base, r: Raster): void {
  const { g } = c;
  const { img, RW, RH } = r;
  const sky = g.createLinearGradient(0, MAP_TOP, 0, MAP_TOP + 520);
  sky.addColorStop(0, "#5f8fc9");
  sky.addColorStop(0.55, "#a9c6e6");
  sky.addColorStop(1, "#e3edf7");
  g.fillStyle = sky;
  g.fillRect(0, MAP_TOP, SM_W, MAP_BOT - MAP_TOP);
  for (const [base, amp, col, seed] of [
    [MAP_TOP + 250, 60, "rgba(160,184,214,0.85)", 1.3],
    [MAP_TOP + 300, 44, "rgba(186,205,228,0.95)", 2.7],
  ] as const) {
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(0, MAP_BOT);
    for (let x = 0; x <= SM_W; x += 16) {
      const y = base - amp * (0.55 * Math.sin(x * 0.0021 + seed) + 0.3 * Math.sin(x * 0.0057 + seed * 2) + 0.15 * Math.sin(x * 0.013 + seed * 3) + 0.4);
      g.lineTo(x, y);
    }
    g.lineTo(SM_W, MAP_BOT);
    g.fill();
  }
  const rc = document.createElement("canvas");
  rc.width = RW;
  rc.height = RH;
  rc.getContext("2d")!.putImageData(img, 0, 0);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = "high";
  g.drawImage(rc, 0, 0, RW, RH, 0, 0, SM_W, SM_BOARD_H);
}

/** Projection, terrain occlusion test and the occlusion-aware polyline stroker the overlays share. */
function makeInk(c: Base, r: Raster): Ink {
  const { g } = c;
  const { zbuf, RW, RH, RS } = r;
  const visible = (x: number, y: number, t: number): boolean => {
    const i = Math.floor(x * RS),
      j = Math.floor(y * RS);
    if (i < 0 || j < 0 || i >= RW || j >= RH) return false;
    const o = j * RW + i;
    const zb = Math.max(zbuf[o], j + 1 < RH ? zbuf[o + RW] : 0, j + 2 < RH ? zbuf[o + 2 * RW] : 0);
    return t <= zb + 45;
  };
  const P = (x: number, z: number, h?: number) => c.inp.view.project(x, z, h);
  const inMap = (y: number) => y > MAP_TOP + 4 && y < MAP_BOT - 2;

  const line = (pts: Pt[], style: (hidden: boolean) => void, drawHidden = true) => {
    if (pts.length < 2) return;
    const q: [number, number, boolean][] = [];
    for (let k = 1; k < pts.length; k++) {
      const [x0, z0] = pts[k - 1],
        [x1, z1] = pts[k];
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 12));
      for (let s = k === 1 ? 0 : 1; s <= n; s++) {
        const x = lerp(x0, x1, s / n),
          z = lerp(z0, z1, s / n);
        const [sx, sy, t] = P(x, z);
        q.push([sx, sy, visible(sx, sy, t)]);
      }
    }
    let k = 0;
    while (k < q.length - 1) {
      const hid = !q[k][2];
      let e = k + 1;
      while (e < q.length - 1 && !q[e][2] === hid) e++;
      if (!hid || drawHidden) {
        g.beginPath();
        g.moveTo(q[k][0], q[k][1]);
        for (let m = k + 1; m <= e; m++) g.lineTo(q[m][0], q[m][1]);
        style(hid);
        g.stroke();
        g.setLineDash([]);
        g.globalAlpha = 1;
      }
      k = e;
    }
  };
  return { P, inMap, visible, line };
}

/** Scatters little snowy fir sprites over the forested, visible ground. */
function* drawTrees(c: Base, ink: Ink, mpx: Uint8ClampedArray): Generator<void> {
  const { g, half, cellG, inp } = c;
  const { scale, view } = inp;
  const S = view.S;
  const { P, inMap, visible } = ink;
  let seed = 12345;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const step = 24;
  const TW = Math.round(SM_W * scale),
    TH = Math.round(SM_BOARD_H * scale);
  const timg = new ImageData(TW, TH);
  const tpx = new Uint32Array(timg.data.buffer);
  const ts = Math.max(3.2, S * 9) * scale;
  const pal = [0xff3a5a2f, 0xff2c4822, 0xfff7f3ee, 0xffe6d6c6];
  const trees: number[] = [];
  let rowsN = 0;
  for (let z = -half + step; z < half - step; z += step) {
    if (++rowsN % 60 === 0) {
      yield* breather(c);
    }
    for (let x = -half + step; x < half - step; x += step) {
      const jx = x + (rnd() - 0.5) * step,
        jz = z + (rnd() - 0.5) * step;
      const r1 = rnd(),
        r2 = rnd();
      const gx = Math.min(G - 1, ((jx + half) / cellG) | 0),
        gz = Math.min(G - 1, ((jz + half) / cellG) | 0);
      if (mpx[(gz * G + gx) * 4] > 60 || mpx[(gz * G + gx) * 4 + 2] > 60) continue;
      if (half - Math.max(Math.abs(jx), Math.abs(jz)) < EDGE) continue;
      const d = inp.forest(jx, jz);
      if (r1 > d * 0.9) continue;
      const [sx, sy, t] = P(jx, jz);
      if (!inMap(sy - 12) || !visible(sx, sy, t)) continue;
      trees.push(t, sx * scale, sy * scale, ts * (0.75 + r2 * 0.55));
    }
  }
  yield* breather(c);
  const idx = Array.from({ length: trees.length / 4 }, (_, i) => i).sort((a, b) => trees[b * 4] - trees[a * 4]);
  for (const k of idx) {
    const cx = trees[k * 4 + 1],
      by = Math.round(trees[k * 4 + 2]),
      s2 = trees[k * 4 + 3];
    const th = Math.max(4, Math.round(s2 * 2.1)),
      hw = s2 * 0.62;
    for (let r = 0; r < th; r++) {
      const yy = by - th + r;
      if (yy < 0 || yy >= TH) continue;
      const fr = (r + 1) / th;
      const tier = fr > 0.66 ? (fr - 0.66) / 0.34 : fr > 0.33 ? ((fr - 0.33) / 0.33) * 0.8 + 0.1 : (fr / 0.33) * 0.7;
      const w = hw * (0.25 + 0.75 * fr) * (0.8 + 0.2 * tier);
      const x0 = Math.max(0, Math.round(cx - w)),
        x1 = Math.min(TW - 1, Math.round(cx + w));
      const snow = fr < 0.28 || (tier < 0.18 && fr > 0.3);
      const row = yy * TW;
      for (let xx = x0; xx <= x1; xx++) tpx[row + xx] = pal[(snow ? 2 : 0) + (xx > cx ? 1 : 0)];
    }
  }
  const tc = document.createElement("canvas");
  tc.width = TW;
  tc.height = TH;
  tc.getContext("2d")!.putImageData(timg, 0, 0);
  g.drawImage(tc, 0, 0, TW, TH, 0, 0, SM_W, SM_BOARD_H);
}

function drawLakesRoadsBuildings(c: Base, ink: Ink): void {
  const { g, inp } = c;
  const { f, hf, view } = inp;
  const V = view._;
  const S = view.S;
  const { P, inMap, visible, line } = ink;
  g.lineCap = g.lineJoin = "round";

  for (const l of f.lakes ?? []) {
    if (l.area < 1500) continue;
    g.beginPath();
    let any = false;
    for (const [x, z] of l.outline) {
      const [sx, sy] = P(x, z, l.level);
      if (!any) {
        g.moveTo(sx, sy);
        any = true;
      } else g.lineTo(sx, sy);
    }
    g.closePath();
    g.fillStyle = "rgba(188,214,234,0.9)";
    g.fill();
    g.strokeStyle = "rgba(90,130,170,0.55)";
    g.lineWidth = 1.2;
    g.stroke();
  }
  for (const r of f.roads) {
    if (r.kind !== "main" && r.kind !== "street") continue;
    line(
      r.points,
      () => {
        g.strokeStyle = r.kind === "main" ? "#c9a46a" : "#b9b2a6";
        g.lineWidth = r.kind === "main" ? 3 : 1.6;
      },
      false,
    );
  }
  {
    const bl = f.buildings
      .map((b) => {
        let cx = 0,
          cz = 0;
        for (const [x, z] of b.points) {
          cx += x;
          cz += z;
        }
        cx /= b.points.length;
        cz /= b.points.length;
        return { b, t: cx * V.fx + cz * V.fz, cx, cz };
      })
      .sort((a, b) => b.t - a.t);
    const roofs = ["#8a3b2e", "#5b4a3f", "#6c2f2a", "#3d4a5a", "#7a5a3a"];
    for (const { b, cx, cz } of bl) {
      const h0 = hf.heightAt(cx, cz);
      const [sx, sy, t] = P(cx, cz, h0);
      if (!inMap(sy) || !visible(sx, sy, t)) continue;
      const up = Math.max(2, Math.min(14, b.height * 1.4)) * S * V.ce;
      const foot = b.points.map(([x, z]) => P(x, z, h0));
      g.beginPath();
      foot.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
      g.fillStyle = "#6d6258";
      g.fill();
      g.beginPath();
      foot.forEach(([x, y], i) => (i ? g.lineTo(x, y - up) : g.moveTo(x, y - up)));
      g.closePath();
      g.fillStyle = "#f4f6f9";
      g.fill();
      g.strokeStyle = roofs[(b.id.length + b.points.length) % roofs.length];
      g.lineWidth = 1;
      g.stroke();
    }
  }
}

function drawCrossCountry(c: Base, ink: Ink): void {
  const { g } = c;
  const { xc } = c.inp;
  const { line } = ink;
  for (const tr of xc) {
    const pts: Pt[] = [];
    for (let i = 0; i < tr.xs.length; i += 2) pts.push([tr.xs[i], tr.zs[i]]);
    line(
      pts,
      (hid) => {
        g.strokeStyle = tr.lit ? "#ef7d00" : "#7a55b0";
        g.lineWidth = tr.lit ? 2.6 : 1.8;
        g.setLineDash(tr.lit ? [8, 5] : [4, 5]);
        if (hid) g.globalAlpha = 0.35;
      },
      false,
    );
  }
}

function drawPistes(c: Base, ink: Ink, downhill: PisteData[]): void {
  const { g } = c;
  const { line } = ink;
  for (const p of downhill) {
    const pts = p.area ? [...p.points, p.points[0]] : p.points;
    if (p.area) continue;
    line(
      pts,
      (hid) => {
        g.strokeStyle = "rgba(255,255,255,0.9)";
        g.lineWidth = transfer(p) ? 4.5 : 8;
        if (hid) g.globalAlpha = 0;
      },
      false,
    );
    line(pts, (hid) => {
      g.strokeStyle = col(p.difficulty);
      g.lineWidth = transfer(p) ? 2.4 : 5;
      if (transfer(p)) g.setLineDash([9, 6]);
      if (hid) {
        g.globalAlpha = 0.45;
        g.setLineDash([6, 7]);
        g.lineWidth = 3;
      }
    });
  }
}

function drawLifts(c: Base, ink: Ink): void {
  const { g } = c;
  const { f } = c.inp;
  const { P, visible, line } = ink;
  for (const l of f.lifts) {
    if (l.type === "magic_carpet") {
      line(l.points, () => {
        g.strokeStyle = "#3a3a3a";
        g.lineWidth = 2;
      });
      continue;
    }
    const [x0, z0] = l.points[0],
      [x1, z1] = l.points[l.points.length - 1];
    const a = P(x0, z0),
      b = P(x1, z1);
    const hid = !visible(a[0], a[1], a[2]) && !visible(b[0], b[1], b[2]);
    g.globalAlpha = hid ? 0.4 : 1;
    g.strokeStyle = "rgba(255,255,255,0.85)";
    g.lineWidth = l.type === "gondola" ? 7 : isBig(l) ? 6 : 4.5;
    g.beginPath();
    g.moveTo(a[0], a[1]);
    g.lineTo(b[0], b[1]);
    g.stroke();
    g.strokeStyle = "#1b1f26";
    g.lineWidth = l.type === "gondola" ? 3.6 : isBig(l) ? 3 : 2;
    if (!isBig(l)) g.setLineDash([10, 4]);
    g.beginPath();
    g.moveTo(a[0], a[1]);
    g.lineTo(b[0], b[1]);
    g.stroke();
    g.setLineDash([]);
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]),
      ux = (b[0] - a[0]) / L,
      uy = (b[1] - a[1]) / L;
    if (l.type === "gondola") {
      g.fillStyle = "#c4161c";
      for (let s = 30; s < L - 20; s += 46) {
        const cx = a[0] + ux * s,
          cy = a[1] + uy * s;
        g.fillRect(cx - 4, cy + 2, 8, 7);
        g.fillRect(cx - 0.6, cy, 1.2, 3);
      }
    } else if (l.type === "chair_lift") {
      g.strokeStyle = "#1b1f26";
      g.lineWidth = 1.6;
      g.beginPath();
      for (let s = 24; s < L - 16; s += 30) {
        const cx = a[0] + ux * s,
          cy = a[1] + uy * s;
        g.moveTo(cx - uy * 5, cy + ux * 5);
        g.lineTo(cx + uy * 5, cy - ux * 5);
      }
      g.stroke();
    }
    for (const [sx, sy] of [a, b]) {
      g.beginPath();
      g.arc(sx, sy, isBig(l) ? 6 : 4.5, 0, Math.PI * 2);
      g.fillStyle = "#fff";
      g.fill();
      g.lineWidth = 2.2;
      g.strokeStyle = "#1b1f26";
      g.stroke();
    }
    g.globalAlpha = 1;
  }
}

/** Label placement: remembers every box already taken so names do not overlap. */
function makeLayout(c: Base, ink: Ink): Layout {
  const { g, inp } = c;
  const S = inp.view.S;
  const { P } = ink;
  const boxes: [number, number, number, number][] = [];
  const free = (x0: number, y0: number, x1: number, y1: number) => {
    if (y0 < MAP_TOP + 6 || y1 > MAP_BOT - 6 || x0 < 8 || x1 > SM_W - 8) return false;
    for (const b of boxes) if (x0 < b[2] && x1 > b[0] && y0 < b[3] && y1 > b[1]) return false;
    return true;
  };
  const reserve = (x0: number, y0: number, x1: number, y1: number) => boxes.push([x0, y0, x1, y1]);
  reserve(LEG.x - 6, LEG.y - 6, LEG.x + LEG.w + 6, LEG.y + LEG.h + 6);
  reserve(NA.x - 60, NA.y - 70, SM_W, NA.y + 70);
  reserve(SM_W - 44 - scaleBarMetres(S) * S - 20, NA.y + 70, SM_W, NA.y + 132);
  const haloText = (
    s: string,
    x: number,
    y: number,
    px: number,
    color: string,
    w: "bold" | "normal" | "italic" | "bold italic" = "bold",
    rot = 0,
    halo = "rgba(255,255,255,0.92)",
  ) => {
    g.save();
    g.translate(x, y);
    if (rot) g.rotate(rot);
    g.font = font(px, w);
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineJoin = "round";
    g.strokeStyle = halo;
    g.lineWidth = Math.max(3, px * 0.28);
    g.strokeText(s, 0, 0);
    g.fillStyle = color;
    g.fillText(s, 0, 0);
    g.restore();
  };
  const textBox = (s: string, x: number, y: number, px: number) => {
    g.font = font(px);
    const w = g.measureText(s).width + 8;
    return [x - w / 2, y - px * 0.65, x + w / 2, y + px * 0.65] as const;
  };

  const place = (s: string, sub: string | null, x: number, z: number, px: number, color: string, dy = 0, h?: number) => {
    const [sx, sy0] = P(x, z, h);
    const sy = sy0 + dy;
    const b = textBox(s, sx, sy, px);
    reserve(b[0], b[1], b[2], b[3] + (sub ? px * 0.9 : 0));
    haloText(s, sx, sy, px, color);
    if (sub) haloText(sub, sx, sy + px * 0.95, px * 0.62, color, "bold italic");
  };
  return { free, reserve, haloText, textBox, place };
}

function drawPlaceNames(c: Base, ink: Ink, lay: Layout): void {
  const { g, half, inp } = c;
  const { hf, f } = inp;
  const { P, inMap } = ink;
  const { free, reserve, haloText, textBox, place } = lay;
  let best = -Infinity,
    bx = 0,
    bz = 0;
  for (let i = 0; i < hf.h.length; i++)
    if (hf.h[i] > best) {
      best = hf.h[i];
      bx = -half + (i % hf.n) * hf.cell;
      bz = -half + Math.floor(i / hf.n) * hf.cell;
    }
  {
    const [sx, sy] = P(bx, bz);
    g.fillStyle = "#1b1f26";
    g.beginPath();
    g.moveTo(sx, sy - 13);
    g.lineTo(sx - 10, sy + 4);
    g.lineTo(sx + 10, sy + 4);
    g.closePath();
    g.fill();
    g.fillStyle = "#fff";
    g.beginPath();
    g.moveTo(sx, sy - 7);
    g.lineTo(sx - 4.5, sy + 0.5);
    g.lineTo(sx + 4.5, sy + 0.5);
    g.closePath();
    g.fill();
    reserve(sx - 12, sy - 14, sx + 12, sy + 6);
    place("LEVITUNTURI", `${Math.round(best)} m`, bx, bz, 26, "#13233f", -44);
  }
  const spawn = (id: string) => f.spawns.find((s) => s.id === id);
  const vil = spawn("village"),
    front = spawn("frontslope");
  if (vil) place("SIRKKA", "Levin kylä · Levi village", vil.x, vil.z, 30, "#13233f", 46);
  if (front) place("ETURINNE", "Front Slope", front.x + 260, front.z + 300, 22, "#13233f", -10);
  for (const l of f.lakes ?? []) {
    if (l.area < 40000 || !/[a-zäö]/.test(l.name) || /^(Lake|Pond|River)$/.test(l.name)) continue;
    let cx = 0,
      cz = 0;
    for (const [x, z] of l.outline) {
      cx += x;
      cz += z;
    }
    cx /= l.outline.length;
    cz /= l.outline.length;
    const [sx, sy] = P(cx, cz, l.level);
    if (!inMap(sy) || sx < 30 || sx > SM_W - 30) continue;
    const b = textBox(l.name, sx, sy, 17);
    if (!free(b[0], b[1], b[2], b[3])) continue;
    reserve(b[0], b[1], b[2], b[3]);
    haloText(l.name, sx, sy, 17, "#2a5d8f", "bold italic", 0, "rgba(235,244,252,0.85)");
  }
}

/** Names the big lifts along their line and numbers the small ones. Returns the numbering. */
function drawLiftLabels(c: Base, ink: Ink, lay: Layout): Map<LiftData, number> {
  const { g } = c;
  const { f } = c.inp;
  const { P } = ink;
  const { free, reserve, haloText } = lay;
  const liftNo = new Map<LiftData, number>();
  const smallLifts = f.lifts.filter((l) => !isBig(l) && l.type !== "magic_carpet");
  smallLifts.sort((a, b) => P(...a.points[0])[0] - P(...b.points[0])[0]).forEach((l, i) => liftNo.set(l, i + 1));
  for (const l of f.lifts) {
    const a = P(...l.points[0]),
      b = P(...l.points[l.points.length - 1]);
    if (isBig(l)) {
      let ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      if (ang > Math.PI / 2) ang -= Math.PI;
      else if (ang < -Math.PI / 2) ang += Math.PI;
      const name = l.name.replace(/ tuolihissi$/, " Chair");
      for (const fr of [0.5, 0.38, 0.62, 0.28, 0.72]) {
        const mx = lerp(a[0], b[0], fr),
          my = lerp(a[1], b[1], fr);
        const nx = -Math.sin(ang) * 13,
          ny = Math.cos(ang) * 13;
        const tx = mx - nx,
          ty = my - ny;
        g.font = font(17);
        const w = g.measureText(name).width + 6;
        const ex = (Math.abs(Math.cos(ang)) * w) / 2 + 10,
          ey = (Math.abs(Math.sin(ang)) * w) / 2 + 10;
        if (!free(tx - ex, ty - ey, tx + ex, ty + ey)) continue;
        reserve(tx - ex, ty - ey, tx + ex, ty + ey);
        haloText(name, tx, ty, 17, "#1b1f26", "bold", ang);
        break;
      }
    } else if (liftNo.has(l)) {
      const n = String(liftNo.get(l));
      for (const fr of [0.82, 0.7, 0.92, 0.58]) {
        const bx2 = lerp(a[0], b[0], fr) + 12,
          by2 = lerp(a[1], b[1], fr) - 12;
        if (!free(bx2 - 12, by2 - 11, bx2 + 12, by2 + 11)) continue;
        reserve(bx2 - 12, by2 - 11, bx2 + 12, by2 + 11);
        g.fillStyle = "#1b1f26";
        g.fillRect(bx2 - 11, by2 - 10, 22, 20);
        g.strokeStyle = "#fff";
        g.lineWidth = 1.5;
        g.strokeRect(bx2 - 11, by2 - 10, 22, 20);
        g.font = font(13);
        g.fillStyle = "#ffd34a";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(n, bx2, by2 + 1);
        break;
      }
    }
  }
  return liftNo;
}

function drawPisteLabels(c: Base, ink: Ink, lay: Layout, downhill: PisteData[]): void {
  const { g } = c;
  const { P, visible } = ink;
  const { free, reserve, haloText, textBox } = lay;
  const runs = downhill.filter((p) => !p.area && !transfer(p) && len(p.points) >= 260);
  const runPos = runs
    .map((p) => {
      const m = p.points[Math.floor(p.points.length / 2)];
      return { p, x: P(m[0], m[1])[0] };
    })
    .sort((a, b) => a.x - b.x);
  let num = 0;
  const named: { s: string; p: PisteData }[] = [];
  for (const { p } of runPos) {
    const L = len(p.points);
    let placed = false;
    for (const fr of [0.5, 0.4, 0.6, 0.3, 0.7, 0.22, 0.78]) {
      let acc = 0,
        at: Pt = p.points[0];
      for (let k = 1; k < p.points.length; k++) {
        const d = Math.hypot(p.points[k][0] - p.points[k - 1][0], p.points[k][1] - p.points[k - 1][1]);
        if (acc + d >= fr * L) {
          const u = (fr * L - acc) / d;
          at = [lerp(p.points[k - 1][0], p.points[k][0], u), lerp(p.points[k - 1][1], p.points[k][1], u)];
          break;
        }
        acc += d;
      }
      const [sx, sy, t] = P(at[0], at[1]);
      if (!visible(sx, sy, t) || !free(sx - 13, sy - 13, sx + 13, sy + 13)) continue;
      reserve(sx - 13, sy - 13, sx + 13, sy + 13);
      num++;
      g.beginPath();
      g.arc(sx, sy, 12, 0, Math.PI * 2);
      g.fillStyle = col(p.difficulty);
      g.fill();
      g.lineWidth = 2.4;
      g.strokeStyle = "#fff";
      g.stroke();
      g.font = font(num > 9 ? 13 : 15);
      g.fillStyle = "#fff";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(String(num), sx, sy + 1);
      if (p.name) named.push({ s: p.name, p });
      placed = true;
      break;
    }
    void placed;
  }
  const seenNames = new Set<string>();
  for (const p of downhill) {
    if (!p.name || transfer(p) || seenNames.has(p.name)) continue;
    const m = p.points[Math.floor(p.points.length / 2)];
    const [sx, sy, t] = P(m[0], m[1]);
    if (!visible(sx, sy, t)) continue;
    for (const [dx, dy] of [
      [0, -22],
      [0, 22],
      [70, 0],
      [-70, 0],
    ]) {
      const b = textBox(p.name, sx + dx, sy + dy, 15);
      if (!free(b[0], b[1], b[2], b[3])) continue;
      reserve(b[0], b[1], b[2], b[3]);
      haloText(p.name, sx + dx, sy + dy, 15, col(p.difficulty), "bold italic");
      seenNames.add(p.name);
      break;
    }
  }
  void named;
}

function drawHeader(g: CanvasRenderingContext2D): void {
  const hg = g.createLinearGradient(0, 0, 0, HEAD);
  hg.addColorStop(0, "#0b2347");
  hg.addColorStop(1, "#13336a");
  g.fillStyle = hg;
  g.fillRect(0, 0, SM_W, HEAD);
  g.fillStyle = "#c8102e";
  g.fillRect(0, HEAD - 8, SM_W, 8);
  g.fillStyle = "#ffd34a";
  g.fillRect(0, HEAD - 11, SM_W, 3);
  g.textBaseline = "alphabetic";
  g.textAlign = "left";
  g.fillStyle = "#fff";
  g.font = font(92);
  g.fillText("LEVI", 48, 100);
  const lw = g.measureText("LEVI").width;
  g.fillStyle = "#ffd34a";
  g.fillRect(48 + lw + 26, 30, 4, 74);
  g.fillStyle = "#fff";
  g.font = font(46);
  g.fillText("RINNEKARTTA", 48 + lw + 54, 70);
  g.font = font(28, "normal");
  g.fillStyle = "#b9cdee";
  g.fillText("SLOPE MAP  ·  PISTENKARTE", 48 + lw + 56, 106);
  g.textAlign = "right";
  g.fillStyle = "#fff";
  g.font = font(30);
  g.fillText("Levitunturi 531 m", SM_W - 48, 62);
  g.font = font(22, "normal");
  g.fillStyle = "#b9cdee";
  g.fillText("Sirkka · Kittilä · Lappi / Lapland", SM_W - 48, 98);
}

function drawFooter(g: CanvasRenderingContext2D): void {
  g.fillStyle = "#0b2347";
  g.fillRect(0, MAP_BOT, SM_W, FOOT);
  g.font = font(15, "normal");
  g.fillStyle = "#b9cdee";
  g.textBaseline = "middle";
  g.textAlign = "left";
  g.fillText(
    "Maasto / Terrain © Maanmittauslaitos (NLS Finland) CC BY 4.0  ·  Rinteet & hissit / Pistes & lifts © OpenStreetMap contributors (ODbL)",
    24,
    MAP_BOT + FOOT / 2,
  );
  g.textAlign = "right";
  g.fillText("Kartta ei ole mittakaavassa · Panorama not to scale", SM_W - 24, MAP_BOT + FOOT / 2);
}

function drawCompassAndScale(c: Base, ink: Ink, lay: Layout): void {
  const { g } = c;
  const S = c.inp.view.S;
  const { P } = ink;
  const { haloText } = lay;
  const n0 = P(0, 0, 300),
    n1 = P(0, -100, 300);
  let nx = n1[0] - n0[0],
    ny = n1[1] - n0[1];
  const nl = Math.hypot(nx, ny);
  nx /= nl;
  ny /= nl;
  const { x, y } = NA;
  g.beginPath();
  g.arc(x, y, 50, 0, Math.PI * 2);
  g.fillStyle = "rgba(255,255,255,0.9)";
  g.fill();
  g.lineWidth = 3;
  g.strokeStyle = "#13233f";
  g.stroke();
  const px2 = -ny,
    py2 = nx;
  g.beginPath();
  g.moveTo(x + nx * 40, y + ny * 40);
  g.lineTo(x + px2 * 13, y + py2 * 13);
  g.lineTo(x - nx * 14, y - ny * 14);
  g.closePath();
  g.fillStyle = "#c8102e";
  g.fill();
  g.beginPath();
  g.moveTo(x + nx * 40, y + ny * 40);
  g.lineTo(x - px2 * 13, y - py2 * 13);
  g.lineTo(x - nx * 14, y - ny * 14);
  g.closePath();
  g.fillStyle = "#13233f";
  g.fill();
  haloText("N", x + nx * 62, y + ny * 62, 24, "#13233f");
  // scale: horizontal metres are exact in this projection
  const m = scaleBarMetres(S),
    wpx = m * S;
  const sx = SM_W - 44 - wpx,
    sy = y + 104;
  g.fillStyle = "rgba(255,255,255,0.9)";
  rr(g, sx - 14, sy - 30, wpx + 28, 52, 8);
  g.fill();
  for (let k = 0; k < 4; k++) {
    g.fillStyle = k % 2 ? "#fff" : "#13233f";
    g.fillRect(sx + (k * wpx) / 4, sy, wpx / 4, 9);
  }
  g.strokeStyle = "#13233f";
  g.lineWidth = 1.5;
  g.strokeRect(sx, sy, wpx, 9);
  g.font = font(15);
  g.fillStyle = "#13233f";
  g.textBaseline = "alphabetic";
  g.textAlign = "left";
  g.fillText("0", sx - 3, sy - 8);
  g.textAlign = "right";
  g.fillText(`${m} m`, sx + wpx + 4, sy - 8);
  g.font = font(12, "italic");
  g.textAlign = "center";
  g.fillStyle = "#4a5a72";
  g.fillText("vaakasuunnassa / horizontal", sx + wpx / 2, sy - 8);
}

function drawLegend(g: CanvasRenderingContext2D): void {
  const { x, y, w, h } = LEG;
  g.fillStyle = "rgba(255,255,255,0.93)";
  rr(g, x, y, w, h, 12);
  g.fill();
  g.strokeStyle = "#13233f";
  g.lineWidth = 2.5;
  rr(g, x, y, w, h, 12);
  g.stroke();
  g.fillStyle = "#13233f";
  rr(g, x, y, w, 36, 12);
  g.fill();
  g.fillRect(x, y + 20, w, 16);
  g.font = font(19);
  g.fillStyle = "#fff";
  g.textAlign = "left";
  g.textBaseline = "middle";
  g.fillText("SELITE · LEGEND", x + 16, y + 19);
  let yy = y + 58;
  g.textBaseline = "middle";
  for (const [d, fi, en] of DIFF_FI) {
    g.lineCap = "round";
    g.strokeStyle = "#fff";
    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(x + 20, yy);
    g.lineTo(x + 66, yy);
    g.stroke();
    g.strokeStyle = col(d);
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(x + 20, yy);
    g.lineTo(x + 66, yy);
    g.stroke();
    g.font = font(17);
    g.fillStyle = "#13233f";
    g.fillText(fi, x + 80, yy);
    const fw = g.measureText(fi).width;
    g.font = font(15, "italic");
    g.fillStyle = "#4a5a72";
    g.fillText(" / " + en, x + 80 + fw, yy);
    yy += 30;
  }
  let y2 = y + 58;
  const cx = x + 268;
  const sym = (draw: () => void, fi: string, en: string) => {
    draw();
    g.font = font(15);
    g.fillStyle = "#13233f";
    g.textAlign = "left";
    g.fillText(fi, cx + 56, y2 - 7);
    g.font = font(13, "italic");
    g.fillStyle = "#4a5a72";
    g.fillText(en, cx + 56, y2 + 9);
    y2 += 38;
  };
  sym(
    () => {
      g.strokeStyle = "#1b1f26";
      g.lineWidth = 3.6;
      g.beginPath();
      g.moveTo(cx, y2);
      g.lineTo(cx + 44, y2);
      g.stroke();
      g.fillStyle = "#c4161c";
      g.fillRect(cx + 18, y2 + 2, 8, 7);
    },
    "Gondolihissi",
    "Gondola",
  );
  sym(
    () => {
      g.strokeStyle = "#1b1f26";
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(cx, y2);
      g.lineTo(cx + 44, y2);
      g.moveTo(cx + 16, y2 - 5);
      g.lineTo(cx + 16, y2 + 5);
      g.moveTo(cx + 30, y2 - 5);
      g.lineTo(cx + 30, y2 + 5);
      g.stroke();
    },
    "Tuolihissi",
    "Chairlift",
  );
  sym(
    () => {
      g.strokeStyle = "#1b1f26";
      g.lineWidth = 2;
      g.setLineDash([10, 4]);
      g.beginPath();
      g.moveTo(cx, y2);
      g.lineTo(cx + 44, y2);
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = "#1b1f26";
      g.fillRect(cx + 34, y2 - 20, 18, 16);
      g.font = font(11);
      g.fillStyle = "#ffd34a";
      g.textAlign = "center";
      g.fillText("1", cx + 43, y2 - 11);
    },
    "Ankkuri- / sompahissi",
    "T-bar / platter lift",
  );
  sym(
    () => {
      g.strokeStyle = "#ef7d00";
      g.lineWidth = 2.6;
      g.setLineDash([8, 5]);
      g.beginPath();
      g.moveTo(cx, y2);
      g.lineTo(cx + 44, y2);
      g.stroke();
      g.setLineDash([]);
    },
    "Valaistu latu",
    "Lit cross-country trail",
  );
  sym(
    () => {
      g.strokeStyle = "#1f5fd1";
      g.lineWidth = 2.4;
      g.setLineDash([9, 6]);
      g.beginPath();
      g.moveTo(cx, y2);
      g.lineTo(cx + 44, y2);
      g.stroke();
      g.setLineDash([]);
    },
    "Siirtymäreitti",
    "Connecting route",
  );
  yy += 8;
  g.beginPath();
  g.arc(x + 43, yy, 12, 0, Math.PI * 2);
  g.fillStyle = "#1f5fd1";
  g.fill();
  g.lineWidth = 2.4;
  g.strokeStyle = "#fff";
  g.stroke();
  g.font = font(14);
  g.fillStyle = "#fff";
  g.textAlign = "center";
  g.fillText("7", x + 43, yy + 1);
  g.textAlign = "left";
  g.font = font(15);
  g.fillStyle = "#13233f";
  g.fillText("Rinteen numero", x + 80, yy - 7);
  g.font = font(13, "italic");
  g.fillStyle = "#4a5a72";
  g.fillText("Piste number", x + 80, yy + 9);
  yy += 40;
  drawPin(g, x + 43, yy + 14, 0.62);
  g.textAlign = "left";
  g.font = font(15);
  g.fillStyle = "#c8102e";
  g.fillText("Olet tässä", x + 80, yy - 7);
  g.font = font(13, "italic");
  g.fillStyle = "#4a5a72";
  g.fillText("You are here", x + 80, yy + 9);
}

function drawLiftList(g: CanvasRenderingContext2D, liftNo: Map<LiftData, number>): void {
  const list = [...liftNo.entries()].sort((a, b) => a[1] - b[1]);
  const cols = 2,
    rowsN = Math.ceil(list.length / cols);
  const bw = 520,
    bh = 44 + rowsN * 21;
  const x = 26,
    y = MAP_TOP + 22;
  g.fillStyle = "rgba(255,255,255,0.88)";
  rr(g, x, y, bw, bh, 10);
  g.fill();
  g.strokeStyle = "#13233f";
  g.lineWidth = 2;
  rr(g, x, y, bw, bh, 10);
  g.stroke();
  g.font = font(16);
  g.fillStyle = "#13233f";
  g.textAlign = "left";
  g.textBaseline = "middle";
  g.fillText("HISSIT · LIFTS", x + 14, y + 20);
  list.forEach(([l, n], i) => {
    const cx = x + 14 + Math.floor(i / rowsN) * (bw / cols),
      cy = y + 46 + (i % rowsN) * 21;
    g.fillStyle = "#1b1f26";
    g.fillRect(cx, cy - 9, 20, 18);
    g.font = font(12);
    g.fillStyle = "#ffd34a";
    g.textAlign = "center";
    g.fillText(String(n), cx + 10, cy + 1);
    g.font = font(14, "normal");
    g.fillStyle = "#13233f";
    g.textAlign = "left";
    g.fillText(l.name, cx + 28, cy + 1, bw / cols - 40);
  });
}

function drawBorder(g: CanvasRenderingContext2D): void {
  g.strokeStyle = "#0b2347";
  g.lineWidth = 10;
  g.strokeRect(5, 5, SM_W - 10, SM_BOARD_H - 10);
}

/** The "you are here" pin in the strip below the board. */
function drawYouAreHere(g: CanvasRenderingContext2D): void {
  const [x, y, w, hh] = SM_PIN;
  g.clearRect(0, SM_BOARD_H, SM_W, SM_H - SM_BOARD_H);
  const tipX = x + w / 2,
    tipY = y + hh - 2;
  g.fillStyle = "#c8102e";
  rr(g, x + 4, y + 2, w - 8, 52, 10);
  g.fill();
  g.strokeStyle = "#fff";
  g.lineWidth = 3;
  rr(g, x + 4, y + 2, w - 8, 52, 10);
  g.stroke();
  g.font = font(24);
  g.fillStyle = "#fff";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("OLET TÄSSÄ · YOU ARE HERE", tipX, y + 29, w - 30);
  drawPin(g, tipX, tipY, 0.9);
}

function drawPin(g: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  g.save();
  g.translate(x, y);
  g.scale(s, s);
  g.beginPath();
  g.moveTo(0, 0);
  g.bezierCurveTo(-6, -14, -18, -22, -18, -34);
  g.arc(0, -34, 18, Math.PI, 0);
  g.bezierCurveTo(18, -22, 6, -14, 0, 0);
  g.closePath();
  g.fillStyle = "#c8102e";
  g.fill();
  g.lineWidth = 3;
  g.strokeStyle = "#fff";
  g.stroke();
  g.beginPath();
  g.arc(0, -34, 7, 0, Math.PI * 2);
  g.fillStyle = "#fff";
  g.fill();
  g.restore();
}

function rr(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

export function slopeMapTexture(scale: number): { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture } {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(SM_W * scale);
  canvas.height = Math.round(SM_H * scale);
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#e8eef6";
  g.fillRect(0, 0, canvas.width, canvas.height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  return { canvas, texture };
}
