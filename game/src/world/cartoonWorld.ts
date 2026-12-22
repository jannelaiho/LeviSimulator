import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { TOON } from "../render/cartoon";
import type { Pt } from "../types";

const TOP_GROW = 0.2;
const SQUAT = 0.82;

export interface Wonk {
  cx: number;
  cz: number;
  ground: number;
  top: number;
  ext: number;
  lean: number;
}

export function wonkOf(pts: Pt[], ground: number, top: number): Wonk {
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const ext = Math.max(2, ...pts.map((p) => Math.hypot(p[0] - cx, p[1] - cz)));
  const h = Math.abs(Math.sin(cx * 12.9898 + cz * 78.233) * 43758.5453) % 1;
  return { cx, cz, ground, top, ext, lean: 0.05 + 0.08 * h };
}

export function wonkPoint(w: Wonk, pos: number[] | Float32Array, i: number): void {
  const y = pos[i + 1]!;
  const h = y - w.ground;
  if (h <= 0) return;
  const dx = pos[i]! - w.cx,
    dz = pos[i + 2]! - w.cz;
  const wall = w.top - w.ground;
  const far = Math.min(1, (dx * dx + dz * dz) / (w.ext * w.ext));
  const grow = 1 + (Math.min(2.3, h * TOP_GROW * (0.4 + (0.6 * h) / wall)) - 0.7) / w.ext;
  pos[i] = w.cx + dx * grow + TOON.windX * w.lean * h;
  pos[i + 2] = w.cz + dz * grow + TOON.windZ * w.lean * h;
  pos[i + 1] = w.ground + Math.min(h, wall) * SQUAT + Math.max(0, h - wall) * (0.72 + 0.42 * far);
}

const _c = new THREE.Color();
const _h = { h: 0, s: 0, l: 0 };
const PAINTS = ["#6b2a20", "#9a7430", "#46543f", "#2b2925", "#76736a", "#3c4f5c", "#7d4a2a"].map((c) => new THREE.Color(c));
export function paintWalls(col: number[], from: number, w: Wonk): void {
  const paint = PAINTS[Math.floor(Math.abs(Math.sin(w.cx * 3.7 + w.cz * 9.1) * 999)) % PAINTS.length]!;
  for (let i = from; i < col.length; i += 3) {
    _c.setRGB(col[i]!, col[i + 1]!, col[i + 2]!).getHSL(_h, THREE.SRGBColorSpace);
    if (_h.s < 0.2 && _h.l < 0.6) _c.lerp(paint, 0.75);
    else _c.setHSL(_h.h, _h.s * 0.72, _h.l * 0.8, THREE.SRGBColorSpace);
    col[i] = _c.r;
    col[i + 1] = _c.g;
    col[i + 2] = _c.b;
  }
}

interface TreeG {
  tri(a: number[], b: number[], c: number[], ca: THREE.Color, cb?: THREE.Color, cc?: THREE.Color): void;
}
type Prof = [number, number, THREE.Color][];
const LEAF = new THREE.Color("#2a3a2e");
const LEAF_LO = new THREE.Color("#161f1a");
const TSNOW = new THREE.Color("#e2e7e3");
const TSHADE = new THREE.Color("#94a0a0");
const TRUNK = new THREE.Color("#2e2620");
const PINE = new THREE.Color("#7a4a2c");
const TBIRCH = new THREE.Color("#b9b5a6");

