import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Pt } from "../types";

const FLARE = 0.2;
const PITCH_UP = 1.5;

export interface Wonk {
  cx: number;
  cz: number;
  ground: number;
  top: number;
  ext: number;
  sx: number;
  sz: number;
}

export function wonkOf(pts: Pt[], ground: number, top: number): Wonk {
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const ext = Math.max(2, ...pts.map((p) => Math.hypot(p[0] - cx, p[1] - cz)));
  const h = Math.abs(Math.sin(cx * 12.9898 + cz * 78.233) * 43758.5453) % 1;
  const a = h * Math.PI * 2;
  return { cx, cz, ground, top, ext, sx: Math.cos(a) * 0.065, sz: Math.sin(a) * 0.065 };
}

export function wonkPoint(w: Wonk, pos: number[] | Float32Array, i: number): void {
  const y = pos[i + 1]!;
  const h = Math.max(0, y - w.ground);
  if (h <= 0) return;
  const dx = pos[i]! - w.cx,
    dz = pos[i + 2]! - w.cz;
  const grow = 1 + Math.min(1.8, h * FLARE) / w.ext;
  pos[i] = w.cx + dx * grow + w.sx * h;
  pos[i + 2] = w.cz + dz * grow + w.sz * h;
  if (y > w.top) pos[i + 1] = w.top + (y - w.top) * PITCH_UP;
}

const _c = new THREE.Color();
const _h = { h: 0, s: 0, l: 0 };
export function toonPaint(c: THREE.Color, sat = 1.7, lift = 0.1): THREE.Color {
  c.getHSL(_h, THREE.SRGBColorSpace);
  const grey = _h.s < 0.09;
  return c.setHSL(_h.h, grey ? _h.s : Math.min(0.82, _h.s * sat + 0.12), Math.min(0.86, _h.l * (1 - lift) + lift * 1.25), THREE.SRGBColorSpace);
}
const PLUCKY = [0.01, 0.07, 0.12, 0.47, 0.57, 0.62, 0.76, 0.93];
export function toonPaintRange(col: number[], from: number, w: Wonk): void {
  const hue = PLUCKY[Math.floor(Math.abs(Math.sin(w.cx * 3.7 + w.cz * 9.1) * 999)) % PLUCKY.length]!;
  for (let i = from; i < col.length; i += 3) {
    _c.setRGB(col[i]!, col[i + 1]!, col[i + 2]!).getHSL(_h, THREE.SRGBColorSpace);
    if (_h.s < 0.16 && _h.l < 0.72) _c.setHSL(hue, 0.52, 0.34 + _h.l * 0.4, THREE.SRGBColorSpace);
    else toonPaint(_c);
    col[i] = _c.r;
    col[i + 1] = _c.g;
    col[i + 2] = _c.b;
  }
}

interface TreeG {
  tri(a: number[], b: number[], c: number[], ca: THREE.Color, cb?: THREE.Color, cc?: THREE.Color): void;
  tube(r0: number, r1: number, y0: number, y1: number, segs: number, c0: THREE.Color): void;
}
const LEAF = new THREE.Color("#1f8f5a");
const LEAF_LO = new THREE.Color("#0f5a52");
const LEAF2 = new THREE.Color("#3aa648");
const TSNOW = new THREE.Color("#f7fbff");
const TSHADE = new THREE.Color("#c3d4ff");
const TRUNK = new THREE.Color("#8a4b2a");
const TBIRCH = new THREE.Color("#fff4e2");

