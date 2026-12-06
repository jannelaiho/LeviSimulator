// Geometry helpers for merged, vertex-coloured static meshes (props, building details).
// Everything is merged per chunk and per material so the draw-call count stays low.
import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** A prototype part: geometry (indexed or not) with a flat colour baked in. */
export interface Part {
  geo: THREE.BufferGeometry;
  color: THREE.Color;
  /** multiply the flat colour by the geometry's own colour attribute (a shaded gradient baked in) */
  vertexColors?: boolean;
}

/** Prototype = pre-merged parts with position/normal/color(/uv) and an index. */
export class Proto {
  readonly pos: Float32Array;
  readonly nor: Float32Array;
  readonly col: Float32Array;
  readonly uv: Float32Array | null;
  readonly idx: Uint32Array;
  constructor(parts: Part[], keepUv = false) {
    const pos: number[] = [],
      nor: number[] = [],
      col: number[] = [],
      uv: number[] = [],
      idx: number[] = [];
    for (const p of parts) {
      const g = p.geo;
      if (!g.getAttribute("normal")) g.computeVertexNormals();
      const pa = g.getAttribute("position"),
        na = g.getAttribute("normal"),
        ua = g.getAttribute("uv"),
        ca = p.vertexColors ? g.getAttribute("color") : undefined;
      const base = pos.length / 3;
      for (let i = 0; i < pa.count; i++) {
        pos.push(pa.getX(i), pa.getY(i), pa.getZ(i));
        nor.push(na.getX(i), na.getY(i), na.getZ(i));
        if (ca) col.push(p.color.r * ca.getX(i), p.color.g * ca.getY(i), p.color.b * ca.getZ(i));
        else col.push(p.color.r, p.color.g, p.color.b);
        if (keepUv) uv.push(ua ? ua.getX(i) : 0, ua ? ua.getY(i) : 0);
      }
      if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(base + g.index.getX(i));
      else for (let i = 0; i < pa.count; i++) idx.push(base + i);
    }
    this.pos = new Float32Array(pos);
    this.nor = new Float32Array(nor);
    this.col = new Float32Array(col);
    this.uv = keepUv ? new Float32Array(uv) : null;
    this.idx = new Uint32Array(idx);
  }
  get triangles(): number {
    return this.idx.length / 3;
  }
}

const _n = new THREE.Matrix3();
const _v = new THREE.Vector3();

/** Accumulates transformed prototypes into one indexed geometry. */
export class MeshBuilder {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  uv: number[] = [];
  idx: number[] = [];
  extra: number[] = []; // optional per-vertex vec4 (e.g. flame base + seed)
  constructor(
    readonly withUv = false,
    readonly withExtra = false,
  ) {}

  get empty(): boolean {
    return this.idx.length === 0;
  }

  /** Add a prototype transformed by `m`. `tint` multiplies colours; `paint` replaces the colour of
   *  vertices whose prototype colour equals PAINT (magenta). `extra` fills the vec4 attribute. */
  add(p: Proto, m: THREE.Matrix4, tint?: THREE.Color | null, paint?: THREE.Color | null, extra?: number[]): void {
    _n.getNormalMatrix(m);
    const base = this.pos.length / 3;
    const e = m.elements;
    for (let i = 0; i < p.pos.length; i += 3) {
      const x = p.pos[i],
        y = p.pos[i + 1],
        z = p.pos[i + 2];
      this.pos.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
      _v.set(p.nor[i], p.nor[i + 1], p.nor[i + 2])
        .applyMatrix3(_n)
        .normalize();
      this.nor.push(_v.x, _v.y, _v.z);
      let r = p.col[i],
        g = p.col[i + 1],
        b = p.col[i + 2];
      if (paint && r === 1 && g === 0 && b === 1) {
        r = paint.r;
        g = paint.g;
        b = paint.b;
      }
      if (tint) {
        r *= tint.r;
        g *= tint.g;
        b *= tint.b;
      }
      this.col.push(r, g, b);
      if (this.withExtra) this.extra.push(...(extra ?? [0, 0, 0, 0]));
    }
    if (this.withUv) {
      if (p.uv) for (let i = 0; i < p.uv.length; i++) this.uv.push(p.uv[i]);
      else for (let i = 0; i < p.pos.length / 3; i++) this.uv.push(0, 0);
    }
    for (let i = 0; i < p.idx.length; i++) this.idx.push(base + p.idx[i]);
  }

