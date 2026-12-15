// Ski lifts: stations, towers, cables and moving carriers.
import * as THREE from "three";
import type { LiftData, LiftType, WorldFeatures } from "../types";
import type { Heightfield } from "./terrain";
import type { GlowMap, LightSource } from "./lights";
import { liftStation } from "./spots";
import { addThinPole } from "./thinSolids";
import { hiDetail, quality } from "../render/quality";

const STEP = 2;

interface LiftSpec {
  cable: number;
  gap: number;
  speed: number;
  spacing: number;
  carrier: "chair" | "gondola" | "tbar" | "platter" | "bubble" | null;
  surface: boolean;
}

function specFor(t: LiftType): LiftSpec {
  switch (t) {
    case "gondola":
      return { cable: 11, gap: 3.2, speed: 5, spacing: 45, carrier: "gondola", surface: false };
    case "chair_lift":
      return { cable: 9, gap: 3.0, speed: 4.5, spacing: 22, carrier: "chair", surface: false };
    case "t-bar":
    case "drag_lift":
      return { cable: 4.5, gap: 1.6, speed: 3, spacing: 16, carrier: "tbar", surface: true };
    case "platter":
      return { cable: 4, gap: 1.2, speed: 2.5, spacing: 14, carrier: "platter", surface: true };
    case "magic_carpet":
      return { cable: 0.3, gap: 0, speed: 1, spacing: 0, carrier: null, surface: true };
    default:
      return { cable: 6, gap: 2, speed: 3, spacing: 20, carrier: "chair", surface: false };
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
  constructor(
    readonly p: Float32Array,
    readonly length: number,
  ) {}
  at(s: number, out: THREE.Vector3): THREE.Vector3 {
    const n = this.p.length / 3;
    let f = s / STEP;
    f = f < 0 ? 0 : f > n - 1 ? n - 1 : f;
    const i = Math.min(n - 2, Math.floor(f)),
      t = f - i;
    const p = this.p;
    return out.set(
      p[i * 3] + (p[i * 3 + 3] - p[i * 3]) * t,
      p[i * 3 + 1] + (p[i * 3 + 4] - p[i * 3 + 1]) * t,
      p[i * 3 + 2] + (p[i * 3 + 5] - p[i * 3 + 2]) * t,
    );
  }
}

/** An open bottom or top station: a roofed deck the carriers run through at boarding height. */
interface StationShape {
  /** half its length along the line (m), as the queue and the entrance in spots.ts expect */
  half: number;
  /** the rope's height above the deck, so a chair seat or a cabin floor is about half a metre up */
  low: number;
  width: number;
  roof: number;
  /** the bull wheel's radius: half the distance between the up and down ropes */
  gap: number;
}

function stationShape(type: LiftType, spec: LiftSpec): StationShape | undefined {
  if (spec.surface || !spec.carrier) return undefined;
  const low = spec.carrier === "gondola" ? 4.1 : 3.2;
  return { half: liftStation(type).halfL, low, width: spec.gap * 2 + 6, roof: low + 1.6, gap: spec.gap };
}

/** A half circle round a bull wheel, from the end of one rope to the start of the other. */
interface Turn {
  cx: number;
  cz: number;
  /** unit vector from the centre to the start of the turn */
  ax: number;
  az: number;
  /** unit vector the turn bulges towards (out of the station's far end) */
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

/** Same start phase for every client: a lift's chairs must sit in the same places on every screen. */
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
  groups?: [number, number];
  tint?: string;
  /** round the top wheel (up rope to down rope) and the bottom wheel (down rope to up rope); none on drag lifts */
  topTurn?: Turn;
  bottomTurn?: Turn;
}

/** Ground track of a lift resampled every STEP metres: [x, z, groundY] triples. */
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
  if (station && decks) lowerAtStations(y, g, towers, station, decks);
  return { y, towers };
}

