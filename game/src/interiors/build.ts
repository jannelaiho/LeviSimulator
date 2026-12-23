import * as THREE from "three";
import { artValue } from "../art/hooks";
import { GeoBag, LedWall, menuTexture, signTexture, SkiTv, viewTexture } from "./geo";
import { Rand, type InteriorLayout, type Prop, type Room } from "./layout";
import { ROOM_LIGHTS } from "./layoutTypes";
import { styleMenu, ITEMS } from "../sim/items";
import { STYLE_COPY } from "../sim/venueStyle";
import { BOARD_R, dartboardTexture } from "./dartboard";
import { CLUB_COPY, type ClubConcept } from "../sim/clubs";
import { CLUB_PROPS } from "./clubProps";
import { TUIKKU_PROPS } from "./tuikku";
import { MEET_PROPS } from "./meetroom";
import { AIRPORT_PROPS } from "../airport/props";
import { HUT_PROPS } from "../hut/props";
import { KEEPSAKES } from "./keepsakes";
import { fireplace } from "./fireplace";
import { drawHide, hideAt } from "./hides";
import { stockShelf } from "./goods";
import { BOARD_MODELS, BOOT_SHELLS, leanBoard, leanSkis, SKI_MODELS, skiBoot } from "./rentalGear";
import { standingCase } from "../airport/suitcase";
import { BENCH_KNOTS } from "./knots";
import { isFind } from "../fishnet/finds";
import { drawShelf } from "../fishnet/models";

type Rect = Pick<Room, "x0" | "x1" | "z0" | "z1">;
const WALL_T = 0.12;
const LINING_T = 0.02;
const POST_W = 0.08;
import { mats, plane, shade, wpos, type Ctx } from "./buildKit";
import { PANEL, LOG_COURSE, type Finish } from "./surfaces";
import type { BuiltInterior, SwingDoor } from "./buildTypes";
export type { AnimCtx, Animator, BuiltInterior, SwingDoor } from "./buildTypes";
export { mats, plane, shade, wpos };
export type { Ctx };
const RAG: Finish = { surface: "weave" };
const WOOL: Finish = { surface: "wool" };
const TILE_SHEEN = 0.5;
const BOARD_SHEEN = 0.3;
const CLUB_SHEEN = 0.6;
/** metres; a narrower piece of wall beside a door is plain */
const PANEL_MIN = 0.25;

/** Panelling goes up in strips one texture repeat wide, so the same knots do not line up along a wall. */
function strips(from: number, to: number, put: (mid: number, width: number) => void): void {
  const n = Math.max(1, Math.round((to - from) / PANEL));
  const w = (to - from) / n;
  for (let i = 0; i < n; i++) put(from + (i + 0.5) * w, w);
}

/** A side room against a bigger one shares its wall, and only lines its own side of it. */
function linesWallOf(lay: InteriorLayout, rm: Room, axis: "x" | "z", at: number): boolean {
  return lay.rooms.some((o) => {
    if (o === rm || o.outdoor || o.h < rm.h) return false;
    return axis === "x"
      ? (Math.abs(o.z0 - at) < 0.01 || Math.abs(o.z1 - at) < 0.01) && o.x0 <= rm.x0 + 0.01 && o.x1 >= rm.x1 - 0.01
      : (Math.abs(o.x0 - at) < 0.01 || Math.abs(o.x1 - at) < 0.01) && o.z0 <= rm.z0 + 0.01 && o.z1 >= rm.z1 - 0.01;
  });
}

function footprint(lay: InteriorLayout, rm: Room): Rect {
  const reach = (axis: "x" | "z", at: number, out: number) => at + out * (linesWallOf(lay, rm, axis, at) ? -WALL_T : WALL_T);
  return { x0: reach("z", rm.x0, -1), x1: reach("z", rm.x1, 1), z0: reach("x", rm.z0, -1), z1: reach("x", rm.z1, 1) };
}

/** A yard's snow lies at floor height, so under a house it would flicker through the gaps between the boards. */
function groundAround(area: Rect, houses: Rect[], put: (r: Rect) => void): void {
  const cuts = (from: number, to: number, at: number[]) =>
    [from, ...at.filter((v) => v > from && v < to), to].sort((p, q) => p - q).filter((v, i, all) => !i || v - all[i - 1] > 1e-6);
  const xs = cuts(
    area.x0,
    area.x1,
    houses.flatMap((h) => [h.x0, h.x1]),
  );
  const zs = cuts(
    area.z0,
    area.z1,
    houses.flatMap((h) => [h.z0, h.z1]),
  );
  for (let i = 1; i < xs.length; i++)
    for (let j = 1; j < zs.length; j++) {
      const r = { x0: xs[i - 1], x1: xs[i], z0: zs[j - 1], z1: zs[j] };
      const x = (r.x0 + r.x1) / 2;
      const z = (r.z0 + r.z1) / 2;
      if (!houses.some((h) => x > h.x0 && x < h.x1 && z > h.z0 && z < h.z1)) put(r);
    }
}

function shell(c: Ctx, rm: Room): void {
  const b = c.b;
  const { x0, z0, x1, z1, h, built } = rm;
  const logs = built.wall === "logs";
  const w = x1 - x0;
  const d = z1 - z0;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  if (rm.outdoor) {
    const indoors = c.lay.rooms.filter((r) => !r.outdoor);
    groundAround(
      { x0: x0 - 15, x1: x1 + 15, z0: z0 - 15, z1: z1 + 15 },
      indoors.map((r) => footprint(c.lay, r)),
      (r) => b.as({ surface: "none" }, () => b.box((r.x0 + r.x1) / 2, -0.3, (r.z0 + r.z1) / 2, r.x1 - r.x0, 0.3, r.z1 - r.z0, rm.floor)),
    );
    for (let i = 0; i < 26; i++) {
      const x = x0 - 8 + c.r.next() * (w + 16),
        z = z0 - 8 + c.r.next() * (d + 16),
        r = 0.6 + c.r.next() * 1.4;
      if (indoors.some((o) => x > o.x0 - r && x < o.x1 + r && z > o.z0 - r && z < o.z1 + r)) continue;
      b.sphere(x, -0.05, z, r, "#f4f8ff", 7, "solid", 0.25);
    }
    return;
  }
  const { x0: ox0, x1: ox1, z0: oz0, z1: oz1 } = footprint(c.lay, rm);
  const slab = (y: number, thick: number, color: string) => b.box((ox0 + ox1) / 2, y, (oz0 + oz1) / 2, ox1 - ox0, thick, oz1 - oz0, color);
  slab(-0.12, 0.12, shade(rm.floor, 0.8));
  if (built.floor === "tiles" || built.floor === "slabs") {
    const t = built.floor === "slabs" ? 1.0 : 0.5;
    for (let x = x0; x < x1 - 1e-3; x += t)
      for (let z = z0; z < z1 - 1e-3; z += t) {
        const odd = (Math.round((x - x0) / t) + Math.round((z - z0) / t)) & 1;
        b.as({ surface: "none", sheen: TILE_SHEEN }, () =>
          b.box(
            x + Math.min(t, x1 - x) / 2,
            -0.01,
            z + Math.min(t, z1 - z) / 2,
            Math.min(t, x1 - x) - 0.015,
            0.012,
            Math.min(t, z1 - z) - 0.015,
            odd ? shade(rm.floor, 0.9) : rm.floor,
          ),
        );
      }
  } else if (built.floor !== "smooth") {
    const pw = 0.22;
    const planks: Finish = built.floor === "carpet" ? WOOL : { surface: built.floor === "boards" ? "wood" : "plaster", grain: 2, sheen: BOARD_SHEEN };
    let i = 0;
    for (let x = x0; x < x1 - 1e-3; x += pw, i++) {
      const k = 0.88 + (((i * 7919) % 13) / 13) * 0.24;
      b.as(planks, () => b.box(x + Math.min(pw, x1 - x) / 2, -0.01, cz, Math.min(pw, x1 - x) - 0.012, 0.012, d, shade(rm.floor, k)));
    }
  } else b.as({ surface: "plaster", sheen: CLUB_SHEEN }, () => b.box(cx, -0.01, cz, w, 0.012, d, rm.floor));
  if (built.ceil === "panels")
    b.as({ surface: "wood", grain: 2 }, () => strips(ox0, ox1, (x, sw) => b.box(x, h, (oz0 + oz1) / 2, sw, 0.1, oz1 - oz0, rm.ceil)));
  else b.as({ surface: "plaster" }, () => slab(h, 0.1, rm.ceil));
  const bz0 = Math.max(z0, oz0),
    bz1 = Math.min(z1, oz1);
  if (logs) for (let x = x0 + 1.2; x < x1 - 0.5; x += 1.8) b.box(x, h - 0.22, (bz0 + bz1) / 2, 0.2, 0.22, bz1 - bz0, shade(rm.ceil, 0.75));

  const edges: { axis: "x" | "z"; at: number; a: number; bnd: number; out: number }[] = [
    { axis: "x", at: z0, a: ox0, bnd: ox1, out: -1 },
    { axis: "x", at: z1, a: ox0, bnd: ox1, out: 1 },
    { axis: "z", at: x0, a: Math.max(z0, oz0), bnd: Math.min(z1, oz1), out: -1 },
    { axis: "z", at: x1, a: Math.max(z0, oz0), bnd: Math.min(z1, oz1), out: 1 },
  ];
  for (const e of edges) {
    const lining = linesWallOf(c.lay, rm, e.axis, e.at);
    const thick = lining ? LINING_T : WALL_T;
    const mid = lining ? e.at - e.out * (WALL_T + LINING_T / 2) : e.at + (e.out * WALL_T) / 2;
    const ops = c.lay.openings
      .filter(
        (o) =>
          o.axis === e.axis &&
          Math.abs((e.axis === "x" ? o.z : o.x) - e.at) < 0.05 &&
          (e.axis === "x" ? o.x : o.z) > e.a &&
          (e.axis === "x" ? o.x : o.z) < e.bnd,
      )
      .sort((p, q) => (e.axis === "x" ? p.x - q.x : p.z - q.z));
    const seg = (s0: number, s1: number, y0: number, y1: number, decor: boolean) => {
      if (s1 - s0 < 1e-3 || y1 - y0 < 1e-3) return;
      const m = (s0 + s1) / 2;
      const L = s1 - s0;
      const wall = (at: number, len: number) =>
        e.axis === "x" ? b.box(at, y0, mid, len, y1 - y0, thick, rm.wall) : b.box(mid, y0, at, thick, y1 - y0, len, rm.wall);
      if (logs) b.as({ surface: "log", grain: e.axis === "x" ? 0 : 2 }, () => wall(m, L));
      else if (built.wall === "panels" && L >= PANEL_MIN) b.as({ surface: "wood", grain: 1 }, () => strips(s0, s1, wall));
      else b.as({ surface: "plaster", grain: e.axis === "x" ? 0 : 2 }, () => wall(m, L));
      if (!decor) return;
      const inner = (lining ? mid - (e.out * LINING_T) / 2 : e.at) - e.out * 0.012;
      if (logs) {
        const groove = shade(rm.wall, 0.62);
        for (let y = Math.ceil(y0 / LOG_COURSE) * LOG_COURSE; y < y1 - 0.05; y += LOG_COURSE) {
          if (e.axis === "x") b.box(m, y, inner, L, 0.03, 0.02, groove);
          else b.box(inner, y, m, 0.02, 0.03, L, groove);
        }
      } else if (y0 < 0.01) {
        const wc = shade(rm.wall, 0.82);
        if (e.axis === "x") b.box(m, 0.9, inner, L, 0.05, 0.03, wc);
        else b.box(inner, 0.9, m, 0.03, 0.05, L, wc);
      }
      if (y0 < 0.01) {
        const sk = shade(rm.floor, 0.6);
        if (e.axis === "x") b.box(m, 0, inner, L, 0.1, 0.03, sk);
        else b.box(inner, 0, m, 0.03, 0.1, L, sk);
      }
    };
    let cur = e.a;
    for (const o of ops) {
      const oc = e.axis === "x" ? o.x : o.z;
      const g0 = oc - o.w / 2;
      const g1 = oc + o.w / 2;
      seg(cur, g0, 0, h, true);
      seg(g0, g1, 0, o.y0, true);
      seg(g0, g1, o.y1, h, true);
      cur = g1;
      if (lining) continue;
      const fr = logs ? shade(rm.wall, 0.55) : "#5a4a3a";
      const fd = WALL_T + 0.06;
      const off = e.at + (e.out * WALL_T) / 2;
      const post = (s: number) => (e.axis === "x" ? b.box(s, o.y0, off, POST_W, o.y1 - o.y0, fd, fr) : b.box(off, o.y0, s, fd, o.y1 - o.y0, POST_W, fr));
      post(g0 + POST_W / 2);
      post(g1 - POST_W / 2);
      if (e.axis === "x") b.box(oc, o.y1 - 0.02, off, o.w, 0.1, fd, fr);
      else b.box(off, o.y1 - 0.02, oc, fd, 0.1, o.w, fr);
      if (!o.walk) {
        if (e.axis === "x") b.box(oc, o.y0 - 0.05, off, o.w + 0.1, 0.06, fd + 0.2, fr);
        else b.box(off, o.y0 - 0.05, oc, fd + 0.2, 0.06, o.w + 0.1, fr);
      }
      if (o.walk && o.color && !o.swing && rm === roomOwning(c.lay, o)) {
        if (o.exit) {
          for (const s of [-1, 1]) {
            const lw = o.w / 2 - 0.01 - POST_W;
            const lx = oc + s * (lw / 2 + 0.01);
            if (e.axis === "x") {
              b.box(lx, 0.01, e.at, lw, 2.1, 0.06, o.color);
              b.box(lx, 1.2, e.at - 0.035, lw * 0.6, 0.7, 0.01, "#9ec8f0", "glow");
              b.box(oc + s * 0.1, 1.0, e.at - 0.07, 0.04, 0.3, 0.04, "#c9c9c9");
            } else {
              b.box(e.at, 0.01, lx, 0.06, 2.1, lw, o.color);
              b.box(e.at - e.out * 0.035, 1.2, lx, 0.01, 0.7, lw * 0.6, "#9ec8f0", "glow");
            }
          }
        } else {
          const lw = o.w - 0.08;
          if (e.axis === "x") b.box(g0 + 0.06, 0.01, e.at - e.out * (lw / 2 + 0.05), 0.05, 2.1, lw, o.color);
          else b.box(e.at - e.out * (lw / 2 + 0.05), 0.01, g0 + 0.06, lw, 2.1, 0.05, o.color);
        }
      }
    }
    seg(cur, e.bnd, 0, h, true);
  }
}
function swingDoors(c: Ctx): SwingDoor[] {
  const out: SwingDoor[] = [];
  for (const o of c.lay.openings) {
    if (!o.swing || !o.walk) continue;
    const lw = o.w - 0.1;
    const color = o.color ?? "#8a5a30";
    const b = new GeoBag();
    // local frame: hinge at the origin, the leaf runs along +x, 2.08 m tall, 5 cm thick
    b.box(lw / 2, 0.02, 0, lw, 2.06, 0.05, color);
    for (let i = 1; i < 5; i++) b.box((lw * i) / 5, 0.04, 0.026, 0.012, 2.0, 0.006, shade(color, 0.7));
    for (const s of [-1, 1]) b.box(lw - 0.1, 0.95, s * 0.05, 0.05, 0.22, 0.04, "#5a3418");
    b.box(lw * 0.55, 1.45, 0, lw * 0.4, 0.5, 0.055, "#d8a868", "glow");
    const mesh = b.build(mats());
    mesh.name = "interior-swingdoor";
    const pivot = new THREE.Group();
    pivot.add(mesh);
    const h0 = (o.axis === "x" ? o.x : o.z) - o.w / 2 + 0.05;
    if (o.axis === "x") pivot.position.set(h0, 0, o.z);
    else {
      pivot.position.set(o.x, 0, h0 + lw);
      pivot.rotation.y = Math.PI / 2;
    }
    const base = pivot.rotation.y;
    c.root.add(pivot);
    out.push({ x: o.x, z: o.z, axis: o.axis, pivot, full: base - (o.swing * Math.PI) / 2, open: 0, held: 0, nagT: 0 });
    pivot.userData.base = base;
  }
  return out;
}
function roomOwning(lay: InteriorLayout, o: { x: number; z: number }): Room | undefined {
  return lay.rooms.find((r) => !r.outdoor && o.x >= r.x0 - 0.05 && o.x <= r.x1 + 0.05 && o.z >= r.z0 - 0.05 && o.z <= r.z1 + 0.05);
}

