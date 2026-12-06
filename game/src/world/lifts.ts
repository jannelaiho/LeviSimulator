// Ski lifts: stations, towers, cables and moving carriers.
import * as THREE from "three";
import type { LiftData, LiftType, WorldFeatures } from "../types";
import type { Heightfield } from "./terrain";
import type { GlowMap, LightSource } from "./lights";

const STEP = 2; // resample spacing of cable lines (m)

interface LiftSpec {
  cable: number; // cable height above ground at towers (m)
  gap: number; // half distance between up and down lines (m)
  speed: number; // m/s
  spacing: number; // distance between carriers (m)
  carrier: "chair" | "gondola" | "tbar" | "platter" | "bubble" | null; // (looks) bubble = chair with a bubble shell
  surface: boolean;
}

function specFor(t: LiftType): LiftSpec {
  switch (t) {
    case "gondola":
      return { cable: 11, gap: 3.2, speed: 5, spacing: 45, carrier: "gondola", surface: false };
    case "chair_lift":
      return { cable: 9, gap: 3.0, speed: 4.5, spacing: 22, carrier: "chair", surface: false };
    case "t-bar":
    case "drag_lift":
      return { cable: 4.5, gap: 1.6, speed: 3, spacing: 16, carrier: "tbar", surface: true };
    case "platter":
      return { cable: 4, gap: 1.2, speed: 2.5, spacing: 14, carrier: "platter", surface: true };
    case "magic_carpet":
      return { cable: 0.3, gap: 0, speed: 1, spacing: 0, carrier: null, surface: true };
    default:
      return { cable: 6, gap: 2, speed: 3, spacing: 20, carrier: "chair", surface: false };
  }
}

/** (looks) Per-lift looks from the audit (D1, D2, D9): bubble chairs (tint), cabin groups, tower count. */
const LIFT_LOOKS: Record<string, { bubble?: string; groups?: [number, number]; towers?: number }> = {
  "Levi West": { bubble: "#3f7fc4" },
  "South tuolihissi": { bubble: "#4a4f57" },
  "Levi Six": { bubble: "#c8742a" },
  "Sunny Express": { bubble: "#e0a020" },
  "Express gondoli": { groups: [2, 3], towers: 4 }, // a pulse shuttle: 2 groups of 3 cabins, 4 towers
};

/** A polyline resampled at uniform STEP spacing (x,y,z triples). */
class Line {
  constructor(
    readonly p: Float32Array,
    readonly length: number,
  ) {}
  at(s: number, out: THREE.Vector3): THREE.Vector3 {
    const n = this.p.length / 3;
    let f = s / STEP;
    f = f < 0 ? 0 : f > n - 1 ? n - 1 : f;
    const i = Math.min(n - 2, Math.floor(f)),
      t = f - i;
    const p = this.p;
    return out.set(
      p[i * 3] + (p[i * 3 + 3] - p[i * 3]) * t,
      p[i * 3 + 1] + (p[i * 3 + 4] - p[i * 3 + 1]) * t,
      p[i * 3 + 2] + (p[i * 3 + 5] - p[i * 3 + 2]) * t,
    );
  }
}

interface LiftRuntime {
  data: LiftData;
  spec: LiftSpec;
  up: Line; // bottom -> top (right-hand side)
  down: Line; // top -> bottom (other side)
  towers: THREE.Vector3[];
  path: THREE.Vector3[];
  carrierStart: number; // first instance index in the carrier mesh
  carrierCount: number;
  offset: number; // loop position of carrier 0
  groups?: [number, number]; // (looks) [groups, cabins per group]: cabins bunched, groups evenly round the loop
  tint?: string; // (looks) bubble tint
}

