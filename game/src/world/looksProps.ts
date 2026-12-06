// (looks) Street and square dressing placed by props.ts after every other prop (so no existing takeable / knockable
// id moves): Levin tori (the spawn hotel's square: terraced slate planters with timber bench edges, a ramp, wing
// lamps, bins, a heater post, a statue, block paving under trodden snow) and the pedestrian core (lantern lamps,
// A-frame boards, ski racks, picnic tables, fat bikes, light strings across the street).
// Reference photos were used for shapes and colours only.
import * as THREE from "three";
import type { Pt } from "../types";
import type { YardKit } from "./openYards/dress";
import { Proto, box, cyl, rod, type Part } from "./mesh";
import { SNOW } from "./roofs";
import { addSeat } from "./seats";
import type { LightSource } from "./lights";
import { CoreStreets, hashStr, lookRng } from "./looks";
import { pointInPolygon } from "./util";

const C = (h: string) => new THREE.Color(h);
const SLATE = C("#3a3d41"),
  SLATE2 = C("#2f3236"),
  TIMBER = C("#6e5a44"),
  GREY = C("#7d8288"),
  BLACK = C("#1b1c1f");
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export interface LooksExtra {
  group: THREE.Group;
  lights: LightSource[];
  /** solid circles placed by the dressing (for counting) */
}

// ------------------------------------------------------------------ prototypes

