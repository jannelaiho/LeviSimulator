import * as THREE from "three";
import { mergeGeometries, toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { bevelBox } from "../world/mesh";
import { artMaterial, artValue } from "../art/hooks";
import { smooth01, smoothstep } from "../math.ts";
import { carVariant } from "../sim/vehicleOutline";
export { carVariant };
import { STEERING_WHEEL } from "./steeringWheel";

export type Role =
  | "paint"
  | "trim"
  | "black"
  | "glass"
  | "chrome"
  | "tyre"
  | "rim"
  | "head"
  | "tail"
  | "amber"
  | "plate"
  | "plateBlue"
  | "plateText"
  | "tint"
  | "snow"
  | "screenSnow"
  | "seat"
  | "steel"
  | "rubber"
  | "orange"
  | "blue"
  | "yellow"
  | "sign"
  | "led"
  | "white";

export const ROLE_HEX: Record<Role, number> = {
  paint: 0xffffff,
  trim: 0x2a2d31,
  black: 0x121315,
  glass: 0x1a2531,
  tint: 0x1a2531,
  chrome: 0xb8bfc6,
  tyre: 0x161616,
  rim: 0x878d94,
  head: 0xfff4dc,
  tail: 0xc81810,
  amber: 0xff8a10,
  plate: 0xf2f2ee,
  plateBlue: 0x1f3f9a,
  plateText: 0x151515,
  snow: 0xf2f6fc,
  screenSnow: 0xeef3fa,
  seat: 0x222326,
  steel: 0x6e757c,
  rubber: 0x1c1d1f,
  orange: 0xe8701a,
  blue: 0x1d3f9e,
  yellow: 0xf2c200,
  sign: 0xffd21a,
  led: 0xffa020,
  white: 0xf4f6f8,
};
const ROLE_COL = Object.fromEntries(Object.entries(ROLE_HEX).map(([k, v]) => [k, new THREE.Color(v)])) as Record<Role, THREE.Color>;
const SLUSH = new THREE.Color(0x8a8478);

export interface VPart {
  geo: THREE.BufferGeometry;
  role: Role;
  tag?: string;
  pivot?: [number, number, number];
  /** What an open door does to it: "floor" is left out inside the doorway, "keep" stays whole. Anything else is cut, and the piece goes with the door. */
  atDoor?: "floor" | "keep";
  /** Thin, but the shape is not itself without it: drawn on parked ones on every graphics level. */
  outline?: true;
}

/** A door of a car, by the seat it is for: driver, front passenger, and the two behind them. */
export interface Doorway {
  side: -1 | 1;
  /** Its edge as [back, up], going round one way with no hollow corner. */
  edge: readonly (readonly [number, number])[];
  /** The hinged end and the other one, metres back. */
  front: number;
  back: number;
  /** metres from the middle line */
  outside: number;
  skin: { low: number; high: number };
  floorY: number;
  /** Where the window starts. */
  belt: number;
  /** The windows are painted on, so the doorway needs its own ceiling. */
  solid: boolean;
  seat: number;
  /** It runs back along the side instead of swinging out. */
  slides?: boolean;
  /** Where one stands on the ground in front of a door high up, and the steps to it, as metres from the middle line and up. */
  stand?: number;
  steps?: readonly (readonly [number, number])[];
}

const PARKED_PART_MIN_VOLUME_M3 = 0.04;
const PARKED_VISIBLE_ROLES = new Set<Role>(["paint", "tint", "head", "tail", "snow", "plate", "plateBlue", "plateText", "amber", "white"]);

const PARKED_LOW_FACE_ROLES = new Set<Role>(["tint", "head", "tail", "plate"]);
const PARKED_LOW_MIN_VOLUME_M3 = 0.15;
const PARKED_LOW_MIN_FACE_M2 = 0.01;

function volumeOf(p: VPart): number {
  p.geo.computeBoundingBox();
  const b = p.geo.boundingBox!;
  return (b.max.x - b.min.x) * (b.max.y - b.min.y) * (b.max.z - b.min.z);
}

/** Parked meshes keep their readable silhouette, but do not need loose trim and badges from the drivable model. */
function keepParkedPart(p: VPart): boolean {
  return p.role === "tyre" || p.role === "rim" || !!p.outline || !!p.tag || PARKED_VISIBLE_ROLES.has(p.role) || volumeOf(p) >= PARKED_PART_MIN_VOLUME_M3;
}

/** The triangles that face `toward` by more than `least` (the cosine of the angle), and their area in square metres. */
function facing(g: THREE.BufferGeometry, toward: THREE.Vector3, least: number): { geo: THREE.BufferGeometry; area: number } {
  const pos = g.getAttribute("position");
  const tri = new THREE.Triangle();
  const n = new THREE.Vector3();
  const corners: number[] = [];
  let area = 0;
  for (let i = 0; i < pos.count; i += 3) {
    tri.setFromAttributeAndIndices(pos, i, i + 1, i + 2);
    if (tri.getNormal(n).dot(toward) <= least) continue;
    corners.push(i, i + 1, i + 2);
    area += tri.getArea();
  }
  const geo = new THREE.BufferGeometry();
  for (const name of Object.keys(g.attributes)) {
    const from = g.getAttribute(name);
    const to = new THREE.BufferAttribute(new Float32Array(corners.length * from.itemSize), from.itemSize);
    corners.forEach((c, i) => {
      for (let k = 0; k < from.itemSize; k++) to.setComponent(i, k, from.getComponent(c, k));
    });
    geo.setAttribute(name, to);
  }
  return { geo, area };
}

/** The way a flat piece on the outside of a car faces. */
function outward(g: THREE.BufferGeometry): THREE.Vector3 {
  const pos = g.getAttribute("position");
  const tri = new THREE.Triangle();
  const n = new THREE.Vector3();
  let largest = 0;
  for (let i = 0; i < pos.count; i += 3) {
    tri.setFromAttributeAndIndices(pos, i, i + 1, i + 2);
    if (tri.getArea() <= largest) continue;
    largest = tri.getArea();
    tri.getNormal(n);
  }
  g.computeBoundingBox();
  const at = g.boundingBox!.getCenter(new THREE.Vector3());
  at.y = 0;
  return at.dot(n) < 0 ? n.negate() : n;
}

function lowParkedPart(p: VPart): VPart | null {
  if (p.role === "tyre" || p.outline) return p;
  if (p.role === "rim") {
    p.geo.computeBoundingBox();
    const side = new THREE.Vector3(Math.sign(p.geo.boundingBox!.min.x + p.geo.boundingBox!.max.x), 0, 0);
    return { ...p, geo: facing(p.geo, side, 0.5).geo };
  }
  if (PARKED_LOW_FACE_ROLES.has(p.role)) {
    const { geo, area } = facing(p.geo, outward(p.geo), 0.9);
    return area < PARKED_LOW_MIN_FACE_M2 ? null : { ...p, geo };
  }
  return volumeOf(p) > PARKED_LOW_MIN_VOLUME_M3 ? p : null;
}

/** Parked things are drawn from their outer side alone, and a sheet of glass has two: this is the other one. */
function innerSide(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const inner = g.clone();
  for (const name of Object.keys(g.attributes)) {
    const from = g.getAttribute(name);
    const to = inner.getAttribute(name);
    const sign = name === "normal" ? -1 : 1;
    for (let i = 0; i < from.count; i++) for (let k = 0; k < from.itemSize; k++) to.setComponent(i, k, sign * from.getComponent(i + 2 - 2 * (i % 3), k));
  }
  return inner;
}

/** What is drawn of a car that only stands there. On low graphics windows, lamps and hubs are their outer faces alone. */
export function parkedParts(parts: readonly VPart[], lowEnd: boolean): VPart[] {
  const kept = lowEnd ? parts.map(lowParkedPart).filter((p) => p !== null) : parts.filter(keepParkedPart);
  return kept.flatMap((p) => (p.role === "glass" ? [p, { ...p, geo: innerSide(p.geo) }] : [p]));
}

export interface WheelSpec {
  x: number;
  z: number;
  r: number;
  w: number;
  front: boolean;
}
export type ShapeKind = "car" | "taxi" | "van" | "police" | "pickup" | "snowmobile" | "snowcat" | "bus" | "plow";
export interface VShape {
  parts: VPart[];
  wheels: WheelSpec[];
  L: number;
  W: number;
  screen: { y: number; z: number; rx: number; w: number; len: number } | null;
  plates: { x: number; y: number; z: number; face: number }[];
  labels: { text: string; bg: string; fg: string; w: number; h: number; x: number; y: number; z: number; ry: number }[];
  cam: [number, number];
  engine: [number, number, number];
  wheelR: number;
  rim: "alloy" | "steel" | "truck";
  beacons: { x: number; y: number; z: number; w: number; h: number; d: number; color: number }[];
  lamps: { x: number; y: number; z: number; tail: boolean }[];
  foot?: [number, number, number];
  seatY?: number;
  seatZ?: readonly [number, number];
  doors?: Doorway[];
  /** car-like kinds: the side profile the body was extruded from, for things that must follow the body */
  body?: BodyProfile;
}
/** metres: how far the black tray under a car hangs below its sills */
export const UNDER_TRAY = 0.09;
export interface BodyProfile {
  L: number;
  W: number;
  top: readonly (readonly [number, number])[];
  cabin: readonly (readonly [number, number])[];
  cabinW: number;
  tumble: readonly [number, number, number];
  plan: number;
  mirror: readonly [number, number];
  screen: readonly [readonly [number, number], readonly [number, number]];
  bumperY: number;
  plateR: readonly [number, number];
  roof: readonly [number, number, number];
  roofBox?: { x: number; z: number; len: number; w: number; top: number };
}

type P2 = [number, number];

function clean(g: THREE.BufferGeometry): THREE.BufferGeometry {
  for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
  return g.index ? g.toNonIndexed() : g;
}
function quad(a: P2, c: P2, b: P2, n: number): P2[] {
  const out: P2[] = [];
  for (let i = 1; i <= n; i++) {
    const t = i / n,
      u = 1 - t;
    out.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]);
  }
  return out;
}
function arc(cz: number, cy: number, r: number, a0: number, a1: number, n: number): P2[] {
  const out: P2[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    out.push([cz + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return out;
}
function shapeOf(pts: P2[]): THREE.Shape {
  const s = new THREE.Shape();
  const q = pts.filter((p, i) => i === 0 || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 1e-4);
  s.moveTo(q[0][0], q[0][1]);
  for (let i = 1; i < q.length; i++) s.lineTo(q[i][0], q[i][1]);
  return s;
}
let lowDetail = false;
function extrude(pts: P2[], width: number, bevel: number, holes: P2[][] = [], segs = 2): THREE.BufferGeometry {
  const s = shapeOf(pts);
  for (const h of holes) s.holes.push(shapeOf(h) as THREE.Path);
  const b = Math.min(bevel, width * 0.45);
  const depth = Math.max(0.001, width - 2 * b);
  const g = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: b > 0,
    bevelThickness: b,
    bevelSize: b,
    bevelOffset: -b,
    bevelSegments: lowDetail ? 1 : segs,
    curveSegments: 2,
  });
  g.deleteAttribute("uv");
  g.translate(0, 0, -depth / 2).rotateY(-Math.PI / 2);
  g.userData.smooth = true;
  return g;
}
const bx = (w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry =>
  Math.min(w, h, d) < 0.05 || lowDetail
    ? new THREE.BoxGeometry(w, h, d).translate(x, y, z)
    : bevelBox(w, h, d, Math.min(0.06, Math.min(w, h, d) * 0.25)).translate(x, y, z);
function slab(a: P2, b: P2, w: number, t: number, off: number): THREE.BufferGeometry {
  const dz = b[0] - a[0],
    dy = b[1] - a[1];
  const len = Math.hypot(dz, dy);
  const rx = -Math.atan2(dy, dz);
  const g = new THREE.BoxGeometry(w, t, len).rotateX(rx);
  const nY = Math.cos(rx),
    nZ = Math.sin(rx);
  return g.translate(0, (a[1] + b[1]) / 2 + nY * off, (a[0] + b[0]) / 2 + nZ * off);
}
function rod(ax: number, ay: number, az: number, bx2: number, by: number, bz: number, r: number, seg = 6): THREE.BufferGeometry {
  const a = new THREE.Vector3(ax, ay, az),
    b = new THREE.Vector3(bx2, by, bz);
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  g.applyQuaternion(q);
  return g.translate((ax + bx2) / 2, (ay + by) / 2, (az + bz) / 2);
}
function deformPos(g: THREE.BufferGeometry, fn: (v: THREE.Vector3) => void): void {
  const p = g.getAttribute("position") as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    fn(v);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  p.needsUpdate = true;
}

const wheelCache = new Map<string, { tyre: THREE.BufferGeometry; rim: THREE.BufferGeometry }>();
export function wheelGeos(r: number, w: number, detail = 1, style: "alloy" | "steel" | "truck" = "alloy") {
  const key = `${r},${w},${detail},${style}`;
  const hit = wheelCache.get(key);
  if (hit) return hit;
  const seg = detail ? 18 : 10;
  const rr = r * (style === "truck" ? 0.62 : 0.66);
  if (!detail) {
    const out = {
      tyre: colorize(clean(new THREE.CylinderGeometry(r, r, w, seg, 1).rotateZ(Math.PI / 2)), "tyre"),
      rim: colorize(clean(new THREE.CylinderGeometry(rr, rr, w + 0.01, 8, 1).rotateZ(Math.PI / 2)), style === "steel" ? "trim" : "rim"),
    };
    wheelCache.set(key, out);
    return out;
  }
  const prof: THREE.Vector2[] = [
    [rr * 0.98, -w / 2],
    [r - 0.05, -w / 2],
    [r - 0.015, -w / 2 + 0.025],
    [r, -w / 2 + 0.06],
    [r, w / 2 - 0.06],
    [r - 0.015, w / 2 - 0.025],
    [r - 0.05, w / 2],
    [rr * 0.98, w / 2],
  ].map(([a, b]) => new THREE.Vector2(a, b));
  const tyre = colorize(clean(new THREE.LatheGeometry(prof, seg).rotateZ(Math.PI / 2)), "tyre");
  const parts: THREE.BufferGeometry[] = [];
  const face = w / 2 - 0.03;
  parts.push(colorize(clean(new THREE.CylinderGeometry(rr, rr, w * 0.8 - 0.04, seg, 1).rotateZ(Math.PI / 2)), style === "steel" ? "trim" : "rim"));
  parts.push(colorize(clean(new THREE.CylinderGeometry(rr * 0.82, rr * 0.82, 0.02, seg, 1).rotateZ(Math.PI / 2).translate(face - 0.005, 0, 0)), "black"));
  const ns = style === "truck" || !detail ? 0 : 5;
  for (let i = 0; i < ns; i++) {
    const a = (i / ns) * Math.PI * 2;
    const sp = new THREE.BoxGeometry(0.03, rr * 0.8, rr * 0.22)
      .translate(0, rr * 0.4, 0)
      .rotateX(a)
      .translate(face, 0, 0);
    parts.push(colorize(clean(sp), style === "steel" ? "trim" : "rim"));
  }
  parts.push(
    colorize(
      clean(new THREE.CylinderGeometry(rr * 0.3, rr * 0.34, 0.05, 8, 1).rotateZ(Math.PI / 2).translate(face + 0.01, 0, 0)),
      style === "truck" ? "steel" : "chrome",
    ),
  );
  const rim = mergeGeometries(parts, false)!;
  const out = { tyre, rim };
  wheelCache.set(key, out);
  return out;
}

export function colorize(g: THREE.BufferGeometry, role: Role, dirtTop = 0.75, dirtBot = 0.3, y0 = 0, y1 = 0): THREE.BufferGeometry {
  const p = g.getAttribute("position");
  const n = p.count;
  const col = new Float32Array(n * 3);
  const dirt = new Float32Array(n);
  const base = ROLE_COL[role];
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const y = p.getY(i);
    c.copy(base);
    if (role === "paint") {
      const d = (1 - smoothstep(dirtBot, dirtTop, y)) * 0.75;
      dirt[i] = d;
      c.lerp(SLUSH, d);
    } else if ((role === "glass" || role === "tint") && y1 > y0) {
      const t = smoothstep(y0, y1, y);
      c.setRGB(base.r + t * 0.06, base.g + t * 0.08, base.b + t * 0.11);
    }
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setAttribute("dirt", new THREE.BufferAttribute(dirt, 1));
  return artValue("vehiclePart", { geometry: g, role, color: base }).geometry;
}

class B {
  parts: VPart[] = [];
  add(role: Role, geo: THREE.BufferGeometry, tag?: string, pivot?: [number, number, number]): THREE.BufferGeometry {
    this.parts.push({ geo, role, tag, pivot });
    return geo;
  }
  addOutline(role: Role, geo: THREE.BufferGeometry, tag?: string, pivot?: [number, number, number]): void {
    this.parts.push({ geo, role, tag, pivot, outline: true });
  }
  addAtDoor(atDoor: "floor" | "keep", role: Role, geo: THREE.BufferGeometry, tag?: string): void {
    this.parts.push({ geo, role, tag, atDoor });
  }
}

function finish(
  b: B,
  opt: { L: number; W: number; plan?: number; tumble?: [number, number, number]; dirtTop?: number; dirtBot?: number; noPlan?: Set<THREE.BufferGeometry> },
): VPart[] {
  const hl = opt.L / 2;
  const plan = opt.plan ?? 0.1;
  const [ty0, ty1, tk] = opt.tumble ?? [99, 100, 0];
  if (lowDetail)
    b.parts = b.parts.filter((p) => {
      if (p.role === "head" || p.role === "tail" || p.role === "plate" || p.role === "snow" || p.tag) return true;
      p.geo.computeBoundingBox();
      const s = new THREE.Vector3();
      p.geo.boundingBox!.getSize(s);
      return Math.max(s.x, s.y, s.z) > 0.2 && p.role !== "plateText";
    });
  for (const p of b.parts) {
    let g = clean(p.geo);
    const smooth = !!p.geo.userData.smooth;
    if (!opt.noPlan?.has(p.geo))
      deformPos(g, (v) => {
        const t = Math.min(1, Math.abs(v.z) / hl);
        let k = 1 - plan * Math.pow(t, 6);
        k *= 1 - tk * smoothstep(ty0, ty1, v.y);
        v.x *= k;
      });
    if (smooth) g = toCreasedNormals(g, 0.7);
    else if (!g.getAttribute("normal")) g.computeVertexNormals();
    g.computeBoundingBox();
    const bb = g.boundingBox!;
    p.geo = colorize(g, p.role, opt.dirtTop ?? 0.75, opt.dirtBot ?? 0.3, bb.min.y, bb.max.y);
  }
  return b.parts;
}

function plateParts(b: B, x: number, y: number, z: number, face: number): void {
  const zz = z + face * 0.008;
  const dir = face < 0 ? -1 : 1;
  b.add("plate", new THREE.BoxGeometry(0.46, 0.12, 0.012).translate(x, y, z));
  b.add("plateBlue", new THREE.BoxGeometry(0.05, 0.11, 0.004).translate(x - dir * 0.2, y, zz));
  for (let i = 0; i < 6; i++) {
    const cx = -0.12 + i * 0.058 + (i > 2 ? 0.035 : 0);
    b.add("plateText", new THREE.BoxGeometry(0.038, 0.07, 0.004).translate(x + dir * cx, y, zz));
  }
}

interface CarSpec {
  L: number;
  W: number;
  r: number;
  wzF: number;
  wzR: number;
  yb: number;
  tyreW: number;
  top: P2[];
  cabin: P2[];
  cabinW: number;
  tumble: [number, number, number];
  screen: [P2, P2];
  rearWin: [P2, P2] | null;
  dlo: P2[][];
  pillars: number[];
  pillarY: [number, number];
  seams: number[];
  seamY: [number, number];
  handles: number[];
  handleY: number;
  bumperY: number;
  headY: number;
  headX: number;
  headWH: [number, number];
  tailY: number;
  tailX: number;
  tailWH: [number, number];
  mirror: [number, number];
  plateF: number;
  plateR: [number, number];
  roof: [number, number, number];
  hood: [number, number, number];
  grille: [number, number, number];
  rim: "alloy" | "steel" | "truck";
}

function bottomWithArches(s: Pick<CarSpec, "r" | "wzF" | "wzR" | "yb" | "top">): P2[] {
  const a = s.r + 0.08;
  const cy = s.r;
  const out: P2[] = [];
  const zr = s.top[s.top.length - 1][0];
  const zf = s.top[0][0];
  out.push([Math.min(zr - 0.05, s.wzR + a + 0.05), s.yb]);
  out.push([s.wzR + a, s.yb]);
  out.push(...arc(s.wzR, cy, a, 0, Math.PI, 7).map(([z, y]) => [z, Math.max(y, s.yb)] as P2));
  out.push([s.wzR - a, s.yb]);
  out.push([s.wzF + a, s.yb]);
  out.push(...arc(s.wzF, cy, a, 0, Math.PI, 7).map(([z, y]) => [z, Math.max(y, s.yb)] as P2));
  out.push([s.wzF - a, s.yb]);
  out.push([Math.max(zf + 0.05, s.wzF - a - 0.05), s.yb]);
  return out;
}

function carLike(b: B, s: CarSpec, kind: ShapeKind, variant: number): void {
  const W = s.W;
  const lower = [...s.top, ...bottomWithArches(s)];
  b.addAtDoor("floor", "paint", extrude(lower, W, 0.07, [], 2), "body");
  b.addAtDoor("floor", "black", bx(W - 0.42, UNDER_TRAY + 0.29, s.L - 0.5, 0, s.yb + (0.29 - UNDER_TRAY) / 2, 0));
  for (const sx of [-1, 1])
    for (const wz of [s.wzF, s.wzR]) {
      const g = new THREE.CylinderGeometry(s.r + 0.07, s.r + 0.07, 0.3, 10, 1, false, 0, Math.PI).rotateZ(Math.PI / 2);
      b.addAtDoor("keep", "black", g.translate(sx * (W / 2 - 0.27), s.r, wz));
    }
  const hollow = !lowDetail && (kind === "car" || kind === "taxi" || kind === "pickup");
  if (!hollow) b.add("paint", extrude(s.cabin, s.cabinW, 0.08, [], 2), "cabin");
  else hollowCabin(b, s, kind);
  const tw = (y: number) => 1 - s.tumble[2] * smoothstep(s.tumble[0], s.tumble[1], y);
  const [A, Bp] = s.screen;
  const sw = s.cabinW * tw((A[1] + Bp[1]) / 2) - 0.14;
  b.add(
    hollow ? "glass" : "tint",
    slab([A[0] + (Bp[0] - A[0]) * 0.04, A[1] + (Bp[1] - A[1]) * 0.04], [A[0] + (Bp[0] - A[0]) * 0.96, A[1] + (Bp[1] - A[1]) * 0.96], sw, 0.012, 0.006),
  );
  if (s.rearWin) {
    const [C, D] = s.rearWin;
    b.add(
      hollow ? "glass" : "tint",
      slab(
        [C[0] + (D[0] - C[0]) * 0.06, C[1] + (D[1] - C[1]) * 0.06],
        [C[0] + (D[0] - C[0]) * 0.92, C[1] + (D[1] - C[1]) * 0.92],
        s.cabinW * tw((C[1] + D[1]) / 2) - 0.2,
        0.012,
        0.006,
      ),
    );
  }
  if (!hollow)
    for (const poly of s.dlo)
      for (const sx of [-1, 1]) {
        const g = extrude(poly, 0.01, 0, [], 1);
        g.userData.smooth = false;
        b.add("tint", g.translate(sx * (s.cabinW / 2 + 0.004), 0, 0));
      }
  for (const pz of s.pillars)
    for (const sx of [-1, 1])
      b.add(
        "black",
        new THREE.BoxGeometry(0.012, s.pillarY[1] - s.pillarY[0], 0.09).translate(sx * (s.cabinW / 2 + 0.009), (s.pillarY[0] + s.pillarY[1]) / 2, pz),
      );
  for (const z of s.seams)
    for (const sx of [-1, 1])
      b.add("black", new THREE.BoxGeometry(0.008, s.seamY[1] - s.seamY[0], 0.012).translate(sx * (W / 2 + 0.001), (s.seamY[0] + s.seamY[1]) / 2, z));
  for (const z of s.handles) for (const sx of [-1, 1]) b.add("trim", new THREE.BoxGeometry(0.03, 0.035, 0.16).translate(sx * (W / 2 + 0.01), s.handleY, z));
  for (const sx of [-1, 1]) b.add("amber", new THREE.BoxGeometry(0.012, 0.035, 0.07).translate(sx * (W / 2 + 0.004), s.bumperY + 0.32, s.wzF + s.r + 0.22));
  for (const sx of [-1, 1]) {
    b.add("black", bx(0.1, 0.13, 0.17, sx * (W / 2 + 0.1), s.mirror[1] + 0.06, s.mirror[0]));
    b.add("black", new THREE.BoxGeometry(0.12, 0.03, 0.05).translate(sx * (W / 2 + 0.02), s.mirror[1], s.mirror[0] + 0.03));
    b.add("tint", new THREE.BoxGeometry(0.075, 0.1, 0.005).translate(sx * (W / 2 + 0.1), s.mirror[1] + 0.06, s.mirror[0] + 0.088));
  }
  const fz = Math.min(...s.top.map((p) => p[0])),
    rz = Math.max(...s.top.map((p) => p[0]));
  b.add("black", bx(W + 0.04, 0.2, 0.16, 0, s.bumperY, fz + 0.03), "bumperF");
  b.add("black", bx(W + 0.04, 0.2, 0.16, 0, s.bumperY, rz - 0.03), "bumperR");
  const [gw, gh, gy] = s.grille;
  b.add("chrome", bx(gw + 0.06, gh + 0.05, 0.06, 0, gy, fz + 0.035));
  b.add("black", new THREE.BoxGeometry(gw, gh, 0.02).translate(0, gy, fz + 0.002));
  for (let i = 0; i < 4; i++) b.add("trim", new THREE.BoxGeometry(gw - 0.04, 0.012, 0.01).translate(0, gy - gh / 2 + ((i + 1) * gh) / 5, fz - 0.008));
  for (const sx of [-1, 1]) {
    b.add("trim", bx(s.headWH[0] + 0.05, s.headWH[1] + 0.05, 0.08, sx * s.headX, s.headY, fz + 0.05));
    b.add("head", bx(s.headWH[0], s.headWH[1], 0.06, sx * s.headX, s.headY, fz + 0.025));
    b.add("amber", bx(0.09, s.headWH[1] * 0.8, 0.05, sx * (s.headX + s.headWH[0] / 2 + 0.08), s.headY, fz + 0.04));
    b.add("head", new THREE.BoxGeometry(0.12, 0.06, 0.03).translate(sx * (W / 2 - 0.3), s.bumperY - 0.02, fz - 0.06));
    b.add("tail", bx(s.tailWH[0], s.tailWH[1], 0.06, sx * s.tailX, s.tailY, rz - 0.02));
    b.add("amber", new THREE.BoxGeometry(s.tailWH[0] * 0.9, 0.05, 0.02).translate(sx * s.tailX, s.tailY + s.tailWH[1] / 2 - 0.05, rz + 0.012));
    b.add("white", new THREE.BoxGeometry(s.tailWH[0] * 0.9, 0.04, 0.02).translate(sx * s.tailX, s.tailY - s.tailWH[1] / 2 + 0.05, rz + 0.012));
  }
  const [rz0, rz1, ry] = s.roof;
  const rw = s.cabinW * (1 - s.tumble[2]) - 0.12;
  b.add("snow", bevelBox(rw, 0.1, rz1 - rz0, 0.05).translate(0, ry + 0.05, (rz0 + rz1) / 2), "snowRoof");
  const [hz0, hz1, hy] = s.hood;
  b.add("snow", bevelBox(W - 0.4, 0.05, hz1 - hz0, 0.025).translate(0, hy + 0.02, (hz0 + hz1) / 2), "snowHood");
  for (const sx of [-1, 1])
    b.add(
      "snow",
      bevelBox(0.09, 0.08, s.wzR - s.wzF - 2 * (s.r + 0.14), 0.03).translate(sx * (W / 2 - 0.03), s.yb - 0.01, (s.wzF + s.wzR) / 2),
      "snowSill" + sx,
    );
  plateParts(b, 0, s.bumperY, fz - 0.06, -1);
  plateParts(b, 0, s.plateR[0], s.plateR[1], 1);
  if (!lowDetail) bodyDetails(b, s, kind, variant, fz, rz);
  const extra = Math.floor(variant / N_CAR_STYLES) % 3;
  const style = variant % N_CAR_STYLES;
  if (kind !== "police" && !lowDetail)
    for (const sx of [-1, 1])
      for (const wz of [s.wzF, s.wzR]) b.add("rubber", new THREE.BoxGeometry(0.2, 0.2, 0.012).translate(sx * (W / 2 - 0.2), s.yb + 0.02, wz + s.r + 0.1));
  if (kind === "car" && extra >= 1)
    b.add("steel", new THREE.CylinderGeometry(0.02, 0.02, 0.14, 5).rotateX(Math.PI / 2).translate(0, s.bumperY - 0.1, rz + 0.1));
  if (kind === "car" && extra >= 1 && style !== 7) {
    for (const sx of [-1, 1]) {
      b.add("trim", bx(0.05, 0.05, rz1 - rz0 - 0.1, sx * (rw / 2 + 0.02), ry + 0.06, (rz0 + rz1) / 2));
      for (const z of [rz0 + 0.1, rz1 - 0.1]) b.add("trim", new THREE.BoxGeometry(0.05, 0.06, 0.06).translate(sx * (rw / 2 + 0.02), ry + 0.02, z));
    }
    if (extra === 2) {
      for (const z of [rz0 + 0.35, rz1 - 0.35]) b.add("trim", new THREE.BoxGeometry(rw + 0.1, 0.03, 0.05).translate(0, ry + 0.1, z));
      const box2 = bevelBox(0.78, 0.32, 1.95, 0.12);
      deformPos(box2, (v) => {
        const t = Math.abs(v.z) / 0.975;
        v.y = v.y * (1 - 0.35 * t * t) - 0.04 * t * t;
        v.x *= 1 - 0.15 * t * t * t;
      });
      b.add(variant % 2 ? "black" : "white", box2.translate(variant % 4 === 0 ? 0 : 0.28, ry + 0.27, (rz0 + rz1) / 2 + 0.05));
    }
  }
}

function bodyDetails(b: B, s: CarSpec, kind: ShapeKind, variant: number, fz: number, rz: number): void {
  const W = s.W;
  const [A, Bp] = s.screen;
  const on = (a: P2, c: P2, t: number): P2 => [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t];
  for (const x of [-0.3, 0.2]) b.add("black", slab(on(A, Bp, 0.03), on(A, Bp, 0.06), 0.46, 0.012, 0.022).translate(x, 0, 0));
  for (const sx of [-1, 1]) {
    b.add("trim", bx(0.12, 0.06, 0.34, sx * (W / 2 - 0.12), s.bumperY - 0.12, fz + 0.12));
    b.add("amber", new THREE.BoxGeometry(0.012, 0.04, 0.06).translate(sx * (W / 2 + 0.004), s.bumperY + 0.32, rz - 0.3));
  }
  b.add("steel", new THREE.CylinderGeometry(0.035, 0.035, 0.1, 8).rotateX(Math.PI / 2).translate(-0.55, s.bumperY - 0.15, rz - 0.01));
  if (kind !== "pickup")
    b.add("steel", new THREE.CylinderGeometry(0.05, 0.05, 0.02, 8).rotateZ(Math.PI / 2).translate(W / 2 + 0.004, s.handleY - 0.05, s.wzR + 0.55));
  const [rz0, rz1, ry] = s.roof;
  if (kind === "car" || kind === "taxi") {
    b.add("black", rod(-0.62, ry - 0.02, rz1 - 0.15, -0.62, ry + 0.4, rz1 - 0.2, 0.011, 4));
  }
  if (kind === "pickup") {
    b.add("black", bx(0.56, 0.05, 0.05, 0, s.bumperY + 0.1, rz - 0.02));
  }
  if (kind === "van") {
    for (const sx of [-1, 1]) {
      b.add("black", bx(0.1, 0.05, 0.1, sx * (W / 2 - 0.24), s.bumperY - 0.14, rz - 0.04));
    }
    b.add("white", bx(0.5, 0.06, 0.7, 0.4, ry + 0.05, (rz0 + rz1) / 2));
  }
  if (kind === "police") {
    for (const sx of [-1, 1]) {
      b.add("black", bx(0.05, 0.38, 0.05, sx * 0.5, s.bumperY + 0.12, fz - 0.02));
      b.add("blue", bx(0.3, 0.07, 0.06, sx * 0.62, ry - 0.2, rz - 0.01));
    }
    b.add("black", bx(1.2, 0.07, 0.05, 0, s.bumperY + 0.31, fz - 0.02));
    b.add("black", rod(0.7, ry, rz - 0.6, 0.76, ry + 0.35, rz - 0.62, 0.012, 4));
  }
  if (kind === "taxi")
    for (const sx of [-1, 1])
      for (let i = 0; i < 10; i++)
        b.add("black", new THREE.BoxGeometry(0.008, 0.06, 0.12).translate(sx * (W / 2 + 0.005), s.handleY - 0.02 + (i % 2) * 0.06, -0.75 + i * 0.12));
}

function hollowCabin(b: B, s: CarSpec, kind: ShapeKind): void {
  const [A, Bp] = s.screen;
  const C = s.rearWin ? s.rearWin[0] : null;
  const zEnd = Math.max(...s.cabin.map((p) => p[0]));
  const top = s.cabin.filter((p) => p[0] >= Bp[0] - 1e-3 && p[0] <= (C ? C[0] : zEnd) + 1e-3 && p[1] >= Bp[1] - 0.025);
  const roof: P2[] = [
    ...top,
    ...top
      .slice()
      .reverse()
      .map(([z, y]) => [z, y - 0.07] as P2),
  ];
  b.add("paint", extrude(roof, s.cabinW, 0.05, [], 2), "cabin");
  for (const sx of [-1, 1]) {
    b.add("paint", slab(A, Bp, 0.1, 0.07, -0.02).translate(sx * (s.cabinW / 2 - 0.05), 0, 0));
    if (s.rearWin) b.add("paint", slab(s.rearWin[0], s.rearWin[1], 0.1, 0.07, -0.02).translate(sx * (s.cabinW / 2 - 0.05), 0, 0));
  }
  for (const sx of [-1, 1]) {
    const g = extrude(s.cabin, 0.01, 0, [], 1);
    g.userData.smooth = false;
    b.add("glass", g.translate(sx * (s.cabinW / 2 - 0.006), 0, 0));
  }
  const dlo = s.dlo.map((poly) => [Math.min(...poly.map((p) => p[0])), Math.max(...poly.map((p) => p[0]))]).sort((a, c) => a[0] - c[0]);
  const [py0, py1] = s.pillarY;
  const pill = (z0: number, z1: number, role: Role) => {
    if (z1 - z0 < 0.02) return;
    for (const sx of [-1, 1])
      b.add(role, new THREE.BoxGeometry(0.03, py1 - py0 + 0.06, z1 - z0).translate(sx * (s.cabinW / 2 + 0.004), (py0 + py1) / 2, (z0 + z1) / 2));
  };
  for (let i = 0; i + 1 < dlo.length; i++) pill(dlo[i][1], dlo[i + 1][0], "black");
  if (!s.rearWin || kind === "car") pill(dlo[dlo.length - 1][1] - 0.02, (C ? C[0] : zEnd) - 0.02, "paint");
  for (const sx of [-1, 1])
    b.add(
      "paint",
      new THREE.BoxGeometry(0.03, 0.05, (C ? C[0] : zEnd) - Bp[0]).translate(sx * (s.cabinW / 2 + 0.004), py1 + 0.03, (Bp[0] + (C ? C[0] : zEnd)) / 2),
    );
  if (kind === "pickup")
    b.add(
      "black",
      extrude(
        [
          [zEnd - 0.07, s.cabin[0][1]],
          [zEnd - 0.07, Bp[1] - 0.02],
          [zEnd - 0.01, Bp[1] - 0.04],
          [zEnd - 0.01, s.cabin[0][1]],
        ],
        s.cabinW - 0.04,
        0.02,
        [],
        1,
      ),
    );
  const belt = A[1];
  const zr = (C ? s.rearWin![1][0] : zEnd) - 0.08;
  b.addAtDoor("floor", "black", new THREE.BoxGeometry(s.cabinW - 0.1, 0.02, zr - A[0]).translate(0, belt + 0.01, (A[0] + zr) / 2));
  b.addAtDoor("keep", "black", bx(s.cabinW - 0.14, 0.13, 0.42, 0, belt + 0.06, A[0] + 0.32));
  const seatZ = A[0] + 0.95;
  const rearZ = Math.min(seatZ + 0.85, zr - 0.12);
  const sy = belt + Math.min(0, Bp[1] - 0.1 - (belt + 0.69));
  const wheel = new THREE.TorusGeometry(STEERING_WHEEL.r, 0.018, 5, 14).rotateX(-STEERING_WHEEL.tilt);
  b.addAtDoor("keep", "trim", wheel.translate(STEERING_WHEEL.x, sy + STEERING_WHEEL.up, seatZ - STEERING_WHEEL.ahead));
  for (const sx of [-0.4, 0.4]) {
    b.addAtDoor(
      "keep",
      "seat",
      bx(0.46, 0.55, 0.12, 0, 0, 0)
        .rotateX(-0.2)
        .translate(sx, sy + 0.25, seatZ),
    );
    b.addAtDoor("keep", "seat", bx(0.24, 0.17, 0.1, sx, sy + 0.6, seatZ + 0.1));
    b.addAtDoor("keep", "seat", bx(0.24, 0.15, 0.1, sx, sy + 0.5, rearZ + 0.08));
  }
  b.addAtDoor(
    "keep",
    "seat",
    bx(s.cabinW - 0.22, 0.5, 0.12, 0, 0, 0)
      .rotateX(-0.2)
      .translate(0, sy + 0.2, rearZ),
  );
}

export const CAR_STYLES = ["hatchback", "saloon", "estate", "crossover", "4x4", "minivan", "old saloon", "coupe"] as const;
export const N_CAR_STYLES = CAR_STYLES.length;
export const N_CAR_VARIANTS = N_CAR_STYLES * 3;
interface StyleP {
  L: number;
  W: number;
  r: number;
  wb: number;
  wOff?: number;
  yb: number;
  tyreW?: number;
  noseY: number;
  beltF: number;
  beltR: number;
  zS: number;
  zA: number;
  yR: number;
  zRe: number;
  rear: "hatch" | "notch";
  rake?: number;
  deckZ?: number;
  deckY?: number;
  zB: number;
  zC?: number;
  doors: 2 | 4;
  head: [number, number];
  tail: [number, number];
  rim: "alloy" | "steel";
}
function styleSpec(p: StyleP): CarSpec {
  const F = -p.L / 2,
    R = p.L / 2;
  const { yb, noseY, beltF, beltR, zS, zA, yR, zRe } = p;
  const fr: P2[] = [
    [F + 0.1, yb],
    [F + 0.02, yb + 0.06],
    [F, yb + 0.22],
    [F + 0.005, noseY - 0.12],
    [F + 0.05, noseY - 0.02],
    ...quad([F + 0.05, noseY - 0.02], [(F + zS) / 2, noseY + (beltF - noseY) * 0.8], [zS, beltF], 4),
  ];
  let top: P2[], cabin: P2[], rearWin: [P2, P2], rEnd: number;
  const c0: P2[] = [
    [zS - 0.02, beltF - 0.06],
    [zS, beltF - 0.02],
    [zA, yR - 0.04],
    [zA + 0.4, yR],
  ];
  if (p.rear === "hatch") {
    const rk = p.rake ?? 0.1;
    rEnd = zRe + rk;
    top = [...fr, [rEnd - 0.25, beltR], [R - 0.06, beltR - 0.01], [R - 0.005, beltR - 0.08], [R, yb + 0.22], [R - 0.03, yb + 0.06], [R - 0.12, yb]];
    cabin = [...c0, [zRe - 0.08, yR], [zRe, yR - 0.04], [rEnd, beltR + 0.03], [rEnd, beltR - 0.06]];
    rearWin = [
      [zRe, yR - 0.04],
      [rEnd - 0.005, beltR + 0.07],
    ];
  } else {
    const dz = p.deckZ ?? R - 0.9,
      dy = p.deckY ?? beltR + 0.03;
    rEnd = dz;
    top = [
      ...fr,
      [dz, dy],
      ...quad([dz, dy], [R - 0.25, dy + 0.02], [R - 0.03, dy - 0.03], 2),
      [R, dy - 0.14],
      [R, yb + 0.22],
      [R - 0.03, yb + 0.06],
      [R - 0.12, yb],
    ];
    cabin = [...c0, [zRe - 0.08, yR], [zRe, yR - 0.03], [dz, dy + 0.02], [dz + 0.02, dy - 0.07]];
    rearWin = [
      [zRe, yR - 0.03],
      [dz - 0.01, dy + 0.05],
    ];
  }
  const y0 = Math.max(beltF, beltR) + 0.06,
    y1 = yR - 0.065;
  const zf = (y: number) => zS + ((y - beltF) / (yR - beltF)) * (zA - zS) + 0.2;
  const [D, C] = rearWin;
  const zr = (y: number) => (p.rear === "hatch" ? zRe - 0.14 : D[0] + ((y - D[1]) / (C[1] - D[1])) * (C[0] - D[0]) - 0.2);
  const dlo: P2[][] = [];
  if (p.doors === 2)
    dlo.push([
      [zf(y0), y0],
      [zf(y1), y1],
      [zr(y1), y1],
      [zr(y0), y0],
    ]);
  else {
    dlo.push([
      [zf(y0), y0],
      [zf(y1), y1],
      [p.zB - 0.05, y1],
      [p.zB - 0.05, y0],
    ]);
    if (p.zC !== undefined) {
      dlo.push([
        [p.zB + 0.05, y0],
        [p.zB + 0.05, y1],
        [p.zC - 0.05, y1],
        [p.zC - 0.05, y0],
      ]);
      dlo.push([
        [p.zC + 0.07, y0],
        [p.zC + 0.07, y1],
        [zr(y1), y1],
        [zr(y0) + (p.rear === "hatch" ? 0.03 : 0), y0],
      ]);
    } else
      dlo.push([
        [p.zB + 0.05, y0],
        [p.zB + 0.05, y1],
        [zr(y1), y1],
        [zr(y0), y0],
      ]);
  }
  const doorEnd = p.doors === 2 ? p.zB : (p.zC ?? zr(y0) - 0.05);
  const bumperY = yb + 0.14;
  return {
    L: p.L,
    W: p.W,
    r: p.r,
    wzF: -p.wb / 2 + (p.wOff ?? 0),
    wzR: p.wb / 2 + (p.wOff ?? 0),
    yb,
    tyreW: p.tyreW ?? 0.2,
    top,
    cabin,
    cabinW: p.W - 0.1,
    tumble: [y0 + 0.03, yR, 0.12],
    screen: [
      [zS + 0.02, beltF + 0.02],
      [zA, yR - 0.04],
    ],
    rearWin,
    dlo,
    pillars: [],
    pillarY: [y0, y1 + 0.005],
    seams: p.doors === 2 ? [zS + 0.04, p.zB] : [zS + 0.04, p.zB, doorEnd],
    seamY: [yb + 0.06, beltF + 0.03],
    handles: p.doors === 2 ? [p.zB - 0.25] : [p.zB - 0.22, doorEnd - 0.22],
    handleY: beltF - 0.08,
    bumperY,
    headY: noseY - 0.13,
    headX: p.W * 0.31,
    headWH: p.head,
    tailY: Math.max(bumperY + 0.25, beltR - 0.22),
    tailX: p.W / 2 - 0.12,
    tailWH: p.tail,
    mirror: [zS + 0.17, beltF + 0.04],
    plateF: bumperY,
    plateR: [p.rear === "hatch" ? Math.max(bumperY + 0.2, beltR - 0.36) : (p.deckY ?? beltR) - 0.33, R + 0.015],
    roof: [zA + 0.1, zRe - 0.1, yR],
    hood: [F + 0.15, zS - 0.1, (noseY + beltF) / 2],
    grille: [p.W * 0.34, 0.16, noseY - 0.17],
    rim: p.rim,
  };
}
const STYLE_P: Partial<Record<number, StyleP>> = {
  0: {
    L: 4.05,
    W: 1.76,
    r: 0.31,
    wb: 2.56,
    yb: 0.28,
    noseY: 0.72,
    beltF: 0.9,
    beltR: 0.96,
    zS: -0.72,
    zA: -0.02,
    yR: 1.47,
    zRe: 1.7,
    rear: "hatch",
    rake: 0.2,
    zB: 0.42,
    doors: 4,
    head: [0.36, 0.15],
    tail: [0.15, 0.34],
    rim: "steel",
  },
  1: {
    L: 4.72,
    W: 1.8,
    r: 0.32,
    wb: 2.78,
    yb: 0.28,
    noseY: 0.72,
    beltF: 0.92,
    beltR: 0.98,
    zS: -0.86,
    zA: -0.12,
    yR: 1.44,
    zRe: 0.95,
    rear: "notch",
    deckZ: 1.55,
    deckY: 1.0,
    zB: 0.32,
    doors: 4,
    head: [0.4, 0.13],
    tail: [0.38, 0.15],
    rim: "alloy",
  },
  3: {
    L: 4.45,
    W: 1.84,
    r: 0.36,
    wb: 2.66,
    yb: 0.42,
    noseY: 0.86,
    beltF: 1.05,
    beltR: 1.1,
    zS: -0.92,
    zA: -0.18,
    yR: 1.66,
    zRe: 1.88,
    rear: "hatch",
    rake: 0.2,
    zB: 0.3,
    doors: 4,
    head: [0.4, 0.14],
    tail: [0.18, 0.3],
    rim: "alloy",
    tyreW: 0.23,
  },
  4: {
    L: 4.8,
    W: 1.95,
    r: 0.4,
    wb: 2.85,
    yb: 0.5,
    noseY: 1.02,
    beltF: 1.18,
    beltR: 1.2,
    zS: -1.02,
    zA: -0.48,
    yR: 1.92,
    zRe: 2.18,
    rear: "hatch",
    rake: 0.04,
    zB: 0.12,
    zC: 1.12,
    doors: 4,
    head: [0.34, 0.22],
    tail: [0.14, 0.42],
    rim: "steel",
    tyreW: 0.27,
  },
  5: {
    L: 4.82,
    W: 1.88,
    r: 0.33,
    wb: 2.95,
    wOff: 0.05,
    yb: 0.32,
    noseY: 0.82,
    beltF: 1.0,
    beltR: 1.04,
    zS: -1.35,
    zA: -0.5,
    yR: 1.8,
    zRe: 2.1,
    rear: "hatch",
    rake: 0.15,
    zB: -0.12,
    zC: 1.25,
    doors: 4,
    head: [0.42, 0.18],
    tail: [0.15, 0.5],
    rim: "steel",
    tyreW: 0.21,
  },
  6: {
    L: 4.72,
    W: 1.72,
    r: 0.3,
    wb: 2.64,
    yb: 0.27,
    noseY: 0.74,
    beltF: 0.9,
    beltR: 0.92,
    zS: -0.82,
    zA: -0.3,
    yR: 1.42,
    zRe: 1.08,
    rear: "notch",
    deckZ: 1.36,
    deckY: 0.95,
    zB: 0.22,
    doors: 4,
    head: [0.44, 0.17],
    tail: [0.4, 0.17],
    rim: "steel",
  },
  7: {
    L: 4.45,
    W: 1.85,
    r: 0.33,
    wb: 2.6,
    yb: 0.2,
    noseY: 0.6,
    beltF: 0.82,
    beltR: 0.9,
    zS: -0.7,
    zA: 0.08,
    yR: 1.35,
    zRe: 1.05,
    rear: "notch",
    deckZ: 1.72,
    deckY: 0.93,
    zB: 0.55,
    doors: 2,
    head: [0.42, 0.1],
    tail: [0.42, 0.1],
    rim: "alloy",
    tyreW: 0.24,
  },
};
function styleDetails(b: B, s: CarSpec, style: number): void {
  const W = s.W;
  const fz = Math.min(...s.top.map((p) => p[0])),
    rz = Math.max(...s.top.map((p) => p[0]));
  if (style === 3 || style === 4) {
    for (const sx of [-1, 1]) {
      b.add("black", new THREE.BoxGeometry(0.03, 0.16, s.wzR - s.wzF - 2 * s.r - 0.2).translate(sx * (W / 2 + 0.006), s.yb + 0.1, (s.wzF + s.wzR) / 2));
      for (const wz of [s.wzF, s.wzR]) {
        const g = new THREE.TorusGeometry(s.r + 0.1, 0.035, 3, lowDetail ? 5 : 8, Math.PI).rotateY(Math.PI / 2);
        b.add("black", g.translate(sx * (W / 2 + 0.005), s.r, wz));
      }
    }
  }
  if (style === 4) {
    const sw = new THREE.CylinderGeometry(s.r * 0.92, s.r * 0.92, 0.24, lowDetail ? 8 : 12).rotateX(Math.PI / 2);
    b.add("tyre", sw.translate(0.12, s.yb + 0.72, rz + 0.14));
    b.add("black", new THREE.CylinderGeometry(s.r * 0.94, s.r * 0.94, 0.12, lowDetail ? 8 : 12).rotateX(Math.PI / 2).translate(0.12, s.yb + 0.72, rz + 0.27));
    b.add("trim", bx(W * 0.7, 0.08, 0.08, 0, s.bumperY - 0.12, fz - 0.06));
  }
  if (style === 5)
    for (const sx of [-1, 1])
      b.add("black", new THREE.BoxGeometry(0.012, 0.025, 1.3).translate(sx * (W / 2 + 0.003), s.dlo[0][0][1] - 0.02, (s.seams[1] + s.seams[2]) / 2 + 0.3));
  if (style === 6) {
    b.add("chrome", bx(W + 0.07, 0.09, 0.05, 0, s.bumperY + 0.03, fz - 0.035));
    b.add("chrome", bx(W + 0.07, 0.09, 0.05, 0, s.bumperY + 0.03, rz + 0.035));
  }
  if (style === 7) {
    const deck = s.rearWin ? s.rearWin[1] : [rz - 0.5, 1];
    for (const sx of [-0.6, 0.6]) b.add("black", new THREE.BoxGeometry(0.04, 0.07, 0.05).translate(sx, deck[1] + 0.04, rz - 0.14));
    b.add("paint", bx(W - 0.2, 0.03, 0.16, 0, deck[1] + 0.09, rz - 0.13));
    for (const sx of [-0.45, 0.45])
      b.add("steel", new THREE.CylinderGeometry(0.045, 0.045, 0.14, 8).rotateX(Math.PI / 2).translate(sx, s.yb + 0.05, rz + 0.02));
  }
}

function genericCarSpec(variant: number): CarSpec {
  const L = 4.4,
    W = 1.8;
  return {
    L,
    W,
    r: 0.33,
    wzF: -1.33,
    wzR: 1.33,
    yb: 0.3,
    tyreW: 0.2,
    top: [
      [-2.12, 0.3],
      [-2.2, 0.36],
      [-2.22, 0.52],
      [-2.2, 0.7],
      [-2.15, 0.8],
      ...quad([-2.15, 0.8], [-1.6, 0.86], [-0.84, 0.92], 4),
      [1.9, 0.96],
      [2.14, 0.95],
      [2.2, 0.88],
      [2.21, 0.5],
      [2.18, 0.36],
      [2.1, 0.3],
    ],
    cabin: [
      [-0.86, 0.86],
      [-0.84, 0.9],
      [-0.16, 1.4],
      [0.4, 1.445],
      [2.0, 1.44],
      [2.1, 1.4],
      [2.16, 0.94],
      [2.16, 0.86],
    ],
    cabinW: 1.7,
    tumble: [0.95, 1.45, 0.13],
    screen: [
      [-0.84, 0.92],
      [-0.16, 1.4],
    ],
    rearWin: [
      [2.1, 1.38],
      [2.155, 1.0],
    ],
    dlo: [
      [
        [-0.6, 0.98],
        [-0.13, 1.355],
        [0.33, 1.375],
        [0.33, 0.98],
      ],
      [
        [0.43, 0.98],
        [0.43, 1.375],
        [1.18, 1.375],
        [1.18, 0.98],
      ],
      [
        [1.28, 0.98],
        [1.28, 1.375],
        [1.92, 1.375],
        [1.98, 1.25],
        [2.0, 0.98],
      ],
    ],
    pillars: [],
    pillarY: [0.98, 1.38],
    seams: [-0.82, 0.38, 1.24],
    seamY: [0.36, 0.95],
    handles: [0.12, 1.0],
    handleY: 0.84,
    bumperY: 0.44,
    headY: 0.68,
    headX: 0.56,
    headWH: [0.34, 0.17],
    tailY: 0.72,
    tailX: 0.76,
    tailWH: [0.17, 0.38],
    mirror: [-0.68, 0.96],
    plateF: 0.44,
    plateR: [0.62, 2.215],
    roof: [-0.05, 1.95, 1.44],
    hood: [-2.05, -0.95, 0.86],
    grille: [0.66, 0.2, 0.66],
    rim: variant % 2 ? "steel" : "alloy",
  };
}

function taxiSpec(): CarSpec {
  const L = 4.6,
    W = 1.85;
  return {
    L,
    W,
    r: 0.34,
    wzF: -1.42,
    wzR: 1.45,
    yb: 0.3,
    tyreW: 0.22,
    top: [
      [-2.2, 0.3],
      [-2.28, 0.38],
      [-2.31, 0.55],
      [-2.28, 0.7],
      [-2.18, 0.79],
      ...quad([-2.18, 0.79], [-1.5, 0.87], [-0.82, 0.93], 4),
      [1.5, 0.98],
      ...quad([1.5, 0.98], [1.8, 1.04], [2.12, 1.03], 2),
      [2.27, 0.98],
      [2.3, 0.8],
      [2.3, 0.5],
      [2.25, 0.36],
      [2.15, 0.3],
    ],
    cabin: [
      [-0.84, 0.86],
      [-0.82, 0.91],
      [-0.05, 1.43],
      [0.55, 1.47],
      [0.98, 1.44],
      [1.56, 1.0],
      [1.58, 0.9],
    ],
    cabinW: 1.72,
    tumble: [0.95, 1.47, 0.14],
    screen: [
      [-0.82, 0.93],
      [-0.05, 1.43],
    ],
    rearWin: [
      [0.98, 1.43],
      [1.55, 1.0],
    ],
    dlo: [
      [
        [-0.6, 0.99],
        [-0.03, 1.38],
        [0.4, 1.4],
        [0.4, 0.99],
      ],
      [
        [0.5, 0.99],
        [0.5, 1.4],
        [0.92, 1.39],
        [1.4, 0.99],
      ],
    ],
    pillars: [],
    pillarY: [0.99, 1.4],
    seams: [-0.8, 0.45, 1.42],
    seamY: [0.36, 0.96],
    handles: [0.2, 1.1],
    handleY: 0.86,
    bumperY: 0.45,
    headY: 0.7,
    headX: 0.6,
    headWH: [0.38, 0.13],
    tailY: 0.82,
    tailX: 0.68,
    tailWH: [0.4, 0.14],
    mirror: [-0.66, 0.96],
    plateF: 0.45,
    plateR: [0.66, 2.305],
    roof: [0.0, 0.9, 1.46],
    hood: [-2.1, -0.95, 0.88],
    grille: [0.6, 0.18, 0.64],
    rim: "alloy",
  };
}

function vanSpec(kind: ShapeKind): CarSpec {
  const L = kind === "police" ? 5.0 : 4.85,
    W = kind === "police" ? 1.98 : 1.95;
  const h = L / 2;
  return {
    L,
    W,
    r: 0.36,
    wzF: -h + 0.85,
    wzR: h - 0.95,
    yb: 0.34,
    tyreW: 0.23,
    top: [
      [-h + 0.08, 0.34],
      [-h, 0.45],
      [-h - 0.02, 0.6],
      [-h + 0.02, 0.85],
      [-h + 0.12, 1.0],
      ...quad([-h + 0.12, 1.0], [-h + 0.5, 1.08], [-h + 0.85, 1.17], 3),
      [h - 0.05, 1.22],
      [h, 1.18],
      [h, 0.45],
      [h - 0.06, 0.34],
    ],
    cabin: [
      [-h + 0.84, 1.1],
      [-h + 0.85, 1.16],
      [-h + 1.5, 2.0],
      [-h + 1.75, 2.08],
      [h - 0.1, 2.08],
      [h, 2.0],
      [h, 1.1],
    ],
    cabinW: W - 0.04,
    tumble: [1.2, 2.08, 0.07],
    screen: [
      [-h + 0.85, 1.17],
      [-h + 1.5, 2.0],
    ],
    rearWin: null,
    dlo: [
      [
        [-h + 1.08, 1.27],
        [-h + 1.55, 1.9],
        [-h + 2.05, 1.92],
        [-h + 2.05, 1.27],
      ],
      ...(kind === "police"
        ? [
            [
              [-h + 2.2, 1.3],
              [-h + 2.2, 1.9],
              [-h + 3.2, 1.9],
              [-h + 3.2, 1.3],
            ] as P2[],
          ]
        : []),
    ],
    pillars: [],
    pillarY: [1.27, 1.92],
    seams: [-h + 0.92, -h + 2.12, -h + 3.35, h - 0.04],
    seamY: [0.42, 2.0],
    handles: [-h + 1.95, -h + 2.3],
    handleY: 1.12,
    bumperY: 0.48,
    headY: 0.92,
    headX: 0.68,
    headWH: [0.36, 0.2],
    tailY: 0.95,
    tailX: W / 2 - 0.1,
    tailWH: [0.13, 0.5],
    mirror: [-h + 1.0, 1.22],
    plateF: 0.48,
    plateR: [0.66, h + 0.005],
    roof: [-h + 1.8, h - 0.15, 2.08],
    hood: [-h + 0.15, -h + 0.8, 1.05],
    grille: [0.8, 0.26, 0.82],
    rim: "steel",
  };
}

function pickupSpec(): CarSpec {
  const L = 5.2,
    W = 1.9;
  return {
    L,
    W,
    r: 0.4,
    wzF: -1.6,
    wzR: 1.55,
    yb: 0.45,
    tyreW: 0.26,
    top: [
      [-2.5, 0.45],
      [-2.58, 0.55],
      [-2.6, 0.82],
      [-2.55, 1.0],
      [-2.4, 1.07],
      ...quad([-2.4, 1.07], [-1.8, 1.12], [-1.12, 1.18], 3),
      [0.6, 1.2],
      [0.64, 1.2],
      [0.66, 0.85],
      [2.44, 0.85],
      [2.47, 1.2],
      [2.58, 1.2],
      [2.6, 1.12],
      [2.6, 0.55],
      [2.52, 0.45],
    ],
    cabin: [
      [-1.14, 1.12],
      [-1.12, 1.17],
      [-0.38, 1.8],
      [0.5, 1.82],
      [0.6, 1.76],
      [0.62, 1.12],
    ],
    cabinW: 1.8,
    tumble: [1.2, 1.82, 0.1],
    screen: [
      [-1.12, 1.17],
      [-0.38, 1.8],
    ],
    rearWin: [
      [0.6, 1.72],
      [0.62, 1.3],
    ],
    dlo: [
      [
        [-0.9, 1.26],
        [-0.4, 1.73],
        [-0.02, 1.74],
        [-0.02, 1.26],
      ],
      [
        [0.08, 1.26],
        [0.08, 1.74],
        [0.47, 1.74],
        [0.5, 1.26],
      ],
    ],
    pillars: [],
    pillarY: [1.26, 1.74],
    seams: [-1.08, 0.03, 0.62],
    seamY: [0.5, 1.18],
    handles: [-0.25, 0.45],
    handleY: 1.1,
    bumperY: 0.6,
    headY: 0.92,
    headX: 0.62,
    headWH: [0.38, 0.17],
    tailY: 0.95,
    tailX: W / 2 - 0.1,
    tailWH: [0.12, 0.36],
    mirror: [-0.95, 1.24],
    plateF: 0.6,
    plateR: [0.79, 2.605],
    roof: [-0.3, 0.45, 1.81],
    hood: [-2.4, -1.2, 1.12],
    grille: [0.9, 0.32, 0.85],
    rim: "steel",
  };
}

function pickupBed(b: B, W: number): void {
  for (const sx of [-1, 1]) b.add("paint", bx(0.07, 0.37, 1.84, sx * (W / 2 - 0.035), 1.02, 1.55));
  b.add("snow", deformBlob(W - 0.3, 0.3, 1.6).translate(0, 0.85, 1.55), "snowBed");
  for (const sx of [-1, 1]) b.add("trim", rod(sx * 0.82, 1.2, 0.75, sx * 0.82, 1.95, 0.75, 0.03));
  b.add("trim", rod(-0.82, 1.95, 0.75, 0.82, 1.95, 0.75, 0.03));
  b.add("trim", bx(W - 0.35, 0.1, 0.14, 0, 1.88, -0.32));
  for (const sx of [-1, -0.33, 0.33, 1]) b.add("amber", new THREE.BoxGeometry(0.14, 0.07, 0.03).translate(sx * 0.6, 1.88, -0.405));
}

function carSpec(kind: ShapeKind, variant: number): CarSpec {
  const sp = kind === "car" ? STYLE_P[variant % N_CAR_STYLES] : undefined;
  if (sp) return styleSpec(sp);
  if (kind === "car") return genericCarSpec(variant);
  if (kind === "taxi") return taxiSpec();
  if (kind === "van" || kind === "police") return vanSpec(kind);
  return pickupSpec();
}

function carShape(kind: ShapeKind, variant: number): { b: B; s: CarSpec } {
  const b = new B();
  const s = carSpec(kind, variant);
  if (kind === "pickup") pickupBed(b, s.W);
  carLike(b, s, kind, variant);
  if (kind === "car") styleDetails(b, s, variant % N_CAR_STYLES);
  if (kind === "taxi") {
    b.add("sign", bx(0.62, 0.2, 0.28, 0, 1.58, 0.42), "taxiSign");
    b.add("black", bx(0.66, 0.04, 0.3, 0, 1.47, 0.42));
  }
  if (kind === "police") policeLivery(b, s);
  return { b, s };
}

function deformBlob(w: number, h: number, d: number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2);
  return g.scale(w / 2, h, d / 2);
}

function policeLivery(b: B, s: CarSpec): void {
  const h = s.L / 2;
  const z0 = -h + 0.35,
    z1 = h - 0.3;
  const n = 10;
  const cw = (z1 - z0) / n;
  for (const sx of [-1, 1]) {
    for (let i = 0; i < n; i++)
      for (let row = 0; row < 2; row++) {
        const blue = (i + row) % 2 === 0;
        const z = z0 + (i + 0.5) * cw;
        if (Math.abs(z - s.wzF) < s.r + 0.1 && row === 0) continue;
        if (Math.abs(z - s.wzR) < s.r + 0.1 && row === 0) continue;
        b.add(blue ? "blue" : "yellow", new THREE.BoxGeometry(0.006, 0.17, cw).translate(sx * (s.W / 2 + 0.004), 0.8 + row * 0.17, z));
      }
    b.add("blue", new THREE.BoxGeometry(0.006, 0.07, z1 - z0).translate(sx * (s.W / 2 + 0.004), 1.15, (z0 + z1) / 2));
  }
  b.add("blue", new THREE.BoxGeometry(s.W - 0.5, 0.006, 0.18).translate(0, 1.12, -h + 0.5));
  b.add("black", bx(1.25, 0.24, 0.32, 0, 2.2, -1.0));
}

function snowmobileShape(): { b: B; L: number; W: number } {
  const b = new B();
  for (const sx of [-1, 1]) {
    const piv: [number, number, number] = [sx * 0.46, 0, -0.9];
    const ski = extrude(
      [
        [-0.35, 0.0],
        [-1.3, 0.0],
        ...quad([-1.3, 0], [-1.48, 0.0], [-1.5, 0.2], 3),
        [-1.46, 0.21],
        ...quad([-1.46, 0.21], [-1.43, 0.04], [-1.28, 0.035], 2),
        [-0.35, 0.035],
      ],
      0.14,
      0.015,
      [],
      1,
    );
    b.addOutline("black", ski.translate(sx * 0.46, 0, 0), "ski" + sx, piv);
    b.add("steel", new THREE.BoxGeometry(0.06, 0.08, 0.1).translate(sx * 0.46, 0.07, -0.9), "ski" + sx, piv);
    b.addOutline("steel", rod(sx * 0.46, 0.1, -0.9, sx * 0.42, 0.42, -0.86, 0.025), "ski" + sx, piv);
    b.add("trim", rod(sx * 0.42, 0.36, -0.88, sx * 0.12, 0.38, -0.7, 0.018));
    b.add("trim", rod(sx * 0.42, 0.26, -0.9, sx * 0.12, 0.28, -1.0, 0.018));
    b.add("yellow", rod(sx * 0.4, 0.3, -0.88, sx * 0.18, 0.6, -0.72, 0.03));
  }
  const hood = extrude(
    [
      [-1.36, 0.3],
      [-1.42, 0.42],
      [-1.36, 0.55],
      ...quad([-1.36, 0.55], [-1.1, 0.74], [-0.62, 0.86], 4),
      [-0.4, 0.92],
      [-0.3, 0.9],
      [-0.25, 0.72],
      [-0.22, 0.4],
      [-1.1, 0.24],
    ],
    0.9,
    0.12,
    [],
    2,
  );
  deformPos(hood, (v) => {
    v.x *= 0.55 + 0.45 * smoothstep(-1.45, -0.7, v.z);
  });
  b.add("paint", hood, "hood");
  for (const sx of [-1, 1]) b.addOutline("paint", bx(0.05, 0.3, 0.9, sx * 0.4, 0.5, -0.1));
  b.add("black", bx(0.74, 0.14, 1.1, 0, 0.26, -0.8));
  for (const sx of [-1, 1]) {
    b.add("trim", bx(0.2, 0.15, 0.06, sx * 0.17, 0.55, -1.36));
    b.add("head", bx(0.16, 0.1, 0.05, sx * 0.17, 0.55, -1.39));
    b.add("amber", bx(0.05, 0.04, 0.03, sx * 0.27, 0.45, -1.36));
    b.add("black", bx(0.1, 0.012, 0.12, sx * 0.19, 0.8, -0.78));
    b.add("steel", rod(sx * 0.36, 0.22, -1.2, sx * 0.46, 0.14, -0.95, 0.02));
    b.add("steel", rod(sx * 0.36, 0.3, -1.1, sx * 0.44, 0.34, -0.88, 0.02));
  }
  b.add("trim", bx(0.5, 0.05, 0.05, 0, 0.34, -1.4));
  b.add("trim", bx(0.34, 0.1, 0.14, 0, 0.99, -0.38), "bar", [0, 0.95, -0.3]);
  for (const sx of [-1, 1]) b.add("black", rod(sx * 0.38, 1.0, -0.28, sx * 0.38, 1.0, -0.06, 0.03), "bar", [0, 0.95, -0.3]);
  for (const sx of [-1, 1]) b.add("black", new THREE.BoxGeometry(0.008, 0.05, 0.22).translate(sx * 0.34, 0.66, -0.95));
  const ws = new THREE.CylinderGeometry(0.42, 0.42, 0.34, 12, 1, true, Math.PI - 0.85, 1.7);
  ws.rotateX(0.5).translate(0, 0.86, -0.22);
  b.addOutline("glass", ws);
  const bp: [number, number, number] = [0, 0.95, -0.3];
  b.addOutline("trim", rod(-0.38, 1.0, -0.28, 0.38, 1.0, -0.28, 0.018), "bar", bp);
  b.addOutline("black", rod(0, 0.86, -0.32, 0, 1.0, -0.28, 0.03), "bar", bp);
  for (const sx of [-1, 1]) {
    b.add("black", rod(sx * 0.3, 1.0, -0.28, sx * 0.42, 1.0, -0.28, 0.024), "bar", bp);
    b.add("paint", bx(0.08, 0.1, 0.16, sx * 0.41, 1.03, -0.36), "bar", bp);
  }
  const seat = extrude(
    [
      [-0.2, 0.68],
      [-0.22, 0.8],
      [-0.1, 0.9],
      [0.9, 0.92],
      [1.08, 0.86],
      [1.1, 0.68],
    ],
    0.44,
    0.08,
    [],
    2,
  );
  b.addOutline("seat", seat);
  b.add("trim", rod(-0.2, 0.92, 1.12, 0.2, 0.92, 1.12, 0.02));
  for (const sx of [-1, 1]) b.add("trim", rod(sx * 0.2, 0.7, 1.05, sx * 0.2, 0.92, 1.12, 0.02));
  b.add("black", bx(0.52, 0.2, 1.75, 0, 0.55, 0.55));
  const trk = extrude([...arc(-0.38, 0.17, 0.17, Math.PI / 2, Math.PI * 1.5, 5), ...arc(1.3, 0.17, 0.17, -Math.PI / 2, Math.PI / 2, 5)], 0.4, 0.02, [], 1);
  b.addOutline("rubber", trk);
  for (let i = 0; i < 10; i++) b.add("black", new THREE.BoxGeometry(0.4, 0.03, 0.04).translate(0, 0.005, -0.3 + i * 0.17));
  for (const sx of [-1, 1]) {
    b.addOutline("steel", bx(0.2, 0.03, 1.15, sx * 0.36, 0.38, 0.35));
    b.add("trim", new THREE.BoxGeometry(0.02, 0.1, 1.2).translate(sx * 0.46, 0.4, 0.35));
  }
  b.add("black", new THREE.BoxGeometry(0.48, 0.24, 0.015).rotateX(-0.1).translate(0, 0.26, 1.46));
  b.add("tail", bx(0.26, 0.07, 0.04, 0, 0.6, 1.42));
  b.add("snow", bevelBox(0.4, 0.05, 0.7, 0.025).translate(0, 0.93, 0.55), "snowSeat");
  return { b, L: 2.9, W: 1.1 };
}

function snowcatTracks(b: B): void {
  const tx = 1.62,
    tw = 0.95;
  for (const sx of [-1, 1]) {
    const outer = [...arc(-2.05, 0.55, 0.55, Math.PI / 2, Math.PI * 1.5, 7), ...arc(2.05, 0.55, 0.55, -Math.PI / 2, Math.PI / 2, 7)];
    const inner = [...arc(-2.05, 0.55, 0.4, Math.PI / 2, Math.PI * 1.5, 7), ...arc(2.05, 0.55, 0.4, -Math.PI / 2, Math.PI / 2, 7)].reverse();
    b.add("rubber", extrude(outer, tw, 0.02, [inner], 1).translate(sx * tx, 0, 0));
    for (let i = 0; i < 12; i++) {
      const z = -2.05 + i * (4.1 / 11);
      b.add("steel", new THREE.BoxGeometry(tw + 0.04, 0.05, 0.07).translate(sx * tx, 1.11, z));
      b.add("steel", new THREE.BoxGeometry(tw + 0.04, 0.05, 0.07).translate(sx * tx, 0.0, z));
    }
    for (const z of [-1.95, -0.98, 0, 0.98]) {
      b.add("trim", new THREE.CylinderGeometry(0.38, 0.38, 0.7, 12, 1).rotateZ(Math.PI / 2).translate(sx * tx, 0.55, z));
      b.add("steel", new THREE.CylinderGeometry(0.14, 0.14, 0.74, 8, 1).rotateZ(Math.PI / 2).translate(sx * tx, 0.55, z));
    }
    b.add("steel", new THREE.CylinderGeometry(0.4, 0.4, 0.8, 12, 1).rotateZ(Math.PI / 2).translate(sx * tx, 0.55, 2.05));
    b.add(
      "paint",
      extrude(
        [
          [-2.5, 1.15],
          [-2.35, 1.32],
          [2.45, 1.32],
          [2.6, 1.15],
        ],
        tw + 0.1,
        0.03,
        [],
        1,
      ).translate(sx * tx, 0, 0),
    );
  }
}

function snowcatCab(b: B): void {
  b.add(
    "paint",
    extrude(
      [
        [-2.45, 0.55],
        [-2.6, 1.0],
        [-2.35, 1.55],
        [2.35, 1.6],
        [2.45, 0.55],
      ],
      2.3,
      0.08,
      [],
      2,
    ),
    "hull",
  );
  b.add(
    "paint",
    extrude(
      [
        [-2.1, 1.5],
        [-2.1, 1.92],
        [-1.9, 3.18],
        [-1.75, 3.25],
        [0.4, 3.25],
        [0.48, 3.15],
        [0.48, 1.5],
      ],
      2.2,
      0.1,
      [],
      2,
    ),
    "cab",
  );
  b.add("tint", slab([-2.09, 1.98], [-1.92, 3.1], 1.95, 0.02, 0.01));
  for (const sx of [-1, 1]) {
    const g = extrude(
      [
        [-1.98, 1.98],
        [-1.83, 3.08],
        [-0.85, 3.08],
        [-0.85, 1.98],
      ],
      0.01,
      0,
      [],
      1,
    );
    g.userData.smooth = false;
    b.add("tint", g.translate(sx * 1.104, 0, 0));
    const g2 = extrude(
      [
        [-0.75, 1.98],
        [-0.75, 3.08],
        [0.38, 3.08],
        [0.38, 1.98],
      ],
      0.01,
      0,
      [],
      1,
    );
    g2.userData.smooth = false;
    b.add("tint", g2.translate(sx * 1.104, 0, 0));
    b.add("black", rod(sx * 1.1, 2.6, -1.8, sx * 1.45, 2.65, -2.05, 0.02));
    b.add("black", bx(0.1, 0.32, 0.2, sx * 1.5, 2.55, -2.1));
    b.add("steel", bx(0.3, 0.04, 0.4, sx * 1.2, 1.6, -0.2));
  }
  b.add("tint", new THREE.BoxGeometry(1.9, 0.9, 0.02).translate(0, 2.55, 0.49));
}

function snowcatFront(b: B): void {
  b.add(
    "paint",
    extrude(
      [
        [0.48, 1.55],
        [0.48, 2.45],
        [0.75, 2.6],
        [2.25, 2.55],
        [2.42, 2.3],
        [2.42, 1.55],
      ],
      2.25,
      0.12,
      [],
      2,
    ),
    "engine",
  );
  for (const sx of [-1, 1]) for (let i = 0; i < 5; i++) b.add("black", new THREE.BoxGeometry(0.01, 0.06, 0.9).translate(sx * 1.13, 1.85 + i * 0.1, 1.5));
  b.add("black", rod(0.7, 2.5, 1.0, 0.7, 3.1, 1.0, 0.06));
  b.add("black", bx(1.9, 0.12, 0.25, 0, 3.32, -1.6));
  for (const x of [-0.75, -0.25, 0.25, 0.75]) b.add("head", bx(0.22, 0.13, 0.05, x, 3.32, -1.74));
  for (const sx of [-1, 1]) b.add("head", bx(0.22, 0.13, 0.05, sx * 0.8, 3.32, 0.5).rotateY(0)), b.add("tail", bx(0.18, 0.28, 0.04, sx * 0.95, 2.0, 2.44));
  const bladeO = arc(-3.62, 0.72, 0.78, -0.95, 0.95, 8);
  const bladeI = arc(-3.62, 0.72, 0.71, 0.95, -0.95, 8);
  b.add("paint", extrude([...bladeO, ...bladeI], 4.5, 0.03, [], 1), "blade");
  for (const sx of [-1, 1]) {
    b.add("paint", bx(0.06, 1.25, 0.55, sx * 2.28, 0.72, -3.0).rotateY(0), "blade");
    b.add("black", rod(sx * 0.8, 0.9, -2.4, sx * 0.9, 0.75, -2.95, 0.07));
  }
  b.add("steel", rod(0, 1.2, -2.3, 0, 1.0, -2.95, 0.06));
  b.add("steel", new THREE.BoxGeometry(4.5, 0.06, 0.08).translate(0, 0.06, -2.98));
  for (let i = 0; i < 12; i++) b.add(i % 2 ? "black" : "yellow", new THREE.BoxGeometry(0.34, 0.1, 0.05).rotateX(-0.2).translate(-1.87 + i * 0.34, 1.28, -3.2));
  for (const sx of [-1, 1]) {
    b.add("steel", rod(sx * 0.45, 1.4, -2.3, sx * 0.5, 0.95, -3.0, 0.045));
    b.add("steel", bx(0.05, 0.05, 0.14, sx * 1.12, 1.9, -0.92));
    for (const y of SNOWCAT_STEPS) b.add("steel", bx(0.2, 0.04, 0.42, sx * 2.23, y, SNOWCAT_STEP_Z));
    for (const z of [-0.2, 0.2]) b.add("steel", rod(sx * 2.16, 1.2, SNOWCAT_STEP_Z + z, sx * 2.16, SNOWCAT_STEPS[0], SNOWCAT_STEP_Z + z, 0.02));
    b.add("steel", new THREE.CylinderGeometry(0.07, 0.07, 0.04, 8, 1).rotateZ(Math.PI / 2).translate(sx * 1.14, 2.0, 2.0));
    b.add("steel", rod(sx * 0.9, 3.4, -1.6, sx * 0.9, 3.4, 0.3, 0.022));
    for (const z of [-1.6, 0.3]) b.add("steel", rod(sx * 0.9, 3.4, z, sx * 0.9, 3.27, z, 0.022));
    b.add("amber", bx(0.12, 0.08, 0.05, sx * 1.12, 1.62, -2.1));
  }
}

function snowcatRear(b: B): void {
  b.add("steel", bx(0.16, 0.04, 0.16, 0.7, 3.12, 1.0));
  b.add("black", rod(-0.85, 3.25, -0.3, -0.85, 4.1, -0.3, 0.012));
  b.add("black", bx(2.0, 0.14, 0.2, 0, 0.78, -2.7));
  b.add("black", rod(-0.9, 0.9, 2.3, -0.9, 0.7, 2.8, 0.07));
  b.add("black", rod(0.9, 0.9, 2.3, 0.9, 0.7, 2.8, 0.07));
  b.add(
    "trim",
    extrude(
      [
        [2.7, 0.25],
        [2.75, 0.72],
        [3.05, 0.88],
        [3.45, 0.72],
        [3.55, 0.25],
      ],
      4.4,
      0.06,
      [],
      2,
    ),
    "tiller",
  );
  b.add("rubber", new THREE.BoxGeometry(4.45, 0.03, 0.55).rotateX(-0.25).translate(0, 0.12, 3.8));
  for (let i = 0; i < 22; i++) b.add("black", new THREE.BoxGeometry(0.04, 0.05, 0.25).translate(-2.1 + i * 0.2, 0.05, 4.0));
  b.add("snow", bevelBox(1.9, 0.1, 2.0, 0.05).translate(0, 3.27, -0.7), "snowRoof");
  b.add("snow", bevelBox(4.2, 0.06, 0.7, 0.03).translate(0, 0.86, 3.1), "snowTiller");
}

function snowcatShape(): { b: B; L: number; W: number } {
  const b = new B();
  snowcatTracks(b);
  snowcatCab(b);
  snowcatFront(b);
  snowcatRear(b);
  return { b, L: 6.5, W: 4.2 };
}

function busShape(): { b: B; L: number; W: number } {
  const b = new B();
  const L = 12,
    W = 2.55,
    h = 6,
    r = 0.5,
    wzF = -3.9,
    wzR = 3.4,
    yb = 0.45;
  const s = {
    r,
    wzF,
    wzR,
    yb,
    top: [
      [-h + 0.05, 0.45],
      [-h - 0.02, 0.6],
      [-h - 0.06, 1.2],
      [-h - 0.05, 2.7],
      [-h + 0.02, 3.15],
      [-h + 0.3, 3.36],
      [h - 0.3, 3.38],
      [h - 0.04, 3.2],
      [h, 0.6],
      [h - 0.08, 0.45],
    ] as P2[],
  };
  b.add("paint", extrude([...s.top, ...bottomWithArches(s).slice(1, -1)], W, 0.16, [], 2), "body");
  b.add("black", bx(W - 0.5, 0.4, L - 1, 0, 0.55, 0));
  for (const z of [wzF, wzR])
    for (const sx of [-1, 1]) {
      const g = new THREE.CylinderGeometry(r + 0.08, r + 0.08, 0.35, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2);
      b.add("black", g.translate(sx * (W / 2 - 0.27), r, z));
    }
  for (const sx of [-1, 1]) {
    const x = sx * (W / 2 + 0.004);
    b.add("tint", new THREE.BoxGeometry(0.012, 1.3, 10.4).translate(x, 2.4, 0.55));
    b.add("black", new THREE.BoxGeometry(0.016, 0.06, 10.5).translate(x * 1.002, 3.08, 0.55));
    b.add("black", new THREE.BoxGeometry(0.016, 0.06, 10.5).translate(x * 1.002, 1.72, 0.55));
    for (let i = 0; i <= 7; i++) b.add("black", new THREE.BoxGeometry(0.016, 1.3, 0.07).translate(x * 1.002, 2.4, -4.0 + i * 1.32));
    b.add("trim", new THREE.BoxGeometry(0.014, 0.3, L - 0.6).translate(x, 0.62, 0));
    for (const z of [-2.85, -1.55, -0.25, 1.05, 2.35]) b.add("black", new THREE.BoxGeometry(0.016, 0.72, 0.015).translate(x * 1.002, 1.15, z));
    b.add("black", new THREE.BoxGeometry(0.016, 0.015, 5.2).translate(x * 1.002, 1.5, -0.25));
    for (const z of [-4.5, -1.6, 1.0, 5.2]) b.add("amber", new THREE.BoxGeometry(0.02, 0.05, 0.1).translate(x * 1.003, 0.82, z));
  }
  b.add("black", new THREE.BoxGeometry(W - 0.1, 2.0, 0.02).translate(0, 2.1, -h - 0.045));
  for (const sx of [-1, 1]) b.add("tint", new THREE.BoxGeometry(W / 2 - 0.12, 1.55, 0.02).translate(sx * (W / 4 - 0.02), 1.98, -h - 0.06));
  b.add("led", new THREE.BoxGeometry(1.9, 0.2, 0.02).translate(0, 2.95, -h - 0.06));
  for (const sx of [-0.55, 0.45]) b.add("black", new THREE.BoxGeometry(0.03, 0.85, 0.02).rotateZ(0.5).translate(sx, 1.55, -h - 0.075));
  b.add("black", new THREE.BoxGeometry(0.014, 2.55, 1.0).translate(W / 2 + 0.006, 1.85, -5.15));
  for (const z of [-5.39, -4.91]) b.add("tint", new THREE.BoxGeometry(0.012, 2.35, 0.42).translate(W / 2 + 0.012, 1.85, z));
  b.add("tint", new THREE.BoxGeometry(0.012, 1.35, 0.95).translate(-W / 2 - 0.004, 2.35, -5.3));
  for (const sx of [-1, 1]) {
    b.add("black", rod(sx * 1.2, 2.95, -5.85, sx * 1.42, 2.85, -6.45, 0.025));
    b.add("black", bx(0.12, 0.38, 0.08, sx * 1.42, 2.62, -6.47));
  }
  for (const sx of [-1, 1]) {
    b.add("trim", bx(0.5, 0.24, 0.06, sx * 0.88, 0.88, -h - 0.04));
    b.add("head", bx(0.26, 0.15, 0.05, sx * 0.98, 0.88, -h - 0.06));
    b.add("head", bx(0.14, 0.15, 0.05, sx * 0.72, 0.88, -h - 0.06));
    b.add("amber", bx(0.1, 0.1, 0.05, sx * 1.15, 1.08, -h - 0.05));
    b.add("tail", bx(0.18, 0.55, 0.05, sx * 1.1, 1.1, h + 0.02));
    b.add("amber", bx(0.18, 0.1, 0.05, sx * 1.1, 1.45, h + 0.02));
  }
  b.add("black", bx(1.2, 0.3, 0.04, 0, 1.15, -h - 0.04));
  b.add("black", bx(W + 0.02, 0.24, 0.14, 0, 0.55, -h - 0.06));
  b.add("black", bx(W + 0.02, 0.24, 0.14, 0, 0.55, h + 0.06));
  b.add("tint", new THREE.BoxGeometry(W - 0.6, 0.6, 0.02).translate(0, 2.65, h + 0.01));
  b.add("black", bx(1.5, 0.75, 0.03, 0, 1.35, h + 0.01));
  for (let i = 0; i < 6; i++) b.add("trim", new THREE.BoxGeometry(1.4, 0.03, 0.02).translate(0, 1.05 + i * 0.12, h + 0.03));
  plateParts(b, 0, 0.55, -h - 0.14, -1);
  plateParts(b, 0, 0.8, h + 0.04, 1);
  b.add("white", bevelBox(1.7, 0.22, 2.4, 0.1).translate(0, 3.47, 1.6));
  for (const z of [-2.5, 0.2]) b.add("trim", new THREE.BoxGeometry(0.6, 0.05, 0.6).translate(0, 3.39, z));
  for (const z of [-0.6, 3.0]) b.add("trim", bx(1.2, 0.05, 0.8, 0, 3.4, z));
  b.add("black", rod(0.5, 3.4, 5.2, 0.5, 3.85, 5.0, 0.015));
  for (const sx of [-1, 1]) {
    const x = sx * (W / 2 + 0.008);
    b.add("blue", new THREE.BoxGeometry(0.012, 0.1, 5.8).translate(x, 0.95, -0.2));
    b.add("white", new THREE.BoxGeometry(0.012, 0.04, 5.8).translate(x, 0.87, -0.2));
    b.add("led", new THREE.BoxGeometry(0.012, 0.14, 0.6).translate(x, 3.0, -4.9));
    b.add("black", new THREE.BoxGeometry(0.03, 0.05, 0.14).translate(sx * (W / 2 + 0.02), 1.3, -4.45));
    b.add("black", new THREE.BoxGeometry(0.02, 0.5, 0.3).translate(x, 0.8, 2.0));
    b.add("amber", bx(0.05, 0.12, 0.1, sx * (W / 2 - 0.02), 1.55, -h - 0.04));
    b.add("black", rod(sx * 0.55, 2.55, -h - 0.075, sx * 0.55, 1.25, -h - 0.075, 0.012));
  }
  for (let i = 0; i < 5; i++) b.add("black", new THREE.BoxGeometry(1.0, 0.03, 0.02).translate(0, 0.95 + i * 0.07, -h - 0.05));
  b.add("blue", new THREE.BoxGeometry(W - 0.04, 0.1, 0.02).translate(0, 1.0, h + 0.02));
  b.add("snow", bevelBox(2.2, 0.08, 10.5, 0.04).translate(0, 3.4, 0));
  return { b, L, W };
}

function plowShape(): { b: B; L: number; W: number } {
  const b = new B();
  const W = 2.5;
  for (const sx of [-1, 1]) {
    b.add("black", bx(0.12, 0.3, 7.4, sx * 0.45, 0.85, 0));
    b.add("steel", new THREE.CylinderGeometry(0.26, 0.26, 0.9, 12).rotateX(Math.PI / 2).translate(sx * 1.0, 0.85, -0.9));
    b.add("black", new THREE.BoxGeometry(0.5, 0.04, 2.7).translate(sx * 1.08, 1.27, 2.4));
    b.add("black", new THREE.BoxGeometry(0.5, 0.45, 0.02).translate(sx * 1.08, 0.5, 3.75));
  }
  b.add(
    "paint",
    extrude(
      [
        [-3.62, 0.95],
        [-3.68, 1.6],
        [-3.64, 1.95],
        [-3.5, 2.72],
        [-3.32, 2.86],
        [-1.7, 2.86],
        [-1.6, 2.72],
        [-1.6, 0.95],
      ],
      W,
      0.12,
      [],
      2,
    ),
    "cab",
  );
  b.add("black", slab([-3.645, 1.9], [-3.49, 2.7], W - 0.15, 0.02, 0.006));
  b.add("tint", slab([-3.63, 1.97], [-3.5, 2.63], W - 0.3, 0.02, 0.014));
  b.add("trim", new THREE.BoxGeometry(W - 0.2, 0.05, 0.3).rotateX(-0.25).translate(0, 2.78, -3.55));
  b.add("black", bx(1.9, 0.1, 0.3, 0, 2.92, -2.6));
  b.add("black", new THREE.BoxGeometry(0.03, 0.7, 0.02).rotateZ(0.6).translate(-0.4, 2.15, -3.66));
  for (const sx of [-1, 1]) {
    b.add("tint", new THREE.BoxGeometry(0.012, 0.72, 1.2).translate(sx * (W / 2 + 0.004), 2.3, -2.55));
    b.add("black", new THREE.BoxGeometry(0.014, 1.2, 0.012).translate(sx * (W / 2 + 0.004), 1.6, -1.85));
    b.add("black", rod(sx * 1.25, 2.4, -3.3, sx * 1.5, 2.45, -3.5, 0.025));
    b.add("black", bx(0.1, 0.45, 0.16, sx * 1.52, 2.3, -3.52));
    for (const y of [0.75, 1.1]) b.add("trim", new THREE.BoxGeometry(0.3, 0.03, 0.25).translate(sx * 1.15, y, -1.9));
  }
  b.add("black", bx(1.5, 0.55, 0.04, 0, 1.55, -3.69));
  for (let i = 0; i < 5; i++) b.add("trim", new THREE.BoxGeometry(1.4, 0.03, 0.02).translate(0, 1.33 + i * 0.11, -3.715));
  b.add("black", bx(W + 0.06, 0.32, 0.18, 0, 0.98, -3.74));
  for (const sx of [-1, 1]) {
    b.add("trim", bx(0.4, 0.2, 0.06, sx * 0.88, 1.32, -3.7));
    b.add("head", bx(0.32, 0.15, 0.05, sx * 0.88, 1.32, -3.72));
    b.add("amber", bx(0.1, 0.12, 0.05, sx * 1.15, 1.32, -3.71));
    b.add("head", bx(0.2, 0.12, 0.06, sx * 0.55, 3.0, -2.75));
    b.add("tail", bx(0.25, 0.2, 0.05, sx * 1.1, 1.0, 3.75));
    b.add("amber", bx(0.25, 0.08, 0.05, sx * 1.1, 1.17, 3.75));
  }
  b.add("paint", bx(W - 0.05, 1.3, 4.9, 0, 1.75, 1.15), "dump");
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 6; i++) b.add("trim", new THREE.BoxGeometry(0.04, 1.3, 0.08).translate(sx * (W / 2 - 0.005), 1.75, -1.1 + i * 0.9));
    b.add("trim", new THREE.BoxGeometry(0.06, 0.08, 4.95).translate(sx * (W / 2 - 0.01), 2.42, 1.15));
  }
  b.add("snow", deformBlob(W - 0.3, 0.35, 4.4).translate(0, 2.4, 1.15));
  b.add("trim", new THREE.CylinderGeometry(0.22, 0.22, W - 0.4, 12).rotateZ(Math.PI / 2).translate(0, 0.95, 3.75));
  plateParts(b, 0, 0.75, 3.98, 1);
  const o = arc(-5.3, 0.7, 0.85, -0.95, 0.95, 10);
  const i2 = arc(-5.3, 0.7, 0.78, 0.95, -0.95, 10);
  const skew = (g: THREE.BufferGeometry) => g.translate(0, 0, 4.6).rotateY(-0.32).translate(0, 0, -4.6);
  b.add("orange", skew(extrude([...o, ...i2], 3.6, 0.03, [], 1)));
  b.add("rubber", skew(new THREE.BoxGeometry(3.5, 0.25, 0.03).rotateX(-0.5).translate(0, 1.42, -4.87)));
  b.add("steel", skew(new THREE.BoxGeometry(3.6, 0.08, 0.1).translate(0, 0.05, -4.62)));
  for (const sx of [-1, 1]) {
    b.add("orange", skew(new THREE.BoxGeometry(0.05, 1.2, 0.55).translate(sx * 1.78, 0.7, -4.75)));
    for (let k = 0; k < 4; k++) b.add(k % 2 ? "white" : "tail", skew(new THREE.CylinderGeometry(0.02, 0.02, 0.3, 5).translate(sx * 1.7, 1.6 + k * 0.3, -4.45)));
    b.add("black", rod(sx * 0.6, 0.9, -3.75, sx * 0.9, 0.75, -4.44 + sx * 0.28, 0.06));
  }
  b.add("steel", rod(0, 0.95, -3.75, 0, 0.8, -4.5, 0.08));
  for (const sx of [-1, 1]) {
    b.add("black", bx(0.45, 0.4, 0.03, sx * 1.12, 0.5, -2.2));
    b.add("steel", bx(0.04, 0.04, 0.16, sx * 1.27, 1.75, -2.0));
    b.add("amber", bx(0.3, 0.1, 0.18, sx * 0.45, 3.0, -2.6));
    b.add("trim", bx(0.12, 0.12, 0.1, sx * 0.95, 2.34, 3.66));
  }
  b.add("amber", bx(0.2, 0.12, 0.18, 0, 3.02, -2.6));
  b.add("steel", rod(1.0, 1.0, -1.45, 1.0, 3.2, -1.45, 0.07));
  b.add("black", new THREE.CylinderGeometry(0.09, 0.09, 0.06, 8).translate(1.0, 3.22, -1.45));
  b.add("black", new THREE.BoxGeometry(0.03, 0.7, 0.02).rotateZ(-0.6).translate(0.4, 2.15, -3.66));
  for (const x of [-0.9, -0.55]) b.add("steel", rod(x, 1.1, 3.68, x, 2.4, 3.68, 0.025));
  for (let i = 0; i < 5; i++) b.add("steel", new THREE.BoxGeometry(0.4, 0.03, 0.03).translate(-0.725, 1.3 + i * 0.25, 3.68));
  const wing = (g: THREE.BufferGeometry) => g.translate(0, 0, 1.5).rotateY(0.2).translate(1.42, 0, -1.7);
  b.add("orange", wing(new THREE.BoxGeometry(0.06, 0.7, 3.0).translate(0, 0.47, 0)));
  b.add("steel", wing(new THREE.BoxGeometry(0.08, 0.1, 3.0).translate(0, 0.07, 0)));
  b.add("rubber", wing(new THREE.BoxGeometry(0.03, 0.15, 3.0).translate(0.02, 0.89, 0)));
  b.add("steel", bx(0.1, 1.5, 0.1, 1.36, 0.85, -1.7));
  b.add("black", bx(0.16, 0.2, 0.16, 1.36, 0.5, -1.7));
  for (const y of [1.1, 1.5]) b.add("black", bx(0.14, 0.1, 0.12, 1.28, y, -1.7));
  b.add("steel", rod(0.5, 0.85, 0.55, 1.86, 0.45, 0.6, 0.05));
  b.add("steel", rod(1.22, 1.5, -0.35, 1.68, 0.8, -0.4, 0.035));
  b.add("snow", bevelBox(2.1, 0.08, 1.5, 0.04).translate(0, 2.88, -2.6));
  return { b, L: 8, W };
}