/** Ground track of a lift resampled every STEP metres: [x, z, groundY] triples. */
function groundTrack(pts: [number, number][], hf: Heightfield, side: number): number[] {
  const out: number[] = [];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1];
    const [bx, bz] = pts[i];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1e-6) continue;
    const dx = (bx - ax) / len,
      dz = (bz - az) / len;
    // offset sideways: right of travel direction is (-dz, dx)
    const ox = -dz * side,
      oz = dx * side;
    for (let s = carry; s < len; s += STEP) {
      const x = ax + dx * s + ox,
        z = az + dz * s + oz;
      out.push(x, z, hf.heightAt(x, z));
    }
    carry = STEP - ((len - carry) % STEP);
    if (carry >= STEP) carry -= STEP;
  }
  const [lx, lz] = pts[pts.length - 1];
  const [px, pz] = pts[Math.max(0, pts.length - 2)];
  const l = Math.hypot(lx - px, lz - pz) || 1;
  const x = lx + (-(lz - pz) / l) * side,
    z = lz + ((lx - px) / l) * side;
  out.push(x, z, hf.heightAt(x, z));
  return out;
}

/**
 * Cable heights for a ground track: towers every ~60 m at ground + cable height, straight
 * (slightly sagging) spans in between; extra towers wherever a span would come too close to the ground.
 */
function cableHeights(track: number[], spec: LiftSpec, towerCount = 0): { y: Float32Array; towers: number[] } {
  const n = track.length / 3;
  const g = (i: number) => track[i * 3 + 2];
  const y = new Float32Array(n);
  if (spec.surface) {
    // follow the ground, smoothed
    for (let i = 0; i < n; i++) {
      let s = 0,
        c = 0;
      for (let k = -3; k <= 3; k++) {
        const j = Math.min(n - 1, Math.max(0, i + k));
        s += g(j);
        c++;
      }
      y[i] = Math.max(s / c, g(i) + 0.3) + spec.cable;
    }
    const towers: number[] = [];
    if (spec.cable > 1) for (let i = 0; i < n; i += 25) towers.push(i);
    return { y, towers };
  }
  const per = Math.round(60 / STEP);
  const towers: number[] = [0];
  if (towerCount > 0)
    for (let t = 1; t <= towerCount; t++) towers.push(Math.round(((n - 1) * t) / (towerCount + 1))); // (looks) fixed count
  else for (let i = per; i < n - per / 2; i += per) towers.push(i);
  towers.push(n - 1);
  const minClear = spec.cable * 0.55;
  for (let iter = 0; iter < (towerCount > 0 ? 0 : 6); iter++) {
    let added = false;
    for (let t = 0; t < towers.length - 1; t++) {
      const a = towers[t],
        b = towers[t + 1];
      const ya = g(a) + spec.cable,
        yb = g(b) + spec.cable;
      let worst = 0,
        wi = -1;
      for (let i = a + 1; i < b; i++) {
        const f = (i - a) / (b - a);
        const line = ya + (yb - ya) * f - Math.sin(f * Math.PI) * 0.6;
        const clr = line - g(i);
        if (clr < minClear && minClear - clr > worst) {
          worst = minClear - clr;
          wi = i;
        }
      }
      if (wi > a + 3 && wi < b - 3) {
        towers.splice(t + 1, 0, wi);
        added = true;
        t++;
      }
    }
    if (!added) break;
  }
  for (let t = 0; t < towers.length - 1; t++) {
    const a = towers[t],
      b = towers[t + 1];
    const ya = g(a) + spec.cable,
      yb = g(b) + spec.cable;
    for (let i = a; i <= b; i++) {
      const f = b > a ? (i - a) / (b - a) : 0;
      y[i] = Math.max(ya + (yb - ya) * f - Math.sin(f * Math.PI) * 0.6, g(i) + 2);
    }
  }
  return { y, towers };
}

function makeLine(track: number[], y: Float32Array, reverse: boolean): Line {
  const n = track.length / 3;
  const p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const j = reverse ? n - 1 - i : i;
    p[i * 3] = track[j * 3];
    p[i * 3 + 1] = y[j];
    p[i * 3 + 2] = track[j * 3 + 1];
  }
  // true 3D length is close to (n-1)*STEP horizontally; we parametrise by horizontal distance
  return new Line(p, (n - 1) * STEP);
}

