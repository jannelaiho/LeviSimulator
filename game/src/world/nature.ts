import { addTallSolid } from "./tallSolids";
import * as THREE from "three";
import { fellY, surveyM } from "./fell";
import type { WorldFeatures } from "../types";
import type { Heightfield } from "./terrain";
import type { WorldQueries } from "./queries";
import type { Forest } from "./trees";
import { artMaterial } from "../art/hooks";
import { type GlowUniforms, applyGlow } from "./lights";
import { C, Chunked, deferredMeshes, Proto, box, cyl, deform, place, rod, sphere, type Part } from "./mesh";
import { distSqToSegment, rng } from "./util";
import { tourKeepClear } from "../../../places/levi/content/tours/sites";
import { addThinPole } from "./thinSolids";
import { ParkingGroup } from "../render/parking";
import { BUDGET } from "../render/budget";
import { quality } from "../render/quality";
import { dist2 } from "../sim/dist";

const CHUNK = 300;
const NEAR = 480;
const FAR = 1600;
/** Lower stones than this are stepped over. */
const KNEE_ROCK_M = 0.45;
const RIME_SKIRT = 0.95;
const HUMP_CORE = 0.85;
const STUMP_R_M = 0.28;
const STUMP_H_M = 0.5;
/** Short enough to follow the ground. */
const LOG_PIECE_M = 2.5;
const WIND = new THREE.Vector2(0.8, 0.6);

const SNOW = C("#eef3fa");
const RIME = C("#dde6ef");
const ROCK = C("#4a4744");
const ROCK2 = C("#6b6863");
const BARK = C("#4a3626");

function rockProto(seed: number, detail: number, flat: number): Proto {
  const r = rng(seed);
  const k = Array.from({ length: 6 }, () => r() * 6.28);
  const g = deform(new THREE.IcosahedronGeometry(1, detail), (v) => {
    const n =
      1 + 0.22 * Math.sin(v.x * 2.7 + k[0]) * Math.sin(v.y * 3.1 + k[1]) + 0.14 * Math.sin(v.z * 4.3 + k[2]) + 0.08 * Math.sin(v.x * 7 + v.z * 5 + k[3]);
    v.multiplyScalar(n);
    v.y *= flat;
    v.y -= 0.25 * flat;
  });
  const p = new Proto([{ geo: g, color: ROCK }]);
  const c = new THREE.Color();
  for (let i = 0; i < p.nor.length; i += 3) {
    const ny = p.nor[i + 1];
    const t = r();
    if (ny > 0.5) c.copy(SNOW).multiplyScalar(0.94 + t * 0.06);
    else if (ny > 0.15) c.copy(RIME).lerp(ROCK2, 0.35 + t * 0.3);
    else c.copy(ROCK).lerp(ROCK2, t * 0.6);
    p.col[i] = c.r;
    p.col[i + 1] = c.g;
    p.col[i + 2] = c.b;
  }
  return p;
}

function dwarfBirchProto(seed: number): Proto {
  const r = rng(seed);
  const parts: Part[] = [];
  const twig = C("#4b3a3a");
  for (let i = 0; i < 7; i++) {
    const a = r() * 6.28,
      lean = 0.3 + r() * 0.6,
      h = 0.5 + r() * 0.8;
    const top = new THREE.Vector3(Math.cos(a) * lean * h, h, Math.sin(a) * lean * h);
    parts.push({ geo: rod(new THREE.Vector3(0, -0.1, 0), top, 0.018, 3), color: twig });
    const mid = top.clone().multiplyScalar(0.6);
    parts.push({ geo: rod(mid, mid.clone().add(new THREE.Vector3((r() - 0.5) * 0.4, 0.3, (r() - 0.5) * 0.4)), 0.01, 3), color: twig });
  }
  parts.push({ geo: deform(sphere(1, 7, 3), (v) => v.set(v.x * 0.55, Math.max(v.y, 0) * 0.22, v.z * 0.55)), color: SNOW });
  return new Proto(parts);
}