/**
 * How far the deck's base stands above the highest ground under it. The drawn terrain is a coarser mesh than the
 * heightfield (8 m cells on the lowest tier) and its close-up detail layer is pulled towards the camera, so a deck
 * that only just clears the heightfield shows snow coming up through it.
 */
const DECK_CLEAR = 0.2;
/** The deck's top above its base, as stationGeo builds it. */
const DECK_TOP = 0.15;
/** metres past a deck's edge over which its walking surface slopes down to the snow */
const DECK_SKIRT = 0.5;
/** side of the squares deckAt files the decks in, so a lookup far from every lift costs one map miss */
const DECK_CELL = 32;
const deckCell = (cx: number, cz: number): number => (cx + 4096) * 8192 + cz + 4096;

/**
 * A station deck's base height: the highest ground anywhere under its footprint, both the half on the line's side
 * and the half past the line's end, so no slope comes up through it.
 */
function stationGround(hf: Heightfield, x: number, z: number, dx: number, dz: number, st: StationShape): number {
  let top = -Infinity;
  const hw = st.width / 2;
  for (let a = -st.half; a <= st.half + 0.01; a += 1)
    for (let b = -hw; b <= hw + 0.01; b += 1) top = Math.max(top, hf.heightAt(x + dx * a + dz * b, z + dz * a - dx * b));
  return top + DECK_CLEAR;
}

/**
 * Inside a station the rope runs level at boarding height, so chairs and cabins come down to the deck and swing
 * round the bull wheel where people can see them; past the roof it climbs to the first tower.
 */