function revolve(g: TreeG, prof: [number, number, THREE.Color, number][], segs: number, rot: number, ox = 0, oz = 0): void {
  const at = (k: number, s: number): number[] => {
    const [r, y, , drip] = prof[k]!;
    const a = rot + (s / segs) * Math.PI * 2;
    const w = Math.sin(a * 5 + rot * 3) * 0.6 + Math.sin(a * 3 - rot) * 0.4;
    return [ox + Math.cos(a) * r, y + drip * w, oz + Math.sin(a) * r];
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

function bell(g: TreeG, R: number, y: number, h: number, segs: number, rot: number, leaf: THREE.Color, simple: boolean): void {
  if (simple) {
    revolve(
      g,
      [
        [0.02, y + h * 0.15, LEAF_LO, 0],
        [R, y + h * 0.05, leaf, 0],
        [R * 0.82, y + h * 0.36, leaf, 0],
        [R * 0.84, y + h * 0.37, TSNOW, 0],
        [0.001, y + h * 1.06, TSNOW, 0],
      ],
      segs,
      rot,
    );
    return;
  }
  const d = 0.018;
  revolve(
    g,
    [
      [0.02, y + h * 0.22, LEAF_LO, 0],
      [R * 0.86, y - h * 0.02, LEAF_LO, 0],
      [R, y + h * 0.06, leaf, 0],
      [R * 0.95, y + h * 0.2, leaf, 0],
      [R * 0.8, y + h * 0.36, leaf, d],
      [R * 0.86, y + h * 0.37, TSHADE, d],
      [R * 0.8, y + h * 0.5, TSNOW, d * 0.6],
      [R * 0.52, y + h * 0.76, TSNOW, 0],
      [R * 0.24, y + h * 0.98, TSNOW, 0],
      [0.001, y + h * 1.06, TSNOW, 0],
    ],
    segs,
    rot,
  );
}
function puff(g: TreeG, x: number, y: number, z: number, r: number, leaf: THREE.Color, segs: number): void {
  revolve(
    g,
    [
      [0.001, y - r * 0.9, LEAF_LO, 0],
      [r * 0.75, y - r * 0.6, LEAF_LO, 0],
      [r, y, leaf, 0],
      [r * 0.92, y + r * 0.28, leaf, r * 0.12],
      [r * 0.97, y + r * 0.32, TSHADE, r * 0.12],
      [r * 0.75, y + r * 0.72, TSNOW, 0],
      [0.001, y + r, TSNOW, 0],
    ],
    segs,
    r * 40,
    x,
    z,
  );
}

export function toonTree(g: TreeG, type: number, simple: boolean): void {
  const segs = simple ? 5 : 10;
  if (type === 0) {
    g.tube(0.05, 0.045, 0, 0.16, simple ? 4 : 8, TRUNK);
    bell(g, 0.3, 0.13, 0.4, segs, 0.4, LEAF, simple);
    bell(g, 0.235, 0.39, 0.34, segs, 1.7, LEAF, simple);
    bell(g, 0.16, 0.62, 0.36, segs, 2.9, LEAF2, simple);
  } else if (type === 1) {
    const prof: [number, number, THREE.Color, number][] = [[0.27, 0, TSHADE, 0]];
    for (let k = 1; k <= 9; k += simple ? 3 : 1) {
      const y = k / 10;
      prof.push([0.29 * (1 - y ** 1.7 * 0.75) * (k % 3 === 0 ? 0.84 : 1.04), y * 0.96, k % 3 === 0 ? TSHADE : TSNOW, 0.02]);
    }
    prof.push([0.001, 1, TSNOW, 0]);
    revolve(g, prof, segs, 1);
  } else {
    const birch = type === 3;
    g.tube(0.04, 0.028, 0, 0.62, simple ? 4 : 8, birch ? TBIRCH : TRUNK);
    puff(g, 0.1, 0.54, 0.04, 0.15, birch ? TSHADE : LEAF2, segs);
    puff(g, -0.12, 0.64, -0.04, 0.17, birch ? TSHADE : LEAF, segs);
    puff(g, 0.02, 0.82, 0.02, 0.18, birch ? TSHADE : LEAF2, segs);
  }
}

export function toonTreeSprite(x: CanvasRenderingContext2D, W: number, H: number): void {
  const css = (c: THREE.Color) => "#" + c.getHexString();
  const bellAt = (cx: number, R: number, y: number, h: number, c: THREE.Color) => {
    const Y = (v: number) => H - v * H;
    const r = R * W * 1.55;
    x.fillStyle = css(c);
    x.beginPath();
    x.moveTo(cx - r, Y(y + h * 0.06));
    x.quadraticCurveTo(cx - r * 0.7, Y(y + h * 0.5), cx, Y(y + h));
    x.quadraticCurveTo(cx + r * 0.7, Y(y + h * 0.5), cx + r, Y(y + h * 0.06));
    x.quadraticCurveTo(cx, Y(y - h * 0.12), cx - r, Y(y + h * 0.06));
    x.fill();
    x.fillStyle = css(TSNOW);
    x.beginPath();
    x.moveTo(cx - r * 0.84, Y(y + h * 0.36));
    x.quadraticCurveTo(cx - r * 0.5, Y(y + h * 0.8), cx, Y(y + h * 1.06));
    x.quadraticCurveTo(cx + r * 0.5, Y(y + h * 0.8), cx + r * 0.84, Y(y + h * 0.36));
    x.quadraticCurveTo(cx + r * 0.42, Y(y + h * 0.25), cx, Y(y + h * 0.42));
    x.quadraticCurveTo(cx - r * 0.42, Y(y + h * 0.25), cx - r * 0.84, Y(y + h * 0.36));
    x.fill();
  };
  const ballAt = (cx: number, y: number, r: number, c: THREE.Color) => {
    x.fillStyle = css(c);
    x.beginPath();
    x.arc(cx, H - y * H, r, 0, Math.PI * 2);
    x.fill();
    x.fillStyle = css(TSNOW);
    x.beginPath();
    x.arc(cx, H - y * H, r, Math.PI * 1.05, Math.PI * 1.95);
    x.fill();
  };
  for (let t = 0; t < 4; t++) {
    const cx = W * t + W / 2;
    x.fillStyle = css(t === 3 ? TBIRCH : TRUNK);
    if (t !== 1) x.fillRect(cx - 7, H * (t === 0 ? 0.84 : 0.4), 14, H);
    if (t === 0) {
      bellAt(cx, 0.3, 0.13, 0.4, LEAF);
      bellAt(cx, 0.235, 0.39, 0.34, LEAF);
      bellAt(cx, 0.16, 0.62, 0.36, LEAF2);
    } else if (t === 1) {
      for (let k = 0; k < 6; k++) ballAt(cx, 0.12 + k * 0.145, W * (0.42 - k * 0.045), k % 2 ? TSNOW : TSHADE);
    } else {
      ballAt(cx + 20, 0.54, 26, t === 3 ? TSHADE : LEAF2);
      ballAt(cx - 22, 0.64, 30, t === 3 ? TSHADE : LEAF);
      ballAt(cx + 4, 0.82, 32, t === 3 ? TSHADE : LEAF2);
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
    tube(r0, r1, y0, y1, segs, c) {
      revolve(
        this,
        [
          [r0, y0, c, 0],
          [r1, y1, c, 0],
        ],
        segs,
        0,
      );
    },
  };
  g.tube(0.05, 0.045, 0, 0.16, 10, TRUNK);
  bell(g, 0.3, 0.13, 0.4, 24, 0.4, LEAF, false);
  bell(g, 0.235, 0.39, 0.34, 24, 1.7, LEAF, false);
  bell(g, 0.16, 0.62, 0.36, 24, 2.9, LEAF2, false);
  let geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo = mergeVertices(geo, 1e-4);
  geo.computeVertexNormals();
  return [{ geo: geo.scale(h, h, h), color: new THREE.Color(1, 1, 1), vertexColors: true }];
}