function juniperProto(seed: number): Proto {
  const r = rng(seed);
  const ph = [r() * 6, r() * 6];
  return new Proto([
    {
      geo: deform(sphere(1, 7, 4), (v) =>
        v.set(v.x * (0.9 + 0.15 * Math.sin(v.z * 5 + ph[0])), Math.max(v.y, -0.2) * 0.45, v.z * (0.8 + 0.15 * Math.sin(v.x * 4 + ph[1]))),
      ),
      color: C("#1c2e22"),
    },
    { geo: deform(sphere(1, 7, 3), (v) => v.set(v.x * 0.75, Math.max(v.y, 0) * 0.28 + 0.2, v.z * 0.65)).translate(0.1, 0.05, 0), color: SNOW },
  ]);
}

function stumpProto(seed: number): Proto {
  const r = rng(seed);
  const h = 0.3 + r() * 0.4;
  return new Proto([
    { geo: cyl(0.22, 0.3, h, 7, 0, h / 2 - 0.05, 0), color: BARK },
    { geo: deform(sphere(1, 7, 3), (v) => v.set(v.x * 0.3, Math.max(v.y, 0) * 0.22, v.z * 0.3)).translate(0, h - 0.04, 0), color: SNOW },
    { geo: deform(sphere(1, 7, 3), (v) => v.set(v.x * 0.55, Math.max(v.y, 0) * 0.2, v.z * 0.55)).translate(0, -0.02, 0), color: SNOW },
  ]);
}

const TYKKY_MAX = 380;
const HUMP_MAX = 150;

function rimeShade(p: Proto, r: () => number, hollow: THREE.Color): void {
  const c = new THREE.Color();
  for (let i = 0; i < p.nor.length; i += 3) {
    const ny = p.nor[i + 1];
    c.copy(SNOW).multiplyScalar(0.9 + r() * 0.1);
    if (ny < 0.1) c.lerp(RIME, 0.7).lerp(hollow, Math.min(0.5, -ny * 0.5));
    else if (ny < 0.5) c.lerp(RIME, 0.45);
    p.col[i] = c.r;
    p.col[i + 1] = c.g;
    p.col[i + 2] = c.b;
  }
}

function lump(r: () => number, rad: number, squash: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const k = [r() * 6.28, r() * 6.28, r() * 6.28];
  return deform(sphere(1, BUDGET.on ? 5 : quality.tier === "high" ? 7 : 6, BUDGET.on || quality.tier !== "high" ? 3 : 4), (v) => {
    const n = 1 + 0.3 * Math.sin(v.x * 4.1 + k[0]) * Math.sin(v.y * 3.7 + k[1]) + 0.18 * Math.sin(v.z * 5.3 + v.x * 2 + k[2]);
    v.multiplyScalar(n * rad);
    v.y *= squash;
  }).translate(x, y, z);
}

function tykkyProto(seed: number): Proto {
  const r = rng(seed);
  const parts: Part[] = [{ geo: cyl(0.1, 0.16, 0.9, 5, 0, 0.35, 0), color: C("#2a3a2c") }];
  const tiers = 4;
  let y = 0.2,
    lean = 0,
    lx = 0;
  for (let t = 0; t < tiers; t++) {
    const f = t / tiers;
    const rad = 1.5 * (1 - f * 0.68) * (0.8 + r() * 0.4);
    lean += (r() - 0.5) * 0.5;
    lx += (r() - 0.5) * 0.3;
    const lobes = t === 0 ? 3 : 2;
    for (let i = 0; i < lobes; i++) {
      const a = r() * 6.28,
        d = rad * 0.5 * r();
      parts.push({ geo: lump(r, rad * (0.6 + r() * 0.3), 0.8 + r() * 0.3, lean + Math.cos(a) * d, y + rad * 0.45, lx + Math.sin(a) * d), color: SNOW });
    }
    y += rad * 0.62;
  }
  parts.push({ geo: lump(r, 0.28 + r() * 0.12, 1.4, lean + 0.1, y + 0.1, lx), color: SNOW });
  const p = new Proto(parts);
  rimeShade(p, r, C("#2d4535"));
  return p;
}

function humpProto(seed: number): Proto {
  const r = rng(seed);
  const parts: Part[] = [{ geo: lump(r, 1, 0.55, 0, 0, 0), color: SNOW }];
  const n = 3 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const a = r() * 6.28,
      d = 0.25 + r() * 0.4;
    parts.push({ geo: lump(r, 0.4 + r() * 0.35, 0.7 + r() * 0.3, Math.cos(a) * d, 0.1 + r() * 0.25, Math.sin(a) * d), color: SNOW });
  }
  const p = new Proto(parts);
  rimeShade(p, r, C("#9db4d0"));
  return p;
}