const SHADE_LAYERS = [0.04, 0.12, 0.24];

function contactShade(c: Ctx): void {
  const b = c.b;
  const rooms = c.lay.rooms.filter((r) => !r.outdoor);
  for (const rm of rooms) {
    const w = rm.x1 - rm.x0;
    const d = rm.z1 - rm.z0;
    const cx = (rm.x0 + rm.x1) / 2;
    const cz = (rm.z0 + rm.z1) / 2;
    SHADE_LAYERS.forEach((k, i) => {
      const t = 0.12 + k * 1.3;
      for (const [y, ceil] of [
        [0.004, false],
        [rm.h - 0.012, true],
      ] as const) {
        if (ceil && i > 1) continue;
        b.box(cx, y, rm.z0 + t / 2, w, 0.004, t, "#000", "shade");
        b.box(cx, y, rm.z1 - t / 2, w, 0.004, t, "#000", "shade");
        b.box(rm.x0 + t / 2, y, cz, t, 0.004, d - 2 * t, "#000", "shade");
        b.box(rm.x1 - t / 2, y, cz, t, 0.004, d - 2 * t, "#000", "shade");
      }
    });
  }
  for (const s of c.lay.solids) {
    const w = s.x1 - s.x0;
    const d = s.z1 - s.z0;
    if (w > 6 || d > 6 || w * d > 14) continue;
    const cx = (s.x0 + s.x1) / 2;
    const cz = (s.z0 + s.z1) / 2;
    if (!rooms.some((r) => cx > r.x0 && cx < r.x1 && cz > r.z0 && cz < r.z1)) continue;
    if (!c.lay.props.some((q) => q.t !== "rug" && q.x > s.x0 - 0.3 && q.x < s.x1 + 0.3 && q.z > s.z0 - 0.3 && q.z < s.z1 + 0.3)) continue;
    for (const k of SHADE_LAYERS) b.box(cx, 0.006, cz, w + k * 2, 0.004, d + k * 2, "#000", "shade");
  }
}

type PropFn = (c: Ctx, p: Prop) => void;
const DOUGHNUT = new THREE.TorusGeometry(0.048, 0.03, 6, 10);
const BOTTLES = ["#2f6b2a", "#8a5a1a", "#c8d8e0", "#6a1a1a", "#1a3a6a", "#d8b040", "#3a3a3a"];
const BRIGHT = ["#e8412c", "#ff7a1a", "#ffd23a", "#2fb3e8", "#1d5fd6", "#3ac46a", "#c42a7a", "#7a3ad6", "#f2f2f2", "#16a6a0", "#ff4f8b"];

function chairGeo(b: GeoBag, color: string, arm = false): void {
  const leg = shade(color, 0.7);
  for (const [lx, lz] of [
    [-0.19, -0.19],
    [0.19, -0.19],
    [-0.19, 0.19],
    [0.19, 0.19],
  ])
    b.box(lx, 0, lz, 0.045, 0.45, 0.045, leg);
  b.box(0, 0.43, 0, 0.46, 0.05, 0.46, color);
  b.box(0, 0.45, 0.21, 0.46, 0.5, 0.05, color);
  if (arm) for (const s of [-1, 1]) b.box(s * 0.24, 0.45, 0, 0.06, 0.22, 0.44, color);
}

function drink(b: GeoBag, x: number, y: number, z: number, color: string, r: number, h: number): void {
  b.cyl(x, y, z, r * 0.92, 0.014, "#dfeaee", 8);
  b.cyl(x, y + 0.014, z, r, h * 0.74, color, 8);
  b.cyl(x, y + 0.014 + h * 0.74, z, r * 0.97, h * 0.14, "#f6efdc", 8);
}

const STONE: Finish = { surface: "plaster" };
const PLAIN: Finish = { surface: "none" };
const clad =
  (finish: Finish, draw: PropFn): PropFn =>
  (c, p) =>
    c.b.as(finish, () => draw(c, p));

/** Gives a beam that hangs down from its lamp an alpha that is gone at its far end. */
function fadeOut(g: THREE.BufferGeometry, long: number): void {
  const at = g.attributes.position,
    col = g.attributes.color;
  const faded = new Float32Array(at.count * 4);
  for (let i = 0; i < at.count; i++) {
    const left = Math.max(0, 1 + at.getY(i) / long);
    faded.set([col.getX(i), col.getY(i), col.getZ(i), left ** 1.4 * 1.6], i * 4);
  }
  g.setAttribute("color", new THREE.BufferAttribute(faded, 4));
}

