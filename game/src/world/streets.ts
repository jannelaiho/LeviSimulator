// Worn winter street surfaces: packed, polished grey-brown snow with darker wheel tracks that wear through to
// damp asphalt in patches (more on the busy main road, at junctions, in braking zones, at crossings and bus bays),
// a dirty centre ridge, brown slush at the edges, sand grit ("hiekoitus") on pavements and crossings, faint zebra
// paint where worn, tyre tracks into parking bays, wet patches under lamps and by heated venue doors, manhole covers
// in a melted ring, and a lamp / sky sheen on wet and icy patches (Medium / High only).
//
// One extra layer on the existing road ribbon material (world/roads.ts): no meshes, draw calls or passes of its
// own, and it never changes a height (World.heightAt reads the road deck, not this). Inputs: road-space u / v of
// the ribbons, world-space noise (the terrain detail texture) and a small "street wear" map built here once at
// load from world data only (features, doors, bus stops), the same on every client. The maths is in streetWear.ts.
//
//   wear map RGBA (1024², 1.56 m/texel over the village; 512² on Low):
//     R  extra wear: junctions, braking zones before them, bus-stop bays
//     G  zebra crossing field (nested rectangles -> thresholded in the shader for crisp-ish edges)
//     B  wet / melted: heated venue doors, bus bays
//     A  traffic of the road there (0 = no data -> default by road class)
//
// Weather / season (weather/state.ts `wx`) and falling snow (render/weather.ts) modulate it through uStreetWx:
// spring / vappu = more bare asphalt, puddles and brown slush; blizzard / fresh powder / heavy snowfall = whiter
// with faint tracks; cold = more ice.
import * as THREE from "three";
import type { WorldFeatures } from "../types";
import type { WorldQueries } from "./queries";
import type { DoorInfo } from "./town";
import { quality } from "../render/quality";
import { LOW_END } from "../ui/device";
import { weather } from "../render/weather";
import { wx } from "../weather/state";
import { STREETS_ENABLED } from "../flags";
import {
  VILLAGE_X,
  VILLAGE_Z,
  WEAR_RES,
  WEAR_RES_LOW,
  WEAR_SIZE,
  WEAR_X0,
  WEAR_Z0,
  brakingLine,
  inWearBox,
  roadTraffic,
  streetWeather,
  type StreetWeatherIn,
} from "./streetWear";

export const streetUniforms = {
  uStreetWear: { value: null as THREE.Texture | null },
  /** x0, z0, 1 / size, on */
  uStreetBox: { value: new THREE.Vector4(WEAR_X0, WEAR_Z0, 1 / WEAR_SIZE, 0) },
  /** melt (bare + slush), fresh snow, ice, wet */
  uStreetWx: { value: new THREE.Vector4(0, 0, 0.25, 0) },
  /** 0 low (colour only), 1 medium, 2 high */
  uStreetTier: { value: 1 },
};

/** Debug / screenshots: ?streets=spring|vappu|powder|cold|winter forces the weather input. */
let forced: string | null = null;
let forceChecked = false;
let snapped = false;

export interface StreetStats {
  /** wear map texels per side */
  res: number;
  junctions: number;
  crossings: number;
  busBays: number;
  doors: number;
  ms: number;
  hash: number;
}

