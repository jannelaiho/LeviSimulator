/**
 * Builds the three.js scene for an InteriorLayout: room shells (floors, walls with door / hatch
 * openings, log grooves, ceilings, beams), all props merged into a few meshes, a handful of textured
 * planes (signs, TV, windows, menu board) and small animated objects (fire, LED floor, club beams).
 */
import * as THREE from "three";
import { GeoBag, LedWall, menuTexture, signTexture, SkiTv, viewTexture, type MatClass } from "./geo";
import { Rand, type InteriorLayout, type Prop, type Room } from "./layout";
import { styleMenu, ITEMS } from "../sim/items"; // (venues) menus by establishment style
import { STYLE_COPY } from "../sim/venueStyle"; // (venues)
import { BOARD_R, dartboardTexture } from "./dartboard"; // (bargames)
import { CLUB_COPY, type ClubConcept } from "../sim/clubs"; // (clubs)
import { CLUB_PROPS } from "./clubProps"; // (clubs) disco floor, mirror-ball specks, strobes, haze, gondola, ice bar...
import { TUIKKU_PROPS } from "./tuikku"; // (tuikku) panorama view, glass walls, rafters, food line
import { MEET_PROPS } from "./meetroom"; // (meetroom) table + speakerphone, wall screen, whiteboard, flip chart, coffee corner
import type { VenueKind } from "../types";

export interface AnimCtx {
  t: number;
  dt: number;
  /** 0..1 pulse on the music beat */
  beat: number;
  /** current music bpm-based phase helper */
  bar: number;
}
export type Animator = (c: AnimCtx) => void;

/** (saunaseat) a hinged door leaf driven by the interior system (open 0 = shut .. 1 = swung 90°) */
export interface SwingDoor {
  x: number;
  z: number;
  axis: "x" | "z";
  pivot: THREE.Object3D;
  /** rotation.y at open = 1 */
  full: number;
  open: number;
  /** seconds someone has been standing in the doorway */
  held: number;
  nagT: number;
}

export interface BuiltInterior {
  root: THREE.Group;
  anims: Animator[];
  /** (saunaseat) hinged doors (Opening.swing) */
  doors: SwingDoor[];
  lights: { light: THREE.PointLight; base: number; fx?: string; color: THREE.Color; phase: number }[];
  dispose(): void;
}

const WALL_T = 0.12;
export const shade = (c: string, k: number) => "#" + new THREE.Color(c).multiplyScalar(k).getHexString();

let sharedMats: Record<MatClass, THREE.Material> | null = null;
export function mats(): Record<MatClass, THREE.Material> {
  // (clubs) exported for clubProps.ts
  if (!sharedMats) {
    sharedMats = {
      solid: new THREE.MeshLambertMaterial({ vertexColors: true }),
      glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
      glass: new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.35, depthWrite: false }),
      additive: new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    };
  }
  return sharedMats;
}

export interface Ctx {
  // (clubs) exported for clubProps.ts
  b: GeoBag;
  root: THREE.Group;
  anims: Animator[];
  r: Rand;
  lay: InteriorLayout;
  textures: THREE.Texture[];
  materials: THREE.Material[];
  geos: THREE.BufferGeometry[];
}

/** Textured plane facing the prop's yaw (front = local -z). */
export function plane(
  c: Ctx,
  map: THREE.Texture,
  x: number,
  y: number,
  z: number,
  yaw: number,
  w: number,
  h: number,
  opts: { transparent?: boolean; additive?: boolean; lit?: boolean } = {},
): THREE.Mesh {
  const g = new THREE.PlaneGeometry(w, h);
  const m = opts.lit
    ? new THREE.MeshLambertMaterial({ map, transparent: !!opts.transparent })
    : new THREE.MeshBasicMaterial({
        map,
        transparent: !!opts.transparent || !!opts.additive,
        depthWrite: !opts.additive && !opts.transparent,
        blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      });
  const mesh = new THREE.Mesh(g, m);
  mesh.position.set(x, y, z);
  mesh.rotation.y = yaw + Math.PI;
  c.root.add(mesh);
  c.textures.push(map);
  c.materials.push(m);
  c.geos.push(g);
  return mesh;
}
/** World position of a local offset in a prop frame. */
export function wpos(p: Prop, lx: number, lz: number): [number, number] {
  // (clubs) exported
  const yaw = p.yaw ?? 0;
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  return [p.x + lx * c + lz * s, p.z - lx * s + lz * c];
}