const PROPS: Record<string, PropFn> = {
  guitarAmp(c, p) {
    const b = c.b;
    b.push(p.x, p.y ?? 0, p.z, p.yaw ?? 0);
    b.box(0.2, 0, 0.9, 0.7, 0.65, 0.35, "#1a1a1a");
    b.box(0.2, 0.65, 0.9, 0.7, 0.2, 0.36, "#2a2a2a");
    b.box(0.2, 0.75, 0.71, 0.5, 0.04, 0.01, "#d8b040", "glow");
    b.pop();
  },
  drumKit(c, p) {
    const b = c.b;
    const red = "#b01828",
      chrome = "#a8acb4",
      brass = "#d8b040";
    b.push(p.x, p.y ?? 0, p.z, p.yaw ?? 0);
    b.box(0, 0, 0.3, 2.2, 0.06, 2.0, "#2a2a30");
    b.cyl(0, 0.36, -0.22, 0.34, 0.45, red, 16, "solid", 1, Math.PI / 2);
    b.cyl(0, 0.36, -0.24, 0.31, 0.02, "#f2f2f2", 16, "solid", 1, Math.PI / 2);
    for (const sx of [-0.2, 0.2]) b.cyl(sx, 0.69, 0.14, 0.13, 0.17, red, 12, "solid", 1, 0.25);
    b.cyl(-0.21, 0.06, 0.45, 0.015, 0.52, chrome, 5);
    b.cyl(-0.21, 0.56, 0.45, 0.17, 0.13, "#e8e8e8", 12);
    b.cyl(0.52, 0.1, 0.62, 0.2, 0.55, red, 14);
    for (const [cx, cz, ch, tip] of [
      [0.56, 0.36, 0.89, 0.12],
      [-0.6, 0, 1.3, 0.2],
      [-0.55, 0.42, 0.86, 0],
      [-0.55, 0.42, 0.9, 0],
    ] as const) {
      b.cyl(cx, 0.06, cz, 0.015, ch, chrome, 5);
      b.cyl(cx, ch + 0.06, cz, tip ? 0.24 : 0.18, 0.012, brass, 14, "solid", 0.2, tip);
    }
    b.cyl(0, 0.06, 0.88, 0.17, 0.44, "#1a1a1a", 10);
    b.pop();
  },
  keyboard(c, p) {
    const b = c.b;
    b.push(p.x, p.y ?? 0, p.z, p.yaw ?? 0);
    for (const sx of [-0.4, 0.4]) {
      b.box(sx, 0, -0.35, 0.04, 0.85, 0.04, "#333", "solid", 0.35);
      b.box(sx, 0, -0.35, 0.04, 0.85, 0.04, "#333", "solid", -0.35);
    }
    b.box(0, 0.82, -0.35, 1.25, 0.09, 0.36, "#1a1a1a");
    b.box(0, 0.91, -0.3, 1.15, 0.01, 0.14, "#f4f4f4", "glow");
    b.box(0.3, 0.91, -0.45, 0.3, 0.01, 0.06, "#ff2fae", "glow");
    b.pop();
  },
  doormat(c, p) {
    c.b.box(p.x, 0, p.z, p.w ?? 1.4, 0.02, p.d ?? 0.8, "#3a3030");
  },
  exitSign(c, p) {
    c.b.box(p.x, p.y ?? 2.4, p.z - 0.04, 0.5, 0.18, 0.05, "#1fbf4a", "glow");
  },
  coatRack(c, p) {
    const b = c.b;
    const n = p.n ?? 4;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 1.65, 0.02, 0.06, 0.08, n * 0.4, "#5a3a22");
    for (let i = 0; i < n; i++) {
      const z = (i - (n - 1) / 2) * 0.4;
      b.box(0.0, 1.0, z, 0.22, 0.65, 0.3, c.r.pick(BRIGHT));
      b.sphere(-0.05, 1.62, z, 0.09, c.r.pick(BRIGHT), 6);
    }
    for (let i = 0; i < 3; i++) b.box(-0.25, 0, (i - 1) * 0.35, 0.28, 0.32, 0.14, c.r.pick(["#111", "#f0f0f0", "#d62828", "#2a6fdb"]));
    b.pop();
  },
  counter(c, p) {
    const b = c.b;
    const w = p.w ?? 3,
      d = p.d ?? 0.7,
      h = p.h ?? 1.1;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, -0.05, w, h - 0.06, d - 0.1, p.c ?? "#6a3f22");
    for (let x = -w / 2 + 0.15; x < w / 2; x += 0.3) b.box(x, 0.05, d / 2 - 0.08, 0.02, h - 0.2, 0.02, shade(p.c ?? "#6a3f22", 0.75));
    b.box(0, h - 0.06, 0.04, w + 0.1, 0.07, d + 0.12, p.c2 ?? "#3b2414");
    b.box(0, 0.12, d / 2 + 0.08, w, 0.05, 0.05, "#b08a40");
    if (p.c2 && p.c2.startsWith("#ff")) b.box(0, h - 0.14, d / 2 + 0.03, w, 0.03, 0.02, p.c2, "glow");
    b.pop();
  },
  backbar(c, p) {
    const b = c.b;
    const w = p.w ?? 3;
    const backlight = p.c ?? "#5e3614";
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, -0.005, w, 0.95, 0.44, shade(p.c2 ?? "#3b2414", 1.2));
    b.box(0, 1.22, 0.18, w, 1.3, 0.04, shade(p.c2 ?? "#3b2414", 0.8));
    for (const y of [1.25, 1.65, 2.05]) {
      b.box(0, y + 0.04, 0.155, w - 0.06, 0.36, 0.01, backlight, "glow");
      b.box(0, y + 0.04, 0.145, w - 0.06, 0.05, 0.01, shade(backlight, 3.2), "glow");
      b.box(0, y, 0.02, w, 0.04, 0.3, p.c2 ?? "#3b2414");
      for (let x = -w / 2 + 0.12; x < w / 2 - 0.08; x += 0.13 + c.r.next() * 0.06) {
        const bh = 0.2 + c.r.next() * 0.14;
        const col = c.r.pick(BOTTLES);
        b.cyl(x, y + 0.04, 0.02, 0.035, bh * 0.7, col, 6);
        b.cyl(x, y + 0.04 + bh * 0.7, 0.02, 0.015, bh * 0.3, col, 5);
      }
    }
    for (let x = -w / 2 + 0.2; x < w / 2 - 0.2; x += 0.16) {
      b.cyl(x, 0.95, -0.05, 0.042, 0.13, "#cfe6f0", 8, "glass", 0.75);
      b.cyl(x, 1.068, -0.05, 0.034, 0.014, "#dfeaee", 8);
    }
    b.pop();
  },
  taps(c, p) {
    const b = c.b;
    const n = p.n ?? 4;
    b.push(p.x, p.y ?? 1.1, p.z, p.yaw);
    b.box(0, 0, 0, n * 0.16 + 0.1, 0.06, 0.12, "#c0c4c8");
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * 0.16;
      b.cyl(x, 0.06, 0, 0.025, 0.32, "#d8dcdf", 6);
      b.box(x, 0.34, 0.03, 0.04, 0.16, 0.04, c.r.pick(["#d12a2a", "#1d5fd6", "#ffd23a", "#2e9e44"]));
    }
    b.box(0, -0.02, 0.18, n * 0.16, 0.02, 0.12, "#555");
    b.pop();
  },
  sign(c, p) {
    const w = p.w ?? 1.5,
      h = p.h ?? 0.4;
    const [x, z] = wpos(p, 0, 0);
    plane(c, signTexture(p.s ?? "", p.c ?? "#fff", p.c2 ?? "#222", w / h), x, p.y ?? 2, z, p.yaw ?? 0, w, h);
  },
  neon(c, p) {
    const w = p.w ?? 1.5,
      h = p.h ?? 0.4;
    const [x, z] = wpos(p, 0, -0.02);
    plane(c, signTexture(p.s ?? "", p.c ?? "#ff3fa4", "", w / h, true), x, p.y ?? 2.5, z, p.yaw ?? 0, w, h, { additive: true });
  },
  pendant(c, p) {
    const b = c.b;
    const cord = p.h ?? 0.9;
    const y = (p.y ?? 3) - cord - 0.15;
    b.box(p.x, y + 0.15, p.z, 0.01, cord, 0.01, "#222");
    b.cyl(p.x, y, p.z, 0.2, 0.18, p.c2 ?? "#2a2a2a", 12, "solid", 0.25);
    b.sphere(p.x, y, p.z, 0.07, p.c ?? "#ffcf80", 8, "glow");
  },
  stool(c, p) {
    const b = c.b;
    b.cyl(p.x, 0, p.z, 0.18, 0.03, "#333", 8);
    b.cyl(p.x, 0, p.z, 0.03, 0.72, "#999", 6);
    b.cyl(p.x, 0.3, p.z, 0.15, 0.025, "#999", 8);
    b.cyl(p.x, 0.72, p.z, 0.19, 0.07, p.c ?? "#2b2b2b", 10);
  },
  stage(c, p) {
    const b = c.b;
    const w = p.w ?? 3,
      d = p.d ?? 2.5,
      h = p.h ?? 0.35;
    b.box(p.x, 0, p.z, w, h, d, "#2a1a12");
    for (let x = -w / 2 + 0.12; x < w / 2; x += 0.24) b.box(p.x + x, h, p.z, 0.22, 0.01, d - 0.02, x % 0.48 < 0.24 ? "#3a2618" : "#33200f");
    b.box(p.x, h - 0.05, p.z + d / 2, w, 0.04, 0.02, "#ffd27a", "glow");
  },
  micStand(c, p) {
    const b = c.b;
    const y = p.y ?? 0;
    b.cyl(p.x, y, p.z, 0.15, 0.03, "#222", 8);
    b.cyl(p.x, y, p.z, 0.015, 1.5, "#888", 5);
    if (p.s !== "empty") b.sphere(p.x, y + 1.55, p.z - 0.05, 0.045, "#333", 6);
  },
  speaker(c, p) {
    const b = c.b;
    const h = p.h ?? 1.1;
    b.push(p.x, p.y ?? 0, p.z, p.yaw);
    b.box(0, 0, 0, 0.55, h, 0.45, "#151515");
    b.cyl(0, h * 0.62, -0.23, 0.17, 0.02, "#333", 12, "solid", 1, Math.PI / 2);
    b.cyl(0, h * 0.25, -0.23, 0.12, 0.02, "#333", 12, "solid", 1, Math.PI / 2);
    b.pop();
  },
  rug: clad(RAG, (c, p) => {
    const b = c.b;
    const w = p.w ?? 2,
      d = p.d ?? 1.5;
    b.box(p.x, 0, p.z, w, 0.015, d, p.c ?? "#7a2a22");
    b.box(p.x, 0.001, p.z, w - 0.3, 0.016, d - 0.3, p.c2 ?? "#e8c27a");
    b.box(p.x, 0.002, p.z, w - 0.5, 0.017, d - 0.5, p.c ?? "#7a2a22");
    for (let i = 0; i < 4; i++) b.box(p.x, 0.003, p.z - d / 2 + 0.45 + i * ((d - 0.9) / 3), w - 0.7, 0.018, 0.05, p.c2 ?? "#e8c27a");
  }),
  fireplace,
  antlers(c, p) {
    const b = c.b;
    b.push(p.x, p.y ?? 2.5, p.z, p.yaw);
    b.box(0, -0.15, 0.02, 0.32, 0.4, 0.04, "#5a3a22");
    b.box(0, -0.05, -0.05, 0.14, 0.14, 0.12, "#e8dcc4");
    for (const s of [-1, 1]) {
      b.cyl(s * 0.05, 0, -0.08, 0.025, 0.55, "#d8c8a8", 5, "solid", 0.6, -0.3, -s * 0.9);
      b.cyl(s * 0.3, 0.3, -0.12, 0.018, 0.3, "#d8c8a8", 5, "solid", 0.5, -0.2, -s * 0.2);
      b.cyl(s * 0.4, 0.15, -0.12, 0.018, 0.28, "#d8c8a8", 5, "solid", 0.5, 0, -s * 1.0);
    }
    b.pop();
  },
  armchair: clad(WOOL, (c, p) => {
    c.b.push(p.x, 0, p.z, p.yaw);
    chairGeo(c.b, p.c ?? "#6b2f2a", true);
    c.b.pop();
  }),
  fur(c, p) {
    c.b.push(p.x, p.y ?? 0.45, p.z, p.yaw);
    drawHide(c.b, hideAt(p.x, p.z), p.s === "bench" ? "bench" : "chair");
    c.b.pop();
  },
  roundTable(c, p) {
    const b = c.b;
    const w = p.w ?? 0.9;
    b.cyl(p.x, 0, p.z, 0.25, 0.03, "#2a2a2a", 10);
    b.cyl(p.x, 0, p.z, 0.05, 0.72, "#3a3a3a", 6);
    b.cyl(p.x, 0.72, p.z, w / 2, 0.04, p.c ?? "#7a5230", 16);
    PROPS.tableTop(c, p);
  },
  table(c, p) {
    const b = c.b;
    const w = p.w ?? 0.9,
      d = p.d ?? 0.9;
    for (const [lx, lz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ])
      b.box(p.x + lx * (w / 2 - 0.06), 0, p.z + lz * (d / 2 - 0.06), 0.06, 0.72, 0.06, shade(p.c ?? "#7a5230", 0.7));
    b.box(p.x, 0.72, p.z, w, 0.05, d, p.c ?? "#7a5230");
    PROPS.tableTop(c, p);
  },
  tableTop(c, p) {
    const b = c.b;
    const n = c.r.int(3);
    for (let i = 0; i < n; i++) {
      const a = c.r.next() * 6.28;
      const rr = 0.15 + c.r.next() * 0.15;
      if (c.r.chance(0.5)) drink(b, p.x + Math.cos(a) * rr, 0.76, p.z + Math.sin(a) * rr, "#d8921e", 0.042, 0.16);
      else b.cyl(p.x + Math.cos(a) * rr, 0.76, p.z + Math.sin(a) * rr, 0.12, 0.015, "#f4f4f0", 10);
    }
  },
  candle(c, p) {
    const b = c.b;
    b.cyl(p.x, p.y ?? 0.76, p.z, 0.04, 0.09, "#c03a2a", 6, "glass");
    b.cyl(p.x, p.y ?? 0.76, p.z, 0.022, 0.07, "#f4f0e0", 6);
    b.sphere(p.x, (p.y ?? 0.76) + 0.1, p.z, 0.018, "#ffc060", 4, "glow", 1.6);
  },
  chair(c, p) {
    c.b.push(p.x, 0, p.z, p.yaw);
    chairGeo(c.b, p.c ?? "#5b3b22");
    c.b.pop();
    if (p.s === "fur") PROPS.fur(c, { ...p, s: undefined });
  },
  tv(c, p) {
    const w = p.w ?? 1.4,
      h = p.h ?? 0.8;
    c.b.push(p.x, p.y ?? 2, p.z, p.yaw);
    c.b.box(0, -h / 2 - 0.04, 0.02, w + 0.08, h + 0.08, 0.06, "#111");
    c.b.pop();
    const tv = new SkiTv();
    const [x, z] = wpos(p, 0, -0.015);
    plane(c, tv.texture, x, p.y ?? 2, z, p.yaw ?? 0, w, h);
    c.anims.push(({ dt }) => tv.update(dt));
  },
  wallSkis(c, p) {
    const b = c.b;
    b.push(p.x, p.y ?? 1.9, p.z, p.yaw);
    for (const s of [-1, 1]) b.box(0, -0.85, -0.03, 0.09, 1.7, 0.02, p.c ?? "#d0302a", "solid", 0, 0, s * 0.35);
    for (const s of [-1, 1]) b.box(s * 0.12, -0.6, -0.05, 0.02, 1.2, 0.02, "#bbb", "solid", 0, 0, -s * 0.5);
    b.pop();
  },
  pelt(c, p) {
    const b = c.b;
    b.push(p.x, p.y ?? 1.8, p.z, p.yaw);
    b.as(PLAIN, () => b.box(0, -0.6, 0.0, 0.9, 1.2, 0.03, "#a08a70"));
    b.box(0, -0.5, -0.01, 0.6, 0.9, 0.03, "#e8dcc4");
    b.pop();
  },
  stringLights(c, p) {
    const b = c.b;
    const w = p.w ?? 10,
      d = p.d ?? 8,
      y = p.y ?? 3;
    const n = p.n ?? 4;
    const cols = [p.c ?? "#ffd27a", "#ff8a5a", "#ffe8a0"];
    for (let k = 0; k < n; k++) {
      const z0 = p.z - d / 2 + (k / Math.max(1, n - 1)) * d;
      const z1 = p.z - d / 2 + (((k + 1) % n) / Math.max(1, n - 1)) * d * 0.5 + d * 0.25;
      for (let i = 0; i <= 40; i++) {
        const t = i / 40;
        const x = p.x - w / 2 + t * w;
        const z = z0 + (z1 - z0) * Math.abs(Math.sin(t * Math.PI * 2)) * 0.3;
        const sag = Math.sin(t * Math.PI * 4) ** 2 * 0.25;
        b.sphere(x, y - sag, z, 0.03, cols[i % 3], 4, "glow");
      }
    }
  },
  window(c, p) {
    const b = c.b;
    const w = p.w ?? 1.2,
      h = p.h ?? 1.2,
      y = p.y ?? 1;
    b.push(p.x, y, p.z, p.yaw);
    b.box(0, -0.06, -0.06, w + 0.2, 0.06, 0.16, "#e8e0d0");
    b.box(0, -0.02, -0.02, w + 0.12, 0.06, 0.05, "#5a3a22");
    b.box(0, h - 0.04, -0.02, w + 0.12, 0.08, 0.05, "#5a3a22");
    for (const s of [-1, 1]) b.box(s * (w / 2 + 0.02), 0, -0.02, 0.08, h, 0.05, "#5a3a22");
    b.box(0, 0, -0.03, 0.04, h, 0.04, "#5a3a22");
    b.box(0, h * 0.55, -0.03, w, 0.04, 0.04, "#5a3a22");
    b.box(-w / 2 + 0.1, 0.02, -0.025, 0.18, 0.08, 0.01, "#ffffff", "glow");
    b.box(w / 2 - 0.1, 0.02, -0.025, 0.18, 0.06, 0.01, "#ffffff", "glow");
    b.pop();
    const [x, z] = wpos(p, 0, 0.0);
    plane(c, viewTexture(c.lay.seed + Math.round(p.x * 10), p.s === "view" || c.r.chance(0.5)), x, y + h / 2, z, p.yaw ?? 0, w, h);
  },
  jukebox(c, p) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0, 0.75, 1.1, 0.55, "#7a1a2a");
    b.cyl(0, 1.1, 0, 0.375, 0.55, "#7a1a2a", 12, "solid", 1, Math.PI / 2);
    b.box(0, 0.6, -0.28, 0.55, 0.45, 0.02, "#ffd23a", "glow");
    b.box(0, 0.15, -0.28, 0.6, 0.3, 0.02, "#333");
    for (const s of [-1, 1]) b.box(s * 0.33, 0.1, -0.29, 0.06, 1.2, 0.02, s < 0 ? "#ff3fa4" : "#3fd0ff", "glow");
    b.pop();
  },
  toilet(c, p) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    b.cyl(0, 0, -0.05, 0.16, 0.4, "#f4f4f4", 10);
    b.cyl(0, 0.4, -0.08, 0.2, 0.04, "#ffffff", 12);
    b.box(0, 0.4, 0.2, 0.4, 0.4, 0.15, "#f4f4f4");
    b.box(0, 1.3, 0.24, 0.12, 0.1, 0.03, "#ddd");
    b.pop();
  },
  sink(c, p) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    b.cyl(0, 0, 0.05, 0.06, 0.8, "#f4f4f4", 8);
    b.box(0, 0.8, 0, 0.5, 0.12, 0.38, "#f4f4f4");
    b.cyl(0, 0.92, 0.12, 0.015, 0.15, "#c0c0c0", 6);
    b.pop();
  },
  mirror(c, p) {
    c.b.push(p.x, p.y ?? 1.5, p.z, p.yaw);
    c.b.box(0, -0.35, 0, 0.6, 0.7, 0.02, "#9fb8c8", "glow");
    c.b.pop();
  },
  ledFloor(c, p) {
    const w = Math.round(p.w ?? 6),
      d = Math.round(p.d ?? 5);
    const g = new THREE.BoxGeometry(0.94, 0.04, 0.94);
    const m = new THREE.MeshBasicMaterial({ color: "#ffffff" });
    const im = new THREE.InstancedMesh(g, m, w * d);
    const mx = new THREE.Matrix4();
    let i = 0;
    for (let a = 0; a < w; a++)
      for (let k = 0; k < d; k++) {
        mx.makeTranslation(p.x - w / 2 + 0.5 + a, 0.0, p.z - d / 2 + 0.5 + k);
        im.setMatrixAt(i, mx);
        im.setColorAt(i++, new THREE.Color(0));
      }
    c.root.add(im);
    c.geos.push(g);
    c.materials.push(m);
    c.b.box(p.x, -0.02, p.z, w + 0.1, 0.03, d + 0.1, "#050505");
    const col = new THREE.Color();
    c.anims.push(({ lampT: t, beat, bar }) => {
      let j = 0;
      const mode = Math.floor(bar / 4) % 3;
      for (let a = 0; a < w; a++)
        for (let k = 0; k < d; k++) {
          let hue: number, l: number;
          if (mode === 0) {
            hue = ((a + k) * 0.08 + t * 0.15) % 1;
            l = 0.15 + 0.4 * beat * ((a + k + Math.floor(bar)) & 1 ? 1 : 0.3);
          } else if (mode === 1) {
            const rr = Math.hypot(a - w / 2 + 0.5, k - d / 2 + 0.5);
            hue = (rr * 0.1 + t * 0.2) % 1;
            l = 0.1 + 0.45 * Math.max(0, Math.sin(rr * 1.5 - t * 6));
          } else {
            hue = (Math.floor(bar) * 0.27 + a * 0.05) % 1;
            l = 0.12 + 0.45 * ((a * 7 + k * 13 + Math.floor(t * 4)) % 5 === 0 ? 1 : 0.15) + 0.2 * beat;
          }
          im.setColorAt(j++, col.setHSL(hue, 1, l));
        }
      im.instanceColor!.needsUpdate = true;
    });
  },
  mirrorBall(c, p) {
    const g = new THREE.IcosahedronGeometry(p.w ?? 0.35, p.w ? 2 : 1);
    const m = new THREE.MeshLambertMaterial({ color: "#d8dce8", emissive: "#404458", flatShading: true });
    const ball = new THREE.Mesh(g, m);
    ball.position.set(p.x, p.y ?? 3.5, p.z);
    c.root.add(ball);
    c.geos.push(g);
    c.materials.push(m);
    c.b.box(p.x, (p.y ?? 3.5) + 0.3, p.z, 0.01, 0.5, 0.01, "#333");
    c.anims.push(({ lampT: t }) => (ball.rotation.y = t * 0.8));
  },
  beams(c, p) {
    const bag = new GeoBag();
    const cols = ["#ff2fae", "#2fd6ff", "#9a4bff", "#36ff7a", "#ffd23a", "#ff5a2a"];
    const n = p.n ?? 6;
    const y = p.y ?? 4;
    const long = y * 1.12;
    const cone = new THREE.CylinderGeometry(0.07, 0.09 + long * 0.075, long, 14, 5, true);
    cone.translate(0, -long / 2, 0);
    const groups: THREE.Group[] = [];
    const lamp = (i: number): [number, number] => {
      const a = (i / n) * Math.PI * 2;
      return [p.x + Math.cos(a) * 3.2, p.z + Math.sin(a) * 2.6];
    };
    for (let i = 0; i < n; i++) {
      const [x, z] = lamp(i),
        [x1, z1] = lamp(i + 1);
      bag.geo(cone, 0, 0, 0, cols[i % cols.length], "additive");
      const mesh = bag.build(mats());
      for (const m of mesh.children) fadeOut((m as THREE.Mesh).geometry, long);
      const grp = new THREE.Group();
      grp.position.set(x, y - 0.3, z);
      grp.add(mesh);
      c.root.add(grp);
      groups.push(grp);
      for (const up of [0, 0.16]) c.b.rod([x, y - 0.12 + up, z], [x1, y - 0.12 + up, z1], 0.025, "#8c9098");
      c.b.sphere(x, y - 0.3, z, 0.15, "#1c1c20", 8);
    }
    const atBack = groups.map((g) => Math.max(0, (p.z - g.position.z) / 2.6));
    c.geos.push(cone);
    c.anims.push(({ lampT: t, bar }) => {
      const beat = Math.floor(bar * 2);
      for (let i = 0; i < groups.length; i++) {
        const g = groups[i];
        g.rotation.x = Math.sin(t * (0.7 + i * 0.13) + i) * (0.5 - 0.15 * atBack[i]) - 0.25 * atBack[i];
        g.rotation.z = Math.cos(t * (0.9 + i * 0.11) + i * 2) * 0.5;
        g.visible = (beat + i) % 4 !== 0;
      }
    });
  },
  djBooth(c, p) {
    const b = c.b;
    const w = p.w ?? 5,
      d = p.d ?? 2.2;
    b.box(p.x, 0, p.z, w, 0.5, d, "#141418");
    b.box(p.x, 0.5, p.z + d / 2 - 0.35, 2.6, 0.95, 0.6, "#1c1c22");
    b.box(p.x, 1.45, p.z + d / 2 - 0.35, 2.7, 0.05, 0.7, "#2a2a30");
    b.box(p.x, 0.9, p.z + d / 2 - 0.03, 2.5, 0.08, 0.02, "#2fd6ff", "glow");
    for (const s of [-1, 1]) {
      b.cyl(p.x + s * 0.75, 1.5, p.z + d / 2 - 0.4, 0.17, 0.03, "#111", 14);
      b.cyl(p.x + s * 0.75, 1.53, p.z + d / 2 - 0.4, 0.05, 0.01, "#ff2fae", 8, "glow");
    }
    b.box(p.x, 1.5, p.z + d / 2 - 0.35, 0.4, 0.04, 0.35, "#333");
    b.box(p.x + 1.15, 1.5, p.z + d / 2 - 0.3, 0.3, 0.2, 0.25, "#b0b0b8");
  },
  ledWall(c, p) {
    const lw = new LedWall();
    const w = p.w ?? 6,
      h = p.h ?? 2.5;
    plane(c, lw.texture, p.x, (p.y ?? 1) + h / 2, p.z, Math.PI, w, h);
    c.anims.push(({ dt, lampT, beat }) => lw.update(dt, lampT, beat));
  },
  vipArea(c, p) {
    const b = c.b;
    const w = p.w ?? 4,
      d = p.d ?? 4,
      h = p.h ?? 0.3;
    b.box(p.x, 0, p.z, w, h, d, "#2a0a18");
    b.box(p.x, h, p.z, w - 0.1, 0.01, d - 0.1, "#5a0a2a");
    const x0 = p.x - w / 2,
      z1 = p.z + d / 2;
    const posts: [number, number][] = [];
    for (let z = p.z - d / 2 + 0.4; z <= z1; z += 1.2) posts.push([x0 - 0.15, z]);
    for (let x = x0 + 1.0; x <= p.x + w / 2 - 0.3; x += 1.2) posts.push([x, z1 + 0.15]);
    posts.forEach(([x, z]) => {
      b.cyl(x, 0, z, 0.12, 0.03, "#c9a23a", 10);
      b.cyl(x, 0, z, 0.03, 0.95, "#c9a23a", 6);
      b.sphere(x, 0.98, z, 0.05, "#e8c24a", 6);
    });
    for (let i = 0; i < posts.length - 1; i++) {
      const [ax, az] = posts[i];
      const [bx, bz] = posts[i + 1];
      for (let k = 1; k < 8; k++) {
        const t = k / 8;
        b.sphere(ax + (bx - ax) * t, 0.9 - Math.sin(t * Math.PI) * 0.15, az + (bz - az) * t, 0.03, "#b0102a", 4);
      }
    }
  },
  sofa: clad(WOOL, (c, p) => {
    const b = c.b;
    const w = p.w ?? 2;
    const cloth = p.c ?? "#5a3a2a";
    const inside = w - 0.36;
    const n = Math.max(1, Math.round(inside / 0.7));
    const each = inside / n;
    b.push(p.x, p.y ?? 0, p.z, p.yaw);
    b.as(PLAIN, () => {
      for (const x of [-1, 1]) for (const z of [-0.3, 0.32]) b.cyl(x * (w / 2 - 0.12), 0, z, 0.03, 0.1, "#2c2019", 6);
    });
    b.box(0, 0.09, 0.02, inside, 0.23, 0.74, shade(cloth, 0.7));
    b.box(0, 0.09, 0.34, inside, 0.7, 0.12, shade(cloth, 0.8));
    for (const s of [-1, 1]) {
      const x = s * (w / 2 - 0.09);
      b.box(x, 0.09, 0, 0.17, 0.45, 0.78, shade(cloth, 0.85));
      b.rod([x, 0.54, -0.4], [x, 0.54, 0.4], 0.1, shade(cloth, 0.95), 10);
    }
    for (let i = 0; i < n; i++) {
      const x = -inside / 2 + (i + 0.5) * each;
      const half = each / 2 - 0.015;
      b.box(x, 0.325, -0.05, half * 2, 0.2, 0.5, cloth);
      b.rod([x - half, 0.425, -0.31], [x + half, 0.425, -0.31], 0.1, cloth, 10);
      b.box(x, 0.525, 0.22, half * 2, 0.3, 0.13, shade(cloth, 1.12), "solid", 0.12);
      b.rod([x - half, 0.83, 0.25], [x + half, 0.83, 0.25], 0.068, shade(cloth, 1.12), 8);
    }
    b.box(-w / 2 + 0.42, 0.53, 0.06, 0.35, 0.33, 0.1, c.r.pick(["#e8c27a", "#c83a3a", "#f0f0f0"]), "solid", 0.3);
    b.pop();
  }),
  champagne(c, p) {
    const b = c.b;
    b.cyl(p.x, p.y ?? 0, p.z, 0.3, 0.45, "#c0c0c8", 12);
    b.cyl(p.x, (p.y ?? 0) + 0.45, p.z, 0.25, 0.02, "#e8f4ff", 10);
    b.cyl(p.x + 0.05, (p.y ?? 0) + 0.3, p.z, 0.04, 0.45, "#1a3a1a", 6, "solid", 0.6, 0.2);
    b.cyl(p.x - 0.08, (p.y ?? 0) + 0.3, p.z + 0.05, 0.04, 0.42, "#1a3a1a", 6, "solid", 0.6, -0.25);
  },
  stall(c, p) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, -0.6, 1.6, 2.1, 0.04, "#5a6470");
    b.box(0, 0, 0.6, 1.6, 2.1, 0.04, "#5a6470");
    b.box(-0.78, 0.05, 0, 0.04, 2.0, 1.15, "#7a8490");
    b.pop();
    const [x, z] = wpos(p, -0.81, 0);
    plane(c, signTexture(p.s ?? "", "#ff4040", "#111", 3), x, 1.6, z, (p.yaw ?? 0) + Math.PI / 2, 0.6, 0.2);
  },
  highTable(c, p) {
    const b = c.b;
    b.cyl(p.x, 0, p.z, 0.25, 0.03, "#222", 10);
    b.cyl(p.x, 0, p.z, 0.04, 1.08, "#888", 6);
    b.cyl(p.x, 1.08, p.z, 0.32, 0.04, "#2a2a30", 14);
    drink(b, p.x + 0.1, 1.12, p.z, "#d8921e", 0.038, 0.15);
    drink(b, p.x - 0.12, 1.12, p.z + 0.05, "#d8508a", 0.032, 0.19);
  },
  pass(c, p) {
    const b = c.b;
    const w = p.w ?? 2.4;
    b.box(p.x, 0.97, p.z, w + 0.2, 0.05, 0.7, "#c8ccd0");
    for (let i = 0; i < 3; i++) {
      const x = p.x - w / 2 + 0.5 + i * ((w - 1) / 2);
      b.cyl(x, 1.02, p.z + 0.05, 0.14, 0.02, "#f4f4f0", 12);
      b.sphere(x, 1.06, p.z + 0.05, 0.07, c.r.pick(["#8a4a2a", "#d8a040", "#c83a3a"]), 6, "solid", 0.5);
      b.cyl(x, 1.75, p.z, 0.1, 0.1, "#333", 8, "solid", 0.6);
      b.sphere(x, 1.73, p.z, 0.06, "#ff7a2a", 6, "glow");
    }
  },
  kitchen(c, p) {
    const b = c.b;
    const w = p.w ?? 5;
    b.box(p.x, 0, p.z - 0.8, w - 0.4, 0.9, 0.65, "#b8bcc0");
    b.box(p.x, 0.9, p.z - 0.8, w - 0.4, 0.04, 0.7, "#d8dcdf");
    for (let i = 0; i < 3; i++) b.cyl(p.x - 1 + i * 0.9, 0.94, p.z - 0.8, 0.16, 0.14, "#555", 10);
    b.box(p.x, 1.8, p.z - 0.85, w - 0.4, 0.5, 0.6, "#c8ccd0");
    b.box(p.x, 1.5, p.z - 1.1, w - 0.6, 0.04, 0.2, "#8a8e92");
  },
  menuBoard(c, p) {
    const style = p.s ?? "restaurant";
    const lines: [string, string][] = styleMenu(style)
      .filter((e) => e.kind === "item")
      .map((e) => [ITEMS[e.id as keyof typeof ITEMS].name.replace(/ \(.*\)$/, ""), `€${e.price}`]);
    const w = p.w ?? 2,
      h = p.h ?? 1;
    const lit = p.c2 === "lit";
    c.b.push(p.x, p.y ?? 1.8, p.z, p.yaw);
    c.b.box(0, -0.05, 0.02, w + 0.1, h + 0.1, 0.04, lit ? "#1a1a1a" : "#5a3a22");
    if (lit) c.b.box(0, h + 0.05, -0.01, w + 0.1, 0.03, 0.03, p.c ?? "#ffd23a", "glow");
    c.b.pop();
    const [x, z] = wpos(p, 0, -0.01);
    const title =
      (style.startsWith("club:") ? CLUB_COPY[style.slice(5) as ClubConcept]?.board : undefined) ??
      (STYLE_COPY as Record<string, { board: string }>)[style]?.board ??
      (style === "cafe" ? "KAHVILA · CAFÉ" : "MENU · RUOKALISTA");
    plane(c, menuTexture(title, lines), x, (p.y ?? 1.8) + h / 2, z, p.yaw ?? 0, w, h);
  },
  pastryCase(c, p) {
    const b = c.b;
    const w = p.w ?? 1.2,
      n = Math.round(w / 0.2);
    b.push(p.x, p.y ?? 1.05, p.z, p.yaw);
    b.box(0, 0, 0, w, 0.04, 0.5, "#d8dcdf");
    b.box(0, 0.04, 0, w, 0.4, 0.5, "#cfe6f0", "glass");
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * 0.18;
      const y = 0.04;
      for (const z of [-0.12, 0.08]) {
        if (i < n / 2) {
          b.cyl(x, y, z, 0.075, 0.05, "#b8752f", 10, "solid", 0.75);
          b.cyl(x, y + 0.05, z, 0.04, 0.018, "#8a4f22", 8, "solid", 0.6);
        } else b.geo(DOUGHNUT, x, y + 0.03, z, "#d29a55", "solid", 0, 1, 1, 1, Math.PI / 2);
      }
    }
    b.pop();
  },
  coffeeMachine(c, p) {
    const b = c.b;
    b.push(p.x, p.y ?? 0.9, p.z, p.yaw);
    b.box(0, 0, 0, 0.7, 0.5, 0.45, "#c0c4c8");
    b.box(0, 0.5, 0.05, 0.7, 0.08, 0.35, "#3a3a3a");
    for (const s of [-1, 1]) b.cyl(s * 0.18, 0.15, -0.24, 0.04, 0.08, "#222", 6);
    b.pop();
  },
  register(c, p) {
    const b = c.b;
    b.push(p.x, p.y ?? 1.05, p.z, p.yaw);
    b.box(0, 0, 0, 0.35, 0.12, 0.3, "#2a2a2a");
    b.box(0, 0.12, 0.05, 0.3, 0.2, 0.03, "#3a8a5a", "glow");
    b.pop();
  },
  backShelf(c, p) {
    const b = c.b;
    const w = p.w ?? 3;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0, w, p.h ?? 0.9, 0.45, "#7a5a3a");
    for (let x = -w / 2 + 0.2; x < w / 2 - 0.1; x += 0.25) b.cyl(x, p.h ?? 0.9, 0, 0.06, 0.12, c.r.pick(["#f4f4f0", "#2a6fdb", "#c83a3a"]), 8);
    b.pop();
  },
  bookshelf(c, p) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0.1, 1.4, 2.0, 0.3, "#5a3a22");
    for (let y = 0.15; y < 1.9; y += 0.45)
      for (let x = -0.6; x < 0.6; x += 0.07 + c.r.next() * 0.03) b.box(x, y, -0.02, 0.06, 0.25 + c.r.next() * 0.12, 0.2, c.r.pick(BRIGHT));
    b.pop();
  },
  findShelf(c, p) {
    c.b.push(p.x, 0, p.z, p.yaw);
    drawShelf(c.b, (p.s ?? "").split(" ").filter(isFind));
    c.b.pop();
  },
  plant(c, p) {
    const b = c.b;
    b.as(STONE, () => b.cyl(p.x, 0, p.z, 0.22, 0.4, "#8a5a3a", 10, "solid", 1.2));
    for (let i = 0; i < 5; i++) b.cyl(p.x, 0.35, p.z, 0.25 - i * 0.04, 0.3, "#2a5a2a", 7, "solid", 0.1);
  },
  keyRack(c, p) {
    const b = c.b;
    b.push(p.x, p.y ?? 1.5, p.z, p.yaw);
    b.box(0, 0, 0, 1.4, 0.7, 0.04, "#4a2e1a");
    for (let i = 0; i < 18; i++) b.box(-0.6 + (i % 9) * 0.15, 0.15 + Math.floor(i / 9) * 0.3, -0.03, 0.04, 0.12, 0.02, "#d8b040");
    b.pop();
  },
  bell(c, p) {
    c.b.cyl(p.x, p.y ?? 1.1, p.z, 0.06, 0.01, "#555", 8);
    c.b.sphere(p.x, (p.y ?? 1.1) + 0.02, p.z, 0.05, "#d8b040", 8, "solid", 0.7);
  },
  coffeeTable(c, p) {
    const b = c.b;
    const w = p.w ?? 1.2,
      d = p.d ?? 0.7;
    for (const x of [-1, 1]) for (const z of [-1, 1]) b.box(p.x + x * (w / 2 - 0.05), 0, p.z + z * (d / 2 - 0.05), 0.05, 0.35, 0.05, "#4a2e1a");
    b.box(p.x, 0.12, p.z, w - 0.12, 0.025, d - 0.12, "#5a3a22");
    b.box(p.x, 0.35, p.z, w, 0.05, d, "#6a4428");
    const near = p.z + Math.min(d * 0.2, d / 2 - 0.14);
    b.as(PLAIN, () => {
      b.box(p.x + w * 0.18, 0.4, near, 0.3, 0.012, 0.22, "#e4dfd0", "solid", 0, 0.25);
      b.box(p.x + w * 0.18, 0.412, near - 0.065, 0.24, 0.003, 0.045, "#a8322a", "solid", 0, 0.25);
      b.cyl(p.x - w * 0.2, 0.4, near, 0.042, 0.09, "#3f6484", 10);
      b.cyl(p.x - w * 0.2, 0.478, near, 0.035, 0.013, "#3a2114", 10);
    });
  },
  liftDoor(c, p) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    const steel = p.s === "sauna" ? "#b07a40" : "#a8aeb4";
    b.box(0, 0, 0.02, 1.3, 2.3, 0.04, "#5a5e64");
    if (p.s === "sauna") b.box(0, 0.02, -0.01, 0.8, 2.0, 0.04, steel);
    else for (const s of [-1, 1]) b.box(s * 0.28, 0.02, -0.01, 0.54, 2.1, 0.04, steel);
    if (p.s !== "sauna" && p.s !== "room") {
      b.box(0.75, 1.1, -0.01, 0.1, 0.25, 0.03, "#333");
      b.box(0.75, 1.17, -0.03, 0.04, 0.04, 0.02, p.s === "broken" ? "#ff3030" : "#ffd23a", "glow");
      b.box(0, 2.15, -0.02, 0.4, 0.1, 0.02, "#ff7a1a", "glow");
    }
    b.pop();
  },
  luggageCart(c, p) {
    const b = c.b;
    b.box(p.x, 0.15, p.z, 1.0, 0.04, 0.55, "#c9a23a");
    for (const s of [-1, 1]) {
      b.cyl(p.x + s * 0.48, 0.15, p.z, 0.02, 1.6, "#c9a23a", 6);
      for (const z of [-0.2, 0.2]) b.rod([p.x + s * 0.4 - 0.02, 0.07, p.z + z], [p.x + s * 0.4 + 0.02, 0.07, p.z + z], 0.07, "#26292d", 10);
    }
    b.box(p.x, 1.75, p.z, 1.0, 0.04, 0.04, "#c9a23a");
    standingCase(b, p.x - 0.2, 0.19, p.z, 0.45, 0.7, 0.3, "#2c5e93");
    standingCase(b, p.x + 0.25, 0.19, p.z, 0.4, 0.55, 0.34, "#a8382c");
  },
  bear(c, p) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    b.sphere(0, 0.9, 0, 0.42, "#4a3020", 8, "solid", 1.5);
    b.sphere(0, 1.65, -0.12, 0.25, "#4a3020", 8);
    b.sphere(0, 1.6, -0.34, 0.11, "#6a4a30", 6);
    for (const s of [-1, 1]) {
      b.sphere(s * 0.17, 1.86, -0.08, 0.08, "#4a3020", 6);
      b.as(PLAIN, () => {
        b.cyl(s * 0.18, 0, 0, 0.13, 0.6, "#4a3020", 7);
        b.cyl(s * 0.35, 1.2, -0.15, 0.1, 0.5, "#4a3020", 7, "solid", 1, -1.0, -s * 0.3);
      });
    }
    b.box(0, 0, 0, 0.9, 0.1, 0.8, "#3a2a1a");
    b.pop();
  },
  chandelier(c, p) {
    const b = c.b;
    const y = (p.y ?? 3.5) - 0.9;
    b.box(p.x, y + 0.2, p.z, 0.02, 0.7, 0.02, "#333");
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      b.cyl(p.x + Math.cos(a) * 0.5, y, p.z + Math.sin(a) * 0.5, 0.03, 0.15, "#f4f0e0", 6);
      b.sphere(p.x + Math.cos(a) * 0.5, y + 0.2, p.z + Math.sin(a) * 0.5, 0.04, "#ffd890", 4, "glow", 1.5);
      b.cyl(p.x + Math.cos(a) * 0.25, y - 0.02, p.z + Math.sin(a) * 0.25, 0.02, 0.5, "#d8c8a8", 4, "solid", 1, Math.sin(a) * 1.5, -Math.cos(a) * 1.5);
    }
    b.cyl(p.x, y - 0.05, p.z, 0.12, 0.1, "#d8c8a8", 8);
  },
  bed(c, p) {
    const b = c.b;
    const w = p.w ?? 1.6,
      d = p.d ?? 2.1;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0, w, 0.35, d, "#6a4428");
    b.box(0, 0.35, 0.02, w - 0.06, 0.18, d - 0.08, "#f4f2ee");
    b.as(WOOL, () => {
      b.box(0, 0.5, 0.25, w - 0.02, 0.08, d - 0.55, p.c2 ?? "#7a2a2a");
      b.box(0, 0.5, 0.25 + (d - 0.55) / 2 - 0.25, w - 0.02, 0.085, 0.25, shade(p.c2 ?? "#7a2a2a", 1.3));
    });
    for (const s of [-1, 1]) b.box(s * w * 0.24, 0.53, -d / 2 + 0.3, w * 0.4, 0.14, 0.38, "#ffffff");
    b.box(0, 0, -d / 2 - 0.04, w + 0.1, 1.1, 0.08, "#4a2e1a");
    b.box(0, 0.6, -d / 2 - 0.0, w * 0.9, 0.3, 0.02, "#8a6a4a");
    b.box(0, 0.585, 0.7, w - 0.01, 0.01, 0.1, "#f0e0c0");
    b.pop();
  },
  nightstand(c, p) {
    c.b.box(p.x, 0, p.z, 0.45, 0.55, 0.4, "#6a4428");
    c.b.box(p.x, 0.3, p.z - 0.2, 0.3, 0.03, 0.02, "#c9a23a");
  },
  lamp(c, p) {
    const b = c.b;
    const y = p.y ?? 0.55;
    b.cyl(p.x, y, p.z, 0.08, 0.03, "#333", 8);
    b.cyl(p.x, y, p.z, 0.015, 0.3, "#333", 5);
    b.cyl(p.x, y + 0.28, p.z, 0.15, 0.2, "#ffe0a0", 10, "glow", 0.6);
  },
  minibar(c, p) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0, 0.55, 0.75, 0.55, "#2a2a2a");
    b.box(0, 0.05, -0.28, 0.5, 0.65, 0.02, "#3a3a3a");
    b.box(0.18, 0.35, -0.3, 0.03, 0.2, 0.03, "#c0c0c0");
    b.box(0, 0.75, 0, 0.6, 0.04, 0.6, "#6a4428");
    b.cyl(-0.12, 0.79, 0, 0.03, 0.18, "#2f6b2a", 6);
    b.cyl(0.0, 0.79, 0.05, 0.03, 0.12, "#d8b040", 6);
    b.box(0.15, 0.79, 0, 0.12, 0.08, 0.1, "#c83a3a");
    b.pop();
  },
  bootDryer(c, p) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0.1, 0.45, 0.35, 0.3, "#d8d8d8");
    b.box(0, 0.35, 0.1, 0.4, 0.03, 0.25, "#ff4020", "glow");
    for (const s of [-1, 1]) {
      b.cyl(s * 0.12, 0.35, 0.1, 0.025, 0.35, "#888", 6);
      b.box(s * 0.12, 0.55, 0.05, 0.13, 0.32, 0.28, "#ffe14a");
      b.box(s * 0.12, 0.55, -0.12, 0.13, 0.1, 0.12, "#222");
    }
    b.pop();
  },
  wardrobe(c, p) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0, 1.2, 2.2, 0.6, "#8a6a4a");
    b.box(0, 0.05, -0.31, 0.01, 2.1, 0.01, "#4a3020");
    for (const s of [-1, 1]) b.box(s * 0.08, 1.0, -0.32, 0.03, 0.2, 0.03, "#c9a23a");
    b.box(0, 2.2, 0, 0.6, 0.3, 0.5, "#2a6fdb");
    b.pop();
  },
  desk(c, p) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0.72, 0, 1.1, 0.04, 0.55, "#6a4428");
    for (const s of [-1, 1]) b.box(s * 0.5, 0, 0, 0.05, 0.72, 0.5, "#6a4428");
    b.box(-0.25, 0.76, 0, 0.3, 0.02, 0.22, "#f4f4f0");
    b.box(0.25, 0.76, 0, 0.12, 0.12, 0.12, "#d8d8d8");
    b.pop();
  },
  lockers(c, p) {
    const b = c.b;
    const n = p.n ?? 6;
    b.push(p.x, 0, p.z, p.yaw);
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * 0.48;
      b.box(x, 0, 0, 0.46, 1.9, 0.48, i % 2 ? "#4a7a9a" : "#3e6c8a");
      b.box(x + 0.15, 1.0, -0.25, 0.04, 0.12, 0.02, "#d8d8d8");
      b.box(x, 1.65, -0.25, 0.2, 0.04, 0.01, "#1a2a3a");
    }
    b.pop();
  },
  bench(c, p) {
    const b = c.b;
    const w = p.w ?? 2;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0.4, 0, w, 0.06, p.d ?? 0.45, "#c8945a");
    for (const s of [-1, 1]) b.box(s * (w / 2 - 0.15), 0, 0, 0.08, 0.4, 0.4, "#9a6a3a");
    b.pop();
  },
  towels: clad(WOOL, (c, p) => {
    const b = c.b;
    const n = p.n ?? 4;
    b.push(p.x, p.y ?? 1.6, p.z, p.yaw);
    b.box(0, 0.05, 0, n * 0.4, 0.05, 0.04, "#8a6a4a");
    for (let i = 0; i < n; i++) b.box((i - (n - 1) / 2) * 0.4, -0.65, -0.04, 0.32, 0.7, 0.04, c.r.pick(["#f4f4f0", "#e84a4a", "#2a6fdb", "#ffd23a"]));
    b.pop();
  }),
  cooler(c, p) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0, 0.55, 0.6, 0.55, "#2a6fdb");
    b.box(0, 0.6, 0, 0.58, 0.08, 0.58, "#f4f4f0");
    b.box(0, 0.7, 0, 0.25, 0.3, 0.15, "#d8b040");
    b.box(0, 0.98, 0, 0.1, 0.01, 0.02, "#111");
    b.pop();
  },
  lauteet(c, p) {
    const b = c.b;
    const w = p.w ?? 4,
      d = p.d ?? 2;
    const wood = "#d8a868";
    b.box(p.x, 0, p.z - d / 4, w, 0.9, d / 2, shade(wood, 0.7));
    for (let x = -w / 2 + 0.06; x < w / 2; x += 0.12) b.box(p.x + x + 0.05, 0.9, p.z - d / 4, 0.1, 0.04, d / 2, wood);
    b.box(p.x, 0, p.z + d / 4 - 0.05, w, 0.42, d / 2 - 0.1, shade(wood, 0.7));
    for (let x = -w / 2 + 0.06; x < w / 2; x += 0.12) b.box(p.x + x + 0.05, 0.42, p.z + d / 4 - 0.05, 0.1, 0.04, d / 2 - 0.1, wood);
    b.box(p.x, 1.2, p.z - d / 2 + 0.03, w, 0.12, 0.05, shade(wood, 0.9));
  },
  benchKnots(c, p) {
    for (const [x, z, r] of BENCH_KNOTS) c.b.cyl(p.x + x, p.y ?? 0, p.z + z, r, 0.004, "#3b2415", 9);
  },
  kiuas(c, p) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0, 0.65, 0.75, 0.65, "#2a2a2c");
    b.box(0, 0.15, -0.33, 0.3, 0.2, 0.02, "#ff6a1a", "glow");
    b.box(0, 0.75, 0, 0.75, 0.25, 0.75, "#3a3a3c");
    for (let i = 0; i < 40; i++)
      b.sphere(
        c.r.range(-0.3, 0.3),
        0.9 + c.r.range(0, 0.25),
        c.r.range(-0.3, 0.3),
        0.07 + c.r.next() * 0.04,
        c.r.pick(["#5a5a5a", "#6e6a66", "#4a4846", "#7a7470"]),
        5,
      );
    b.box(0, 0, 0.5, 0.9, 1.0, 0.05, "#3a3a3c");
    b.pop();
  },
  bucket(c, p) {
    const b = c.b;
    b.cyl(p.x, 0, p.z, 0.15, 0.25, "#b07a40", 10, "solid", 1.15);
    b.cyl(p.x, 0.22, p.z, 0.14, 0.01, "#4a8ac8", 10);
    b.cyl(p.x + 0.1, 0.1, p.z, 0.015, 0.55, "#b07a40", 5, "solid", 1, 0, -0.6);
  },
  deck(c, p) {
    const b = c.b;
    const w = p.w ?? 3,
      d = p.d ?? 2;
    for (let x = -w / 2; x < w / 2; x += 0.16) b.box(p.x + x + 0.07, 0, p.z, 0.14, 0.06, d, "#7a5a3a");
  },
  iceHole(c, p) {
    const b = c.b;
    const w = p.w ?? 2,
      d = p.d ?? 1.4;
    b.geo(new THREE.CylinderGeometry(0.5, 0.5, 0.05, 20), p.x, 0.0, p.z, "#12303f", "solid", 0, w, 1, d);
    b.geo(new THREE.TorusGeometry(0.5, 0.08, 4, 20), p.x, 0.02, p.z, "#e8f4ff", "solid", 0, w + 0.05, d + 0.05, 1, Math.PI / 2);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      b.boxC(p.x + Math.cos(a) * (w / 2 + 0.25), 0.06, p.z + Math.sin(a) * (d / 2 + 0.25), 0.35, 0.12, 0.3, "#cfe8f8", "solid", 0, a);
    }
    for (const s of [-1, 1]) b.box(p.x + w / 2 - 0.1, -0.6, p.z + s * 0.2, 0.04, 1.4, 0.04, "#c0c4c8", "solid", 0, 0, 0.3);
    b.box(p.x + w / 2 + 0.05, 0.4, p.z, 0.04, 0.04, 0.44, "#c0c4c8");
    b.box(p.x + w / 2 - 0.05, 0.1, p.z, 0.04, 0.04, 0.44, "#c0c4c8");
  },
  fence(c, p) {
    const b = c.b;
    const w = p.w ?? 10,
      d = p.d ?? 8;
    const x0 = p.x - w / 2 - 0.3,
      x1 = p.x + w / 2,
      z0 = p.z - d / 2 - 0.3,
      z1 = p.z + d / 2 + 0.3;
    const run = (ax: number, az: number, bx: number, bz: number) => {
      const L = Math.hypot(bx - ax, bz - az);
      const n = Math.ceil(L / 0.22);
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        b.box(ax + (bx - ax) * t, 0, az + (bz - az) * t, 0.1, 1.5 + ((i * 37) % 7) * 0.02, 0.1, "#6a4a30");
      }
      const yaw = Math.atan2(-(bz - az), bx - ax);
      b.box((ax + bx) / 2, 1.2, (az + bz) / 2, L, 0.08, 0.06, "#5a3a22", "solid", 0, yaw);
      b.box((ax + bx) / 2, 1.53, (az + bz) / 2, L, 0.08, 0.14, "#f4f8ff", "solid", 0, yaw); // snow cap
    };
    run(x0, z0, x1, z0);
    run(x0, z1, x1, z1);
    run(x0, z0, x0, z1);
  },
  lantern(c, p) {
    const b = c.b;
    b.cyl(p.x, 0, p.z, 0.05, 1.1, "#2a2a2a", 6);
    b.box(p.x, 1.1, p.z, 0.22, 0.3, 0.22, "#2a2a2a");
    b.box(p.x, 1.13, p.z, 0.18, 0.24, 0.18, "#ffc060", "glow");
    b.cyl(p.x, 1.4, p.z, 0.16, 0.1, "#2a2a2a", 4, "solid", 0.1);
    b.box(p.x, 1.48, p.z, 0.3, 0.06, 0.3, "#f4f8ff");
  },
  birch(c, p) {
    const b = c.b;
    const h = p.h ?? 7;
    b.cyl(p.x, -0.1, p.z, 0.12, h, "#e8e4dc", 7, "solid", 0.4);
    for (let y = 0.5; y < h * 0.8; y += 0.45) b.box(p.x, y, p.z, 0.2, 0.05, 0.2, "#222", "solid", 0, y * 3);
    for (let i = 0; i < 5; i++)
      b.sphere(p.x + c.r.range(-0.8, 0.8), h * (0.6 + c.r.next() * 0.35), p.z + c.r.range(-0.8, 0.8), 0.6, "#3a3028", 5, "solid", 1.4);
  },
  spruce(c, p) {
    const b = c.b;
    const h = p.h ?? 8;
    b.cyl(p.x, -0.1, p.z, 0.15, h * 0.3, "#3a2a1a", 6);
    for (let i = 0; i < 4; i++) {
      const y = h * (0.15 + i * 0.2);
      const r = h * 0.22 * (1 - i * 0.2);
      b.cyl(p.x, y, p.z, r, h * 0.32, "#1a3324", 7, "solid", 0.05);
      b.cyl(p.x, y + h * 0.18, p.z, r * 0.6, h * 0.08, "#eef4ff", 7, "solid", 0.3);
    }
  },
  stars(c, p) {
    const n = 500;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = c.r.next() * Math.PI * 2;
      const el = 0.15 + c.r.next() * 1.3;
      pos[i * 3] = p.x + Math.cos(a) * Math.cos(el) * 150;
      pos[i * 3 + 1] = Math.sin(el) * 150;
      pos[i * 3 + 2] = p.z + Math.sin(a) * Math.cos(el) * 150;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const m = new THREE.PointsMaterial({ color: "#ffffff", size: 1.6, sizeAttenuation: false });
    c.root.add(new THREE.Points(g, m));
    c.geos.push(g);
    c.materials.push(m);
    const bag = new GeoBag();
    for (let k = 0; k < 3; k++) {
      for (let i = 0; i < 24; i++) {
        const a = -1.2 + i * 0.09 + k * 0.2;
        const x = p.x - 40 + Math.cos(a) * 30 - 30;
        const z = p.z + Math.sin(a) * 60 - 20;
        bag.boxC(x, 38 + Math.sin(i * 0.5 + k) * 4, z, 2, 16 + k * 4, 6, k === 1 ? "#6a3aff" : "#2aff8a", "additive", 0, a);
      }
    }
    const aur = bag.build(mats());
    c.root.add(aur);
    c.anims.push(({ t }) => (aur.position.x = Math.sin(t * 0.1) * 3));
  },
  skiRack(c, p) {
    const b = c.b;
    const w = p.w ?? 5,
      n = p.n ?? 16;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0.1, w, 0.15, 0.4, "#555");
    b.box(0, 1.35, 0.17, w, 0.06, 0.16, "#555");
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + 0.15 + (i / (n - 1)) * (w - 0.3);
      const part = i / n;
      leanSkis(b, x, 0.15, -0.04, 1.6 + part * 0.25, SKI_MODELS[Math.floor(part * SKI_MODELS.length)]);
    }
    b.pop();
  },
  boardRack(c, p) {
    const b = c.b;
    const w = p.w ?? 3,
      n = p.n ?? 8;
    b.push(p.x, 0, p.z, p.yaw);
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + 0.2 + (i / (n - 1)) * (w - 0.4);
      leanBoard(b, x, 0.12, 0.0, BOARD_MODELS[Math.floor((i / n) * BOARD_MODELS.length)]);
    }
    b.box(0, 0, 0.1, w, 0.12, 0.35, "#555");
    b.pop();
  },
  bootWall(c, p) {
    const b = c.b;
    const w = p.w ?? 2.4;
    b.push(p.x, 0, p.z, p.yaw);
    b.as(PLAIN, () => {
      for (let row = 0; row < 5; row++) {
        const y = 0.2 + row * 0.4;
        b.box(0, y, 0, w, 0.04, 0.4, "#8a8e92");
        for (let x = -w / 2 + 0.17; x < w / 2 - 0.1; x += 0.3)
          for (const s of [-1, 1]) skiBoot(b, x + s * 0.06, y + 0.04, 0, BOOT_SHELLS[row % BOOT_SHELLS.length]);
      }
    });
    b.pop();
  },
  helmetShelf(c, p) {
    const b = c.b;
    const w = p.w ?? 3;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0, w, 0.9, 0.4, "#2a5a8a");
    for (let x = -w / 2 + 0.2; x < w / 2 - 0.1; x += 0.35) b.sphere(x, 1.0, 0, 0.13, c.r.pick(BRIGHT), 8, "solid", 0.8);
    b.pop();
  },
  poster(c, p) {
    c.b.push(p.x, p.y ?? 1.6, p.z, p.yaw);
    c.b.box(0, -0.6, 0, 0.9, 1.2, 0.02, "#f4f4f0");
    c.b.pop();
    const [x, z] = wpos(p, 0, -0.015);
    plane(c, viewTexture(c.lay.seed + 7, true), x, (p.y ?? 1.6) + 0.1, z, p.yaw ?? 0, 0.8, 0.8);
    plane(c, signTexture("VISIT LEVI · KÄY LEVILLÄ", "#ffffff", "#1d5fd6", 4), x, (p.y ?? 1.6) - 0.45, z, p.yaw ?? 0, 0.8, 0.2);
  },
  tubeLights(c, p) {
    const b = c.b;
    const w = p.w ?? 8,
      d = p.d ?? 6,
      n = p.n ?? 3;
    for (let i = 0; i < n; i++) {
      const z = p.z - d / 2 + ((i + 0.5) / n) * d;
      for (let x = -w / 2 + 1; x < w / 2; x += 2.4) b.box(p.x + x, (p.y ?? 3) - 0.08, z, 1.8, 0.05, 0.15, "#f4fff8", "glow");
    }
  },
  checkout(c, p) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0, 0.8, 0.9, 2.0, "#3a4a5a");
    b.box(0, 0.9, 0, 0.82, 0.04, 2.02, "#202428");
    b.box(0.2, 0.94, 0.4, 0.3, 0.02, 1.0, "#111");
    b.box(-0.2, 0.94, -0.6, 0.3, 0.25, 0.3, "#2a2a2a");
    b.box(-0.1, 1.19, -0.6, 0.02, 0.2, 0.28, "#3a8a5a", "glow");
    for (let i = 0; i < 6; i++) b.box(0.45, 0.2 + (i % 3) * 0.2, -0.6 + Math.floor(i / 3) * 0.3, 0.1, 0.12, 0.25, c.r.pick(BRIGHT));
    b.pop();
  },
  shelf(c, p) {
    const b = c.b;
    const d = p.d ?? 6;
    const rr = new Rand(p.n ?? 1);
    b.box(p.x, 0, p.z, 0.5, 1.9, d, "#d8dcdf");
    for (const s of [-1, 1])
      for (let y = 0.15; y < 1.9; y += 0.42) {
        b.box(p.x + s * 0.4, y, p.z, 0.32, 0.03, d, "#c0c4c8");
        stockShelf(b, rr, p.s ?? "", p.x + s * 0.54, p.x + s * 0.563, s, y + 0.03, p.z - d / 2 + 0.05, p.z + d / 2 - 0.05);
      }
  },
  fridges(c, p) {
    const b = c.b;
    const w = p.w ?? 8;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0.25, w, 2.1, 0.3, "#e8ecec");
    b.box(0, 0.12, 0.05, w - 0.06, 1.9, 0.1, "#2a3036");
    for (const sx of [-1, 1]) b.box(sx * (w / 2 - 0.03), 0, -0.15, 0.06, 2.1, 0.5, "#e8ecec");
    b.box(0, 0, -0.15, w - 0.12, 0.12, 0.5, "#d0d4d4");
    b.box(0, 2.02, -0.15, w - 0.12, 0.08, 0.5, "#d0d4d4");
    b.box(0, 1.98, -0.4, w - 0.1, 0.1, 0.02, "#ffffff", "glow");
    for (let x = -w / 2 + 0.6; x < w / 2 - 0.3; x += 1.0) {
      b.box(x, 0.15, -0.38, 0.92, 1.8, 0.02, "#d8f0ff", "glass");
      for (let y = 0.3; y < 1.9; y += 0.35)
        for (let k = -0.35; k <= 0.35; k += 0.1) b.cyl(x + k, y, -0.2, 0.033, 0.12, c.r.pick(["#ffd23a", "#2a6fdb", "#e84a4a", "#f4f4f4", "#3ac46a"]), 6);
      b.box(x, 0.12, -0.39, 0.92, 0.03, 0.02, "#a0f0ff", "glow");
    }
    b.pop();
  },
  cart(c, p) {
    const b = c.b;
    b.box(p.x, 0.35, p.z, 0.5, 0.45, 0.8, "#9aa0a6", "glass");
    b.box(p.x, 0.15, p.z, 0.5, 0.03, 0.8, "#9aa0a6");
    b.box(p.x, 0.9, p.z + 0.45, 0.5, 0.04, 0.04, "#d12a2a");
    for (const [x, z] of [
      [-0.2, -0.35],
      [0.2, -0.35],
      [-0.2, 0.35],
      [0.2, 0.35],
    ])
      b.cyl(p.x + x, 0, p.z + z, 0.05, 0.08, "#222", 6);
  },
  partyTable(c, p) {
    const b = c.b;
    const w = p.w ?? 1.8,
      d = p.d ?? 0.8;
    b.box(p.x, 0, p.z, w - 0.1, 0.72, d - 0.1, "#5a3a22");
    b.box(p.x, 0.72, p.z, w, 0.05, d, "#7a5232");
    for (let i = 0; i < 14; i++) {
      const x = p.x - w / 2 + 0.12 + c.r.next() * (w - 0.24);
      const z = p.z - d / 2 + 0.1 + c.r.next() * (d - 0.2);
      if (c.r.chance(0.6)) b.cyl(x, 0.77, z, 0.035, 0.12, c.r.pick(["#ffd23a", "#2a6fdb", "#c8d8e0"]), 6);
      else b.cyl(x, 0.77, z, 0.04, 0.28, c.r.pick(BOTTLES), 6);
    }
    b.cyl(p.x, 0.77, p.z, 0.2, 0.08, "#f4f4f0", 12);
    b.sphere(p.x, 0.85, p.z, 0.14, "#d8a040", 6, "solid", 0.4);
    b.box(p.x + 0.5, 0.77, p.z, 0.3, 0.06, 0.2, "#c83a3a");
  },
  dartboard(c, p) {
    const y = p.y ?? 1.73;
    c.b.push(p.x, y, p.z, p.yaw);
    c.b.box(0, -0.42, 0.0, 0.84, 0.84, 0.03, "#3a2414");
    for (const s of [-1, 1]) c.b.box(s * 0.4, -0.42, -0.06, 0.04, 0.84, 0.1, "#5a3820");
    c.b.cyl(0, 0, -0.03, BOARD_R, 0.04, "#151515", 24, "solid", 1, -Math.PI / 2);
    c.b.pop();
    const [x, z] = wpos(p, 0, -0.072);
    plane(c, dartboardTexture(), x, y, z, p.yaw ?? 0, BOARD_R * 2, BOARD_R * 2, { transparent: true, lit: true });
  },
  oche(c, p) {
    c.b.box(p.x, 0, p.z, p.w ?? 0.7, 0.012, 0.05, "#e8e8e0");
  },
  armTable(c, p) {
    PROPS.table(c, p);
    const b = c.b;
    for (const s of [-1, 1]) {
      b.cyl(p.x + s * 0.26, 0.77, p.z - 0.18, 0.05, 0.03, "#c83a3a", 8);
      b.cyl(p.x + s * 0.3, 0.77, p.z + 0.25, 0.012, 0.12, "#bbb", 5);
    }
  },
  stereo(c, p) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0, 0.9, 0.6, 0.45, "#3a2a1a");
    b.box(0, 0.6, 0, 0.5, 0.15, 0.35, "#222");
    b.box(0, 0.65, -0.18, 0.3, 0.04, 0.01, "#36ff7a", "glow");
    for (const s of [-1, 1]) {
      b.box(s * 0.32, 0.6, 0, 0.25, 0.7, 0.3, "#111");
      b.cyl(s * 0.32, 0.95, -0.15, 0.08, 0.02, "#444", 10, "solid", 1, Math.PI / 2);
    }
    b.pop();
  },
};

