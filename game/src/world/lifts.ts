import { addLiftLine } from "./liftLines";
import { addTallSolid } from "./tallSolids";
import * as THREE from "three";
import type { DrawnViews } from "../render/drawnViews";
import { SeenInstances, seesInstance, shapeSphere } from "../render/seenInstances";
import type { LiftData, LiftType, RiddenChair, WorldFeatures } from "../types";
import type { Heightfield } from "./terrain";
import type { GlowMap, LightSource } from "./lights";
import { liftSpeed } from "../sim/physics";
import { liftStation } from "./spots";
import { addThinPole } from "./thinSolids";
import { rng } from "./util";
import { hiDetail, quality } from "../render/quality";
import { featureAnchor } from "../place/anchors.ts";
import { artMaterial, artValue } from "../art/hooks";
import { cableMesh } from "./cableLines";
import { chairGeo, mergeParts, painted, TOW_LEAN, TOW_REELED_IN, TOW_ROPE, towGeo, underLift } from "./liftShapes";
import type { StationCover } from "./stationCover";

const STEP = 2;
/** The ropes are drawn straight over this many steps. */
const CABLE_STEPS = 5;

/** The lift's own carriers are not drawn this near a player's, and come back a little further off. */
const TAKEN_M = 3;
const FREE_M = 3.5;
/** One left out comes back only where nobody sees it appear: outside the picture, or this far off. */
const UNNOTICED_M = 60;
const CLEAR_M = 4;
const SAME_ROPE_M = 1.5;
/** far enough before a station for a hurried chair to swing back to the rope */
const STATION_AHEAD_M = 14;
const STATION_BESIDE_M = 5;

/** What a helicopter keeps clear of: past the rope to the side, over it and under it. */
const CHAIR_ROOM = { side: 1.5, over: 0.7, under: 3.7 };
const TOW_SIDE_M = 0.6;
/** From the rope at a station up to the top of the winch house on its roof, and past the platform to the eaves. */
const STATION_TOP_M = 4.6;
const STATION_EAVES_M = 0.6;
/** A rope hangs 2.5 m or more over its riders, give or take the slope; outside this it belongs to a lift that crosses theirs. */
const ROPE_LOW_M = -1.5;
const ROPE_HIGH_M = 7;

interface LiftSpec {
  cable: number;
  gap: number;
  /** riders go as fast as the carriers, or they would pass through them */
  speed: number;
  spacing: number;
  carrier: "chair" | "gondola" | "tbar" | "platter" | "bubble" | null;
  surface: boolean;
}

function specFor(t: LiftType): LiftSpec {
  const speed = liftSpeed(t);
  switch (t) {
    case "gondola":
      return { cable: 11, gap: 3.2, speed, spacing: 45, carrier: "gondola", surface: false };
    case "chair_lift":
      return { cable: 9, gap: 3.0, speed, spacing: 22, carrier: "chair", surface: false };
    case "t-bar":
    case "drag_lift":
      return { cable: TOW_ROPE.tbar, gap: 1.6, speed, spacing: 16, carrier: "tbar", surface: true };
    case "platter":
      return { cable: TOW_ROPE.platter, gap: 1.2, speed, spacing: 14, carrier: "platter", surface: true };
    case "magic_carpet":
      return { cable: 0.3, gap: 0, speed, spacing: 0, carrier: null, surface: true };
    default:
      return { cable: 6, gap: 2, speed, spacing: 20, carrier: "chair", surface: false };
  }
}

const LIFT_LOOKS: Record<string, { bubble?: string; groups?: [number, number]; towers?: number }> = {
  "Levi West": { bubble: "#3f7fc4" },
  "South tuolihissi": { bubble: "#4a4f57" },
  "Levi Six": { bubble: "#c8742a" },
  "Sunny Express": { bubble: "#e0a020" },
  "Express gondoli": { groups: [2, 3], towers: 4 },
};

class Line {
  /** along the rope itself, which on a slope is longer than on the map */
  readonly length: number;
  /** the line again, in equal steps along the rope */
  private readonly even: Float32Array;
  private readonly step: number;

  constructor(readonly p: Float32Array) {
    const last = p.length / 3 - 1;
    const along = [0];
    for (let i = 1; i <= last; i++) along.push(along[i - 1] + Math.hypot(p[i * 3] - p[i * 3 - 3], p[i * 3 + 1] - p[i * 3 - 2], p[i * 3 + 2] - p[i * 3 - 1]));
    this.length = along[last];
    const steps = Math.max(1, Math.round(this.length / STEP));
    this.step = this.length / steps || 1;
    this.even = new Float32Array((steps + 1) * 3);
    for (let k = 0, i = 0; k <= steps; k++) {
      while (i < last - 1 && along[i + 1] < k * this.step) i++;
      const f = Math.min(1, (k * this.step - along[i]) / (along[i + 1] - along[i] || 1));
      for (let c = 0; c < 3; c++) this.even[k * 3 + c] = p[i * 3 + c] + (p[i * 3 + 3 + c] - p[i * 3 + c]) * f;
    }
  }
  at(s: number, out: THREE.Vector3): THREE.Vector3 {
    const p = this.even;
    const n = p.length / 3;
    let f = s / this.step;
    f = f < 0 ? 0 : f > n - 1 ? n - 1 : f;
    const i = Math.min(n - 2, Math.floor(f)),
      t = f - i;
    return out.set(
      p[i * 3] + (p[i * 3 + 3] - p[i * 3]) * t,
      p[i * 3 + 1] + (p[i * 3 + 4] - p[i * 3 + 1]) * t,
      p[i * 3 + 2] + (p[i * 3 + 5] - p[i * 3 + 2]) * t,
    );
  }
}

interface StationShape {
  half: number;
  low: number;
  width: number;
  roof: number;
  gap: number;
}

function stationShape(type: LiftType, spec: LiftSpec): StationShape | undefined {
  if (spec.surface || !spec.carrier) return undefined;
  const low = spec.carrier === "gondola" ? 4.1 : 3.2;
  return { half: liftStation(type).halfL, low, width: spec.gap * 2 + 6, roof: low + 1.6, gap: spec.gap };
}

interface Turn {
  cx: number;
  cz: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  r: number;
  y0: number;
  y1: number;
  length: number;
}

function makeTurn(from: Line, fromEnd: boolean, to: Line, toEnd: boolean, bulgeX: number, bulgeZ: number): Turn {
  const a = new THREE.Vector3(),
    b = new THREE.Vector3();
  from.at(fromEnd ? from.length : 0, a);
  to.at(toEnd ? to.length : 0, b);
  const cx = (a.x + b.x) / 2,
    cz = (a.z + b.z) / 2;
  const r = Math.max(0.01, Math.hypot(a.x - b.x, a.z - b.z) / 2);
  return { cx, cz, ax: (a.x - cx) / r, az: (a.z - cz) / r, bx: bulgeX, bz: bulgeZ, r, y0: a.y, y1: b.y, length: Math.PI * r };
}

const CATCH_UP = 0.25;

const hangsOver = (over: number, surface: boolean): boolean => over >= ROPE_LOW_M && (surface || over <= ROPE_HIGH_M);

function idOffset(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 100;
}

interface LiftRuntime {
  data: LiftData;
  spec: LiftSpec;
  up: Line;
  down: Line;
  towers: THREE.Vector3[];
  path: THREE.Vector3[];
  carrierStart: number;
  carrierCount: number;
  offset: number;
  lag: number;
  /** a player is on it, so it keeps its pace: catching up would push its carriers through theirs */
  ridden: boolean;
  groups?: [number, number];
  tint?: string;
  topTurn?: Turn;
  bottomTurn?: Turn;
}

