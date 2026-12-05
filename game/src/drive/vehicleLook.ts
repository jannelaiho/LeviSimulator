/**
 * (vehicles) Shared vehicle shapes for the drivable models (src/drive/models.ts), traffic (src/npc/vehicles.ts) and
 * parked props (src/world/props.ts): bevelled extruded side profiles with wheel arches and tumblehome, glass panes,
 * pillars, door seams, lights, mirrors, Finnish-style plates, roof rails / ski boxes, snow and road slush.
 * All procedural (no external assets). Front = -z, ground at y = 0, metres. Dimensions follow sim/vehicle.ts VEHICLE_SPECS.
 *
 * Every part comes out non-indexed with position + normal + color (role colour; paint parts carry a white -> slush
 * gradient that multiplies the paint colour) + dirt (0..1, paint only).
 */
import * as THREE from "three";
import { mergeGeometries, toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { bevelBox } from "../world/mesh";

export type Role =
  | "paint" | "trim" | "black" | "glass" | "chrome" | "tyre" | "rim" | "head" | "tail" | "amber" | "plate" | "plateBlue"
  | "plateText" | "snow" | "screenSnow" | "seat" | "steel" | "rubber" | "orange" | "blue" | "yellow" | "sign" | "led" | "white";

export const ROLE_HEX: Record<Role, number> = {
  paint: 0xffffff, trim: 0x2a2d31, black: 0x121315, glass: 0x1a2531, chrome: 0xb8bfc6, tyre: 0x161616, rim: 0x878d94,
  head: 0xfff4dc, tail: 0xc81810, amber: 0xff8a10, plate: 0xf2f2ee, plateBlue: 0x1f3f9a, plateText: 0x151515,
  snow: 0xf2f6fc, screenSnow: 0xeef3fa, seat: 0x222326, steel: 0x6e757c, rubber: 0x1c1d1f, orange: 0xe8701a,
  blue: 0x1d3f9e, yellow: 0xf2c200, sign: 0xffd21a, led: 0xffa020, white: 0xf4f6f8,
};
const ROLE_COL = Object.fromEntries(Object.entries(ROLE_HEX).map(([k, v]) => [k, new THREE.Color(v)])) as Record<Role, THREE.Color>;
/** road slush colour the lower body fades into (multiplies the paint) */
const SLUSH = new THREE.Color(0x8a8478);

export interface VPart {
  geo: THREE.BufferGeometry;
  role: Role;
  /** keep as its own mesh in the drive model (bumperF/bumperR/screen/sign...) */
  tag?: string;
  /** steering group pivot (snowmobile skis/bar) */
  pivot?: [number, number, number];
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
  /** windscreen slab (centre, x-rotation, size) for snow cover / cracks */
  screen: { y: number; z: number; rx: number; w: number; len: number } | null;
  /** number plates (centre, facing: -1 front / +1 rear) */
  plates: { x: number; y: number; z: number; face: number }[];
  /** text labels (POLIISI, TAKSI...) as textured quads in the drive model; normal = facing axis */
  labels: { text: string; bg: string; fg: string; w: number; h: number; x: number; y: number; z: number; ry: number }[];
  eye: [number, number, number];
  cam: [number, number];
  engine: [number, number, number];
  wheelR: number;
  rim: "alloy" | "steel" | "truck";
  /** roof beacon / light bar lens positions (drive model makes them blink) */
  beacons: { x: number; y: number; z: number; w: number; h: number; d: number; color: number }[];
}

type P2 = [number, number];

// ---------------------------------------------------------------- geometry helpers
function clean(g: THREE.BufferGeometry): THREE.BufferGeometry {
  for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
  return g.index ? g.toNonIndexed() : g;
}
function quad(a: P2, c: P2, b: P2, n: number): P2[] {
  const out: P2[] = [];
  for (let i = 1; i <= n; i++) {
    const t = i / n, u = 1 - t;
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
/** set while building a low-detail shape (parked props): single-segment bevels, no tiny parts */
let lowDetail = false;
/** Extrude a (z, y) side profile across x (centred), bevelled edges. */
function extrude(pts: P2[], width: number, bevel: number, holes: P2[][] = [], segs = 2): THREE.BufferGeometry {
  const s = shapeOf(pts);
  for (const h of holes) s.holes.push(shapeOf(h) as unknown as THREE.Path);
  const b = Math.min(bevel, width * 0.45);
  const depth = Math.max(0.001, width - 2 * b);
  const g = new THREE.ExtrudeGeometry(s, {
    depth, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: lowDetail ? 1 : segs, curveSegments: 2,
  });
  g.deleteAttribute("uv");
  g.translate(0, 0, -depth / 2).rotateY(-Math.PI / 2);
  g.userData.smooth = true;
  return g;
}
const bx = (w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry =>
  Math.min(w, h, d) < 0.05 || lowDetail ? new THREE.BoxGeometry(w, h, d).translate(x, y, z) : bevelBox(w, h, d, Math.min(0.06, Math.min(w, h, d) * 0.25)).translate(x, y, z);
/** thin slab lying on the line a->b of the side profile (windscreens, rear windows), offset outwards */
function slab(a: P2, b: P2, w: number, t: number, off: number): THREE.BufferGeometry {
  const dz = b[0] - a[0], dy = b[1] - a[1];
  const len = Math.hypot(dz, dy);
  const rx = -Math.atan2(dy, dz);
  const g = new THREE.BoxGeometry(w, t, len).rotateX(rx);
  const nY = Math.cos(rx), nZ = Math.sin(rx);
  return g.translate(0, (a[1] + b[1]) / 2 + nY * off, (a[0] + b[0]) / 2 + nZ * off);
}
function rod(ax: number, ay: number, az: number, bx2: number, by: number, bz: number, r: number, seg = 6): THREE.BufferGeometry {
  const a = new THREE.Vector3(ax, ay, az), b = new THREE.Vector3(bx2, by, bz);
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
const sstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---------------------------------------------------------------- wheels
const wheelCache = new Map<string, { tyre: THREE.BufferGeometry; rim: THREE.BufferGeometry }>();
/** Tyre (rounded shoulders) + rim (silver dish, 5 spokes, dark recess), axle along x, outer face +x. */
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
    [rr * 0.98, -w / 2], [r - 0.05, -w / 2], [r - 0.015, -w / 2 + 0.025], [r, -w / 2 + 0.06], [r, w / 2 - 0.06], [r - 0.015, w / 2 - 0.025], [r - 0.05, w / 2], [rr * 0.98, w / 2],
  ].map(([a, b]) => new THREE.Vector2(a, b));
  const tyre = colorize(clean(new THREE.LatheGeometry(prof, seg).rotateZ(Math.PI / 2)), "tyre");
  const parts: THREE.BufferGeometry[] = [];
  const face = w / 2 - 0.03;
  parts.push(colorize(clean(new THREE.CylinderGeometry(rr, rr, w * 0.8, seg, 1).rotateZ(Math.PI / 2)), style === "steel" ? "trim" : "rim"));
  // dark recess + spokes + hub on the outer face
  parts.push(colorize(clean(new THREE.CylinderGeometry(rr * 0.82, rr * 0.82, 0.02, seg, 1).rotateZ(Math.PI / 2).translate(face - 0.005, 0, 0)), "black"));
  const ns = style === "truck" || !detail ? 0 : 5;
  for (let i = 0; i < ns; i++) {
    const a = (i / ns) * Math.PI * 2;
    const sp = new THREE.BoxGeometry(0.03, rr * 0.8, rr * 0.22).translate(0, rr * 0.4, 0).rotateX(a).translate(face, 0, 0);
    parts.push(colorize(clean(sp), style === "steel" ? "trim" : "rim"));
  }
  parts.push(colorize(clean(new THREE.CylinderGeometry(rr * 0.3, rr * 0.34, 0.05, 8, 1).rotateZ(Math.PI / 2).translate(face + 0.01, 0, 0)), style === "truck" ? "steel" : "chrome"));
  const rim = mergeGeometries(parts, false)!;
  const out = { tyre, rim };
  wheelCache.set(key, out);
  return out;
}

// ---------------------------------------------------------------- colours
/** Bake role colour (+ slush gradient on paint / sky gradient on glass) and the dirt attribute. */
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
      const d = (1 - sstep(dirtBot, dirtTop, y)) * 0.75;
      dirt[i] = d;
      c.lerp(SLUSH, d);
    } else if (role === "glass" && y1 > y0) {
      // sky reflected in the upper part of every pane
      const t = sstep(y0, y1, y);
      c.setRGB(base.r + t * 0.06, base.g + t * 0.08, base.b + t * 0.11);
    }
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setAttribute("dirt", new THREE.BufferAttribute(dirt, 1));
  return g;
}

// ---------------------------------------------------------------- builder
class B {
  parts: VPart[] = [];
  add(role: Role, geo: THREE.BufferGeometry, tag?: string, pivot?: [number, number, number]): THREE.BufferGeometry {
    this.parts.push({ geo, role, tag, pivot });
    return geo;
  }
}

/** Finish: plan-view corner rounding + tumblehome, normals, colours. */
function finish(b: B, opt: { L: number; W: number; plan?: number; tumble?: [number, number, number]; dirtTop?: number; dirtBot?: number; noPlan?: Set<THREE.BufferGeometry> }): VPart[] {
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
        k *= 1 - tk * sstep(ty0, ty1, v.y);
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

// ---------------------------------------------------------------- plates
/** Plate parts as vertex colours (traffic / parked props): white plate, blue EU band, dark characters. */
function plateParts(b: B, x: number, y: number, z: number, face: number): void {
  const zz = z + face * 0.008;
  // reading direction in x as seen by someone facing the plate (front plates are read towards -x)
  const dir = face < 0 ? -1 : 1;
  b.add("plate", new THREE.BoxGeometry(0.46, 0.12, 0.012).translate(x, y, z));
  b.add("plateBlue", new THREE.BoxGeometry(0.05, 0.11, 0.004).translate(x - dir * 0.2, y, zz));
  for (let i = 0; i < 6; i++) {
    const cx = -0.12 + i * 0.058 + (i > 2 ? 0.035 : 0);
    b.add("plateText", new THREE.BoxGeometry(0.038, 0.07, 0.004).translate(x + dir * cx, y, zz));
  }
}

// ---------------------------------------------------------------- car-like bodies
interface CarSpec {
  L: number;
  W: number;
  r: number;
  wzF: number;
  wzR: number;
  yb: number;
  tyreW: number;
  /** top contour from front-bottom round to rear-bottom (the bottom with arches is added) */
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
  // lower body: top contour + arched bottom (traversed rear -> front)
  const lower = [...s.top, ...bottomWithArches(s)];
  b.add("paint", extrude(lower, W, 0.07, [], 2), "body");
  // dark underbody so the arches read as arches, not tunnels
  b.add("black", bx(W - 0.42, 0.34, s.L - 0.5, 0, s.yb + 0.12, 0));
  // arch liners (dark half-discs behind the tyres)
  for (const sx of [-1, 1])
    for (const wz of [s.wzF, s.wzR]) {
      const g = new THREE.CylinderGeometry(s.r + 0.07, s.r + 0.07, 0.3, 10, 1, false, 0, Math.PI).rotateZ(Math.PI / 2);
      b.add("black", g.translate(sx * (W / 2 - 0.27), s.r, wz));
    }
  // cabin / greenhouse
  const cab = extrude(s.cabin, s.cabinW, 0.08, [], 2);
  b.add("paint", cab, "cabin");
  // windscreen + rear window
  const tw = (y: number) => 1 - s.tumble[2] * sstep(s.tumble[0], s.tumble[1], y);
  const [A, Bp] = s.screen;
  const sw = s.cabinW * tw((A[1] + Bp[1]) / 2) - 0.14;
  b.add("glass", slab([A[0] + (Bp[0] - A[0]) * 0.04, A[1] + (Bp[1] - A[1]) * 0.04], [A[0] + (Bp[0] - A[0]) * 0.96, A[1] + (Bp[1] - A[1]) * 0.96], sw, 0.012, 0.006));
  if (s.rearWin) {
    const [C, D] = s.rearWin;
    b.add("glass", slab([C[0] + (D[0] - C[0]) * 0.06, C[1] + (D[1] - C[1]) * 0.06], [C[0] + (D[0] - C[0]) * 0.92, C[1] + (D[1] - C[1]) * 0.92], s.cabinW * tw((C[1] + D[1]) / 2) - 0.2, 0.012, 0.006));
  }
  // side windows (thin extruded panes on the cabin sides) and black pillars over them
  for (const poly of s.dlo)
    for (const sx of [-1, 1]) {
      const g = extrude(poly, 0.01, 0, [], 1);
      g.userData.smooth = false;
      b.add("glass", g.translate(sx * (s.cabinW / 2 + 0.004), 0, 0));
    }
  for (const pz of s.pillars)
    for (const sx of [-1, 1]) b.add("black", new THREE.BoxGeometry(0.012, s.pillarY[1] - s.pillarY[0], 0.09).translate(sx * (s.cabinW / 2 + 0.009), (s.pillarY[0] + s.pillarY[1]) / 2, pz));
  // door seams, handles, side indicators
  for (const z of s.seams)
    for (const sx of [-1, 1]) b.add("black", new THREE.BoxGeometry(0.008, s.seamY[1] - s.seamY[0], 0.012).translate(sx * (W / 2 + 0.001), (s.seamY[0] + s.seamY[1]) / 2, z));
  for (const z of s.handles)
    for (const sx of [-1, 1]) b.add("trim", new THREE.BoxGeometry(0.03, 0.035, 0.16).translate(sx * (W / 2 + 0.01), s.handleY, z));
  for (const sx of [-1, 1]) b.add("amber", new THREE.BoxGeometry(0.012, 0.035, 0.07).translate(sx * (W / 2 + 0.004), s.bumperY + 0.32, s.wzF + s.r + 0.22));
  // mirrors on stalks
  for (const sx of [-1, 1]) {
    b.add("black", bx(0.1, 0.13, 0.17, sx * (W / 2 + 0.1), s.mirror[1] + 0.06, s.mirror[0]));
    b.add("black", new THREE.BoxGeometry(0.12, 0.03, 0.05).translate(sx * (W / 2 + 0.02), s.mirror[1], s.mirror[0] + 0.03));
    b.add("glass", new THREE.BoxGeometry(0.075, 0.1, 0.005).translate(sx * (W / 2 + 0.1), s.mirror[1] + 0.06, s.mirror[0] + 0.088));
  }
  // bumpers (separate: they fall off in crashes)
  const fz = Math.min(...s.top.map((p) => p[0])), rz = Math.max(...s.top.map((p) => p[0]));
  b.add("black", bx(W + 0.04, 0.2, 0.16, 0, s.bumperY, fz + 0.03), "bumperF");
  b.add("black", bx(W + 0.04, 0.2, 0.16, 0, s.bumperY, rz - 0.03), "bumperR");
  // grille + headlights + indicators
  const [gw, gh, gy] = s.grille;
  b.add("chrome", bx(gw + 0.06, gh + 0.05, 0.06, 0, gy, fz + 0.035));
  b.add("black", new THREE.BoxGeometry(gw, gh, 0.02).translate(0, gy, fz + 0.002));
  for (let i = 0; i < 4; i++) b.add("trim", new THREE.BoxGeometry(gw - 0.04, 0.012, 0.01).translate(0, gy - gh / 2 + ((i + 1) * gh) / 5, fz - 0.008));
  for (const sx of [-1, 1]) {
    b.add("trim", bx(s.headWH[0] + 0.05, s.headWH[1] + 0.05, 0.08, sx * s.headX, s.headY, fz + 0.05));
    b.add("head", bx(s.headWH[0], s.headWH[1], 0.06, sx * s.headX, s.headY, fz + 0.025));
    b.add("amber", bx(0.09, s.headWH[1] * 0.8, 0.05, sx * (s.headX + s.headWH[0] / 2 + 0.08), s.headY, fz + 0.04));
    b.add("head", new THREE.BoxGeometry(0.12, 0.06, 0.03).translate(sx * (W / 2 - 0.3), s.bumperY - 0.02, fz - 0.06)); // fog / DRL in the bumper
    // tail lights wrap the rear corners
    b.add("tail", bx(s.tailWH[0], s.tailWH[1], 0.06, sx * s.tailX, s.tailY, rz - 0.02));
    b.add("amber", new THREE.BoxGeometry(s.tailWH[0] * 0.9, 0.05, 0.02).translate(sx * s.tailX, s.tailY + s.tailWH[1] / 2 - 0.05, rz + 0.012));
    b.add("white", new THREE.BoxGeometry(s.tailWH[0] * 0.9, 0.04, 0.02).translate(sx * s.tailX, s.tailY - s.tailWH[1] / 2 + 0.05, rz + 0.012));
  }
  // snow: roof slab, hood dusting, sill crust (scaled by cover in the drive model)
  const [rz0, rz1, ry] = s.roof;
  const rw = s.cabinW * (1 - s.tumble[2]) - 0.12;
  b.add("snow", bevelBox(rw, 0.1, rz1 - rz0, 0.05).translate(0, ry + 0.05, (rz0 + rz1) / 2), "snowRoof");
  const [hz0, hz1, hy] = s.hood;
  b.add("snow", bevelBox(W - 0.4, 0.05, hz1 - hz0, 0.025).translate(0, hy + 0.02, (hz0 + hz1) / 2), "snowHood");
  for (const sx of [-1, 1]) b.add("snow", bevelBox(0.09, 0.08, s.wzR - s.wzF - 2 * (s.r + 0.14), 0.03).translate(sx * (W / 2 - 0.03), s.yb - 0.01, (s.wzF + s.wzR) / 2), "snowSill" + sx);
  // number plates
  plateParts(b, 0, s.bumperY, fz - 0.06, -1);
  plateParts(b, 0, s.plateR[0], s.plateR[1], 1);
  // roof rails + optional ski box (estates)
  if (kind === "car") {
    for (const sx of [-1, 1]) {
      b.add("trim", bx(0.05, 0.05, rz1 - rz0 - 0.1, sx * (rw / 2 + 0.02), ry + 0.06, (rz0 + rz1) / 2));
      for (const z of [rz0 + 0.1, rz1 - 0.1]) b.add("trim", new THREE.BoxGeometry(0.05, 0.06, 0.06).translate(sx * (rw / 2 + 0.02), ry + 0.02, z));
    }
    if (variant % 3 === 0) {
      for (const z of [rz0 + 0.35, rz1 - 0.35]) b.add("trim", new THREE.BoxGeometry(rw + 0.1, 0.03, 0.05).translate(0, ry + 0.1, z));
      const box2 = bevelBox(0.78, 0.32, 1.95, 0.12);
      deformPos(box2, (v) => {
        const t = Math.abs(v.z) / 0.975;
        v.y = v.y * (1 - 0.35 * t * t) - 0.04 * t * t;
        v.x *= 1 - 0.15 * t * t * t;
      });
      b.add(variant % 2 ? "black" : "white", box2.translate(variant % 6 === 0 ? 0 : 0.28, ry + 0.27, (rz0 + rz1) / 2 + 0.05));
    }
  }
}

function carShape(kind: ShapeKind, variant: number): { b: B; s: CarSpec } {
  const b = new B();
  let s: CarSpec;
  if (kind === "car") {
    // boxy Nordic estate ("Volvoo 245")
    const L = 4.4, W = 1.8;
    s = {
      L, W, r: 0.33, wzF: -1.33, wzR: 1.33, yb: 0.3, tyreW: 0.2,
      top: [[-2.12, 0.3], [-2.2, 0.36], [-2.22, 0.52], [-2.2, 0.7], [-2.15, 0.8], ...quad([-2.15, 0.8], [-1.6, 0.86], [-0.84, 0.92], 4), [1.9, 0.96], [2.14, 0.95], [2.2, 0.88], [2.21, 0.5], [2.18, 0.36], [2.1, 0.3]],
      cabin: [[-0.86, 0.86], [-0.84, 0.9], [-0.16, 1.4], [0.4, 1.445], [2.0, 1.44], [2.1, 1.4], [2.16, 0.94], [2.16, 0.86]],
      cabinW: 1.7, tumble: [0.95, 1.45, 0.13],
      screen: [[-0.84, 0.92], [-0.16, 1.4]], rearWin: [[2.1, 1.38], [2.155, 1.0]],
      dlo: [[[-0.6, 0.98], [-0.13, 1.355], [0.33, 1.375], [0.33, 0.98]], [[0.43, 0.98], [0.43, 1.375], [1.18, 1.375], [1.18, 0.98]], [[1.28, 0.98], [1.28, 1.375], [1.92, 1.375], [1.98, 1.25], [2.0, 0.98]]],
      pillars: [], pillarY: [0.98, 1.38], seams: [-0.82, 0.38, 1.24], seamY: [0.36, 0.95], handles: [0.12, 1.0], handleY: 0.84,
      bumperY: 0.44, headY: 0.68, headX: 0.56, headWH: [0.34, 0.17], tailY: 0.72, tailX: 0.76, tailWH: [0.17, 0.38],
      mirror: [-0.68, 0.96], plateF: 0.44, plateR: [0.62, 2.215], roof: [-0.05, 1.95, 1.44], hood: [-2.05, -0.95, 0.86], grille: [0.66, 0.2, 0.66], rim: variant % 2 ? "steel" : "alloy",
    };
  } else if (kind === "taxi") {
    // E-class-ish saloon
    const L = 4.6, W = 1.85;
    s = {
      L, W, r: 0.34, wzF: -1.42, wzR: 1.45, yb: 0.3, tyreW: 0.22,
      top: [[-2.2, 0.3], [-2.28, 0.38], [-2.31, 0.55], [-2.28, 0.7], [-2.18, 0.79], ...quad([-2.18, 0.79], [-1.5, 0.87], [-0.82, 0.93], 4), [1.5, 0.98], ...quad([1.5, 0.98], [1.8, 1.04], [2.12, 1.03], 2), [2.27, 0.98], [2.3, 0.8], [2.3, 0.5], [2.25, 0.36], [2.15, 0.3]],
      cabin: [[-0.84, 0.86], [-0.82, 0.91], [-0.05, 1.43], [0.55, 1.47], [0.98, 1.44], [1.56, 1.0], [1.58, 0.9]],
      cabinW: 1.72, tumble: [0.95, 1.47, 0.14],
      screen: [[-0.82, 0.93], [-0.05, 1.43]], rearWin: [[0.98, 1.43], [1.55, 1.0]],
      dlo: [[[-0.6, 0.99], [-0.03, 1.38], [0.4, 1.4], [0.4, 0.99]], [[0.5, 0.99], [0.5, 1.4], [0.92, 1.39], [1.4, 0.99]]],
      pillars: [], pillarY: [0.99, 1.4], seams: [-0.8, 0.45, 1.42], seamY: [0.36, 0.96], handles: [0.2, 1.1], handleY: 0.86,
      bumperY: 0.45, headY: 0.7, headX: 0.6, headWH: [0.38, 0.13], tailY: 0.82, tailX: 0.68, tailWH: [0.4, 0.14],
      mirror: [-0.66, 0.96], plateF: 0.45, plateR: [0.66, 2.305], roof: [0.0, 0.9, 1.46], hood: [-2.1, -0.95, 0.88], grille: [0.6, 0.18, 0.64], rim: "alloy",
    };
  } else if (kind === "van" || kind === "police") {
    // Transit-ish panel van
    const L = kind === "police" ? 5.0 : 4.85, W = kind === "police" ? 1.98 : 1.95;
    const h = L / 2;
    s = {
      L, W, r: 0.36, wzF: -h + 0.85, wzR: h - 0.95, yb: 0.34, tyreW: 0.23,
      top: [[-h + 0.08, 0.34], [-h, 0.45], [-h - 0.02, 0.6], [-h + 0.02, 0.85], [-h + 0.12, 1.0], ...quad([-h + 0.12, 1.0], [-h + 0.5, 1.08], [-h + 0.85, 1.17], 3), [h - 0.05, 1.22], [h, 1.18], [h, 0.45], [h - 0.06, 0.34]],
      cabin: [[-h + 0.84, 1.1], [-h + 0.85, 1.16], [-h + 1.5, 2.0], [-h + 1.75, 2.08], [h - 0.1, 2.08], [h, 2.0], [h, 1.1]],
      cabinW: W - 0.04, tumble: [1.2, 2.08, 0.07],
      screen: [[-h + 0.85, 1.17], [-h + 1.5, 2.0]], rearWin: null,
      dlo: [[[-h + 1.08, 1.27], [-h + 1.55, 1.9], [-h + 2.05, 1.92], [-h + 2.05, 1.27]], ...(kind === "police" ? [[[-h + 2.2, 1.3], [-h + 2.2, 1.9], [-h + 3.2, 1.9], [-h + 3.2, 1.3]] as P2[]] : [])],
      pillars: [], pillarY: [1.27, 1.92], seams: [-h + 0.92, -h + 2.12, -h + 3.35, h - 0.04], seamY: [0.42, 2.0], handles: [-h + 1.95, -h + 2.3], handleY: 1.12,
      bumperY: 0.48, headY: 0.92, headX: 0.68, headWH: [0.36, 0.2], tailY: 0.95, tailX: W / 2 - 0.1, tailWH: [0.13, 0.5],
      mirror: [-h + 1.0, 1.22], plateF: 0.48, plateR: [0.62, h + 0.005], roof: [-h + 1.8, h - 0.15, 2.08], hood: [-h + 0.15, -h + 0.8, 1.05], grille: [0.8, 0.26, 0.82], rim: "steel",
    };
  } else {
    // pickup ("Toyoda Hilux-ish"), crew cab
    const L = 5.2, W = 1.9;
    s = {
      L, W, r: 0.4, wzF: -1.6, wzR: 1.55, yb: 0.45, tyreW: 0.26,
      top: [[-2.5, 0.45], [-2.58, 0.55], [-2.6, 0.82], [-2.55, 1.0], [-2.4, 1.07], ...quad([-2.4, 1.07], [-1.8, 1.12], [-1.12, 1.18], 3), [0.6, 1.2], [0.64, 1.2], [0.66, 0.85], [2.44, 0.85], [2.47, 1.2], [2.58, 1.2], [2.6, 1.12], [2.6, 0.55], [2.52, 0.45]],
      cabin: [[-1.14, 1.12], [-1.12, 1.17], [-0.38, 1.8], [0.5, 1.82], [0.6, 1.76], [0.62, 1.12]],
      cabinW: 1.8, tumble: [1.2, 1.82, 0.1],
      screen: [[-1.12, 1.17], [-0.38, 1.8]], rearWin: [[0.6, 1.72], [0.62, 1.3]],
      dlo: [[[-0.9, 1.26], [-0.4, 1.73], [-0.02, 1.74], [-0.02, 1.26]], [[0.08, 1.26], [0.08, 1.74], [0.47, 1.74], [0.5, 1.26]]],
      pillars: [], pillarY: [1.26, 1.74], seams: [-1.08, 0.03, 0.62], seamY: [0.5, 1.18], handles: [-0.25, 0.45], handleY: 1.1,
      bumperY: 0.6, headY: 0.92, headX: 0.62, headWH: [0.38, 0.17], tailY: 0.95, tailX: W / 2 - 0.1, tailWH: [0.12, 0.36],
      mirror: [-0.95, 1.24], plateF: 0.6, plateR: [0.66, 2.605], roof: [-0.3, 0.45, 1.81], hood: [-2.4, -1.2, 1.12], grille: [0.9, 0.32, 0.85], rim: "steel",
    };
    // load bed walls + a snow heap in the bed
    for (const sx of [-1, 1]) b.add("paint", bx(0.07, 0.37, 1.84, sx * (W / 2 - 0.035), 1.02, 1.55));
    b.add("snow", deformBlob(W - 0.3, 0.3, 1.6).translate(0, 0.85, 1.55), "snowBed");
    // roll bar + light bar
    for (const sx of [-1, 1]) b.add("trim", rod(sx * 0.82, 1.2, 0.75, sx * 0.82, 1.95, 0.75, 0.03));
    b.add("trim", rod(-0.82, 1.95, 0.75, 0.82, 1.95, 0.75, 0.03));
    b.add("trim", bx(W - 0.35, 0.1, 0.14, 0, 1.88, -0.32));
    for (const sx of [-1, -0.33, 0.33, 1]) b.add("amber", new THREE.BoxGeometry(0.14, 0.07, 0.03).translate(sx * 0.6, 1.88, -0.405));
  }
  carLike(b, s, kind, variant);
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
  // Finnish poliisi: blue/yellow battenburg checks along the lower sides, blue band, roof light bar
  const z0 = -h + 0.35, z1 = h - 0.3;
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
  // hood checks
  b.add("blue", new THREE.BoxGeometry(s.W - 0.5, 0.006, 0.18).translate(0, 1.12, -h + 0.5));
  // light bar base (lenses are separate beacons in the drive model; traffic draws its own blinking beacons)
  b.add("black", bx(1.25, 0.24, 0.32, 0, 2.2, -1.0));
}

// ---------------------------------------------------------------- snowmobile
function snowmobileShape(): { b: B; L: number; W: number } {
  const b = new B();
  // skis with upturned tips + spindles (steering groups)
  for (const sx of [-1, 1]) {
    const piv: [number, number, number] = [sx * 0.46, 0, -0.9];
    const ski = extrude([[-0.35, 0.0], [-1.3, 0.0], ...quad([-1.3, 0], [-1.48, 0.0], [-1.5, 0.2], 3), [-1.46, 0.21], ...quad([-1.46, 0.21], [-1.43, 0.04], [-1.28, 0.035], 2), [-0.35, 0.035]], 0.14, 0.015, [], 1);
    b.add("black", ski.translate(sx * 0.46, 0, 0), "ski" + sx, piv);
    b.add("steel", new THREE.BoxGeometry(0.06, 0.08, 0.1).translate(sx * 0.46, 0.07, -0.9), "ski" + sx, piv);
    b.add("steel", rod(sx * 0.46, 0.1, -0.9, sx * 0.42, 0.42, -0.86, 0.025), "ski" + sx, piv);
    // A-arms + shock (fixed to the chassis)
    b.add("trim", rod(sx * 0.42, 0.36, -0.88, sx * 0.12, 0.38, -0.7, 0.018));
    b.add("trim", rod(sx * 0.42, 0.26, -0.9, sx * 0.12, 0.28, -1.0, 0.018));
    b.add("yellow", rod(sx * 0.4, 0.3, -0.88, sx * 0.18, 0.6, -0.72, 0.03));
  }
  // nose cowl (paint), tapering to the front
  const hood = extrude([[-1.36, 0.3], [-1.42, 0.42], [-1.36, 0.55], ...quad([-1.36, 0.55], [-1.1, 0.74], [-0.62, 0.86], 4), [-0.4, 0.92], [-0.3, 0.9], [-0.25, 0.72], [-0.22, 0.4], [-1.1, 0.24]], 0.9, 0.12, [], 2);
  deformPos(hood, (v) => {
    v.x *= 0.55 + 0.45 * sstep(-1.45, -0.7, v.z);
  });
  b.add("paint", hood, "hood");
  // side panels + belly pan
  for (const sx of [-1, 1]) b.add("paint", bx(0.05, 0.3, 0.9, sx * 0.4, 0.5, -0.1));
  b.add("black", bx(0.74, 0.14, 1.1, 0, 0.26, -0.8));
  // headlight + vents
  b.add("trim", bx(0.34, 0.12, 0.06, 0, 0.6, -1.33));
  b.add("head", bx(0.3, 0.09, 0.05, 0, 0.6, -1.36));
  for (const sx of [-1, 1]) b.add("black", new THREE.BoxGeometry(0.008, 0.05, 0.22).translate(sx * 0.34, 0.66, -0.95));
  // windshield: curved tinted shell
  const ws = new THREE.CylinderGeometry(0.42, 0.42, 0.34, 12, 1, true, Math.PI - 0.85, 1.7);
  ws.rotateX(0.5).translate(0, 0.86, -0.22);
  b.add("glass", ws);
  // handlebar with risers, grips, hand guards (steering group)
  const bp: [number, number, number] = [0, 0.95, -0.3];
  b.add("trim", rod(-0.38, 1.0, -0.28, 0.38, 1.0, -0.28, 0.018), "bar", bp);
  b.add("black", rod(0, 0.86, -0.32, 0, 1.0, -0.28, 0.03), "bar", bp);
  for (const sx of [-1, 1]) {
    b.add("black", rod(sx * 0.3, 1.0, -0.28, sx * 0.42, 1.0, -0.28, 0.024), "bar", bp);
    b.add("paint", bx(0.08, 0.1, 0.16, sx * 0.41, 1.03, -0.36), "bar", bp);
  }
  // seat (rounded) + grab handle + rear rack
  const seat = extrude([[-0.2, 0.68], [-0.22, 0.8], [-0.1, 0.9], [0.9, 0.92], [1.08, 0.86], [1.1, 0.68]], 0.44, 0.08, [], 2);
  b.add("seat", seat);
  b.add("trim", rod(-0.2, 0.92, 1.12, 0.2, 0.92, 1.12, 0.02));
  for (const sx of [-1, 1]) b.add("trim", rod(sx * 0.2, 0.7, 1.05, sx * 0.2, 0.92, 1.12, 0.02));
  // tunnel + track (lugs) + running boards + snow flap
  b.add("black", bx(0.52, 0.2, 1.75, 0, 0.55, 0.55));
  const trk = extrude([...arc(-0.38, 0.17, 0.17, Math.PI / 2, Math.PI * 1.5, 5), ...arc(1.3, 0.17, 0.17, -Math.PI / 2, Math.PI / 2, 5)], 0.4, 0.02, [], 1);
  b.add("rubber", trk);
  for (let i = 0; i < 10; i++) b.add("black", new THREE.BoxGeometry(0.4, 0.03, 0.04).translate(0, 0.005, -0.3 + i * 0.17));
  for (const sx of [-1, 1]) {
    b.add("steel", bx(0.2, 0.03, 1.15, sx * 0.36, 0.38, 0.35));
    b.add("trim", new THREE.BoxGeometry(0.02, 0.1, 1.2).translate(sx * 0.46, 0.4, 0.35));
  }
  b.add("black", new THREE.BoxGeometry(0.48, 0.24, 0.015).translate(0, 0.26, 1.46).rotateX(-0.1));
  b.add("tail", bx(0.26, 0.07, 0.04, 0, 0.6, 1.42));
  // snow on the seat
  b.add("snow", bevelBox(0.4, 0.05, 0.7, 0.025).translate(0, 0.93, 0.55), "snowSeat");
  return { b, L: 2.9, W: 1.1 };
}

// ---------------------------------------------------------------- snowcat (piste groomer)
function snowcatShape(): { b: B; L: number; W: number } {
  const b = new B();
  const tx = 1.62, tw = 0.95;
  for (const sx of [-1, 1]) {
    // track belt (stadium loop with a hole) + cleats + road wheels + sprocket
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
    // fender over the track
    b.add("paint", extrude([[-2.5, 1.15], [-2.35, 1.32], [2.45, 1.32], [2.6, 1.15]], tw + 0.1, 0.03, [], 1).translate(sx * tx, 0, 0));
  }
  // hull, cab (big glass), engine housing
  b.add("paint", extrude([[-2.45, 0.55], [-2.6, 1.0], [-2.35, 1.55], [2.35, 1.6], [2.45, 0.55]], 2.3, 0.08, [], 2), "hull");
  b.add("paint", extrude([[-2.1, 1.5], [-2.1, 1.92], [-1.9, 3.18], [-1.75, 3.25], [0.4, 3.25], [0.48, 3.15], [0.48, 1.5]], 2.2, 0.1, [], 2), "cab");
  b.add("glass", slab([-2.09, 1.98], [-1.92, 3.1], 1.95, 0.02, 0.01));
  for (const sx of [-1, 1]) {
    const g = extrude([[-1.98, 1.98], [-1.83, 3.08], [-0.85, 3.08], [-0.85, 1.98]], 0.01, 0, [], 1);
    g.userData.smooth = false;
    b.add("glass", g.translate(sx * 1.104, 0, 0));
    const g2 = extrude([[-0.75, 1.98], [-0.75, 3.08], [0.38, 3.08], [0.38, 1.98]], 0.01, 0, [], 1);
    g2.userData.smooth = false;
    b.add("glass", g2.translate(sx * 1.104, 0, 0));
    // mirrors on arms + entry steps
    b.add("black", rod(sx * 1.1, 2.6, -1.8, sx * 1.45, 2.65, -2.05, 0.02));
    b.add("black", bx(0.1, 0.32, 0.2, sx * 1.5, 2.55, -2.1));
    b.add("steel", bx(0.3, 0.04, 0.4, sx * 1.2, 1.6, -0.2));
  }
  b.add("glass", new THREE.BoxGeometry(1.9, 0.9, 0.02).translate(0, 2.55, 0.49));
  b.add("paint", extrude([[0.48, 1.55], [0.48, 2.45], [0.75, 2.6], [2.25, 2.55], [2.42, 2.3], [2.42, 1.55]], 2.25, 0.12, [], 2), "engine");
  for (const sx of [-1, 1]) for (let i = 0; i < 5; i++) b.add("black", new THREE.BoxGeometry(0.01, 0.06, 0.9).translate(sx * 1.13, 1.85 + i * 0.1, 1.5));
  b.add("black", rod(0.7, 2.5, 1.0, 0.7, 3.1, 1.0, 0.06)); // exhaust stack
  // roof light bar (forward lamps) + work lights
  b.add("black", bx(1.9, 0.12, 0.25, 0, 3.32, -1.6));
  for (const x of [-0.75, -0.25, 0.25, 0.75]) b.add("head", bx(0.22, 0.13, 0.05, x, 3.32, -1.74));
  for (const sx of [-1, 1]) b.add("head", bx(0.22, 0.13, 0.05, sx * 0.8, 3.32, 0.5).rotateY(0)), b.add("tail", bx(0.18, 0.28, 0.04, sx * 0.95, 2.0, 2.44));
  // front blade (curved, with wings) on hydraulic arms
  const bladeO = arc(-3.62, 0.72, 0.78, -0.95, 0.95, 8);
  const bladeI = arc(-3.62, 0.72, 0.71, 0.95, -0.95, 8);
  b.add("paint", extrude([...bladeO, ...bladeI], 4.5, 0.03, [], 1), "blade");
  for (const sx of [-1, 1]) {
    b.add("paint", bx(0.06, 1.25, 0.55, sx * 2.28, 0.72, -3.0).rotateY(0), "blade");
    b.add("black", rod(sx * 0.8, 0.9, -2.4, sx * 0.9, 0.75, -2.95, 0.07));
  }
  b.add("steel", rod(0, 1.2, -2.3, 0, 1.0, -2.95, 0.06));
  b.add("steel", new THREE.BoxGeometry(4.5, 0.06, 0.08).translate(0, 0.06, -2.98));
  // rear tiller + finisher flap with corduroy comb
  b.add("black", rod(-0.9, 0.9, 2.3, -0.9, 0.7, 2.8, 0.07));
  b.add("black", rod(0.9, 0.9, 2.3, 0.9, 0.7, 2.8, 0.07));
  b.add("trim", extrude([[2.7, 0.25], [2.75, 0.72], [3.05, 0.88], [3.45, 0.72], [3.55, 0.25]], 4.4, 0.06, [], 2), "tiller");
  b.add("rubber", new THREE.BoxGeometry(4.45, 0.03, 0.55).rotateX(-0.25).translate(0, 0.12, 3.8));
  for (let i = 0; i < 22; i++) b.add("black", new THREE.BoxGeometry(0.04, 0.05, 0.25).translate(-2.1 + i * 0.2, 0.05, 4.0));
  // snow on the roof + tiller
  b.add("snow", bevelBox(1.9, 0.1, 2.0, 0.05).translate(0, 3.27, -0.7), "snowRoof");
  b.add("snow", bevelBox(4.2, 0.06, 0.7, 0.03).translate(0, 0.86, 3.1), "snowTiller");
  return { b, L: 6.5, W: 4.2 };
}

// ---------------------------------------------------------------- traffic-only: ski bus, plough truck
function busShape(): { b: B; L: number; W: number } {
  const b = new B();
  const L = 12, W = 2.55, h = 6, r = 0.5, wzF = -3.9, wzR = 3.4, yb = 0.45;
  const s = { r, wzF, wzR, yb, top: [[-h + 0.05, 0.45], [-h - 0.02, 0.6], [-h - 0.05, 1.2], [-h - 0.03, 2.9], [-h + 0.1, 3.22], [-h + 0.35, 3.35], [h - 0.25, 3.35], [h - 0.02, 3.2], [h, 0.6], [h - 0.08, 0.45]] as P2[] };
  b.add("paint", extrude([...s.top, ...bottomWithArches(s)], W, 0.14, [], 2), "body");
  b.add("black", bx(W - 0.5, 0.4, L - 1, 0, 0.55, 0));
  // windows: long side band with pillars, driver window, door, windscreen, rear window
  for (const sx of [-1, 1]) {
    b.add("glass", new THREE.BoxGeometry(0.012, 1.25, 10.0).translate(sx * (W / 2 + 0.004), 2.4, 0.75));
    for (let i = 0; i <= 8; i++) b.add("black", new THREE.BoxGeometry(0.016, 1.25, 0.12).translate(sx * (W / 2 + 0.008), 2.4, -4.25 + i * 1.25));
    b.add("black", new THREE.BoxGeometry(0.014, 0.28, L - 0.6).translate(sx * (W / 2 + 0.004), 0.62, 0));
  }
  b.add("glass", new THREE.BoxGeometry(0.012, 2.5, 0.95).translate(W / 2 + 0.004, 1.85, -5.1)); // door (right side)
  b.add("glass", new THREE.BoxGeometry(0.012, 1.4, 0.9).translate(-W / 2 - 0.004, 2.3, -5.3)); // driver
  b.add("glass", new THREE.BoxGeometry(W - 0.2, 1.7, 0.02).translate(0, 2.15, -h - 0.045));
  b.add("glass", new THREE.BoxGeometry(W - 0.6, 0.7, 0.02).translate(0, 2.55, h + 0.01));
  b.add("led", new THREE.BoxGeometry(1.9, 0.22, 0.02).translate(0, 3.12, -h - 0.02));
  // rabbit-ear mirrors
  for (const sx of [-1, 1]) {
    b.add("black", rod(sx * 1.2, 2.9, -5.8, sx * 1.4, 2.8, -6.4, 0.025));
    b.add("black", bx(0.12, 0.35, 0.08, sx * 1.4, 2.6, -6.42));
  }
  // lights, bumpers, grille
  for (const sx of [-1, 1]) {
    b.add("head", bx(0.4, 0.16, 0.05, sx * 0.9, 0.85, -h - 0.04));
    b.add("amber", bx(0.12, 0.12, 0.05, sx * 1.15, 1.05, -h - 0.04));
    b.add("tail", bx(0.18, 0.45, 0.05, sx * 1.1, 1.05, h + 0.02));
  }
  b.add("black", bx(W + 0.02, 0.22, 0.12, 0, 0.55, -h - 0.05));
  b.add("black", bx(W + 0.02, 0.22, 0.12, 0, 0.55, h + 0.05));
  b.add("black", bx(1.4, 0.5, 0.03, 0, 1.25, h + 0.01));
  plateParts(b, 0, 0.55, -h - 0.12, -1);
  plateParts(b, 0, 0.8, h + 0.03, 1);
  // roof: ski box + snow
  b.add("trim", bevelBox(1.6, 0.25, 3.2, 0.08).translate(0, 3.47, 2.0));
  b.add("snow", bevelBox(2.2, 0.08, 10.5, 0.04).translate(0, 3.38, 0));
  for (const z of [wzF, wzR]) for (const sx of [-1, 1]) {
    const g = new THREE.CylinderGeometry(r + 0.08, r + 0.08, 0.3, 10, 1, false, 0, Math.PI).rotateZ(Math.PI / 2);
    b.add("black", g.translate(sx * (W / 2 - 0.25), r, z));
  }
  return { b, L, W };
}

function plowShape(): { b: B; L: number; W: number } {
  const b = new B();
  const W = 2.5;
  b.add("black", bx(1.1, 0.35, 7.2, 0, 0.8, 0));
  // cab
  b.add("paint", extrude([[-3.62, 0.95], [-3.68, 1.6], [-3.62, 1.9], [-3.47, 2.72], [-3.3, 2.86], [-1.7, 2.86], [-1.6, 2.72], [-1.6, 0.95]], W, 0.1, [], 2), "cab");
  b.add("glass", slab([-3.61, 1.95], [-3.48, 2.66], W - 0.25, 0.02, 0.01));
  for (const sx of [-1, 1]) {
    b.add("glass", new THREE.BoxGeometry(0.012, 0.7, 1.15).translate(sx * (W / 2 + 0.004), 2.3, -2.6));
    b.add("black", rod(sx * 1.25, 2.4, -3.3, sx * 1.5, 2.45, -3.5, 0.025));
    b.add("black", bx(0.1, 0.4, 0.14, sx * 1.52, 2.35, -3.52));
  }
  for (const sx of [-1, 1]) {
    b.add("head", bx(0.32, 0.16, 0.05, sx * 0.85, 1.3, -3.7));
    b.add("amber", bx(0.1, 0.12, 0.05, sx * 1.1, 1.3, -3.7));
    b.add("tail", bx(0.25, 0.2, 0.05, sx * 1.1, 1.0, 3.62));
  }
  b.add("black", bx(W + 0.04, 0.3, 0.15, 0, 0.95, -3.72));
  b.add("black", bx(1.4, 0.45, 0.03, 0, 1.65, -3.69));
  // dump body with ribs + snow load
  b.add("paint", bx(W - 0.05, 1.3, 4.9, 0, 1.75, 1.15), "dump");
  for (const sx of [-1, 1]) for (let i = 0; i < 6; i++) b.add("trim", new THREE.BoxGeometry(0.04, 1.3, 0.08).translate(sx * (W / 2 - 0.005), 1.75, -1.1 + i * 0.9));
  b.add("snow", deformBlob(W - 0.3, 0.35, 4.4).translate(0, 2.4, 1.15));
  // front plough: big curved blade, skewed; side wing plough
  const o = arc(-5.3, 0.7, 0.85, -0.95, 0.95, 8);
  const i = arc(-5.3, 0.7, 0.78, 0.95, -0.95, 8);
  const blade = extrude([...o, ...i], 3.6, 0.03, [], 1);
  blade.translate(0, 0, 4.6).rotateY(0.32).translate(0, 0, -4.6);
  b.add("orange", blade);
  b.add("steel", rod(0, 0.8, -3.7, 0, 0.75, -4.5, 0.08));
  b.add("black", new THREE.BoxGeometry(3.4, 0.08, 0.1).translate(0, 0.05, -4.6).rotateY(0.32));
  b.add("orange", bx(0.08, 0.55, 3.0, 1.6, 0.75, 0.2).rotateY(-0.12));
  b.add("steel", rod(1.25, 1.0, -0.6, 1.6, 0.9, -0.3, 0.05));
  plateParts(b, 0, 1.0, 3.66, 1);
  b.add("snow", bevelBox(2.1, 0.08, 1.5, 0.04).translate(0, 2.88, -2.6));
  return { b, L: 8, W };
}

// ---------------------------------------------------------------- public
/** Deterministic look variant from a paint colour (the same parked car and taken car agree). */
export function carVariant(color: string): number {
  let h = 7;
  for (const ch of (color || "").toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % 1000;
}

const shapeCache = new Map<string, VShape>();
/** Build (cached) a vehicle shape. Parts are shared: clone before mutating. */
export function vehicleShape(kind: ShapeKind, variant = 1, low = false): VShape {
  const v = kind === "car" ? variant % 6 : 1;
  const key = kind + v + (low ? "L" : "");
  const hit = shapeCache.get(key);
  if (hit) return hit;
  lowDetail = low;
  try {
    return (shapeCache.set(key, buildVehicleShape(kind, v)), shapeCache.get(key)!);
  } finally {
    lowDetail = false;
  }
}
function buildVehicleShape(kind: ShapeKind, v: number): VShape {
  let out: VShape;
  if (kind === "car" || kind === "taxi" || kind === "van" || kind === "police" || kind === "pickup") {
    const { b, s } = carShape(kind, v);
    const parts = finish(b, { L: s.L, W: s.W, plan: kind === "van" || kind === "police" ? 0.06 : 0.1, tumble: s.tumble, dirtTop: s.yb + 0.5, dirtBot: s.yb });
    const fz = Math.min(...s.top.map((p) => p[0])), rz = Math.max(...s.top.map((p) => p[0]));
    const [A, Bp] = s.screen;
    const dz = Bp[0] - A[0], dy = Bp[1] - A[1];
    const rx = -Math.atan2(dy, dz);
    const sw = s.cabinW * (1 - s.tumble[2] * 0.5) - 0.16;
    const van = kind === "van" || kind === "police";
    out = {
      parts, L: s.L, W: s.W,
      wheels: [s.wzF, s.wzR].flatMap((z) => [-1, 1].map((sx) => ({ x: sx * (s.W / 2 - 0.13), z, r: s.r, w: s.tyreW, front: z < 0 }))),
      screen: { y: (A[1] + Bp[1]) / 2 + Math.cos(rx) * 0.03, z: (A[0] + Bp[0]) / 2 + Math.sin(rx) * 0.03, rx, w: sw, len: Math.hypot(dz, dy) * 0.92 },
      plates: [{ x: 0, y: s.bumperY, z: fz - 0.075, face: -1 }, { x: 0, y: s.plateR[0], z: s.plateR[1] + 0.012, face: 1 }],
      labels: [],
      eye: [-0.4, s.screen[0][1] + 0.38, s.screen[0][0] + 0.55],
      cam: van ? [8.5, 3.2] : kind === "pickup" ? [8, 3] : [7, 2.6],
      engine: [0, s.hood[2] + 0.1, fz + 0.6],
      wheelR: s.r,
      rim: s.rim,
      beacons: [],
    };
    if (kind === "taxi") out.labels.push({ text: "TAKSI", bg: "#ffd21a", fg: "#111", w: 0.5, h: 0.14, x: 0, y: 1.58, z: 0.42 - 0.145, ry: Math.PI }, { text: "TAKSI", bg: "#ffd21a", fg: "#111", w: 0.5, h: 0.14, x: 0, y: 1.58, z: 0.42 + 0.145, ry: 0 });
    if (kind === "police") {
      for (const sx of [-1, 1]) out.labels.push({ text: "POLIISI", bg: "#ffffff", fg: "#1d3f9e", w: 1.5, h: 0.3, x: sx * ((s.cabinW / 2) * (1 - s.tumble[2] * sstep(s.tumble[0], s.tumble[1], 1.48)) + 0.012), y: 1.48, z: 0.55, ry: (sx * Math.PI) / 2 });
      out.labels.push({ text: "POLIISI", bg: "#ffffff", fg: "#1d3f9e", w: 0.9, h: 0.18, x: 0, y: 1.6, z: s.L / 2 + 0.012, ry: 0 });
      for (const sx of [-1, 1]) out.beacons.push({ x: sx * 0.33, y: 2.38, z: -1.0, w: 0.52, h: 0.13, d: 0.28, color: 0x1a3cff });
    }
  } else if (kind === "snowmobile") {
    const { b, L, W } = snowmobileShape();
    out = {
      parts: finish(b, { L, W, plan: 0, dirtTop: 0.3, dirtBot: 0.2 }), L, W, wheels: [], screen: null, plates: [{ x: 0, y: 0.42, z: 1.475, face: 1 }], labels: [],
      eye: [0, 1.55, 0.4], cam: [5, 2.1], engine: [0, 0.8, -0.8], wheelR: 0, rim: "alloy", beacons: [],
    };
  } else if (kind === "snowcat") {
    const { b, L, W } = snowcatShape();
    out = {
      parts: finish(b, { L, W, plan: 0, dirtTop: 1.2, dirtBot: 0.6 }), L, W, wheels: [],
      screen: { y: 2.54, z: -2.03, rx: -Math.atan2(1.12, 0.17), w: 1.9, len: 1.05 },
      plates: [], labels: [{ text: "PISTEBULLIE", bg: "#d22020", fg: "#ffffff", w: 1.5, h: 0.3, x: 0, y: 2.25, z: 2.55, ry: 0 }],
      eye: [-0.45, 2.75, -1.2], cam: [12, 5], engine: [0.7, 3.0, 1.0], wheelR: 0, rim: "truck",
      beacons: [{ x: 0.6, y: 3.42, z: -0.2, w: 0.25, h: 0.2, d: 0.25, color: 0xff9a1a }],
    };
  } else if (kind === "bus") {
    const { b, L, W } = busShape();
    out = { parts: finish(b, { L, W, plan: 0.03, dirtTop: 1.0, dirtBot: 0.45 }), L, W, wheels: [], screen: null, plates: [], labels: [], eye: [0, 2, -5], cam: [12, 4], engine: [0, 1, 5], wheelR: 0.5, rim: "truck", beacons: [] };
    out.wheels = [-3.9, 3.4].flatMap((z) => [-1, 1].map((sx) => ({ x: sx * (W / 2 - 0.2), z, r: 0.5, w: 0.32, front: z < 0 })));
  } else {
    const { b, L, W } = plowShape();
    out = { parts: finish(b, { L, W, plan: 0, dirtTop: 1.3, dirtBot: 0.6 }), L, W, wheels: [], screen: null, plates: [], labels: [], eye: [0, 2.5, -3], cam: [10, 4], engine: [0, 2, -3], wheelR: 0.55, rim: "truck", beacons: [] };
    out.wheels = [-2.9, 1.8, 3.0].flatMap((z) => [-1, 1].map((sx) => ({ x: sx * 1.12, z, r: 0.55, w: 0.4, front: z < 0 })));
  }
  return out;
}

/** Wheel parts placed in the vehicle frame (for merged consumers). */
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

/** Merge parts (keeping their baked colours). */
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

/** Material class a role is drawn with: paint (tinted), matte, shiny (glass/chrome, env-mapped), light (unlit). */
export function roleClass(role: Role): "paint" | "matte" | "shiny" | "light" | "snow" {
  switch (role) {
    case "paint": return "paint";
    case "glass": case "chrome": case "rim": return "shiny";
    case "head": case "tail": case "amber": case "sign": case "led": return "light";
    case "snow": return "snow";
    default: return "matte";
  }
}

// ---------------------------------------------------------------- materials (shared)
let env: THREE.CubeTexture | null = null;
/** Tiny procedural winter environment (sky, pale horizon, dark tree line, snow) for glass / paint reflections. */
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
      // a few spruce tips on the tree line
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
/** Paint material: Lambert + faint clear-coat reflection, lower body darkened by the `dirt` vertex attribute. */
export function paintMaterial(color: THREE.ColorRepresentation, vertexColors = false): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ color, envMap: vehicleEnv(), combine: THREE.AddOperation, reflectivity: 0.06, vertexColors });
  if (!vertexColors) {
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float dirt;\nvarying float vDirt;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvDirt = dirt;");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vDirt;")
        .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= mix(vec3(1.0), vec3(0.25, 0.235, 0.2), clamp(vDirt, 0.0, 1.0));");
    };
    m.customProgramCacheKey = () => "vehPaintDirt";
    dirtyHooked = true;
  }
  paints.add(m);
  return m;
}
void dirtyHooked;
const paints = new Set<THREE.MeshLambertMaterial>();
/** Forget a paint material made by paintMaterial() (call when disposing it). */
export function releasePaint(m: THREE.Material): void {
  paints.delete(m as THREE.MeshLambertMaterial);
}