function snowFenceProto(): Proto {
  const wood = C("#5a4a3c");
  const parts: Part[] = [
    { geo: box(0.12, 2.0, 0.12, -1.25, 0.7, 0), color: wood },
    { geo: box(0.12, 2.0, 0.12, 1.25, 0.7, 0), color: wood },
  ];
  for (let i = 0; i < 9; i++) parts.push({ geo: box(0.1, 1.4, 0.03, -1.12 + i * 0.28, 0.95, 0.07), color: wood });
  parts.push({ geo: box(2.6, 0.08, 0.06, 0, 1.55, 0.07), color: wood }, { geo: box(2.6, 0.08, 0.06, 0, 0.5, 0.07), color: wood });
  parts.push({ geo: box(2.6, 0.06, 0.14, 0, 1.62, 0.07), color: SNOW });
  parts.push({
    geo: deform(sphere(1, 10, 5), (v) => v.set(v.x * 1.5, Math.max(v.y, -0.1) * 0.75, v.z * 2.6 * (v.z > 0 ? 1 : 0.3))).translate(0, 0, 0.3),
    color: SNOW,
  });
  return new Proto(parts);
}

function driftProto(seed: number): Proto {
  const r = rng(seed);
  const k = r() * 6;
  return new Proto([
    {
      geo: deform(sphere(1, 12, 5), (v) => {
        const lee = v.z > 0 ? 1 : 0.45;
        v.set(v.x * (1 + 0.15 * Math.sin(v.z * 3 + k)), Math.max(v.y, -0.15), v.z * lee);
      }),
      color: SNOW,
    },
  ]);
}

function summitSign(): THREE.Mesh {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 192;
  const x = c.getContext("2d")!;
  x.fillStyle = "#5a3a22";
  x.fillRect(0, 0, 512, 192);
  x.strokeStyle = "#e8dcc8";
  x.lineWidth = 6;
  x.strokeRect(10, 10, 492, 172);
  x.fillStyle = "#f2e8d6";
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.font = "bold 64px 'Trebuchet MS', Arial, sans-serif";
  x.fillText("LEVITUNTURI", 256, 72);
  x.font = "bold 46px 'Trebuchet MS', Arial, sans-serif";
  x.fillText("531 m", 256, 140);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  const mat = new THREE.MeshLambertMaterial({ map: t, emissive: "#ffffff", emissiveMap: t, emissiveIntensity: 0.25 });
  const geo = new THREE.PlaneGeometry(1.4, 0.52);
  const front = new THREE.Mesh(geo, mat);
  const back = new THREE.Mesh(geo, mat);
  back.rotation.y = Math.PI;
  front.add(back);
  return front;
}

interface NChunk {
  mesh: THREE.Mesh;
  cx: number;
  cz: number;
  range: number;
}

export class Nature {
  readonly group = new ParkingGroup();
  readonly counts: Record<string, number> = {};
  readonly material: THREE.MeshLambertMaterial;
  private chunks: NChunk[] = [];
  private near: Chunked;
  private far: Chunked;
  private m = new THREE.Matrix4();
  private liftSegs: number[] = [];
  private placed: number[] = [];
  private lateSolids: { x: number; z: number; r: number; h?: number }[] = [];
  private lateLogs: { x: number; z: number; half: number; rad: number; yaw: number }[] = [];

  constructor(
    private hf: Heightfield,
    f: WorldFeatures,
    private q: WorldQueries,
    forest: Forest,
    glowU: GlowUniforms,
  ) {
    this.group.name = "nature";
    const t0 = performance.now();
    this.near = new Chunked(CHUNK, hf.half, false, false, true);
    this.far = new Chunked(CHUNK, hf.half, false, false, true);
    for (const l of f.lifts)
      for (let i = 1; i < l.points.length; i++) this.liftSegs.push(l.points[i - 1][0], l.points[i - 1][1], l.points[i][0], l.points[i][1]);

    const summit = this.findSummit();
    this.placeCairn(summit);
    this.placeMasts();
    this.placeFellRocks(summit);
    this.placeSnowFences(summit);
    this.placeDrifts(summit);
    this.placeTreeline();
    this.placeRime(summit, forest);
    this.placeForestFloor(forest);

    this.material = new THREE.MeshLambertMaterial({ vertexColors: true });
    applyGlow(this.material, glowU, hf.half, { scale: 1 });
    artMaterial("scenery", this.material);
    for (const [set, range, name] of [
      [this.near, NEAR, "nature-near"],
      [this.far, FAR, "nature-far"],
    ] as const)
      for (const [k, b] of set.map) {
        if (b.empty) continue;
        const [cx, cz] = set.centre(k);
        const mesh = deferredMeshes.mesh(set, k, this.material, range);
        mesh.name = name;
        mesh.matrixAutoUpdate = false;
        this.chunks.push({ mesh, cx, cz, range });
        this.group.add(mesh);
      }
    console.info("[world] nature", Math.round(performance.now() - t0), "ms", this.counts);
  }