function groundTrack(pts: [number, number][], hf: Heightfield, side: number): number[] {
  const out: number[] = [];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1];
    const [bx, bz] = pts[i];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1e-6) continue;
    const dx = (bx - ax) / len,
      dz = (bz - az) / len;
    const ox = -dz * side,
      oz = dx * side;
    for (let s = carry; s < len; s += STEP) {
      const x = ax + dx * s + ox,
        z = az + dz * s + oz;
      out.push(x, z, hf.heightAt(x, z));
    }
    carry = STEP - ((len - carry) % STEP);
    if (carry >= STEP) carry -= STEP;
  }
  const [lx, lz] = pts[pts.length - 1];
  const [px, pz] = pts[Math.max(0, pts.length - 2)];
  const l = Math.hypot(lx - px, lz - pz) || 1;
  const x = lx + (-(lz - pz) / l) * side,
    z = lz + ((lx - px) / l) * side;
  out.push(x, z, hf.heightAt(x, z));
  return out;
}

function cableHeights(
  track: number[],
  spec: LiftSpec,
  towerCount = 0,
  station?: StationShape,
  decks?: readonly [number, number],
): { y: Float32Array; towers: number[] } {
  const n = track.length / 3;
  const g = (i: number) => track[i * 3 + 2];
  const y = new Float32Array(n);
  if (spec.surface) {
    for (let i = 0; i < n; i++) {
      let s = 0,
        c = 0;
      for (let k = -3; k <= 3; k++) {
        const j = Math.min(n - 1, Math.max(0, i + k));
        s += g(j);
        c++;
      }
      y[i] = Math.max(s / c, g(i) + 0.3) + spec.cable;
    }
    const towers: number[] = [];
    if (spec.cable > 1) for (let i = 0; i < n; i += 25) towers.push(i);
    return { y, towers };
  }
  const per = Math.round(60 / STEP);
  const towers: number[] = [0];
  if (towerCount > 0) for (let t = 1; t <= towerCount; t++) towers.push(Math.round(((n - 1) * t) / (towerCount + 1)));
  else for (let i = per; i < n - per / 2; i += per) towers.push(i);
  towers.push(n - 1);
  const minClear = spec.cable * 0.55;
  for (let iter = 0; iter < (towerCount > 0 ? 0 : 6); iter++) {
    let added = false;
    for (let t = 0; t < towers.length - 1; t++) {
      const a = towers[t],
        b = towers[t + 1];
      const ya = g(a) + spec.cable,
        yb = g(b) + spec.cable;
      let worst = 0,
        wi = -1;
      for (let i = a + 1; i < b; i++) {
        const f = (i - a) / (b - a);
        const line = ya + (yb - ya) * f - Math.sin(f * Math.PI) * 0.6;
        const clr = line - g(i);
        if (clr < minClear && minClear - clr > worst) {
          worst = minClear - clr;
          wi = i;
        }
      }
      if (wi > a + 3 && wi < b - 3) {
        towers.splice(t + 1, 0, wi);
        added = true;
        t++;
      }
    }
    if (!added) break;
  }
  for (let t = 0; t < towers.length - 1; t++) {
    const a = towers[t],
      b = towers[t + 1];
    const ya = g(a) + spec.cable,
      yb = g(b) + spec.cable;
    for (let i = a; i <= b; i++) {
      const f = b > a ? (i - a) / (b - a) : 0;
      y[i] = Math.max(ya + (yb - ya) * f - Math.sin(f * Math.PI) * 0.6, g(i) + 2);
    }
  }
  if (station && decks) lowerAtStations(y, track, towers, station, decks);
  return { y, towers };
}

const DECK_CLEAR = 0.2;
const DECK_TOP = 0.15;
const DECK_SKIRT = 0.5;
const DECK_CELL = 32;
const deckCell = (cx: number, cz: number): number => (cx + 4096) * 8192 + cz + 4096;

function stationGround(hf: Heightfield, x: number, z: number, dx: number, dz: number, st: StationShape): number {
  let top = -Infinity;
  const hw = st.width / 2;
  for (let a = -st.half; a <= st.half + 0.01; a += 1)
    for (let b = -hw; b <= hw + 0.01; b += 1) top = Math.max(top, hf.heightAt(x + dx * a + dz * b, z + dz * a - dx * b));
  return top + DECK_CLEAR;
}

/** Steps from this end of the line to the deck's edge; the line's last step can be a short one. */
function stepsOverDeck(track: number[], end: number, st: StationShape): number {
  const last = track.length / 3 - 1;
  const dir = end === 0 ? 1 : -1;
  let k = 1;
  while (k < last && Math.hypot(track[(end + dir * k) * 3] - track[end * 3], track[(end + dir * k) * 3 + 1] - track[end * 3 + 1]) < st.half + DECK_SKIRT) k++;
  return k;
}

function lowerAtStations(y: Float32Array, track: number[], towers: number[], st: StationShape, decks: readonly [number, number]): void {
  const n = y.length;
  const over = [0, n - 1].map((end) => stepsOverDeck(track, end, st));
  if (n < over[0] + over[1] + 4) return;
  for (const end of [0, n - 1]) {
    const dir = end === 0 ? 1 : -1;
    const hs = over[end === 0 ? 0 : 1];
    const level = decks[end === 0 ? 0 : 1] + st.low;
    const inner = towers.length > 2 ? (end === 0 ? towers[1] : towers[towers.length - 2]) : (n - 1) >> 1;
    const reach = Math.abs(inner - end);
    for (let k = 0; k <= Math.min(hs, reach); k++) y[end + dir * k] = level;
    if (reach <= hs + 1) continue;
    const top = y[inner];
    for (let k = hs + 1; k < reach; k++) {
      const i = end + dir * k;
      const f = (k - hs) / (reach - hs);
      y[i] = Math.max(level + (top - level) * f - Math.sin(f * Math.PI) * 0.4, track[i * 3 + 2] + st.low);
    }
  }
}

function makeLine(track: number[], y: Float32Array, reverse: boolean): Line {
  const n = track.length / 3;
  const p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const j = reverse ? n - 1 - i : i;
    p[i * 3] = track[j * 3];
    p[i * 3 + 1] = y[j];
    p[i * 3 + 2] = track[j * 3 + 1];
  }
  return new Line(p);
}

function gondolaGeo(high = hiDetail()): THREE.BufferGeometry {
  const hanger = high ? 1.82 : 1.6;
  const parts = [painted(new THREE.BoxGeometry(0.1, hanger, 0.1).translate(0, -hanger / 2, 0), "#333")];
  if (!high) {
    parts.push(
      painted(new THREE.BoxGeometry(1.9, 1.9, 1.9).translate(0, -2.7, 0), "#1c1e22"),
      painted(new THREE.BoxGeometry(1.95, 0.7, 1.95).translate(0, -2.5, 0), "#5d6b78"),
      painted(new THREE.BoxGeometry(2.0, 0.15, 2.0).translate(0, -1.65, 0), "#2a2c30"),
    );
    return mergeParts(parts);
  }
  // One merged geometry keeps the carriers to a single draw call.
  const outline = new THREE.Shape();
  outline.moveTo(-0.75, -3.55);
  outline.lineTo(0.75, -3.55);
  outline.lineTo(0.95, -3.3);
  outline.lineTo(0.95, -2.15);
  outline.lineTo(0.72, -1.92);
  outline.lineTo(-0.72, -1.92);
  outline.lineTo(-0.95, -2.15);
  outline.lineTo(-0.95, -3.3);
  outline.closePath();
  const shell = new THREE.ExtrudeGeometry(outline, { depth: 1.75, bevelEnabled: true, bevelSegments: 1, steps: 1, bevelSize: 0.06, bevelThickness: 0.06 });
  shell.translate(0, 0, -0.875);
  parts.push(painted(shell, "#27343d"));
  for (const z of [-0.949, 0.949]) {
    for (const x of [-0.48, 0.48]) {
      parts.push(painted(new THREE.BoxGeometry(0.72, 0.92, 0.035).translate(x, -2.72, z), "#567684"));
      parts.push(painted(new THREE.BoxGeometry(0.69, 0.11, 0.006).translate(x, -2.33, z * 1.022), "#839ca8"));
    }
    parts.push(painted(new THREE.BoxGeometry(0.07, 1.12, 0.08).translate(0, -2.69, z), "#1b252c"));
    parts.push(painted(new THREE.BoxGeometry(1.55, 0.09, 0.08).translate(0, -2.15, z), "#bcc8cc"));
  }
  for (const x of [-1.025, 1.025]) {
    for (const z of [-0.43, 0.43]) {
      parts.push(painted(new THREE.BoxGeometry(0.035, 0.92, 0.62).translate(x, -2.72, z), "#567684"));
      parts.push(painted(new THREE.BoxGeometry(0.006, 0.11, 0.59).translate(x * 1.02, -2.33, z), "#839ca8"));
    }
    parts.push(painted(new THREE.BoxGeometry(0.08, 1.12, 0.07).translate(x, -2.69, 0), "#1b252c"));
  }
  parts.push(
    painted(new THREE.BoxGeometry(1.84, 0.16, 1.9).translate(0, -1.91, 0), "#d8e0e2"),
    painted(new THREE.BoxGeometry(1.96, 0.13, 1.96).translate(0, -3.54, 0), "#bd3329"),
    painted(new THREE.BoxGeometry(0.1, 0.38, 0.06).translate(0.78, -2.8, 0.977), "#ffc65a"),
    painted(new THREE.BoxGeometry(2.05, 0.13, 2.05).translate(0, -1.81, 0), "#27343d"),
  );
  return mergeParts(parts);
}

