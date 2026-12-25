import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import type { LiftData } from "../types";
import { distSqToSegment } from "./util";

/** Lean of a drag lift's stick on the way up, in radians from upright. */
export const TOW_LEAN = 0.5;
export type TowKind = "tbar" | "platter";
/** From the rope down to the bar, along the stick: with the lean it pulls at hip height. */
export const TOW_LENGTH: Record<TowKind, number> = { tbar: 4.2, platter: 3.65 };
export const TOW_ROPE: Record<TowKind, number> = { tbar: 4.5, platter: 4 };
/** Nobody hangs on it on the way down, so the spring has pulled it up. */
export const TOW_REELED_IN = 0.62;
/** A rider stands beside the stick, not in it. */
export const TOW_BESIDE = 0.3;

export function towKind(type: string): TowKind | null {
  if (type === "t-bar" || type === "drag_lift") return "tbar";
  return type === "platter" ? "platter" : null;
}

function nearestDrag(lifts: readonly LiftData[], x: number, z: number): { type: string; distSq: number } {
  const best = { type: "", distSq: Infinity };
  for (const l of lifts) {
    if (l.type === "gondola" || l.type === "chair_lift") continue;
    for (let i = 1; i < l.points.length; i++) {
      const [ax, az] = l.points[i - 1],
        [bx, bz] = l.points[i];
      const d = distSqToSegment(x, z, ax, az, bx, bz);
      if (d < best.distSq) {
        best.distSq = d;
        best.type = l.type;
      }
    }
  }
  return best;
}

/** Whether any lift line, high or low, passes within `clear` metres of the point. */
export function underLift(lifts: readonly LiftData[], x: number, z: number, clear: number): boolean {
  for (const l of lifts)
    for (let i = 1; i < l.points.length; i++) {
      const [ax, az] = l.points[i - 1],
        [bx, bz] = l.points[i];
      if (distSqToSegment(x, z, ax, az, bx, bz) < clear * clear) return true;
    }
  return false;
}

export function nearLiftEnd(lifts: readonly LiftData[], x: number, z: number, r: number): boolean {
  return lifts.some((l) => [l.points[0], l.points[l.points.length - 1]].some(([ax, az]) => Math.hypot(ax - x, az - z) < r));
}

export function towAt(lifts: readonly LiftData[], x: number, z: number): TowKind | null {
  return towKind(nearestDrag(lifts, x, z).type);
}

/** People are pulled along the whole of a drag lift's line, on the ground, so nothing may stand there. */
export function onTowLine(lifts: readonly LiftData[], x: number, z: number, clear: number): boolean {
  return nearestDrag(lifts, x, z).distSq < clear * clear;
}

export function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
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

export function painted(g: THREE.BufferGeometry, c: THREE.ColorRepresentation): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  const col = new THREE.Color(c);
  const n = ng.getAttribute("position").count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([col.r, col.g, col.b], i * 3);
  ng.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return ng;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: string, tilt = 0): THREE.BufferGeometry =>
  painted(new THREE.BoxGeometry(w, h, d).rotateX(tilt).translate(x, y, z), c);

const STEEL = "#3a3d42";
const PAD = "#c0392b";

/** Hangs from the rope at the origin and faces +z. */
export function chairGeo(detailed: boolean): THREE.BufferGeometry {
  if (!detailed)
    return mergeParts([
      box(0.08, 2.35, 0.08, 0, -1.18, -0.3, STEEL),
      box(2.6, 0.12, 0.6, 0, -2.6, 0.1, PAD),
      box(2.6, 0.7, 0.1, 0, -2.25, -0.2, PAD),
      box(2.6, 0.06, 0.06, 0, -1.95, 0.55, STEEL),
    ]);
  const parts = [
    box(0.2, 0.16, 0.5, 0, -0.04, 0, STEEL),
    box(0.09, 0.09, 0.4, 0, -0.16, -0.16, STEEL),
    box(0.09, 1.4, 0.09, 0, -0.82, -0.34, STEEL),
    box(2.6, 0.09, 0.09, 0, -1.5, -0.34, STEEL),
    box(2.6, 0.06, 0.06, 0, -1.97, 0.55, STEEL),
    box(2.0, 0.05, 0.12, 0, -3.08, 0.62, STEEL),
  ];
  for (const s of [-1, 1])
    parts.push(
      box(0.07, 1.2, 0.07, s * 1.27, -2.08, -0.3, STEEL),
      box(0.07, 0.07, 0.75, s * 1.27, -2.66, 0.05, STEEL),
      box(0.05, 0.05, 0.86, s * 1.27, -1.97, 0.13, STEEL),
      box(0.05, 1.12, 0.05, s * 0.62, -2.53, 0.59, STEEL),
    );
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 0.62;
    parts.push(box(0.57, 0.12, 0.56, x, -2.6, 0.08, PAD), box(0.57, 0.68, 0.1, x, -2.24, -0.21, PAD, -0.1));
  }
  return mergeParts(parts);
}