  private late(x: number, z: number, r: number, h?: number): void {
    this.lateSolids.push({ x, z, r, h });
  }

  /** What was drawn but let everybody through. Added after the whole world is placed, so that nothing else moves for it. */
  addLateSolids(): void {
    for (const s of this.lateSolids) {
      if (s.h !== undefined && tourKeepClear(s.x, s.z, s.r)) continue;
      this.q.addCircle(s.x, s.z, s.r, s.h);
      if (s.h !== undefined) this.q.lastIsLow();
    }
    for (const l of this.lateLogs) {
      if (tourKeepClear(l.x, l.z, l.half)) continue;
      this.q.addBox(l.x, l.z, l.half, l.rad, l.yaw, l.rad * 1.8);
      this.q.lastIsLow();
    }
    this.lateSolids.length = this.lateLogs.length = 0;
  }

  readonly logNear = (x: number, z: number, r: number): boolean =>
    this.lateLogs.some((l) => {
      const ux = Math.cos(l.yaw) * l.half,
        uz = -Math.sin(l.yaw) * l.half;
      return distSqToSegment(x, z, l.x - ux, l.z - uz, l.x + ux, l.z + uz) < (r + l.rad) ** 2;
    });

  private count(k: string, n = 1): void {
    this.counts[k] = (this.counts[k] ?? 0) + n;
  }
  private y(x: number, z: number): number {
    return this.hf.heightAt(x, z);
  }
  private nearLift(x: number, z: number, d: number): boolean {
    const s = this.liftSegs,
      d2 = d * d;
    for (let i = 0; i < s.length; i += 4) if (distSqToSegment(x, z, s[i], s[i + 1], s[i + 2], s[i + 3]) < d2) return true;
    return false;
  }
  private clear(x: number, z: number, r: number, pisteOk = false): boolean {
    if (!pisteOk && this.q.pisteAt(x, z)) return false;
    if (this.q.isOnRoad(x, z) || this.q.nearBuilding(x, z, r + 1)) return false;
    if (this.q.obstacleNear(x, z, r + 0.5)) return false;
    if (this.nearLift(x, z, 14 + r)) return false;
    const p = this.placed;
    for (let i = 0; i < p.length; i += 3) if ((p[i] - x) ** 2 + (p[i + 1] - z) ** 2 < (p[i + 2] + r) ** 2) return false;
    return true;
  }
  private putTilted(set: Chunked, p: Proto, x: number, z: number, yaw: number, s: number, sy = s, dy = 0): void {
    const n = this.hf.normalAt(x, z, new THREE.Vector3());
    const qy = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const qt = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
    this.m.compose(new THREE.Vector3(x, this.y(x, z) + dy, z), qt.multiply(qy), new THREE.Vector3(s, sy, s));
    set.at(x, z).add(p, this.m);
  }

  private findSummit(): [number, number] {
    const hf = this.hf;
    let bi = 0;
    for (let i = 1; i < hf.h.length; i++) if (hf.h[i] > hf.h[bi]) bi = i;
    return [-hf.half + (bi % hf.n) * hf.cell, -hf.half + Math.floor(bi / hf.n) * hf.cell];
  }

