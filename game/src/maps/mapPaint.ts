import { RUN_SHAPE, type Shape as MarkShape, TARGET_SHAPE, traceShape } from "../comfort/shapes";
import { prefs } from "../ui/prefs";
import { artValue } from "../art/hooks";
import { DIFFICULTY_COLOR, type Difficulty } from "../types";
import type { MapData, PlaceKind, Shape } from "./mapData";

const DAY = {
  snow: "#eef2f5",
  void: "#cfd6dd",
  forest: [118, 152, 118] as readonly number[],
  shade: [0x24, 0x34, 0x4a] as readonly number[],
  lake: "#b4d0e6",
  lakeEdge: "#7fa6c4",
  road: "#ffffff",
  roadCase: "#8c96a2",
  mainCase: "#6d7784",
  path: "#7d8792",
  building: "#cfc8bf",
  buildingEdge: "#9c9389",
  venue: "#e6cfa8",
  venueEdge: "#a8865a",
  home: "#ffd34d",
  homeEdge: "#8a6a00",
  lift: "#1b2027",
  station: "#1b2027",
  stationEdge: "#ffffff",
  latu: "#2f6fb8",
  latuLit: "#1a8fd6",
  pisteCase: "",
  ink: "#1b2027",
  text: "#1b2027",
  halo: "rgba(255,255,255,0.92)",
  street: "#3a4350",
  liftText: "#1b2027",
  lakeText: "#3d6a8c",
  area: "#2a3340",
  me: "#ff5a1f",
  meGlow: "rgba(255,90,31,0.18)",
  frame: "#232a33",
};

const NIGHT: typeof DAY = {
  snow: "#1c232d",
  void: "#0f1318",
  forest: [70, 112, 80],
  shade: [0, 0, 0],
  lake: "#24405a",
  lakeEdge: "#4d7699",
  road: "#cfd6de",
  roadCase: "#0b0f14",
  mainCase: "#05070a",
  path: "#8d98a4",
  building: "#3a424d",
  buildingEdge: "#5c6672",
  venue: "#6e5a3c",
  venueEdge: "#b39466",
  home: "#e0b53a",
  homeEdge: "#fff1b8",
  lift: "#e9edf2",
  station: "#e9edf2",
  stationEdge: "#0b0f14",
  latu: "#5aa2f0",
  latuLit: "#8fd0ff",
  pisteCase: "#dfe6ee",
  ink: "#1b2027",
  text: "#eef2f5",
  halo: "rgba(15,19,24,0.9)",
  street: "#dde3ea",
  liftText: "#f1f4f7",
  lakeText: "#9cc4e6",
  area: "#c9d1db",
  me: "#ff5a1f",
  meGlow: "rgba(255,90,31,0.18)",
  frame: "#232a33",
};

export const FONT = '"DIN Condensed", "DIN Alternate", "Bahnschrift Condensed", "Bahnschrift", "Roboto Condensed", "Arial Narrow", sans-serif';

const PLACES: Record<PlaceKind, string> = {
  home: "#ff8a78",
  bar: "#8e3fbf",
  food: "#d9661f",
  shop: "#2e8b57",
  rental: "#1268c4",
  hotel: "#56657a",
  sauna: "#b5462b",
  bus: "#0f7f8c",
  taxi: "#ffd21a",
  atm: "#8bd400",
  activity: "#c2185b",
  hop: "#5b3df5",
  cabin: "#2f7d6d",
  heli: "#c0392b",
};

export const PLACE_NAME: Record<PlaceKind, string> = {
  home: "Your hotel",
  bar: "Bar, club",
  food: "Food, café",
  shop: "Shop",
  rental: "Skis, lift pass",
  hotel: "Hotel",
  sauna: "Sauna",
  bus: "Bus stop",
  taxi: "Taxi",
  atm: "ATM",
  activity: "Things to do",
  hop: "Teleport spot",
  cabin: "Cabin to rent or buy",
  heli: "Helicopter rides",
};

const run = (d: Difficulty): MapRun => ({ color: DIFFICULTY_COLOR[d], width: 1, dash: [], swatch: DIFFICULTY_COLOR[d] });

/** How a run is drawn: line width and dashes are in widths of today's run line. `swatch` is its CSS background in the key. */
export interface MapRun {
  color: string;
  width: number;
  dash: readonly number[];
  swatch: string;
}