export function shapeFoot(kind: string, color: string): [number, number, number] {
  const k = (["car", "taxi", "van", "police", "pickup", "snowmobile", "snowcat", "bus", "plow"] as string[]).includes(kind) ? (kind as ShapeKind) : null;
  if (!k) return [0.3, 0.9, 0.9];
  return vehicleShape(k, k === "car" ? carVariant(color) : 1).foot!;
}
export function paintForVariant(hex: string, want: number): string {
  const n = parseInt(hex.replace("#", ""), 16);
  for (let d = 0; d < 512; d++) {
    const c = "#" + (n ^ ((d & 7) | (((d >> 3) & 7) << 8) | ((d >> 6) << 16))).toString(16).padStart(6, "0");
    const rt = "#" + new THREE.Color(c).getHexString();
    if (carVariant(rt) % N_CAR_VARIANTS === want % N_CAR_VARIANTS) return rt;
  }
  return hex;
}
const shapeCache = new Map<string, VShape>();
export function vehicleShape(kind: ShapeKind, variant = 1, low = false): VShape {
  const v = kind === "car" ? variant % N_CAR_VARIANTS : 1;
  const key = kind + v + (low ? "L" : "");
  const hit = shapeCache.get(key);
  if (hit) return hit;
  lowDetail = low;
  try {
    const sh = buildVehicleShape(kind, v);
    sh.lamps = [];
    let z0 = 0,
      z1 = 0;
    for (const p of sh.parts) {
      const bb = p.geo.boundingBox ?? (p.geo.computeBoundingBox(), p.geo.boundingBox!);
      if (bb.max.y > 0.12) {
        z0 = Math.min(z0, bb.min.z);
        z1 = Math.max(z1, bb.max.z);
      }
    }
    sh.foot = [sh.W / 2, -z0, z1];
    for (const p of sh.parts) {
      if (p.role !== "head" && p.role !== "tail") continue;
      const bb = p.geo.boundingBox ?? (p.geo.computeBoundingBox(), p.geo.boundingBox!);
      const sz = new THREE.Vector3();
      bb.getSize(sz);
      if (Math.max(sz.x, sz.y) < 0.15) continue;
      const c = bb.getCenter(new THREE.Vector3());
      const tail = p.role === "tail";
      if (tail && c.z < 0) continue;
      sh.lamps.push({ x: c.x, y: c.y, z: c.z + (c.z < 0 ? -0.12 : 0.12), tail });
    }
    return (shapeCache.set(key, sh), sh);
  } finally {
    lowDetail = false;
  }
}
/** metres: how far the front edge of a door stays behind the slope of the windscreen */
const BEHIND_POST = 0.12;