const SPRUCE: Prof = [
  [0.02, 0.17, LEAF_LO],
  [0.1, 0.11, LEAF_LO],
  [0.13, 0.19, LEAF],
  [0.1, 0.3, LEAF],
  [0.19, 0.31, LEAF_LO],
  [0.235, 0.39, TSHADE],
  [0.245, 0.48, TSNOW],
  [0.19, 0.57, TSNOW],
  [0.235, 0.585, LEAF_LO],
  [0.275, 0.67, TSHADE],
  [0.27, 0.78, TSNOW],
  [0.19, 0.91, TSNOW],
  [0.09, 0.98, TSNOW],
  [0.001, 1, TSNOW],
];
const HOOD: Prof = [
  [0.12, 0, LEAF_LO],
  [0.13, 0.13, TSHADE],
  [0.21, 0.22, TSHADE],
  [0.26, 0.36, TSNOW],
  [0.2, 0.46, TSNOW],
  [0.28, 0.51, TSHADE],
  [0.32, 0.65, TSNOW],
  [0.27, 0.82, TSNOW],
  [0.15, 0.95, TSNOW],
  [0.001, 1, TSNOW],
];
function pillow(r: number, y: number, h: number): Prof {
  return [
    [0.02, y - h * 0.1, LEAF_LO],
    [r * 0.75, y - h * 0.3, LEAF_LO],
    [r * 0.95, y + h * 0.1, LEAF_LO],
    [r * 1.02, y + h * 0.32, LEAF],
    [r * 1.02, y + h * 0.34, TSHADE],
    [r * 0.8, y + h * 0.85, TSNOW],
    [0.001, y + h * 1.04, TSNOW],
  ];
}

export function crownRadius(y: number): number {
  for (let k = 1; k < SPRUCE.length; k++)
    if (SPRUCE[k]![1] >= y && k > 2) {
      const [r0, y0] = SPRUCE[k - 1]!,
        [r1, y1] = SPRUCE[k]!;
      return r0 + ((r1 - r0) * (y - y0)) / Math.max(0.001, y1 - y0);
    }
  return 0.02;
}
const BOW = 0.24;
export function bowed(y: number): [number, number, number] {
  return [TOON.windX * BOW * y * y, -BOW * 0.35 * y ** 3, TOON.windZ * BOW * y * y];
}

function revolve(g: TreeG, prof: Prof, segs: number, rot: number, ox = 0, oz = 0, lump = 0.12): void {
  const at = (k: number, s: number): number[] => {
    const [r, y] = prof[k]!;
    const a = rot + (s / segs) * Math.PI * 2;
    const f = 1 + lump * (Math.sin(a * 2 + k * 0.55) * 0.6 + Math.sin(a * 3 - k * 0.9 + rot) * 0.6);
    return [ox + Math.cos(a) * r * f, y, oz + Math.sin(a) * r * f];
  };
  for (let k = 0; k < prof.length - 1; k++)
    for (let s = 0; s < segs; s++) {
      const a0 = at(k, s),
        a1 = at(k, s + 1),
        b0 = at(k + 1, s),
        b1 = at(k + 1, s + 1);
      const c0 = prof[k]![2],
        c1 = prof[k + 1]![2];
      g.tri(a0, b0, a1, c0, c1, c0);
      g.tri(a1, b0, b1, c0, c1, c1);
    }
}
function stem(g: TreeG, r0: number, r1: number, y1: number, segs: number, c: THREE.Color): void {
  revolve(
    g,
    [
      [r0, 0, c],
      [r1, y1, c],
    ],
    segs,
    0,
    0,
    0,
    0,
  );
}

const ARCH = Array.from({ length: 8 }, (_, i) => {
  const a = (i / 7) * Math.PI * 0.93;
  return [0.34 - Math.cos(a) * 0.34, Math.sin(a) * 0.86 * (i < 4 ? 1 : 0.98)] as const;
});
function arch(g: TreeG, simple: boolean): void {
  const n = simple ? 4 : 6;
  const step = simple ? 2 : 1;
  const run = (r: (i: number) => number, lift: number, c: THREE.Color, top: THREE.Color, from: number) => {
    for (let i = from; i + step < ARCH.length; i += step)
      for (let s = 0; s < n; s++) {
        const p = (k: number, q: number): number[] => {
          const a = (q / n) * Math.PI * 2;
          const [x, y] = ARCH[k]!;
          return [x, y + lift + Math.sin(a) * r(k), Math.cos(a) * r(k)];
        };
        const cs = s < n / 2 ? top : c;
        g.tri(p(i, s), p(i, s + 1), p(i + step, s), cs);
        g.tri(p(i, s + 1), p(i + step, s + 1), p(i + step, s), cs);
      }
  };
  run((i) => 0.02 - i * 0.0018, 0, TBIRCH, TBIRCH, 0);
  run((i) => 0.02 + 0.075 * Math.sin((Math.min(6, i) / 6) * Math.PI) ** 0.7, 0.035, TSHADE, TSNOW, 1);
}