const TODAY = {
  day: DAY,
  night: NIGHT,
  places: PLACES,
  targets: { quest: "#3fbf62", event: "#ff8a78", ping: "#22c6f0", hotspot: "#ff5ad8" } as Record<string, string>,
  marks: { hop: "#a78bff", hopInk: "#3a2a7a", bear: "#6b4a2e", moose: "#3a2a1c", north: "#ff8a78", police: "#ff2b2b", policeFlash: "#2a5cff" },
  runs: {
    novice: run("novice"),
    easy: run("easy"),
    intermediate: run("intermediate"),
    advanced: run("advanced"),
    expert: run("expert"),
    freeride: run("freeride"),
    unknown: run("unknown"),
  } as Record<Difficulty, MapRun>,
  /** How strongly the ground of a run is tinted. */
  runGround: 0.22,
  /** CSS backgrounds in the key; empty: made from the colour of the line. */
  liftSwatch: "",
  trackSwatch: "",
  /** One colour for every player's dot; empty: each has the colour of their jacket. */
  players: "",
};

export type MapLook = typeof TODAY;
export const LOOK = artValue("map", TODAY);
export const PLACE_COLOR = LOOK.places;
export const TARGET_COLOR = LOOK.targets;

export const PAL = { ...LOOK.day, night: false };

export function setMapNight(night: boolean): void {
  Object.assign(PAL, night ? LOOK.night : LOOK.day);
  PAL.night = night;
}

const TAU = Math.PI * 2;
let atmFontPx = -1;
let atmFont = "";

const RELIEF_X = 3;

const HILL_PX = 256;
const FOREST_PX = 512;
const ROWS_AT_ONCE = 8;

/** How dark each point of the hills is: the same by day and night, and slow to work out. */
export class HillShade {
  readonly dark = new Uint8ClampedArray(HILL_PX * HILL_PX);
  private heights: Float32Array | null = new Float32Array((HILL_PX + 1) * (HILL_PX + 1));
  private row = 0;

  constructor(
    private readonly heightAt: (x: number, z: number) => number,
    private readonly size: number,
  ) {}

  /** Works out a few rows more; false while some are left. */
  step(): boolean {
    const h = this.heights;
    if (!h) return true;
    const N = HILL_PX + 1;
    const step = this.size / HILL_PX;
    const half = this.size / 2;
    const end = Math.min(N, this.row + ROWS_AT_ONCE);
    for (let j = this.row; j < end; j++) for (let i = 0; i < N; i++) h[j * N + i] = this.heightAt(i * step - half, j * step - half);
    for (let j = Math.max(0, this.row - 1); j < end - 1; j++) this.shadeRow(h, j, step);
    this.row = end;
    if (end < N) return false;
    this.heights = null;
    return true;
  }

  finish(): this {
    while (!this.step());
    return this;
  }

  private shadeRow(h: Float32Array, j: number, step: number): void {
    const lx = -0.6,
      lz = -0.6,
      ly = 0.53;
    for (let i = 0; i < HILL_PX; i++) {
      const o = j * (HILL_PX + 1) + i;
      const gx = ((h[o + 1] - h[o]) / step) * RELIEF_X;
      const gz = ((h[o + HILL_PX + 1] - h[o]) / step) * RELIEF_X;
      const lit = (-gx * lx - gz * lz + ly) / Math.hypot(gx, 1, gz);
      this.dark[j * HILL_PX + i] = Math.round(Math.max(0, Math.min(0.42, (0.62 - lit) * 0.9)) * 255);
    }
  }
}

/** How thick the forest is at each point of the map, read once from its picture. */
export function forestCover(forest: HTMLImageElement): Uint8ClampedArray {
  const cv = document.createElement("canvas");
  cv.width = cv.height = FOREST_PX;
  const g = cv.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(forest, 0, 0, FOREST_PX, FOREST_PX);
  const { data } = g.getImageData(0, 0, FOREST_PX, FOREST_PX);
  const cover = new Uint8ClampedArray(FOREST_PX * FOREST_PX);
  for (let i = 0; i < cover.length; i++) cover[i] = Math.round(Math.min(1, data[i * 4] / 160) * 0.5 * 255);
  return cover;
}