export function towGeo(kind: TowKind, detailed: boolean): THREE.BufferGeometry {
  const L = TOW_LENGTH[kind],
    cord = L - 1.45;
  const parts = detailed
    ? [
        painted(new THREE.CylinderGeometry(0.13, 0.13, 0.3, 8).rotateZ(Math.PI / 2).translate(0, -0.14, 0), STEEL),
        painted(new THREE.CylinderGeometry(0.015, 0.015, cord, 3, 1, true).translate(0, -cord / 2, 0), "#2a2c30"),
        painted(new THREE.CylinderGeometry(0.03, 0.03, L - cord, 5, 1, true).translate(0, -(cord + L) / 2, 0), "#8a8f96"),
      ]
    : [painted(new THREE.CylinderGeometry(0.03, 0.03, L, 4, 1, true).translate(0, -L / 2, 0), "#8a8f96")];
  if (kind === "tbar") parts.push(box(1.1, 0.08, 0.08, 0, -L, 0, "#e0a020"));
  else parts.push(painted(new THREE.CylinderGeometry(0.2, 0.2, 0.05, detailed ? 10 : 8).translate(0, -L, 0), "#e0a020"));
  return mergeParts(parts);
}

let paint: THREE.MeshLambertMaterial | null = null;
const shapes = new Map<string, THREE.BufferGeometry>();

function held(key: string, make: () => THREE.BufferGeometry): THREE.Mesh {
  paint ??= artMaterial("things", new THREE.MeshLambertMaterial({ vertexColors: true }));
  let g = shapes.get(key);
  if (!g) shapes.set(key, (g = make()));
  return new THREE.Mesh(g, paint);
}

/** The chair a player sits in: the seat is at the origin and it faces -z, as people do. */
export const seatedChair = (): THREE.Mesh => held("chair", () => chairGeo(true).rotateY(Math.PI).translate(0, 2.58, 0.1));

/** The floor and the bench top of the cabin a player rides in, up from the rider's place. */
export const CABIN_FLOOR = -0.84;
export const CABIN_BENCH = -0.44;
let pane: { geometry: THREE.BufferGeometry; material: THREE.Material } | null = null;

/** `dirt` tells a style how high up a window a point is: -1 at the sill, -2 at the top. */
function cabinPane(): NonNullable<typeof pane> {
  const geometry = new THREE.BoxGeometry(1.88, 1.85, 1.88);
  const at = geometry.getAttribute("position");
  const height = Float32Array.from({ length: at.count }, (_, i) => -1.5 - at.getY(i) / 1.85);
  geometry.setAttribute("dirt", new THREE.BufferAttribute(height, 1));
  const material = new THREE.MeshLambertMaterial({ color: "#9fc4e0", transparent: true, opacity: 0.25, depthWrite: false });
  return { geometry, material: artMaterial("glass", material) };
}

/** The gondola cabin a player sits in: see-through, the rider's place is at the origin and they face -z. */
export function seatedCabin(): THREE.Mesh {
  const cabin = held("cabin", () => {
    const parts = [
      box(1.9, 0.12, 1.9, 0, CABIN_FLOOR - 0.06, 0, "#d0302a"),
      box(2, 0.15, 2, 0, 1.05, 0, "#eeeeee"),
      box(1.7, 0.08, 0.45, 0, CABIN_BENCH - 0.04, 0.02, "#333333"),
      box(1.7, 0.42, 0.06, 0, CABIN_BENCH + 0.3, 0.27, "#333333", 0.12),
      box(0.1, 1.5, 0.1, 0, 1.85, 0, "#333333"),
    ];
    for (const s of [-1, 1]) {
      parts.push(box(0.06, 0.36, 0.36, s * 0.7, CABIN_BENCH - 0.24, 0.04, "#333333"));
      for (const z of [-0.95, 0.95]) parts.push(box(0.08, 1.95, 0.08, s * 0.95, 0.08, z, "#d0302a"));
    }
    return mergeParts(parts);
  });
  pane ??= cabinPane();
  const glass = new THREE.Mesh(pane.geometry, pane.material);
  glass.position.y = 0.08;
  cabin.add(glass);
  return cabin;
}

/** What pulls a player up a drag lift: their feet are at the origin, they face -z and the stick is at their right hand. */
export const heldTow = (kind: TowKind): THREE.Mesh =>
  held(kind, () => {
    const hip = TOW_ROPE[kind] - TOW_LENGTH[kind] * Math.cos(TOW_LEAN);
    return towGeo(kind, true)
      .rotateX(TOW_LEAN)
      .rotateY(Math.PI)
      .translate(TOW_BESIDE, TOW_ROPE[kind], 0.2 - (TOW_ROPE[kind] - hip) * Math.tan(TOW_LEAN));
  });