  /** Raw triangle with explicit colour (normals computed per face). */
  tri(a: number[], b: number[], c: number[], color: THREE.Color): void {
    const base = this.pos.length / 3;
    const ux = b[0] - a[0],
      uy = b[1] - a[1],
      uz = b[2] - a[2];
    const vx = c[0] - a[0],
      vy = c[1] - a[1],
      vz = c[2] - a[2];
    _v.set(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx).normalize();
    for (const p of [a, b, c]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(_v.x, _v.y, _v.z);
      this.col.push(color.r, color.g, color.b);
      if (this.withUv) this.uv.push(0, 0);
      if (this.withExtra) this.extra.push(0, 0, 0, 0);
    }
    this.idx.push(base, base + 1, base + 2);
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    if (this.withUv) g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.withExtra) g.setAttribute("aExtra", new THREE.Float32BufferAttribute(this.extra, 4));
    const n = this.pos.length / 3;
    g.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

// ---------- primitive shortcuts (all return fresh geometries in local units) ----------
export const C = (c: THREE.ColorRepresentation) => new THREE.Color(c);
/** Sentinel colour: replaced by MeshBuilder.add(..., paint). */
export const PAINT = new THREE.Color(1, 0, 1);

export function box(w: number, h: number, d: number, x = 0, y = 0, z = 0): THREE.BufferGeometry {
  const m = Math.min(w, h, d);
  if (m < 0.06) return new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  return bevelBox(w, h, d, Math.min(0.09, m * 0.2)).translate(x, y, z);
}

const bevelCache = new Map<string, THREE.BufferGeometry>();
/**
 * Box with chamfered edges and corners whose normals blend across the chamfer, so edges catch the light
 * like rounded ones (44 triangles instead of RoundedBoxGeometry's hundreds). Same outer size as BoxGeometry.
 */
export function bevelBox(w: number, h: number, d: number, r: number): THREE.BufferGeometry {
  const key = `${w.toFixed(4)},${h.toFixed(4)},${d.toFixed(4)},${r.toFixed(4)}`;
  const hit = bevelCache.get(key);
  if (hit) return hit.clone();
  const hx = w / 2,
    hy = h / 2,
    hz = d / 2;
  const pos: number[] = [],
    nor: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  // vertex id for corner (sx, sy, sz in {0,1}) on the face of axis a
  const vid = (sx: number, sy: number, sz: number, a: number) => ((sx * 2 + sy) * 2 + sz) * 3 + a;
  for (let sx = 0; sx < 2; sx++)
    for (let sy = 0; sy < 2; sy++)
      for (let sz = 0; sz < 2; sz++) {
        const s = [sx ? 1 : -1, sy ? 1 : -1, sz ? 1 : -1];
        const hh = [hx, hy, hz];
        for (let a = 0; a < 3; a++) {
          const p = [0, 1, 2].map((k) => s[k] * (k === a ? hh[k] : hh[k] - r));
          pos.push(p[0], p[1], p[2]);
          const n = [0, 0, 0];
          n[a] = s[a];
          nor.push(n[0], n[1], n[2]);
          const [u, v] = a === 0 ? [p[2] / d + 0.5, p[1] / h + 0.5] : a === 1 ? [p[0] / w + 0.5, p[2] / d + 0.5] : [p[0] / w + 0.5, p[1] / h + 0.5];
          uv.push(u, v);
        }
      }
  const P = (i: number) => new THREE.Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
  const tri = (a: number, b: number, c: number) => {
    const pa = P(a),
      pb = P(b),
      pc = P(c);
    const n = pb.clone().sub(pa).cross(pc.clone().sub(pa));
    const cen = pa.add(pb).add(pc);
    if (n.dot(cen) >= 0) idx.push(a, b, c);
    else idx.push(a, c, b);
  };
  const quad = (a: number, b: number, c: number, d2: number) => {
    tri(a, b, c);
    tri(a, c, d2);
  };
  // faces
  for (let s = 0; s < 2; s++) {
    quad(vid(s, 0, 0, 0), vid(s, 1, 0, 0), vid(s, 1, 1, 0), vid(s, 0, 1, 0));
    quad(vid(0, s, 0, 1), vid(1, s, 0, 1), vid(1, s, 1, 1), vid(0, s, 1, 1));
    quad(vid(0, 0, s, 2), vid(1, 0, s, 2), vid(1, 1, s, 2), vid(0, 1, s, 2));
  }
  // edge chamfers: along x (between y and z faces), along y (x/z), along z (x/y)
  for (let i = 0; i < 2; i++)
    for (let j = 0; j < 2; j++) {
      quad(vid(0, i, j, 1), vid(1, i, j, 1), vid(1, i, j, 2), vid(0, i, j, 2));
      quad(vid(i, 0, j, 0), vid(i, 1, j, 0), vid(i, 1, j, 2), vid(i, 0, j, 2));
      quad(vid(i, j, 0, 0), vid(i, j, 1, 0), vid(i, j, 1, 1), vid(i, j, 0, 1));
    }
  // corners
  for (let sx = 0; sx < 2; sx++) for (let sy = 0; sy < 2; sy++) for (let sz = 0; sz < 2; sz++) tri(vid(sx, sy, sz, 0), vid(sx, sy, sz, 1), vid(sx, sy, sz, 2));
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  bevelCache.set(key, g);
  return g.clone();
}
export function cyl(rt: number, rb: number, h: number, seg = 8, x = 0, y = 0, z = 0, open = false): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(rt, rb, h, seg, 1, open).translate(x, y, z);
}
export function sphere(r: number, ws = 8, hs = 6, x = 0, y = 0, z = 0): THREE.BufferGeometry {
  return new THREE.SphereGeometry(r, ws, hs).translate(x, y, z);
}
/** Cylinder between two points. */
export function rod(a: THREE.Vector3, b: THREE.Vector3, r: number, seg = 5): THREE.BufferGeometry {
  const d = new THREE.Vector3().subVectors(b, a);
  const len = d.length();
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1, true);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  g.applyQuaternion(q);
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}
/** Plane facing +z with uvs remapped into an atlas rect [u0,v0,u1,v1]. */
export function atlasQuad(w: number, h: number, rect: number[], x = 0, y = 0, z = 0, ry = 0): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.getAttribute("uv") as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, rect[0] + uv.getX(i) * (rect[2] - rect[0]), rect[1] + uv.getY(i) * (rect[3] - rect[1]));
  if (ry) g.rotateY(ry);
  return g.translate(x, y, z);
}
/** Squash/deform a geometry's vertices with a function (for lumpy snow, lopsided snowmen...). */
export function deform(g: THREE.BufferGeometry, fn: (v: THREE.Vector3) => void): THREE.BufferGeometry {
  if (!g.index) {
    // polyhedra come unindexed (faceted): weld them so the deformed shape shades smoothly
    g.deleteAttribute("normal");
    g.deleteAttribute("uv");
    g = mergeVertices(g, 1e-4);
  }
  const p = g.getAttribute("position") as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    fn(v);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

/** Matrix from position, yaw (radians around y) and uniform/vector scale. */
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
export function place(x: number, y: number, z: number, yaw = 0, sx = 1, sy = sx, sz = sx, out = new THREE.Matrix4()): THREE.Matrix4 {
  _q.setFromAxisAngle(_up, yaw);
  return out.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
}
/** Same, with an extra tilt so the object follows a ground normal. */
export function placeTilted(x: number, y: number, z: number, yaw: number, normal: THREE.Vector3, s = 1, out = new THREE.Matrix4()): THREE.Matrix4 {
  const qy = new THREE.Quaternion().setFromAxisAngle(_up, yaw);
  const qt = new THREE.Quaternion().setFromUnitVectors(_up, normal);
  return out.compose(_p.set(x, y, z), qt.multiply(qy), _s.set(s, s, s));
}

/** Spatial buckets of MeshBuilders so distant props can be culled/hidden per chunk. */
export class Chunked {
  readonly map = new Map<number, MeshBuilder>();
  constructor(
    readonly size: number,
    readonly half: number,
    readonly withUv = false,
    readonly withExtra = false,
  ) {}
  key(x: number, z: number): number {
    const dim = Math.ceil((this.half * 2) / this.size);
    const cx = Math.max(0, Math.min(dim - 1, Math.floor((x + this.half) / this.size)));
    const cz = Math.max(0, Math.min(dim - 1, Math.floor((z + this.half) / this.size)));
    return cz * dim + cx;
  }
  at(x: number, z: number): MeshBuilder {
    const k = this.key(x, z);
    let b = this.map.get(k);
    if (!b) this.map.set(k, (b = new MeshBuilder(this.withUv, this.withExtra)));
    return b;
  }
  centre(k: number): [number, number] {
    const dim = Math.ceil((this.half * 2) / this.size);
    return [-this.half + ((k % dim) + 0.5) * this.size, -this.half + (Math.floor(k / dim) + 0.5) * this.size];
  }
}