// ------------------------------------------------------------------ room shells
function shell(c: Ctx, rm: Room): void {
  const b = c.b;
  const { x0, z0, x1, z1, h } = rm;
  const w = x1 - x0;
  const d = z1 - z0;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  // floor
  if (rm.outdoor) {
    b.box(cx, -0.3, cz, w + 30, 0.3, d + 30, rm.floor);
    for (let i = 0; i < 26; i++)
      b.sphere(x0 - 8 + c.r.next() * (w + 16), -0.05, z0 - 8 + c.r.next() * (d + 16), 0.6 + c.r.next() * 1.4, "#f4f8ff", 7, "solid", 0.25);
    return;
  }
  b.box(cx, -0.12, cz, w + WALL_T * 2, 0.12, d + WALL_T * 2, shade(rm.floor, 0.8));
  if (rm.floor === "#cfd6d8" || rm.name === "Toilets" || rm.name === "Kitchen" || rm.name === "Shop" || rm.name === "Grilli") {
    // (venues) Grilli: fast-food / kiosk tiles
    // tiles
    const t = rm.name === "Shop" ? 1.0 : 0.5;
    for (let x = x0; x < x1 - 1e-3; x += t)
      for (let z = z0; z < z1 - 1e-3; z += t) {
        const odd = (Math.round((x - x0) / t) + Math.round((z - z0) / t)) & 1;
        b.box(
          x + Math.min(t, x1 - x) / 2,
          -0.01,
          z + Math.min(t, z1 - z) / 2,
          Math.min(t, x1 - x) - 0.015,
          0.012,
          Math.min(t, z1 - z) - 0.015,
          odd ? shade(rm.floor, 0.9) : rm.floor,
        );
      }
  } else if (rm.name !== "Club") {
    // planks along z
    const pw = 0.22;
    let i = 0;
    for (let x = x0; x < x1 - 1e-3; x += pw, i++) {
      const k = 0.88 + (((i * 7919) % 13) / 13) * 0.24;
      b.box(x + Math.min(pw, x1 - x) / 2, -0.01, cz, Math.min(pw, x1 - x) - 0.012, 0.012, d, shade(rm.floor, k));
    }
  } else b.box(cx, -0.01, cz, w, 0.012, d, rm.floor);
  // ceiling + beams
  b.box(cx, h, cz, w + WALL_T * 2, 0.1, d + WALL_T * 2, rm.ceil);
  if (rm.logs) for (let x = x0 + 1.2; x < x1 - 0.5; x += 1.8) b.box(x, h - 0.22, cz, 0.2, 0.22, d, shade(rm.ceil, 0.75));

  // walls with openings
  const edges: { axis: "x" | "z"; at: number; a: number; bnd: number; out: number }[] = [
    { axis: "x", at: z0, a: x0 - WALL_T, bnd: x1 + WALL_T, out: -1 },
    { axis: "x", at: z1, a: x0 - WALL_T, bnd: x1 + WALL_T, out: 1 },
    { axis: "z", at: x0, a: z0, bnd: z1, out: -1 },
    { axis: "z", at: x1, a: z0, bnd: z1, out: 1 },
  ];
  for (const e of edges) {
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
      const off = e.at + (e.out * WALL_T) / 2;
      if (e.axis === "x") b.box(m, y0, off, L, y1 - y0, WALL_T, rm.wall);
      else b.box(off, y0, m, WALL_T, y1 - y0, L, rm.wall);
      if (!decor) return;
      const inner = e.at - e.out * 0.012;
      // log grooves / panel lines
      if (rm.logs) {
        const groove = shade(rm.wall, 0.62);
        for (let y = Math.ceil(y0 / 0.27) * 0.27; y < y1 - 0.05; y += 0.27) {
          if (e.axis === "x") b.box(m, y, inner, L, 0.03, 0.02, groove);
          else b.box(inner, y, m, 0.02, 0.03, L, groove);
        }
      } else if (y0 < 0.01) {
        // wainscoting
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
      // frame
      const fr = rm.logs ? shade(rm.wall, 0.55) : "#5a4a3a";
      const fd = WALL_T + 0.06;
      const off = e.at + (e.out * WALL_T) / 2;
      const post = (s: number) => (e.axis === "x" ? b.box(s, o.y0, off, 0.08, o.y1 - o.y0, fd, fr) : b.box(off, o.y0, s, fd, o.y1 - o.y0, 0.08, fr));
      post(g0 + 0.04);
      post(g1 - 0.04);
      if (e.axis === "x") b.box(oc, o.y1 - 0.02, off, o.w, 0.1, fd, fr);
      else b.box(off, o.y1 - 0.02, oc, fd, 0.1, o.w, fr);
      if (!o.walk) {
        if (e.axis === "x") b.box(oc, o.y0 - 0.05, off, o.w + 0.1, 0.06, fd + 0.2, fr);
        else b.box(off, o.y0 - 0.05, oc, fd + 0.2, 0.06, o.w + 0.1, fr);
      }
      // door leaf (only once: from the room the door's normal points into)
      if (o.walk && o.color && !o.swing && rm === roomOwning(c.lay, o)) {
        // (saunaseat) swing doors: swingDoors()
        if (o.exit) {
          // closed double door with frosty windows
          for (const s of [-1, 1]) {
            const lw = o.w / 2 - 0.04;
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
          // open leaf swung against the wall
          const lw = o.w - 0.08;
          if (e.axis === "x") b.box(g0 + 0.06, 0.01, e.at - e.out * (lw / 2 + 0.05), 0.05, 2.1, lw, o.color);
          else b.box(e.at - e.out * (lw / 2 + 0.05), 0.01, g0 + 0.06, lw, 2.1, 0.05, o.color);
        }
      }
    }
    seg(cur, e.bnd, 0, h, true);
  }
}
/** (saunaseat) hinged leaves for Opening.swing doors: a pivot at the hinge post, the leaf (planks, handle) closed in the wall */
function swingDoors(c: Ctx): SwingDoor[] {
  const out: SwingDoor[] = [];
  for (const o of c.lay.openings) {
    if (!o.swing || !o.walk) continue;
    const lw = o.w - 0.1;
    const color = o.color ?? "#8a5a30";
    const b = new GeoBag();
    // local frame: hinge at the origin, the leaf runs along +x, 2.08 m tall, 5 cm thick
    b.box(lw / 2, 0.02, 0, lw, 2.06, 0.05, color);
    for (let i = 1; i < 5; i++) b.box((lw * i) / 5, 0.04, 0.026, 0.012, 2.0, 0.006, shade(color, 0.7)); // plank seams
    for (const s of [-1, 1]) b.box(lw - 0.1, 0.95, s * 0.05, 0.05, 0.22, 0.04, "#5a3418"); // wooden handle both sides
    b.box(lw * 0.55, 1.45, 0, lw * 0.4, 0.5, 0.055, "#d8a868", "glow"); // small warm window
    const mesh = b.build(mats());
    mesh.name = "interior-swingdoor";
    const pivot = new THREE.Group();
    pivot.add(mesh);
    const h0 = (o.axis === "x" ? o.x : o.z) - o.w / 2 + 0.05;
    // rotating local +x by θ gives (cos θ, -sin θ): axis "x" (wall along x) leaf +x from the hinge; axis "z" base yaw π/2
    // turns it to -z (hinge at the high end). Either way base - swing·π/2 swings it toward +z / +x for swing = 1.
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
  // the first room whose boundary contains the opening
  return lay.rooms.find((r) => !r.outdoor && o.x >= r.x0 - 0.05 && o.x <= r.x1 + 0.05 && o.z >= r.z0 - 0.05 && o.z <= r.z1 + 0.05);
}

// ------------------------------------------------------------------ props
type PropFn = (c: Ctx, p: Prop) => void;
const BOTTLES = ["#2f6b2a", "#8a5a1a", "#c8d8e0", "#6a1a1a", "#1a3a6a", "#d8b040", "#3a3a3a"];
const BRIGHT = ["#e8412c", "#ff7a1a", "#ffd23a", "#2fb3e8", "#1d5fd6", "#3ac46a", "#c42a7a", "#7a3ad6", "#f2f2f2", "#16a6a0", "#ff4f8b"];

function chairGeo(b: GeoBag, color: string, fur: boolean, arm = false): void {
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
  if (fur) {
    b.sphere(0, 0.5, 0.0, 0.25, "#ece6da", 7, "solid", 0.25);
    b.sphere(0, 0.74, 0.19, 0.24, "#ddd5c6", 7, "solid", 0.9);
  }
}

const PROPS: Record<string, PropFn> = {
  // ---- live band instruments (interiors/arena.ts): local frame of the musician, front = -z
  guitar(c, p) {
    const b = c.b;
    const bass = p.s === "bass";
    b.push(p.x, p.y ?? 0, p.z, p.yaw ?? 0);
    b.boxC(0.04, 1.0, -0.21, 0.34, bass ? 0.44 : 0.4, 0.08, p.c ?? "#c8202a", "solid", 0, 0, -0.5);
    b.boxC(-0.02, 1.0, -0.26, 0.1, 0.1, 0.01, "#111");
    b.boxC(-0.34, 1.2, -0.23, bass ? 0.8 : 0.62, 0.05, 0.035, "#5a3418", "solid", 0, 0, -0.45);
    b.boxC(bass ? -0.72 : -0.64, bass ? 1.38 : 1.34, -0.23, 0.14, 0.07, 0.04, "#222", "solid", 0, 0, -0.45);
    b.box(0.25, 0.55, -0.1, 0.05, 0.7, 0.03, "#222", "solid", 0.3, 0, 0.6); // strap
    b.pop();
    // amp behind the player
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
    b.box(0, 0, 0.3, 2.2, 0.06, 2.0, "#2a2a30"); // riser carpet
    b.cyl(0, 0.36, -0.22, 0.34, 0.45, red, 16, "solid", 1, Math.PI / 2);
    b.cyl(0, 0.36, -0.24, 0.31, 0.02, "#f2f2f2", 16, "solid", 1, Math.PI / 2);
    for (const sx of [-0.2, 0.2]) b.cyl(sx, 0.78, 0.05, 0.13, 0.17, red, 12);
    b.cyl(0.4, 0.06, 0.5, 0.015, 0.55, chrome, 5);
    b.cyl(0.4, 0.6, 0.5, 0.17, 0.13, "#e8e8e8", 12);
    b.cyl(-0.5, 0.06, 0.45, 0.2, 0.5, red, 14);
    for (const [cx, cz, ch] of [
      [0.7, 0.05, 1.2],
      [-0.65, -0.05, 1.3],
      [0.55, 0.6, 0.9],
    ] as const) {
      b.cyl(cx, 0.06, cz, 0.015, ch, chrome, 5);
      b.cyl(cx, ch + 0.06, cz, 0.24, 0.012, brass, 14, "solid", 0.2);
    }
    b.cyl(0, 0.06, 0.88, 0.17, 0.44, "#1a1a1a", 10); // throne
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
    // vertical boards on the customer side
    for (let x = -w / 2 + 0.15; x < w / 2; x += 0.3) b.box(x, 0.05, d / 2 - 0.08, 0.02, h - 0.2, 0.02, shade(p.c ?? "#6a3f22", 0.75));
    b.box(0, h - 0.06, 0.04, w + 0.1, 0.07, d + 0.12, p.c2 ?? "#3b2414");
    b.box(0, 0.12, d / 2 + 0.08, w, 0.05, 0.05, "#b08a40"); // foot rail
    if (p.c2 && p.c2.startsWith("#ff")) b.box(0, h - 0.14, d / 2 + 0.03, w, 0.03, 0.02, p.c2, "glow");
    b.pop();
  },
  backbar(c, p) {
    const b = c.b;
    const w = p.w ?? 3;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0, w, 0.95, 0.45, shade(p.c2 ?? "#3b2414", 1.2));
    b.box(0, 1.25, 0.18, w, 1.0, 0.04, "#7e95a8", "glow"); // mirror (bright)
    b.box(0, 1.25, 0.16, w * 0.98, 0.96, 0.02, "#2e3842");
    for (const y of [1.25, 1.65, 2.05]) {
      b.box(0, y, 0.02, w, 0.04, 0.3, p.c2 ?? "#3b2414");
      for (let x = -w / 2 + 0.12; x < w / 2 - 0.08; x += 0.13 + c.r.next() * 0.06) {
        const bh = 0.2 + c.r.next() * 0.14;
        const col = c.r.pick(BOTTLES);
        b.cyl(x, y + 0.04, 0.02, 0.035, bh * 0.7, col, 6);
        b.cyl(x, y + 0.04 + bh * 0.7, 0.02, 0.015, bh * 0.3, col, 5);
      }
    }
    // glasses on the lower shelf
    for (let x = -w / 2 + 0.2; x < w / 2 - 0.2; x += 0.16) b.cyl(x, 0.95, -0.05, 0.035, 0.12, "#cfe6f0", 6, "glass");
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
    const top = p.y ?? 3;
    b.box(p.x, top - 0.9, p.z, 0.01, 0.9, 0.01, "#222");
    b.cyl(p.x, top - 1.05, p.z, 0.2, 0.18, "#2a2a2a", 10, "solid", 0.25);
    b.sphere(p.x, top - 1.05, p.z, 0.07, p.c ?? "#ffcf80", 6, "glow");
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
    b.sphere(p.x, y + 1.55, p.z - 0.05, 0.045, "#333", 6);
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
  rug(c, p) {
    const b = c.b;
    const w = p.w ?? 2,
      d = p.d ?? 1.5;
    b.box(p.x, 0, p.z, w, 0.015, d, p.c ?? "#7a2a22");
    b.box(p.x, 0.001, p.z, w - 0.3, 0.016, d - 0.3, p.c2 ?? "#e8c27a");
    b.box(p.x, 0.002, p.z, w - 0.5, 0.017, d - 0.5, p.c ?? "#7a2a22");
    for (let i = 0; i < 4; i++) b.box(p.x, 0.003, p.z - d / 2 + 0.45 + i * ((d - 0.9) / 3), w - 0.7, 0.018, 0.05, p.c2 ?? "#e8c27a");
  },
  fireplace(c, p) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    const stone = ["#8a8580", "#6f6a66", "#9c968f", "#7c7670"];
    for (let y = 0; y < 1.3; y += 0.22)
      for (let x = -0.9; x < 0.9; x += 0.3) {
        if (y < 0.85 && Math.abs(x + 0.15) < 0.5) continue;
        b.box(x + 0.15 + ((y * 10) % 2 ? 0.07 : 0), y, 0.1, 0.29, 0.21, 0.7, c.r.pick(stone));
      }
    b.box(0, 1.3, 0.05, 2.0, 0.12, 0.85, "#4a2e1a"); // mantel
    b.box(0, 1.42, 0.3, 1.1, 2.0, 0.4, "#77716b"); // chimney breast
    b.box(0, 0, 0.25, 0.9, 0.85, 0.3, "#141010"); // firebox
    b.box(0, 0, -0.1, 1.6, 0.06, 0.5, "#5a5550"); // hearth
    // logs
    b.cyl(-0.15, 0.08, 0.05, 0.06, 0.6, "#5a3a22", 6, "solid", 1, 0, Math.PI / 2);
    b.cyl(0.15, 0.14, 0.0, 0.06, 0.5, "#4a2e1a", 6, "solid", 1, 0.5, Math.PI / 2);
    b.box(0, 0.05, 0.05, 0.5, 0.06, 0.3, "#ff5a1a", "glow"); // embers
    // candles + a little reindeer on the mantel
    b.cyl(-0.7, 1.42, 0, 0.03, 0.15, "#f4f0e0", 6);
    b.cyl(0.7, 1.42, 0, 0.03, 0.2, "#f4f0e0", 6);
    b.box(0.25, 1.42, 0, 0.18, 0.1, 0.06, "#8a6a4a");
    b.pop();
    // flames (animated)
    const g = new THREE.ConeGeometry(0.09, 0.45, 5);
    g.translate(0, 0.22, 0);
    const m = new THREE.MeshBasicMaterial({ color: "#ffa030", transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
    const flames: THREE.Mesh[] = [];
    for (let i = 0; i < 5; i++) {
      const f = new THREE.Mesh(g, m);
      const [fx, fz] = wpos(p, -0.25 + i * 0.12, 0.05);
      f.position.set(fx, 0.12, fz);
      f.scale.setScalar(0.7 + (i % 3) * 0.2);
      c.root.add(f);
      flames.push(f);
    }
    c.geos.push(g);
    c.materials.push(m);
    c.anims.push(({ t }) => {
      flames.forEach((f, i) => {
        f.scale.y = 0.8 + 0.4 * Math.sin(t * (9 + i * 1.7) + i) * Math.sin(t * 4.3 + i * 2);
        f.rotation.y = t * (1 + i * 0.3);
      });
    });
  },
  antlers(c, p) {
    const b = c.b;
    b.push(p.x, p.y ?? 2.5, p.z, p.yaw);
    b.box(0, -0.15, 0.02, 0.32, 0.4, 0.04, "#5a3a22"); // plaque
    b.box(0, -0.05, -0.05, 0.14, 0.14, 0.12, "#e8dcc4");
    for (const s of [-1, 1]) {
      b.cyl(s * 0.05, 0, -0.08, 0.025, 0.55, "#d8c8a8", 5, "solid", 0.6, -0.3, -s * 0.9);
      b.cyl(s * 0.3, 0.3, -0.12, 0.018, 0.3, "#d8c8a8", 5, "solid", 0.5, -0.2, -s * 0.2);
      b.cyl(s * 0.4, 0.15, -0.12, 0.018, 0.28, "#d8c8a8", 5, "solid", 0.5, 0, -s * 1.0);
    }
    b.pop();
  },
  armchair(c, p) {
    c.b.push(p.x, 0, p.z, p.yaw);
    chairGeo(c.b, p.c ?? "#6b2f2a", false, true);
    c.b.pop();
  },
  fur(c, p) {
    c.b.push(p.x, p.y ?? 0.45, p.z, p.yaw);
    c.b.sphere(0, 0.05, 0, 0.27, "#e8e0d0", 7, "solid", 0.25);
    c.b.sphere(0, 0.32, 0.2, 0.25, "#d8cfbe", 7, "solid", 0.9);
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
  /** random clutter on a table: glasses, plates */
  tableTop(c, p) {
    const b = c.b;
    const n = c.r.int(3);
    for (let i = 0; i < n; i++) {
      const a = c.r.next() * 6.28;
      const rr = 0.15 + c.r.next() * 0.15;
      if (c.r.chance(0.5)) b.cyl(p.x + Math.cos(a) * rr, 0.76, p.z + Math.sin(a) * rr, 0.04, 0.16, "#e8b830", 6, "glass");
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
    chairGeo(c.b, p.c ?? "#5b3b22", p.s === "fur");
    c.b.pop();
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
    b.box(0, -0.6, 0.0, 0.9, 1.2, 0.03, "#a08a70");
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
    b.box(0, -0.06, -0.06, w + 0.2, 0.06, 0.16, "#e8e0d0"); // sill
    b.box(0, -0.02, -0.02, w + 0.12, 0.06, 0.05, "#5a3a22");
    b.box(0, h - 0.04, -0.02, w + 0.12, 0.08, 0.05, "#5a3a22");
    for (const s of [-1, 1]) b.box(s * (w / 2 + 0.02), 0, -0.02, 0.08, h, 0.05, "#5a3a22");
    b.box(0, 0, -0.03, 0.04, h, 0.04, "#5a3a22");
    b.box(0, h * 0.55, -0.03, w, 0.04, 0.04, "#5a3a22");
    // frost in the corners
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
    b.box(0, 1.3, 0.24, 0.12, 0.1, 0.03, "#ddd"); // paper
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
    c.anims.push(({ t, beat, bar }) => {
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
    const g = new THREE.IcosahedronGeometry(p.w ?? 0.35, p.w ? 2 : 1); // (clubs) p.w = radius (the disco's big ball)
    const m = new THREE.MeshLambertMaterial({ color: "#d8dce8", emissive: "#404458", flatShading: true });
    const ball = new THREE.Mesh(g, m);
    ball.position.set(p.x, p.y ?? 3.5, p.z);
    c.root.add(ball);
    c.geos.push(g);
    c.materials.push(m);
    c.b.box(p.x, (p.y ?? 3.5) + 0.3, p.z, 0.01, 0.5, 0.01, "#333");
    c.anims.push(({ t }) => (ball.rotation.y = t * 0.8));
  },
  beams(c, p) {
    // coloured light cones from moving heads, swept around
    const bag = new GeoBag();
    const cols = ["#ff2fae", "#2fd6ff", "#9a4bff", "#36ff7a", "#ffd23a", "#ff5a2a"];
    const n = p.n ?? 6;
    const cone = new THREE.CylinderGeometry(0.02, 0.6, 4.2, 10, 1, true);
    cone.translate(0, -2.1, 0);
    const groups: THREE.Group[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      bag.geo(cone, 0, 0, 0, cols[i % cols.length], "additive");
      const mesh = bag.build(mats());
      const grp = new THREE.Group();
      grp.position.set(p.x + Math.cos(a) * 3.2, p.y ?? 4, p.z + Math.sin(a) * 2.6);
      grp.add(mesh);
      c.root.add(grp);
      groups.push(grp);
      c.b.box(grp.position.x, grp.position.y - 0.25, grp.position.z, 0.25, 0.25, 0.25, "#222");
    }
    c.geos.push(cone);
    c.anims.push(({ t, beat }) => {
      groups.forEach((g, i) => {
        g.rotation.x = Math.sin(t * (0.7 + i * 0.13) + i) * 0.6;
        g.rotation.z = Math.cos(t * (0.9 + i * 0.11) + i * 2) * 0.6;
        g.visible = (Math.floor(t * 2) + i) % 4 !== 0 || beat > 0.5;
      });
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
    b.box(p.x + 1.15, 1.5, p.z + d / 2 - 0.3, 0.3, 0.2, 0.25, "#b0b0b8"); // laptop
  },
  ledWall(c, p) {
    const lw = new LedWall();
    const w = p.w ?? 6,
      h = p.h ?? 2.5;
    plane(c, lw.texture, p.x, (p.y ?? 1) + h / 2, p.z, Math.PI, w, h);
    c.anims.push(({ dt, beat }) => lw.update(dt, beat));
  },
  vipArea(c, p) {
    const b = c.b;
    const w = p.w ?? 4,
      d = p.d ?? 4,
      h = p.h ?? 0.3;
    b.box(p.x, 0, p.z, w, h, d, "#2a0a18");
    b.box(p.x, h, p.z, w - 0.1, 0.01, d - 0.1, "#5a0a2a");
    // rope posts along the west and south edges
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
  sofa(c, p) {
    const b = c.b;
    const w = p.w ?? 2;
    b.push(p.x, p.y ?? 0, p.z, p.yaw);
    b.box(0, 0.05, 0, w, 0.4, 0.8, p.c ?? "#5a3a2a");
    b.box(0, 0.45, 0.3, w, 0.45, 0.2, p.c ?? "#5a3a2a");
    for (const s of [-1, 1]) b.box(s * (w / 2 - 0.08), 0.05, 0, 0.16, 0.6, 0.8, shade(p.c ?? "#5a3a2a", 0.85));
    for (let x = -w / 2 + 0.5; x < w / 2 - 0.3; x += 0.7) b.box(x, 0.45, -0.02, 0.6, 0.08, 0.6, shade(p.c ?? "#5a3a2a", 1.15));
    b.box(-w / 2 + 0.45, 0.5, 0.15, 0.35, 0.35, 0.12, c.r.pick(["#e8c27a", "#c83a3a", "#f0f0f0"]), "solid", 0.3);
    b.pop();
  },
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
    b.box(-0.78, 0.05, 0, 0.04, 2.0, 1.15, "#7a8490"); // door (front = local -x side after yaw)
    b.pop();
    const [x, z] = wpos(p, -0.81, 0);
    plane(c, signTexture(p.s ?? "", "#ff4040", "#111", 3), x, 1.6, z, (p.yaw ?? 0) + Math.PI / 2, 0.6, 0.2);
  },
  highTable(c, p) {
    const b = c.b;
    b.cyl(p.x, 0, p.z, 0.25, 0.03, "#222", 10);
    b.cyl(p.x, 0, p.z, 0.04, 1.08, "#888", 6);
    b.cyl(p.x, 1.08, p.z, 0.32, 0.04, "#2a2a30", 14);
    b.cyl(p.x + 0.1, 1.12, p.z, 0.035, 0.14, "#e8b830", 6, "glass");
    b.cyl(p.x - 0.12, 1.12, p.z + 0.05, 0.03, 0.2, "#e84a8a", 6, "glass");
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
    b.box(p.x, 1.8, p.z - 0.85, w - 0.4, 0.5, 0.6, "#c8ccd0"); // hood
    b.box(p.x, 1.5, p.z - 1.1, w - 0.6, 0.04, 0.2, "#8a8e92");
  },
  menuBoard(c, p) {
    // (venues) p.s = establishment style (or the old venue kind): the board lists that menu
    const style = p.s ?? "restaurant";
    const lines: [string, string][] = styleMenu(style)
      .filter((e) => e.kind === "item")
      .map((e) => [ITEMS[e.id as keyof typeof ITEMS].name.replace(/ \(.*\)$/, ""), `€${e.price}`]);
    const w = p.w ?? 2,
      h = p.h ?? 1;
    const lit = p.c2 === "lit"; // fast-food lightbox
    c.b.push(p.x, p.y ?? 1.8, p.z, p.yaw);
    c.b.box(0, -0.05, 0.02, w + 0.1, h + 0.1, 0.04, lit ? "#1a1a1a" : "#5a3a22");
    if (lit) c.b.box(0, h + 0.05, -0.01, w + 0.1, 0.03, 0.03, p.c ?? "#ffd23a", "glow");
    c.b.pop();
    const [x, z] = wpos(p, 0, -0.01);
    const title =
      (style.startsWith("club:") ? CLUB_COPY[style.slice(5) as ClubConcept]?.board : undefined) ??
      (STYLE_COPY as Record<string, { board: string }>)[style]?.board ??
      (style === "cafe" ? "KAHVILA · CAFÉ" : "MENU · RUOKALISTA"); // (clubs) club boards
    plane(c, menuTexture(title, lines), x, (p.y ?? 1.8) + h / 2, z, p.yaw ?? 0, w, h);
  },
  pastryCase(c, p) {
    const b = c.b;
    b.box(p.x, p.y ?? 1.05, p.z, 1.2, 0.04, 0.5, "#d8dcdf");
    b.box(p.x, (p.y ?? 1.05) + 0.04, p.z, 1.2, 0.4, 0.5, "#cfe6f0", "glass");
    for (let i = 0; i < 6; i++) b.sphere(p.x - 0.45 + i * 0.18, (p.y ?? 1.05) + 0.1, p.z, 0.07, i % 2 ? "#c8843a" : "#e8b060", 6, "solid", 0.6);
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
    b.box(p.x, p.y ?? 1.05, p.z, 0.35, 0.12, 0.3, "#2a2a2a");
    b.box(p.x, (p.y ?? 1.05) + 0.12, p.z + 0.05, 0.3, 0.2, 0.03, "#3a8a5a", "glow");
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
  plant(c, p) {
    const b = c.b;
    b.cyl(p.x, 0, p.z, 0.22, 0.4, "#8a5a3a", 10, "solid", 1.2);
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
    b.box(p.x, 0, p.z, (p.w ?? 1.2) - 0.1, 0.35, (p.d ?? 0.7) - 0.1, "#3a2416");
    b.box(p.x, 0.35, p.z, p.w ?? 1.2, 0.05, p.d ?? 0.7, "#6a4428");
    b.box(p.x + 0.2, 0.4, p.z, 0.3, 0.03, 0.22, "#c83a3a"); // magazine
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
    for (const s of [-1, 1]) b.cyl(p.x + s * 0.48, 0.15, p.z, 0.02, 1.6, "#c9a23a", 6);
    b.box(p.x, 1.75, p.z, 1.0, 0.04, 0.04, "#c9a23a");
    b.box(p.x - 0.2, 0.2, p.z, 0.45, 0.7, 0.3, "#2a6fdb");
    b.box(p.x + 0.25, 0.2, p.z, 0.4, 0.5, 0.35, "#d62828");
    b.box(p.x, 0.9, p.z, 0.9, 0.18, 0.12, "#f0f0f0"); // skis bag
  },
  bear(c, p) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    b.sphere(0, 0.9, 0, 0.42, "#4a3020", 8, "solid", 1.5);
    b.sphere(0, 1.65, -0.12, 0.25, "#4a3020", 8);
    b.sphere(0, 1.6, -0.34, 0.11, "#6a4a30", 6);
    for (const s of [-1, 1]) {
      b.sphere(s * 0.17, 1.86, -0.08, 0.08, "#4a3020", 6);
      b.cyl(s * 0.18, 0, 0, 0.13, 0.6, "#4a3020", 7);
      b.cyl(s * 0.35, 1.2, -0.15, 0.1, 0.5, "#4a3020", 7, "solid", 1, -1.0, -s * 0.3);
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
    b.box(0, 0.5, 0.25, w - 0.02, 0.08, d - 0.55, p.c2 ?? "#7a2a2a"); // duvet
    b.box(0, 0.5, 0.25 + (d - 0.55) / 2 - 0.25, w - 0.02, 0.085, 0.25, shade(p.c2 ?? "#7a2a2a", 1.3));
    for (const s of [-1, 1]) b.box(s * w * 0.24, 0.53, -d / 2 + 0.3, w * 0.4, 0.14, 0.38, "#ffffff");
    b.box(0, 0, -d / 2 - 0.04, w + 0.1, 1.1, 0.08, "#4a2e1a"); // headboard
    b.box(0, 0.6, -d / 2 - 0.0, w * 0.9, 0.3, 0.02, "#8a6a4a");
    // reindeer-pattern blanket stripe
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
    b.box(0.15, 0.79, 0, 0.12, 0.08, 0.1, "#c83a3a"); // overpriced chocolate
    b.pop();
  },
  bootDryer(c, p) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0.1, 0.45, 0.35, 0.3, "#d8d8d8");
    b.box(0, 0.35, 0.1, 0.4, 0.03, 0.25, "#ff4020", "glow");
    for (const s of [-1, 1]) {
      b.cyl(s * 0.12, 0.35, 0.1, 0.025, 0.35, "#888", 6);
      b.box(s * 0.12, 0.55, 0.05, 0.13, 0.32, 0.28, "#ffe14a"); // your boots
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
    b.box(0, 2.2, 0, 0.6, 0.3, 0.5, "#2a6fdb"); // ski bag on top
    b.pop();
  },
  desk(c, p) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0.72, 0, 1.1, 0.04, 0.55, "#6a4428");
    for (const s of [-1, 1]) b.box(s * 0.5, 0, 0, 0.05, 0.72, 0.5, "#6a4428");
    b.box(-0.25, 0.76, 0, 0.3, 0.02, 0.22, "#f4f4f0"); // brochure
    b.box(0.25, 0.76, 0, 0.12, 0.12, 0.12, "#d8d8d8"); // kettle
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
  towels(c, p) {
    const b = c.b;
    const n = p.n ?? 4;
    b.push(p.x, p.y ?? 1.6, p.z, p.yaw);
    b.box(0, 0.05, 0, n * 0.4, 0.05, 0.04, "#8a6a4a");
    for (let i = 0; i < n; i++) b.box((i - (n - 1) / 2) * 0.4, -0.65, -0.04, 0.32, 0.7, 0.04, c.r.pick(["#f4f4f0", "#e84a4a", "#2a6fdb", "#ffd23a"]));
    b.pop();
  },
  cooler(c, p) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0, 0.55, 0.6, 0.55, "#2a6fdb");
    b.box(0, 0.6, 0, 0.58, 0.08, 0.58, "#f4f4f0");
    b.box(0, 0.7, 0, 0.25, 0.3, 0.15, "#d8b040"); // honesty box
    b.box(0, 0.98, 0, 0.1, 0.01, 0.02, "#111");
    b.pop();
  },
  lauteet(c, p) {
    const b = c.b;
    const w = p.w ?? 4,
      d = p.d ?? 2;
    const wood = "#d8a868";
    // upper bench (north half), lower bench + step (south half)
    b.box(p.x, 0, p.z - d / 4, w, 0.9, d / 2, shade(wood, 0.7));
    for (let x = -w / 2 + 0.06; x < w / 2; x += 0.12) b.box(p.x + x + 0.05, 0.9, p.z - d / 4, 0.1, 0.04, d / 2, wood);
    b.box(p.x, 0, p.z + d / 4 - 0.05, w, 0.42, d / 2 - 0.1, shade(wood, 0.7));
    for (let x = -w / 2 + 0.06; x < w / 2; x += 0.12) b.box(p.x + x + 0.05, 0.42, p.z + d / 4 - 0.05, 0.1, 0.04, d / 2 - 0.1, wood);
    b.box(p.x, 1.2, p.z - d / 2 + 0.03, w, 0.12, 0.05, shade(wood, 0.9)); // backrest
  },
  kiuas(c, p) {
    const b = c.b;
    b.box(p.x, 0, p.z, 0.65, 0.75, 0.65, "#2a2a2c");
    b.box(p.x, 0.15, p.z - 0.33, 0.3, 0.2, 0.02, "#ff6a1a", "glow");
    b.box(p.x, 0.75, p.z, 0.75, 0.25, 0.75, "#3a3a3c");
    for (let i = 0; i < 40; i++)
      b.sphere(
        p.x + c.r.range(-0.3, 0.3),
        0.9 + c.r.range(0, 0.25),
        p.z + c.r.range(-0.3, 0.3),
        0.07 + c.r.next() * 0.04,
        c.r.pick(["#5a5a5a", "#6e6a66", "#4a4846", "#7a7470"]),
        5,
      );
    b.box(p.x, 0, p.z + 0.5, 0.9, 1.0, 0.05, "#3a3a3c"); // rail
  },
  bucket(c, p) {
    const b = c.b;
    b.cyl(p.x, 0, p.z, 0.15, 0.25, "#b07a40", 10, "solid", 1.15);
    b.cyl(p.x, 0.22, p.z, 0.14, 0.01, "#4a8ac8", 10);
    b.cyl(p.x + 0.1, 0.1, p.z, 0.015, 0.55, "#b07a40", 5, "solid", 1, 0, -0.6); // ladle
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
    b.geo(new THREE.CylinderGeometry(0.5, 0.5, 0.05, 20), p.x, 0.0, p.z, "#12303f", "solid", 0, w, 1, d); // open water (dark, faintly blue-green, not a black void)
    b.geo(new THREE.TorusGeometry(0.5, 0.08, 4, 20), p.x, 0.02, p.z, "#e8f4ff", "solid", 0, w + 0.05, d + 0.05, 1, Math.PI / 2);
    // ice blocks around
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      b.boxC(p.x + Math.cos(a) * (w / 2 + 0.25), 0.06, p.z + Math.sin(a) * (d / 2 + 0.25), 0.35, 0.12, 0.3, "#cfe8f8", "solid", 0, a);
    }
    // ladder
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
    // aurora ribbons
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
    b.box(0, 1.5, 0.15, w, 0.06, 0.2, "#555");
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + 0.15 + (i / (n - 1)) * (w - 0.3);
      const col = c.r.pick(BRIGHT);
      const len = 1.55 + c.r.next() * 0.3;
      b.box(x - 0.04, 0.1, 0.05, 0.07, len, 0.02, col, "solid", -0.08);
      b.box(x + 0.04, 0.1, 0.05, 0.07, len, 0.02, col, "solid", -0.08);
      b.box(x, 0.65, 0.0, 0.1, 0.08, 0.06, "#222");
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
      b.box(x, 0.1, 0.0, 0.27, 1.5, 0.02, c.r.pick(BRIGHT), "solid", -0.1);
    }
    b.box(0, 0, 0.1, w, 0.12, 0.35, "#555");
    b.pop();
  },
  bootWall(c, p) {
    const b = c.b;
    const w = p.w ?? 2.4;
    b.push(p.x, 0, p.z, p.yaw);
    for (let y = 0.2; y < 2.2; y += 0.4) {
      b.box(0, y, 0, w, 0.04, 0.4, "#8a8e92");
      for (let x = -w / 2 + 0.15; x < w / 2 - 0.1; x += 0.3) {
        const col = c.r.pick(["#111", "#f0f0f0", "#d62828", "#2a6fdb", "#ff8c1a"]);
        b.box(x, y + 0.04, 0.0, 0.12, 0.3, 0.28, col);
        b.box(x + 0.06, y + 0.04, 0, 0.0, 0.1, 0.28, col);
      }
    }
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
    b.box(0.2, 0.94, 0.4, 0.3, 0.02, 1.0, "#111"); // belt
    b.box(-0.2, 0.94, -0.6, 0.3, 0.25, 0.3, "#2a2a2a");
    b.box(-0.2, 1.19, -0.6, 0.28, 0.2, 0.02, "#3a8a5a", "glow");
    // candy rack
    for (let i = 0; i < 6; i++) b.box(0.45, 0.2 + (i % 3) * 0.2, -0.6 + Math.floor(i / 3) * 0.3, 0.1, 0.12, 0.25, c.r.pick(BRIGHT));
    b.pop();
  },
  shelf(c, p) {
    const b = c.b;
    const d = p.d ?? 6;
    const salmiakki = p.s === "SALMIAKKI";
    const rr = new Rand(p.n ?? 1);
    b.box(p.x, 0, p.z, 0.5, 1.9, d, "#d8dcdf");
    for (const s of [-1, 1]) {
      for (let y = 0.15; y < 1.9; y += 0.42) {
        b.box(p.x + s * 0.4, y, p.z, 0.32, 0.03, d, "#c0c4c8");
        for (let z = -d / 2 + 0.1; z < d / 2 - 0.1; z += 0.12 + rr.next() * 0.05) {
          const hh = 0.15 + rr.next() * 0.17;
          const col = salmiakki ? (rr.chance(0.6) ? "#111111" : rr.chance(0.5) ? "#f4f4f4" : "#c8a030") : rr.pick(BRIGHT);
          b.box(p.x + s * 0.43, y + 0.03, p.z + z, 0.22, hh, 0.1, col);
          if (salmiakki && rr.chance(0.4)) b.box(p.x + s * 0.545, y + 0.03 + hh / 2, p.z + z, 0.01, 0.05, 0.05, "#f4f4f4", "solid", Math.PI / 4);
        }
      }
    }
  },
  fridges(c, p) {
    const b = c.b;
    const w = p.w ?? 8;
    b.push(p.x, 0, p.z, p.yaw);
    // (venues) body behind the doors (was a solid block hiding the bottles), dark lit interior, side panels
    b.box(0, 0, 0.25, w, 2.1, 0.3, "#e8ecec");
    b.box(0, 0.12, 0.05, w - 0.06, 1.9, 0.1, "#2a3036");
    for (const sx of [-1, 1]) b.box(sx * (w / 2 - 0.03), 0, -0.15, 0.06, 2.1, 0.5, "#e8ecec");
    b.box(0, 0, -0.15, w, 0.12, 0.5, "#d0d4d4");
    b.box(0, 2.02, -0.15, w, 0.08, 0.5, "#d0d4d4");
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
    b.sphere(p.x, 0.85, p.z, 0.14, "#d8a040", 6, "solid", 0.4); // chips
    b.box(p.x + 0.5, 0.77, p.z, 0.3, 0.06, 0.2, "#c83a3a"); // sausage
  },
  // (bargames) darts + arm wrestling (layout.ts gamesRoom)
  dartboard(c, p) {
    const y = p.y ?? 1.73;
    c.b.push(p.x, y, p.z, p.yaw);
    c.b.box(0, -0.42, 0.0, 0.84, 0.84, 0.03, "#3a2414"); // cabinet back
    for (const s of [-1, 1]) c.b.box(s * 0.4, -0.42, -0.06, 0.04, 0.84, 0.1, "#5a3820"); // open doors' hinges side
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
      b.cyl(p.x + s * 0.26, 0.77, p.z - 0.18, 0.05, 0.03, "#c83a3a", 8); // elbow pads
      b.cyl(p.x + s * 0.3, 0.77, p.z + 0.25, 0.012, 0.12, "#bbb", 5); // grip pegs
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

// ------------------------------------------------------------------ (venues) props for the establishment styles
const VENUE_PROPS: Record<string, PropFn> = {
  /** beer-hall table (length w along local x) */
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
    // half-drunk tuoppis
    for (let x = -w / 2 + 0.35; x < w / 2 - 0.2; x += 0.45 + c.r.next() * 0.3) {
      const z = (c.r.chance(0.5) ? 1 : -1) * 0.2;
      b.cyl(x, 0.77, z, 0.04, 0.15, "#cfe6f0", 6, "glass");
      b.cyl(x, 0.78, z, 0.035, 0.08 + c.r.next() * 0.05, "#d9961a", 6);
    }
    b.pop();
  },
  /** high-backed wooden booth: table in the middle, benches on local ±z */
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
  /** ski boots on the floor along a wall + a helmet / goggles shelf above (front = local -z) */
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
  /** karaoke lyric screen: dark frame with a blue glow edge (text: a "sign" plane on top) */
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
  /** floor monitor wedge on the stage, facing the singer (front = local -z) */
  monitor(c, p) {
    const b = c.b;
    b.push(p.x, p.y ?? 0, p.z, p.yaw);
    b.box(0, 0, 0, 0.9, 0.32, 0.45, "#151515", "solid", -0.35);
    b.box(0, 0.2, -0.16, 0.7, 0.16, 0.02, "#3a6aff", "glow", -0.35);
    b.pop();
  },
  /** truss with stage cans */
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
    b.box(p.x + 0.25, y, p.z + 0.1, 0.12, 0.02, 0.08, "#f0f0f0"); // pen + request slips
  },
  /** window ledge with stools in front (stools are separate props) */
  ledge(c, p) {
    const b = c.b;
    const w = p.w ?? 3;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 1.02, 0, w, 0.05, 0.42, p.c ?? "#d8d0c0");
    b.box(0, 0, 0.15, w, 1.02, 0.08, shade(p.c ?? "#d8d0c0", 0.7));
    for (let x = -w / 2 + 0.4; x < w / 2; x += 0.9) b.box(x, 1.07, -0.05, 0.12, 0.002, 0.12, "#f4f4f4"); // napkins
    b.pop();
  },
  /** fast-food line behind the counter: fryer, flat-top, sausage roller, extractor hood (front = local -z) */
  grill(c, p) {
    const b = c.b;
    const w = p.w ?? 3;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0, w, 0.9, 0.7, "#b8bcc0");
    // fryer (two baskets)
    for (const s of [0, 1]) {
      const x = -w / 2 + 0.3 + s * 0.32;
      b.box(x, 0.9, -0.05, 0.28, 0.02, 0.4, "#c8a040");
      b.box(x, 0.92, -0.32, 0.04, 0.04, 0.2, "#222");
    }
    // flat-top with burgers / sausages
    b.box(0, 0.9, 0, Math.min(1.2, w - 1.4), 0.04, 0.55, "#2a2a2a");
    for (let i = 0; i < 4; i++) b.cyl(-0.35 + i * 0.24, 0.94, -0.05 + (i % 2) * 0.15, 0.07, 0.025, "#6a3a1e", 8);
    // sausage roller
    for (let i = 0; i < 4; i++) b.cyl(w / 2 - 0.45, 0.98, -0.18 + i * 0.1, 0.022, 0.4, "#b8562a", 6, "solid", 1, 0, Math.PI / 2);
    b.box(w / 2 - 0.45, 0.9, 0, 0.5, 0.05, 0.5, "#c0c4c8");
    b.box(0, 1.85, 0.05, w, 0.45, 0.6, "#c8ccd0"); // hood
    b.box(0, 1.83, -0.2, w - 0.2, 0.03, 0.04, "#ffe8b0", "glow");
    b.pop();
  },
  pizzaOven(c, p) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0, 1.4, 0.9, 1.1, "#8a5a3a");
    b.sphere(0, 0.9, 0.05, 0.7, "#b0563a", 12, "solid", 0.65);
    b.box(0, 0.95, -0.5, 0.5, 0.28, 0.12, "#ff7a2a", "glow");
    b.cyl(0.35, 1.25, 0.25, 0.1, 0.9, "#555", 8);
    b.pop();
  },
  /** heated display on the counter: meat pies, sausages, a sad lonely munkki */
  hotCase(c, p) {
    const b = c.b;
    const y = p.y ?? 1.05;
    b.box(p.x, y, p.z, 0.9, 0.04, 0.45, "#c0c4c8");
    b.box(p.x, y + 0.04, p.z, 0.9, 0.36, 0.45, "#ffe0a0", "glass");
    for (let i = 0; i < 5; i++) b.box(p.x - 0.32 + i * 0.16, y + 0.06, p.z, 0.12, 0.06, 0.2, i % 2 ? "#c8843a" : "#a8602a");
    b.box(p.x, y + 0.38, p.z, 0.86, 0.02, 0.4, "#ffcf6a", "glow");
  },
  slotMachine(c, p) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0, 0.6, 1.0, 0.5, "#1a1a2a");
    b.box(0, 1.0, 0.05, 0.6, 0.6, 0.4, "#2a2a4a");
    b.box(0, 1.15, -0.16, 0.48, 0.34, 0.02, "#ffd23a", "glow");
    for (let i = 0; i < 3; i++) b.box(-0.15 + i * 0.15, 1.2, -0.175, 0.1, 0.22, 0.01, c.r.pick(["#e8412c", "#3ac46a", "#2fb3e8"]), "glow");
    b.box(0, 1.6, 0.05, 0.62, 0.12, 0.42, "#e8412c", "glow");
    b.box(0, 0.95, -0.22, 0.5, 0.05, 0.1, "#c0c4c8");
    b.cyl(0.33, 1.05, 0, 0.02, 0.35, "#c0c4c8", 6);
    b.sphere(0.33, 1.42, 0, 0.045, "#e8412c", 6);
    b.pop();
  },
  /** bottle-return machine (pantti) */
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
  /** live king-crab tank (front = local -z) */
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
  /** fishing net with cork floats on a wall (front = local -z) */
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
  /** red paper lantern hanging from the ceiling (p.y = ceiling height) */
  paperLantern(c: Ctx, p: Prop) {
    const b = c.b;
    const top = p.y ?? 3;
    b.box(p.x, top - 0.6, p.z, 0.01, 0.6, 0.01, "#222");
    b.cyl(p.x, top - 0.66, p.z, 0.08, 0.06, "#111", 8);
    b.sphere(p.x, top - 0.9, p.z, 0.22, "#ff3a2a", 10, "glow", 1.25);
    b.cyl(p.x, top - 1.2, p.z, 0.08, 0.05, "#111", 8);
    b.box(p.x, top - 1.35, p.z, 0.02, 0.15, 0.02, "#ffd23a");
  },
  /** split fabric curtain at the kitchen pass (p.y = top) */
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
  /** finished wooden back for a free-standing back bar (hotel lobby) */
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