const VENUE_PROPS: Record<string, PropFn> = {
  longTable(c, p) {
    const b = c.b;
    const w = p.w ?? 2.4,
      d = p.d ?? 0.8,
      col = p.c ?? "#7a5230";
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0.72, 0, w, 0.05, d, col);
    for (const s of [-1, 1]) {
      b.box(s * (w / 2 - 0.3), 0, 0, 0.08, 0.72, d - 0.2, shade(col, 0.7));
      b.box(s * (w / 2 - 0.3), 0.05, 0, 0.1, 0.06, d - 0.1, shade(col, 0.6));
    }
    for (let x = -w / 2 + 0.35; x < w / 2 - 0.2; x += 0.45 + c.r.next() * 0.3) {
      const z = (c.r.chance(0.5) ? 1 : -1) * 0.2;
      b.cyl(x, 0.77, z, 0.04, 0.15, "#cfe6f0", 6, "glass");
      b.cyl(x, 0.78, z, 0.035, 0.08 + c.r.next() * 0.05, "#d9961a", 6);
    }
    b.pop();
  },
  booth(c, p) {
    const b = c.b;
    const w = p.w ?? 1.2,
      wood = p.c ?? "#4e3220",
      cush = p.c2 ?? "#2a1a10";
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0.72, 0, w - 0.1, 0.05, 0.7, shade(wood, 1.15));
    b.box(0, 0, 0, 0.12, 0.72, 0.12, shade(wood, 0.6));
    for (const s of [-1, 1]) {
      b.box(0, 0, s * 0.62, w, 0.4, 0.45, shade(wood, 0.85));
      b.box(0, 0.4, s * 0.62, w - 0.06, 0.06, 0.42, cush);
      b.box(0, 0, s * 0.93, w, 1.25, 0.1, wood);
      b.box(0, 1.25, s * 0.93, w + 0.04, 0.05, 0.14, shade(wood, 0.7));
    }
    b.pop();
  },
  bootRow(c, p) {
    const b = c.b;
    const w = p.w ?? 2,
      n = p.n ?? 5;
    b.push(p.x, 0, p.z, p.yaw);
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + (i + 0.5) * (w / n);
      const col = c.r.pick(["#111111", "#f0f0f0", "#d62828", "#2a6fdb", "#ffd23a", "#3a3a3a"]);
      for (const s of [-1, 1]) {
        b.box(x + s * 0.07, 0, -0.02, 0.11, 0.07, 0.3, "#222");
        b.box(x + s * 0.07, 0.07, 0.02, 0.12, 0.3, 0.2, col);
        b.box(x + s * 0.07, 0.2, -0.085, 0.13, 0.02, 0.03, "#c0c4c8");
      }
    }
    b.box(0, 1.45, 0.05, w, 0.04, 0.26, "#5a3a22");
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + (i + 0.5) * (w / n);
      b.sphere(x, 1.6, 0.05, 0.14, c.r.pick(BRIGHT), 8, "solid", 0.85);
      b.box(x, 1.58, -0.08, 0.2, 0.06, 0.03, c.r.pick(["#ff7a1a", "#2fb3e8", "#c8c8d8"]), "glow");
    }
    b.pop();
  },
  barrel(c, p) {
    const b = c.b;
    const y = p.y ?? 0;
    b.cyl(p.x, y, p.z, 0.36, 0.9, "#6a4424", 12, "solid", 0.92);
    for (const k of [0.1, 0.45, 0.8]) b.cyl(p.x, y + k, p.z, 0.375, 0.04, "#2a2a2a", 12);
    b.cyl(p.x + 0.0, y + 0.3, p.z + 0.36, 0.03, 0.08, "#b08a40", 6, "solid", 1, Math.PI / 2);
  },
  lyricScreen(c, p) {
    const b = c.b;
    const w = p.w ?? 3,
      h = p.h ?? 1.5;
    b.push(p.x, p.y ?? 1.2, p.z, p.yaw);
    b.box(0, 0, 0.02, w + 0.16, h + 0.16, 0.06, "#0a0a10");
    b.box(0, -0.04, 0.0, w + 0.24, 0.04, 0.04, "#2fd6ff", "glow");
    b.box(0, h + 0.16, 0.0, w + 0.24, 0.04, 0.04, "#2fd6ff", "glow");
    b.pop();
  },
  monitor(c, p) {
    const b = c.b;
    b.push(p.x, p.y ?? 0, p.z, p.yaw);
    b.box(0, 0, 0, 0.9, 0.32, 0.45, "#151515", "solid", -0.35);
    b.box(0, 0.2, -0.16, 0.7, 0.16, 0.02, "#3a6aff", "glow", -0.35);
    b.pop();
  },
  stageLights(c, p) {
    const b = c.b;
    const w = p.w ?? 4,
      y = p.y ?? 3.4;
    b.box(p.x, y - 0.12, p.z, w, 0.1, 0.1, "#333");
    const cols = ["#ff3fa4", "#2fd6ff", "#ffd23a", "#9a4bff", "#36ff7a"];
    for (let i = 0; i < 5; i++) {
      const x = p.x - w / 2 + 0.3 + i * ((w - 0.6) / 4);
      b.cyl(x, y - 0.42, p.z, 0.09, 0.28, "#1a1a1a", 8);
      b.cyl(x, y - 0.44, p.z, 0.075, 0.02, cols[i], 8, "glow");
    }
  },
  songbook(c, p) {
    const b = c.b;
    const y = p.y ?? 0.76;
    b.box(p.x, y, p.z, 0.32, 0.06, 0.42, "#1a1a2a");
    b.box(p.x, y + 0.06, p.z, 0.26, 0.01, 0.36, "#ff3fa4", "glow");
    b.box(p.x + 0.25, y, p.z + 0.1, 0.12, 0.02, 0.08, "#f0f0f0");
  },
  ledge(c, p) {
    const b = c.b;
    const w = p.w ?? 3;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 1.02, 0, w, 0.05, 0.42, p.c ?? "#d8d0c0");
    b.box(0, 0, 0.15, w, 1.02, 0.08, shade(p.c ?? "#d8d0c0", 0.7));
    for (let x = -w / 2 + 0.4; x < w / 2; x += 0.9) b.box(x, 1.07, -0.05, 0.12, 0.002, 0.12, "#f4f4f4");
    b.pop();
  },
  grill(c, p) {
    const b = c.b;
    const w = p.w ?? 3;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0, w, 0.9, 0.7, "#b8bcc0");
    for (const s of [0, 1]) {
      const x = -w / 2 + 0.3 + s * 0.32;
      b.box(x, 0.9, -0.05, 0.28, 0.02, 0.4, "#c8a040");
      b.box(x, 0.92, -0.32, 0.04, 0.04, 0.2, "#222");
    }
    b.box(0, 0.9, 0, Math.min(1.2, w - 1.4), 0.04, 0.55, "#2a2a2a");
    for (let i = 0; i < 4; i++) b.cyl(-0.35 + i * 0.24, 0.94, -0.05 + (i % 2) * 0.15, 0.07, 0.025, "#6a3a1e", 8);
    for (let i = 0; i < 4; i++) b.cyl(w / 2 - 0.45, 0.98, -0.18 + i * 0.1, 0.022, 0.4, "#b8562a", 6, "solid", 1, 0, Math.PI / 2);
    b.box(w / 2 - 0.45, 0.9, 0, 0.5, 0.05, 0.5, "#c0c4c8");
    b.box(0, 1.85, 0.05, w, 0.45, 0.6, "#c8ccd0");
    b.box(0, 1.83, -0.2, w - 0.2, 0.03, 0.04, "#ffe8b0", "glow");
    b.pop();
  },
  pizzaOven(c, p) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    b.as(STONE, () => b.box(0, 0, 0, 1.4, 0.9, 1.1, "#8a5a3a"));
    b.sphere(0, 0.9, 0.05, 0.7, "#b0563a", 12, "solid", 0.65);
    b.box(0, 0.95, -0.5, 0.5, 0.28, 0.12, "#ff7a2a", "glow");
    b.cyl(0.35, 1.25, 0.25, 0.1, 0.9, "#555", 8);
    b.pop();
  },
  hotCase(c, p) {
    const b = c.b;
    b.push(p.x, p.y ?? 1.05, p.z, p.yaw);
    b.box(0, 0, 0, 0.9, 0.04, 0.45, "#c0c4c8");
    b.box(0, 0.04, 0, 0.9, 0.36, 0.45, "#ffe0a0", "glass");
    for (let i = 0; i < 5; i++) b.box(-0.32 + i * 0.16, 0.06, 0, 0.12, 0.06, 0.2, i % 2 ? "#c8843a" : "#a8602a");
    b.box(0, 0.38, 0, 0.86, 0.02, 0.4, "#ffcf6a", "glow");
    b.pop();
  },
  slotMachine(c, p) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0, 0.6, 1.0, 0.5, "#1a1a2a");
    b.box(0, 1.0, 0.05, 0.6, 0.6, 0.4, "#2a2a4a");
    b.box(0, 1.15, -0.16, 0.48, 0.34, 0.02, "#ffd23a", "glow");
    for (let i = 0; i < 3; i++) b.box(-0.15 + i * 0.15, 1.2, -0.175, 0.1, 0.22, 0.01, c.r.pick(["#e8412c", "#3ac46a", "#2fb3e8"]), "glow");
    b.box(0, 1.6, 0.05, 0.62, 0.12, 0.42, "#e8412c", "glow");
    b.box(0, 0.955, -0.22, 0.5, 0.05, 0.1, "#c0c4c8");
    b.cyl(0.33, 1.05, 0, 0.02, 0.35, "#c0c4c8", 6);
    b.sphere(0.33, 1.42, 0, 0.045, "#e8412c", 6);
    b.pop();
  },
  pantti(c, p) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0, 0.9, 1.9, 0.6, "#e8ecec");
    b.box(0, 1.0, -0.31, 0.22, 0.22, 0.02, "#111");
    b.box(0, 1.35, -0.31, 0.5, 0.22, 0.02, "#3ac46a", "glow");
    b.box(0, 1.65, -0.31, 0.8, 0.12, 0.02, "#2a6fdb");
    b.pop();
  },
};

