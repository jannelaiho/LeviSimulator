import * as THREE from "three";
import type { ClimbShape } from "../sim/climbShapeTypes";
import type { ArtWorld } from "./hooks";

/** Ground shadows for styles on Low graphics, which has no shadow map: houses, trees and posts are cut into one small texture whose columns run along the sun. */
const N = 256;
const SPAN = 160;
const CELL = SPAN / N;
const MOVE = 12;
const TURN = 0.007;
const PROBE = 25; // half a cell of the world's obstacle grid: a query reads only the cell it stands in
const MIN_TAN = 0.09;
const SINK = 8;
const PEOPLE = 6;
const PEOPLE_RANGE = 26;

const AXIS = new Float32Array(4); // away from the sun x, z; the corner's across, along
const PLACE = new Float32Array(4); // 1 / span, base height, tan of the sun's height, 1 while in use
const CROWD = new Float32Array(PEOPLE * 4); // feet x, y, z, height
const texture = new THREE.DataTexture(new Uint16Array(N * N * 2), N, N, THREE.RGFormat, THREE.HalfFloatType);
texture.magFilter = texture.minFilter = THREE.LinearFilter;

export const castUniforms = {
  castMap: { value: texture },
  castAxis: { value: AXIS },
  castPlace: { value: PLACE },
  castCrowd: { value: CROWD },
};

/** `castShade( p, dist )`: how much of the sun is cut off at the world point `p`, `dist` metres from the camera. */
export const CAST_GLSL = `
uniform sampler2D castMap;
uniform vec4 castAxis, castPlace, castCrowd[ ${PEOPLE} ];
float castShade( vec3 p, float dist ) {
  if ( castPlace.w < 0.5 ) return 0.0;
  vec2 q = vec2( p.x * castAxis.y - p.z * castAxis.x, dot( p.xz, castAxis.xy ) );
  vec2 s = texture2D( castMap, ( q - castAxis.zw ) * castPlace.x ).rg;
  float shade = s.g > 0.02 ? smoothstep( 0.42, 0.58, s.g ) * step( p.y - castPlace.y + 0.12, s.r / s.g ) : 0.0;
  if ( dist > ${PEOPLE_RANGE + 12}.0 ) return shade;
  for ( int i = 0; i < ${PEOPLE}; i ++ ) {
    vec4 c = castCrowd[ i ];
    vec3 d = p - c.xyz;
    float along = dot( d.xz, castAxis.xy );
    float side = abs( d.x * castAxis.y - d.z * castAxis.x );
    if ( side > 0.4 || along < 0.12 ) continue;
    float h = ( d.y + along * castPlace.z ) / max( c.w, 0.01 );
    float k = ( h - 0.9 ) * 9.0;
    float w = h < 0.46 ? 0.15 : h < 0.8 ? 0.26 - 0.09 * smoothstep( 0.72, 0.8, h ) : 0.15 * sqrt( max( 1.0 - k * k, 0.0 ) );
    shade = max( shade, step( side, w * c.w * 0.6 ) * step( -0.1, h ) );
  }
  return shade;
}
`;

/** Heights are above `base`; a texel holds height times cover beside cover, so the edge between texels stays straight. */
export class CastMap {
  readonly top = new Float32Array(N * N);
  readonly cover = new Uint8Array(N * N);
  private ax = 0;
  private az = 1;
  private tan = 1;
  private u0 = 0;
  private v0 = 0;
  private base = 0;
  private exits = new Float32Array(32);

  begin(x: number, z: number, base: number, ax: number, az: number, tan: number): void {
    this.top.fill(0);
    this.cover.fill(0);
    this.ax = ax;
    this.az = az;
    this.tan = tan;
    this.base = base;
    this.u0 = Math.floor((x * az - z * ax - SPAN / 2) / CELL) * CELL;
    this.v0 = Math.floor((x * ax + z * az - SPAN / 2) / CELL) * CELL;
  }

  get cornerU(): number {
    return this.u0;
  }

