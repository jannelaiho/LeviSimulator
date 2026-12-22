import * as THREE from "three";
import type { TreePen } from "../trees";
import { rng } from "../util";

const col = (hex: string) => new THREE.Color(hex);
const mix = (a: THREE.Color, b: THREE.Color, t: number) => a.clone().lerp(b, t);
const CEDAR = col("#1f3229");
const CEDAR_LIGHT = col("#31493a");
const CEDAR_BARK = col("#5a3a2c");
const PINE = col("#2b4433");
const PINE_BARK = col("#8a4a34");
const SNOW = col("#f1f5fb");
const SNOW_SHADE = col("#cbd7e6");

/** Sugi: a bare straight stem, then a narrow spire of drooping sprays, each carrying its own snow. */
function cedar(g: TreePen, simple: boolean): void {
  if (!simple) g.tube(0.02, 0.014, 0, 0.3, 5, CEDAR_BARK);
  const r = rng(12);
  const tiers = simple ? 4 : 11;
  for (let i = 0; i < tiers; i++) {
    const f = i / tiers;
    const radius = (0.17 * Math.pow(1 - f, 0.75) + 0.02) * (0.85 + r() * 0.3);
    const y = 0.13 + f * 0.78;
    const h = simple ? 0.3 : 0.17;
    const green = mix(CEDAR, CEDAR_LIGHT, r());
    g.tier(radius, y, h, simple ? 5 : 8, green, green, mix(green, SNOW, 0.5), simple, 0.62, i * 1.7, 0.4);
    if (simple) continue;
    const pads = 3;
    for (let p = 0; p < pads; p++) {
      const a = i * 2.1 + (p / pads) * Math.PI * 2 + r();
      const d = radius * 0.55;
      g.tier(radius * 0.42, y + h * 0.3, h * 0.42, 5, SNOW_SHADE, SNOW, SNOW, false, 0.8, a, 0.2, Math.cos(a) * d, Math.sin(a) * d);
    }
  }
}

/** Juhyo, the "snow monsters" of Zao: firs swallowed by rime until only a hunched figure is left. */
function snowMonster(g: TreePen, simple: boolean): void {
  const r = rng(77);
  const rings = simple ? 6 : 13;
  const segs = simple ? 6 : 11;
  const lumps = Array.from({ length: 9 }, () => ({ a: r() * 6.28, y: r(), s: 0.05 + r() * 0.09 }));
  const at = (k: number, s: number): { p: number[]; c: THREE.Color } => {
    const y = k / rings;
    const a = (s / segs) * Math.PI * 2;
    const body = 0.3 * Math.pow(1 - y, 0.42) * (0.86 + 0.2 * Math.sin(y * 9.5 + 0.6));
    let bump = 0;
    for (const l of lumps) {
      const da = Math.atan2(Math.sin(a - l.a), Math.cos(a - l.a));
      bump += l.s * Math.exp(-(da * da) / 0.35 - ((y - l.y) * (y - l.y)) / 0.008);
    }
    const lean = y * y * 0.24;
    const rad = body + bump;
    const c = mix(SNOW_SHADE, SNOW, THREE.MathUtils.clamp(0.35 + bump * 11 + y * 0.35, 0, 1));
    return { p: [lean + Math.cos(a) * rad, y * (1 - lean * 0.35) - bump * 0.35, Math.sin(a) * rad], c };
  };
  for (let k = 0; k < rings; k++)
    for (let s = 0; s < segs; s++) {
      const a = at(k, s),
        b = at(k, (s + 1) % segs),
        c = at(k + 1, s),
        d = at(k + 1, (s + 1) % segs);
      g.tri(a.p, c.p, b.p, a.c, c.c, b.c);
      g.tri(b.p, c.p, d.p, b.c, c.c, d.c);
    }
}

