import { freeAfterUpload } from "../render/freeAfterUpload";
import * as THREE from "three";
import type { PisteData } from "../types";

/** What a style needs to paint a slope: which way the fell falls everywhere, and where on its run each spot of a piste lies. */
const CELL = 4;
const REACH = 21;
const SPAN_T = 64;
const HILL_N = 512;
const HILL_STEP = 14;
const HILL_MAX = 0.7;

export interface RunGrid {
  x0: number;
  z0: number;
  w: number;
  h: number;
  /** 32 bits a cell: heading (10 bits), metres right of the middle line (12 bits, 0 is no run), metres along the run (10 bits, starting over every 128 m). */
  data: Uint8Array;
}

const isRun = (p: PisteData): boolean => p.type === "downhill" || p.type === "snow_park";

function inside(points: PisteData["points"], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, az] = points[i],
      [bx, bz] = points[j];
    if (az > z !== bz > z && x < ax + ((bx - ax) * (z - az)) / (bz - az)) hit = !hit;
  }
  return hit;
}

const TURNS = 1024;
const ACROSS_MAX = 4095;
const LAP = 128;
const LAP_T = 1024;
const turnOf = (heading: number): number => Math.round((heading / (2 * Math.PI) + 1) * TURNS) & (TURNS - 1);
const headingOf = (turn: number): number => (turn / TURNS) * 2 * Math.PI;

export function runGrid(pistes: readonly PisteData[]): RunGrid {
  const runs = pistes.filter(isRun);
  let x0 = Infinity,
    z0 = Infinity,
    x1 = -Infinity,
    z1 = -Infinity;
  for (const p of runs)
    for (const [x, z] of p.points) {
      x0 = Math.min(x0, x);
      z0 = Math.min(z0, z);
      x1 = Math.max(x1, x);
      z1 = Math.max(z1, z);
    }
  if (!Number.isFinite(x0)) return { x0: 0, z0: 0, w: 1, h: 1, data: new Uint8Array(4) };
  x0 = Math.floor(x0 - REACH - CELL);
  z0 = Math.floor(z0 - REACH - CELL);
  const w = Math.ceil((x1 + REACH + CELL - x0) / CELL),
    h = Math.ceil((z1 + REACH + CELL - z0) / CELL);
  const data = new Uint8Array(w * h * 4);
  const best = new Float32Array(w * h).fill(REACH);
  const put = (i: number, turn: number, across: number, along: number) => {
    const t = Math.round(THREE.MathUtils.clamp((across + SPAN_T / 2) / SPAN_T, 0, 1) * ACROSS_MAX),
      l = Math.floor((THREE.MathUtils.euclideanModulo(along, LAP) / LAP) * LAP_T);
    data[i * 4] = turn >> 2;
    data[i * 4 + 1] = ((turn & 3) << 6) | (t >> 6);
    data[i * 4 + 2] = ((t & 63) << 2) | (l >> 8);
    data[i * 4 + 3] = l & 255;
  };
  const cells = (ax: number, az: number, bx: number, bz: number, fn: (i: number, x: number, z: number) => void) => {
    const c0 = Math.max(0, Math.floor((ax - x0) / CELL)),
      c1 = Math.min(w - 1, Math.floor((bx - x0) / CELL));
    const r0 = Math.max(0, Math.floor((az - z0) / CELL)),
      r1 = Math.min(h - 1, Math.floor((bz - z0) / CELL));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) fn(r * w + c, x0 + (c + 0.5) * CELL, z0 + (r + 0.5) * CELL);
  };
  runs.forEach((p) => {
    if (!p.area) return;
    let long = 0,
      heading = 0;
    p.points.forEach(([ax, az], i) => {
      const [bx, bz] = p.points[(i + 1) % p.points.length];
      const l = Math.hypot(bx - ax, bz - az);
      if (l > long) {
        long = l;
        heading = Math.atan2(bz - az, bx - ax);
      }
    });
    const xs = p.points.map((q) => q[0]),
      zs = p.points.map((q) => q[1]);
    const turn = turnOf(heading),
      ux = Math.cos(headingOf(turn)),
      uz = Math.sin(headingOf(turn));
    cells(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), (i, x, z) => {
      if (!inside(p.points, x, z)) return;
      put(i, turn, THREE.MathUtils.euclideanModulo(z * ux - x * uz, 20) - 10, x * ux + z * uz);
    });
  });
  runs.forEach((p) => {
    if (p.area) return;
    let done = 0;
    for (let k = 1; k < p.points.length; k++) {
      const [ax, az] = p.points[k - 1],
        [bx, bz] = p.points[k];
      const l = Math.hypot(bx - ax, bz - az);
      if (l < 0.5) continue;
      const ux = (bx - ax) / l,
        uz = (bz - az) / l;
      const turn = turnOf(Math.atan2(uz, ux));
      cells(Math.min(ax, bx) - REACH, Math.min(az, bz) - REACH, Math.max(ax, bx) + REACH, Math.max(az, bz) + REACH, (i, x, z) => {
        const along = THREE.MathUtils.clamp((x - ax) * ux + (z - az) * uz, 0, l);
        const far = Math.hypot(x - ax - ux * along, z - az - uz * along);
        if (far >= best[i]) return;
        best[i] = far;
        put(i, turn, -(x - ax) * uz + (z - az) * ux, done + (x - ax) * ux + (z - az) * uz);
      });
      done += l;
    }
  });
  return { x0, z0, w, h, data };
}