function doorsOf(s: CarSpec, solid: boolean): Doorway[] {
  const [A, B2] = s.screen;
  const low = s.yb + 0.05;
  const high = s.pillarY[1] + 0.005;
  const belt = A[1];
  const post = (y: number) => A[0] + ((y - A[1]) / (B2[1] - A[1])) * (B2[0] - A[0]) + BEHIND_POST;
  const out: Doorway[] = [];
  const rows = solid || (s.dlo.length > 1 && s.seams.length > 2) ? 2 : 1;
  for (let row = 0; row < rows; row++)
    for (const side of [-1, 1] as const) {
      const front = s.seams[row],
        back = s.seams[row + 1];
      const up = row ? front : Math.max(front, post(high));
      out.push({
        side,
        edge: [
          [front, low],
          [front, belt],
          [up, high],
          [back, high],
          [back, low],
        ],
        front,
        back,
        outside: s.W / 2,
        skin: { low: s.cabinW / 2 - 0.07, high: (s.cabinW / 2) * (1 - s.tumble[2]) - 0.12 },
        floorY: s.yb - UNDER_TRAY + 0.02,
        belt,
        solid,
        seat: A[0] + 0.95 + row * (solid ? 1.2 : 0.85),
        slides: solid && row > 0,
      });
    }
  return out;
}

