/**
 * How the maps look: a pale piste-map palette by day and a dark one at night (setMapNight), the base painter that
 * the tile cache calls, and the small drawn icons and markers. Everything is drawn in code; no images, no brand marks.
 */
import { DIFFICULTY_COLOR, type Difficulty } from "../types";
import type { MapData, PlaceKind, Shape } from "./mapData";

const DAY = {
  snow: "#eef2f5",
  /** beyond the edge of the mapped area */
  void: "#cfd6dd",
  forest: [118, 152, 118] as readonly number[],
  /** the hill shading's colour */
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
  /** a run's edge, so a black run shows on dark ground ("" = none) */
  pisteCase: "",
  /** outlines of icons and markers */
  ink: "#1b2027",
  /** names and other text on the map */
  text: "#1b2027",
  halo: "rgba(255,255,255,0.92)",
  street: "#3a4350",
  liftText: "#1b2027",
  lakeText: "#3d6a8c",
  area: "#2a3340",
  me: "#ff5a1f",
  frame: "#11161c",
};

/** night: dark ground, pale roads, runs with a light edge, light names on a dark halo */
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
  frame: "#11161c",
};

/** the palette in use: read at draw time, so a switch shows in everything drawn after it */
export const PAL = { ...DAY, night: false };

/** Switch the palette. Tiles drawn before keep the old one: the tile cache drops them (MapTiles.setNight). */
export function setMapNight(night: boolean): void {
  Object.assign(PAL, night ? NIGHT : DAY);
  PAL.night = night;
}

export const FONT = '"DIN Condensed", "DIN Alternate", "Bahnschrift Condensed", "Bahnschrift", "Roboto Condensed", "Arial Narrow", sans-serif';

/** Icon colour by kind; the glyph is white unless noted in drawPlaceIcon. */
export const PLACE_COLOR: Record<PlaceKind, string> = {
  home: "#ffc400",
  bar: "#8e3fbf",
  food: "#d9661f",
  shop: "#2e8b57",
  rental: "#1268c4",
  hotel: "#56657a",
  sauna: "#b5462b",
  bus: "#0f7f8c",
  taxi: "#ffd21a",
  atm: "#2b2f36",
  activity: "#c2185b",
  hop: "#5b3df5",
};

/** Names for the legend and the info card. */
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
};

/** Colours of tracked targets, as the edge arrow on screen already uses them (src/events/ui.ts). */
export const TARGET_COLOR: Record<string, string> = { quest: "#3fbf62", event: "#ffc400", ping: "#22c6f0", hotspot: "#ff5ad8" };

const TAU = Math.PI * 2;
/** the ATM glyph's font, rebuilt only when the icon size changes (icons are drawn ten times a second) */
let atmFontPx = -1;
let atmFont = "";

// ------------------------------------------------------------------ base

/** vertical exaggeration of the hill shading */
const RELIEF_X = 3;

/** Forest tint and hill shading for the whole world, made once (a few ms), then scaled into every tile. */
export function makeRelief(heightAt: (x: number, z: number) => number, size: number, forest: HTMLImageElement | null): HTMLCanvasElement {
  const N = 256;
  const cv = document.createElement("canvas");
  cv.width = cv.height = N;
  const c = cv.getContext("2d")!;
  const img = c.createImageData(N, N);
  const d = img.data;
  const step = size / N;
  const half = size / 2;
  const h = new Float32Array((N + 1) * (N + 1));
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) h[j * (N + 1) + i] = heightAt(i * step - half, j * step - half);
  const [sr, sg, sb] = PAL.shade;
  // light from the north-west, as map readers expect; only the shaded side darkens, so the snow stays white
  const lx = -0.6,
    lz = -0.6,
    ly = 0.53;
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const a = h[j * (N + 1) + i];
      // the fell rises 350 m over 3 km: exaggerated, or the shading would not show
      const gx = ((h[j * (N + 1) + i + 1] - a) / step) * RELIEF_X;
      const gz = ((h[(j + 1) * (N + 1) + i] - a) / step) * RELIEF_X;
      const len = Math.hypot(gx, 1, gz);
      const lit = (-gx * lx - gz * lz + ly) / len;
      const k = Math.max(0, Math.min(0.42, (0.62 - lit) * 0.9));
      const o = (j * N + i) * 4;
      d[o] = sr;
      d[o + 1] = sg;
      d[o + 2] = sb;
      d[o + 3] = Math.round(k * 255);
    }
  c.putImageData(img, 0, 0);
  if (forest) {
    const F = 512;
    const fc = document.createElement("canvas");
    fc.width = fc.height = F;
    const g = fc.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(forest, 0, 0, F, F);
    const fd = g.getImageData(0, 0, F, F);
    const p = fd.data;
    const [r, gg, b] = PAL.forest;
    for (let o = 0; o < p.length; o += 4) {
      const v = p[o];
      p[o] = r;
      p[o + 1] = gg;
      p[o + 2] = b;
      p[o + 3] = Math.round(Math.min(1, v / 160) * 0.5 * 255);
    }
    g.putImageData(fd, 0, 0);
    const out = document.createElement("canvas");
    out.width = out.height = F;
    const oc = out.getContext("2d")!;
    oc.drawImage(fc, 0, 0);
    oc.imageSmoothingEnabled = true;
    oc.drawImage(cv, 0, 0, F, F);
    return out;
  }
  return cv;
}

