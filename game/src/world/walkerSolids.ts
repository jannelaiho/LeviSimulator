import * as THREE from "three";
import type { Proto } from "./mesh";
import { addThinPole, NO_OWNER, shareOwner } from "./thinSolids";

/** What reaches between these heights over the ground is in the way of a person's body; anything lower is stepped over. */
const KNEE_M = 0.45;
const HEAD_M = 1.7;
const SAMPLE_M = 0.15;
const SPOT_M = 0.35;
/** The radius of a spot in steps between spots, which leaves no gap that a body fits through. */
const SPOT_FILL = 0.4;

type GroundAt = (x: number, z: number) => number;
interface Spot {
  x: number;
  z: number;
  n: number;
  ground: number;
  top: number;
}

const solid = new WeakSet<Proto>();
const surfaces = new WeakMap<Proto, Float32Array>();

/** Marks a shape that nobody walks through, wherever it is put. Vehicles and thrown things do not notice it. */
export function standsSolid(p: Proto): Proto {
  solid.add(p);
  return p;
}
export const isSolid = (p: Proto): boolean => solid.has(p);

function surfaceOf(pos: ArrayLike<number>, idx: ArrayLike<number>): Float32Array {
  const points: number[] = [];
  const seen = new Set<number>();
  for (let t = 0; t + 2 < idx.length; t += 3) {
    const a = idx[t] * 3,
      b = idx[t + 1] * 3,
      c = idx[t + 2] * 3;
    const side = (i: number, j: number) => Math.hypot(pos[i] - pos[j], pos[i + 1] - pos[j + 1], pos[i + 2] - pos[j + 2]);
    const n = Math.max(1, Math.ceil(Math.max(side(a, b), side(b, c), side(c, a)) / SAMPLE_M));
    for (let u = 0; u <= n; u++)
      for (let v = 0; v <= n - u; v++) {
        const wa = u / n,
          wb = v / n,
          wc = 1 - wa - wb;
        const x = pos[a] * wa + pos[b] * wb + pos[c] * wc,
          y = pos[a + 1] * wa + pos[b + 1] * wb + pos[c + 1] * wc,
          z = pos[a + 2] * wa + pos[b + 2] * wb + pos[c + 2] * wc;
        const k = (Math.round(x / SAMPLE_M) + 512) * 1048576 + (Math.round(y / SAMPLE_M) + 512) * 1024 + Math.round(z / SAMPLE_M) + 512;
        if (seen.has(k)) continue;
        seen.add(k);
        points.push(x, y, z);
      }
  }
  return new Float32Array(points);
}

function fill(points: Float32Array, e: ArrayLike<number>, groundAt: GroundAt, owner: number): void {
  const step = Math.max(SPOT_M, 1.5 * SAMPLE_M * Math.hypot(e[0], e[1], e[2]));
  const spots = new Map<number, Spot>();
  for (let n = 0; n < points.length; n += 3) {
    const px = points[n],
      py = points[n + 1],
      pz = points[n + 2];
    const x = e[0] * px + e[4] * py + e[8] * pz + e[12],
      y = e[1] * px + e[5] * py + e[9] * pz + e[13],
      z = e[2] * px + e[6] * py + e[10] * pz + e[14];
    const k = Math.round(x / step) * 1048576 + Math.round(z / step);
    let s = spots.get(k);
    if (!s) spots.set(k, (s = { x: 0, z: 0, n: 0, ground: groundAt(x, z), top: 0 }));
    const h = y - s.ground;
    if (h < KNEE_M || h > HEAD_M) continue;
    s.x += x;
    s.z += z;
    s.n++;
    s.top = Math.max(s.top, y);
  }
  for (const s of spots.values()) if (s.n) addThinPole(s.x / s.n, s.z / s.n, step * SPOT_FILL, undefined, false, s.top, owner);
}

export function solidToWalkers(p: Proto, m: THREE.Matrix4, groundAt: GroundAt, owner = NO_OWNER): void {
  const e = m.elements;
  let points = surfaces.get(p);
  if (!points) surfaces.set(p, (points = surfaceOf(p.pos, p.idx)));
  fill(points, e, groundAt, owner);
}

function isShown(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

/**
 * The same for a thing drawn on its own, such as a signboard, once it stands in its place. It stops nobody while it is hidden, and
 * a see-through part, such as the glow of its lamp, never does.
 */
export function meshSolidToWalkers(root: THREE.Object3D, groundAt: GroundAt): void {
  const owner = shareOwner(() => (isShown(root) ? 1 : 0));
  root.updateWorldMatrix(true, true);
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || (o.material as THREE.Material).transparent) return;
    const geo = o.geometry as THREE.BufferGeometry;
    const pos = geo.getAttribute("position");
    const idx = geo.index?.array ?? Array.from({ length: pos.count }, (_, i) => i);
    fill(surfaceOf(pos.array, idx), o.matrixWorld.elements, groundAt, owner);
  });
}