/** Build the wear map (once, at load). Deterministic from world data. */
export function buildStreetWear(f: WorldFeatures, q: WorldQueries, doors: DoorInfo[], bays: { x: number; z: number }[] = []): StreetStats {
  const t0 = performance.now();
  const stats: StreetStats = { res: 0, junctions: 0, crossings: 0, busBays: 0, doors: 0, ms: 0, hash: 0 };
  if (!STREETS_ENABLED || typeof document === "undefined") return stats;
  // Low graphics gets a quarter of the texture memory; the tier is read once, at load
  const RES = quality.tier === "low" || LOW_END ? WEAR_RES_LOW : WEAR_RES;
  const s = RES / WEAR_SIZE;
  const X = (x: number) => (x - WEAR_X0) * s,
    Z = (z: number) => (z - WEAR_Z0) * s;
  const inBox = inWearBox;
  const mk = () => {
    const c = document.createElement("canvas");
    c.width = c.height = RES;
    const x = c.getContext("2d", { willReadFrequently: true })!;
    x.fillStyle = "#000";
    x.fillRect(0, 0, RES, RES);
    x.lineCap = x.lineJoin = "round";
    return { c, x };
  };
  const A = mk(),
    T = mk();
  const a = A.x,
    t = T.x;
  const roadKinds = new Set(["main", "street", "service"]);
  const isRoad = (k: string) => roadKinds.has(k);
  const deg = new Float32Array(f.roads.length);
  const junc: { x: number; z: number; w: number; owner: number; end: 0 | 1 }[] = [];

  // ---- junctions: road ends that touch another road
  f.roads.forEach((r, i) => {
    if (!isRoad(r.kind) || r.points.length < 2) return;
    for (const end of [0, 1] as const) {
      const p = end ? r.points[r.points.length - 1] : r.points[0];
      if (!inBox(p[0], p[1], 40)) continue;
      const hit = q.nearestRoad(p[0], p[1], i, roadKinds);
      if (!hit || hit.edge > 1.5) continue;
      deg[i]++;
      deg[hit.owner]++;
      junc.push({ x: p[0], z: p[1], w: Math.max(r.width, hit.width), owner: i, end });
    }
  });
  stats.junctions = junc.length;

  // ---- traffic per road (A): class, distance to the village, connections, a stable per-road wobble
  t.globalCompositeOperation = "lighten";
  f.roads.forEach((r, i) => {
    if (!isRoad(r.kind) || r.points.length < 2) return;
    if (!r.points.some(([x, z]) => inBox(x, z, 20))) return;
    let d = 1e9;
    for (const [x, z] of r.points) d = Math.min(d, Math.hypot(x - VILLAGE_X, z - VILLAGE_Z));
    const tr = roadTraffic(r.kind, d, deg[i], r.id);
    const v = Math.round(255 * tr);
    t.strokeStyle = `rgb(${v},${v},${v})`;
    t.lineWidth = Math.max(1, (r.width + 3) * s);
    t.beginPath();
    r.points.forEach(([x, z], k) => (k ? t.lineTo(X(x), Z(z)) : t.moveTo(X(x), Z(z))));
    t.stroke();
  });

  // ---- junction wear blobs + braking zones on the approach (R, additive)
  a.globalCompositeOperation = "lighter";
  const blob = (x: number, z: number, r: number, rv: number, bv: number) => {
    const px = X(x),
      pz = Z(z),
      rr = Math.max(1.5, r * s);
    const g = a.createRadialGradient(px, pz, 0, px, pz, rr);
    g.addColorStop(0, `rgb(${rv},0,${bv})`);
    g.addColorStop(0.5, `rgb(${Math.round(rv * 0.6)},0,${Math.round(bv * 0.6)})`);
    g.addColorStop(1, "rgb(0,0,0)");
    a.fillStyle = g;
    a.fillRect(px - rr, pz - rr, rr * 2, rr * 2);
  };
  for (const j of junc) {
    blob(j.x, j.z, j.w + 7, 190, 0);
    // braking zone: back along the road from the junction
    const seq = f.roads[j.owner].points;
    const line = brakingLine(seq, j.end);
    const p0 = line[0];
    const [ex, ez] = line[line.length - 1];
    const g = a.createLinearGradient(X(p0[0]), Z(p0[1]), X(ex), Z(ez));
    g.addColorStop(0, "rgb(120,0,0)");
    g.addColorStop(1, "rgb(0,0,0)");
    a.strokeStyle = g;
    a.lineWidth = Math.max(1, f.roads[j.owner].width * s);
    a.beginPath();
    line.forEach(([x, z], k) => (k ? a.lineTo(X(x), Z(z)) : a.moveTo(X(x), Z(z))));
    a.stroke();
  }
  // bus-stop bays: the stretch of road beside each stop, where the coach stops and pulls away. Taken from the
  // world's bus stops (not the shelter seats, which are not all placed yet when this runs)
  for (const st of f.busStops ?? []) {
    if (!inBox(st.x, st.z)) continue;
    const bay = roadBeside(q, st.x, st.z, roadKinds);
    if (!bay) continue;
    blob(bay[0], bay[1], 10, 170, 70);
    stats.busBays++;
  }
  // heated venue doorways: melted, wet
  for (const d of doors) {
    if (!d.venue || !inBox(d.x, d.z)) continue;
    blob(d.x + d.nx * 1.5, d.z + d.nz * 1.5, 4.5, 60, 170);
    stats.doors++;
  }

  // ---- zebra crossings (G): footpaths crossing main roads / streets near their centreline
  a.globalCompositeOperation = "lighten";
  const crossKinds = new Set(["main", "street"]);
  const cross: [number, number][] = [];
  f.roads.forEach((r) => {
    if (r.kind !== "path" || r.points.length < 2) return;
    for (let k = 1; k < r.points.length; k++) {
      const [ax, az] = r.points[k - 1],
        [bx, bz] = r.points[k];
      const l = Math.hypot(bx - ax, bz - az);
      if (l < 0.5 || !inBox(ax, az, 10)) continue;
      const dx = (bx - ax) / l,
        dz = (bz - az) / l;
      for (let m = 0; m <= l; m += 1) {
        const x = ax + dx * m,
          z = az + dz * m;
        const hit = q.nearestRoad(x, z, -1, crossKinds);
        if (!hit || hit.edge > -hit.width / 2 + 0.6) continue;
        if (Math.abs(dx * hit.dx + dz * hit.dz) > 0.6) continue;
        if (cross.some(([cx, cz]) => (cx - x) ** 2 + (cz - z) ** 2 < 144)) continue;
        cross.push([x, z]);
        // rectangle across the road (long axis = road normal), 3.6 m along the road
        const nx = -hit.dz,
          nz = hit.dx;
        const half = hit.width / 2 + 0.6;
        for (let lv = 0; lv < 4; lv++) {
          const ha = 2.1 * (1 - lv / 4.5);
          const v = Math.round((255 * (lv + 1)) / 4);
          a.fillStyle = `rgb(0,${v},0)`;
          a.beginPath();
          for (const [sa, sn] of [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
          ]) {
            const wx_ = x + hit.dx * ha * sa + nx * half * sn,
              wz = z + hit.dz * ha * sa + nz * half * sn;
            a.lineTo(X(wx_), Z(wz));
          }
          a.closePath();
          a.fill();
        }
        break; // one crossing per path segment
      }
    }
  });
  stats.crossings = cross.length;

  // ---- pack
  const ad = a.getImageData(0, 0, RES, RES).data,
    td = t.getImageData(0, 0, RES, RES).data;
  const out = new Uint8Array(RES * RES * 4);
  for (let i = 0; i < RES * RES; i++) {
    out[i * 4] = ad[i * 4];
    out[i * 4 + 1] = ad[i * 4 + 1];
    out[i * 4 + 2] = ad[i * 4 + 2];
    out[i * 4 + 3] = td[i * 4];
  }
  A.c.width = A.c.height = T.c.width = T.c.height = 1;
  let h = 2166136261;
  for (let i = 0; i < out.length; i += 7) h = Math.imul(h ^ out[i], 16777619);
  stats.hash = h >>> 0; // same on every client (debug / tests)
  const tex = new THREE.DataTexture(out, RES, RES, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  streetUniforms.uStreetWear.value = tex;
  streetUniforms.uStreetBox.value.w = 1;
  stats.ms = Math.round(performance.now() - t0);
  stats.res = RES;
  // debug handle for screenshots and tests: where the interesting bits are
  // node unit tests build the world without Vite (no import.meta.env) and without a location
  const debug = import.meta.env?.DEV || (typeof location !== "undefined" && location.search.includes("debug"));
  if (typeof window !== "undefined" && debug)
    (globalThis as { __leviStreets?: unknown }).__leviStreets = {
      stats,
      uniforms: streetUniforms,
      crossings: cross,
      junctions: junc.map((j) => [j.x, j.z]),
      bus: (f.busStops ?? []).filter((st) => inBox(st.x, st.z)).map((st) => [st.x, st.z]),
      bays: bays.filter((b) => inBox(b.x, b.z)).map((b) => [b.x, b.z]),
    };
  return stats;
}

/** Nearest point within 12 m of (x, z) that is well inside a road of `kinds`, or null. */
function roadBeside(q: WorldQueries, x: number, z: number, kinds: Set<string>): [number, number] | null {
  for (let r = 0; r <= 12; r += 1.5)
    for (let k = 0; k < (r ? 16 : 1); k++) {
      const a = (k / 16) * Math.PI * 2,
        px = x + Math.cos(a) * r,
        pz = z + Math.sin(a) * r;
      const hit = q.nearestRoad(px, pz, -1, kinds);
      if (hit && hit.edge < -1) return [px, pz];
    }
  return null;
}

const _target = new THREE.Vector4();
const _wx: [number, number, number, number] = [0, 0, 0, 0];
const _in: StreetWeatherIn = { season: "advent", forced: false, slush: 0, ice: 0, powder: 0, kind: null, k: 0, tempC: -12, snowfall: 0 };
/** Seconds for the street look to follow a weather change about halfway. */
const WX_EASE_S = 2;

/** Per frame: weather / season -> uStreetWx (eased), quality tier -> uStreetTier. */
export function updateStreets(dt = 1 / 60): void {
  if (!STREETS_ENABLED) return;
  if (!forceChecked) {
    forceChecked = true;
    if (typeof location !== "undefined") forced = new URLSearchParams(location.search).get("streets");
  }
  if (forced === "off") streetUniforms.uStreetBox.value.w = 0;
  if (forced === "debug" && streetUniforms.uStreetWear.value) streetUniforms.uStreetBox.value.w = 2;
  streetUniforms.uStreetTier.value = quality.tier === "low" ? 0 : quality.tier === "medium" ? 1 : 2;
  _in.season = forced ?? wx.season?.id ?? "advent";
  _in.forced = forced !== null;
  _in.slush = wx.slush || 0;
  _in.ice = wx.ice || 0;
  _in.powder = wx.powder || 0;
  _in.kind = wx.kind;
  _in.k = wx.k || 0;
  _in.tempC = wx.tempC;
  _in.snowfall = weather.snow;
  streetWeather(_in, _wx);
  _target.set(_wx[0], _wx[1], _wx[2], _wx[3]);
  const k = snapped ? Math.min(1, dt / WX_EASE_S) : 1;
  snapped = true;
  streetUniforms.uStreetWx.value.lerp(_target, k);
}

// ------------------------------------------------------------------ GLSL

const COMMON = `
uniform sampler2D uStreetWear;
uniform vec4 uStreetBox, uStreetWx;
uniform float uStreetTier;
`;

/** Runs after ROAD_F (which leaves col / u / v / ax / hw / kind / wp / n1 / n3 / nf / gro in scope). */
const FRAG = `
// worn winter street layer
float stWet = 0.0, stIce = 0.0, stBare = 0.0;
if (uStreetBox.w > 0.5 && kind != 4) {
  vec2 suv = (wp - uStreetBox.xy) * uStreetBox.z;
  // fade the map out over its last ~60 m so a road leaving it shows no step (half-drawn junctions included)
  float edgeK = smoothstep(0.0, 0.04, min(min(suv.x, suv.y), min(1.0 - suv.x, 1.0 - suv.y)));
  vec4 sw = edgeK > 0.0 ? texture2D(uStreetWear, suv) : vec4(0.0);
  float melt = uStreetWx.x, fresh = uStreetWx.y, iceA = uStreetWx.z, wetA = uStreetWx.w;
  // class default where the map has no data: TRAFFIC_DEFAULT in streetWear.ts
  float trD = kind == 0 ? 0.52 : kind == 1 ? 0.34 : 0.19;
  float tr = mix(trD, sw.a > 0.03 ? sw.a : trD, edgeK);
  sw.rgb *= edgeK;
  float glw = texture2D(uGlowMap, (wp + uHalf) / (2.0 * uHalf)).r;
  // the village (VILLAGE_X / VILLAGE_Z in streetWear.ts): sanded pavements and manholes stop at its edge
  float inV = 1.0 - smoothstep(500.0, 800.0, length(wp - vec2(-1450.0, -1800.0)));
  // long stretches differ: slow noise along the road and across the map
  float lf = nz(vec2(v / 97.0, hw * 0.13 + float(kind) * 0.29)) * 0.6 + nz(wp / 61.0) * 0.4;
  float zone = smoothstep(0.2, 0.32, sw.g);
  // the same field without the crisp edge, broken up: wear round a crossing has no straight sides, only the paint does
  float zoneS = sw.g * sw.g * (0.55 + 0.45 * nz(wp / 1.9));
  float W = clamp(tr * 0.7 + sw.r * 0.5 + zoneS * 0.35 + melt * 0.55 + (lf - 0.5) * 0.55 - fresh * 0.7, 0.0, 1.3);
  float fwp = length(fwidth(wp));
  float near = 1.0 - smoothstep(0.03, 0.08, fwp);
  // damp dark-grey asphalt with frost and grit specks: worn-through, not black
  vec3 asph = vec3(0.25, 0.245, 0.24);
  // the specks are finer than a Low pixel at most distances: Low keeps the plain grey and skips two texture reads
  if (uStreetTier > 0.5) {
    asph *= 0.85 + 0.3 * nz(wp / 0.23);
    asph = mix(asph, vec3(0.55, 0.57, 0.61), 0.18 * smoothstep(0.45, 0.7, nz(wp / 0.37)));
  }
  vec3 slushC = vec3(0.4, 0.35, 0.29) * (0.88 + 0.24 * nz(wp / 0.5));
  vec3 gritC = vec3(0.43, 0.31, 0.2);
  float gritA = 0.0;
  if (kind <= 2) {
    float lane = kind == 2 ? 0.0 : hw * 0.47;
    float trk = 0.0;
    for (int s = 0; s < 2; s++) {
      float lc = (float(s) * 2.0 - 1.0) * lane;
      float wob = sin(v / 23.0 + float(s) * 2.0) * 0.15;
      float d = abs(abs(ax - lc - wob) - 0.82) + (nz(vec2(ax * 1.1, v / 3.0)) - 0.5) * 0.16;
      trk = max(trk, 1.0 - smoothstep(0.1, 0.42, d));
    }
    // packed, polished: a touch browner, tracks darker and dirtier the busier the road
    col *= vec3(1.02, 0.99, 0.95);
    // patchiness along the road: tracks come and go, bare bits in blotches, not stripes
    float ptc = smoothstep(0.4, 0.64, nz(vec2(ax * 0.08 + 3.0, v / 90.0)) * 0.5 + nz(wp / 31.0) * 0.3 + nz(wp / 7.0) * 0.2);
    // High already draws slush in these ruts (roads.ts, uHiDetail): darken them less there, not twice
    float trkK = 1.0 - 0.5 * uHiDetail;
    col = mix(col, vec3(0.42, 0.39, 0.35) * (0.9 + 0.2 * n3), trk * trkK * (0.2 + 0.4 * min(W, 1.0)) * (0.4 + 0.6 * ptc) * (1.0 - fresh * 0.6));
    // dirty centre ridge between the lanes
    float cr = 0.0;
    if (kind <= 1) {
      cr = (1.0 - smoothstep(0.22, 0.55, abs(ax + (nf - 0.5) * 0.2))) * (0.45 + 0.55 * nz(vec2(v / 8.0, 1.7)));
      vec3 ridge = mix(vec3(0.6, 0.58, 0.55), slushC, 0.35 + 0.5 * melt) * (0.9 + 0.2 * nz(wp / 0.31));
      col = mix(col, ridge, cr * 0.75 * (1.0 - fresh));
    }
    // worn through to asphalt only in the busiest tyre tracks; junctions, braking zones, crossings, bus bays and
    // the spring melt widen it. A midwinter street stays packed snow: no bare bands across the road
    float bf = trk * (0.3 + 0.3 * min(W, 1.0)) * (0.5 + 0.5 * ptc) + W * 0.08 + (sw.r + zoneS) * 0.42 + melt * 0.45 + ptc * 0.1;
    // ragged outline: the detail noise breaks the edge up at two scales
    // nf is the road's own read at this scale; Low leaves out the second, finer break-up
    bf += (nf - 0.5) * 0.2 + (uStreetTier > 0.5 ? (nz(wp / 1.7) - 0.5) * 0.14 : 0.0);
    // a few irregular bare areas (~2 m) at junctions, braking zones, crossings and bus bays; none on back lanes
    bf += (sw.r + zoneS) * 0.35 * smoothstep(0.45, 0.62, nz(wp / 17.0 + 1.3));
    bf -= max(0.0, 0.55 - tr) * 0.5;
    bf *= 1.0 - cr * 0.8;
    bf -= smoothstep(0.62, 0.86, abs(u)) * 0.5;
    float bare = smoothstep(0.8, 0.92, bf);
    float rim = smoothstep(0.66, 0.88, bf) - bare;
    col = mix(col, mix(slushC, vec3(0.5, 0.47, 0.43), 0.4), rim * 0.6);
    // brown slush along the edges, under the plough spill
    float eu = abs(u) + (nf - 0.5) * 0.08 + (n3 - 0.5) * 0.06;
    float es = smoothstep(0.62, 0.74, eu) * (1.0 - smoothstep(0.8, 0.88, eu)) * (0.2 + 0.4 * melt + 0.25 * min(W, 1.0)) * (1.0 - fresh);
    col = mix(col, slushC, es);
    // glazed ice between the tracks
    float iceM = smoothstep(0.6, 0.68, nz(wp / 6.0) * 0.7 + n3 * 0.3 + (iceA - 0.25) * 0.2 - melt * 0.15) * (1.0 - trk * 0.5) * (1.0 - smoothstep(0.55, 0.8, abs(u)));
    col = mix(col, vec3(0.4, 0.46, 0.53) * (0.95 + 0.1 * n1), iceM * (0.25 + 0.35 * iceA));
    stIce = iceM * (0.5 + 0.5 * iceA);
    // manhole covers, melted clear in a ring (main roads / streets in the village; none on the fell roads)
    float mh = 0.0, mhR = 0.0;
    if (kind <= 1 && inV > 0.5) {
      float cell = floor(v / 43.0);
      float h1 = hsh(vec2(cell * 1.7 + float(kind) * 13.0, hw * 3.1));
      if (h1 < 0.5) {
        vec2 c0 = vec2((hsh(vec2(cell, 7.3 + hw)) - 0.5) * hw * 0.9, (cell + 0.25 + 0.5 * hsh(vec2(cell, 3.1))) * 43.0);
        float dm = length(vec2(ax, v) - c0);
        float aa = max(fwidth(dm), 0.01);
        mh = (1.0 - smoothstep(0.31 - aa, 0.31 + aa, dm)) * (0.86 + 0.14 * step(0.5, fract(dm * 16.0)));
        mhR = (1.0 - smoothstep(0.45, 1.15 + 0.35 * nf, dm)) * (1.0 - fresh * 0.7);
        bare = max(bare, mhR);
      }
    }
    // zebra crossing paint, showing where the snow is worn off
    if (kind <= 1) {
      float zm = smoothstep(0.26, 0.34, sw.g) * (1.0 - smoothstep(0.86, 0.94, abs(u)));
      float aa = fwidth(ax) * 0.75 + 0.01;
      float bar = smoothstep(0.25 - aa, 0.25 + aa, abs(fract(ax / 1.0) - 0.5));
      float worn = smoothstep(0.35, 0.6, nz(wp / 1.7)) * (0.3 + 0.7 * max(bare, trk * 0.6));
      float zp = zm * bar * worn * (1.0 - fresh * 0.8);
      bare = max(bare, zoneS * 0.35 * smoothstep(0.55, 0.7, nz(wp / 2.2)));
      col = mix(col, vec3(0.8, 0.8, 0.76), zp * 0.55);
      stBare = zp * 0.3;
    }
    vec3 asphW = asph * (1.0 - 0.2 * (wetA + 0.3)); // bare asphalt is usually damp
    col = mix(col, asphW, bare * 0.9 * (1.0 - fresh));
    // iron cover (concentric ring pattern baked into mh)
    col = mix(col, vec3(0.1, 0.095, 0.09), step(0.001, mh) * min(1.0, mh * 1.2));
    stBare = max(stBare, bare);
    gro *= 1.0 - bare;
    gritA = max(sw.r * 0.55, zoneS * 0.8) * (1.0 - bare * 0.6);
    // fresh snow over everything, faint tracks remain
    col = mix(col, vec3(0.8, 0.82, 0.86) * (0.95 + 0.1 * n3), fresh * (1.0 - 0.45 * trk) * 0.9);
  } else if (kind == 5) {
    // parking bay: tyre tracks curving in from the road
    float cv = 0.75 * (1.0 - u) * (1.0 - u);
    float pt = 1.0 - smoothstep(0.1, 0.32, abs(abs(v - cv) - 0.78) + (nz(vec2(v * 1.3, u * 4.0)) - 0.5) * 0.14);
    pt *= smoothstep(1.0, 0.75, u);
    col = mix(col, vec3(0.43, 0.4, 0.36), pt * (0.35 + 0.3 * tr) * (1.0 - fresh));
    float bare = smoothstep(0.78, 0.86, pt * (0.5 + 0.4 * tr) + melt * 0.4 + (nz(wp / 2.6) - 0.5) * 0.5);
    col = mix(col, asph, bare * 0.85 * (1.0 - fresh));
    stBare = bare;
    gritA = 0.25;
  } else if (kind == 3) {
    // pavements / footpaths in the village: sanded, a bit trodden through in places
    // trodden, packed, a little grey; busier (darker, more grit) near venue doors, bus bays and junctions
    float busy = clamp(0.35 + sw.b * 0.8 + sw.r * 0.5 + zone * 0.4, 0.0, 1.0) * inV;
    float mid = 1.0 - smoothstep(0.35, 0.8, abs(u) + (nf - 0.5) * 0.2);
    col = mix(col, vec3(0.5, 0.5, 0.52) * (0.92 + 0.16 * n3), (0.35 + 0.35 * busy) * mid * inV * (1.0 - fresh * 0.8));
    gritA = inV * (0.5 + 0.5 * busy) * smoothstep(0.3, 0.55, nz(wp / 3.3) + 0.15) * (0.4 + 0.6 * mid);
    float pw = smoothstep(0.7, 0.8, nz(wp / 2.4) * 0.6 + mid * 0.3 + melt * 0.35 + busy * 0.1) * inV;
    col = mix(col, slushC * 0.92, pw * 0.5 * (1.0 - fresh));
    // boot-polished ice in the middle of the path
    float ip = smoothstep(0.6, 0.68, nz(wp / 3.0 + 0.53) * 0.75 + mid * 0.2 + (iceA - 0.25) * 0.2 - melt * 0.15) * mid * inV;
    col = mix(col, vec3(0.42, 0.47, 0.54) * (0.95 + 0.1 * n1), ip * 0.45 * (1.0 - fresh));
    stIce = ip * (1.0 - fresh);
  }
  // sand grit: dots up close, a tint far away
  float gd = step(0.88, hsh(floor(wp * 9.0))) * (0.6 + 0.4 * hsh(floor(wp * 9.0) + 17.0));
  col = mix(col, gritC * (0.85 + 0.3 * nf), gritA * mix(0.12, gd * 0.9, near) * (1.0 - fresh));
  // wet: under the lamps, by heated doors, spring puddles
  float wetM = clamp(sw.b * 1.2 + glw * 0.7, 0.0, 1.0) * (0.45 + 0.55 * smoothstep(0.4, 0.6, nz(wp / 2.0)));
  wetM = max(wetM, wetA * smoothstep(0.56, 0.66, nz(wp / 5.0 + 0.71)) * (1.0 - smoothstep(0.75, 0.9, abs(u))));
  wetM *= 1.0 - fresh;
  col *= 1.0 - 0.28 * wetM;
  stWet = wetM;
  if (uStreetBox.w > 1.5) col = vec3(sw.r, sw.g, sw.a); // ?streets=debug: the wear map
  diffuseColor.rgb = col;
}
`;

/** Emissive add-on: a little lamp / sky sheen on wet and icy patches (Medium / High). */
const EMIS = `
// worn street sheen
if (uStreetTier > 0.5 && uStreetBox.w > 0.5) {
  float sh = clamp(stWet + stIce * 0.7 + stBare * 0.35 * uStreetWx.w, 0.0, 1.0);
  if (sh > 0.0) {
    vec3 vd = normalize(vViewPosition);
    float fr = pow(1.0 - clamp(dot(normalize(normal), vd), 0.0, 1.0), 4.0);
    float lg = texture2D(uGlowMap, (vRW.xz + uHalf) / (2.0 * uHalf)).r;
    totalEmissiveRadiance += vec3(1.0, 0.72, 0.42) * lg * uGlowStrength * sh * (0.05 + 0.4 * fr);
#ifdef USE_FOG
    totalEmissiveRadiance += fogColor * sh * fr * 0.12;
#endif
  }
}
`;

export const STREET_GLSL = STREETS_ENABLED ? { common: COMMON, frag: FRAG, emis: EMIS } : { common: "", frag: "", emis: "" };
