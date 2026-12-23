import * as THREE from "three";
import { sightIn } from "./sight";

const CELL_M = 32;
const PAD_M = 2.5;
const MIN_INDICES = 9000;
/** Indices out of view that are drawn along, to save one more separate range. */
const BRIDGE = 6000;
const MAX_RANGES = 128;

type Indices = Uint16Array | Uint32Array;

interface Cells {
  index: THREE.BufferAttribute;
  count: number;
  /** min x, y, z, max x, y, z of each cell */
  box: Float32Array;
  start: Uint32Array;
}

interface MultiDraw {
  multiDrawElementsWEBGL(mode: number, counts: Int32Array, countsAt: number, type: number, offsets: Int32Array, offsetsAt: number, draws: number): void;
}

const cellsOf = new WeakMap<THREE.BufferGeometry, Cells>();
const planes = new Float32Array(24);
const FAR_PLANE = 20;
const starts = new Int32Array(MAX_RANGES);
const counts = new Int32Array(MAX_RANGES);
const offsets = new Int32Array(MAX_RANGES);
const _m = new THREE.Matrix4();
let ranges = 0;
let drawing: THREE.BufferGeometry | null = null;

const spread = (v: number): number => {
  let r = 0;
  for (let b = 0; b < 12; b++) r |= ((v >> b) & 1) << (2 * b);
  return r;
};

/** Orders the triangles by the square of ground they stand on, so that a part of the mesh is a few ranges of its index. The corners stay where they are. */
export function sortIntoCells(geometry: THREE.BufferGeometry, metres = CELL_M): void {
  const index = geometry.getIndex();
  const position = geometry.getAttribute("position");
  if (!index || !position || index.count < MIN_INDICES) return;
  const src = index.array as Indices;
  const pos = position.array;
  const step = position.itemSize;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  const rows = Math.floor((max.z - min.z) / metres) + 1;
  const cellAt = new Int32Array(rows * (Math.floor((max.x - min.x) / metres) + 1)).fill(-1);
  const triangles = src.length / 3;
  const keys: number[] = [];
  const cell = new Uint32Array(triangles);
  for (let t = 0; t < triangles; t++) {
    const v = src[t * 3] * step;
    const x = Math.floor((pos[v] - min.x) / metres);
    const z = Math.floor((pos[v + 2] - min.z) / metres);
    const g = x * rows + z;
    if (cellAt[g] < 0) {
      cellAt[g] = keys.length;
      keys.push(spread(x) | (spread(z) << 1));
    }
    cell[t] = cellAt[g];
  }
  const n = keys.length;
  if (n < 2) return;
  const rank = new Uint32Array(n);
  keys
    .map((_, i) => i)
    .sort((a, b) => keys[a] - keys[b])
    .forEach((i, r) => (rank[i] = r));
  const start = new Uint32Array(n + 1);
  for (let t = 0; t < triangles; t++) {
    cell[t] = rank[cell[t]];
    start[cell[t] + 1] += 3;
  }
  for (let i = 0; i < n; i++) start[i + 1] += start[i];
  const at = start.slice(0, n);
  const sorted = new (src.constructor as new (length: number) => Indices)(src.length);
  const box = new Float32Array(n * 6);
  for (let i = 0; i < n * 6; i++) box[i] = i % 6 < 3 ? Infinity : -Infinity;
  for (let t = 0; t < triangles; t++) {
    const i = cell[t];
    const lo = i * 6;
    for (let k = 0; k < 3; k++) {
      const v = src[t * 3 + k];
      sorted[at[i]++] = v;
      const x = pos[v * step],
        y = pos[v * step + 1],
        z = pos[v * step + 2];
      if (x < box[lo]) box[lo] = x;
      if (y < box[lo + 1]) box[lo + 1] = y;
      if (z < box[lo + 2]) box[lo + 2] = z;
      if (x > box[lo + 3]) box[lo + 3] = x;
      if (y > box[lo + 4]) box[lo + 4] = y;
      if (z > box[lo + 5]) box[lo + 5] = z;
    }
  }
  for (let i = 0; i < n * 6; i++) box[i] += i % 6 < 3 ? -PAD_M : PAD_M;
  src.set(sorted);
  index.needsUpdate = true;
  cellsOf.set(geometry, { index, count: n, box, start });
}

function inView(box: Float32Array, i: number): boolean {
  for (let p = 0; p < 24; p += 4) {
    const a = planes[p],
      b = planes[p + 1],
      c = planes[p + 2];
    if (a * box[a > 0 ? i + 3 : i] + b * box[b > 0 ? i + 4 : i + 1] + c * box[c > 0 ? i + 5 : i + 2] + planes[p + 3] < 0) return false;
  }
  return true;
}

