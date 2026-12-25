import { drawInCells } from "../render/cells";
import { VILLAGE_LIGHT_GLSL } from "./villageLight";
import { WIDE_STREETS } from "../place/venues";
import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import type { Pt, RoadData, RoadKind, WorldFeatures } from "../types";
import { HEIGHT_GLSL, type Heightfield, type TerrainUniforms } from "./terrain";
import type { WorldQueries } from "./queries";
import type { DoorInfo } from "./town";
import { STREET_GLSL, buildStreetWear, streetUniforms, updateStreets, type StreetStats } from "./streets";
import { RoadDeck } from "./roadDeck";
import { BEND_M, bendShare, END_MARKS_M, END_SNOW_M, endShare, ROAD_GONE, startsInItself } from "./roadEnd";
import { RoadOverlap, TUCK } from "./roadOverlap";
import { RoadRoom } from "./roadRoom";
import { xcNet } from "../sim/xcTrack";
import { pathAtTrackEnds } from "./pathAtTrackEnds";
import { isWalkwayRoad, WALKWAY_HALF_W, walkwayLines } from "./walkways";

const KIND: Record<RoadKind, number> = { main: 0, street: 1, service: 2, path: 3, track: 4 };
const PARK = 5;
const LIFT = [0.12, 0.1, 0.085, 0.05, 0.06, 0.075];
const ROAD_CHUNK = 900,
  PATH_CHUNK = 450;
const PATH_RANGE = 750;
const ROAD_RANGE = 3200;
const SINK = 0.03;
const WALKWAY_SEED = 200000;

const drawnKind = (r: RoadData): number => (isWalkwayRoad(r.id) ? KIND.path : (KIND[r.kind] ?? 2));

const liftOf = (kind: number, seed: number) => LIFT[kind] + ((seed * 7) % 3) * 0.004;

export interface ParkingBay {
  x: number;
  z: number;
  dx: number;
  dz: number;
  nx: number;
  nz: number;
}

class Buf {
  pos: number[] = [];
  nor: number[] = [];
  r: number[] = [];
  d: number[] = [];
  idx: number[] = [];
  over: number[] = [];
  get verts(): number {
    return this.pos.length / 3;
  }
}

const _n = new THREE.Vector3();

export class RoadSurface {
  readonly group = new THREE.Group();
  readonly counts = { roadKm: 0, pathKm: 0, doorPaths: 0, parkingPads: 0, triangles: 0 };
  private chunks: { mesh: THREE.Mesh; cx: number; cz: number; range: number; h: number }[] = [];
  private roadBufs = new Map<number, Buf>();
  private pathBufs = new Map<number, Buf>();
  streets: StreetStats | null = null;
  readonly deck: RoadDeck;
  private overlap: RoadOverlap;
  private room: RoadRoom;
  private self = -1;

