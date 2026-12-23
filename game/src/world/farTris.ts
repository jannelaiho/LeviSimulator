import * as THREE from "three";
import { sortIntoCells } from "../render/cells";

export interface FarTier {
  from: number;
  minArea: number;
}

export const FAR_PROPS: readonly FarTier[] = [
  { from: 250, minArea: 0.02 },
  { from: 400, minArea: 0.06 },
];

const HYSTERESIS = 15;
const BUILDS_PER_FRAME = 3;
let builds = BUILDS_PER_FRAME;

export const farTrisFrame = (): void => {
  builds = BUILDS_PER_FRAME;
};
const MIN_SAVED = 0.08;
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();

export function thinGeometry(src: THREE.BufferGeometry, minArea: number): THREE.BufferGeometry | null {
  const index = src.getIndex();
  const pos = src.getAttribute("position") as THREE.BufferAttribute | undefined;
  if (!index || !pos) return null;
  const from = index.array as Uint16Array | Uint32Array;
  const count = Math.min(from.length, src.drawRange.count);
  const keep = new (from.constructor as new (n: number) => Uint16Array | Uint32Array)(count);
  let n = 0;
  const min2 = minArea * 2;
  for (let i = 0; i < count; i += 3) {
    _a.fromBufferAttribute(pos, from[i]);
    _b.fromBufferAttribute(pos, from[i + 1]).sub(_a);
    _c.fromBufferAttribute(pos, from[i + 2]).sub(_a);
    if (_b.cross(_c).length() < min2) continue;
    keep[n++] = from[i];
    keep[n++] = from[i + 1];
    keep[n++] = from[i + 2];
  }
  if (n > count * (1 - MIN_SAVED)) return null;
  const g = new THREE.BufferGeometry();
  for (const name of Object.keys(src.attributes)) g.setAttribute(name, src.getAttribute(name));
  g.setIndex(new THREE.BufferAttribute(keep.slice(0, n), 1));
  g.boundingSphere = src.boundingSphere?.clone() ?? null;
  g.boundingBox = src.boundingBox?.clone() ?? null;
  return g;
}

export class FarLod {
  private near: THREE.BufferGeometry | null = null;
  private variants: (THREE.BufferGeometry | null | undefined)[] = [];
  private tier = 0;

  constructor(
    private readonly tiers: readonly FarTier[],
    private readonly x: number,
    private readonly z: number,
    private readonly h: number,
  ) {}

  reset(m: THREE.Mesh): void {
    this.variants.length = 0;
    this.tier = 0;
    if (this.near) m.geometry = this.near;
  }

  nearGeometry(m: THREE.Mesh): THREE.BufferGeometry {
    return this.near ?? m.geometry;
  }

  apply(m: THREE.Mesh, cx: number, cz: number): void {
    const near = (this.near ??= m.geometry);
    const gap = Math.hypot(Math.max(0, Math.abs(this.x - cx) - this.h), Math.max(0, Math.abs(this.z - cz) - this.h));
    let t = this.tier;
    while (t < this.tiers.length && gap >= this.tiers[t].from) t++;
    while (t > 0 && gap < this.tiers[t - 1].from - HYSTERESIS) t--;
    this.tier = t;
    let g = near;
    for (let i = t; i > 0; i--) {
      let v = this.variants[i];
      if (v === undefined) {
        if (builds <= 0) return;
        builds--;
        v = this.variants[i] = thinGeometry(near, this.tiers[i - 1].minArea);
        if (v) sortIntoCells(v);
      }
      if (v) {
        g = v;
        break;
      }
    }
    if (m.geometry !== g) m.geometry = g;
  }
}