const LEAN_COS = Math.cos(TOW_LEAN);
const LEAN_SIN = Math.sin(TOW_LEAN);
function turnAt(t: Turn, s: number, out: THREE.Vector3): THREE.Vector3 {
  const th = Math.min(Math.PI, Math.max(0, s / t.r));
  const c = Math.cos(th),
    sn = Math.sin(th);
  return out.set(t.cx + (t.ax * c + t.bx * sn) * t.r, t.y0 + ((t.y1 - t.y0) * th) / Math.PI, t.cz + (t.az * c + t.bz * sn) * t.r);
}
function turnHeading(t: Turn, s: number, out: THREE.Vector3): THREE.Vector3 {
  const th = Math.min(Math.PI, Math.max(0, s / t.r));
  const c = Math.cos(th),
    sn = Math.sin(th);
  return out.set(t.bx * c - t.ax * sn, 0, t.bz * c - t.az * sn);
}
/** A carrier at `at`, facing along the level part of `heading`, leaning by the angle whose cosine and sine are given. */
export function carrierMatrix(out: Float32Array, o: number, at: THREE.Vector3, heading: THREE.Vector3, leanCos: number, leanSin: number): void {
  const len = Math.sqrt(heading.x * heading.x + heading.z * heading.z);
  const s = len > 0 ? heading.x / len : 0,
    c = len > 0 ? heading.z / len : 1;
  out[o] = c;
  out[o + 1] = 0;
  out[o + 2] = -s;
  out[o + 3] = 0;
  out[o + 4] = s * leanSin;
  out[o + 5] = leanCos;
  out[o + 6] = c * leanSin;
  out[o + 7] = 0;
  out[o + 8] = s * leanCos;
  out[o + 9] = -leanSin;
  out[o + 10] = c * leanCos;
  out[o + 11] = 0;
  out[o + 12] = at.x;
  out[o + 13] = at.y;
  out[o + 14] = at.z;
  out[o + 15] = 1;
}

/** The rubber mats people shuffle along to the seats, the line to wait at, and the snow they bring in under their skis. */
function floorMarks(W: number, L: number, gap: number): THREE.BufferGeometry[] {
  const top = 0.15;
  const flat = (w: number, l: number, x: number, z: number, h: number, c: string) =>
    painted(new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2).translate(x, top + h, z), c);
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    parts.push(flat(2.4, L - 0.6, side * gap, 0, 0.012, "#24272b"));
    for (const end of [-1, 1]) parts.push(flat(2.4, 0.16, side * gap, end * (L / 2 - 2.2), 0.024, "#f2c200"));
    const r = rng(41 + side);
    for (let i = 0; i < 7; i++) {
      const along = (i % 2 ? 1 : -1) * (L / 2 - 0.4 - r() * r() * (L / 2 - 1));
      const x = side * gap + (r() - 0.5) * 2.6,
        rx = 0.35 + r() * 0.7,
        rz = 0.3 + r() * 0.6;
      const edge = Array.from({ length: 9 }, (_, k) => {
        const a = (k / 9) * Math.PI * 2,
          d = 0.7 + r() * 0.45;
        return new THREE.Vector2(
          THREE.MathUtils.clamp(x + Math.cos(a) * d * rx, -W / 2 + 0.05, W / 2 - 0.05),
          THREE.MathUtils.clamp(along + Math.sin(a) * d * rz, -L / 2 + 0.05, L / 2 - 0.05),
        );
      });
      parts.push(painted(new THREE.ShapeGeometry(new THREE.Shape(edge)).rotateX(-Math.PI / 2).translate(0, top + 0.036, 0), "#eef3fa"));
    }
  }
  return parts;
}

function stationGeo(st: StationShape, gondoliDetail = false): THREE.BufferGeometry {
  const { half, low, width: W, roof, gap } = st;
  const L = half * 2;
  const steel = "#5d6b78",
    timber = "#7a5a40",
    snow = "#eef3fa",
    lamp = "#ffcf80",
    dark = "#2a2c30";
  // a plinth and long posts under the deck: where the ground falls away under a station it stands on them
  const parts = [
    painted(new THREE.BoxGeometry(W, 0.6, L).translate(0, -0.15, 0), artValue("liftFloor", "#4a4e55")),
    painted(new THREE.BoxGeometry(W - 1, 5.5, L - 1).translate(0, -3.2, 0), "#6b6f75"),
  ];
  const postH = roof + 6;
  for (const x of [-1, 1])
    for (const z of [-1, 0, 1])
      parts.push(painted(new THREE.BoxGeometry(0.35, postH, 0.35).translate(x * (W / 2 - 0.3), postH / 2 - 6, z * (half - 0.5)), steel));
  for (const x of [-1, 1]) parts.push(painted(new THREE.BoxGeometry(0.3, 0.5, L).translate(x * (W / 2 - 0.3), roof - 0.25, 0), steel));
  parts.push(
    painted(new THREE.BoxGeometry(W + 1.22, 0.12, L + 1.22).translate(0, roof + 0.05, 0), lamp),
    painted(new THREE.BoxGeometry(W + 1.2, 0.45, L + 1.2).translate(0, roof + 0.25, 0), timber),
    painted(new THREE.BoxGeometry(W + 1.25, 0.12, L + 1.25).translate(0, roof + 0.52, 0), snow),
    painted(new THREE.BoxGeometry(W + 0.5, 0.26, L + 0.5).translate(0, roof + 0.66, 0), snow),
  );
  parts.push(...floorMarks(W, L, gap));
  if (gondoliDetail) {
    parts.push(
      painted(new THREE.CylinderGeometry(0.12, 0.12, roof - low + 0.7, 10).translate(0, (roof + low) / 2, 0), "#313b43"),
      painted(new THREE.BoxGeometry(W + 0.9, 0.34, 0.3).translate(0, roof + 0.42, -L / 2 - 0.52), "#bd3329"),
      painted(new THREE.BoxGeometry(W + 0.55, 0.1, 0.18).translate(0, roof + 0.62, -L / 2 - 0.52), "#f1d178"),
      painted(new THREE.BoxGeometry(W + 1.12, 0.16, L + 1.12).translate(0, roof + 0.7, 0), "#52616b"),
    );
    const rim = new THREE.RingGeometry(gap - 0.34, gap + 0.18, 32);
    rim.rotateX(-Math.PI / 2);
    rim.translate(0, low + 0.17, 0);
    parts.push(painted(rim, "#9aa1a9"));
    parts.push(painted(new THREE.CylinderGeometry(gap + 0.18, gap + 0.18, 0.28, 32, 1, true).translate(0, low + 0.15, 0), "#c0392b"));
    parts.push(painted(new THREE.CylinderGeometry(0.28, 0.28, 0.32, 16).translate(0, low + 0.15, 0), "#e4b74c"));
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const spoke = new THREE.BoxGeometry((gap - 0.45) * 2, 0.07, 0.14);
      spoke.rotateY(-a);
      spoke.translate(0, low + 0.25, 0);
      parts.push(painted(spoke, "#414a50"));
    }
  }
  if (!gondoliDetail)
    parts.push(
      painted(new THREE.CylinderGeometry(gap + 0.1, gap + 0.1, 0.3, 24).translate(0, low + 0.15, 0), "#c0392b"),
      painted(new THREE.CylinderGeometry(gap - 0.35, gap - 0.35, 0.36, 24).translate(0, low + 0.15, 0), "#9aa1a9"),
      painted(new THREE.BoxGeometry(0.5, roof - low, 0.5).translate(0, (roof + low) / 2, 0), dark),
    );
  else parts.push(painted(new THREE.BoxGeometry(0.5, roof - low, 0.5).translate(0, (roof + low) / 2, 0), dark));
  const hw = gap + 0.6,
    hy = roof + 0.58;
  parts.push(
    painted(new THREE.BoxGeometry(hw * 2, 2.2, hw * 2).translate(0, hy + 1.1, 0), steel),
    painted(new THREE.BoxGeometry(hw * 2 + 0.04, 0.35, hw * 2 + 0.04).translate(0, hy + 1.45, 0), lamp),
    painted(new THREE.BoxGeometry(hw * 2 + 0.3, 0.15, hw * 2 + 0.3).translate(0, hy + 2.27, 0), snow),
  );
  return mergeParts(parts);
}