function carVShape(kind: ShapeKind, v: number): VShape {
  const { b, s } = carShape(kind, v);
  const parts = finish(b, { L: s.L, W: s.W, plan: kind === "van" || kind === "police" ? 0.06 : 0.1, tumble: s.tumble, dirtTop: s.yb + 0.5, dirtBot: s.yb });
  const fz = Math.min(...s.top.map((p) => p[0]));
  const [A, Bp] = s.screen;
  const dz = Bp[0] - A[0],
    dy = Bp[1] - A[1];
  const rx = -Math.atan2(dy, dz);
  const sw = s.cabinW * (1 - s.tumble[2] * 0.5) - 0.16;
  const van = kind === "van" || kind === "police";
  const plan = van ? 0.06 : 0.1;
  const out: VShape = {
    body: {
      L: s.L,
      W: s.W,
      top: s.top,
      cabin: s.cabin,
      cabinW: s.cabinW,
      tumble: s.tumble,
      plan,
      mirror: s.mirror,
      screen: s.screen,
      bumperY: s.bumperY,
      plateR: s.plateR,
      roof: s.roof,
      roofBox:
        kind === "car" && Math.floor(v / N_CAR_STYLES) % 3 === 2 && v % N_CAR_STYLES !== 7
          ? { x: v % 4 === 0 ? 0 : 0.25, z: (s.roof[0] + s.roof[1]) / 2 + 0.05, len: 1.95, w: 0.7, top: s.roof[2] + 0.43 }
          : undefined,
    },
    parts,
    L: s.L,
    W: s.W,
    wheels: [s.wzF, s.wzR].flatMap((z) => [-1, 1].map((sx) => ({ x: sx * (s.W / 2 - 0.13), z, r: s.r, w: s.tyreW, front: z < 0 }))),
    screen: { y: (A[1] + Bp[1]) / 2 + Math.cos(rx) * 0.03, z: (A[0] + Bp[0]) / 2 + Math.sin(rx) * 0.03, rx, w: sw, len: Math.hypot(dz, dy) * 0.92 },
    plates: [
      { x: 0, y: s.bumperY, z: fz - 0.075, face: -1 },
      { x: 0, y: s.plateR[0], z: s.plateR[1] + 0.012, face: 1 },
    ],
    labels: [],
    cam: van ? [8.5, 3.2] : kind === "pickup" ? [8, 3] : [7, 2.6],
    engine: [0, s.hood[2] + 0.1, fz + 0.6],
    wheelR: s.r,
    rim: s.rim,
    beacons: [],
    lamps: [],
  };
  if (!lowDetail) out.doors = doorsOf(s, van);
  if (!lowDetail && (kind === "car" || kind === "taxi" || kind === "pickup")) {
    out.seatY = Math.min(A[1], Bp[1] - 0.79);
    const zEnd = Math.max(...s.cabin.map((q) => q[0])),
      zr = (s.rearWin ? s.rearWin[1][0] : zEnd) - 0.08,
      sz = A[0] + 0.95;
    out.seatZ = [sz, Math.min(sz + 0.85, zr - 0.12)];
  }
  if (kind === "taxi")
    out.labels.push(
      { text: "TAKSI", bg: "#ffd21a", fg: "#111", w: 0.5, h: 0.14, x: 0, y: 1.58, z: 0.42 - 0.145, ry: Math.PI },
      { text: "TAKSI", bg: "#ffd21a", fg: "#111", w: 0.5, h: 0.14, x: 0, y: 1.58, z: 0.42 + 0.145, ry: 0 },
    );
  if (kind === "police") {
    for (const sx of [-1, 1])
      out.labels.push({
        text: "POLIISI",
        bg: "#ffffff",
        fg: "#1d3f9e",
        w: 1.5,
        h: 0.3,
        x: sx * ((s.cabinW / 2) * (1 - s.tumble[2] * smoothstep(s.tumble[0], s.tumble[1], 1.48)) + 0.012),
        y: 1.48,
        z: 1.62,
        ry: (sx * Math.PI) / 2,
      });
    out.labels.push({ text: "POLIISI", bg: "#ffffff", fg: "#1d3f9e", w: 0.9, h: 0.18, x: 0, y: 1.6, z: s.L / 2 + 0.012, ry: 0 });
    for (const sx of [-1, 1]) out.beacons.push({ x: sx * 0.33, y: 2.38, z: -1.0, w: 0.52, h: 0.13, d: 0.28, color: 0x1a3cff });
  }
  return out;
}