function tinted([r, g, b]: readonly number[], alpha: Uint8ClampedArray, px: number): HTMLCanvasElement {
  const cv = document.createElement("canvas");
  cv.width = cv.height = px;
  const c = cv.getContext("2d")!;
  const img = c.createImageData(px, px);
  const d = img.data;
  for (let i = 0, o = 0; i < alpha.length; i++, o += 4) {
    d[o] = r;
    d[o + 1] = g;
    d[o + 2] = b;
    d[o + 3] = alpha[i];
  }
  c.putImageData(img, 0, 0);
  return cv;
}

export function makeRelief(hills: HillShade, forest: Uint8ClampedArray | null, night: boolean): HTMLCanvasElement {
  const look = night ? LOOK.night : LOOK.day;
  const shade = tinted(look.shade, hills.finish().dark, HILL_PX);
  if (!forest) return shade;
  const out = tinted(look.forest, forest, FOREST_PX);
  out.getContext("2d")!.drawImage(shade, 0, 0, FOREST_PX, FOREST_PX);
  return out;
}

function trace(c: CanvasRenderingContext2D, s: Shape, x0: number, z0: number, k: number): void {
  const p = s.pts;
  c.beginPath();
  c.moveTo((p[0] - x0) * k, (p[1] - z0) * k);
  for (let i = 2; i < p.length; i += 2) c.lineTo((p[i] - x0) * k, (p[i + 1] - z0) * k);
  if (s.closed) c.closePath();
}

const colourOnly = (difficulty: Difficulty): MapRun => LOOK.runs[difficulty] ?? LOOK.runs.unknown;
const SHAPED = Object.fromEntries(
  (Object.keys(RUN_SHAPE) as Difficulty[]).map((d) => [d, { ...colourOnly(d), width: RUN_SHAPE[d].width, dash: RUN_SHAPE[d].dash }]),
) as Record<Difficulty, MapRun>;
const runLook = (difficulty: string): MapRun => (prefs.shapes ? (SHAPED[difficulty as Difficulty] ?? SHAPED.unknown) : colourOnly(difficulty as Difficulty));

const markShape = (kind: string): MarkShape => (prefs.shapes ? (TARGET_SHAPE[kind] ?? "circle") : "circle");

/** The dot of a target or a happening. With shapes on, each kind has its own. */
export function traceMark(c: CanvasRenderingContext2D, kind: string, x: number, y: number, r: number): void {
  c.beginPath();
  traceShape(c, markShape(kind), x, y, r);
}

/** A run as its shaped line stands on the snow of the map, for the key. */
export function drawRunKey(c: CanvasRenderingContext2D, difficulty: Difficulty, w: number, h: number): void {
  const look = SHAPED[difficulty];
  const band = h * 0.7;
  c.fillStyle = LOOK.day.snow;
  c.fillRect(0, 0, w, h);
  c.lineCap = "round";
  c.strokeStyle = look.color;
  c.lineWidth = band * look.width;
  c.setLineDash(look.dash.map((d) => d * band));
  c.beginPath();
  c.moveTo(band / 2, h / 2);
  c.lineTo(w - band / 2, h / 2);
  c.stroke();
}

const PISTE_W = 4.5;
const ROAD_MIN: Record<string, number> = { main: 3.2, street: 2.4, service: 1.6, path: 1 };