function lowerAtStations(y: Float32Array, g: (i: number) => number, towers: number[], st: StationShape, decks: readonly [number, number]): void {
  const n = y.length;
  const hs = Math.round(st.half / STEP);
  if (n < 2 * hs + 4) return;
  for (const end of [0, n - 1]) {
    const dir = end === 0 ? 1 : -1;
    const level = decks[end === 0 ? 0 : 1] + st.low;
    const inner = towers.length > 2 ? (end === 0 ? towers[1] : towers[towers.length - 2]) : (n - 1) >> 1;
    const reach = Math.abs(inner - end);
    for (let k = 0; k <= Math.min(hs, reach); k++) y[end + dir * k] = level;
    if (reach <= hs + 1) continue;
    const top = y[inner];
    for (let k = hs + 1; k < reach; k++) {
      const i = end + dir * k;
      const f = (k - hs) / (reach - hs);
      y[i] = Math.max(level + (top - level) * f - Math.sin(f * Math.PI) * 0.4, g(i) + st.low);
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
  return new Line(p, (n - 1) * STEP);
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [],
    nor: number[] = [],
    col: number[] = [];
  for (const p of parts) {
    const g = p.index ? p.toNonIndexed() : p;
    const pa = g.getAttribute("position"),
      na = g.getAttribute("normal"),
      ca = g.getAttribute("color");
    for (let i = 0; i < pa.count; i++) {
      pos.push(pa.getX(i), pa.getY(i), pa.getZ(i));
      nor.push(na.getX(i), na.getY(i), na.getZ(i));
      col.push(ca ? ca.getX(i) : 1, ca ? ca.getY(i) : 1, ca ? ca.getZ(i) : 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return g;
}
function colored(g: THREE.BufferGeometry, c: THREE.ColorRepresentation): THREE.BufferGeometry {
  const ng = g.toNonIndexed();
  const col = new THREE.Color(c);
  const n = ng.getAttribute("position").count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    a[i * 3] = col.r;
    a[i * 3 + 1] = col.g;
    a[i * 3 + 2] = col.b;
  }
  ng.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return ng;
}
function chairGeo(): THREE.BufferGeometry {
  return merge([
    colored(new THREE.BoxGeometry(0.08, 2.6, 0.08).translate(0, -1.3, 0), "#333"),
    colored(new THREE.BoxGeometry(2.6, 0.12, 0.6).translate(0, -2.6, 0.1), "#c0392b"),
    colored(new THREE.BoxGeometry(2.6, 0.7, 0.1).translate(0, -2.25, -0.2), "#c0392b"),
    colored(new THREE.BoxGeometry(2.6, 0.06, 0.06).translate(0, -1.75, 0.55), "#555"),
  ]);
}
function gondolaGeo(high = hiDetail()): THREE.BufferGeometry {
  const hanger = high ? 1.82 : 1.6;
  const parts = [colored(new THREE.BoxGeometry(0.1, hanger, 0.1).translate(0, -hanger / 2, 0), "#333")];
  if (!high) {
    parts.push(
      colored(new THREE.BoxGeometry(1.9, 1.9, 1.9).translate(0, -2.7, 0), "#1c1e22"),
      colored(new THREE.BoxGeometry(1.95, 0.7, 1.95).translate(0, -2.5, 0), "#5d6b78"),
      colored(new THREE.BoxGeometry(2.0, 0.15, 2.0).translate(0, -1.65, 0), "#2a2c30"),
    );
    return merge(parts);
  }
  // Chamfered cabin shell and four distinct smoked panes on each side. All cabin parts
  // remain one merged geometry under the existing carrier instance matrices.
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
  parts.push(colored(shell, "#27343d"));
  // broad front and rear glazing, split by substantial mullions into smoked panes
  for (const z of [-0.949, 0.949]) {
    for (const x of [-0.48, 0.48]) {
      parts.push(colored(new THREE.BoxGeometry(0.72, 0.92, 0.035).translate(x, -2.72, z), "#567684"));
      parts.push(colored(new THREE.BoxGeometry(0.69, 0.11, 0.006).translate(x, -2.33, z * 1.022), "#839ca8"));
    }
    parts.push(colored(new THREE.BoxGeometry(0.07, 1.12, 0.08).translate(0, -2.69, z), "#1b252c"));
    parts.push(colored(new THREE.BoxGeometry(1.55, 0.09, 0.08).translate(0, -2.15, z), "#bcc8cc"));
  }
  // narrow side windows, roof cap, lower rub rail, and a warm door marker
  for (const x of [-1.025, 1.025]) {
    for (const z of [-0.43, 0.43]) {
      parts.push(colored(new THREE.BoxGeometry(0.035, 0.92, 0.62).translate(x, -2.72, z), "#567684"));
      parts.push(colored(new THREE.BoxGeometry(0.006, 0.11, 0.59).translate(x * 1.02, -2.33, z), "#839ca8"));
    }
    parts.push(colored(new THREE.BoxGeometry(0.08, 1.12, 0.07).translate(x, -2.69, 0), "#1b252c"));
  }
  parts.push(
    colored(new THREE.BoxGeometry(1.84, 0.16, 1.9).translate(0, -1.91, 0), "#d8e0e2"),
    colored(new THREE.BoxGeometry(1.96, 0.13, 1.96).translate(0, -3.54, 0), "#bd3329"),
    colored(new THREE.BoxGeometry(0.1, 0.38, 0.06).translate(0.78, -2.8, 0.977), "#ffc65a"),
    colored(new THREE.BoxGeometry(2.05, 0.13, 2.05).translate(0, -1.81, 0), "#27343d"),
  );
  return merge(parts);
}
function tbarGeo(): THREE.BufferGeometry {
  return merge([
    colored(new THREE.CylinderGeometry(0.03, 0.03, 3.3, 4).translate(0, -1.65, 0), "#888"),
    colored(new THREE.BoxGeometry(1.0, 0.07, 0.07).translate(0, -3.3, 0), "#e0a020"),
  ]);
}
function platterGeo(): THREE.BufferGeometry {
  return merge([
    colored(new THREE.CylinderGeometry(0.03, 0.03, 3.0, 4).translate(0, -1.5, 0), "#888"),
    colored(new THREE.CylinderGeometry(0.22, 0.22, 0.05, 8).translate(0, -3.0, 0), "#e0a020"),
  ]);
}

function turnAt(t: Turn, s: number, out: THREE.Vector3): THREE.Vector3 {
  const th = Math.min(Math.PI, Math.max(0, s / t.r));
  const c = Math.cos(th),
    sn = Math.sin(th);
  return out.set(t.cx + (t.ax * c + t.bx * sn) * t.r, t.y0 + ((t.y1 - t.y0) * th) / Math.PI, t.cz + (t.az * c + t.bz * sn) * t.r);
}
function turnYaw(t: Turn, s: number): number {
  const th = Math.min(Math.PI, Math.max(0, s / t.r));
  return Math.atan2(-t.ax * Math.sin(th) + t.bx * Math.cos(th), -t.az * Math.sin(th) + t.bz * Math.cos(th));
}

/**
 * An open station in its own frame: +z up the line, the deck top at y 0.15, the bull wheel at the rope's height in
 * the middle. A roof on six posts, the drive house on the roof above the wheel, nothing at the sides or the ends,
 * so the queue, the wheel and the carriers coming round it are all in sight. About 560 triangles.
 */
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
    colored(new THREE.BoxGeometry(W, 0.6, L).translate(0, -0.15, 0), "#4a4e55"),
    colored(new THREE.BoxGeometry(W - 1, 5.5, L - 1).translate(0, -3.2, 0), "#6b6f75"),
  ];
  const postH = roof + 6;
  for (const x of [-1, 1])
    for (const z of [-1, 0, 1])
      parts.push(colored(new THREE.BoxGeometry(0.35, postH, 0.35).translate(x * (W / 2 - 0.3), postH / 2 - 6, z * (half - 0.5)), steel));
  for (const x of [-1, 1]) parts.push(colored(new THREE.BoxGeometry(0.3, 0.5, L).translate(x * (W / 2 - 0.3), roof - 0.25, 0), steel));
  parts.push(
    colored(new THREE.BoxGeometry(W + 1.22, 0.12, L + 1.22).translate(0, roof + 0.05, 0), lamp),
    colored(new THREE.BoxGeometry(W + 1.2, 0.45, L + 1.2).translate(0, roof + 0.25, 0), timber),
    colored(new THREE.BoxGeometry(W + 1.25, 0.12, L + 1.25).translate(0, roof + 0.52, 0), snow),
  );
  if (gondoliDetail) {
    // Visible drive hardware above the wheel and a large, clean roof fascia at the
    // signature station. Kept in the same merged station mesh and instance batch.
    parts.push(
      colored(new THREE.CylinderGeometry(0.12, 0.12, roof - low + 0.7, 10).translate(0, (roof + low) / 2, 0), "#313b43"),
      colored(new THREE.BoxGeometry(W + 0.9, 0.34, 0.3).translate(0, roof + 0.42, -L / 2 - 0.52), "#bd3329"),
      colored(new THREE.BoxGeometry(W + 0.55, 0.1, 0.18).translate(0, roof + 0.62, -L / 2 - 0.52), "#f1d178"),
      colored(new THREE.BoxGeometry(W + 1.12, 0.16, L + 1.12).translate(0, roof + 0.7, 0), "#52616b"),
    );
    // An open annular wheel with its spokes above the annulus. The legacy solid discs
    // below are intentionally omitted here so the new machinery remains visible.
    const rim = new THREE.RingGeometry(gap - 0.34, gap + 0.18, 32);
    rim.rotateX(-Math.PI / 2);
    rim.translate(0, low + 0.17, 0);
    parts.push(colored(rim, "#9aa1a9"));
    parts.push(colored(new THREE.CylinderGeometry(gap + 0.18, gap + 0.18, 0.28, 32, 1, true).translate(0, low + 0.15, 0), "#c0392b"));
    parts.push(colored(new THREE.CylinderGeometry(0.28, 0.28, 0.32, 16).translate(0, low + 0.15, 0), "#e4b74c"));
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const spoke = new THREE.BoxGeometry((gap - 0.45) * 2, 0.07, 0.14);
      spoke.rotateY(-a);
      spoke.translate(0, low + 0.25, 0);
      parts.push(colored(spoke, "#414a50"));
    }
  }
  // the bull wheel: a red rim round a grey spoke disc, hung from the drive shaft
  if (!gondoliDetail)
    parts.push(
      colored(new THREE.CylinderGeometry(gap + 0.1, gap + 0.1, 0.3, 24).translate(0, low + 0.15, 0), "#c0392b"),
      colored(new THREE.CylinderGeometry(gap - 0.35, gap - 0.35, 0.36, 24).translate(0, low + 0.15, 0), "#9aa1a9"),
      colored(new THREE.BoxGeometry(0.5, roof - low, 0.5).translate(0, (roof + low) / 2, 0), dark),
    );
  else parts.push(colored(new THREE.BoxGeometry(0.5, roof - low, 0.5).translate(0, (roof + low) / 2, 0), dark));
  const hw = gap + 0.6,
    hy = roof + 0.58;
  parts.push(
    colored(new THREE.BoxGeometry(hw * 2, 2.2, hw * 2).translate(0, hy + 1.1, 0), steel),
    colored(new THREE.BoxGeometry(hw * 2 + 0.04, 0.35, hw * 2 + 0.04).translate(0, hy + 1.45, 0), lamp),
    colored(new THREE.BoxGeometry(hw * 2 + 0.3, 0.15, hw * 2 + 0.3).translate(0, hy + 2.27, 0), snow),
  );
  return merge(parts);
}

/** The boarding gate at a bottom station's entrance: turnstiles across the queue lanes, rails out to the posts. */
function gateGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const x of [-3, -1.5, 0, 1.5, 3]) {
    parts.push(colored(new THREE.BoxGeometry(0.14, 1.0, 0.14).translate(x, 0.5, 0), "#2a2c30"));
    if (x < 3) parts.push(colored(new THREE.BoxGeometry(0.55, 0.05, 0.05).translate(x + 0.4, 0.88, 0), "#c8ccd2"));
  }
  for (const side of [-1, 1]) {
    parts.push(
      colored(new THREE.BoxGeometry(2.7, 0.07, 0.07).translate(side * 4.35, 0.95, 0), "#e0a020"),
      colored(new THREE.BoxGeometry(2.7, 0.07, 0.07).translate(side * 4.35, 0.5, 0), "#e0a020"),
    );
  }
  return merge(parts);
}