function snowmobileVShape(): VShape {
  const { b, L, W } = snowmobileShape();
  const out: VShape = {
    parts: finish(b, { L, W, plan: 0, dirtTop: 0.3, dirtBot: 0.2 }),
    L,
    W,
    wheels: [],
    screen: null,
    plates: [{ x: 0, y: 0.42, z: 1.475, face: 1 }],
    labels: [],
    cam: [5, 2.1],
    engine: [0, 0.8, -0.8],
    wheelR: 0,
    rim: "alloy",
    beacons: [],
    lamps: [],
  };
  return out;
}

const SNOWCAT_STEPS = [0.48, 0.9] as const;
const SNOWCAT_STEP_Z = -1.15;
function snowcatDoor(side: -1 | 1): Doorway {
  const [front, back, low, belt, high] = [-1.72, -0.8, 1.64, 1.98, 3.12];
  return {
    side,
    edge: [
      [front, low],
      [front, high],
      [back, high],
      [back, low],
    ],
    front,
    back,
    outside: 1.1,
    skin: { low: 0.9, high: 0.9 },
    floorY: 1.5,
    belt,
    solid: true,
    seat: back,
    stand: 2.6,
    steps: [
      [2.2, SNOWCAT_STEPS[0]],
      [1.62, 1.34],
    ],
  };
}

