import type { RoadData, RoadKind } from "../types";
import type { Rng } from "./rng";

export interface NetRoad {
  kind: RoadKind;
  width: number;
  pts: Float32Array;
  n: number;
  node: Int32Array;
  /** Metres from point i to i + 1. */
  len: Float64Array;
}

export interface Cursor {
  r: number;
  i: number;
  dir: 1 | -1;
  t: number;
}

/** How likely a way out of a junction is, by its kind and the cosine of the turn onto it (1 straight on, -1 back). */
export type Weigh = (kind: RoadKind, turnCos: number) => number;

const CELL = 100;
const ALONGSIDE_COS = 0.95;
const ALONGSIDE_MIN_M = 3;
const ALONGSIDE_MAX_M = 9;

export function copyCursor(to: Cursor, from: Cursor): void {
  to.r = from.r;
  to.i = from.i;
  to.dir = from.dir;
  to.t = from.t;
}

export class RoadNet {
  readonly roads: NetRoad[] = [];
  readonly links: number[][] = [];
  readonly segR: number[] = [];
  readonly segI: number[] = [];
  readonly segX: number[] = [];
  readonly segZ: number[] = [];
  readonly segL: number[] = [];
  private grid = new Map<number, number[]>();
  /** Metres to a road alongside each piece, as where a street has a road for each direction: NaN until looked up. */
  private readonly gaps: Float32Array[] = [];
  private readonly shut = new Map<number, boolean>();
  private crossed = new Map<number, number[]>();

  constructor(
    data: RoadData[],
    kinds: RoadKind[],
    private readonly wallAcross: ((ax: number, az: number, bx: number, bz: number) => boolean) | null = null,
  ) {
    const keep = new Set(kinds);
    const key = (x: number, z: number) => `${Math.round(x * 2)},${Math.round(z * 2)}`;
    const count = new Map<string, number>();
    const sel = data.filter((r) => keep.has(r.kind) && r.points.length >= 2);
    for (const r of sel) for (const [x, z] of r.points) count.set(key(x, z), (count.get(key(x, z)) ?? 0) + 1);
    const nodeId = new Map<string, number>();
    for (const rd of sel) {
      const n = rd.points.length;
      const pts = new Float32Array(n * 2);
      const node = new Int32Array(n).fill(-1);
      const lens = new Float64Array(n - 1);
      const ri = this.roads.length;
      rd.points.forEach(([x, z], i) => {
        pts[i * 2] = x;
        pts[i * 2 + 1] = z;
        const k = key(x, z);
        if ((count.get(k) ?? 0) > 1 || i === 0 || i === n - 1) {
          let id = nodeId.get(k);
          if (id === undefined) {
            id = this.links.length;
            nodeId.set(k, id);
            this.links.push([]);
          }
          node[i] = id;
          this.links[id].push(ri, i);
        }
      });
      this.roads.push({ kind: rd.kind, width: rd.width, pts, n, node, len: lens });
      this.gaps.push(new Float32Array(n - 1).fill(NaN));
      for (let i = 0; i < n - 1; i++) {
        const ax = pts[i * 2],
          az = pts[i * 2 + 1],
          bx = pts[i * 2 + 2],
          bz = pts[i * 2 + 3];
        const len = Math.hypot(bx - ax, bz - az);
        lens[i] = len;
        if (len < 0.5) continue;
        const s = this.segR.length;
        this.segR.push(ri);
        this.segI.push(i);
        this.segX.push((ax + bx) / 2);
        this.segZ.push((az + bz) / 2);
        this.segL.push(len);
        const ck = this.cellKey((ax + bx) / 2, (az + bz) / 2);
        let c = this.grid.get(ck);
        if (!c) this.grid.set(ck, (c = []));
        c.push(s);
        for (let cx = Math.floor(Math.min(ax, bx) / CELL); cx <= Math.floor(Math.max(ax, bx) / CELL); cx++)
          for (let cz = Math.floor(Math.min(az, bz) / CELL); cz <= Math.floor(Math.max(az, bz) / CELL); cz++) {
            const k = cx * 100000 + cz;
            const l = this.crossed.get(k);
            if (l) l.push(s);
            else this.crossed.set(k, [s]);
          }
      }
    }
  }

  /** The piece from point i to i + 1 of a road runs through a building: nobody walks it. Looked up once, when first needed. */
  isShut(r: number, i: number): boolean {
    if (!this.wallAcross) return false;
    const k = r * 4096 + i;
    let s = this.shut.get(k);
    if (s === undefined) {
      const p = this.roads[r].pts;
      s = this.wallAcross(p[i * 2], p[i * 2 + 1], p[i * 2 + 2], p[i * 2 + 3]);
      this.shut.set(k, s);
    }
    return s;
  }

