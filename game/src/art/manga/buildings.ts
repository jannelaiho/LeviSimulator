import type { Pt } from "../../types";
import type { Builder } from "../../world/roofs";
import type { ArtBend } from "../hooks";

interface Sag {
  cx: number;
  cz: number;
  ground: number;
  top: number;
  ax: number;
  az: number;
  long: number;
  short: number;
  depth: number;
}

function sagOf(pts: Pt[], ground: number, top: number): Sag {
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  let ax = 1,
    az = 0,
    best = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!,
      b = pts[(i + 1) % pts.length]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l > best) [best, ax, az] = [l, (b[0] - a[0]) / l, (b[1] - a[1]) / l];
  }
  let long = 1,
    short = 1;
  for (const [x, z] of pts) {
    long = Math.max(long, Math.abs((x - cx) * ax + (z - cz) * az));
    short = Math.max(short, Math.abs((z - cz) * ax - (x - cx) * az));
  }
  return { cx, cz, ground, top, ax, az, long, short, depth: Math.min(2.6, 0.5 + long * 0.13) };
}

/** Lets the middle of a building give way: the ridge hangs between its gables and the walls belly out under the load. */
function sagPoint(s: Sag, pos: number[], i: number): void {
  const up = pos[i + 1]! - s.ground;
  if (up <= 0.05) return;
  const dx = pos[i]! - s.cx,
    dz = pos[i + 2]! - s.cz;
  const u = Math.min(1, Math.abs(dx * s.ax + dz * s.az) / s.long),
    v = (dz * s.ax - dx * s.az) / s.short;
  const mid = 1 - u * u;
  const wall = Math.max(1, s.top - s.ground);
  const h = Math.min(1.6, up / wall);
  const belly = 0.5 * mid * Math.sin(Math.min(1, h) * Math.PI) * Math.max(-1, Math.min(1, v));
  pos[i] = pos[i]! - s.az * belly;
  pos[i + 2] = pos[i + 2]! + s.ax * belly;
  pos[i + 1] = pos[i + 1]! - s.depth * mid * h * h * 0.62;
}

const EDGE_M = 4.5;

/** Splits long triangles so a bend has vertices to move. The longest edge always splits first, so neighbours still meet. */
function subdivide(b: Builder, from: number): void {
  const pos = b.pos.splice(from * 3),
    col = b.col.splice(from * 3),
    uv = b.uv.splice(from * 2),
    gnd = b.gnd.splice(from);
  type V = number[];
  const v = (i: number): V => [
    pos[i * 3]!,
    pos[i * 3 + 1]!,
    pos[i * 3 + 2]!,
    col[i * 3]!,
    col[i * 3 + 1]!,
    col[i * 3 + 2]!,
    uv[i * 2]!,
    uv[i * 2 + 1]!,
    gnd[i]!,
  ];
  const put = (p: V) => {
    b.pos.push(p[0]!, p[1]!, p[2]!);
    b.col.push(p[3]!, p[4]!, p[5]!);
    b.uv.push(p[6]!, p[7]!);
    b.gnd.push(p[8]!);
  };
  const len = (p: V, q: V) => Math.hypot(p[0]! - q[0]!, p[2]! - q[2]!);
  const cut = (p: V, q: V, r: V, d: number): void => {
    const e = [len(p, q), len(q, r), len(r, p)];
    const m = Math.max(...e);
    if (m < EDGE_M || d > 7) {
      put(p);
      put(q);
      put(r);
      return;
    }
    if (e[1] === m) return cut(q, r, p, d);
    if (e[2] === m && e[0] !== m) return cut(r, p, q, d);
    const h = p.map((x, i) => (x + q[i]!) / 2);
    cut(p, h, r, d + 1);
    cut(h, q, r, d + 1);
  };
  for (let i = 0; i < gnd.length; i += 3) cut(v(i), v(i + 1), v(i + 2), 0);
}

export function sagBuilding(points: Pt[], ground: number, top: number): ArtBend {
  const s = sagOf(points, ground, top);
  return { x: s.cx, z: s.cz, split: subdivide, move: (pos, i) => sagPoint(s, pos, i) };
}
