// Physical snowbanks: a sparse height grid of "snow above the terrain" rasterised from the very meshes
//   depthAt(x, z)  metres of bank snow above the bare terrain at x, z (0 = no bank). Bilinear, ~O(1).
// Storage: 0.4 m cells, 6.4 m tiles of Uint8 centimetres in one pooled buffer + a Map of tile offsets (only
import type * as THREE from "three";
import type { Heightfield } from "./terrain";

const CELL = 0.4;
const TN = 16;
const KEY_OFF = 4096;

const tkey = (tx: number, tz: number) => (tz + KEY_OFF) * 8192 + (tx + KEY_OFF);

export class SnowBankField {
  private tiles = new Map<number, number>();
  private pool = new Uint8Array(TN * TN * 4096);
  private used = 0;
  tris = 0;
  buildMs = 0;

  /** Geometries still to rasterise, the one in progress, and how far into it (triangle index, then its heights). */
  private todo: THREE.BufferGeometry[] = [];
  private cur: THREE.BufferGeometry | null = null;
  private at = 0;
  private H: Float32Array | null = null;
  private done = false;

  /**
   * The bank meshes are rasterised a slice at a time by build(), so loading does not wait for them: until it is
   * done depthAt reads 0 where nothing has been drawn into the grid yet.
   */
  constructor(
    private hf: Heightfield,
    sources: THREE.Object3D[],
    names = ["snowbanks", "wall-drifts"],
  ) {
    for (const src of sources)
      src.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && names.includes(m.name)) this.todo.push(m.geometry);
      });
  }

  get finished(): boolean {
    return this.done;
  }

  /** Rasterises until the deadline (performance.now() ms); true once every triangle is in. */
  build(deadline: number): boolean {
    const t0 = performance.now();
    while (!this.done) {
      if (!this.cur) {
        const g = this.todo.shift();
        if (!g) {
          this.pool = this.pool.slice(0, this.used);
          this.done = true;
          break;
        }
        if (!g.getAttribute("position")) continue;
        this.cur = g;
        this.at = 0;
        this.H = this.heights(g);
      }
      if (this.triangles(this.cur, deadline)) {
        this.cur = null;
        this.H = null;
      }
      if (performance.now() >= deadline) break;
    }
    this.buildMs += performance.now() - t0;
    return this.done;
  }

  get tileCount(): number {
    return this.tiles.size;
  }

  get bytes(): number {
    return this.pool.byteLength;
  }

  private heights(g: THREE.BufferGeometry): Float32Array {
    const pos = g.getAttribute("position");
    const n = pos.count;
    const P = pos.array as ArrayLike<number>;
    const st = (pos as THREE.BufferAttribute).itemSize ?? 3;
    const H = new Float32Array(n);
    for (let i = 0; i < n; i++) H[i] = P[i * st + 1] - this.hf.heightAt(P[i * st], P[i * st + 2]);
    return H;
  }

  /** Rasterises triangles from this.at on; true when the geometry is finished. */
  private triangles(g: THREE.BufferGeometry, deadline: number): boolean {
    const pos = g.getAttribute("position");
    const P = pos.array as ArrayLike<number>;
    const st = (pos as THREE.BufferAttribute).itemSize ?? 3;
    const H = this.H as Float32Array;
    const idx = g.getIndex();
    const I = idx ? idx.array : null;
    const end = I ? I.length : pos.count;
    const tri = (a: number, b: number, c: number) =>
      this.raster(P[a * st], P[a * st + 2], H[a], P[b * st], P[b * st + 2], H[b], P[c * st], P[c * st + 2], H[c]);
    for (let n = 0; this.at + 2 < end; this.at += 3) {
      if (I) tri(I[this.at], I[this.at + 1], I[this.at + 2]);
      else tri(this.at, this.at + 1, this.at + 2);
      if ((++n & 255) === 0 && performance.now() >= deadline) {
        this.at += 3;
        return false;
      }
    }
    return true;
  }

  private raster(ax: number, az: number, ah: number, bx: number, bz: number, bh: number, cx: number, cz: number, ch: number): void {
    if (ah <= 0.01 && bh <= 0.01 && ch <= 0.01) return;
    const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(det) < 1e-6) return;
    this.tris++;
    // inclusive sample range, one sample of margin so the bilinear read reaches the edges
    const i0 = Math.floor(Math.min(ax, bx, cx) / CELL) - 1,
      i1 = Math.ceil(Math.max(ax, bx, cx) / CELL) + 1;
    const j0 = Math.floor(Math.min(az, bz, cz) / CELL) - 1,
      j1 = Math.ceil(Math.max(az, bz, cz) / CELL) + 1;
    for (let j = j0; j <= j1; j++) {
      const z = j * CELL;
      for (let i = i0; i <= i1; i++) {
        const x = i * CELL;
        const w0 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det;
        const w1 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
        const h = w0 * ah + w1 * bh + w2 * ch;
        if (h > 0.005) this.put(i, j, h);
      }
    }
  }

  private put(i: number, j: number, h: number): void {
    const tx = Math.floor(i / TN),
      tz = Math.floor(j / TN);
    const k = tkey(tx, tz);
    let t = this.tiles.get(k);
    if (t === undefined) {
      if (this.used + TN * TN > this.pool.length) {
        const np = new Uint8Array(this.pool.length * 2);
        np.set(this.pool);
        this.pool = np;
      }
      this.tiles.set(k, (t = this.used));
      this.cK = NaN;
      this.used += TN * TN;
    }
    const o = t + (j - tz * TN) * TN + (i - tx * TN);
    const v = Math.min(255, Math.round(h * 100));
    if (v > this.pool[o]) this.pool[o] = v;
  }

  private cK = NaN;
  private cT: number | undefined;

  private sample(i: number, j: number): number {
    const tx = Math.floor(i / TN),
      tz = Math.floor(j / TN);
    const k = tkey(tx, tz);
    let t: number | undefined;
    if (k === this.cK) t = this.cT;
    else {
      t = this.tiles.get(k);
      this.cK = k;
      this.cT = t;
    }
    return t === undefined ? 0 : this.pool[t + (j - tz * TN) * TN + (i - tx * TN)];
  }

  /** Metres of bank snow above the bare terrain at (x, z); 0 where there is no bank. */
  depthAt(x: number, z: number): number {
    if (!Number.isFinite(x + z)) return 0;
    const gx = x / CELL,
      gz = z / CELL;
    const i = Math.floor(gx),
      j = Math.floor(gz);
    const tx = Math.floor(i / TN),
      tz = Math.floor(j / TN);
    const k = tkey(tx, tz);
    if (k !== this.cK) {
      this.cK = k;
      this.cT = this.tiles.get(k);
    }
    const fi = gx - i,
      fj = gz - j;
    if (this.cT === undefined && (i + 1) % TN !== 0 && (j + 1) % TN !== 0) return 0;
    const a = this.sample(i, j),
      b = this.sample(i + 1, j),
      c = this.sample(i, j + 1),
      d = this.sample(i + 1, j + 1);
    if (a + b + c + d === 0) return 0;
    return ((a + (b - a) * fi) * (1 - fj) + (c + (d - c) * fi) * fj) / 100;
  }
}