Object.assign(VENUE_PROPS, {
  crabTank(c: Ctx, p: Prop) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0, 1.8, 0.7, 0.8, "#2a2a30");
    b.box(0, 0.7, 0, 1.7, 0.08, 0.7, "#d8c8a0");
    b.box(0, 0.78, 0, 1.7, 0.85, 0.7, "#3a8ac8", "glass");
    for (let i = 0; i < 3; i++) {
      const x = -0.55 + i * 0.55,
        z = i % 2 ? 0.12 : -0.1;
      b.sphere(x, 0.86, z, 0.14, "#c8402a", 8, "solid", 0.45);
      for (let k = -2; k <= 2; k++) if (k) b.box(x + k * 0.09, 0.8, z, 0.03, 0.03, 0.42, "#a8301e", "solid", 0, k * 0.25);
    }
    b.box(0, 1.63, 0, 1.8, 0.1, 0.8, "#2a2a30");
    b.box(0, 1.6, -0.41, 1.7, 0.03, 0.02, "#9ae0ff", "glow");
    for (let i = 0; i < 5; i++) b.sphere(-0.7 + i * 0.35, 1.0 + (i % 3) * 0.2, 0.2, 0.025, "#e8f6ff", 4, "glass");
    b.pop();
  },
  fishNet(c: Ctx, p: Prop) {
    const b = c.b;
    const w = p.w ?? 2,
      hh = 1.0;
    b.push(p.x, p.y ?? 1.6, p.z, p.yaw);
    for (let x = -w / 2; x <= w / 2 + 1e-3; x += 0.2) b.box(x, -hh / 2, -0.02, 0.012, hh, 0.012, "#c8b890");
    for (let y = -hh / 2; y <= hh / 2 + 1e-3; y += 0.2) b.box(0, y, -0.02, w, 0.012, 0.012, "#c8b890");
    for (let x = -w / 2 + 0.2; x < w / 2; x += 0.45) b.sphere(x, hh / 2, -0.05, 0.06, c.r.pick(["#e8412c", "#f0f0f0", "#ffd23a"]), 6);
    b.box(w / 2 - 0.3, -hh / 2 - 0.25, -0.06, 0.28, 0.28, 0.05, "#f0f0f0");
    b.box(w / 2 - 0.3, -hh / 2 - 0.25, -0.09, 0.14, 0.14, 0.02, "#e8412c");
    b.pop();
  },
  paperLantern(c: Ctx, p: Prop) {
    const b = c.b;
    const top = p.y ?? 3;
    b.box(p.x, top - 0.6, p.z, 0.01, 0.6, 0.01, "#222");
    b.cyl(p.x, top - 0.66, p.z, 0.08, 0.06, "#111", 8);
    b.sphere(p.x, top - 0.9, p.z, 0.22, "#ff3a2a", 10, "glow", 1.25);
    b.cyl(p.x, top - 1.2, p.z, 0.08, 0.05, "#111", 8);
    b.box(p.x, top - 1.35, p.z, 0.02, 0.15, 0.02, "#ffd23a");
  },
  noren(c: Ctx, p: Prop) {
    const b = c.b;
    const w = p.w ?? 2.4,
      top = p.y ?? 2;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, top, 0, w + 0.1, 0.04, 0.04, "#3a2416");
    for (let i = 0; i < 4; i++) b.box(-w / 2 + w / 8 + (i * w) / 4, top - 0.45, 0.0, w / 4 - 0.04, 0.45, 0.01, i % 2 ? "#1a2a5a" : "#22346a");
    b.box(0, top - 0.25, -0.01, 0.3, 0.12, 0.01, "#f4f0e0");
    b.pop();
  },
  backPanel(c: Ctx, p: Prop) {
    const b = c.b;
    const w = p.w ?? 2,
      hh = p.h ?? 2.2;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0, w + 0.1, hh, 0.05, p.c ?? "#4a2e1a");
    for (let x = -w / 2 + 0.3; x < w / 2; x += 0.6) b.box(x, 0.15, -0.03, 0.5, hh - 0.4, 0.02, shade(p.c ?? "#4a2e1a", 1.2));
    b.box(0, hh, 0, w + 0.16, 0.06, 0.12, "#c9a25a");
    b.pop();
  },
} as Record<string, PropFn>);