function paw(g: TreeG, a: number, r: number, y: number, len: number, w: number, segs: number): void {
  const ca = Math.cos(a),
    sa = Math.sin(a);
  const rows: [number, number, number, number][] = [
    [-0.4, 0.22, 0.7, 0.45],
    [0.1, 0.18, 1.1, 0.9],
    [0.55, 0.02, 1.15, 1],
    [0.88, -0.24, 0.95, 0.9],
    [1.04, -0.52, 0.55, 0.55],
    [1.06, -0.68, 0.06, 0.06],
  ];
  const at = (k: number, s: number): number[] => {
    const [o, d, wk, hk] = rows[k]!;
    const t = (s / segs) * Math.PI * 2 + Math.PI / segs;
    const side = Math.cos(t) * w * wk;
    const up = Math.sin(t) * w * hk * (Math.sin(t) > 0 ? 0.75 : 0.55);
    const out = r + o * len + Math.sin(t) * w * hk * 0.3 * k * 0.3;
    return [ca * out - sa * side, y + d * len + up, sa * out + ca * side];
  };
  const col = (s: number) => {
    const u = Math.sin((s / segs) * Math.PI * 2 + Math.PI / segs);
    return u > -0.05 ? TSNOW : u > -0.5 ? TSHADE : LEAF_LO;
  };
  for (let k = 0; k < rows.length - 1; k++)
    for (let s = 0; s < segs; s++) {
      const a0 = at(k, s),
        a1 = at(k, s + 1),
        b0 = at(k + 1, s),
        b1 = at(k + 1, s + 1);
      const c0 = col(s),
        c1 = col(s + 1);
      g.tri(a0, b0, a1, c0, c0, c1);
      g.tri(a1, b0, b1, c1, c0, c1);
    }
}
const CORE: Prof = [
  [0.02, 0.17, LEAF_LO],
  [0.1, 0.09, LEAF_LO],
  [0.075, 0.2, LEAF_LO],
  [0.1, 0.4, LEAF_LO],
  [0.14, 0.65, LEAF],
  [0.16, 0.8, TSHADE],
  [0.15, 0.9, TSNOW],
  [0.08, 0.985, TSNOW],
  [0.001, 1, TSNOW],
];
function loadedSpruce(g: TreeG, paws: number, segs: number, coreSegs: number): void {
  revolve(g, CORE, coreSegs, 0.4);
  for (let i = 0; i < paws; i++) {
    const t = ((i + 0.5) / paws) ** 0.8;
    const jig = Math.abs(Math.sin(i * 91.7)) % 1;
    const y = 0.17 + t * 0.73;
    const big = 0.45 + 0.75 * Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.62);
    paw(g, i * 2.4 + jig * 0.7, 0.06 + 0.05 * t, y, (0.11 + 0.06 * jig) * big, (0.07 + 0.045 * jig) * big * (paws > 14 ? 1 : 1.35), segs);
  }
}