  constructor(
    private hf: Heightfield,
    f: WorldFeatures,
    q: WorldQueries,
    doors: DoorInfo[],
    bays: ParkingBay[],
    tu: TerrainUniforms,
    heightTex: THREE.Texture,
    detailTex: THREE.Texture,
  ) {
    this.group.name = "roads";
    this.deck = new RoadDeck(hf.half);
    this.room = new RoadRoom(q, doors);
    const parts = f.roads.map((r) => (drawnKind(r) <= 2 && r.points.length > 1 ? this.room.parts(r.points, r.width / 2 + 0.25) : [r.points]));
    const lines = parts.map((p) => (p.length === 1 ? p[0] : p.flat()));
    this.overlap = new RoadOverlap(
      f.roads.map((r, i) => {
        const rank = drawnKind(r);
        return rank <= 2 && lines[i].length > 1 ? { points: lines[i], hw: r.width / 2 + 0.25, rank, lift: liftOf(rank, i) } : null;
      }),
    );
    const trackEnds = new Map<string, Pt[]>();
    for (const t of xcNet(f).trails) {
      const way = t.id.replace(/^piste|[#~].*$/g, "");
      const last = t.xs.length - 1;
      trackEnds.set(way, [...(trackEnds.get(way) ?? []), [t.xs[0], t.zs[0]], [t.xs[last], t.zs[last]]]);
    }
    f.roads.forEach((r, i) => {
      if (lines[i].length < 2) return;
      const k = drawnKind(r);
      const wide = k === 3 && r.name !== undefined && WIDE_STREETS.has(r.name) && Math.hypot(r.points[0][0] + 1460, r.points[0][1] + 1770) < 330;
      const hw = (wide ? Math.max(r.width, 8) : r.width) / 2 + (k <= 2 ? 0.25 : 0);
      this.self = k <= 2 && this.overlap.touches(i, lines[i], hw) ? i : -1;
      const ends = k > 2 ? trackEnds.get(r.id.slice(1)) : undefined;
      const points = ends ? pathAtTrackEnds(r.points, ends) : lines[i];
      if (points.length < 2) return;
      if (k > 2) this.counts.pathKm += this.ribbon(points, k, hw, i) / 1000;
      else
        for (const piece of parts[i]) {
          const open = [this.endsOpen(i, piece, r.points, hw), this.endsOpen(i, [...piece].reverse(), [...r.points].reverse(), hw)] as const;
          this.counts.roadKm += this.ribbon(piece, k, hw, i, true, open) / 1000;
        }
    });
    this.self = -1;
    walkwayLines.forEach((line, i) => {
      this.counts.pathKm += this.ribbon(line, KIND.path, WALKWAY_HALF_W, WALKWAY_SEED + i) / 1000;
    });
    for (const d of doors) {
      let x = d.x,
        z = d.z,
        len = 0,
        ok = false;
      for (let s = 1; s <= 30; s++) {
        x = d.x + d.nx * s;
        z = d.z + d.nz * s;
        const rd = q.nearestRoad(x, z);
        if (rd && rd.edge < 0.2) {
          ok = true;
          len = s;
          break;
        }
        if (s > 2 && q.nearBuilding(x, z, 0.3)) break;
      }
      if (!ok || len < 2) continue;
      this.ribbon(
        [
          [d.x - d.nx * 0.3, d.z - d.nz * 0.3],
          [x, z],
        ],
        3,
        0.8,
        100000 + this.counts.doorPaths,
        false,
      );
      this.counts.doorPaths++;
    }
    for (const b of bays) this.pad(b);
    this.streets = buildStreetWear(f, q, doors, bays);
    this.counts.roadKm = Math.round(this.counts.roadKm);
    this.counts.pathKm = Math.round(this.counts.pathKm);

    const mk = (paths: boolean) => {
      const m = new THREE.MeshLambertMaterial({ transparent: paths, depthWrite: !paths });
      m.polygonOffset = true;
      m.polygonOffsetFactor = -2;
      m.polygonOffsetUnits = -6;
      m.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, {
          uHeight: { value: heightTex },
          uDetail: { value: detailTex },
          uN: { value: hf.n },
          uCell: { value: hf.cell },
          uHalf: { value: hf.half },
          uOff: tu.uOff,
          uDetailR: tu.uDetailR,
          uGlowMap: tu.uGlowMap,
          uGlowStrength: tu.uGlowStrength,
          uFloodStrength: tu.uFloodStrength,
          uHiDetail: tu.uHiDetail,
          ...streetUniforms,
          ...tu.villageLight,
        });
        sh.vertexShader = sh.vertexShader
          .replace(
            "#include <common>",
            `#include <common>
attribute vec4 aR;
attribute vec3 aD;
uniform sampler2D uHeight;
uniform float uN, uCell, uHalf, uDetailR;
uniform vec2 uOff;
varying vec4 vR;
varying vec3 vRW;
varying vec2 vDir;
${HEIGHT_GLSL}`,
          )
          .replace(
            "#include <begin_vertex>",
            `vec3 transformed = vec3(position);
float eD = max(abs(position.x - uOff.x), abs(position.z - uOff.y));
float hb = hBil(position.xz);
transformed.y = ((uDetailR > 0.0 && eD < uDetailR - 24.0) ? hb : max(hb, hCoarse(position.xz))) + aD.z;
vR = aR; vRW = transformed; vDir = aD.xy;`,
          )
          .replace(
            "#include <project_vertex>",
            `vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
float dc = length(mvPosition.xyz);
mvPosition.xyz *= max(0.0, 1.0 - (0.02 + dc * 0.0004) / max(dc, 0.1));
gl_Position = projectionMatrix * mvPosition;`,
          );
        sh.fragmentShader = sh.fragmentShader
          .replace(
            "#include <common>",
            `#include <common>
uniform sampler2D uDetail, uGlowMap;
uniform float uGlowStrength, uFloodStrength, uHalf;
uniform float uHiDetail;
varying vec4 vR;
varying vec3 vRW;
varying vec2 vDir;
float hsh(vec2 p) { p = mod(p, 1024.0); return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float nz(vec2 p) { return texture2D(uDetail, p).r; }${STREET_GLSL.common}
${VILLAGE_LIGHT_GLSL}`,
          )
          .replace("#include <map_fragment>", ROAD_F + STREET_GLSL.frag + ROAD_END_F)
          .replace(
            "#include <normal_fragment_maps>",
            `#include <normal_fragment_maps>
normal = normalize(normal + mat3(viewMatrix) * vec3(perp.x, 0.0, perp.y) * gro * 0.1);`,
          )
          .replace(
            "#include <emissivemap_fragment>",
            `#include <emissivemap_fragment>
{
  float gl = texture2D(uGlowMap, (vRW.xz + uHalf) / (2.0 * uHalf)).r;
  totalEmissiveRadiance += diffuseColor.rgb * villageLight(vRW.xz, uGlowStrength);
  totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.68, 0.36) * gl * gl * uGlowStrength;
}${STREET_GLSL.emis}`,
          );
      };
      m.customProgramCacheKey = () => (paths ? "roads-paths" : "roads");
      artMaterial("roads", m);
      return m;
    };
    const roadMat = mk(false),
      pathMat = mk(true);
    const build = (bufs: Map<number, Buf>, mat: THREE.Material, range: number, order: number, size: number) => {
      const dim = Math.ceil((hf.half * 2) / size);
      for (const [k, b] of bufs) {
        if (!b.idx.length) continue;
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(b.pos, 3));
        g.setAttribute("normal", new THREE.Float32BufferAttribute(b.nor, 3));
        g.setAttribute("aR", new THREE.Float32BufferAttribute(b.r, 4));
        g.setAttribute("aD", new THREE.Float32BufferAttribute(b.d, 3));
        g.setIndex(b.verts > 65535 ? new THREE.Uint32BufferAttribute(b.idx, 1) : new THREE.Uint16BufferAttribute(b.idx, 1));
        g.computeBoundingSphere();
        g.boundingSphere!.radius += 1;
        const mesh = new THREE.Mesh(g, mat);
        // paths write no depth: where two cross, the last one drawn lies on top
        if (mat.depthWrite) drawInCells(mesh);
        mesh.matrixAutoUpdate = false;
        mesh.renderOrder = order;
        mesh.name = range === PATH_RANGE ? "paths" : "roads";
        this.group.add(mesh);
        this.counts.triangles += b.idx.length / 3;
        this.chunks.push({ mesh, cx: -hf.half + ((k % dim) + 0.5) * size, cz: -hf.half + (Math.floor(k / dim) + 0.5) * size, range, h: size * 0.71 });
      }
    };
    build(this.roadBufs, roadMat, ROAD_RANGE, 0, ROAD_CHUNK);
    build(this.pathBufs, pathMat, PATH_RANGE, 1, PATH_CHUNK);
    this.roadBufs.clear();
    this.pathBufs.clear();
  }

  tick(dt: number): void {
    updateStreets(dt);
  }

  update(camera: THREE.Camera): void {
    const p = camera.position;
    for (const c of this.chunks) {
      const bs = c.mesh.geometry.boundingSphere!;
      const d = Math.min(Math.hypot(c.cx - p.x, c.cz - p.z) - c.h, Math.hypot(bs.center.x - p.x, bs.center.z - p.z) - bs.radius);
      c.mesh.visible = d < c.range;
    }
  }

  private buf(kind: number, x: number, z: number): Buf {
    const path = kind === 3 || kind === 4;
    const size = path ? PATH_CHUNK : ROAD_CHUNK;
    const dim = Math.ceil((this.hf.half * 2) / size);
    const cx = Math.max(0, Math.min(dim - 1, Math.floor((x + this.hf.half) / size)));
    const cz = Math.max(0, Math.min(dim - 1, Math.floor((z + this.hf.half) / size)));
    const key = cz * dim + cx;
    const m = path ? this.pathBufs : this.roadBufs;
    let b = m.get(key);
    if (!b) m.set(key, (b = new Buf()));
    return b;
  }

  /** How little is left of the marks of the road being drawn, at a distance along it. */
  private wornAt: ((v: number) => number) | null = null;

  private vert(b: Buf, x: number, z: number, lift: number, u: number, v: number, kind: number, hw: number, dx: number, dz: number, cap = false): number {
    let over = -1,
      open = 0;
    if (this.self >= 0) {
      const p = this.overlap.probe(this.self, x, z);
      over = cap ? p.any : p.over;
      open = Math.min(0.8, Math.max(0, p.any)) / 2;
      lift -= SINK * Math.min(1, Math.max(0, over / TUCK));
    }
    if (this.wornAt) open = Math.max(open, this.wornAt(v));
    b.over.push(over);
    this.hf.normalAt(x, z, _n);
    b.pos.push(x, this.hf.heightAt(x, z) + lift, z);
    b.nor.push(_n.x, _n.y, _n.z);
    // the fraction of kind carries how far the point is inside another road, saving an attribute
    b.r.push(u, v, kind + open, hw);
    b.d.push(dx, dz, lift);
    return b.verts - 1;
  }

  private tri(b: Buf, i0: number, i1: number, i2: number): void {
    const o = b.over;
    const inside = +(o[i0] > TUCK) + +(o[i1] > TUCK) + +(o[i2] > TUCK);
    if (inside === 3) return;
    if (!inside) {
      b.idx.push(i0, i1, i2);
      return;
    }
    const t = [i0, i1, i2],
      out: number[] = [];
    for (let k = 0; k < 3; k++) {
      const a = t[k],
        c = t[(k + 1) % 3];
      if (o[a] <= TUCK) out.push(a);
      if (o[a] > TUCK !== o[c] > TUCK) out.push(a < c ? this.cut(b, a, c) : this.cut(b, c, a));
    }
    for (let k = 2; k < out.length; k++) b.idx.push(out[0], out[k - 1], out[k]);
  }

  private cut(b: Buf, a: number, c: number): number {
    const t = (TUCK - b.over[a]) / (b.over[c] - b.over[a]);
    for (const [arr, n] of [
      [b.pos, 3],
      [b.nor, 3],
      [b.r, 4],
      [b.d, 3],
      [b.over, 1],
    ] as [number[], number][])
      for (let k = 0; k < n; k++) arr.push(arr[a * n + k] + (arr[c * n + k] - arr[a * n + k]) * t);
    const i = b.verts - 1;
    b.pos[i * 3 + 1] = this.hf.heightAt(b.pos[i * 3], b.pos[i * 3 + 2]) + b.d[i * 3 + 2];
    return i;
  }

  private fan(
    b: Buf,
    x: number,
    z: number,
    tx: number,
    tz: number,
    hw: number,
    v0: number,
    kind: number,
    lift: number,
    full: boolean,
    along: 1 | -1 = 1,
  ): void {
    const nx = -tz,
      nz = tx;
    const c = this.vert(b, x, z, lift, 0, v0, kind, hw, tx, tz, !full);
    const open = kind > 2 || this.room.empty(x, z, hw);
    const rim = (ca: number, sa: number, u: number, v: number) => {
      const dx = tx * ca + nx * sa,
        dz = tz * ca + nz * sa;
      const far = open ? hw : this.room.round(x, z, dx, dz, hw);
      return this.vert(b, x + far * dx, z + far * dz, lift, u, v, kind, hw, tx, tz, !full);
    };
    const segs = full ? 14 : 8;
    const a0 = full ? -Math.PI : -Math.PI / 2,
      a1 = Math.PI / 2;
    let prev = -1;
    for (let i = 0; i <= segs; i++) {
      const a = a0 + ((a1 - a0) * i) / segs;
      const ca = Math.cos(a),
        sa = Math.sin(a);
      const r = rim(ca, sa, sa * along, v0 + hw * ca * along);
      if (prev >= 0) this.tri(b, c, r, prev);
      prev = r;
    }
    if (full) {
      for (let i = 1; i <= 4; i++) {
        const a = Math.PI / 2 + (Math.PI / 2) * (i / 4);
        const ca = Math.cos(a),
          sa = Math.sin(a);
        const r = rim(ca, sa, sa, v0 + hw * ca);
        this.tri(b, c, r, prev);
        prev = r;
      }
    }
  }

  private ribbon(pts: Pt[], kind: number, hw: number, seed: number, caps = true, dead: readonly [boolean, boolean] = [false, false]): number {
    const hf = this.hf;
    const xs: number[] = [],
      zs: number[] = [],
      vs: number[] = [],
      corner: boolean[] = [];
    let total = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x, z] = pts[i];
      if (i > 0) {
        const [px, pz] = pts[i - 1];
        const l = Math.hypot(x - px, z - pz);
        if (l < 0.05) continue;
        const n = Math.max(1, Math.round(l / 2));
        for (let s = 1; s < n; s++) {
          xs.push(px + ((x - px) * s) / n);
          zs.push(pz + ((z - pz) * s) / n);
          vs.push(total + (l * s) / n);
          corner.push(false);
        }
        total += l;
      }
      xs.push(x);
      zs.push(z);
      vs.push(total);
      corner.push(true);
    }
    const n = xs.length;
    if (n < 2 || total < 0.5) return 0;
    const closed = Math.hypot(xs[0] - xs[n - 1], zs[0] - zs[n - 1]) < 0.5 && n > 3;
    const tx = new Float32Array(n),
      tz = new Float32Array(n),
      mit = new Float32Array(n),
      sharp: boolean[] = [];
    const dirAt = (i: number): [number, number] => {
      const j = Math.min(n - 1, i + 1),
        k = j - 1;
      const l = Math.hypot(xs[j] - xs[k], zs[j] - zs[k]) || 1;
      return [(xs[j] - xs[k]) / l, (zs[j] - zs[k]) / l];
    };
    for (let i = 0; i < n; i++) {
      let a: [number, number], c: [number, number];
      if (closed && (i === 0 || i === n - 1)) {
        a = dirAt(n - 2);
        c = dirAt(0);
      } else if (i === 0) a = c = dirAt(0);
      else if (i === n - 1) a = c = dirAt(n - 2);
      else {
        a = dirAt(i - 1);
        c = dirAt(i);
      }
      let x = a[0] + c[0],
        z = a[1] + c[1];
      const l = Math.hypot(x, z) || 1;
      x /= l;
      z /= l;
      const cosHalf = Math.max(0.5, x * c[0] + z * c[1]);
      tx[i] = x;
      tz[i] = z;
      mit[i] = 1 / cosHalf;
      sharp.push(i > 0 && i < n - 1 && a[0] * c[0] + a[1] * c[1] < 0.8);
    }
    const wide = kind <= 2;
    const room = wide ? this.room.sides(xs, zs, vs, tx, tz, hw) : null;
    const halfAt = (i: number) => (room ? (room.left[i] + room.right[i]) / 2 : hw);
    const offAt = (i: number, s: number) => (halfAt(i) * s + (room ? (room.right[i] - room.left[i]) / 2 : 0)) * mit[i];
    const spots = wide ? [-1, -0.5, 0, 0.5, 1] : [-1, 0, 1];
    const heights = spots.map((s) => {
      const at = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        const o = offAt(i, s);
        at[i] = hf.heightAt(xs[i] - tz[i] * o, zs[i] + tx[i] * o);
      }
      return at;
    });
    let curved = false;
    for (let c = 1; c < spots.length; c += 2) {
      const [lo, mid, hi] = heights.slice(c - 1, c + 2);
      for (let i = 0; i < n && !curved; i++) curved = Math.abs(mid[i] - (lo[i] + hi[i]) / 2) > 0.05;
    }
    const joins = this.self >= 0,
      broad = joins && hw > 3;
    const bends = wide ? vs.filter((_, i) => sharp[i]) : [];
    const toEnd = (v: number) => Math.min(dead[0] ? v : Number.POSITIVE_INFINITY, dead[1] ? total - v : Number.POSITIVE_INFINITY);
    const toBend = (v: number) => bends.reduce((d, at) => Math.min(d, Math.abs(at - v)), Number.POSITIVE_INFINITY);
    if (dead[0] || dead[1] || bends.length) this.wornAt = (v) => Math.max(endShare(toEnd(v), hw), bendShare(toBend(v)));
    const zones = vs.map((v) => (toEnd(v) < END_SNOW_M ? 2 : toEnd(v) < END_MARKS_M ? 1 : toBend(v) < BEND_M ? 3 : 0));
    const across = wide ? (curved || broad ? [-1, -0.5, 0, 0.5, 1] : [-1, 0, 1]) : curved ? [-1, 0, 1] : [-1, 1];
    const lines = across.map((s) => heights[spots.indexOf(s)]);
    const fields: number[][] = [];
    if (joins)
      for (const s of across) {
        const any: number[] = [],
          over: number[] = [];
        for (let i = 0; i < n; i++) {
          const x = xs[i] - tz[i] * offAt(i, s),
            z = zs[i] + tx[i] * offAt(i, s);
          const p = this.overlap.probe(this.self, x, z);
          any.push(Math.min(1, Math.max(-0.5, p.any)));
          over.push(Math.min(1, Math.max(-0.5, p.over)));
        }
        fields.push(any, over);
      }
    let k = 0;
    const linear = (f: ArrayLike<number>, j: number, m: number, t: number, slack: number) => Math.abs(f[m] - f[k] - (f[j] - f[k]) * t) <= slack;
    const keep: number[] = [0];
    while (k < n - 1) {
      let best = k + 1;
      for (let j = k + 2; j < n && vs[j] - vs[k] < 30; j++) {
        let ok = true;
        for (let m = k + 1; m < j && ok; m++) {
          if (zones[m] !== zones[m + 1]) {
            ok = false;
            break;
          }
          if (corner[m] && Math.abs(tx[m] * tx[k] + tz[m] * tz[k]) < 0.9995) {
            ok = false;
            break;
          }
          const t = (vs[m] - vs[k]) / (vs[j] - vs[k]);
          for (const h of lines) {
            const e = h[m] - (h[k] + (h[j] - h[k]) * t);
            if (Math.abs(e) > 0.03) {
              ok = false;
              break;
            }
          }
          if (ok && !fields.every((f) => linear(f, j, m, t, 0.3))) ok = false;
          if (ok && room && !(linear(room.left, j, m, t, 0.05) && linear(room.right, j, m, t, 0.05))) ok = false;
        }
        if (!ok) break;
        best = j;
      }
      keep.push(best);
      k = best;
    }
    const lift0 = liftOf(kind, seed);
    if (room)
      for (let i = 1; i < n; i++) {
        const [ax, az, bx, bz] = [i - 1, i].flatMap((j) => [xs[j] - tz[j] * offAt(j, 0), zs[j] + tx[j] * offAt(j, 0)]);
        const nearEnd = !closed && Math.min(vs[i - 1], total - vs[i]) < 8;
        this.deck.segment(ax, az, bx, bz, Math.min(halfAt(i - 1), halfAt(i)), lift0 - (nearEnd ? 0.015 : 0));
      }
    else this.deck.polyline(pts, hw, lift0, closed ? 0 : 8, 0.015);
    const mid = keep[Math.floor(keep.length / 2)];
    const b = this.buf(kind, xs[mid], zs[mid]);
    const cols = across.length;
    let prevRow = -1;
    for (const i of keep) {
      const endD = closed ? 1e9 : Math.min(vs[i], total - vs[i]);
      const lift = lift0 - (endD < 8 ? 0.015 : 0);
      const nx = -tz[i],
        nz = tx[i];
      const row = b.verts;
      for (const s of across) {
        const o = offAt(i, s);
        this.vert(b, xs[i] + nx * o, zs[i] + nz * o, lift, s, vs[i], kind, halfAt(i), tx[i], tz[i]);
      }
      if (prevRow >= 0)
        for (let c = 0; c < cols - 1; c++) {
          const a = prevRow + c,
            bb = prevRow + c + 1,
            d = row + c,
            e = row + c + 1;
          this.tri(b, a, bb, d);
          this.tri(b, bb, e, d);
        }
      prevRow = row;
      if (sharp[i] && hw > 1.2) this.fan(b, xs[i], zs[i], tx[i], tz[i], hw, vs[i], kind, lift - 0.002, true);
    }
    if (caps && !closed) {
      const l0 = lift0 - 0.017;
      this.fan(b, xs[0], zs[0], -tx[0], -tz[0], hw, 0, kind, l0, false, -1);
      this.fan(b, xs[n - 1], zs[n - 1], tx[n - 1], tz[n - 1], hw, total, kind, l0, false);
    }
    this.wornAt = null;
    return total;
  }

  private endsOpen(road: number, points: readonly Pt[], whole: readonly Pt[], hw: number): boolean {
    const [x, z] = points[0];
    const uncut = x === whole[0][0] && z === whole[0][1];
    if (startsInItself(uncut ? whole : points, hw)) return false;
    return Math.max(Math.abs(x), Math.abs(z)) < this.hf.half - END_MARKS_M && this.overlap.probe(road, x, z).any < 0;
  }

  private pad(bay: ParkingBay): void {
    const b = this.buf(PARK, bay.x, bay.z);
    const lift = LIFT[PARK];
    this.deck.rect(bay.x, bay.z, bay.dx, bay.dz, 1.36, 2.9, lift);
    const row = b.verts;
    const up = bay.dx * bay.nz - bay.dz * bay.nx > 0;
    for (const a of [-1.36, 0, 1.36])
      for (const u of [0, 0.5, 1]) {
        const o = -2.9 + 5.8 * u;
        this.vert(b, bay.x + bay.dx * a + bay.nx * o, bay.z + bay.dz * a + bay.nz * o, lift, u, a, PARK, 2.9, bay.nx, bay.nz);
      }
    for (let r = 0; r < 2; r++)
      for (let c = 0; c < 2; c++) {
        const a = row + r * 3 + c,
          bb = a + 1,
          d = a + 3,
          e = d + 1;
        if (up) b.idx.push(a, bb, d, bb, e, d);
        else b.idx.push(a, d, bb, bb, d, e);
      }
    this.counts.parkingPads++;
  }
}