/** Half the opening that passengers, a chair or a cabin come through. */
const GATE_WAY_M = 1.25;
const GATE_POST_R = 0.07;
const GATE_RAIL_POST_M = 0.4;

/** Posts of the gate across the platform, by their distance from the middle: an opening round each line, one more between them. */
export function gatePosts(gap: number): number[] {
  return [-gap - GATE_WAY_M, -gap + GATE_WAY_M, 0, gap - GATE_WAY_M, gap + GATE_WAY_M];
}

function gateGeo(gap: number, width: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const x of gatePosts(gap)) {
    parts.push(painted(new THREE.BoxGeometry(GATE_POST_R * 2, 1.0, GATE_POST_R * 2).translate(x, 0.5, 0), "#2a2c30"));
    // swung open along the way in
    if (x < gap) parts.push(painted(new THREE.BoxGeometry(0.05, 0.05, 0.32).translate(x, 0.88, 0.22), "#c8ccd2"));
  }
  const from = gap + GATE_WAY_M,
    to = width / 2 - 0.3;
  for (const side of [-1, 1])
    for (const y of [0.95, 0.5]) parts.push(painted(new THREE.BoxGeometry(to - from, 0.07, 0.07).translate((side * (from + to)) / 2, y, 0), "#e0a020"));
  return mergeParts(parts);
}

function standGate(x: number, z: number, dx: number, dz: number, gap: number, width: number): void {
  const post = (side: number): void => {
    const px = x + dz * side,
      pz = z - dx * side;
    addThinPole(px, pz, GATE_POST_R, "liftGate");
    liftTowers.push(px, pz, GATE_POST_R);
  };
  gatePosts(gap).forEach(post);
  for (let b = gap + GATE_WAY_M + GATE_RAIL_POST_M; b < width / 2 - 0.4; b += GATE_RAIL_POST_M) {
    post(b);
    post(-b);
  }
}

const HUT_M = 3;
const HUT_H = 2.6;
/** From the rope that comes down to the middle of the hut: nobody rides on that side. */
const HUT_ASIDE_M = 2.3;
/** Along the lift, and further from it. */
const HUT_PLACES = [0, 3, 6].flatMap((out) => [0, 3, 6, 9, 12].map((along) => [along, out]));
/** From the middle of a slope's own line. */
const HUT_RUN_CLEAR_M = 4;
/** A rider's way, half a rider and half a hut. */
const HUT_LINE_CLEAR_M = 3.45;

interface HutPlace {
  x: number;
  z: number;
  /** towards the lift's middle */
  dx: number;
  dz: number;
  /** across, on the side of the empty rope */
  sx: number;
  sz: number;
  gap: number;
}

function hutGeo(): THREE.BufferGeometry {
  return mergeParts([
    painted(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), "#7a5a40"),
    painted(new THREE.BoxGeometry(1.08, 0.06, 1.08).translate(0, 1.03, 0), "#eef3fa"),
    painted(new THREE.BoxGeometry(1.01, 0.12, 0.6).translate(0, 0.55, 0), "#ffcf80"),
  ]);
}

/** The camera behind a rider follows the rope: a wheel as wide as the ropes would go through it. */
const WHEEL_INSIDE_M = 0.55;

/** The mast and the wheel a drag lift's rope turns round at each end. */
function towWheelGeo(gap: number, rope: number): THREE.BufferGeometry {
  const rim = gap - WHEEL_INSIDE_M;
  const parts = [
    painted(new THREE.CylinderGeometry(0.17, TOW_MAST_R, rope + 1.5, 8, 1, true).translate(0, (rope + 1.5) / 2 - 1, 0), "#7d8288"),
    painted(new THREE.CylinderGeometry(0.24, 0.24, 0.3, 8).translate(0, rope + 0.35, 0), "#2a2c30"),
    painted(new THREE.CylinderGeometry(rim, rim, 0.16, 20, 1, true), "#c0392b").translate(0, rope, 0),
    painted(new THREE.RingGeometry(rim - 0.16, rim, 20).rotateX(-Math.PI / 2), "#9aa1a9").translate(0, rope + 0.08, 0),
    painted(new THREE.RingGeometry(rim - 0.16, rim, 20).rotateX(Math.PI / 2), "#9aa1a9").translate(0, rope - 0.08, 0),
  ];
  for (let i = 0; i < 3; i++) parts.push(painted(new THREE.BoxGeometry(rim * 2 - 0.1, 0.08, 0.1).rotateY((i * Math.PI) / 3), "#414a50").translate(0, rope, 0));
  return mergeParts(parts);
}
const TOW_MAST_R = 0.25;

function insidePoly(x: number, z: number, poly: readonly (readonly number[])[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [x1, z1] = poly[i],
      [x2, z2] = poly[j];
    if (z1 > z !== z2 > z && x < ((x2 - x1) * (z - z1)) / (z2 - z1) + x1) c = !c;
  }
  return c;
}

const STATION_MARGIN = 2.5;

export function stationBuildingIds(f: WorldFeatures): Set<string> {
  const out = new Set<string>();
  const extents = f.buildings.map(({ points: [first, ...rest] }) => {
    let r = 0;
    for (const [x, z] of rest) r = Math.max(r, Math.hypot(x - first[0], z - first[1]));
    return r;
  });
  for (const l of f.lifts) {
    const shape = l.points.length > 1 ? stationShape(l.type, specFor(l.type)) : undefined;
    if (!shape) continue;
    const n = l.points.length;
    for (const [a, b] of [
      [l.points[0], l.points[1]],
      [l.points[n - 1], l.points[n - 2]],
    ]) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const ux = (b[0] - a[0]) / len,
        uz = (b[1] - a[1]) / len;
      const hl = shape.half + STATION_MARGIN,
        hw = shape.width / 2 + STATION_MARGIN,
        reach = Math.hypot(hl, hw) + 1;
      for (let i = 0; i < f.buildings.length; i++) {
        const bd = f.buildings[i];
        if (bd.venueId || out.has(bd.id)) continue;
        const [cx, cz] = bd.points[0];
        if (Math.hypot(cx - a[0], cz - a[1]) > extents[i] + reach) continue;
        let hit = bd.points.some(([x, z]) => {
          const rx = x - a[0],
            rz = z - a[1];
          return Math.abs(rx * ux + rz * uz) <= hl && Math.abs(rz * ux - rx * uz) <= hw;
        });
        for (let t = -1; t <= 1.001 && !hit; t += 0.25)
          for (let w = -1; w <= 1.001 && !hit; w += 0.25) hit = insidePoly(a[0] + ux * t * hl - uz * w * hw, a[1] + uz * t * hl + ux * w * hw, bd.points);
        if (hit) out.add(bd.id);
      }
    }
  }
  return out;
}