export const VMAT = {
  matte: new THREE.MeshLambertMaterial({ vertexColors: true }),
  shiny: new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 90, specular: 0x6a6a6a, combine: THREE.MixOperation, reflectivity: 0.3 }),
  light: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
  snow: new THREE.MeshLambertMaterial({ color: 0xf2f6fc }),
};
let shinyEnvSet = false;
function ensureEnv(): void {
  if (shinyEnvSet) return;
  shinyEnvSet = true;
  VMAT.shiny.envMap = vehicleEnv();
  VMAT.shiny.needsUpdate = true;
}

let lastDark = -1;
/**
 * Day/night for every vehicle material: reflections fade at night (an unlit sky isn't bright), lamps get bright enough to
 * bloom. `dark` 0 day .. 1 night. Cheap; call every frame from the traffic and the drive system.
 */
export function vehicleLighting(dark: number): void {
  ensureEnv();
  if (Math.abs(dark - lastDark) < 0.01) return;
  lastDark = dark;
  VMAT.shiny.reflectivity = 0.3 * (1 - 0.8 * dark);
  for (const m of paints) m.reflectivity = 0.06 * (1 - 0.9 * dark);
  VMAT.light.color.setScalar(1 + 2.6 * dark);
}
export const vehicleDark = (): number => Math.max(0, lastDark);

// ---------------------------------------------------------------- Finnish number plates (drive models)
const plateCache = new Map<string, THREE.MeshLambertMaterial>();
/** Fake Finnish-style plate text (three letters, dash, 1-3 digits) from a seed. No real plates intended. */
export function fakePlate(seed: number): string {
  const L = "ABCEFGHIJKLMNOPRSTUVXYZ";
  let s = (seed * 2654435761) >>> 0;
  const nx = () => ((s = (s * 1664525 + 1013904223) >>> 0) >>> 8) / 16777216;
  const a = L[Math.floor(nx() * L.length)] + L[Math.floor(nx() * L.length)] + L[Math.floor(nx() * L.length)];
  return `${a}-${1 + Math.floor(nx() * 999)}`;
}
export function plateMaterial(text: string): THREE.MeshLambertMaterial {
  let m = plateCache.get(text);
  if (m) return m;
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
  m = new THREE.MeshLambertMaterial({ map: t });
  plateCache.set(text, m);
  return m;
}
