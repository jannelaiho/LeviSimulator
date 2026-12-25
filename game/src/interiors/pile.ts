import * as THREE from "three";
import type { SurfaceAttributes } from "./surfaces";

type Numbers = Float32Array | Int16Array | Uint8Array | Uint32Array;

const _v = new THREE.Vector3();
const _n = new THREE.Matrix3();

function roomFor<T extends Numbers>(from: T, used: number, more: number): T {
  if (used + more <= from.length) return from;
  const to = new (from.constructor as new (n: number) => T)(Math.max(used + more, from.length * 2));
  to.set(from.subarray(0, used));
  return to;
}

/** Shapes put straight into one growing mesh: a room is thousands of small pieces, and a geometry object for each took most of the time a door did. */
export class Pile {
  private corners = 0;
  private indices = 0;
  private position = new Float32Array(0);
  private normal = new Float32Array(0);
  private color = new Float32Array(0);
  private index = new Uint32Array(0);
  private grain = new Int16Array(0);
  private surf = new Uint8Array(0);

  constructor(private readonly finished = false) {}

  add(base: THREE.BufferGeometry, place: THREE.Matrix4, color: THREE.Color, finish?: SurfaceAttributes): void {
    const pos = base.getAttribute("position");
    const nor = base.getAttribute("normal");
    const { array: index } = base.getIndex()!;
    const n = pos.count;
    const at = this.corners;
    this.position = roomFor(this.position, at * 3, n * 3);
    this.normal = roomFor(this.normal, at * 3, n * 3);
    this.color = roomFor(this.color, at * 3, n * 3);
    const { position, normal, color: paint } = this;
    _n.getNormalMatrix(place);
    for (let i = 0, o = at * 3; i < n; i++, o += 3) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(place);
      position[o] = _v.x;
      position[o + 1] = _v.y;
      position[o + 2] = _v.z;
      _v.fromBufferAttribute(nor, i).applyNormalMatrix(_n);
      normal[o] = _v.x;
      normal[o + 1] = _v.y;
      normal[o + 2] = _v.z;
      paint[o] = color.r;
      paint[o + 1] = color.g;
      paint[o + 2] = color.b;
    }
    if (finish) {
      this.grain = roomFor(this.grain, at * 4, n * 4);
      this.surf = roomFor(this.surf, at * 4, n * 4);
      this.grain.set(finish.grain.array, at * 4);
      this.surf.set(finish.surf.array, at * 4);
    }
    this.index = roomFor(this.index, this.indices, index.length);
    for (let i = 0; i < index.length; i++) this.index[this.indices + i] = index[i] + at;
    this.corners += n;
    this.indices += index.length;
  }

  get length(): number {
    return this.indices;
  }

  /** Everything added so far as one mesh, or null when that is nothing. */
  geometry(): THREE.BufferGeometry | null {
    const n = this.corners;
    if (!n) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.position.slice(0, n * 3), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(this.normal.slice(0, n * 3), 3));
    g.setAttribute("color", new THREE.BufferAttribute(this.color.slice(0, n * 3), 3));
    if (this.finished) {
      g.setAttribute("aGrain", new THREE.BufferAttribute(this.grain.slice(0, n * 4), 4, true));
      g.setAttribute("aSurf", new THREE.BufferAttribute(this.surf.slice(0, n * 4), 4, true));
    }
    const index = this.index.subarray(0, this.indices);
    g.setIndex(new THREE.BufferAttribute(n > 65535 ? index.slice() : new Uint16Array(index), 1));
    return g;
  }
}