const ROAD_F = `
float u = vR.x, v = vR.y, hw = vR.w;
int kind = int(vR.z + 0.5);
vec2 wp = vRW.xz;
vec2 perp = vec2(-vDir.y, vDir.x);
float n1 = nz(wp / 9.0), n3 = nz(wp / 2.3), nf = nz(wp / 0.6);
float ax = u * hw;
float gro = 0.0;
float alpha = 1.0;
vec3 col;
vec3 sand = vec3(0.36, 0.3, 0.24) * (0.85 + 0.3 * nz(wp / 0.37));
if (kind <= 2) {
  float wear = kind == 0 ? 1.0 : kind == 1 ? 0.75 : 0.45;
  // ploughed, packed snow and ice
  col = (kind == 0 ? vec3(0.5, 0.48, 0.46) : kind == 1 ? vec3(0.53, 0.515, 0.5) : vec3(0.56, 0.555, 0.55)) * (0.9 + 0.2 * n3) * (0.94 + 0.12 * n1);
  col = mix(col, sand, smoothstep(0.55, 0.75, nz(wp / 4.0)) * wear * 0.25);
  float lane = kind == 2 ? 0.0 : hw * 0.47;
  float wt = 0.0;
  for (int s = 0; s < 2; s++) {
    float lc = (float(s) * 2.0 - 1.0) * lane;
    float wob = sin(v / 23.0 + float(s) * 2.0) * 0.15;
    wt = max(wt, 1.0 - smoothstep(0.16, 0.48, abs(abs(ax - lc - wob) - 0.82)));
  }
  wt *= 0.55 + 0.45 * nz(vec2(ax * 0.7, v / 7.0));
  col = mix(col, sand, wt * wear * 0.7);
  // fine tyre grooves along the road
  float gp = ax * 6.2832 / 0.12;
  gro = sin(gp) * (1.0 - smoothstep(0.15, 0.45, fwidth(gp) / 6.2832)) * wt * (0.4 + 0.6 * nz(wp / 1.1));
  col *= 1.0 - 0.025 * gro;
  // glazed ice between the wheel tracks
  float ice = smoothstep(0.62, 0.7, nz(wp / 6.0) * 0.7 + n3 * 0.3) * (1.0 - wt) * (1.0 - smoothstep(0.55, 0.8, abs(u)));
  col = mix(col, vec3(0.44, 0.49, 0.56), ice * 0.45);
  // a faint centre line peeking through on main roads
  if (kind == 0) {
    float cl = (1.0 - smoothstep(0.06, 0.1, abs(ax))) * step(fract(v / 12.0), 0.25) * smoothstep(0.5, 0.62, nz(wp / 5.0));
    col = mix(col, vec3(0.6, 0.47, 0.14), cl * 0.38);
  }
  // loose plough spill along the edges, meeting the snowbanks
  float shut = 1.0 - smoothstep(0.1, 0.6, (vR.z - float(kind)) * 2.0);
  float ed = smoothstep(0.84, 0.99, abs(u) + (nf - 0.5) * 0.1) * shut;
  col = mix(col, vec3(0.68, 0.7, 0.75) * (0.95 + 0.1 * nf), ed);
  // High tier: grey-brown slush in the tyre ruts, a packed darker band where the plough blade ran
  if (uHiDetail > 0.5) {
    float sl = 0.0;
    for (int s = 0; s < 2; s++) {
      float lc = (float(s) * 2.0 - 1.0) * lane;
      float wob = sin(v / 23.0 + float(s) * 2.0) * 0.15;
      sl = max(sl, 1.0 - smoothstep(0.06, 0.26, abs(abs(ax - lc - wob) - 0.82) + (nz(vec2(ax * 1.3, v / 2.1)) - 0.5) * 0.12));
    }
    float slB = smoothstep(0.3, 0.62, nz(vec2(ax * 0.5, v / 6.0)) * 0.65 + nz(wp / 1.3) * 0.35);
    sl *= slB * (0.45 + 0.55 * wear);
    vec3 slush = vec3(0.3, 0.27, 0.24) * (0.85 + 0.3 * nz(wp / 0.45));
    // lighter clumps of churned slush along the rut sides
    slush = mix(slush, vec3(0.5, 0.48, 0.47), smoothstep(0.68, 0.8, nz(wp / 0.28)) * 0.6);
    col = mix(col, slush, sl * 0.75);
    gro *= 1.0 - sl * 0.6;
    float eu = abs(u) + (nf - 0.5) * 0.08 + (n3 - 0.5) * 0.06;
    float pk = smoothstep(0.64, 0.76, eu) * (1.0 - smoothstep(0.88, 0.95, eu));
    col = mix(col, col * vec3(0.86, 0.85, 0.85) * (0.94 + 0.12 * nz(wp / 0.8)), pk * 0.8 * shut);
  }
} else if (kind == 3) {
  // trodden footpath with footprints of a couple of walkers
  col = vec3(0.6, 0.61, 0.66) * (0.93 + 0.12 * n3);
  float fp = 0.0;
  for (int k = 0; k < 2; k++) {
    float fk = float(k);
    float lx = (hsh(vec2(floor(v / 9.0 + fk * 0.5), fk)) - 0.5) * max(hw - 0.4, 0.1);
    float st = (v + fk * 0.31) / 0.68;
    float side = mod(floor(st), 2.0) * 2.0 - 1.0;
    vec2 q = vec2((ax - lx - side * 0.11) / 0.055, (fract(st) - 0.5) * 0.68 / 0.13);
    fp = max(fp, 1.0 - smoothstep(0.6, 1.0, length(q)));
  }
  fp *= 1.0 - smoothstep(0.03, 0.08, fwidth(v));
  col *= 1.0 - fp * 0.2;
  alpha = 1.0 - smoothstep(0.55, 1.0, abs(u) + (nf - 0.5) * 0.3);
} else if (kind == 4) {
  // snowmobile track: tread band with ribs, ski runner grooves either side
  col = vec3(0.61, 0.62, 0.67) * (0.93 + 0.12 * n3);
  float band = 1.0 - smoothstep(0.3, 0.42, abs(ax));
  float rp = v * 6.2832 / 0.09;
  float rib = sin(rp) * (1.0 - smoothstep(0.15, 0.45, fwidth(rp) / 6.2832));
  col *= 1.0 - band * (0.07 + 0.04 * rib);
  float run = 1.0 - smoothstep(0.03, 0.06, abs(abs(ax) - 0.55));
  col *= 1.0 - run * 0.08;
  alpha = 1.0 - smoothstep(0.6, 1.0, abs(u) + (nf - 0.5) * 0.3);
} else {
  // parking bay: packed snow, tyre marks in and out, bay lines barely visible
  col = vec3(0.6, 0.6, 0.62) * (0.92 + 0.16 * n3);
  float tm = (1.0 - smoothstep(0.12, 0.32, abs(abs(v) - 0.8))) * smoothstep(1.0, 0.6, u);
  col = mix(col, sand, tm * 0.3 * (0.5 + 0.5 * nz(wp / 1.3)));
  float bl = (1.0 - smoothstep(0.03, 0.08, 1.36 - abs(v))) * smoothstep(0.1, 0.18, u) * (1.0 - smoothstep(0.85, 0.92, u)) * smoothstep(0.45, 0.6, nz(wp / 3.0));
  col = mix(col, vec3(0.74, 0.72, 0.6), bl * 0.35);
  col = mix(col, vec3(0.68, 0.7, 0.75), smoothstep(0.86, 1.0, u + (nf - 0.5) * 0.1));
}
diffuseColor = vec4(col, alpha);
`;

const ROAD_END_F = `
{
  ${ROAD_GONE}
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.68, 0.7, 0.75) * (0.95 + 0.1 * nf), smoothstep(0.0, 0.6, roadGone + (n3 - 0.5) * 0.5 * step(0.001, roadGone)));
}`;