function snowcatVShape(): VShape {
  const { b, L, W } = snowcatShape();
  const out: VShape = {
    parts: finish(b, { L, W, plan: 0, dirtTop: 1.2, dirtBot: 0.6 }),
    L,
    W,
    wheels: [],
    screen: { y: 2.54, z: -2.03, rx: -Math.atan2(1.12, 0.17), w: 1.9, len: 1.05 },
    plates: [],
    labels: [{ text: "PISTEBULLIE", bg: "#d22020", fg: "#ffffff", w: 1.5, h: 0.3, x: 0, y: 2.25, z: 2.55, ry: 0 }],
    cam: [12, 5],
    engine: [0.7, 3.0, 1.0],
    wheelR: 0,
    rim: "truck",
    beacons: [{ x: 0.6, y: 3.42, z: -0.2, w: 0.25, h: 0.2, d: 0.25, color: 0xff9a1a }],
    lamps: [],
  };
  if (!lowDetail) out.doors = [-1, 1].map((sx) => snowcatDoor(sx as -1 | 1));
  return out;
}

function busVShape(): VShape {
  const { b, L, W } = busShape();
  const out: VShape = {
    parts: finish(b, { L, W, plan: 0.03, dirtTop: 1.0, dirtBot: 0.45 }),
    L,
    W,
    wheels: [],
    screen: null,
    plates: [],
    labels: [],
    cam: [12, 4],
    engine: [0, 1, 5],
    wheelR: 0.5,
    rim: "truck",
    beacons: [],
    lamps: [],
  };
  out.wheels = [-1, 1].flatMap((sx) => [
    { x: sx * (W / 2 - 0.2), z: -3.9, r: 0.5, w: 0.32, front: true },
    { x: sx * (W / 2 - 0.2), z: 3.4, r: 0.5, w: 0.3, front: false },
    { x: sx * (W / 2 - 0.52), z: 3.4, r: 0.5, w: 0.3, front: false },
  ]);
  return out;
}