export function paintTile(
  c: CanvasRenderingContext2D,
  data: MapData,
  relief: HTMLCanvasElement | null,
  x0: number,
  z0: number,
  mpp: number,
  px: number,
  pr: number,
): void {
  const span = px * mpp;
  const x1 = x0 + span,
    z1 = z0 + span;
  const k = 1 / mpp;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalAlpha = 1;
  c.fillStyle = PAL.snow;
  c.fillRect(0, 0, px, px);
  if (relief) {
    const rk = relief.width / data.size;
    c.imageSmoothingEnabled = true;
    c.globalAlpha = mpp <= 0.5 ? 0.4 : mpp <= 1 ? 0.65 : 1;
    c.drawImage(relief, (x0 + data.half) * rk, (z0 + data.half) * rk, span * rk, span * rk, 0, 0, px, px);
    c.globalAlpha = 1;
  }
  c.lineCap = "round";
  c.lineJoin = "round";
  const pad = 30;
  const shapes = data.shapes;
  const vis = (s: Shape) => s.x1 >= x0 - pad && s.x0 <= x1 + pad && s.z1 >= z0 - pad && s.z0 <= z1 + pad;
  const detail = mpp <= 1.2;
  const fine = mpp <= 0.6;
  c.fillStyle = PAL.lake;
  c.strokeStyle = PAL.lakeEdge;
  c.lineWidth = pr;
  for (const s of shapes) {
    if (s.kind !== "lake" || !vis(s)) continue;
    trace(c, s, x0, z0, k);
    c.fill();
    c.stroke();
  }
  for (const s of shapes) {
    if (s.kind !== "pisteArea" || !vis(s)) continue;
    trace(c, s, x0, z0, k);
    c.globalAlpha = LOOK.runGround;
    c.fillStyle = runLook(s.sub).color;
    c.fill();
    c.globalAlpha = 1;
  }
  const bandW = Math.max(3.4 * pr, (PISTE_W * 2) / mpp);
  if (PAL.pisteCase) {
    c.strokeStyle = PAL.pisteCase;
    c.lineWidth = bandW + 2 * pr;
    for (const s of shapes) {
      if (s.kind !== "piste" || !vis(s)) continue;
      trace(c, s, x0, z0, k);
      c.stroke();
    }
  }
  for (const s of shapes) {
    if (s.kind !== "piste" || !vis(s)) continue;
    trace(c, s, x0, z0, k);
    c.globalAlpha = 0.9;
    const look = runLook(s.sub);
    c.strokeStyle = look.color;
    c.lineWidth = bandW * look.width;
    c.setLineDash(look.dash.map((d) => d * bandW));
    c.stroke();
    c.globalAlpha = 1;
  }
  // cross-country tracks: thin dashes, so they never read as a blue piste
  c.setLineDash([4 * pr, 3 * pr]);
  for (const s of shapes) {
    if (s.kind !== "latu" || !vis(s)) continue;
    trace(c, s, x0, z0, k);
    c.strokeStyle = s.sub === "lit" ? PAL.latuLit : PAL.latu;
    c.lineWidth = 1.4 * pr;
    c.stroke();
  }
  c.setLineDash([]);
  const roadW = (s: Shape) => Math.max(ROAD_MIN[s.sub] * pr, Math.min(s.width / mpp, 26 * pr));
  for (let pass = 0; pass < 2; pass++) {
    for (const s of shapes) {
      if (s.kind !== "road" || s.sub === "path" || !vis(s)) continue;
      if (!detail && s.sub === "service") continue;
      const w = roadW(s);
      trace(c, s, x0, z0, k);
      if (pass === 0) {
        c.strokeStyle = s.sub === "main" ? PAL.mainCase : PAL.roadCase;
        c.lineWidth = w + 1.6 * pr;
      } else {
        c.strokeStyle = PAL.road;
        c.lineWidth = w;
      }
      c.stroke();
    }
  }
  if (detail) {
    c.setLineDash([2.5 * pr, 2.5 * pr]);
    c.strokeStyle = PAL.path;
    c.lineWidth = (fine ? 1.3 : 1) * pr;
    for (const s of shapes) {
      if (s.kind !== "road" || s.sub !== "path" || !vis(s)) continue;
      trace(c, s, x0, z0, k);
      c.stroke();
    }
    c.setLineDash([]);
  }
  if (mpp <= 2.5) {
    c.lineWidth = Math.max(0.6, 0.8 * pr);
    for (const s of shapes) {
      if (s.kind !== "building" || !vis(s)) continue;
      trace(c, s, x0, z0, k);
      c.fillStyle = s.sub === "home" ? PAL.home : s.sub === "venue" ? PAL.venue : PAL.building;
      c.strokeStyle = s.sub === "home" ? PAL.homeEdge : s.sub === "venue" ? PAL.venueEdge : PAL.buildingEdge;
      c.fill();
      if (mpp <= 1.5) c.stroke();
    }
  }
  for (const s of shapes) {
    if (s.kind !== "lift" || !vis(s)) continue;
    if (s.sub === "small" && mpp > 1.5) continue;
    trace(c, s, x0, z0, k);
    c.strokeStyle = PAL.halo;
    c.lineWidth = (s.sub === "big" ? 3.6 : 2.6) * pr;
    c.stroke();
    c.strokeStyle = PAL.lift;
    c.lineWidth = (s.sub === "big" ? 1.6 : 1.1) * pr;
    c.stroke();
  }
  const st = data.stations;
  const r = (mpp <= 2 ? 3 : 2.2) * pr;
  c.fillStyle = PAL.station;
  c.strokeStyle = PAL.stationEdge;
  c.lineWidth = pr;
  for (let i = 0; i < st.length; i += 2) {
    const x = (st[i] - x0) * k,
      y = (st[i + 1] - z0) * k;
    if (x < -r || y < -r || x > px + r || y > px + r) continue;
    c.fillRect(x - r, y - r, 2 * r, 2 * r);
    c.strokeRect(x - r, y - r, 2 * r, 2 * r);
  }
  c.fillStyle = PAL.void;
  if (x1 > data.half) c.fillRect((data.half - x0) * k, 0, px, px);
  if (z1 > data.half) c.fillRect(0, (data.half - z0) * k, px, px);
}