/** The ranges of the index to draw for this camera, in `starts` and `counts`. */
function findRanges(cells: Cells, camera: THREE.Camera, world: THREE.Matrix4, sight: number): void {
  const e = _m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(world).elements;
  for (let axis = 0; axis < 3; axis++)
    for (let k = 0; k < 4; k++) {
      planes[axis * 8 + k] = e[k * 4 + 3] + e[k * 4 + axis];
      planes[axis * 8 + 4 + k] = e[k * 4 + 3] - e[k * 4 + axis];
    }
  if (sight < Number.POSITIVE_INFINITY) {
    for (let k = 0; k < 4; k++) planes[FAR_PLANE + k] = -e[k * 4 + 3];
    planes[FAR_PLANE + 3] += sight;
  }
  ranges = 0;
  const { start, box } = cells;
  for (let i = 0; i < cells.count; i++) {
    if (!inView(box, i * 6)) continue;
    const from = start[i],
      to = start[i + 1];
    const last = ranges - 1;
    if (last >= 0 && (from - starts[last] - counts[last] <= BRIDGE || ranges === MAX_RANGES)) counts[last] = to - starts[last];
    else {
      starts[ranges] = from;
      counts[ranges++] = to - from;
    }
  }
}

function before(
  renderer: THREE.WebGLRenderer,
  camera: THREE.Camera,
  geometry: THREE.BufferGeometry,
  world: THREE.Matrix4,
  sight = Number.POSITIVE_INFINITY,
): void {
  const cells = cellsOf.get(geometry);
  if (!cells || cells.index !== geometry.index) return;
  findRanges(cells, camera, world, sight);
  drawing = geometry;
  if (ranges > 1 && !renderer.extensions.has("WEBGL_multi_draw")) {
    counts[0] = starts[ranges - 1] + counts[ranges - 1] - starts[0];
    ranges = 1;
  }
  geometry.drawRange.start = ranges ? starts[0] : 0;
  geometry.drawRange.count = ranges ? counts[0] : 0;
}

/** Three has just drawn the first range, and its program and buffers are still bound: the others follow in one call. */
function after(renderer: THREE.WebGLRenderer, geometry: THREE.BufferGeometry): void {
  if (drawing !== geometry) return;
  drawing = null;
  geometry.drawRange.start = 0;
  geometry.drawRange.count = Infinity;
  if (ranges < 2) return;
  const gl = renderer.getContext();
  const wide = geometry.index!.array instanceof Uint32Array;
  let indices = 0;
  for (let i = 1; i < ranges; i++) {
    offsets[i] = starts[i] * (wide ? 4 : 2);
    indices += counts[i];
  }
  const ext = renderer.extensions.get("WEBGL_multi_draw") as MultiDraw;
  ext.multiDrawElementsWEBGL(gl.TRIANGLES, counts, 1, wide ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, offsets, 1, ranges - 1);
  renderer.info.render.calls++;
  renderer.info.render.triangles += indices / 3;
}

const beforeRender: THREE.Object3D["onBeforeRender"] = function (this: THREE.Object3D, renderer, _scene, camera, geometry, material) {
  before(renderer, camera, geometry, this.matrixWorld, sightIn(material));
};
const beforeGround: THREE.Object3D["onBeforeRender"] = function (this: THREE.Object3D, renderer, _scene, camera, geometry) {
  before(renderer, camera, geometry, this.matrixWorld);
};
const afterRender: THREE.Object3D["onAfterRender"] = (renderer, _scene, _camera, geometry) => after(renderer, geometry);
const beforeShadow: THREE.Object3D["onBeforeShadow"] = function (this: THREE.Object3D, renderer, _object, _camera, shadowCamera, geometry) {
  before(renderer, shadowCamera, geometry, this.matrixWorld);
};
const afterShadow: THREE.Object3D["onAfterShadow"] = (renderer, _object, _camera, _shadowCamera, geometry) => after(renderer, geometry);

/**
 * Draws only the parts of a large standing mesh that the camera, or the sun's shadow, can see.
 * Not for a mesh with several materials, or one that writes no depth, as its triangles change their order. A mesh with its own `onBeforeRender` is drawn whole.
 */
export function drawInCells<T extends THREE.Mesh>(mesh: T, metres = CELL_M): T {
  sortIntoCells(mesh.geometry, metres);
  mesh.onBeforeRender = beforeRender;
  mesh.onAfterRender = afterRender;
  mesh.onBeforeShadow = beforeShadow;
  mesh.onAfterShadow = afterShadow;
  return mesh;
}

/** The ground stays whole in falling snow: without it, a chair's hood or a window in front of it would be painted as if against the sky. */
export function drawGroundInCells<T extends THREE.Mesh>(mesh: T, metres: number): T {
  drawInCells(mesh, metres);
  mesh.onBeforeRender = beforeGround;
  return mesh;
}