  private placeCairn([sx, sz]: [number, number]): void {
    let at: [number, number] | null = null;
    for (let k = 0; k < 60 && !at; k++) {
      const a = k * 2.4,
        d = k * 1.5;
      const x = sx + Math.cos(a) * d,
        z = sz + Math.sin(a) * d;
      if (this.clear(x, z, 3, true) && !this.q.pisteAt(x, z)) at = [x, z];
    }
    if (!at) return;
    const [x, z] = at;
    const g = this.y(x, z);
    const r = rng(531);
    for (let layer = 0; layer < 5; layer++) {
      const n = 7 - layer,
        rad = 1.3 - layer * 0.25;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 6.28 + layer;
        const s = 0.45 - layer * 0.05 + r() * 0.1;
        this.far
          .at(x, z)
          .add(
            rockProto(1000 + layer * 10 + i, 0, 0.75),
            place(
              x + Math.cos(a) * rad * (layer < 4 ? 1 : 0),
              g + 0.15 + layer * 0.42,
              z + Math.sin(a) * rad * (layer < 4 ? 1 : 0),
              r() * 6,
              s,
              s * 0.9,
              s,
              this.m,
            ),
          );
      }
    }
    this.far.at(x, z).add(new Proto([{ geo: cyl(0.05, 0.06, 2.6, 6, 0, 1.3, 0), color: C("#5a3a22") }]), place(x + 2.2, g, z, 0, 1, 1, 1, this.m));
    const sign = summitSign();
    sign.position.set(x + 2.2, g + 2.25, z);
    sign.rotation.y = Math.atan2(-WIND.x, -WIND.y);
    this.group.add(sign);
    this.q.addCircle(x, z, 1.6);
    addThinPole(x + 2.2, z, 0.06, undefined, true);
    this.placed.push(x, z, 4);
    this.count("cairn");
  }

  private placeMasts(): void {
    const red: number[] = [];
    for (const [mx, mz, H, hut] of [
      [601.3, 652.3, 30, true],
      [724.1, 277.2, 62, false],
    ] as const) {
      let x = mx,
        z = mz;
      for (let k = 0; k < 40 && (this.q.pisteAt(x, z) || this.q.nearBuilding(x, z, 3)); k++) {
        x = mx + Math.cos(k * 2.4) * (2 + k);
        z = mz + Math.sin(k * 2.4) * (2 + k);
      }
      const g = this.y(x, z);
      const green = C("#3d6b4a"),
        parts: { geo: THREE.BufferGeometry; color: THREE.Color }[] = [];
      const w0 = H > 40 ? 1.9 : 1.2,
        w1 = H > 40 ? 1.0 : 0.9;
      const leg = (k: number, f: number) => {
        const a = (k / 3) * Math.PI * 2,
          w = w0 + (w1 - w0) * f;
        return new THREE.Vector3(Math.cos(a) * w * 0.58, f * H, Math.sin(a) * w * 0.58);
      };
      for (let k = 0; k < 3; k++) parts.push({ geo: rod(leg(k, 0), leg(k, 1), 0.06, 3), color: green });
      const step = H > 40 ? 2.4 : 1.8;
      for (let y = step; y < H; y += step) {
        const f0 = (y - step) / H,
          f1 = y / H;
        for (let k = 0; k < 3; k++) {
          parts.push({ geo: rod(leg(k, f1), leg((k + 1) % 3, f1), 0.025, 3), color: green });
          parts.push({ geo: rod(leg(k, f0), leg((k + 1) % 3, f1), 0.02, 3), color: green });
        }
      }
      for (let k = 0; k < 3; k++) {
        const p = leg(k, 0.93);
        parts.push({ geo: box(0.3, 2.2, 0.12, p.x * 1.6, H - 3, p.z * 1.6), color: C("#d9dcdf") });
      }
      parts.push({ geo: cyl(0.45, 0.45, 0.2, 10, 0, H * 0.62, w0 * 0.5).rotateX(Math.PI / 2), color: C("#d9dcdf") });
      parts.push({ geo: box(0.05, 4, 0.05, 0, H + 2, 0), color: C("#9aa0a6") });
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2 + 0.5,
          R = H * 0.55;
        const ax = Math.cos(a) * R,
          az = Math.sin(a) * R,
          ay = this.y(x + ax, z + az) - g;
        for (const f of [0.45, 0.85]) parts.push({ geo: rod(new THREE.Vector3(ax, ay, az), leg(k, f), 0.015, 3), color: C("#6b7075") });
        parts.push({ geo: box(0.5, 0.4, 0.5, ax, ay + 0.1, az), color: C("#8a8d90") });
        this.late(x + ax, z + az, 0.3);
      }
      if (hut) {
        parts.push({ geo: box(3.2, 2.4, 3.0, 3.6, 1.2, 0.5), color: C("#3b2c22") });
        parts.push({ geo: new THREE.ConeGeometry(2.6, 1.3, 4).rotateY(Math.PI / 4).translate(3.6, 3.05, 0.5), color: C("#2e3136") });
        parts.push({ geo: new THREE.ConeGeometry(2.3, 1.0, 4).rotateY(Math.PI / 4).translate(3.6, 3.2, 0.5), color: SNOW });
        parts.push({ geo: box(0.9, 1.9, 0.05, 3.6, 0.95, 2.02), color: C("#5a4a3c") });
        this.q.addBox(x + 3.6, z + 0.5, 1.6, 1.5, 0, 2.4);
      }
      this.far.at(x, z).add(new Proto(parts), place(x, g, z, 0, 1, 1, 1, this.m));
      this.q.addCircle(x, z, w0 * 0.6);
      addTallSolid(x, z, w0 * 0.6, g + H + 4);
      this.placed.push(x, z, H * 0.6);
      red.push(x, g + H + 0.2, z, x, g + H * 0.5, z);
      this.count("masts");
    }
    const geo = new THREE.BufferGeometry();
    const pos: number[] = [];
    for (let i = 0; i < red.length; i += 3) {
      const b = new THREE.BoxGeometry(0.35, 0.35, 0.35).translate(red[i], red[i + 1], red[i + 2]).toNonIndexed();
      pos.push(...(b.getAttribute("position").array as Float32Array));
    }
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    const lights = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: "#ff2a1a", toneMapped: false }));
    lights.name = "mast-lights";
    this.group.add(lights);
  }

  private placeFellRocks([sx, sz]: [number, number]): void {
    const r = rng(77);
    const protos = Array.from({ length: 10 }, (_, i) => rockProto(i + 1, i % 3 === 0 ? 1 : 0, 0.55 + (i % 4) * 0.12));
    let outcrops = 0;
    for (let tries = 0; tries < 900 && outcrops < 26; tries++) {
      const x = sx + (r() - 0.5) * 2200,
        z = sz + (r() - 0.5) * 2200;
      const e = this.y(x, z);
      if (e < fellY(478) || !this.clear(x, z, 7)) continue;
      const n = 4 + Math.floor(r() * 5);
      for (let i = 0; i < n; i++) {
        const a = r() * 6.28,
          d = r() * 4.5;
        const px = x + Math.cos(a) * d,
          pz = z + Math.sin(a) * d;
        const s = 1.2 + r() * 1.8;
        this.putTilted(this.far, protos[Math.floor(r() * protos.length)], px, pz, r() * 6.28, s, s * (0.6 + r() * 0.5));
        if (s > 1.5) this.q.addCircle(px, pz, s * 0.75);
        else this.late(px, pz, s * 0.75);
      }
      this.placed.push(x, z, 8);
      outcrops++;
    }
    this.count("outcrops", outcrops);
    let n = 0;
    for (let tries = 0; tries < 14000 && n < 900; tries++) {
      const x = sx + (r() - 0.5) * 2600,
        z = sz + (r() - 0.5) * 2600;
      const e = this.y(x, z);
      const p = THREE.MathUtils.smoothstep(e, fellY(455), fellY(512)) * (0.45 + 0.55 * Math.sin(x / 41) * Math.sin(z / 33));
      if (r() > p) continue;
      const s = 0.25 + r() * r() * 1.6;
      if (!this.clear(x, z, s)) continue;
      this.putTilted(s > 0.8 ? this.far : this.near, protos[Math.floor(r() * protos.length)], x, z, r() * 6.28, s, s * (0.5 + r() * 0.5));
      if (s > 0.8) {
        this.q.addCircle(x, z, s * 0.75);
        this.placed.push(x, z, s);
      } else if (s > KNEE_ROCK_M) this.late(x, z, s * 0.7);
      n++;
    }
    this.count("boulders", n);
  }

  private placeSnowFences([sx, sz]: [number, number]): void {
    const r = rng(88);
    const proto = snowFenceProto();
    const yaw = Math.atan2(WIND.x, WIND.y);
    const ax = Math.cos(yaw),
      az = -Math.sin(yaw);
    let fences = 0,
      segs = 0;
    for (let tries = 0; tries < 400 && fences < 8; tries++) {
      const x = sx + (r() - 0.5) * 1400,
        z = sz + (r() - 0.5) * 1400;
      if (this.y(x, z) < fellY(470)) continue;
      const len = 6 + Math.floor(r() * 8);
      let ok = true;
      for (let i = 0; i < len && ok; i++) if (!this.clear(x + ax * (i - len / 2) * 2.6, z + az * (i - len / 2) * 2.6, 2)) ok = false;
      if (!ok) continue;
      for (let i = 0; i < len; i++) {
        const px = x + ax * (i - len / 2) * 2.6,
          pz = z + az * (i - len / 2) * 2.6;
        this.far.at(px, pz).add(proto, place(px, this.y(px, pz) - 0.45, pz, yaw, 1, 1, 1, this.m));
      }
      this.q.addBox(x, z, (len * 2.6) / 2, 0.15, yaw);
      this.placed.push(x, z, (len * 2.6) / 2 + 2);
      fences++;
      segs += len;
    }
    this.count("snowFenceSegments", segs);
  }

  private placeDrifts([sx, sz]: [number, number]): void {
    const r = rng(99);
    const protos = Array.from({ length: 4 }, (_, i) => driftProto(i + 3));
    const yaw = Math.atan2(WIND.x, WIND.y);
    let n = 0;
    for (let tries = 0; tries < 6000 && n < 320; tries++) {
      const x = sx + (r() - 0.5) * 2800,
        z = sz + (r() - 0.5) * 2800;
      const e = this.y(x, z);
      if (e < fellY(420) || r() > THREE.MathUtils.smoothstep(e, fellY(420), fellY(490))) continue;
      const L = 2.5 + r() * 5;
      if (!this.clear(x, z, L * 0.6)) continue;
      const sxz = 1 + r() * 1.5;
      this.m.compose(
        new THREE.Vector3(x, this.y(x, z) - 0.1, z),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw + (r() - 0.5) * 0.4),
        new THREE.Vector3(sxz, 0.35 + r() * 0.6, L),
      );
      this.far.at(x, z).add(protos[Math.floor(r() * protos.length)], this.m);
      n++;
    }
    this.count("drifts", n);
  }

  private placeRime([sx, sz]: [number, number], forest: Forest): void {
    const r = rng(1485);
    const trees = Array.from({ length: 6 }, (_, i) => tykkyProto(i + 1));
    const humps = Array.from({ length: 4 }, (_, i) => humpProto(i + 11));
    let nt = 0,
      nh = 0;
    for (let tries = 0; tries < 90000 && (nt < TYKKY_MAX || nh < HUMP_MAX); tries++) {
      const x = sx + (r() - 0.5) * 1100,
        z = sz + (r() - 0.5) * 1100;
      const e = this.y(x, z);
      const high = THREE.MathUtils.smoothstep(e, fellY(445), fellY(505));
      if (high <= 0) continue;
      const patch = 0.5 + 0.5 * Math.sin(x / 57 + Math.sin(z / 83) * 2) * Math.sin(z / 49 + Math.cos(x / 71) * 2);
      if (r() > Math.sqrt(high) * (0.3 + 0.7 * patch)) continue;
      const tree = r() < 0.7;
      if (tree ? nt >= TYKKY_MAX : nh >= HUMP_MAX) continue;
      const s = tree ? 0.7 + r() * r() * 1.3 : 1.2 + r() * r() * 3.2;
      const rad = s * (tree ? 0.9 : 1);
      if (!this.clear(x, z, rad)) continue;
      let hit = false;
      forest.eachTrunk(x, z, rad, () => (hit = true));
      if (hit) continue;
      const yaw = r() * 6.28;
      if (tree) {
        this.far.at(x, z).add(trees[Math.floor(r() * trees.length)], place(x, this.y(x, z) - 0.1, z, yaw, s, s * (0.85 + r() * 0.5), s, this.m));
        this.q.addCircle(x, z, s * 0.55);
        this.late(x, z, s * RIME_SKIRT);
        nt++;
      } else {
        this.putTilted(this.far, humps[Math.floor(r() * humps.length)], x, z, yaw, s, s * (0.7 + r() * 0.5), -0.15 * s);
        if (s > 2) this.q.addCircle(x, z, s * 0.5);
        this.late(x, z, s * HUMP_CORE);
        nh++;
      }
      this.placed.push(x, z, rad);
    }
    this.count("rimeTrees", nt);
    this.count("snowHumps", nh);
  }

  private placeTreeline(): void {
    const r = rng(111);
    const birch = [dwarfBirchProto(1), dwarfBirchProto(2), dwarfBirchProto(3)];
    const jun = [juniperProto(1), juniperProto(2), juniperProto(3)];
    const half = this.hf.half;
    let nb = 0,
      nj = 0;
    for (let tries = 0; tries < 60000 && nb + nj < 4200; tries++) {
      const x = (r() - 0.5) * 2 * half * 0.95,
        z = (r() - 0.5) * 2 * half * 0.95;
      const e = this.y(x, z);
      const p = Math.exp(-(((surveyM(e) - 455) / 38) ** 2));
      if (r() > p) continue;
      if (!this.clear(x, z, 0.6)) continue;
      if (r() < 0.6) {
        const s = 0.6 + r() * 0.9;
        this.near.at(x, z).add(birch[Math.floor(r() * 3)], place(x, this.y(x, z), z, r() * 6.28, s, s, s, this.m));
        nb++;
      } else {
        const s = 0.4 + r() * 0.8;
        this.putTilted(this.near, jun[Math.floor(r() * 3)], x, z, r() * 6.28, s, s, -0.05);
        nj++;
      }
    }
    this.count("dwarfBirches", nb);
    this.count("junipers", nj);
  }

  private placeForestFloor(forest: Forest): void {
    const r = rng(222);
    const stumps = [stumpProto(1), stumpProto(2), stumpProto(3)];
    const half = this.hf.half;
    let ns = 0,
      nl = 0;
    for (let tries = 0; tries < 50000 && ns + nl < 4500; tries++) {
      const x = (r() - 0.5) * 2 * half * 0.95,
        z = (r() - 0.5) * 2 * half * 0.95;
      if (r() > forest.densityAt(x, z) || forest.isBlocked(x, z)) continue;
      if (this.y(x, z) > fellY(470)) continue;
      if (r() < 0.68) {
        if (this.q.pisteAt(x, z)) continue;
        this.near.at(x, z).add(stumps[Math.floor(r() * 3)], place(x, this.y(x, z), z, r() * 6.28, 0.8 + r() * 0.6, 1, 0.8 + r() * 0.6, this.m));
        this.late(x, z, STUMP_R_M, STUMP_H_M);
        ns++;
      } else {
        const L = 4 + r() * 6,
          a = r() * 6.28;
        const bx = x + Math.cos(a) * L,
          bz = z + Math.sin(a) * L;
        if (forest.isBlocked(bx, bz) || this.q.pisteAt(x, z) || this.q.pisteAt(bx, bz)) continue;
        const rad = 0.15 + r() * 0.15;
        const A = new THREE.Vector3(x, this.y(x, z) + rad * 0.4, z),
          B = new THREE.Vector3(bx, this.y(bx, bz) + rad * 0.3, bz);
        const parts: Part[] = [
          { geo: rod(A, B, rad, 6), color: BARK },
          { geo: rod(A.clone().setY(A.y + rad * 0.75), B.clone().setY(B.y + rad * 0.7), rad * 0.8, 5), color: SNOW },
        ];
        for (let k = 0; k < 3; k++) {
          const t = 0.3 + k * 0.22;
          const P = A.clone().lerp(B, t);
          parts.push({ geo: rod(P, P.clone().add(new THREE.Vector3((r() - 0.5) * 0.8, 0.4 + r() * 0.4, (r() - 0.5) * 0.8)), 0.035, 3), color: BARK });
        }
        this.near.at(x, z).add(new Proto(parts), this.m.identity());
        const n = Math.ceil(L / LOG_PIECE_M),
          half = L / n / 2;
        for (let i = 0; i < n; i++)
          this.lateLogs.push({ x: x + Math.cos(a) * half * (2 * i + 1), z: z + Math.sin(a) * half * (2 * i + 1), half, rad, yaw: -a });
        nl++;
      }
    }
    this.count("stumps", ns);
    this.count("fallenTrees", nl);
  }

  setNight(n: number): void {
    this.material.color.setScalar(1 + 0.8 * n);
  }

  update(camera: THREE.Camera): void {
    const p = camera.position;
    for (const c of this.chunks) deferredMeshes.show(c.mesh, dist2(c.cx - p.x, c.cz - p.z) < c.range);
  }
}