function drawHomeIcon(c: CanvasRenderingContext2D, x: number, y: number, r: number, lw: number): void {
  const R = r * 1.25;
  c.beginPath();
  c.moveTo(x, y - R * 1.05);
  c.lineTo(x + R, y - R * 0.15);
  c.lineTo(x + R * 0.8, y - R * 0.15);
  c.lineTo(x + R * 0.8, y + R * 0.9);
  c.lineTo(x - R * 0.8, y + R * 0.9);
  c.lineTo(x - R * 0.8, y - R * 0.15);
  c.lineTo(x - R, y - R * 0.15);
  c.closePath();
  c.fillStyle = PLACE_COLOR.home;
  c.strokeStyle = PAL.ink;
  c.lineWidth = lw * 1.2;
  c.fill();
  c.stroke();
  c.fillStyle = PAL.ink;
  c.fillRect(x - R * 0.2, y + R * 0.25, R * 0.4, R * 0.65);
}

function drawPlaceDisc(c: CanvasRenderingContext2D, kind: PlaceKind, x: number, y: number, r: number, lw: number, selected: boolean): void {
  c.beginPath();
  if (kind === "taxi" || kind === "bus") c.rect(x - r * 0.95, y - r * 0.95, r * 1.9, r * 1.9);
  else if (kind === "hop") {
    const d = r * 1.3;
    c.moveTo(x, y - d);
    c.lineTo(x + d, y);
    c.lineTo(x, y + d);
    c.lineTo(x - d, y);
    c.closePath();
  } else c.arc(x, y, r, 0, TAU);
  c.fillStyle = PLACE_COLOR[kind];
  c.fill();
  c.lineWidth = selected ? lw * 2 : lw;
  c.strokeStyle = kind === "taxi" ? PAL.ink : "#fff";
  c.stroke();
  if (selected) {
    c.beginPath();
    c.arc(x, y, r + lw * 2.2, 0, TAU);
    c.strokeStyle = PAL.ink;
    c.lineWidth = lw;
    c.stroke();
  }
}