function trace(c: CanvasRenderingContext2D, s: Shape, x0: number, z0: number, k: number): void {
  const p = s.pts;
  c.beginPath();
  c.moveTo((p[0] - x0) * k, (p[1] - z0) * k);
  for (let i = 2; i < p.length; i += 2) c.lineTo((p[i] - x0) * k, (p[i + 1] - z0) * k);
  if (s.closed) c.closePath();
}

/** metres of coloured band either side of a piste centreline: narrower than a real run, so crossings stay readable */
const PISTE_W = 4.5;
const ROAD_MIN: Record<string, number> = { main: 3.2, street: 2.4, service: 1.6, path: 1 };

/**
 * Paint the world's base into a tile: (x0, z0) is its north-west corner, mpp metres per tile pixel, px its size
 * in pixels, pr the pixel ratio the line widths are meant for.
 */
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
    // the relief is coarse (21 m a pixel): soft when zoomed in, where it would only read as smudges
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
  // lakes
  c.fillStyle = PAL.lake;
  c.strokeStyle = PAL.lakeEdge;
  c.lineWidth = pr;
  for (const s of shapes) {
    if (s.kind !== "lake" || !vis(s)) continue;
    trace(c, s, x0, z0, k);
    c.fill();
    c.stroke();
  }
  // piste areas, then the runs as coloured bands with a pale core so crossings stay readable
  for (const s of shapes) {
    if (s.kind !== "pisteArea" || !vis(s)) continue;
    trace(c, s, x0, z0, k);
    c.globalAlpha = 0.22;
    c.fillStyle = DIFFICULTY_COLOR[s.sub as Difficulty] ?? "#888";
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
    c.strokeStyle = DIFFICULTY_COLOR[s.sub as Difficulty] ?? "#888";
    c.lineWidth = bandW;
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
  // roads: casing pass, then the white fill, widest kinds last; paths are dashes. Overview: main roads and streets only.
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
  // buildings: simple blocks; the ones you can go into are warmer, your hotel gold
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
  // lifts: a dark cable line with small station blocks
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
  // past the edge of the mapped area: no data there, so say so
  c.fillStyle = PAL.void;
  if (x1 > data.half) c.fillRect((data.half - x0) * k, 0, px, px);
  if (z1 > data.half) c.fillRect(0, (data.half - z0) * k, px, px);
}

// ------------------------------------------------------------------ icons and markers