  /** Metres to the road that runs alongside, Infinity where none does. */
  beside(c: Cursor): number {
    const i = c.dir === 1 ? c.i : c.i - 1,
      gaps = this.gaps[c.r];
    if (Number.isNaN(gaps[i])) gaps[i] = this.gapBeside(c.r, i);
    return gaps[i];
  }

  private gapBeside(r: number, i: number): number {
    const p = this.roads[r].pts,
      long = this.roads[r].len[i] || 1;
    const x = (p[i * 2] + p[i * 2 + 2]) / 2,
      z = (p[i * 2 + 1] + p[i * 2 + 3]) / 2,
      dx = (p[i * 2 + 2] - p[i * 2]) / long,
      dz = (p[i * 2 + 3] - p[i * 2 + 1]) / long;
    let gap = Infinity;
    for (const cx of [x - ALONGSIDE_MAX_M, x + ALONGSIDE_MAX_M])
      for (const cz of [z - ALONGSIDE_MAX_M, z + ALONGSIDE_MAX_M])
        for (const s of this.crossed.get(this.cellKey(cx, cz)) ?? []) {
          const i2 = this.segI[s] * 2,
            q = this.roads[this.segR[s]].pts,
            l2 = this.segL[s];
          if (this.segR[s] === r) continue;
          const ex = (q[i2 + 2] - q[i2]) / l2,
            ez = (q[i2 + 3] - q[i2 + 1]) / l2;
          if (Math.abs(dx * ex + dz * ez) < ALONGSIDE_COS) continue;
          const along = (x - q[i2]) * ex + (z - q[i2 + 1]) * ez,
            away = Math.abs((x - q[i2]) * ez - (z - q[i2 + 1]) * ex);
          if (along > 0 && along < l2 && away > ALONGSIDE_MIN_M && away < ALONGSIDE_MAX_M) gap = Math.min(gap, away);
        }
    return gap;
  }

  shutPiece(s: number): boolean {
    return this.isShut(this.segR[s], this.segI[s]);
  }

  private cellKey(x: number, z: number): number {
    return Math.floor(x / CELL) * 100000 + Math.floor(z / CELL);
  }

  segmentsNear(x: number, z: number, radius: number, out: number[] = []): number[] {
    out.length = 0;
    const r2 = radius * radius;
    const c0 = Math.floor((x - radius) / CELL),
      c1 = Math.floor((x + radius) / CELL);
    const d0 = Math.floor((z - radius) / CELL),
      d1 = Math.floor((z + radius) / CELL);
    for (let cx = c0; cx <= c1; cx++)
      for (let cz = d0; cz <= d1; cz++) {
        const c = this.grid.get(cx * 100000 + cz);
        if (!c) continue;
        for (const s of c) if ((this.segX[s] - x) ** 2 + (this.segZ[s] - z) ** 2 < r2 && !this.isShut(this.segR[s], this.segI[s])) out.push(s);
      }
    return out;
  }

  segLen(c: Cursor): number {
    return this.roads[c.r].len[c.dir === 1 ? c.i : c.i - 1];
  }

  sample(c: Cursor, out: Float64Array | number[]): void {
    const p = this.roads[c.r].pts;
    const a = c.i * 2,
      b = (c.i + c.dir) * 2;
    const dx = p[b] - p[a],
      dz = p[b + 1] - p[a + 1];
    const l = this.segLen(c) || 1;
    const f = Math.min(1, c.t / l);
    out[0] = p[a] + dx * f;
    out[1] = p[a + 1] + dz * f;
    out[2] = dx / l;
    out[3] = dz / l;
  }

  /** Where a car stands that turns round `room` metres before a dead end, not at it. */
  sampleShort(c: Cursor, room: number, out: Float64Array | number[]): void {
    this.sample(c, out);
    const long = this.segLen(c);
    let by = 0;
    if (c.t < room && this.endsAt(c.r, c.i)) by = Math.min(room, long) - c.t;
    if (long - c.t < room && this.endsAt(c.r, c.i + c.dir)) by = Math.max(0, long - room) - c.t;
    out[0] += out[2] * by;
    out[1] += out[3] * by;
  }