function trim(p: Prof): Prof {
  return p.filter((_, i) => i === 0 || i === p.length - 1 || i % 2 === 1);
}
export function toonTree(g: TreeG, type: number, simple: boolean): void {
  const segs = simple ? 5 : 9;
  if (type === 0) {
    stem(g, 0.035, 0.03, 0.18, 4, TRUNK);
    if (simple) revolve(g, trim(SPRUCE), segs, 0.4);
    else loadedSpruce(g, 10, 5, 6);
  } else if (type === 1) {
    revolve(g, simple ? trim(HOOD) : HOOD, segs, 1, 0, 0, 0.2);
    if (!simple) for (let i = 0; i < 5; i++) paw(g, i * 2.4, 0.14, 0.34 + i * 0.1, 0.13 + 0.02 * i, 0.13, 5);
  } else if (type === 2) {
    stem(g, 0.035, 0.022, 0.66, simple ? 4 : 6, PINE);
    revolve(g, pillow(0.25, 0.56, 0.13), segs, 0.4, 0.1, 0.02, 0.2);
    revolve(g, pillow(0.29, 0.72, 0.13), segs, 2, -0.05, -0.03, 0.2);
    revolve(g, pillow(0.18, 0.88, 0.12), segs, 1.2, 0.05, 0, 0.2);
  } else arch(g, simple);
}

export function toonTreeSprite(x: CanvasRenderingContext2D, W: number, H: number): void {
  const css = (c: THREE.Color) => "#" + c.getHexString();
  const draw = (cx: number, prof: Prof, ox = 0) => {
    const bend = (y: number) => cx + (0.16 * y * y - 0.05 + ox) * W * 1.4;
    for (let k = 0; k < prof.length - 1; k++) {
      const [r0, y0] = prof[k]!,
        [r1, y1, c] = prof[k + 1]!;
      x.fillStyle = css(c);
      x.beginPath();
      x.moveTo(bend(y0) - r0 * W * 1.4, H - y0 * H);
      x.lineTo(bend(y1) - r1 * W * 1.4, H - y1 * H - 1);
      x.lineTo(bend(y1) + r1 * W * 1.4, H - y1 * H - 1);
      x.lineTo(bend(y0) + r0 * W * 1.4, H - y0 * H);
      x.fill();
    }
  };
  for (let t = 0; t < 4; t++) {
    const cx = W * t + W / 2;
    if (t === 0) {
      x.fillStyle = css(TRUNK);
      x.fillRect(cx - 9, H * 0.82, 12, H);
      draw(cx, SPRUCE);
    } else if (t === 1) draw(cx, HOOD);
    else if (t === 2) {
      x.fillStyle = css(PINE);
      x.fillRect(cx - 7, H * 0.36, 9, H);
      draw(cx, pillow(0.25, 0.56, 0.13), 0.06);
      draw(cx, pillow(0.27, 0.72, 0.13), -0.05);
      draw(cx, pillow(0.17, 0.88, 0.12));
    } else {
      x.strokeStyle = css(TSNOW);
      for (const [w, c, up] of [
        [6, TBIRCH, 0],
        [18, TSNOW, 9],
      ] as const) {
        x.strokeStyle = css(c);
        x.lineWidth = w;
        x.beginPath();
        ARCH.slice(up ? 2 : 0, up ? 7 : 8).forEach(([ax, ay], i) => x[i ? "lineTo" : "moveTo"](cx + (ax - 0.34) * W * 1.2, H - ay * H * 0.95 - up));
        x.stroke();
      }
    }
  }
}

export function toonSpruceParts(h: number): { geo: THREE.BufferGeometry; color: THREE.Color; vertexColors: boolean }[] {
  const pos: number[] = [],
    col: number[] = [];
  const g: TreeG = {
    tri(a, b, c, ca, cb = ca, cc = ca) {
      pos.push(...a, ...b, ...c);
      col.push(ca.r, ca.g, ca.b, cb.r, cb.g, cb.b, cc.r, cc.g, cc.b);
    },
  };
  stem(g, 0.035, 0.03, 0.18, 8, TRUNK);
  loadedSpruce(g, 44, 12, 14);
  for (let i = 0; i < pos.length; i += 3) {
    const [bx, by, bz] = bowed(pos[i + 1]!);
    pos[i]! += bx;
    pos[i + 1]! += by;
    pos[i + 2]! += bz;
  }
  let geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo = mergeVertices(geo, 1e-4);
  geo.computeVertexNormals();
  return [{ geo: geo.scale(h, h, h), color: new THREE.Color(1, 1, 1), vertexColors: true }];
}