/** One map icon: a coloured disc (your hotel: a gold house) with a white glyph, r = radius in canvas px. */
export function drawPlaceIcon(c: CanvasRenderingContext2D, kind: PlaceKind, x: number, y: number, r: number, selected = false): void {
  const lw = Math.max(1, r * 0.2);
  c.lineCap = "round";
  c.lineJoin = "round";
  if (kind === "home") {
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
    return;
  }
  c.beginPath();
  if (kind === "taxi" || kind === "bus") c.rect(x - r * 0.95, y - r * 0.95, r * 1.9, r * 1.9);
  else if (kind === "hop") {
    // a diamond: no other icon has its shape, so the few teleport spots are easy to find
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
  const g = r * 0.55;
  c.strokeStyle = "#fff";
  c.fillStyle = "#fff";
  c.lineWidth = Math.max(1, r * 0.2);
  c.beginPath();
  switch (kind) {
    case "bar":
      // a cocktail glass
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
      // fork and knife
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
      // a carrier bag
      c.rect(x - g * 0.8, y - g * 0.3, g * 1.6, g * 1.2);
      c.fill();
      c.beginPath();
      c.arc(x, y - g * 0.3, g * 0.45, Math.PI, TAU);
      c.stroke();
      break;
    case "rental":
      // crossed skis
      c.moveTo(x - g * 0.8, y + g);
      c.lineTo(x + g * 0.65, y - g);
      c.moveTo(x + g * 0.8, y + g);
      c.lineTo(x - g * 0.65, y - g);
      c.stroke();
      break;
    case "hotel":
      // the H of a hotel sign
      c.moveTo(x - g * 0.6, y - g);
      c.lineTo(x - g * 0.6, y + g);
      c.moveTo(x + g * 0.6, y - g);
      c.lineTo(x + g * 0.6, y + g);
      c.moveTo(x - g * 0.6, y);
      c.lineTo(x + g * 0.6, y);
      c.stroke();
      break;
    case "sauna":
      // three wisps of steam
      for (let i = -1; i <= 1; i++) {
        const sx = x + i * g * 0.65;
        c.moveTo(sx, y + g);
        c.quadraticCurveTo(sx - g * 0.4, y + g * 0.3, sx, y);
        c.quadraticCurveTo(sx + g * 0.4, y - g * 0.4, sx, y - g);
      }
      c.stroke();
      break;
    case "bus":
      // a coach seen from the front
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
      c.fillStyle = "#ffd21a";
      c.fillText("€", x, y + r * 0.1);
      break;
    case "hop":
      // a ring and its centre: somewhere you can pop up
      c.arc(x, y, g * 0.75, 0, TAU);
      c.stroke();
      c.beginPath();
      c.arc(x, y, g * 0.25, 0, TAU);
      c.fill();
      break;
    case "activity": {
      // a four-point star: something to do here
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

/** You: an orange arrow along your heading with a white rim and a soft halo, size = half-length in px. */
export function drawMe(c: CanvasRenderingContext2D, x: number, y: number, yaw: number, size: number): void {
  c.save();
  c.translate(x, y);
  c.beginPath();
  c.arc(0, 0, size * 1.6, 0, TAU);
  c.fillStyle = "rgba(255,90,31,0.18)";
  c.fill();
  // forward is (-sin yaw, -cos yaw) in world x / z, and north-up screen y grows with z: a turn of -yaw from up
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

/** The tracked target: a pin in its colour with a pulsing ring (t = seconds, for the pulse). */
export function drawTarget(c: CanvasRenderingContext2D, x: number, y: number, color: string, r: number, t: number): void {
  const p = (t * 1.2) % 1;
  c.beginPath();
  c.arc(x, y, r * (1 + p * 1.6), 0, TAU);
  c.strokeStyle = color;
  c.globalAlpha = 1 - p;
  c.lineWidth = Math.max(1.5, r * 0.3);
  c.stroke();
  c.globalAlpha = 1;
  // a map pin: round head over a point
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
  c.beginPath();
  c.arc(x, y - r * 1.7, r * 0.3, 0, TAU);
  c.fillStyle = PAL.ink;
  c.fill();
}

/** Another player: a disc in their jacket colour, rimmed so it shows on snow and on a red run. */
export function drawPlayerDot(c: CanvasRenderingContext2D, x: number, y: number, color: string, r: number, faded: boolean): void {
  c.globalAlpha = faded ? 0.55 : 1;
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fillStyle = color;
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

/** Text with a white halo, so it reads over roads, pistes and forest alike. */
export function haloText(c: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, halo: number): void {
  c.lineWidth = halo;
  c.strokeStyle = PAL.halo;
  c.strokeText(text, x, y);
  c.fillStyle = color;
  c.fillText(text, x, y);
}

/** A piste number on a small badge in the run's colour. */
export function pisteBadge(c: CanvasRenderingContext2D, text: string, w: number, x: number, y: number, diff: Difficulty, h: number): void {
  const bw = w + h * 0.6;
  c.fillStyle = DIFFICULTY_COLOR[diff] ?? "#888";
  c.strokeStyle = "#fff";
  c.lineWidth = Math.max(1, h * 0.12);
  c.beginPath();
  c.rect(x - bw / 2, y - h / 2, bw, h);
  c.fill();
  c.stroke();
  c.fillStyle = "#fff";
  c.fillText(text, x, y + h * 0.06);
}