export const liftTowers: number[] = [];

export function nearTower(x: number, z: number, r: number): boolean {
  for (let i = 0; i < liftTowers.length; i += 3) if (Math.hypot(liftTowers[i] - x, liftTowers[i + 1] - z) < r + liftTowers[i + 2]) return true;
  return false;
}

export class Lifts {
  readonly group = new THREE.Group();
  private lifts: LiftRuntime[] = [];
  private byId = new Map<string, LiftRuntime>();
  /** Where every carrier on the fell is. Riders read them; only those in `drawn` go to the graphics card. */
  private carriers = new Map<string, THREE.InstancedMesh>();
  private drawn: { from: THREE.InstancedMesh; seen: SeenInstances }[] = [];
  private time = 0;
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  private heading = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  private decks: number[] = [];
  readonly covers: StationCover[] = [];
  private deckCells = new Map<number, number[]>();

  constructor(hf: Heightfield, f: WorldFeatures, glow: GlowMap, lights: LightSource[]) {
    this.group.name = "lifts";
    const counts: Record<string, number> = { chair: 0, gondola: 0, tbar: 0, platter: 0, bubble: 0 };
    const towerMats: THREE.Matrix4[] = [];
    const barMats: THREE.Matrix4[] = [];
    const padMats: THREE.Matrix4[] = [];
    const cablePts: number[] = [];
    const stationKinds = new Map<string, { shape: StationShape; gondoliDetail: boolean; mats: THREE.Matrix4[] }>();
    const stationLods: { mesh: THREE.InstancedMesh; low: THREE.BufferGeometry; high: THREE.BufferGeometry }[] = [];
    const gates = new Map<string, { shape: StationShape; mats: THREE.Matrix4[] }>();
    const wheels = new Map<number, { gap: number; mats: THREE.Matrix4[] }>();
    const carpetPts: number[] = [];

    for (const data of f.lifts) {
      if (data.points.length < 2) continue;
      const look = LIFT_LOOKS[data.name ?? ""];
      const spec = { ...specFor(data.type) };
      if (look?.bubble && spec.carrier === "chair") spec.carrier = "bubble";
      const upTrack = groundTrack(data.points, hf, spec.gap);
      const downTrack = groundTrack(data.points, hf, -spec.gap);
      const centre = groundTrack(data.points, hf, 0);
      const shape = stationShape(data.type, spec);
      const last = centre.length / 3 - 1;
      let decks: [number, number] | undefined;
      if (shape) {
        decks = [0, 0];
        for (const [k, end] of [0, last].entries()) {
          const d = this.dirAt(centre, end);
          const x = centre[end * 3],
            z = centre[end * 3 + 1];
          decks[k] = stationGround(hf, x, z, d.x, d.z, shape);
          this.decks.push(x, z, d.x, d.z, shape.half, shape.width / 2, decks[k] + DECK_TOP);
          this.covers.push({
            x,
            z,
            dx: d.x,
            dz: d.z,
            half: shape.half,
            side: shape.width / 2,
            roof: decks[k] + shape.roof,
            wheel: decks[k] + shape.low,
            wheelR: shape.gap + 0.18,
          });
          const reach = Math.hypot(shape.half, shape.width / 2) + DECK_SKIRT;
          const at = this.decks.length - 7;
          for (let cz = Math.floor((z - reach) / DECK_CELL); cz <= Math.floor((z + reach) / DECK_CELL); cz++)
            for (let cx = Math.floor((x - reach) / DECK_CELL); cx <= Math.floor((x + reach) / DECK_CELL); cx++) {
              const key = deckCell(cx, cz);
              const list = this.deckCells.get(key);
              if (list) list.push(at);
              else this.deckCells.set(key, [at]);
            }
        }
      }
      const cu = cableHeights(centre, spec, look?.towers ?? 0, shape, decks);
      const n = Math.min(upTrack.length, downTrack.length, centre.length) / 3;
      const yUp = cu.y.slice(0, n),
        yDown = cu.y.slice(0, n);
      const up = makeLine(upTrack.slice(0, n * 3), yUp, false);
      const down = makeLine(downTrack.slice(0, n * 3), yDown, true);
      const path: THREE.Vector3[] = [];
      const drop = spec.surface ? spec.cable - 1 : 0;
      const pushPath = (i: number) => path.push(new THREE.Vector3(up.p[i * 3], up.p[i * 3 + 1] - drop, up.p[i * 3 + 2]));
      const bends = [...cu.towers, ...(shape ? [stepsOverDeck(centre, 0, shape), last - stepsOverDeck(centre, last, shape)] : [])];
      for (let i = 0; i < n; i++) if (i % 2 === 0 || i === n - 1 || bends.includes(i)) pushPath(i);
      const u0 = this.dirAt(centre, 0),
        u1 = this.dirAt(centre, n - 1);
      if (shape) {
        const deckY = up.p[1] - shape.low + 3;
        path.unshift(new THREE.Vector3(up.p[0] - u0.x * 2, deckY, up.p[2] - u0.z * 2));
        path.unshift(new THREE.Vector3(up.p[0] - u0.x * shape.half, deckY, up.p[2] - u0.z * shape.half));
      }
      const towers = cu.towers.map((i) => new THREE.Vector3(centre[i * 3], centre[i * 3 + 2], centre[i * 3 + 1]));
      for (let t = 1; t < towers.length - 1; t++) {
        const { x, z } = towers[t],
          r = spec.surface ? 0.25 : 0.45;
        liftTowers.push(x, z, r);
        addTallSolid(x, z, r, cu.y[cu.towers[t]]);
      }

      const drawnAt = Array.from({ length: n }, (_, i) => i).filter((i) => i % CABLE_STEPS === 0 || i === n - 1 || bends.includes(i));
      if (spec.carrier) {
        const ropes: number[] = [];
        const point = (i: number) => ropes.push(centre[i * 3], cu.y[i], centre[i * 3 + 1]);
        for (const i of drawnAt) point(i);
        if (spec.surface) addLiftLine(ropes, spec.gap + TOW_SIDE_M, CHAIR_ROOM.over, spec.cable + 1);
        else addLiftLine(ropes, spec.gap + CHAIR_ROOM.side, CHAIR_ROOM.over, CHAIR_ROOM.under);
      }
      if (shape)
        for (const [end, u] of [
          [0, u0],
          [n - 1, u1],
        ] as const) {
          const x = centre[end * 3],
            z = centre[end * 3 + 1],
            y = cu.y[end],
            h = shape.half;
          addLiftLine([x - u.x * h, y, z - u.z * h, x + u.x * h, y, z + u.z * h], shape.width / 2 + STATION_EAVES_M, STATION_TOP_M, shape.low + 1);
        }

      const rt: LiftRuntime = {
        data,
        spec,
        up,
        down,
        towers,
        path,
        carrierStart: 0,
        carrierCount: 0,
        offset: idOffset(data.id),
        lag: 0,
        ridden: false,
        groups: look?.groups,
        tint: look?.bubble,
      };
      if (shape) {
        rt.topTurn = makeTurn(up, true, down, false, u1.x, u1.z);
        rt.bottomTurn = makeTurn(down, true, up, false, -u0.x, -u0.z);
      }
      if (spec.carrier) {
        rt.carrierStart = counts[spec.carrier];
        rt.carrierCount = look?.groups ? look.groups[0] * look.groups[1] : Math.floor(this.loopLength(rt) / spec.spacing);
        counts[spec.carrier] += rt.carrierCount;
      }
      this.lifts.push(rt);
      this.byId.set(data.id, rt);

      if (spec.carrier === null) {
        for (let i = 0; i < n; i++) carpetPts.push(centre[i * 3], centre[i * 3 + 2], centre[i * 3 + 1]);
        carpetPts.push(NaN, NaN, NaN);
        continue;
      }

      for (let t = 1; t < towers.length - 1; t++) {
        const p = towers[t];
        const top = cu.y[cu.towers[t]];
        const dir = this.dirAt(centre, cu.towers[t]);
        const h = top - p.y + 0.6;
        const rot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(dir.x, dir.z));
        towerMats.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y - 1, p.z), rot, new THREE.Vector3(1, h + 1, 1)));
        barMats.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, top + 0.5, p.z), rot, new THREE.Vector3(spec.gap * 2 + 1, 1, 1)));
        if (!spec.surface) padMats.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y - 0.3, p.z), rot, new THREE.Vector3(1, 1, 1)));
      }
      for (const { p } of [up, down]) {
        // makeLine turned the way down round
        const at = p === up.p ? drawnAt : drawnAt.map((i) => n - 1 - i).reverse();
        for (let k = 1; k < at.length; k++) for (const i of [at[k - 1], at[k]]) cablePts.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
      }
      for (const turn of [rt.topTurn, rt.bottomTurn]) {
        if (!turn) continue;
        const segs = 8;
        for (let k = 0; k < segs; k++) {
          turnAt(turn, (k / segs) * turn.length, this.tmp);
          turnAt(turn, ((k + 1) / segs) * turn.length, this.tmp2);
          cablePts.push(this.tmp.x, this.tmp.y, this.tmp.z, this.tmp2.x, this.tmp2.y, this.tmp2.z);
        }
      }
      for (const end of [0, n - 1]) {
        const dir = this.dirAt(centre, end);
        const x = centre[end * 3],
          z = centre[end * 3 + 1],
          g = decks ? decks[end === 0 ? 0 : 1] : centre[end * 3 + 2];
        const rot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(dir.x, dir.z));
        if (!shape) {
          const inward = end === 0 ? 1 : -1;
          this.hutPlaces.push({ x, z, dx: dir.x * inward, dz: dir.z * inward, sx: dir.z, sz: -dir.x, gap: spec.gap });
          let ends = wheels.get(spec.cable);
          if (!ends) wheels.set(spec.cable, (ends = { gap: spec.gap, mats: [] }));
          ends.mats.push(new THREE.Matrix4().compose(new THREE.Vector3(x, cu.y[end] - spec.cable, z), rot, this.one));
          liftTowers.push(x, z, TOW_MAST_R);
          continue;
        }
        const gondoliDetail = data.id === featureAnchor("lift.gondola2000") && spec.carrier === "gondola";
        const key = `${shape.gap}|${shape.half}|${shape.low}|${gondoliDetail ? 1 : 0}`;
        let kind = stationKinds.get(key);
        if (!kind) stationKinds.set(key, (kind = { shape, gondoliDetail, mats: [] }));
        kind.mats.push(new THREE.Matrix4().compose(new THREE.Vector3(x, g, z), rot, this.one));
        if (end === 0) {
          const gx = x - dir.x * shape.half,
            gz = z - dir.z * shape.half;
          let gate = gates.get(key);
          if (!gate) gates.set(key, (gate = { shape, mats: [] }));
          gate.mats.push(new THREE.Matrix4().compose(new THREE.Vector3(gx, g, gz), rot, this.one));
          standGate(gx, gz, dir.x, dir.z, shape.gap, shape.width);
        }
        // the roof's posts stand beside the queue maze's outer ropes; people and cars go round them
        for (const side of [-1, 1])
          for (const along of [-1, 0, 1]) {
            const a = along * (shape.half - 0.5),
              b = side * (shape.width / 2 - 0.3);
            const px = x + dir.x * a + dir.z * b,
              pz = z + dir.z * a - dir.x * b;
            addThinPole(px, pz, 0.25, "liftStation");
            liftTowers.push(px, pz, 0.25);
          }
        glow.add(x, z, 30, 0.6, { ownPower: true });
        lights.push({ x, y: g + shape.roof - 0.5, z, color: new THREE.Color("#ffe2b0"), intensity: 120, distance: 30, ownPower: true });
      }
    }

    const lambertVC = artMaterial("things", new THREE.MeshLambertMaterial({ vertexColors: true }));
    const towers = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.22, 0.32, 1, 8, 1, true).translate(0, 0.5, 0),
      new THREE.MeshLambertMaterial({ color: "#7d8288" }),
      towerMats.length,
    );
    towerMats.forEach((mm, i) => towers.setMatrixAt(i, mm));
    towers.computeBoundingSphere();
    const bars = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.25, 0.3), new THREE.MeshLambertMaterial({ color: "#5c6066" }), barMats.length);
    barMats.forEach((mm, i) => bars.setMatrixAt(i, mm));
    bars.computeBoundingSphere();
    this.group.add(towers, bars);
    if (padMats.length) {
      const padGeo = mergeParts([
        painted(new THREE.CylinderGeometry(0.62, 0.62, 1.2, 10).translate(0, 0.6, 0), "#d42a1e"),
        painted(new THREE.CylinderGeometry(0.63, 0.63, 0.5, 10).translate(0, 1.45, 0), "#f2c200"),
        painted(new THREE.CylinderGeometry(0.62, 0.62, 0.5, 10).translate(0, 1.95, 0), "#d42a1e"),
        painted(new THREE.CylinderGeometry(0.64, 0.6, 0.12, 10).translate(0, 2.26, 0), "#eef3fa"),
      ]);
      const pads = new THREE.InstancedMesh(padGeo, new THREE.MeshLambertMaterial({ vertexColors: true }), padMats.length);
      padMats.forEach((mm, i) => pads.setMatrixAt(i, mm));
      pads.computeBoundingSphere();
      pads.name = "tower-pads";
      this.group.add(pads);
    }

    const stationMat = artMaterial("scenery", new THREE.MeshLambertMaterial({ vertexColors: true, emissive: "#ffb050", emissiveIntensity: 0 }));
    this.stationMat = stationMat;
    this.instanced = (geo: THREE.BufferGeometry, mats: THREE.Matrix4[], name: string): THREE.InstancedMesh | undefined => {
      if (!mats.length) return undefined;
      const im = new THREE.InstancedMesh(geo, stationMat, mats.length);
      mats.forEach((mm, i) => im.setMatrixAt(i, mm));
      im.computeBoundingSphere();
      im.name = name;
      this.group.add(im);
      return im;
    };
    for (const [rope, { gap, mats }] of wheels) this.instanced(towWheelGeo(gap, rope), mats, "tow-wheels");
    for (const { shape, gondoliDetail, mats } of stationKinds.values()) {
      const low = stationGeo(shape);
      const high = gondoliDetail ? stationGeo(shape, true) : low;
      const mesh = this.instanced(hiDetail() && gondoliDetail ? high : low, mats, gondoliDetail ? "gondoli-stations" : "lift-stations");
      if (mesh && gondoliDetail) stationLods.push({ mesh, low, high });
    }
    for (const { shape, mats } of gates.values()) this.instanced(gateGeo(shape.gap, shape.width), mats, "lift-gates");

    this.group.add(cableMesh(cablePts, "#1d1f24"));

    if (carpetPts.length) {
      const pos: number[] = [];
      for (let i = 0; i + 5 < carpetPts.length; i += 3) {
        const ax = carpetPts[i],
          ay = carpetPts[i + 1],
          az = carpetPts[i + 2];
        const bx = carpetPts[i + 3],
          by = carpetPts[i + 4],
          bz = carpetPts[i + 5];
        if (Number.isNaN(ax) || Number.isNaN(bx)) continue;
        const l = Math.hypot(bx - ax, bz - az) || 1;
        const ox = (-(bz - az) / l) * 0.6,
          oz = ((bx - ax) / l) * 0.6;
        const a1 = [ax - ox, ay + 0.25, az - oz],
          a2 = [ax + ox, ay + 0.25, az + oz];
        const b1 = [bx - ox, by + 0.25, bz - oz],
          b2 = [bx + ox, by + 0.25, bz + oz];
        pos.push(...a1, ...a2, ...b2, ...a1, ...b2, ...b1);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      this.group.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: "#2a2d33", side: THREE.DoubleSide })));
    }

    const shapes: Record<string, (high: boolean) => THREE.BufferGeometry> = {
      chair: chairGeo,
      bubble: chairGeo,
      gondola: gondolaGeo,
      tbar: (high) => towGeo("tbar", high),
      platter: (high) => towGeo("platter", high),
    };
    const carrierLods: { mesh: THREE.InstancedMesh; low: THREE.BufferGeometry; high: THREE.BufferGeometry }[] = [];
    for (const k of Object.keys(counts)) {
      if (!counts[k]) continue;
      const low = shapes[k](false),
        high = shapes[k](true);
      const im = new THREE.InstancedMesh(hiDetail() ? high : low, lambertVC, counts[k]);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.visible = false;
      im.userData.up = new Uint8Array(counts[k]);
      im.userData.taken = new Uint8Array(counts[k]);
      im.name = `lift-carrier-${k}`;
      this.carriers.set(k, im);
      const seen = new SeenInstances(im.geometry, lambertVC, counts[k], `lift-drawn-${k}`);
      this.drawn.push({ from: im, seen });
      this.group.add(im, seen.mesh);
      carrierLods.push({ mesh: seen.mesh, low, high });
    }
    quality.onChange(() => {
      const high = hiDetail();
      for (const lod of [...stationLods, ...carrierLods]) {
        lod.mesh.geometry = high ? lod.high : lod.low;
        if (lod.mesh.frustumCulled) lod.mesh.computeBoundingSphere();
      }
    });
    if (counts.bubble) {
      const shellGeo = new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.62);
      shellGeo.rotateX(-Math.PI / 2 + 0.35);
      shellGeo.scale(1.5, 1.0, 0.95);
      shellGeo.translate(0, -2.05, 0.05);
      const seen = new SeenInstances(
        shellGeo,
        artMaterial("bubbles", new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide })),
        counts.bubble,
        "chair-bubbles",
        { colored: true },
      );
      seen.mesh.renderOrder = 2;
      seen.mesh.userData.noShadow = true;
      const tints = new Float32Array(counts.bubble * 3);
      const c = new THREE.Color();
      for (const rt of this.lifts)
        if (rt.spec.carrier === "bubble") for (let k = 0; k < rt.carrierCount; k++) c.set(rt.tint ?? "#555").toArray(tints, (rt.carrierStart + k) * 3);
      this.shell = { seen, tints };
      this.group.add(seen.mesh);
    }
    this.update(0);
    for (const { from, seen } of this.drawn) {
      from.computeBoundingSphere();
      const { center } = from.boundingSphere as THREE.Sphere;
      seen.middle.copy(center);
      if (this.shell && from === this.carriers.get("bubble")) this.shell.seen.middle.copy(center);
    }
  }

  private stationMat: THREE.MeshLambertMaterial;
  private instanced: (geo: THREE.BufferGeometry, mats: THREE.Matrix4[], name: string) => THREE.InstancedMesh | undefined;
  private hutPlaces: HutPlace[] = [];

  /** The attendants' huts of the drag lifts, beside the empty rope. They go up last, where nothing else was put. */
  placeHuts(
    lifts: readonly LiftData[],
    ground: (x: number, z: number) => number,
    taken: (x: number, z: number, r: number) => boolean,
    onRun: (x: number, z: number, r: number) => boolean,
    solid: (x: number, z: number, half: number, yaw: number) => void,
  ): void {
    const mats: THREE.Matrix4[] = [];
    const up = new THREE.Vector3(0, 1, 0);
    for (const h of this.hutPlaces) {
      const free = HUT_PLACES.map(([along, out]) => {
        const aside = h.gap + HUT_ASIDE_M + out;
        return { x: h.x + h.dx * along + h.sx * aside, z: h.z + h.dz * along + h.sz * aside };
      }).filter(({ x, z }) => !underLift(lifts, x, z, HUT_LINE_CLEAR_M) && !taken(x, z, HUT_M * 0.75));
      const spot = free.find(({ x, z }) => !onRun(x, z, HUT_RUN_CLEAR_M));
      if (!spot) continue;
      const { x, z } = spot;
      const yaw = Math.atan2(h.dx, h.dz);
      const half = HUT_M / 2;
      let low = Infinity,
        high = -Infinity;
      for (const a of [-half, half])
        for (const b of [-half, half]) {
          const y = ground(x + h.dx * a + h.sx * b, z + h.dz * a + h.sz * b);
          low = Math.min(low, y);
          high = Math.max(high, y);
        }
      const height = HUT_H + (high - low) / 2;
      mats.push(
        new THREE.Matrix4().compose(new THREE.Vector3(x, low, z), new THREE.Quaternion().setFromAxisAngle(up, yaw), new THREE.Vector3(HUT_M, height, HUT_M)),
      );
      solid(x, z, half, yaw);
    }
    this.instanced(hutGeo(), mats, "lift-huts");
  }
  private shell: { seen: SeenInstances; tints: Float32Array } | null = null;

  /** Picks the carriers for the picture about to be drawn. */
  pick(views: DrawnViews): void {
    this.takeChairs(views);
    for (const { from, seen } of this.drawn) this.pickFrom(from, seen, null, views.picture, views.shade);
    const bubbles = this.carriers.get("bubble");
    if (this.shell && bubbles) this.pickFrom(bubbles, this.shell.seen, this.shell.tints, views.picture, null);
  }

  private pickFrom(from: THREE.InstancedMesh, seen: SeenInstances, tints: Float32Array | null, picture: THREE.Frustum, shade: THREE.Frustum | null): void {
    const places = from.instanceMatrix.array;
    const taken = from.userData.taken as Uint8Array;
    const shape = shapeSphere(seen.mesh.geometry);
    seen.clear();
    for (let i = 0; i < from.count; i++)
      if (!taken[i] && (seesInstance(picture, places, i * 16, shape) || (shade && seesInstance(shade, places, i * 16, shape)))) seen.add(places, tints, i);
    seen.send();
  }

  private dirAt(track: number[], i: number): THREE.Vector3 {
    const n = track.length / 3;
    const a = Math.max(0, i - 2),
      b = Math.min(n - 1, i + 2);
    return new THREE.Vector3(track[b * 3] - track[a * 3], 0, track[b * 3 + 1] - track[a * 3 + 1]).normalize();
  }

  private loopLength(rt: LiftRuntime): number {
    return rt.up.length * 2 + (rt.topTurn?.length ?? 0) + (rt.bottomTurn?.length ?? 0);
  }

  deckAt(x: number, z: number): number {
    const d = this.decks;
    let top = -Infinity;
    const near = this.deckCells.get(deckCell(Math.floor(x / DECK_CELL), Math.floor(z / DECK_CELL)));
    if (!near) return top;
    for (const i of near) {
      const out = this.pastDeck(i, x, z, DECK_SKIRT);
      if (out <= DECK_SKIRT) top = Math.max(top, d[i + 6] - out * 2);
    }
    return top;
  }

  nearDeck(x: number, z: number, r: number): boolean {
    for (let i = 0; i < this.decks.length; i += 7) if (this.pastDeck(i, x, z, r) <= r) return true;
    return false;
  }

  private pastDeck(i: number, x: number, z: number, r: number): number {
    const d = this.decks;
    const rx = x - d[i],
      rz = z - d[i + 1];
    const a = Math.abs(rx * d[i + 2] + rz * d[i + 3]) - d[i + 4],
      b = Math.abs(rx * d[i + 3] - rz * d[i + 2]) - d[i + 5];
    if (a > r || b > r) return Infinity;
    return Math.hypot(Math.max(0, a), Math.max(0, b));
  }

  path(lift: LiftData): THREE.Vector3[] {
    const rt = this.byId.get(lift.id);
    return rt ? rt.path.map((p) => p.clone()) : [];
  }

  bottom(lift: LiftData): [number, number] {
    return lift.points[0];
  }

  setNight(n: number): void {
    this.stationMat.emissiveIntensity = 0.06 * n;
  }

  private stalled = new Set<string>();

  stall(id: string, stopped: boolean): void {
    if (stopped) this.stalled.add(id);
    else this.stalled.delete(id);
  }

  stands(id: string): boolean {
    return this.stalled.has(id);
  }

  hurry(id: string, sec: number): void {
    const rt = this.byId.get(id);
    if (!rt) return;
    const loop = this.loopLength(rt);
    rt.lag = (((rt.lag - sec * rt.spec.speed) % loop) + loop) % loop;
  }

  advance(dt: number, sharedSec: number | null = null): void {
    const next = sharedSec ?? this.time + dt;
    const passed = next - this.time;
    this.time = next;
    for (const rt of this.lifts) {
      const loop = this.loopLength(rt);
      const moved = passed * rt.spec.speed;
      if (this.stalled.has(rt.data.id)) rt.lag = (((rt.lag + moved) % loop) + loop) % loop;
      else if (rt.lag > 0 && moved > 0 && !rt.ridden) {
        const step = moved * CATCH_UP;
        const left = Math.min(rt.lag, loop - rt.lag);
        rt.lag = left <= step ? 0 : rt.lag * 2 > loop ? rt.lag + step : rt.lag - step;
      }
    }
  }

  /** Kept as given: whoever fills it goes on changing it. */
  riddenChairs: readonly RiddenChair[] = [];

  /** Marks the carriers that players' own chairs stand in for. */
  private takeChairs(views: DrawnViews): void {
    for (const rt of this.lifts) {
      rt.ridden = false;
      if (!rt.carrierCount || !rt.spec.carrier) continue;
      const im = this.carriers.get(rt.spec.carrier)!;
      for (let i = rt.carrierStart; i < rt.carrierStart + rt.carrierCount; i++) this.take(rt, im, i, views);
    }
  }

  roomBeside(x: number, z: number): boolean {
    const d = this.decks;
    for (let i = 0; i < d.length; i += 7) {
      const rx = x - d[i];
      const rz = z - d[i + 1];
      const along = Math.abs(rx * d[i + 2] + rz * d[i + 3]) - d[i + 4];
      const side = Math.abs(rx * d[i + 3] - rz * d[i + 2]) - d[i + 5];
      if (along < STATION_AHEAD_M && side < STATION_BESIDE_M) return false;
    }
    return true;
  }

  clearOfCarriers(x: number, y: number, z: number, fx: number, fz: number): number {
    const ahead = this.clearTowards(1, x, y, z, fx, fz);
    const back = this.clearTowards(-1, x, y, z, fx, fz);
    return ahead <= -back ? ahead : back;
  }

  private clearTowards(way: 1 | -1, x: number, y: number, z: number, fx: number, fz: number): number {
    let step = 0;
    for (let moved = true; moved; ) {
      moved = false;
      for (const rt of this.lifts) {
        if (!rt.carrierCount || !rt.spec.carrier) continue;
        const im = this.carriers.get(rt.spec.carrier)!;
        const { array } = im.instanceMatrix;
        const taken = im.userData.taken as Uint8Array;
        for (let i = rt.carrierStart; i < rt.carrierStart + rt.carrierCount; i++) {
          if (taken[i] || !hangsOver(array[i * 16 + 13] - y, rt.spec.surface)) continue;
          const dx = array[i * 16 + 12] - x;
          const dz = array[i * 16 + 14] - z;
          const along = dx * fx + dz * fz;
          if (Math.abs(dx * fz - dz * fx) > SAME_ROPE_M || Math.abs(along - step) > CLEAR_M - 0.01) continue;
          step = along + way * CLEAR_M;
          moved = true;
        }
      }
    }
    return step;
  }

  private take(rt: LiftRuntime, im: THREE.InstancedMesh, i: number, views: DrawnViews): void {
    const { array } = im.instanceMatrix;
    const { surface, spacing } = rt.spec;
    const taken = im.userData.taken as Uint8Array;
    const was = taken[i];
    const reach = was ? FREE_M : TAKEN_M;
    taken[i] = 0;
    // the two ropes of a drag lift are closer together than a carrier has to keep off
    if (surface && !(im.userData.up as Uint8Array)[i]) return;
    for (const c of this.riddenChairs) {
      if (!hangsOver(array[i * 16 + 13] - c.y, surface)) continue;
      const d = Math.hypot(array[i * 16 + 12] - c.chairX, array[i * 16 + 14] - c.chairZ);
      if (d < spacing) rt.ridden = true;
      if (d < reach && (was || !c.aside)) taken[i] = 1;
    }
    if (was && !taken[i] && this.wouldAppear(im, i, views)) taken[i] = 1;
  }

  private wouldAppear(im: THREE.InstancedMesh, i: number, { eye, picture }: DrawnViews): boolean {
    const { array } = im.instanceMatrix;
    const o = i * 16;
    if (Math.hypot(array[o + 12] - eye.x, array[o + 13] - eye.y, array[o + 14] - eye.z) > UNNOTICED_M) return false;
    return seesInstance(picture, array, o, shapeSphere(im.geometry));
  }

  update(dt: number, sharedSec: number | null = null): void {
    this.advance(dt, sharedSec);
    for (const rt of this.lifts) {
      if (!rt.carrierCount || !rt.spec.carrier) continue;
      const im = this.carriers.get(rt.spec.carrier)!;
      const L = rt.up.length;
      const tTop = rt.topTurn?.length ?? 0;
      const loop = this.loopLength(rt);
      const surface = rt.spec.surface;
      const start = rt.offset + this.time * rt.spec.speed + loop - rt.lag;
      const places = im.instanceMatrix.array as Float32Array;
      const ups = im.userData.up as Uint8Array;
      for (let k = 0; k < rt.carrierCount; k++) {
        const g = rt.groups;
        let s = (start + (g ? Math.floor(k / g[1]) * (loop / g[0]) + (k % g[1]) * 3.5 : k * rt.spec.spacing)) % loop;
        const goingUp = s < L;
        const turn = s < L ? null : s < L + tTop ? rt.topTurn : s >= 2 * L + tTop ? rt.bottomTurn : null;
        if (turn) {
          s -= turn === rt.topTurn ? L : 2 * L + tTop;
          turnAt(turn, s, this.tmp);
          turnHeading(turn, s, this.heading);
        } else {
          const line = goingUp ? rt.up : rt.down;
          if (!goingUp) s -= L + tTop;
          // the last two metres look back, so a carrier reaching the wheel keeps its heading
          const back = s > line.length - 2;
          line.at(back ? s - 2 : s + 2, this.tmp2);
          line.at(s, this.tmp);
          if (back) this.heading.subVectors(this.tmp, this.tmp2);
          else this.heading.subVectors(this.tmp2, this.tmp);
        }
        const leans = surface && goingUp;
        const o = (rt.carrierStart + k) * 16;
        carrierMatrix(places, o, this.tmp, this.heading, leans ? LEAN_COS : 1, leans ? LEAN_SIN : 0);
        if (surface && !goingUp) places[o + 5] = TOW_REELED_IN;
        ups[rt.carrierStart + k] = goingUp ? 1 : 0;
      }
    }
  }
}