  get cornerV(): number {
    return this.v0;
  }

  private column(i: number, from: number, y: number, ground: number): void {
    const v = (from - this.v0) / CELL - 0.5;
    const floor = ground - SINK;
    for (let j = Math.max(0, Math.ceil(v)); j < N; j++) {
      const h = y - (j - v) * CELL * this.tan;
      if (h < floor) return;
      const k = j * N + i;
      if (!this.cover[k] || h - this.base > this.top[k]) this.top[k] = h - this.base;
      this.cover[k] = 1;
    }
  }

  polygon(p: readonly number[], y: number, ground: number): void {
    const n = p.length;
    let lo = Infinity,
      hi = -Infinity;
    for (let k = 0; k < n; k += 2) {
      const u = p[k] * this.az - p[k + 1] * this.ax;
      lo = Math.min(lo, u);
      hi = Math.max(hi, u);
    }
    const i0 = Math.max(0, Math.round((lo - this.u0) / CELL)),
      i1 = Math.min(N - 1, Math.max(Math.round((lo - this.u0) / CELL), Math.round((hi - this.u0) / CELL) - 1));
    for (let i = i0; i <= i1; i++) {
      const u = Math.min(hi - 1e-4, Math.max(lo + 1e-4, this.u0 + (i + 0.5) * CELL));
      let count = 0;
      for (let k = 0, j = n - 2; k < n; j = k, k += 2) {
        const ua = p[j] * this.az - p[j + 1] * this.ax,
          ub = p[k] * this.az - p[k + 1] * this.ax;
        if (ua > u === ub > u || count === this.exits.length) continue;
        const va = p[j] * this.ax + p[j + 1] * this.az,
          vb = p[k] * this.ax + p[k + 1] * this.az;
        const v = va + ((vb - va) * (u - ua)) / (ub - ua);
        let s = count++;
        for (; s > 0 && this.exits[s - 1] > v; s--) this.exits[s] = this.exits[s - 1];
        this.exits[s] = v;
      }
      for (let e = 1; e < count; e += 2) this.column(i, this.exits[e], y, ground);
    }
  }

  cone(x: number, z: number, r: number, y: number, ground: number): void {
    const u = x * this.az - z * this.ax,
      v = x * this.ax + z * this.az;
    const i0 = Math.max(0, Math.round((u - r - this.u0) / CELL)),
      i1 = Math.min(N - 1, Math.round((u + r - this.u0) / CELL));
    for (let i = i0; i <= i1; i++) {
      const c = Math.abs(this.u0 + (i + 0.5) * CELL - u) / r;
      if (c < 1) this.column(i, v, ground + (y - ground) * (1 - c), ground);
    }
  }

  /** The border stays empty: the texture repeats its edge outwards, and a shadow there would run on for ever. */
  write(out: Uint16Array): void {
    const one = THREE.DataUtils.toHalfFloat(1);
    for (let k = 0; k < N * N; k++) {
      const i = k % N;
      const inside = i > 0 && i < N - 1 && k >= N && k < N * (N - 1);
      const covered = inside && this.cover[k] > 0;
      out[k * 2] = covered ? THREE.DataUtils.toHalfFloat(this.top[k]) : 0;
      out[k * 2 + 1] = covered ? one : 0;
    }
  }
}

let world: ArtWorld | null = null;
let map: CastMap | null = null;
const shapes: ClimbShape[] = [];
const houses: number[][] = [];
const quad = [0, 0, 0, 0, 0, 0, 0, 0];
const drawnAt = new THREE.Vector3(Infinity, 0, 0);
const drawnSun = new THREE.Vector3();
const near = new Float32Array(PEOPLE);

/** Call once, when the world is ready. */
export function castWorld(w: ArtWorld): void {
  world = w;
}

const addTree = (x: number, z: number, _r: number, h: number): void => {
  if (!map || !world) return;
  const g = world.heightAt(x, z);
  map.cone(x, z, Math.max(0.8, h * 0.17), g + h, g);
};