/** Extruded footprint (local x / z, front = +z) from h0 to h1. */
function prism(poly: Pt[], h0: number, h1: number, bevel = 0): THREE.BufferGeometry {
  const sh = new THREE.Shape(poly.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ExtrudeGeometry(sh, {
    depth: Math.max(0.01, h1 - h0 - bevel * 2),
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
    curveSegments: 1,
  });
  g.rotateX(-Math.PI / 2);
  g.translate(0, h0 + bevel, 0);
  return g;
}
const scalePoly = (p: Pt[], k: number): Pt[] => p.map(([x, z]) => [x * k, z * k]);
function ringPrism(poly: Pt[], kOut: number, kIn: number, h0: number, h1: number): THREE.BufferGeometry {
  const sh = new THREE.Shape(scalePoly(poly, kOut).map(([x, z]) => new THREE.Vector2(x, -z)));
  sh.holes.push(new THREE.Path(scalePoly(poly, kIn).map(([x, z]) => new THREE.Vector2(x, -z))));
  const g = new THREE.ExtrudeGeometry(sh, { depth: h1 - h0, bevelEnabled: false, curveSegments: 1 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, h0, 0);
  return g;
}

/** The planter's timber rim (its bench edge): outer edge as a scale of the footprint, thickness (m), and how far in
 * from the outer edge a sitter's hips are (m) so the thighs rest on it and the knees clear it. */
const RIM_OUT = 1.06;
const RIM_T = 0.07;
const RIM_HIP_IN = 0.2;

/** Terraced angular planter: slate walls with thin brick courses, broad timber cap (bench edge), snow mounds. */
function planterProto(poly: Pt[], h: number, upper: boolean, skirt: number): Proto {
  const parts: Part[] = [
    { geo: prism(poly, -skirt, h), color: SLATE },
    { geo: ringPrism(poly, RIM_OUT, 0.86, h, h + RIM_T), color: TIMBER },
    { geo: prism(scalePoly(poly, 0.84), h, h + 0.32, 0.12), color: SNOW },
  ];
  for (let y = 0.12; y < h - 0.05; y += 0.16) parts.push({ geo: ringPrism(poly, 1.004, 0.95, y, y + 0.025), color: SLATE2 });
  if (upper) {
    const up = scalePoly(poly, 0.55);
    parts.push({ geo: prism(up, h, h + 0.55), color: SLATE });
    parts.push({ geo: ringPrism(up, 1.08, 0.82, h + 0.55, h + 0.62), color: TIMBER });
    parts.push({ geo: prism(scalePoly(up, 0.8), h + 0.55, h + 0.95, 0.14), color: SNOW });
  }
  return new Proto(parts);
}

/** Modern grey lamp post with two curved wing-shaped heads. */
function wingLampProto(): { body: Proto; glow: Proto } {
  const parts: Part[] = [{ geo: cyl(0.08, 0.11, 6.4, 8, 0, 3.2, 0), color: GREY }];
  for (const s of [-1, 1]) {
    for (let k = 0; k < 4; k++) {
      const a0 = k / 4,
        a1 = (k + 1) / 4;
      const p0 = V(s * (0.1 + a0 * 1.1), 6.2 + Math.sin(a0 * 2.2) * 0.35, 0),
        p1 = V(s * (0.1 + a1 * 1.1), 6.2 + Math.sin(a1 * 2.2) * 0.35, 0);
      const g = new THREE.BoxGeometry(p0.distanceTo(p1) + 0.02, 0.04, 0.5);
      g.rotateZ(Math.atan2(p1.y - p0.y, p1.x - p0.x));
      g.translate((p0.x + p1.x) / 2, (p0.y + p1.y) / 2, 0);
      parts.push({ geo: g, color: GREY });
    }
    parts.push({ geo: box(0.9, 0.05, 0.4, s * 0.75, 6.3, 0), color: SNOW });
  }
  return {
    body: new Proto(parts),
    glow: new Proto([
      { geo: box(0.7, 0.03, 0.3, -0.7, 6.18, 0), color: C("#ffe7c0") },
      { geo: box(0.7, 0.03, 0.3, 0.7, 6.18, 0), color: C("#ffe7c0") },
    ]),
  };
}

/** Black lantern-style street lamp on a post (the pedestrian core). */
function lanternProto(): { body: Proto; glow: Proto } {
  const body = new Proto([
    { geo: cyl(0.06, 0.09, 3.4, 8, 0, 1.7, 0), color: BLACK },
    { geo: cyl(0.14, 0.16, 0.3, 8, 0, 0.15, 0), color: BLACK },
    { geo: box(0.36, 0.05, 0.36, 0, 3.42, 0), color: BLACK },
    { geo: new THREE.ConeGeometry(0.34, 0.3, 4).rotateY(Math.PI / 4).translate(0, 4.08, 0), color: BLACK },
    { geo: new THREE.ConeGeometry(0.28, 0.12, 4).rotateY(Math.PI / 4).translate(0, 4.2, 0), color: SNOW },
    ...[
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([x, z]) => ({ geo: box(0.035, 0.5, 0.035, x * 0.15, 3.7, z * 0.15), color: BLACK })),
  ]);
  return { body, glow: new Proto([{ geo: box(0.26, 0.46, 0.26, 0, 3.7, 0), color: C("#ffd9a0") }]) };
}

function aFrameProto(r: () => number): Proto {
  const board = C(r() < 0.5 ? "#1d1d1f" : "#2c3b2e");
  const a = 0.2;
  return new Proto([
    { geo: box(0.6, 0.95, 0.04, 0, 0, 0).rotateX(a).translate(0, 0.46, 0.1), color: board },
    { geo: box(0.6, 0.95, 0.04, 0, 0, 0).rotateX(-a).translate(0, 0.46, -0.1), color: board },
    { geo: box(0.46, 0.5, 0.01, 0, 0, 0).rotateX(a).translate(0, 0.52, 0.125), color: C("#e8e2cf") },
    { geo: box(0.62, 0.04, 0.3, 0, 0.94, 0), color: SNOW },
  ]);
}

function picnicProto(): Proto {
  const W = C("#7a5a3c");
  const parts: Part[] = [
    { geo: box(1.8, 0.05, 0.75, 0, 0.74, 0), color: W },
    { geo: box(1.8, 0.05, 0.28, 0, 0.44, 0.62), color: W },
    { geo: box(1.8, 0.05, 0.28, 0, 0.44, -0.62), color: W },
    { geo: box(1.82, 0.12, 0.77, 0, 0.82, 0), color: SNOW },
  ];
  for (const x of [-0.75, 0.75]) {
    parts.push({ geo: rod(V(x, 0, 0.75), V(x, 0.74, -0.1), 0.04, 4), color: W });
    parts.push({ geo: rod(V(x, 0, -0.75), V(x, 0.74, 0.1), 0.04, 4), color: W });
  }
  return new Proto(parts);
}

function fatBikeProto(paint: string): Proto {
  const F = C(paint),
    T = C("#1a1a1a");
  const wheel = (x: number) => new THREE.TorusGeometry(0.33, 0.1, 5, 12).translate(x, 0.43, 0);
  return new Proto([
    { geo: wheel(-0.55), color: T },
    { geo: wheel(0.55), color: T },
    { geo: rod(V(-0.55, 0.43, 0), V(0, 0.75, 0), 0.03, 4), color: F },
    { geo: rod(V(0, 0.75, 0), V(0.5, 0.95, 0), 0.03, 4), color: F },
    { geo: rod(V(-0.1, 0.45, 0), V(0.5, 0.95, 0), 0.03, 4), color: F },
    { geo: rod(V(0.5, 0.95, 0), V(0.55, 0.43, 0), 0.025, 4), color: F },
    { geo: rod(V(-0.1, 0.45, 0), V(-0.55, 0.43, 0), 0.025, 4), color: F },
    { geo: box(0.25, 0.05, 0.1, -0.05, 0.92, 0), color: T },
    { geo: box(0.05, 0.05, 0.6, 0.48, 1.08, 0), color: T },
  ]);
}

/** Life-size reindeer statue painted like a cow (a parody touch on the square). */
function cowDeerProto(): Proto {
  const W = C("#f2f0ea"),
    K = C("#141414"),
    A = C("#8a7a62");
  const parts: Part[] = [
    { geo: box(0.55, 0.6, 1.35, 0, 1.05, 0), color: W },
    { geo: box(0.56, 0.32, 0.4, 0, 1.18, 0.2), color: K },
    { geo: box(0.4, 0.3, 0.3, 0.09, 0.98, -0.35), color: K },
    { geo: box(0.26, 0.55, 0.26, 0, 1.45, 0.72).rotateX(-0.5), color: W },
    { geo: box(0.24, 0.24, 0.5, 0, 1.78, 0.98), color: W },
    { geo: box(0.25, 0.12, 0.2, 0, 1.72, 1.2), color: K },
  ];
  for (const [x, z] of [
    [-0.18, 0.5],
    [0.18, 0.5],
    [-0.18, -0.5],
    [0.18, -0.5],
  ])
    parts.push({ geo: box(0.13, 0.8, 0.13, x, 0.4, z), color: W });
  for (const s of [-1, 1]) {
    parts.push({ geo: rod(V(s * 0.08, 1.88, 0.9), V(s * 0.35, 2.4, 0.78), 0.035, 4), color: A });
    parts.push({ geo: rod(V(s * 0.35, 2.4, 0.78), V(s * 0.42, 2.7, 0.95), 0.03, 4), color: A });
    parts.push({ geo: rod(V(s * 0.25, 2.22, 0.82), V(s * 0.3, 2.42, 1.05), 0.025, 4), color: A });
  }
  return new Proto(parts);
}

// ------------------------------------------------------------------ Levin tori

function tori(k: YardKit, x: LooksExtra): void {
  const road = k.f.roads.find((r) => r.name === "Levin tori");
  const home = k.f.spawns.find((s) => s.id === "village");
  if (!road || !home) return;
  const poly = road.points.slice(0, -1) as Pt[];
  let cx = 0,
    cz = 0;
  for (const p of poly) {
    cx += p[0];
    cz += p[1];
  }
  cx /= poly.length;
  cz /= poly.length;
  const r = lookRng("levintori", 1);
  const keep = (px: number, pz: number, rad: number): boolean => {
    if (Math.hypot(px - home.x, pz - home.z) < 7 + rad) return false; // spawn / hotel door
    if (k.q.nearBuilding(px, pz, rad + 3.2)) return false; // facades: doors, meeting-room door, rack
    for (const d of k.doors) if (Math.hypot(d.x - px, d.z - pz) < rad + 3.5) return false;
    return true;
  };
  const clear = (px: number, pz: number, rad: number): boolean => {
    if (!keep(px, pz, rad) || !pointInPolygon(px, pz, poly)) return false;
    for (let a = 0; a < 8; a++) {
      const sx = px + Math.cos(a * 0.785) * rad,
        sz = pz + Math.sin(a * 0.785) * rad;
      if (k.q.isOnPath(sx, sz) && !pointInPolygon(sx, sz, poly)) return false;
      if (k.occ.hit(sx, sz, 0.3) || k.q.obstacleNear(sx, sz, 0.2)) return false;
    }
    return !k.occ.hit(px, pz, rad * 0.6);
  };
  // ---- paving: concrete blocks under trodden packed snow (one textured mesh over the square)
  x.group.add(pavingMesh(poly, k.hf));
  // ---- planters: up to three angular terraced beds where the square is free
  const spots: [number, number, number][] = [];
  for (const rad of [4.2, 3.4, 2.8]) {
    let best: [number, number] | null = null,
      bs = -Infinity;
    for (let gz = -20; gz <= 20; gz += 1.5)
      for (let gx = -20; gx <= 20; gx += 1.5) {
        const px = cx + gx,
          pz = cz + gz;
        if (spots.some((s) => Math.hypot(s[0] - px, s[1] - pz) < s[2] + rad + 2.2)) continue;
        if (!clear(px, pz, rad)) continue;
        const sc = -Math.hypot(gx, gz) * 0.2 + r() * 0.1;
        if (sc > bs) {
          bs = sc;
          best = [px, pz];
        }
      }
    if (best) spots.push([best[0], best[1], rad]);
  }
  let statue = false;
  spots.forEach(([px, pz, rad], i) => {
    const n = 5 + (i % 2);
    const p: Pt[] = [];
    for (let j = 0; j < n; j++) {
      const a = (j / n) * Math.PI * 2 + r() * 0.5;
      const rr = rad * (0.75 + r() * 0.25);
      p.push([Math.cos(a) * rr, Math.sin(a) * rr]);
    }
    const h = 0.48;
    // level on sloping paving: standing on the corners' mean height, the slate reaching below the lowest corner
    const gs = p.map(([ax, az]) => k.hf.heightAt(px + ax, pz + az));
    const base = gs.reduce((a, b) => a + b, 0) / gs.length;
    const dy = base - k.hf.heightAt(px, pz);
    const upper = i === 0;
    k.put(planterProto(p, h, upper, base - Math.min(...gs) + 0.3), px, pz, 0, { dy, layer: "far" });
    k.q.addCircle(px, pz, rad * 0.82, h + (upper ? 0.6 : 0.07));
    k.occ.add(px, pz, rad);
    k.avoid.push(px, pz, rad + 1);
    // timber bench edges: one seat per long outer edge, the hips on the timber just in from its outer edge; the rim
    // is level, so where the paving rises or falls under it the seat height differs along it (src/world/seats.ts)
    for (let j = 0; j < n; j++) {
      const [ax, az] = p[j],
        [bx, bz] = p[(j + 1) % n];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 1.6) continue;
      let nx = (bz - az) / len,
        nz = -(bx - ax) / len;
      if (nx * (ax + bx) + nz * (az + bz) < 0) {
        nx = -nx;
        nz = -nz;
      }
      const sx = px + ((ax + bx) / 2) * RIM_OUT - nx * RIM_HIP_IN,
        sz = pz + ((az + bz) / 2) * RIM_OUT - nz * RIM_HIP_IN;
      addSeat(`tori:${i}:${j}`, sx, sz, base, Math.atan2(-nx, -nz), h + RIM_T, Math.min(2.4, len * 0.7), true);
    }
    if (upper && !statue) {
      statue = true;
      k.put(cowDeerProto(), px, pz, r() * 6.28, { dy: dy + h + 0.55 });
    }
    // a low ramp alongside the first planter (decorative, the bench edge stays sit-able)
    if (i === 0) {
      const a = Math.atan2(p[0][1] - p[1][1], p[0][0] - p[1][0]);
      const L = 6,
        w = 1.5,
        rx = px + Math.cos(a + Math.PI / 2) * (rad + 1.2),
        rz = pz + Math.sin(a + Math.PI / 2) * (rad + 1.2);
      if (clear(rx, rz, 1)) {
        const wedge = new THREE.BufferGeometry();
        const P = [
          [-w / 2, 0, -L / 2],
          [w / 2, 0, -L / 2],
          [w / 2, 0.32, L / 2],
          [-w / 2, 0.32, L / 2],
          [-w / 2, 0, L / 2],
          [w / 2, 0, L / 2],
        ];
        const idx = [0, 2, 1, 0, 3, 2, 3, 4, 2, 2, 4, 5, 0, 4, 3, 1, 2, 5];
        wedge.setAttribute(
          "position",
          new THREE.Float32BufferAttribute(
            idx.flatMap((q) => P[q]),
            3,
          ),
        );
        wedge.computeVertexNormals();
        k.put(
          new Proto([
            { geo: wedge, color: SNOW },
            { geo: box(0.08, 0.95, L, w / 2 + 0.05, 0.47, 0), color: GREY },
          ]),
          rx,
          rz,
          a,
          { layer: "far" },
        );
      }
    }
  });
  // ---- wing lamps, bins, heater post round the square
  const ring = (rad: number, n: number, fn: (px: number, pz: number) => boolean) => {
    for (let j = 0, done = 0; j < 24 && done < n; j++) {
      const a = r() * Math.PI * 2,
        rr = rad * (0.6 + r() * 0.5);
      const px = cx + Math.cos(a) * rr,
        pz = cz + Math.sin(a) * rr;
      if (!clear(px, pz, 0.6)) continue;
      if (fn(px, pz)) {
        done++;
        k.occ.add(px, pz, 1);
      }
    }
  };
  const wl = wingLampProto();
  ring(14, 2, (px, pz) => {
    const yaw = r() * Math.PI;
    k.put(wl.body, px, pz, yaw, { layer: "far" });
    k.put(wl.glow, px, pz, yaw, { layer: "glow" });
    k.q.addCircle(px, pz, 0.15);
    k.glow.add(px, pz, 12, 0.6);
    x.lights.push({ x: px, y: k.hf.heightAt(px, pz) + 6, z: pz, color: C("#ffe7c0"), intensity: 60, distance: 20 });
    return true;
  });
  ring(12, 2, (px, pz) => {
    k.put(k.P.bin, px, pz, r() * 6.28);
    k.q.addCircle(px, pz, 0.3);
    return true;
  });
  ring(10, 1, (px, pz) => {
    k.put(
      new Proto([
        { geo: box(0.3, 3.6, 0.3, 0, 1.8, 0), color: BLACK },
        { geo: box(0.5, 0.3, 0.5, 0, 3.7, 0), color: BLACK },
        { geo: box(0.52, 0.1, 0.52, 0, 3.9, 0), color: SNOW },
      ]),
      px,
      pz,
      r() * 3,
    );
    k.q.addCircle(px, pz, 0.25);
    return true;
  });
  k.count("toriPlanters", spots.length);
  console.info("[looks] tori planters", JSON.stringify(spots.map((q) => q.map((v) => Math.round(v)))), "square centre", Math.round(cx), Math.round(cz));
}

/** Concrete block paving with packed snow over it, worn through along trodden lines (alpha = snow cover). */
function pavingMesh(poly: Pt[], hf: { heightAt(x: number, z: number): number }): THREE.Mesh {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 256;
  const g = cv.getContext("2d")!;
  const rr = lookRng("paving", 2);
  g.fillStyle = "#e9edf2";
  g.fillRect(0, 0, 256, 256);
  // blocks (20 x 10 cm at 4 m / 256 px: 12.8 x 6.4 px), running bond, showing through in patches
  for (let y = 0; y < 256; y += 6.4)
    for (let xx = ((y / 6.4) % 2) * 6.4 - 6.4; xx < 256; xx += 12.8) {
      const worn = Math.sin(xx * 0.031 + y * 0.017) + Math.sin(xx * 0.011 - y * 0.027) + rr() * 0.9;
      if (worn < 0.6) continue;
      const t = Math.min(1, (worn - 0.6) / 1.2);
      g.fillStyle = `rgba(${(130 + rr() * 25) | 0},${(132 + rr() * 25) | 0},${(136 + rr() * 25) | 0},${0.35 + t * 0.5})`;
      g.fillRect(xx + 0.6, y + 0.6, 11.6, 5.2);
    }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  const pos: number[] = [],
    uv: number[] = [];
  let x0 = Infinity,
    x1 = -Infinity,
    z0 = Infinity,
    z1 = -Infinity;
  for (const [px, pz] of poly) {
    x0 = Math.min(x0, px);
    x1 = Math.max(x1, px);
    z0 = Math.min(z0, pz);
    z1 = Math.max(z1, pz);
  }
  const S = 1.5;
  for (let z = z0; z < z1; z += S)
    for (let xx = x0; xx < x1; xx += S) {
      if (!pointInPolygon(xx + S / 2, z + S / 2, poly)) continue;
      const q = [
        [xx, z],
        [xx + S, z],
        [xx + S, z + S],
        [xx, z + S],
      ];
      for (const j of [0, 2, 1, 0, 3, 2]) {
        const [px, pz] = q[j];
        pos.push(px, hf.heightAt(px, pz) + 0.09, pz);
        uv.push(px / 4, pz / 4);
      }
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const m = new THREE.Mesh(geo, mat);
  m.name = "tori-paving";
  m.receiveShadow = true;
  return m;
}

// ------------------------------------------------------------------ pedestrian core

function core(k: YardKit, x: LooksExtra): void {
  const cs = new CoreStreets(k.f.roads);
  const s = cs.segs;
  const r = lookRng("corestreets", 1);
  const lan = lanternProto();
  const doorNear = (px: number, pz: number, d: number) => k.doors.some((q) => Math.hypot(q.x - px, q.z - pz) < d);
  // lanterns: every ~16 m along the core lanes, alternating sides
  let n = 0,
    side = 1;
  for (let i = 0; i < s.length; i += 5) {
    const ax = s[i],
      az = s[i + 1],
      bx = s[i + 2],
      bz = s[i + 3];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 4) continue;
    const ux = (bx - ax) / len,
      uz = (bz - az) / len;
    for (let t = 6; t < len - 2; t += 16) {
      side = -side;
      for (const off of [3.2, 2.6, 4.0]) {
        const px = ax + ux * t - uz * off * side,
          pz = az + uz * t + ux * off * side;
        if (k.q.nearBuilding(px, pz, 0.7) || k.occ.hit(px, pz, 0.5) || k.q.obstacleNear(px, pz, 0.4) || doorNear(px, pz, 2.5)) continue;
        k.put(lan.body, px, pz, 0);
        k.put(lan.glow, px, pz, 0, { layer: "glow" });
        k.q.addCircle(px, pz, 0.12);
        k.occ.add(px, pz, 0.6);
        k.glow.add(px, pz, 7, 0.55);
        if (n % 2 === 0) x.lights.push({ x: px, y: k.hf.heightAt(px, pz) + 3.6, z: pz, color: C("#ffd9a0"), intensity: 40, distance: 14 });
        n++;
        break;
      }
    }
  }
  k.count("lanterns", n);
  // venue doors on the core lanes: A-frames, racks, picnic tables, fat bikes, light strings across the street
  let strings = 0;
  for (const d of k.doors) {
    if (!d.venue || cs.dist(d.x, d.z) > 7.5) continue;
    const h = hashStr(d.venue.id, 3);
    const ax = -d.nz,
      az = d.nx; // along the wall
    const tryPut = (along: number, out: number, rad: number, fn: (px: number, pz: number, yaw: number) => void) => {
      for (const sgn of [1, -1]) {
        const px = d.x + ax * along * sgn + d.nx * out,
          pz = d.z + az * along * sgn + d.nz * out;
        if (k.q.nearBuilding(px, pz, rad * 0.5) || k.occ.hit(px, pz, rad) || k.q.obstacleNear(px, pz, rad) || (k.q.isOnRoad(px, pz) && !k.q.isOnPath(px, pz)))
          continue;
        fn(px, pz, Math.atan2(d.nx, d.nz));
        k.occ.add(px, pz, rad);
        return;
      }
    };
    tryPut(1.6, 1.4, 0.5, (px, pz, yaw) => {
      k.put(aFrameProto(r), px, pz, yaw + Math.PI / 2);
      k.q.addCircle(px, pz, 0.3, 0.95);
    });
    if (h % 3 === 0)
      tryPut(3.4, 0.55, 0.9, (px, pz, yaw) => {
        k.put(k.P.skiRack[h % k.P.skiRack.length], px, pz, yaw);
        k.takeRack();
        k.q.addBox(px, pz, 0.9, 0.25, yaw, 1.1);
      });
    if (h % 4 === 1)
      tryPut(3.5, 2.6, 1.3, (px, pz, yaw) => {
        k.put(picnicProto(), px, pz, yaw + Math.PI / 2);
        k.q.addBox(px, pz, 0.9, 0.9, yaw + Math.PI / 2, 0.8);
      });
    if (h % 4 === 2)
      tryPut(2.8, 0.45, 0.8, (px, pz, yaw) => {
        k.put(fatBikeProto(["#c2362c", "#2f6fa8", "#e0a020", "#2b2b2b"][h % 4]), px, pz, yaw + Math.PI / 2);
        k.q.addBox(px, pz, 0.8, 0.2, yaw + Math.PI / 2, 1.0);
      });
    // a light string from above this door across the street to the facade opposite
    if (strings < 24) {
      for (let t = 4; t <= 16; t += 0.5) {
        const px = d.x + d.nx * t,
          pz = d.z + d.nz * t;
        if (!k.q.nearBuilding(px, pz, 0.15)) continue;
        if (t > 5) {
          const y = d.y + 5.0;
          k.lights(new THREE.Vector3(d.x - d.nx * 0.2, y, d.z - d.nz * 0.2), new THREE.Vector3(px, y + (r() - 0.5) * 0.6, pz), true);
          strings++;
        }
        break;
      }
    }
  }
  k.count("coreStrings", strings);
}

/** Entry point (props.ts, after every other prop). */
export function placeLooks(k: YardKit, x: LooksExtra): void {
  tori(k, x);
  core(k, x);
}