/** Red and green: how steeply the ground climbs along x and z. Blue: above a half on a brow, below it in a dip. */
export function hillPixels(heightAt: (x: number, z: number) => number, half: number, n = HILL_N): Uint8Array {
  const cell = (half * 2) / n;
  const h = new Float32Array(n * n);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) h[r * n + c] = heightAt((c + 0.5) * cell - half, (r + 0.5) * cell - half);
  const reach = Math.max(1, Math.round(HILL_STEP / cell));
  const at = (c: number, r: number) => h[THREE.MathUtils.clamp(r, 0, n - 1) * n + THREE.MathUtils.clamp(c, 0, n - 1)];
  const out = new Uint8Array(n * n * 4);
  const byte = (v: number) => Math.round(THREE.MathUtils.clamp(v * 0.5 + 0.5, 0, 1) * 255);
  const run = 2 * reach * cell,
    wide = reach * 3;
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const i = (r * n + c) * 4;
      out[i] = byte((at(c + reach, r) - at(c - reach, r)) / run / HILL_MAX);
      out[i + 1] = byte((at(c, r + reach) - at(c, r - reach)) / run / HILL_MAX);
      out[i + 2] = byte((at(c, r) - (at(c + wide, r) + at(c - wide, r) + at(c, r + wide) + at(c, r - wide)) / 4) / 5);
      out[i + 3] = 255;
    }
  return out;
}

const empty = (r: number, g: number, b: number, a: number) => {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1);
  t.needsUpdate = true;
  return t;
};

export const slopeUniforms = {
  uRunMap: { value: empty(0, 0, 0, 0) },
  uRunBox: { value: new THREE.Vector4(0, 0, 1, 1) },
  uHillMap: { value: empty(128, 128, 128, 255) },
  uHillHalf: { value: 1 },
};

/** Call once, when the world is ready. */
export function bakeSlopes(heightAt: (x: number, z: number) => number, half: number, pistes: readonly PisteData[]): void {
  const g = runGrid(pistes);
  const run = new THREE.DataTexture(g.data, g.w, g.h);
  run.needsUpdate = true;
  freeAfterUpload(run);
  slopeUniforms.uRunMap.value = run;
  slopeUniforms.uRunBox.value.set(g.x0, g.z0, g.w, g.h);
  const hill = new THREE.DataTexture(hillPixels(heightAt, half), HILL_N, HILL_N);
  hill.minFilter = hill.magFilter = THREE.LinearFilter;
  hill.needsUpdate = true;
  freeAfterUpload(hill);
  slopeUniforms.uHillMap.value = hill;
  slopeUniforms.uHillHalf.value = half;
}

/** `vec3 hillAt( xz )`: climb along x and z, and brow above zero or dip below. */
export const HILL_GLSL = `
uniform sampler2D uHillMap;
uniform float uHillHalf;
vec3 hillAt( vec2 p ) { return ( texture2D( uHillMap, ( p + uHillHalf ) / ( 2.0 * uHillHalf ) ).rgb * 2.0 - 1.0 - 0.0039 ) * vec3( ${HILL_MAX}, ${HILL_MAX}, 1.0 ); }
`;

/**
 * `bool runAt( xz, out down, out across, out along )`: the way the run goes, metres from its middle line and metres along it, from 0 to 128 and over again.
 * The slope beside a run answers too, up to 21 m from the middle. Of the four cells around a spot the run whose middle is nearest wins, so runs meet in a clean line.
 */
export const RUN_GLSL = `
uniform sampler2D uRunMap;
uniform vec4 uRunBox;
bool runAt( vec2 p, out vec2 down, out float across, out float along ) {
  down = vec2( 1.0, 0.0 );
  across = 99.0;
  along = 0.0;
  vec2 c = floor( ( p - uRunBox.xy ) / ${CELL}.0 - 0.5 );
  if ( c != clamp( c, vec2( 0.0 ), uRunBox.zw - 2.0 ) ) return false;
  for ( int i = 0; i < 4; i ++ ) {
    vec2 k = c + vec2( float( i & 1 ), float( i >> 1 ) );
    ivec4 r = ivec4( texelFetch( uRunMap, ivec2( k ), 0 ) * 255.0 + 0.5 );
    int t = ( r.g & 63 ) * 64 + ( r.b >> 2 );
    if ( t == 0 ) continue;
    float th = float( r.r * 4 + ( r.g >> 6 ) ) * ${((2 * Math.PI) / TURNS).toFixed(8)};
    vec2 d = vec2( cos( th ), sin( th ) ), off = p - uRunBox.xy - ( k + 0.5 ) * ${CELL}.0;
    float a = float( t ) * ${(SPAN_T / ACROSS_MAX).toFixed(10)} - ${SPAN_T / 2}.0 + dot( off, vec2( -d.y, d.x ) );
    if ( abs( a ) < abs( across ) ) { down = d; across = a; along = float( ( r.b & 3 ) * 256 + r.a ) * ${LAP / LAP_T} + dot( off, d ); }
  }
  along = mod( along, ${LAP}.0 );
  return across < 99.0;
}
`;