function lasers(c: Ctx, p: Prop): void {
  const bag = new GeoBag();
  const n = p.n ?? 10;
  const cols = ["#36ff7a", "#36ff7a", "#ff2fae", "#2fd6ff"];
  for (let i = 0; i < n; i++) {
    const a = -0.9 + (i / (n - 1)) * 1.8;
    bag.geo(laserBeam(), 0, 0, 0, cols[i % cols.length], "additive", a);
  }
  const grp = new THREE.Group();
  grp.position.set(p.x, p.y ?? 3, p.z);
  grp.rotation.y = p.yaw ?? 0;
  grp.add(bag.build(mats()));
  c.root.add(grp);
  c.b.box(p.x, (p.y ?? 3) - 0.1, p.z, 0.3, 0.2, 0.3, "#222");
  const base = p.yaw ?? 0;
  c.anims.push(({ lampT: t, beat }) => {
    grp.rotation.y = base + Math.sin(t * 0.6) * 0.5;
    grp.rotation.x = 0.35 + Math.sin(t * 1.3) * 0.2;
    grp.visible = beat > 0.25 || Math.floor(t * 4) % 3 !== 0;
  });
}
let _beam: THREE.BufferGeometry | null = null;
function laserBeam(): THREE.BufferGeometry {
  if (!_beam) {
    _beam = new THREE.BoxGeometry(0.02, 0.02, 9);
    _beam.translate(0, 0, -4.5);
  }
  return _beam;
}
VENUE_PROPS.lasers = lasers;