function drawPlaceGlyph(c: CanvasRenderingContext2D, kind: PlaceKind, x: number, y: number, r: number): void {
  const g = r * 0.55;
  c.strokeStyle = "#fff";
  c.fillStyle = "#fff";
  c.lineWidth = Math.max(1, r * 0.2);
  c.beginPath();
  switch (kind) {
    case "bar":
      c.moveTo(x - g, y - g * 0.75);
      c.lineTo(x + g, y - g * 0.75);
      c.lineTo(x, y + g * 0.15);
      c.closePath();
      c.fill();
      c.moveTo(x, y + g * 0.1);
      c.lineTo(x, y + g * 0.8);
      c.moveTo(x - g * 0.5, y + g * 0.85);
      c.lineTo(x + g * 0.5, y + g * 0.85);
      c.stroke();
      break;
    case "food":
      c.moveTo(x - g * 0.45, y - g);
      c.lineTo(x - g * 0.45, y + g);
      c.moveTo(x - g * 0.85, y - g);
      c.lineTo(x - g * 0.85, y - g * 0.25);
      c.lineTo(x - g * 0.05, y - g * 0.25);
      c.lineTo(x - g * 0.05, y - g);
      c.moveTo(x + g * 0.55, y + g);
      c.lineTo(x + g * 0.55, y - g);
      c.quadraticCurveTo(x + g * 1.05, y - g * 0.4, x + g * 0.55, y);
      c.stroke();
      break;
    case "shop":
      c.rect(x - g * 0.8, y - g * 0.3, g * 1.6, g * 1.2);
      c.fill();
      c.beginPath();
      c.arc(x, y - g * 0.3, g * 0.45, Math.PI, TAU);
      c.stroke();
      break;
    case "rental":
      c.moveTo(x - g * 0.8, y + g);
      c.lineTo(x + g * 0.65, y - g);
      c.moveTo(x + g * 0.8, y + g);
      c.lineTo(x - g * 0.65, y - g);
      c.stroke();
      break;
    case "hotel":
      c.moveTo(x - g * 0.6, y - g);
      c.lineTo(x - g * 0.6, y + g);
      c.moveTo(x + g * 0.6, y - g);
      c.lineTo(x + g * 0.6, y + g);
      c.moveTo(x - g * 0.6, y);
      c.lineTo(x + g * 0.6, y);
      c.stroke();
      break;
    case "sauna":
      for (let i = -1; i <= 1; i++) {
        const sx = x + i * g * 0.65;
        c.moveTo(sx, y + g);
        c.quadraticCurveTo(sx - g * 0.4, y + g * 0.3, sx, y);
        c.quadraticCurveTo(sx + g * 0.4, y - g * 0.4, sx, y - g);
      }
      c.stroke();
      break;
    case "bus":
      c.rect(x - g * 0.75, y - g * 0.9, g * 1.5, g * 1.5);
      c.stroke();
      c.beginPath();
      c.moveTo(x - g * 0.75, y - g * 0.1);
      c.lineTo(x + g * 0.75, y - g * 0.1);
      c.moveTo(x - g * 0.45, y + g * 0.6);
      c.lineTo(x - g * 0.45, y + g);
      c.moveTo(x + g * 0.45, y + g * 0.6);
      c.lineTo(x + g * 0.45, y + g);
      c.stroke();
      break;
    case "taxi":
      c.strokeStyle = PAL.ink;
      c.moveTo(x - g * 0.8, y - g * 0.7);
      c.lineTo(x + g * 0.8, y - g * 0.7);
      c.moveTo(x, y - g * 0.7);
      c.lineTo(x, y + g);
      c.stroke();
      break;
    case "atm":
      if (atmFontPx !== Math.round(r * 1.5)) {
        atmFontPx = Math.round(r * 1.5);
        atmFont = `700 ${atmFontPx}px ${FONT}`;
      }
      c.font = atmFont;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillStyle = PAL.ink;
      c.fillText("€", x, y + r * 0.1);
      break;
    case "cabin":
      c.moveTo(x - g * 1.1, y);
      c.lineTo(x, y - g);
      c.lineTo(x + g * 1.1, y);
      c.moveTo(x - g * 0.7, y - g * 0.1);
      c.lineTo(x - g * 0.7, y + g * 0.9);
      c.lineTo(x + g * 0.7, y + g * 0.9);
      c.lineTo(x + g * 0.7, y - g * 0.1);
      c.stroke();
      break;
    case "heli":
      c.moveTo(x - g * 0.6, y - g * 0.8);
      c.lineTo(x - g * 0.6, y + g * 0.8);
      c.moveTo(x + g * 0.6, y - g * 0.8);
      c.lineTo(x + g * 0.6, y + g * 0.8);
      c.moveTo(x - g * 0.6, y);
      c.lineTo(x + g * 0.6, y);
      c.stroke();
      break;
    case "hop":
      c.arc(x, y, g * 0.75, 0, TAU);
      c.stroke();
      c.beginPath();
      c.arc(x, y, g * 0.25, 0, TAU);
      c.fill();
      break;
    case "activity": {
      c.moveTo(x, y - g * 1.1);
      c.lineTo(x + g * 0.3, y - g * 0.3);
      c.lineTo(x + g * 1.1, y);
      c.lineTo(x + g * 0.3, y + g * 0.3);
      c.lineTo(x, y + g * 1.1);
      c.lineTo(x - g * 0.3, y + g * 0.3);
      c.lineTo(x - g * 1.1, y);
      c.lineTo(x - g * 0.3, y - g * 0.3);
      c.closePath();
      c.fill();
      break;
    }
  }
}