// ---------- carrier geometries (origin = cable grip point) ----------
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // tiny merge for non-indexed position/normal only geometries
  const pos: number[] = [],
    nor: number[] = [],
    col: number[] = [];
  for (const p of parts) {
    const g = p.index ? p.toNonIndexed() : p;
    const pa = g.getAttribute("position"),
      na = g.getAttribute("normal"),
      ca = g.getAttribute("color");
    for (let i = 0; i < pa.count; i++) {
      pos.push(pa.getX(i), pa.getY(i), pa.getZ(i));
      nor.push(na.getX(i), na.getY(i), na.getZ(i));
      col.push(ca ? ca.getX(i) : 1, ca ? ca.getY(i) : 1, ca ? ca.getZ(i) : 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return g;
}
function colored(g: THREE.BufferGeometry, c: THREE.ColorRepresentation): THREE.BufferGeometry {
  const ng = g.toNonIndexed();
  const col = new THREE.Color(c);
  const n = ng.getAttribute("position").count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    a[i * 3] = col.r;
    a[i * 3 + 1] = col.g;
    a[i * 3 + 2] = col.b;
  }
  ng.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return ng;
}
function chairGeo(): THREE.BufferGeometry {
  return merge([
    colored(new THREE.BoxGeometry(0.08, 2.6, 0.08).translate(0, -1.3, 0), "#333"),
    colored(new THREE.BoxGeometry(2.6, 0.12, 0.6).translate(0, -2.6, 0.1), "#c0392b"),
    colored(new THREE.BoxGeometry(2.6, 0.7, 0.1).translate(0, -2.25, -0.2), "#c0392b"),
    colored(new THREE.BoxGeometry(2.6, 0.06, 0.06).translate(0, -1.75, 0.55), "#555"),
  ]);
}
function gondolaGeo(): THREE.BufferGeometry {
  return merge([
    colored(new THREE.BoxGeometry(0.1, 1.6, 0.1).translate(0, -0.8, 0), "#333"),
    colored(new THREE.BoxGeometry(1.9, 1.9, 1.9).translate(0, -2.7, 0), "#1c1e22"), // (looks) dark cabins (audit D1)
    colored(new THREE.BoxGeometry(1.95, 0.7, 1.95).translate(0, -2.5, 0), "#5d6b78"), // (looks) tinted glass band
    colored(new THREE.BoxGeometry(2.0, 0.15, 2.0).translate(0, -1.65, 0), "#2a2c30"),
  ]);
}
function tbarGeo(): THREE.BufferGeometry {
  return merge([
    colored(new THREE.CylinderGeometry(0.03, 0.03, 3.3, 4).translate(0, -1.65, 0), "#888"),
    colored(new THREE.BoxGeometry(1.0, 0.07, 0.07).translate(0, -3.3, 0), "#e0a020"),
  ]);
}
function platterGeo(): THREE.BufferGeometry {
  return merge([
    colored(new THREE.CylinderGeometry(0.03, 0.03, 3.0, 4).translate(0, -1.5, 0), "#888"),
    colored(new THREE.CylinderGeometry(0.22, 0.22, 0.05, 8).translate(0, -3.0, 0), "#e0a020"),
  ]);
}

/** Lift tower bases [x, z, radius, ...] (no stations), for collisions with skiers and vehicles. */
export const liftTowers: number[] = [];

export class Lifts {
  readonly group = new THREE.Group();
  private lifts: LiftRuntime[] = [];
  private byId = new Map<string, LiftRuntime>();
  private carriers = new Map<string, THREE.InstancedMesh>();
  private time = 0;
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private one = new THREE.Vector3(1, 1, 1);

  constructor(hf: Heightfield, f: WorldFeatures, glow: GlowMap, lights: LightSource[]) {
    this.group.name = "lifts";
    const counts: Record<string, number> = { chair: 0, gondola: 0, tbar: 0, platter: 0, bubble: 0 };
    const towerMats: THREE.Matrix4[] = [];
    const barMats: THREE.Matrix4[] = [];
    const padMats: THREE.Matrix4[] = [];
    const cablePts: number[] = [];
    const stationMats: { m: THREE.Matrix4; big: boolean }[] = [];
    const carpetPts: number[] = [];

    for (const data of f.lifts) {
      if (data.points.length < 2) continue;
      const look = LIFT_LOOKS[data.name ?? ""]; // (looks)
      const spec = { ...specFor(data.type) };
      if (look?.bubble && spec.carrier === "chair") spec.carrier = "bubble";
      const upTrack = groundTrack(data.points, hf, spec.gap);
      const downTrack = groundTrack(data.points, hf, -spec.gap);
      const centre = groundTrack(data.points, hf, 0);
      const cu = cableHeights(centre, spec, look?.towers ?? 0);
      // both lines share the centreline heights so the cables stay parallel
      const n = Math.min(upTrack.length, downTrack.length, centre.length) / 3;
      const yUp = cu.y.slice(0, n),
        yDown = cu.y.slice(0, n);
      const up = makeLine(upTrack.slice(0, n * 3), yUp, false);
      const down = makeLine(downTrack.slice(0, n * 3), yDown, true);
      const path: THREE.Vector3[] = [];
      // surface lifts: the rider is towed at ~1 m, not at the overhead cable height
      const drop = spec.surface ? spec.cable - 1 : 0;
      const pushPath = (i: number) => path.push(new THREE.Vector3(up.p[i * 3], up.p[i * 3 + 1] - drop, up.p[i * 3 + 2]));
      for (let i = 0; i < n; i += 2) pushPath(i);
      if ((n - 1) % 2) pushPath(n - 1);
      const towers = cu.towers.map((i) => new THREE.Vector3(centre[i * 3], centre[i * 3 + 2], centre[i * 3 + 1]));
      for (let t = 1; t < towers.length - 1; t++) liftTowers.push(towers[t].x, towers[t].z, spec.surface ? 0.25 : 0.45);

      const rt: LiftRuntime = {
        data,
        spec,
        up,
        down,
        towers,
        path,
        carrierStart: 0,
        carrierCount: 0,
        offset: Math.random() * 100,
        groups: look?.groups,
        tint: look?.bubble,
      };
      if (spec.carrier) {
        rt.carrierStart = counts[spec.carrier];
        rt.carrierCount = look?.groups ? look.groups[0] * look.groups[1] : Math.floor((up.length * 2) / spec.spacing);
        counts[spec.carrier] += rt.carrierCount;
      }
      this.lifts.push(rt);
      this.byId.set(data.id, rt);

      if (spec.carrier === null) {
        // magic carpet: a dark conveyor strip on the ground
        for (let i = 0; i < n; i++) carpetPts.push(centre[i * 3], centre[i * 3 + 2], centre[i * 3 + 1]);
        carpetPts.push(NaN, NaN, NaN);
        continue;
      }

      // towers (skip both ends: the stations sit there)
      for (let t = 1; t < towers.length - 1; t++) {
        const p = towers[t];
        const top = cu.y[cu.towers[t]];
        const dir = this.dirAt(centre, cu.towers[t]);
        const h = top - p.y + 0.6;
        const rot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(dir.x, dir.z));
        towerMats.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y - 1, p.z), rot, new THREE.Vector3(1, h + 1, 1)));
        barMats.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, top + 0.5, p.z), rot, new THREE.Vector3(spec.gap * 2 + 1, 1, 1)));
        // crash padding around the base of towers that stand near skiers
        if (!spec.surface) padMats.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y - 0.3, p.z), rot, new THREE.Vector3(1, 1, 1)));
      }
      // cables: up and down lines as segments every ~10 m
      for (const line of [up, down]) {
        const k = 5;
        for (let i = 0; i + k < n; i += k)
          cablePts.push(line.p[i * 3], line.p[i * 3 + 1], line.p[i * 3 + 2], line.p[(i + k) * 3], line.p[(i + k) * 3 + 1], line.p[(i + k) * 3 + 2]);
      }
      // stations at both ends
      for (const end of [0, n - 1]) {
        const dir = this.dirAt(centre, end);
        const x = centre[end * 3],
          z = centre[end * 3 + 1],
          g = centre[end * 3 + 2];
        const big = !spec.surface;
        const mm = new THREE.Matrix4().compose(
          new THREE.Vector3(x, g, z),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(dir.x, dir.z)),
          big
            ? new THREE.Vector3(spec.gap * 2 + 6, data.type === "gondola" ? spec.cable + 1 : spec.cable, data.type === "gondola" ? 22 : 14)
            : new THREE.Vector3(3, 2.6, 3),
        );
        stationMats.push({ m: mm, big });
        if (big) {
          glow.add(x, z, 30, 0.6);
          lights.push({ x, y: g + 4, z, color: new THREE.Color("#ffe2b0"), intensity: 120, distance: 30 });
        }
      }
    }

    // ---- instanced towers
    const lambertVC = new THREE.MeshLambertMaterial({ vertexColors: true });
    const towers = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.22, 0.32, 1, 8, 1, true).translate(0, 0.5, 0),
      new THREE.MeshLambertMaterial({ color: "#7d8288" }),
      towerMats.length,
    );
    towerMats.forEach((mm, i) => towers.setMatrixAt(i, mm));
    towers.computeBoundingSphere();
    const bars = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.25, 0.3), new THREE.MeshLambertMaterial({ color: "#5c6066" }), barMats.length);
    barMats.forEach((mm, i) => bars.setMatrixAt(i, mm));
    bars.computeBoundingSphere();
    this.group.add(towers, bars);
    if (padMats.length) {
      const padGeo = merge([
        colored(new THREE.CylinderGeometry(0.62, 0.62, 1.2, 10).translate(0, 0.6, 0), "#d42a1e"),
        colored(new THREE.CylinderGeometry(0.63, 0.63, 0.5, 10).translate(0, 1.45, 0), "#f2c200"),
        colored(new THREE.CylinderGeometry(0.62, 0.62, 0.5, 10).translate(0, 1.95, 0), "#d42a1e"),
        colored(new THREE.CylinderGeometry(0.64, 0.6, 0.12, 10).translate(0, 2.26, 0), "#eef3fa"),
      ]);
      const pads = new THREE.InstancedMesh(padGeo, new THREE.MeshLambertMaterial({ vertexColors: true }), padMats.length);
      padMats.forEach((mm, i) => pads.setMatrixAt(i, mm));
      pads.computeBoundingSphere();
      pads.name = "tower-pads";
      this.group.add(pads);
    }

    // ---- stations: box body + snowy roof slab
    const bodyGeo = merge([
      colored(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), "#7a5a40"),
      colored(new THREE.BoxGeometry(1.08, 0.06, 1.08).translate(0, 1.03, 0), "#eef3fa"),
      colored(new THREE.BoxGeometry(1.01, 0.12, 0.6).translate(0, 0.55, 0), "#ffcf80"),
    ]);
    const stationMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: "#ffb050", emissiveIntensity: 0 });
    const stations = new THREE.InstancedMesh(bodyGeo, stationMat, stationMats.length);
    stationMats.forEach((s, i) => stations.setMatrixAt(i, s.m));
    stations.computeBoundingSphere();
    this.stationMat = stationMat;
    this.group.add(stations);

    // ---- cables
    const cg = new THREE.BufferGeometry();
    cg.setAttribute("position", new THREE.Float32BufferAttribute(cablePts, 3));
    const cables = new THREE.LineSegments(cg, new THREE.LineBasicMaterial({ color: "#1d1f24" }));
    this.group.add(cables);

    // ---- magic carpets
    if (carpetPts.length) {
      const pos: number[] = [];
      for (let i = 0; i + 5 < carpetPts.length; i += 3) {
        const ax = carpetPts[i],
          ay = carpetPts[i + 1],
          az = carpetPts[i + 2];
        const bx = carpetPts[i + 3],
          by = carpetPts[i + 4],
          bz = carpetPts[i + 5];
        if (Number.isNaN(ax) || Number.isNaN(bx)) continue;
        const l = Math.hypot(bx - ax, bz - az) || 1;
        const ox = (-(bz - az) / l) * 0.6,
          oz = ((bx - ax) / l) * 0.6;
        const a1 = [ax - ox, ay + 0.25, az - oz],
          a2 = [ax + ox, ay + 0.25, az + oz];
        const b1 = [bx - ox, by + 0.25, bz - oz],
          b2 = [bx + ox, by + 0.25, bz + oz];
        pos.push(...a1, ...a2, ...b2, ...a1, ...b2, ...b1);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      this.group.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: "#2a2d33", side: THREE.DoubleSide })));
    }

    // ---- carriers
    const geos: Record<string, () => THREE.BufferGeometry> = {
      chair: chairGeo,
      gondola: gondolaGeo,
      tbar: tbarGeo,
      platter: platterGeo,
      bubble: chairGeo,
    };
    for (const k of Object.keys(counts)) {
      if (!counts[k]) continue;
      const im = new THREE.InstancedMesh(geos[k](), lambertVC, counts[k]);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false; // they move; bounding sphere would go stale
      im.userData.up = new Uint8Array(counts[k]); // 1 = carrier on the uphill line (read by src/npc/riders.ts)
      this.carriers.set(k, im);
      this.group.add(im);
    }
    // (looks) bubble shells over the bubble chairs: tinted, see-through; static usage so src/npc/riders.ts (which takes
    // dynamic instanced meshes as carriers) does not count them as chairs; matrices follow the chairs every frame
    if (counts.bubble) {
      const shellGeo = new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.62);
      shellGeo.rotateX(-Math.PI / 2 + 0.35);
      shellGeo.scale(1.5, 1.0, 0.95);
      shellGeo.translate(0, -2.05, 0.05);
      const shell = new THREE.InstancedMesh(
        shellGeo,
        new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide }),
        counts.bubble,
      );
      shell.frustumCulled = false;
      shell.renderOrder = 2;
      shell.name = "chair-bubbles";
      const c = new THREE.Color();
      for (const rt of this.lifts)
        if (rt.spec.carrier === "bubble") for (let k = 0; k < rt.carrierCount; k++) shell.setColorAt(rt.carrierStart + k, c.set(rt.tint ?? "#555"));
      this.shell = shell;
      this.group.add(shell);
    }
    this.update(0);
  }

  private stationMat: THREE.MeshLambertMaterial;
  private shell: THREE.InstancedMesh | null = null; // (looks)

  private dirAt(track: number[], i: number): THREE.Vector3 {
    const n = track.length / 3;
    const a = Math.max(0, i - 2),
      b = Math.min(n - 1, i + 2);
    return new THREE.Vector3(track[b * 3] - track[a * 3], 0, track[b * 3 + 1] - track[a * 3 + 1]).normalize();
  }

  path(lift: LiftData): THREE.Vector3[] {
    const rt = this.byId.get(lift.id);
    return rt ? rt.path.map((p) => p.clone()) : [];
  }

  /** Bottom station position of a lift (centreline). */
  bottom(lift: LiftData): [number, number] {
    return lift.points[0];
  }

  setNight(n: number): void {
    this.stationMat.emissiveIntensity = 0.06 * n;
  }

  update(dt: number): void {
    this.time += dt;
    for (const rt of this.lifts) {
      if (!rt.carrierCount || !rt.spec.carrier) continue;
      const im = this.carriers.get(rt.spec.carrier)!;
      const L = rt.up.length;
      const loop = L * 2;
      const surface = rt.spec.surface;
      for (let k = 0; k < rt.carrierCount; k++) {
        const g = rt.groups; // (looks) cabin groups: evenly round the loop, cabins 3.5 m apart inside a group
        let s = (rt.offset + this.time * rt.spec.speed + (g ? Math.floor(k / g[1]) * (loop / g[0]) + (k % g[1]) * 3.5 : k * rt.spec.spacing)) % loop;
        const goingUp = s < L;
        const line = goingUp ? rt.up : rt.down;
        if (!goingUp) s -= L;
        line.at(s, this.tmp);
        line.at(s + 2, this.tmp2);
        const yaw = Math.atan2(this.tmp2.x - this.tmp.x, this.tmp2.z - this.tmp.z);
        // surface lift hangers trail behind going up; chairs hang straight down
        this.e.set(surface && goingUp ? -0.5 : 0, yaw, 0, "YXZ");
        this.q.setFromEuler(this.e);
        this.m.compose(this.tmp, this.q, this.one);
        im.setMatrixAt(rt.carrierStart + k, this.m);
        if (this.shell && rt.spec.carrier === "bubble") this.shell.setMatrixAt(rt.carrierStart + k, this.m); // (looks)
        (im.userData.up as Uint8Array)[rt.carrierStart + k] = goingUp ? 1 : 0;
      }
      im.instanceMatrix.needsUpdate = true;
    }
    if (this.shell) this.shell.instanceMatrix.needsUpdate = true; // (looks)
  }
}