function insidePoly(x: number, z: number, poly: readonly (readonly number[])[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [x1, z1] = poly[i],
      [x2, z2] = poly[j];
    if (z1 > z !== z2 > z && x < ((x2 - x1) * (z - z1)) / (z2 - z1) + x1) c = !c;
  }
  return c;
}

/** Metres round a station's deck that a map building may not reach into: the roof overhangs it and the flags stand beside it. */
const STATION_MARGIN = 2.5;

/**
 * The map's own buildings that a chairlift or gondola station runs into or crowds, within STATION_MARGIN of its
 * deck. The open station stands in their place, so they are left out of the world: otherwise people would queue
 * into their walls and the roof would cut through theirs. A venue's building is always kept.
 */
export function stationBuildingIds(f: WorldFeatures): Set<string> {
  const out = new Set<string>();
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
      for (const bd of f.buildings) {
        if (bd.venueId || out.has(bd.id)) continue;
        // a building corner inside the station's footprint or its margin, or the footprint's own points inside the building
        const hl = shape.half + STATION_MARGIN,
          hw = shape.width / 2 + STATION_MARGIN;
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

export class Lifts {
  readonly group = new THREE.Group();
  private lifts: LiftRuntime[] = [];
  private byId = new Map<string, LiftRuntime>();
  private carriers = new Map<string, THREE.InstancedMesh>();
  private time = 0;
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private one = new THREE.Vector3(1, 1, 1);
  /** each station deck as [x, z, dir x, dir z, half length, half width, top y], for deckAt */
  private decks: number[] = [];
  /** the decks (offsets into decks) reaching into each DECK_CELL square: heightAt asks deckAt everywhere on the map */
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
    const gateMats: THREE.Matrix4[] = [];
    const huts: THREE.Matrix4[] = [];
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
      for (let i = 0; i < n; i += 2) pushPath(i);
      if ((n - 1) % 2) pushPath(n - 1);
      const u0 = this.dirAt(centre, 0),
        u1 = this.dirAt(centre, n - 1);
      // the ride starts at the boarding gate: the rider walks the deck to the wheel instead of jumping onto it
      // stepLift draws the rider 2.5 m under the path, so this point puts them on the deck at the gate
      // it stays at deck height until two metres short of the wheel, so a gondola's rider steps up into the cabin
      // there instead of rising through the air all the way from the gate
      if (shape) {
        const deckY = up.p[1] - shape.low + 3;
        path.unshift(new THREE.Vector3(up.p[0] - u0.x * 2, deckY, up.p[2] - u0.z * 2));
        path.unshift(new THREE.Vector3(up.p[0] - u0.x * shape.half, deckY, up.p[2] - u0.z * shape.half));
      }
      const towers = cu.towers.map((i) => new THREE.Vector3(centre[i * 3], centre[i * 3 + 2], centre[i * 3 + 1]));
      for (let t = 1; t < towers.length - 1; t++) liftTowers.push(towers[t].x, towers[t].z, spec.surface ? 0.25 : 0.45);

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
      for (const line of [up, down]) {
        const k = 5;
        let i = 0;
        for (; i + k < n; i += k)
          cablePts.push(line.p[i * 3], line.p[i * 3 + 1], line.p[i * 3 + 2], line.p[(i + k) * 3], line.p[(i + k) * 3 + 1], line.p[(i + k) * 3 + 2]);
        if (i < n - 1)
          cablePts.push(line.p[i * 3], line.p[i * 3 + 1], line.p[i * 3 + 2], line.p[(n - 1) * 3], line.p[(n - 1) * 3 + 1], line.p[(n - 1) * 3 + 2]);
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
          huts.push(new THREE.Matrix4().compose(new THREE.Vector3(x, g, z), rot, new THREE.Vector3(3, 2.6, 3)));
          continue;
        }
        const gondoliDetail = data.id === "lift23480535" && spec.carrier === "gondola";
        const key = `${shape.gap}|${shape.half}|${shape.low}|${gondoliDetail ? 1 : 0}`;
        let kind = stationKinds.get(key);
        if (!kind) stationKinds.set(key, (kind = { shape, gondoliDetail, mats: [] }));
        kind.mats.push(new THREE.Matrix4().compose(new THREE.Vector3(x, g, z), rot, this.one));
        if (end === 0) gateMats.push(new THREE.Matrix4().compose(new THREE.Vector3(x - dir.x * shape.half, g, z - dir.z * shape.half), rot, this.one));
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
        glow.add(x, z, 30, 0.6);
        lights.push({ x, y: g + shape.roof - 0.5, z, color: new THREE.Color("#ffe2b0"), intensity: 120, distance: 30 });
      }
    }

    const lambertVC = new THREE.MeshLambertMaterial({ vertexColors: true });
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
      const padGeo = merge([
        colored(new THREE.CylinderGeometry(0.62, 0.62, 1.2, 10).translate(0, 0.6, 0), "#d42a1e"),
        colored(new THREE.CylinderGeometry(0.63, 0.63, 0.5, 10).translate(0, 1.45, 0), "#f2c200"),
        colored(new THREE.CylinderGeometry(0.62, 0.62, 0.5, 10).translate(0, 1.95, 0), "#d42a1e"),
        colored(new THREE.CylinderGeometry(0.64, 0.6, 0.12, 10).translate(0, 2.26, 0), "#eef3fa"),
      ]);
      const pads = new THREE.InstancedMesh(padGeo, new THREE.MeshLambertMaterial({ vertexColors: true }), padMats.length);
      padMats.forEach((mm, i) => pads.setMatrixAt(i, mm));
      pads.computeBoundingSphere();
      pads.name = "tower-pads";
      this.group.add(pads);
    }

    const stationMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: "#ffb050", emissiveIntensity: 0 });
    this.stationMat = stationMat;
    const instanced = (geo: THREE.BufferGeometry, mats: THREE.Matrix4[], name: string): THREE.InstancedMesh | undefined => {
      if (!mats.length) return undefined;
      const im = new THREE.InstancedMesh(geo, stationMat, mats.length);
      mats.forEach((mm, i) => im.setMatrixAt(i, mm));
      im.computeBoundingSphere();
      im.name = name;
      this.group.add(im);
      return im;
    };
    // the drag lifts' drive hut stays a small closed box beside the track
    instanced(
      merge([
        colored(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), "#7a5a40"),
        colored(new THREE.BoxGeometry(1.08, 0.06, 1.08).translate(0, 1.03, 0), "#eef3fa"),
        colored(new THREE.BoxGeometry(1.01, 0.12, 0.6).translate(0, 0.55, 0), "#ffcf80"),
      ]),
      huts,
      "lift-huts",
    );
    for (const { shape, gondoliDetail, mats } of stationKinds.values()) {
      const low = stationGeo(shape);
      const high = gondoliDetail ? stationGeo(shape, true) : low;
      const mesh = instanced(hiDetail() && gondoliDetail ? high : low, mats, gondoliDetail ? "gondoli-stations" : "lift-stations");
      if (mesh && gondoliDetail) stationLods.push({ mesh, low, high });
    }
    instanced(gateGeo(), gateMats, "lift-gates");

    const cg = new THREE.BufferGeometry();
    cg.setAttribute("position", new THREE.Float32BufferAttribute(cablePts, 3));
    const cables = new THREE.LineSegments(cg, new THREE.LineBasicMaterial({ color: "#1d1f24" }));
    this.group.add(cables);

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

    const geos: Record<string, () => THREE.BufferGeometry> = {
      chair: chairGeo,
      gondola: gondolaGeo,
      tbar: tbarGeo,
      platter: platterGeo,
      bubble: chairGeo,
    };
    let gondolaLod: { mesh: THREE.InstancedMesh; low: THREE.BufferGeometry; high: THREE.BufferGeometry } | undefined;
    for (const k of Object.keys(counts)) {
      if (!counts[k]) continue;
      const lowGondola = k === "gondola" ? gondolaGeo(false) : undefined;
      const highGondola = k === "gondola" ? gondolaGeo(true) : undefined;
      const im = new THREE.InstancedMesh(k === "gondola" ? (hiDetail() ? highGondola! : lowGondola!) : geos[k](), lambertVC, counts[k]);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false;
      im.userData.up = new Uint8Array(counts[k]);
      im.name = `lift-carrier-${k}`;
      this.carriers.set(k, im);
      this.group.add(im);
      if (k === "gondola") gondolaLod = { mesh: im, low: lowGondola!, high: highGondola! };
    }
    quality.onChange(() => {
      const high = hiDetail();
      for (const lod of stationLods) {
        lod.mesh.geometry = high ? lod.high : lod.low;
        lod.mesh.computeBoundingSphere();
      }
      if (gondolaLod) {
        gondolaLod.mesh.geometry = high ? gondolaLod.high : gondolaLod.low;
        gondolaLod.mesh.computeBoundingSphere();
      }
    });
    if (counts.bubble) {
      const shellGeo = new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.62);
      shellGeo.rotateX(-Math.PI / 2 + 0.35);
      shellGeo.scale(1.5, 1.0, 0.95);
      shellGeo.translate(0, -2.05, 0.05);
      const shell = new THREE.InstancedMesh(
        shellGeo,
        new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide }),
        counts.bubble,
      );
      shell.frustumCulled = false;
      shell.renderOrder = 2;
      shell.name = "chair-bubbles";
      const c = new THREE.Color();
      for (const rt of this.lifts)
        if (rt.spec.carrier === "bubble") for (let k = 0; k < rt.carrierCount; k++) shell.setColorAt(rt.carrierStart + k, c.set(rt.tint ?? "#555"));
      this.shell = shell;
      this.group.add(shell);
    }
    this.update(0);
  }

  private stationMat: THREE.MeshLambertMaterial;
  private shell: THREE.InstancedMesh | null = null;

  private dirAt(track: number[], i: number): THREE.Vector3 {
    const n = track.length / 3;
    const a = Math.max(0, i - 2),
      b = Math.min(n - 1, i + 2);
    return new THREE.Vector3(track[b * 3] - track[a * 3], 0, track[b * 3 + 1] - track[a * 3 + 1]).normalize();
  }

  private loopLength(rt: LiftRuntime): number {
    return rt.up.length * 2 + (rt.topTurn?.length ?? 0) + (rt.bottomTurn?.length ?? 0);
  }

  /**
   * The top of the station deck at (x, z), so people walk, queue and get off on it rather than on the snow under
   * it; just past its edge the surface slopes down to the snow in half a metre. -Infinity away from every deck.
   */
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

  /** Whether (x, z) is on a station deck or within r metres of one, for whatever must not stand there. */
  nearDeck(x: number, z: number, r: number): boolean {
    for (let i = 0; i < this.decks.length; i += 7) if (this.pastDeck(i, x, z, r) <= r) return true;
    return false;
  }

  /** How far (x, z) is outside deck i (0 on it), or Infinity once it is clearly more than r away. */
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

  /** Online, `sharedSec` is the server clock in seconds and the chairs follow it; offline pass null. */
  update(dt: number, sharedSec: number | null = null): void {
    this.time = sharedSec ?? this.time + dt;
    for (const rt of this.lifts) {
      if (!rt.carrierCount || !rt.spec.carrier) continue;
      const im = this.carriers.get(rt.spec.carrier)!;
      const L = rt.up.length;
      const tTop = rt.topTurn?.length ?? 0;
      const loop = this.loopLength(rt);
      const surface = rt.spec.surface;
      for (let k = 0; k < rt.carrierCount; k++) {
        const g = rt.groups;
        let s = (rt.offset + this.time * rt.spec.speed + (g ? Math.floor(k / g[1]) * (loop / g[0]) + (k % g[1]) * 3.5 : k * rt.spec.spacing)) % loop;
        const goingUp = s < L;
        let yaw: number;
        const turn = s < L ? null : s < L + tTop ? rt.topTurn : s >= 2 * L + tTop ? rt.bottomTurn : null;
        if (turn) {
          s -= turn === rt.topTurn ? L : 2 * L + tTop;
          turnAt(turn, s, this.tmp);
          yaw = turnYaw(turn, s);
        } else {
          const line = goingUp ? rt.up : rt.down;
          if (!goingUp) s -= L + tTop;
          // the last two metres look back, so a carrier reaching the wheel keeps its heading
          const back = s > line.length - 2;
          line.at(back ? s - 2 : s + 2, this.tmp2);
          line.at(s, this.tmp);
          yaw = back ? Math.atan2(this.tmp.x - this.tmp2.x, this.tmp.z - this.tmp2.z) : Math.atan2(this.tmp2.x - this.tmp.x, this.tmp2.z - this.tmp.z);
        }
        this.e.set(surface && goingUp ? -0.5 : 0, yaw, 0, "YXZ");
        this.q.setFromEuler(this.e);
        this.m.compose(this.tmp, this.q, this.one);
        im.setMatrixAt(rt.carrierStart + k, this.m);
        if (this.shell && rt.spec.carrier === "bubble") this.shell.setMatrixAt(rt.carrierStart + k, this.m);
        (im.userData.up as Uint8Array)[rt.carrierStart + k] = goingUp ? 1 : 0;
      }
      im.instanceMatrix.needsUpdate = true;
    }
    if (this.shell) this.shell.instanceMatrix.needsUpdate = true;
  }
}