export function drawPlaceIcon(c: CanvasRenderingContext2D, kind: PlaceKind, x: number, y: number, r: number, selected = false): void {
  const lw = Math.max(1, r * 0.2);
  c.lineCap = "round";
  c.lineJoin = "round";
  if (kind === "home") {
    drawHomeIcon(c, x, y, r, lw);
    return;
  }
  drawPlaceDisc(c, kind, x, y, r, lw, selected);
  drawPlaceGlyph(c, kind, x, y, r);
}

export function drawMe(c: CanvasRenderingContext2D, x: number, y: number, yaw: number, size: number): void {
  c.save();
  c.translate(x, y);
  c.beginPath();
  c.arc(0, 0, size * 1.6, 0, TAU);
  c.fillStyle = PAL.meGlow;
  c.fill();
  c.rotate(-yaw);
  c.beginPath();
  c.moveTo(0, -size);
  c.lineTo(size * 0.72, size * 0.78);
  c.lineTo(0, size * 0.38);
  c.lineTo(-size * 0.72, size * 0.78);
  c.closePath();
  c.lineJoin = "round";
  c.strokeStyle = PAL.ink;
  c.lineWidth = size * 0.42;
  c.stroke();
  c.strokeStyle = "#fff";
  c.lineWidth = size * 0.22;
  c.stroke();
  c.fillStyle = PAL.me;
  c.fill();
  c.restore();
}

export function drawTarget(c: CanvasRenderingContext2D, x: number, y: number, color: string, r: number, t: number, kind = "quest"): void {
  const p = (t * 1.2) % 1;
  c.beginPath();
  c.arc(x, y, r * (1 + p * 1.6), 0, TAU);
  c.strokeStyle = color;
  c.globalAlpha = 1 - p;
  c.lineWidth = Math.max(1.5, r * 0.3);
  c.stroke();
  c.globalAlpha = 1;
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(x - r * 0.62, y - r * 1.25);
  c.arc(x, y - r * 1.7, r * 0.8, Math.PI * 0.82, Math.PI * 0.18);
  c.closePath();
  c.fillStyle = color;
  c.strokeStyle = PAL.ink;
  c.lineWidth = Math.max(1, r * 0.22);
  c.fill();
  c.stroke();
  const hole = markShape(kind);
  c.beginPath();
  traceShape(c, hole, x, y - r * 1.7, r * (hole === "circle" ? 0.3 : 0.42));
  c.fillStyle = PAL.ink;
  c.fill();
}

export function drawPlayerDot(c: CanvasRenderingContext2D, x: number, y: number, color: string, r: number, faded: boolean): void {
  c.globalAlpha = faded ? 0.55 : 1;
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fillStyle = LOOK.players || color;
  c.fill();
  c.lineWidth = Math.max(1, r * 0.35);
  c.strokeStyle = "#fff";
  c.stroke();
  c.beginPath();
  c.arc(x, y, r + c.lineWidth * 0.5 + 0.5, 0, TAU);
  c.lineWidth = Math.max(0.8, r * 0.18);
  c.strokeStyle = PAL.ink;
  c.stroke();
  c.globalAlpha = 1;
}

export function haloText(c: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, halo: number): void {
  c.lineWidth = halo;
  c.strokeStyle = PAL.halo;
  c.strokeText(text, x, y);
  c.fillStyle = color;
  c.fillText(text, x, y);
}

export function pisteBadge(c: CanvasRenderingContext2D, text: string, w: number, x: number, y: number, diff: Difficulty, h: number): void {
  const mark = prefs.shapes ? h * 0.75 : 0;
  const bw = w + h * 0.6 + mark;
  c.fillStyle = runLook(diff).color;
  c.strokeStyle = "#fff";
  c.lineWidth = Math.max(1, h * 0.12);
  c.beginPath();
  c.rect(x - bw / 2, y - h / 2, bw, h);
  c.fill();
  c.stroke();
  c.fillStyle = "#fff";
  c.fillText(text, x + mark / 2, y + h * 0.06);
  if (!mark) return;
  c.beginPath();
  traceShape(c, (RUN_SHAPE[diff] ?? RUN_SHAPE.unknown).shape, x - bw / 2 + h * 0.6, y, h * 0.27);
  c.fill();
}