/** Red pine: a crooked rust-red stem holding flat cloud pads, the way gardeners and wind both leave them. */
function redPine(g: TreePen, simple: boolean): void {
  const stem = [
    [0, 0, 0],
    [0.035, 0.24, 0.01],
    [-0.02, 0.48, 0.03],
    [0.05, 0.7, 0],
    [0.02, 0.88, -0.02],
  ];
  for (let i = 0; i < stem.length - 1; i++) g.rod(stem[i], stem[i + 1], 0.022 - i * 0.004, 0.018 - i * 0.004, PINE_BARK, PINE_BARK, simple ? 3 : 5);
  const pads = [
    [0.13, 0.46, 0.05, 0.13],
    [-0.14, 0.56, -0.03, 0.14],
    [0.05, 0.64, -0.12, 0.12],
    [0.15, 0.73, 0.03, 0.13],
    [-0.09, 0.79, 0.07, 0.12],
    [0.02, 0.89, -0.02, 0.15],
  ];
  pads.forEach(([x, y, z, r], i) => {
    if (!simple) g.rod(stem[Math.min(3, 1 + (i >> 1))], [x, y, z], 0.008, 0.005, PINE_BARK);
    const segs = simple ? 5 : 8;
    g.tier(r, y, 0.07, segs, PINE, mix(PINE, SNOW, 0.25), PINE, simple, 0.8, i, 0.25, x, z);
    g.tier(r * 0.82, y + 0.03, 0.075, segs, SNOW_SHADE, SNOW, SNOW, simple, 0.75, i * 2, 0.15, x, z);
  });
}

export function japanTree(g: TreePen, type: number, simple: boolean): boolean {
  if (type === 0) cedar(g, simple);
  else if (type === 1) snowMonster(g, simple);
  else if (type === 2) redPine(g, simple);
  else return false;
  return true;
}

/** Repaints the first three of the four 128 x 256 distance cards. */
export function paintJapanCards(x: CanvasRenderingContext2D, W: number, H: number): void {
  const r = rng(31);
  x.clearRect(0, 0, W * 3, H);
  const blob = (cx: number, cy: number, rx: number, ry: number, fill: string) => {
    x.fillStyle = fill;
    x.beginPath();
    x.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    x.fill();
  };
  x.fillStyle = "#5a3a2c";
  x.fillRect(W / 2 - 3, H - 60, 6, 60);
  for (let i = 0; i < 11; i++) {
    const f = i / 11;
    const w = W * 0.2 * Math.pow(1 - f, 0.75) + 4;
    const y = H - 36 - f * 200;
    x.fillStyle = i % 2 ? "#1f3229" : "#31493a";
    x.beginPath();
    x.moveTo(W / 2, y - 40);
    x.lineTo(W / 2 - w, y + 5 + r() * 5);
    x.lineTo(W / 2, y - 2);
    x.lineTo(W / 2 + w, y + 5 + r() * 5);
    x.fill();
    blob(W / 2 + (r() - 0.5) * w, y - 12, w * 0.42, 6, "#dfe7f1");
  }
  for (let i = 0; i < 12; i++) {
    const f = i / 11;
    const w = W * 0.36 * Math.pow(1.04 - f, 0.45);
    blob(W * 1.5 + f * f * 26 - 6 + (r() - 0.5) * 9, H - 14 - f * 214, w * (0.8 + r() * 0.3), 20, i % 3 ? "#eaf0f8" : "#cbd7e6");
  }
  x.strokeStyle = "#8a4a34";
  x.lineWidth = 6;
  x.beginPath();
  x.moveTo(W * 2.5, H);
  x.quadraticCurveTo(W * 2.5 + 16, H * 0.6, W * 2.5 - 4, H * 0.14);
  x.stroke();
  for (const [dx, y] of [
    [22, 0.52],
    [-24, 0.43],
    [24, 0.27],
    [-14, 0.21],
    [2, 0.11],
  ]) {
    blob(W * 2.5 + dx, y * H, 27, 9, "#2b4433");
    blob(W * 2.5 + dx, y * H - 6, 23, 7, "#e6edf6");
  }
}