  /** Whether only one open piece of road meets this point. */
  private endsAt(r: number, i: number): boolean {
    const node = this.roads[r].node[i];
    let open = 0;
    if (node < 0) open = this.openAt(r, i);
    else for (let k = 0, ln = this.links[node]; k < ln.length; k += 2) open += this.openAt(ln[k], ln[k + 1]);
    return open < 2;
  }
  private openAt(r: number, i: number): number {
    return (i > 0 && !this.isShut(r, i - 1) ? 1 : 0) + (i < this.roads[r].n - 1 && !this.isShut(r, i) ? 1 : 0);
  }

  /** From the piece i to v of road r onto the piece i2 to j of road r2. */
  private turnCos(r: number, i: number, v: number, r2: number, i2: number, j: number): number {
    const p = this.roads[r].pts,
      q = this.roads[r2].pts;
    const ax = p[v * 2] - p[i * 2],
      az = p[v * 2 + 1] - p[i * 2 + 1],
      bx = q[j * 2] - q[i2 * 2],
      bz = q[j * 2 + 1] - q[i2 * 2 + 1];
    const long = Math.sqrt((ax * ax + az * az) * (bx * bx + bz * bz));
    return long > 0 ? (ax * bx + az * bz) / long : 1;
  }

  private readonly cands: number[] = [];

  advance(c: Cursor, dist: number, rng: Rng, weight?: Weigh): boolean {
    let ok = true;
    let guard = 0;
    c.t += dist;
    while (guard++ < 16) {
      const L = this.segLen(c);
      if (c.t < L) break;
      c.t -= L;
      const road = this.roads[c.r];
      const v = c.i + c.dir;
      const node = road.node[v];
      const { r, i } = c;
      let chosen = false;
      if (node >= 0) {
        const ln = this.links[node];
        let total = 0;
        const cands = this.cands;
        cands.length = 0;
        for (let k = 0; k < ln.length; k += 2) {
          const r2 = ln[k],
            i2 = ln[k + 1];
          const rr = this.roads[r2];
          for (let d = 1; d >= -1; d -= 2) {
            const j = i2 + d;
            if (j < 0 || j >= rr.n) continue;
            if ((r2 === r && j === i) || this.isShut(r2, Math.min(i2, j))) continue;
            const w = weight ? weight(rr.kind, this.turnCos(r, i, v, r2, i2, j)) : 1;
            if (w <= 0) continue;
            const straight = r2 === r ? 2.5 : 1;
            cands.push(r2, i2, d, w * straight);
            total += w * straight;
          }
        }
        if (total > 0) {
          let x = rng.next() * total;
          for (let k = 0; k < cands.length; k += 4) {
            x -= cands[k + 3];
            if (x <= 0 || k + 4 >= cands.length) {
              c.r = cands[k];
              c.i = cands[k + 1];
              c.dir = cands[k + 2] as 1 | -1;
              chosen = true;
              break;
            }
          }
        }
      } else if (v + c.dir >= 0 && v + c.dir < road.n && !this.isShut(r, Math.min(v, v + c.dir))) {
        c.i = v;
        chosen = true;
      }
      if (!chosen) {
        c.i = v;
        c.dir = -c.dir as 1 | -1;
        ok = false;
      }
    }
    return ok;
  }

  cursorAt(s: number, rng: Rng): Cursor {
    const r = this.segR[s],
      i = this.segI[s];
    const t = rng.next() * this.segL[s];
    if (rng.chance(0.5)) return { r, i, dir: 1, t };
    return { r, i: i + 1, dir: -1, t: this.segL[s] - t };
  }

  nearest(x: number, z: number, radius: number): Cursor | null {
    let bd = radius * radius,
      br = -1,
      bi = 0,
      bt = 0;
    const c1 = Math.floor((x + radius) / CELL),
      d1 = Math.floor((z + radius) / CELL);
    for (let cx = Math.floor((x - radius) / CELL); cx <= c1; cx++)
      for (let cz = Math.floor((z - radius) / CELL); cz <= d1; cz++) {
        const segs = this.crossed.get(cx * 100000 + cz);
        if (!segs) continue;
        for (const s of segs) {
          const r = this.segR[s],
            i = this.segI[s];
          const p = this.roads[r].pts;
          const ax = p[i * 2],
            az = p[i * 2 + 1],
            dx = p[i * 2 + 2] - ax,
            dz = p[i * 2 + 3] - az;
          const l2 = dx * dx + dz * dz || 1;
          const f = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
          const d = (ax + dx * f - x) ** 2 + (az + dz * f - z) ** 2;
          if (d < bd && !this.isShut(r, i)) {
            bd = d;
            br = r;
            bi = i;
            bt = f * Math.sqrt(l2);
          }
        }
      }
    return br < 0 ? null : { r: br, i: bi, dir: 1, t: bt };
  }
}