function addShape(m: CastMap, s: ClimbShape): void {
  if (s.poly) {
    if (houses.includes(s.poly)) return;
    houses.push(s.poly);
    return m.polygon(s.poly, s.base + s.h + (s.rise ?? 0) * 0.5, s.base);
  }
  if (s.h < 0.4) return;
  const w = s.circle ? s.hw * 0.8 : s.hw,
    d = s.circle ? w : s.hd;
  for (let k = 0; k < 4; k++) {
    const lx = k === 0 || k === 3 ? -w : w,
      lz = k < 2 ? -d : d;
    quad[k * 2] = s.x + lx * s.c + lz * s.s;
    quad[k * 2 + 1] = s.z - lx * s.s + lz * s.c;
  }
  m.polygon(quad, s.base + s.h, s.base);
}

function redraw(w: ArtWorld, at: THREE.Vector3): void {
  map ??= new CastMap();
  const sun = w.toLight;
  const flat = Math.hypot(sun.x, sun.z) || 1e-3;
  const tan = Math.max(MIN_TAN, sun.y / flat);
  const ax = -sun.x / flat,
    az = -sun.z / flat;
  const base = w.heightAt(at.x, at.z);
  houses.length = 0;
  map.begin(at.x, at.z, base, ax, az, tan);
  for (let dx = -SPAN / 2; dx <= SPAN / 2; dx += PROBE)
    for (let dz = -SPAN / 2; dz <= SPAN / 2; dz += PROBE) {
      const n = w.shapesNear(at.x + dx, at.z + dz, PROBE, shapes);
      for (let i = 0; i < n; i++) if (shapes[i].id === -1) addShape(map, shapes[i]);
    }
  w.eachTree(at.x, at.z, SPAN * 0.6, addTree);
  map.write(texture.image.data as Uint16Array);
  texture.needsUpdate = true;
  w.renderer.initTexture(texture); // every material holds its own copy, which only shares the uploaded picture
  AXIS[0] = ax;
  AXIS[1] = az;
  AXIS[2] = map.cornerU;
  AXIS[3] = map.cornerV;
  PLACE[0] = 1 / SPAN;
  PLACE[1] = base;
  PLACE[2] = tan;
  drawnAt.copy(at);
  drawnSun.copy(sun);
}

function placeCrowd(w: ArtWorld, at: THREE.Vector3): void {
  CROWD.fill(0);
  near.fill(PEOPLE_RANGE * PEOPLE_RANGE);
  const player = w.player();
  if (player) {
    CROWD[0] = player.x;
    CROWD[1] = player.y;
    CROWD[2] = player.z;
    CROWD[3] = 1.75;
  }
  const people = w.people();
  for (let i = 0; i < people.length; i++) {
    const b = people[i];
    if (b.role === "driver" || b.r > 1) continue;
    const d = (b.x - at.x) ** 2 + (b.z - at.z) ** 2;
    if (d >= near[PEOPLE - 1]) continue;
    let s = PEOPLE - 1;
    for (; s > 1 && near[s - 1] > d; s--) {
      near[s] = near[s - 1];
      CROWD.copyWithin(s * 4, s * 4 - 4, s * 4);
    }
    near[s] = d;
    CROWD[s * 4] = b.x;
    CROWD[s * 4 + 1] = b.y;
    CROWD[s * 4 + 2] = b.z;
    CROWD[s * 4 + 3] = b.h;
  }
}

/** Call every frame before drawing. */
export function castFrame(focus: THREE.Vector3, on: boolean): void {
  PLACE[3] = on && world ? 1 : 0;
  if (!PLACE[3] || !world) return;
  const moved = (focus.x - drawnAt.x) ** 2 + (focus.z - drawnAt.z) ** 2;
  if (moved > MOVE * MOVE || world.toLight.angleTo(drawnSun) > TURN) redraw(world, focus);
  placeCrowd(world, focus);
}