export function buildInterior(plan: InteriorLayout): BuiltInterior {
  const lay = artValue("roomPlan", plan);
  const root = new THREE.Group();
  root.name = "interior-" + lay.id;
  const c: Ctx = { b: new GeoBag(), root, anims: [], r: new Rand(lay.seed ^ 0x5bd1e995), lay, textures: [], materials: [], geos: [] };
  for (const rm of lay.rooms) shell(c, rm);
  if (lay.rooms.some((r) => r.outdoor)) {
    const ins = lay.rooms.filter((r) => !r.outdoor);
    const x0 = Math.min(...ins.map((r) => r.x0)) - 0.4,
      x1 = Math.max(...ins.map((r) => r.x1)) + 0.4;
    const z0 = Math.min(...ins.map((r) => r.z0)) - 0.4,
      z1 = Math.max(...ins.map((r) => r.z1)) + 0.4;
    const top = Math.max(...ins.map((r) => r.h)) + 0.1;
    const cx = (x0 + x1) / 2,
      w = x1 - x0,
      d = z1 - z0;
    c.b.box(cx, top, (z0 + z1) / 2, w, 0.25, d, "#3a2416");
    for (const s of [-1, 1]) c.b.box(cx + s * w * 0.25, top + 0.2 + w * 0.12, (z0 + z1) / 2, w * 0.58, 0.18, d + 0.3, "#f4f8ff", "solid", 0, 0, -s * 0.45);
  }
  contactShade(c);
  for (const p of lay.props) {
    const fn =
      PROPS[p.t] ?? VENUE_PROPS[p.t] ?? CLUB_PROPS[p.t] ?? TUIKKU_PROPS[p.t] ?? MEET_PROPS[p.t] ?? AIRPORT_PROPS[p.t] ?? HUT_PROPS[p.t] ?? KEEPSAKES[p.t];
    if (fn) fn(c, p);
  }
  root.add(c.b.build(mats()));
  const doors = swingDoors(c);

  const lights: BuiltInterior["lights"] = [];
  for (let i = 0; i < ROOM_LIGHTS; i++) {
    const d = lay.lights[i];
    const L = new THREE.PointLight(d?.color ?? "#ffffff", d ? d.i : 0, d?.dist ?? 1, 1.2);
    if (d) L.position.set(d.x, d.y, d.z);
    root.add(L);
    lights.push({ light: L, base: d ? d.i : 0, fx: d?.fx, color: new THREE.Color(d?.color ?? "#fff"), phase: i * 1.7 });
  }
  const hemi = new THREE.HemisphereLight(lay.hemi.sky, lay.hemi.ground, lay.hemi.i);
  root.add(hemi);
  return {
    root,
    background: lay.background,
    anims: c.anims,
    doors,
    lights,
    dispose() {
      root.traverse((o) => {
        if (o instanceof THREE.Mesh && o.name.startsWith("interior-")) o.geometry.dispose();
      });
      for (const t of c.textures) t.dispose();
      for (const m of c.materials) m.dispose();
      for (const g of c.geos) g.dispose();
    },
  };
}