function plowVShape(): VShape {
  const { b, L, W } = plowShape();
  const out: VShape = {
    parts: finish(b, { L, W, plan: 0, dirtTop: 1.3, dirtBot: 0.6 }),
    L,
    W,
    wheels: [],
    screen: null,
    plates: [],
    labels: [],
    cam: [10, 4],
    engine: [0, 2, -3],
    wheelR: 0.55,
    rim: "truck",
    beacons: [],
    lamps: [],
  };
  out.wheels = [-1, 1].flatMap((sx) => [
    { x: sx * 1.12, z: -2.9, r: 0.55, w: 0.4, front: true },
    ...[1.8, 3.0].flatMap((z) => [
      { x: sx * 1.12, z, r: 0.55, w: 0.34, front: false },
      { x: sx * 0.76, z, r: 0.55, w: 0.34, front: false },
    ]),
  ]);
  return out;
}

function buildVehicleShape(kind: ShapeKind, v: number): VShape {
  if (kind === "car" || kind === "taxi" || kind === "van" || kind === "police" || kind === "pickup") return carVShape(kind, v);
  if (kind === "snowmobile") return snowmobileVShape();
  if (kind === "snowcat") return snowcatVShape();
  if (kind === "bus") return busVShape();
  return plowVShape();
}

export function placedWheelParts(shape: VShape, detail = 1): VPart[] {
  const out: VPart[] = [];
  const style = shape.rim;
  for (const w of shape.wheels) {
    const g = wheelGeos(w.r, w.w, detail, style);
    const rot = w.x < 0 ? Math.PI : 0;
    out.push({ geo: g.tyre.clone().rotateY(rot).translate(w.x, w.r, w.z), role: "tyre" });
    out.push({ geo: g.rim.clone().rotateY(rot).translate(w.x, w.r, w.z), role: "rim" });
  }
  return out;
}