/** (venues) laser fan over the club dance floor: one extra mesh, swept and strobed on the beat */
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
  c.anims.push(({ t, beat }) => {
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

// ------------------------------------------------------------------ build
export function buildInterior(lay: InteriorLayout): BuiltInterior {
  const root = new THREE.Group();
  root.name = "interior-" + lay.id;
  const c: Ctx = { b: new GeoBag(), root, anims: [], r: new Rand(lay.seed ^ 0x5bd1e995), lay, textures: [], materials: [], geos: [] };
  for (const rm of lay.rooms) shell(c, rm);
  // exterior roof over the building when there is an outdoor area (sauna -> avanto)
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
  for (const p of lay.props) {
    const fn = PROPS[p.t] ?? VENUE_PROPS[p.t] ?? CLUB_PROPS[p.t] ?? TUIKKU_PROPS[p.t] ?? MEET_PROPS[p.t]; // (meetroom) mt* props // (venues) (clubs) per-club props: clubProps.ts (tuikku) tk* props
    if (fn) fn(c, p);
  }
  root.add(c.b.build(mats()));
  const doors = swingDoors(c); // (saunaseat)

  // lights: always 4 point lights (unused at 0) so every interior shares the same shader programs
  const lights: BuiltInterior["lights"] = [];
  for (let i = 0; i < 4; i++) {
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
    anims: c.anims,
    doors, // (saunaseat)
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
