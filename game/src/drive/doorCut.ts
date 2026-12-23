import * as THREE from "three";
import type { Doorway, VPart } from "./vehicleLook";

/** One corner of a triangle: place, normal, colour and dirt in a row. */
type Corner = readonly number[];
type Face = readonly Corner[];
/** a, b, c, d of the half of space where ax + by + cz + d is not under zero */
type Half = readonly [number, number, number, number];

const FIELDS = [
  ["position", 3],
  ["normal", 3],
  ["color", 3],
  ["dirt", 1],
] as const;
const WIDTH = 10;
/** metres past the middle line: the hole for one door reaches under both front seats */
const PAST_MIDDLE = 0.05;

const over = (h: Half, c: Corner): number => h[0] * c[0] + h[1] * c[1] + h[2] * c[2] + h[3];

/** The parts of a face on either side of a plane; a side with nothing on it is empty. */
function halve(face: Face, h: Half): [Face, Face] {
  const kept: Corner[] = [],
    off: Corner[] = [];
  for (let i = 0; i < face.length; i++) {
    const a = face[i],
      b = face[(i + 1) % face.length];
    const da = over(h, a),
      db = over(h, b);
    if (da >= 0) kept.push(a);
    if (da <= 0) off.push(a);
    if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
      const t = da / (da - db);
      const mid = a.map((v, k) => v + (b[k] - v) * t);
      kept.push(mid);
      off.push(mid);
    }
  }
  return [kept.length > 2 ? kept : [], off.length > 2 ? off : []];
}

/** Splits faces by a hollow-free solid: what is in it, and what is left. */
function carve(faces: readonly Face[], solid: readonly Half[]): { within: Face[]; left: Face[] } {
  const within: Face[] = [],
    left: Face[] = [];
  for (const face of faces) {
    if (solid.some((h) => face.every((c) => over(h, c) <= 0))) {
      left.push(face);
      continue;
    }
    let rest = face;
    for (const h of solid) {
      const [kept, off] = halve(rest, h);
      if (off.length) left.push(off);
      rest = kept;
      if (!rest.length) break;
    }
    if (rest.length) within.push(rest);
  }
  return { within, left };
}

function edgeHalves(edge: Doorway["edge"]): Half[] {
  const midZ = edge.reduce((n, p) => n + p[0], 0) / edge.length,
    midY = edge.reduce((n, p) => n + p[1], 0) / edge.length;
  return edge.map(([z, y], i) => {
    const [z2, y2] = edge[(i + 1) % edge.length];
    const b = z - z2,
      c = y2 - y;
    const d = -(b * y + c * z);
    return b * midY + c * midZ + d >= 0 ? [0, b, c, d] : [0, -b, -c, -d];
  });
}

function facesOf(g: THREE.BufferGeometry): Face[] {
  const n = g.getAttribute("position").count;
  const corners: number[][] = Array.from({ length: n }, () => []);
  for (const [name, size] of FIELDS) {
    const at = g.getAttribute(name);
    for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) corners[i].push(at ? at.getComponent(i, k) : 0);
  }
  const out: Face[] = [];
  if (g.index) for (let i = 0; i < g.index.count; i += 3) out.push([0, 1, 2].map((k) => corners[g.index!.getX(i + k)]));
  else for (let i = 0; i < n; i += 3) out.push([corners[i], corners[i + 1], corners[i + 2]]);
  return out;
}

export function geometryOf(faces: readonly Face[]): THREE.BufferGeometry | null {
  let n = 0;
  for (const f of faces) n += (f.length - 2) * 3;
  if (!n) return null;
  const flat = new Float32Array(n * WIDTH);
  let i = 0;
  for (const f of faces)
    for (let k = 1; k + 1 < f.length; k++)
      for (const c of [f[0], f[k], f[k + 1]]) {
        flat.set(c, i);
        i += WIDTH;
      }
  const g = new THREE.BufferGeometry();
  let from = 0;
  for (const [name, size] of FIELDS) {
    const a = new Float32Array(n * size);
    for (let v = 0; v < n; v++) for (let k = 0; k < size; k++) a[v * size + k] = flat[v * WIDTH + from + k];
    g.setAttribute(name, new THREE.BufferAttribute(a, size));
    from += size;
  }
  return g;
}

/** Cuts the doorways out of a part of the body: what stays, and the piece of each door. */
export function cutPart(part: VPart, doors: readonly Doorway[]): { stays: Face[]; pieces: Face[][] } {
  let stays = facesOf(part.geo);
  const pieces: Face[][] = doors.map(() => []);
  if (part.atDoor === "keep") return { stays, pieces };
  doors.forEach((door, i) => {
    const edge = edgeHalves(door.edge);
    const skin = part.atDoor === "floor" ? door.skin.low : door.skin.high;
    const cut = carve(stays, [...edge, [door.side, 0, 0, -skin]]);
    pieces[i] = cut.within;
    stays = cut.left;
    if (part.atDoor === "floor")
      stays = carve(stays, [
        [0, 0, 1, -door.front],
        [0, 0, -1, door.back],
        [door.side, 0, 0, PAST_MIDDLE],
        [-door.side, 0, 0, skin],
        [0, 1, 0, -door.floorY],
      ]).left;
  });
  return { stays, pieces };
}