export function mergeParts(parts: VPart[]): THREE.BufferGeometry | null {
  if (!parts.length) return null;
  const gs = parts.map((p) => {
    const g = p.geo.clone();
    for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal" && k !== "color" && k !== "dirt") g.deleteAttribute(k);
    if (!g.getAttribute("dirt")) g.setAttribute("dirt", new THREE.BufferAttribute(new Float32Array(g.getAttribute("position").count), 1));
    return g.index ? g.toNonIndexed() : g;
  });
  return mergeGeometries(gs, false);
}

export function roleClass(role: Role): "paint" | "matte" | "shiny" | "glass" | "light" | "snow" {
  switch (role) {
    case "paint":
      return "paint";
    case "glass":
      return "glass";
    case "chrome":
    case "rim":
    case "tint":
      return "shiny";
    case "head":
    case "tail":
    case "amber":
    case "sign":
    case "led":
      return "light";
    case "snow":
      return "snow";
    default:
      return "matte";
  }
}

let env: THREE.CubeTexture | null = null;
export function vehicleEnv(): THREE.CubeTexture {
  if (env) return env;
  const face = (kind: "side" | "up" | "down") => {
    const c = document.createElement("canvas");
    c.width = c.height = 32;
    const g = c.getContext("2d")!;
    if (kind === "up") {
      g.fillStyle = "#5d769a";
      g.fillRect(0, 0, 32, 32);
    } else if (kind === "down") {
      g.fillStyle = "#8d9aab";
      g.fillRect(0, 0, 32, 32);
    } else {
      const gr = g.createLinearGradient(0, 0, 0, 32);
      gr.addColorStop(0, "#5d769a");
      gr.addColorStop(0.42, "#a9b8c8");
      gr.addColorStop(0.5, "#3c4652");
      gr.addColorStop(0.58, "#1e252c");
      gr.addColorStop(0.62, "#9aa8b8");
      gr.addColorStop(1, "#7f8c9c");
      g.fillStyle = gr;
      g.fillRect(0, 0, 32, 32);
      g.fillStyle = "#26303a";
      for (let x = 0; x < 32; x += 3) {
        const h = 2 + ((x * 7) % 5);
        g.beginPath();
        g.moveTo(x, 16);
        g.lineTo(x + 1.5, 16 - h);
        g.lineTo(x + 3, 16);
        g.fill();
      }
    }
    return c;
  };
  const side = face("side");
  env = new THREE.CubeTexture([side, side, face("up"), face("down"), side, side]);
  env.colorSpace = THREE.SRGBColorSpace;
  env.needsUpdate = true;
  return env;
}

let dirtyHooked = false;
export function paintMaterial(color: THREE.ColorRepresentation, vertexColors = false): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ color, envMap: vehicleEnv(), combine: THREE.AddOperation, reflectivity: 0.06, vertexColors });
  if (!vertexColors) {
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float dirt;\nvarying float vDirt;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvDirt = dirt;");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vDirt;")
        .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= mix(vec3(1.0), vec3(0.25, 0.235, 0.2), clamp(vDirt, 0.0, 1.0));");
    };
    m.customProgramCacheKey = () => "vehPaintDirt";
    dirtyHooked = true;
  }
  paints.add(m);
  return artMaterial("things", m);
}
void dirtyHooked;
const paints = new Set<THREE.MeshLambertMaterial>();
export function releasePaint(m: THREE.Material): void {
  paints.delete(m as THREE.MeshLambertMaterial);
}

export const VMAT = {
  matte: new THREE.MeshLambertMaterial({ vertexColors: true }),
  shiny: new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 90, specular: 0x6a6a6a, combine: THREE.MixOperation, reflectivity: 0.3 }),
  light: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
  glass: new THREE.MeshPhongMaterial({
    vertexColors: true,
    shininess: 100,
    specular: 0x8a8a8a,
    combine: THREE.MixOperation,
    reflectivity: 0.3,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
  }),
  snow: new THREE.MeshLambertMaterial({ color: 0xf2f6fc }),
};
/**
 * The same materials for instanced meshes. Never put one material on both kinds: three.js then works out which shader it
 * needs again at every switch between them, several times a frame.
 */
export const VMAT_ROWS = { matte: VMAT.matte.clone(), shiny: VMAT.shiny.clone(), glass: VMAT.glass.clone() };
for (const m of [VMAT.matte, VMAT.shiny, VMAT.snow, VMAT_ROWS.matte, VMAT_ROWS.shiny]) artMaterial("things", m);
for (const m of [VMAT.glass, VMAT_ROWS.glass]) artMaterial("glass", m);
let shinyEnvSet = false;
function ensureEnv(): void {
  if (shinyEnvSet) return;
  shinyEnvSet = true;
  for (const m of [VMAT.shiny, VMAT.glass, VMAT_ROWS.shiny, VMAT_ROWS.glass]) {
    m.envMap = vehicleEnv();
    m.needsUpdate = true;
  }
}

let lastDark = -1;
export function skyNight(hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  return 1 - smooth01(1 - (Math.abs(h - 12) - 1.8) / 2.6);
}
export const lensOff = (dark: number): number => 0.72 - 0.62 * dark;
export function vehicleLighting(dark: number): void {
  ensureEnv();
  if (Math.abs(dark - lastDark) < 0.01) return;
  lastDark = dark;
  VMAT.shiny.reflectivity = VMAT_ROWS.shiny.reflectivity = 0.3 * (1 - 0.8 * dark);
  VMAT.glass.reflectivity = VMAT_ROWS.glass.reflectivity = 0.32 * (1 - 0.8 * dark);
  for (const m of paints) m.reflectivity = 0.06 * (1 - 0.9 * dark);
  VMAT.light.color.setScalar(0.8 + 2.8 * dark);
}

export function fakePlate(seed: number): string {
  const L = "ABCEFGHIJKLMNOPRSTUVXYZ";
  let s = (seed * 2654435761) >>> 0;
  const nx = () => ((s = (s * 1664525 + 1013904223) >>> 0) >>> 8) / 16777216;
  const a = L[Math.floor(nx() * L.length)] + L[Math.floor(nx() * L.length)] + L[Math.floor(nx() * L.length)];
  return `${a}-${1 + Math.floor(nx() * 999)}`;
}
export function plateMaterial(text: string): THREE.MeshLambertMaterial {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 64;
  const g = c.getContext("2d")!;
  g.fillStyle = "#1a1a1a";
  g.fillRect(0, 0, 256, 64);
  g.fillStyle = "#f6f6f2";
  g.fillRect(3, 3, 250, 58);
  g.fillStyle = "#1f3f9a";
  g.fillRect(3, 3, 30, 58);
  g.fillStyle = "#ffd200";
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    g.beginPath();
    g.arc(18 + Math.cos(a) * 9, 22 + Math.sin(a) * 9, 1.4, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = "#ffffff";
  g.font = "bold 13px sans-serif";
  g.textAlign = "center";
  g.fillText("FIN", 18, 53);
  g.fillStyle = "#151515";
  g.font = "bold 46px 'Arial Narrow', 'Helvetica Neue', sans-serif";
  g.textBaseline = "middle";
  g.fillText(text, 146, 35, 205);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return artMaterial("things", new THREE.MeshLambertMaterial({ map: t }));
}

class LampGlow {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private n = 0;
  private cap = 384;
  constructor() {
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(this.cap * 3);
    this.col = new Float32Array(this.cap * 3);
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("color", new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(
      g,
      new THREE.PointsMaterial({
        size: 1.3,
        sizeAttenuation: true,
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    this.points.visible = false;
    this.points.name = "lampGlow";
    artMaterial("lampPools", this.points.material as THREE.Material);
  }
  on = false;
  add(x: number, y: number, z: number, tail: boolean, k = 1): void {
    if (!this.on || this.n >= this.cap) return;
    const i = this.n++ * 3;
    this.pos[i] = x;
    this.pos[i + 1] = y;
    this.pos[i + 2] = z;
    this.col[i] = (tail ? 0.9 : 0.85) * k;
    this.col[i + 1] = (tail ? 0.08 : 0.78) * k;
    this.col[i + 2] = (tail ? 0.04 : 0.6) * k;
  }
  flush(): void {
    const m = this.points.material as THREE.PointsMaterial;
    if (!m.map) m.map = haloTex();
    const g = this.points.geometry;
    g.setDrawRange(0, this.n);
    (g.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute("color") as THREE.BufferAttribute).needsUpdate = true;
    this.points.visible = this.n > 0;
    this.n = 0;
  }
}
function haloTex(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.15, "rgba(255,255,255,0.75)");
  gr.addColorStop(0.4, "rgba(255,255,255,0.18)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
export const lampGlow = new LampGlow();
const _lp = new THREE.Vector3();
export function pushLamps(shape: VShape, m: THREE.Matrix4, heads = true, k = 1): void {
  if (!lampGlow.on) return;
  for (const l of shape.lamps) {
    if (!l.tail && !heads) continue;
    _lp.set(l.x, l.y, l.z).applyMatrix4(m);
    lampGlow.add(_lp.x, _lp.y, _lp.z, l.tail, k);
  }
}
