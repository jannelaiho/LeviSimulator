/**
 * (forest) Ground dressing near the player so the woods feel full and lived-in at eye level:
 *  - near ring (16 m cells within ~110 m): snow-buried willow tufts, young spruce saplings, snow-capped mounds
 *    (buried boulders / stumps), fallen snowy logs; dwarf birch and boulders on the open fell
 *  - old animal track lines in the snow (hare, fox, moose) wandering between the trees, even with no animal about
 *  - human traces (64 m cells within ~320 m): an old ski track, a reindeer fence line, a wilderness hut, a hunting
 *    tower (passitorni), a woodpile; trail signs along the paths
 * Everything is deterministic per cell (hash), instanced (one draw call per item kind), rebuilt only when the
 * camera crosses a cell. Fewer / closer on LOW_END (src/render/budget.ts). Huts and towers are solid.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { WorldFeatures } from "../types";
import type { Heightfield } from "./terrain";
import type { WorldQueries } from "./queries";
import type { Forest } from "./trees";
import { BUDGET } from "../render/budget";
import { TOURS_ENABLED } from "../flags";
import { tourKeepClear } from "../tours/sites"; // (tours) no logs / saplings / huts on the tour trails
import { SLEDHILL_ENABLED } from "../flags";
import { onSite as sledOnSite } from "../sledhill/site"; // (sled)
import { addThinPole } from "./thinSolids"; // (solid2)
import { YARDS_ENABLED } from "../flags";
import { openYardHit } from "./openYards/dress"; // (yards) no saplings / shrubs through the open-area dressing

export const FOREST_DRESSING = true;
const LOW = BUDGET.on;
const CELL = 16;
const NEAR_R = LOW ? 64 : 112;
const FAR_CELL = 64;
const FAR_R = LOW ? 192 : 320;
const PRINT_R = LOW ? 70 : 150;
const DENS = LOW ? 0.6 : 1;
const VILLAGE = { x: -1450, z: -1800, r: 230 };

const enum K {
  Shrub,
  Sapling,
  Mound,
  Log,
  Birch,
  Print,
  Groove,
  Hut,
  Tower,
  Post,
  Rail,
  Woodpile,
  Sign,
  N,
}
const CAP: number[] = [];
CAP[K.Shrub] = LOW ? 300 : 900;
CAP[K.Sapling] = LOW ? 160 : 500;
CAP[K.Mound] = LOW ? 160 : 450;
CAP[K.Log] = LOW ? 50 : 140;
CAP[K.Birch] = LOW ? 200 : 600;
CAP[K.Print] = LOW ? 1500 : 5000;
CAP[K.Groove] = LOW ? 300 : 900;
CAP[K.Hut] = 12;
CAP[K.Tower] = 16;
CAP[K.Post] = LOW ? 200 : 500;
CAP[K.Rail] = LOW ? 200 : 500;
CAP[K.Woodpile] = 24;
CAP[K.Sign] = 24;

// ---------------------------------------------------------------- geometry
function prep(g: THREE.BufferGeometry, c: THREE.ColorRepresentation): THREE.BufferGeometry {
  for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
  const col = new THREE.Color(c);
  const n = g.getAttribute("position").count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([col.r, col.g, col.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return g.index ? g.toNonIndexed() : g;
}
function merge(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const m = mergeGeometries(gs, false);
  if (!m) throw new Error("dressing merge failed");
  m.computeBoundingSphere();
  return m;
}
const SNOW = 0xedf2f9,
  SNOW2 = 0xdfe7f2;
/** a snow mound: flattened hemisphere */
const mound = (r: number, h: number, c = SNOW, x = 0, z = 0) =>
  prep(new THREE.SphereGeometry(1, 9, 4, 0, Math.PI * 2, 0, Math.PI / 2), c)
    .scale(r, h, r)
    .translate(x, -0.02, z);
function twig(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r: number, c: number): THREE.BufferGeometry {
  const a = new THREE.Vector3(x0, y0, z0),
    b = new THREE.Vector3(x1, y1, z1);
  const len = a.distanceTo(b);
  const g = prep(new THREE.CylinderGeometry(r * 0.5, r, len, 3), c).translate(0, len / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return g.applyQuaternion(q).translate(x0, y0, z0);
}
function rr(seed: number): () => number {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
}

/** willow / shrub tuft poking through the snow: reddish twigs fanning out of a small drift */
function shrubGeo(birch = false): THREE.BufferGeometry {
  const r = rr(birch ? 5 : 3);
  const parts = [mound(birch ? 0.55 : 0.4, birch ? 0.16 : 0.2)];
  const n = birch ? 10 : 8;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + r() * 0.6,
      lean = birch ? 0.5 + r() * 0.5 : 0.15 + r() * 0.35;
    const h = birch ? 0.35 + r() * 0.35 : 0.7 + r() * 0.8;
    const c = birch ? (r() < 0.5 ? 0x4a3436 : 0x5c4040) : r() < 0.5 ? 0x6e3a26 : 0x84523a;
    const tx = Math.cos(a) * lean * h,
      tz = Math.sin(a) * lean * h;
    parts.push(twig(Math.cos(a) * 0.08, 0.05, Math.sin(a) * 0.08, tx, h, tz, birch ? 0.012 : 0.016, c));
    parts.push(twig(tx * 0.6, h * 0.6, tz * 0.6, tx * 0.6 + (r() - 0.5) * 0.3, h * 0.6 + 0.25, tz * 0.6 + (r() - 0.5) * 0.3, 0.008, c));
    if (!birch && r() < 0.5)
      parts.push(
        prep(new THREE.SphereGeometry(0.06, 5, 3), SNOW)
          .scale(1, 0.5, 1)
          .translate(tx * 0.7, h * 0.7, tz * 0.7),
      ); // snow caught in the twigs
  }
  return merge(parts);
}
/** young spruce (unit height): narrow snowy tiers half-buried */
function saplingGeo(): THREE.BufferGeometry {
  const G = new THREE.Color(0x16301f);
  const parts: THREE.BufferGeometry[] = [mound(0.32, 0.12)];
  const tiers = 4;
  for (let t = 0; t < tiers; t++) {
    const f = t / tiers;
    const w = 0.3 * (1 - f * 0.75),
      y0 = 0.05 + f * 0.78,
      h = 0.34 - f * 0.08;
    const g = new THREE.ConeGeometry(w, h, 7, 1, true).translate(0, y0 + h / 2, 0);
    const pos = g.getAttribute("position");
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const k = (pos.getY(i) - y0) / h; // 0 base .. 1 tip
      const c = G.clone().lerp(new THREE.Color(SNOW), Math.min(1, 0.25 + k * 0.9));
      col.set([c.r, c.g, c.b], i * 3);
    }
    g.deleteAttribute("uv");
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    parts.push(g.toNonIndexed());
  }
  parts.push(prep(new THREE.ConeGeometry(0.035, 0.12, 4), SNOW).translate(0, 0.98, 0));
  return merge(parts);
}
/** a snow-capped lump: buried boulder or stump (rock showing on one side) */
function moundGeo(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.getAttribute("position");
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = 1 + 0.18 * Math.sin(v.x * 3.1 + 1) * Math.sin(v.z * 2.7) + 0.1 * Math.sin(v.y * 5 + v.x * 3);
    v.multiplyScalar(n);
    v.y = Math.max(v.y, -0.2) * 0.55;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  const out = g.toNonIndexed();
  out.computeVertexNormals();
  const nn = out.getAttribute("normal");
  const col = new Float32Array(nn.count * 3);
  const rock = new THREE.Color(0x4c4a4a),
    snow = new THREE.Color(SNOW),
    c = new THREE.Color();
  for (let i = 0; i < nn.count; i++) {
    const ny = nn.getY(i),
      nx = nn.getX(i);
    c.copy(snow).lerp(rock, ny < 0.25 && nx > 0.1 ? 0.75 : ny < 0.45 ? 0.15 : 0);
    col.set([c.r, c.g, c.b], i * 3);
  }
  out.setAttribute("color", new THREE.BufferAttribute(col, 3));
  out.deleteAttribute("uv");
  return out;
}
/** a fallen spruce, snow along its top, along x, length 1 (scaled) */
function logGeo(): THREE.BufferGeometry {
  return merge([
    prep(new THREE.CylinderGeometry(0.16, 0.2, 1, 7), 0x4a3626)
      .rotateZ(Math.PI / 2)
      .translate(0, 0.12, 0),
    prep(new THREE.CylinderGeometry(0.15, 0.19, 1.02, 7, 1, false, Math.PI * 0.75, Math.PI * 1.5), SNOW)
      .rotateZ(Math.PI / 2)
      .scale(1, 0.75, 1)
      .translate(0, 0.22, 0),
    prep(new THREE.CylinderGeometry(0.02, 0.03, 0.4, 4), 0x3e2c20)
      .rotateZ(0.9)
      .translate(0.2, 0.3, 0.05),
  ]);
}
/** wilderness hut (autiotupa / kämppä), ~4 x 3 m, door on -z */
function hutGeo(): THREE.BufferGeometry {
  const L = 0x5a3e2a,
    L2 = 0x4c3424;
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 9; i++) {
    parts.push(
      prep(new THREE.CylinderGeometry(0.12, 0.12, 4.3, 6), i % 2 ? L : L2)
        .rotateZ(Math.PI / 2)
        .translate(0, 0.12 + i * 0.24, -1.5),
    );
    parts.push(
      prep(new THREE.CylinderGeometry(0.12, 0.12, 4.3, 6), i % 2 ? L2 : L)
        .rotateZ(Math.PI / 2)
        .translate(0, 0.12 + i * 0.24, 1.5),
    );
    parts.push(
      prep(new THREE.CylinderGeometry(0.12, 0.12, 3.3, 6), i % 2 ? L : L2)
        .rotateX(Math.PI / 2)
        .translate(-2, 0.24 + i * 0.24, 0),
    );
    parts.push(
      prep(new THREE.CylinderGeometry(0.12, 0.12, 3.3, 6), i % 2 ? L2 : L)
        .rotateX(Math.PI / 2)
        .translate(2, 0.24 + i * 0.24, 0),
    );
  }
  // gables + roof with a heavy snow load
  const gable = new THREE.Shape([new THREE.Vector2(-1.6, 0), new THREE.Vector2(1.6, 0), new THREE.Vector2(0, 1.3)]);
  for (const x of [-2.05, 2.05])
    parts.push(
      prep(new THREE.ShapeGeometry(gable), L2)
        .rotateY(Math.PI / 2)
        .translate(x, 2.25, 0),
    );
  for (const s of [-1, 1]) {
    parts.push(
      prep(new THREE.BoxGeometry(4.9, 0.1, 2.3), 0x2e2622)
        .rotateX(s * 0.68)
        .translate(0, 2.85, s * 0.88),
    );
    parts.push(
      prep(new THREE.BoxGeometry(5.0, 0.32, 2.3), SNOW)
        .rotateX(s * 0.68)
        .translate(0, 3.02, s * 0.96),
    );
  }
  parts.push(prep(new THREE.BoxGeometry(0.4, 1.0, 0.4), 0x6a6460).translate(1.1, 3.4, 0.5)); // chimney
  parts.push(prep(new THREE.BoxGeometry(0.45, 0.12, 0.45), SNOW).translate(1.1, 3.95, 0.5));
  parts.push(prep(new THREE.BoxGeometry(0.85, 1.75, 0.08), 0x2a1c14).translate(-0.8, 0.95, -1.62)); // door
  parts.push(prep(new THREE.BoxGeometry(0.7, 0.55, 0.08), 0x1a2030).translate(0.9, 1.35, -1.62)); // window
  parts.push(mound(1.4, 0.6, SNOW, 2.4, 1.2), mound(1.2, 0.5, SNOW, -2.4, 1.0));
  return merge(parts);
}
/** hunting tower (passitorni): splayed legs, a ladder, a small roofed cabin ~4 m up */
function towerGeo(): THREE.BufferGeometry {
  const W = 0x7a6450,
    W2 = 0x5e4a38;
  const parts: THREE.BufferGeometry[] = [];
  for (const [x, z] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    const g = prep(new THREE.CylinderGeometry(0.07, 0.09, 4.4, 5), W2).translate(0, 2.2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(z * 0.09, 0, -x * 0.09)));
    parts.push(g.translate(x * 0.75, 0, z * 0.75));
  }
  parts.push(prep(new THREE.BoxGeometry(1.6, 0.1, 1.6), W).translate(0, 4.2, 0));
  // cabin: low walls, open slit facing -z, roof
  parts.push(prep(new THREE.BoxGeometry(1.5, 0.9, 0.06), W).translate(0, 4.7, 0.75));
  parts.push(prep(new THREE.BoxGeometry(0.06, 0.9, 1.5), W).translate(0.75, 4.7, 0), prep(new THREE.BoxGeometry(0.06, 0.9, 1.5), W).translate(-0.75, 4.7, 0));
  parts.push(prep(new THREE.BoxGeometry(1.5, 0.55, 0.06), W).translate(0, 4.52, -0.75));
  for (const [x, z] of [
    [-0.72, -0.72],
    [0.72, -0.72],
  ])
    parts.push(prep(new THREE.BoxGeometry(0.06, 0.7, 0.06), W2).translate(x, 5.35, z));
  parts.push(
    prep(new THREE.BoxGeometry(1.9, 0.08, 1.9), 0x2e2a28)
      .rotateX(0.15)
      .translate(0, 5.7, 0),
  );
  parts.push(
    prep(new THREE.BoxGeometry(1.95, 0.22, 1.95), SNOW)
      .rotateX(0.15)
      .translate(0, 5.82, 0),
  );
  // ladder at the back
  for (const x of [-0.25, 0.25])
    parts.push(
      prep(new THREE.CylinderGeometry(0.035, 0.035, 4.6, 4), W2)
        .rotateX(-0.3)
        .translate(x, 2.2, 1.35),
    );
  for (let i = 0; i < 9; i++) parts.push(prep(new THREE.BoxGeometry(0.5, 0.04, 0.05), W).translate(0, 0.35 + i * 0.47, 1.98 - i * 0.14));
  parts.push(mound(1.3, 0.25, SNOW2));
  return merge(parts);
}
function postGeo(): THREE.BufferGeometry {
  return merge([
    prep(new THREE.CylinderGeometry(0.05, 0.065, 1.5, 5), 0x6e6458).translate(0, 0.65, 0),
    prep(new THREE.SphereGeometry(0.07, 5, 3), SNOW)
      .scale(1, 0.6, 1)
      .translate(0, 1.42, 0),
    mound(0.25, 0.15, SNOW2),
  ]);
}
/** a fence rail (unit length along x): a thin grey wire-mesh band */
function railGeo(): THREE.BufferGeometry {
  return merge([
    prep(new THREE.BoxGeometry(1, 0.03, 0.02), 0x5a5650).translate(0, 1.25, 0),
    prep(new THREE.BoxGeometry(1, 0.025, 0.02), 0x5a5650).translate(0, 0.8, 0),
    prep(new THREE.BoxGeometry(1, 0.03, 0.035), SNOW).translate(0, 1.28, 0),
  ]);
}
function woodpileGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 9 - r; c++)
      parts.push(
        prep(new THREE.CylinderGeometry(0.1, 0.1, 0.9, 6), c % 3 ? 0xa07850 : 0x8a6440)
          .rotateX(Math.PI / 2)
          .translate((c - (8 - r) / 2) * 0.21, 0.1 + r * 0.18, 0),
      );
  parts.push(prep(new THREE.BoxGeometry(2.0, 0.16, 1.0), SNOW).translate(0, 0.8, 0));
  parts.push(prep(new THREE.BoxGeometry(2.2, 0.06, 1.2), 0x3a3a40).translate(0, 0.74, 0)); // tarp
  return merge(parts);
}
/** trail sign: a post with an orange-tipped arrow board */
function signGeo(): THREE.BufferGeometry {
  return merge([
    prep(new THREE.CylinderGeometry(0.05, 0.06, 2.0, 5), 0x6a5a48).translate(0, 1.0, 0),
    prep(new THREE.BoxGeometry(0.8, 0.2, 0.04), 0xe8d24a).translate(0.25, 1.7, 0.06),
    prep(new THREE.ConeGeometry(0.13, 0.2, 3), 0xe8d24a)
      .rotateZ(-Math.PI / 2)
      .translate(0.74, 1.7, 0.06),
    prep(new THREE.BoxGeometry(0.15, 0.2, 0.05), 0xe05a1a).translate(-0.1, 1.7, 0.07),
    prep(new THREE.BoxGeometry(0.85, 0.06, 0.08), SNOW).translate(0.25, 1.83, 0.06),
    prep(new THREE.SphereGeometry(0.08, 5, 3), SNOW)
      .scale(1, 0.6, 1)
      .translate(0, 2.02, 0),
  ]);
}
/** a soft dimple decal (flat quad, unit) */
function decalGeo(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  return g;
}
function dimpleTexture(): THREE.Texture {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 64;
  const g = cv.getContext("2d")!;
  const gr = g.createRadialGradient(32, 30, 2, 32, 32, 31);
  gr.addColorStop(0, "rgba(255,255,255,0.95)");
  gr.addColorStop(0.55, "rgba(255,255,255,0.55)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(cv);
  return t;
}

// ---------------------------------------------------------------- system

/** one cell's items: per kind, a flat list of 16-float matrices */
type CellItems = Float32Array[];
const M = new THREE.Matrix4(),
  Q = new THREE.Quaternion(),
  P = new THREE.Vector3(),
  S = new THREE.Vector3(),
  E = new THREE.Euler(),
  N = new THREE.Vector3(),
  UP = new THREE.Vector3(0, 1, 0);

function hash(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35) ^ Math.imul(c + 0x27d4eb2f, 0x165667b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

export class ForestDressing {
  readonly group = new THREE.Group();
  private meshes: THREE.InstancedMesh[] = [];
  private near = new Map<number, CellItems>();
  private far = new Map<number, CellItems>();
  private solid = new Set<number>();
  private ccx = 1e9;
  private ccz = 1e9;
  private fcx = 1e9;
  private fcz = 1e9;
  private signs: number[] = [];
  /** live instance counts (debug) */
  readonly counts: Record<string, number> = {};
  private tmp: number[][] = [];

  constructor(
    private hf: Heightfield,
    private q: WorldQueries,
    private forest: Forest,
    f: WorldFeatures,
  ) {
    this.group.name = "forest-dressing";
    const lit = new THREE.MeshLambertMaterial({ vertexColors: true });
    const decal = new THREE.MeshLambertMaterial({
      color: 0x6f86a8,
      alphaMap: dimpleTexture(),
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    const geos: THREE.BufferGeometry[] = [];
    geos[K.Shrub] = shrubGeo();
    geos[K.Sapling] = saplingGeo();
    geos[K.Mound] = moundGeo();
    geos[K.Log] = logGeo();
    geos[K.Birch] = shrubGeo(true);
    geos[K.Print] = decalGeo();
    geos[K.Groove] = decalGeo();
    geos[K.Hut] = hutGeo();
    geos[K.Tower] = towerGeo();
    geos[K.Post] = postGeo();
    geos[K.Rail] = railGeo();
    geos[K.Woodpile] = woodpileGeo();
    geos[K.Sign] = signGeo();
    for (let k = 0; k < K.N; k++) {
      const m = new THREE.InstancedMesh(geos[k], k === K.Print || k === K.Groove ? decal : lit, CAP[k]);
      m.count = 0;
      m.visible = false;
      m.frustumCulled = false; // spans the ring round the camera; cheap to just draw
      m.name = "forest-dressing";
      m.matrixAutoUpdate = false;
      if (k === K.Print || k === K.Groove) m.renderOrder = 1;
      this.meshes.push(m);
      this.group.add(m);
      this.tmp.push([]);
    }
    // trail signs along the paths / tracks (every ~180 m, outside the village)
    for (const rd of f.roads) {
      if (rd.kind !== "path" && rd.kind !== "track") continue;
      let acc = 90;
      for (let i = 1; i < rd.points.length; i++) {
        const [x0, z0] = rd.points[i - 1],
          [x1, z1] = rd.points[i];
        const l = Math.hypot(x1 - x0, z1 - z0);
        acc += l;
        if (acc < 180 || l < 1) continue;
        acc = 0;
        const nx = -(z1 - z0) / l,
          nz = (x1 - x0) / l;
        const x = x1 + nx * (rd.width / 2 + 1.2),
          z = z1 + nz * (rd.width / 2 + 1.2);
        if (Math.hypot(x - VILLAGE.x, z - VILLAGE.z) < VILLAGE.r + 150) continue;
        this.signs.push(x, z, Math.atan2(x1 - x0, z1 - z0) + Math.PI / 2);
        addThinPole(x, z, 0.06, "trailSign", true); // (solid2) the sign post
      }
    }
  }

  private ok(x: number, z: number, r: number): boolean {
    if (Math.hypot(x - VILLAGE.x, z - VILLAGE.z) < VILLAGE.r) return false;
    const q = this.q;
    if (q.isOnRoad(x, z) || q.pisteAt(x, z) || q.nearBuilding(x, z, r + 1)) return false;
    if (TOURS_ENABLED && tourKeepClear(x, z, r)) return false; // (tours)
    if (SLEDHILL_ENABLED && sledOnSite(x, z, 8 + r)) return false; // (sled) no reindeer fences / huts / tracks on the sled hill
    if (r > 0.6 && q.obstacleNear(x, z, r)) return false;
    if (YARDS_ENABLED && openYardHit(x, z, r + 0.3)) return false; // (yards)
    return true;
  }
  private clearOfTrunks(x: number, z: number, r: number): boolean {
    let hit = false;
    this.forest.eachTrunk(x, z, r, () => (hit = true));
    return !hit;
  }
  private put(out: number[][], k: K, x: number, z: number, yaw: number, sx: number, sy: number, sz: number, tilt = 0, dy = 0): void {
    let y = this.hf.heightAt(x, z) + dy;
    if (k === K.Print || k === K.Groove) tilt = 1;
    if (tilt > 0) {
      this.hf.normalAt(x, z, N);
      Q.setFromUnitVectors(UP, N.lerp(UP, 1 - tilt).normalize());
      Q.multiply(new THREE.Quaternion().setFromAxisAngle(UP, yaw));
    } else Q.setFromEuler(E.set(0, yaw, 0));
    if (k === K.Print || k === K.Groove) y += 0.035;
    P.set(x, y, z);
    S.set(sx, sy, sz);
    M.compose(P, Q, S);
    const a = out[k];
    for (let i = 0; i < 16; i++) a.push(M.elements[i]);
  }

  /** near cell content (deterministic) */
  private buildNear(cx: number, cz: number): CellItems {
    const out: number[][] = [];
    for (let k = 0; k < K.N; k++) out.push([]);
    const x0 = cx * CELL,
      z0 = cz * CELL;
    const h = (i: number) => hash(cx, cz, i);
    const mx = x0 + CELL / 2,
      mz = z0 + CELL / 2;
    const dens = this.forest.densityAt(mx, mz);
    const e = this.hf.heightAt(mx, mz);
    const fell = e > 430 ? Math.min(1, (e - 430) / 40) : 0;
    const woods = Math.min(1, dens * 1.6);
    let id = 0;
    const tryPut = (k: K, p: number, r: number, f: (x: number, z: number, rnd: number) => void) => {
      if (h(id++) > p * DENS) return;
      const x = x0 + h(id++) * CELL,
        z = z0 + h(id++) * CELL,
        rnd = h(id++);
      if (!this.ok(x, z, r)) return;
      if (r > 0.3 && !this.clearOfTrunks(x, z, r)) return;
      f(x, z, rnd);
    };
    // willow tufts at edges / everywhere in the woods; saplings in the stand; snow mounds; the odd fallen log
    for (let i = 0; i < 4; i++)
      tryPut(K.Shrub, 0.12 + woods * 0.45 * (1 - fell), 0.2, (x, z, r) => this.put(out, K.Shrub, x, z, r * 6.28, 0.7 + r * 0.8, 0.6 + r * 0.9, 0.7 + r * 0.8));
    for (let i = 0; i < 3; i++)
      tryPut(K.Sapling, woods * 0.5 * (1 - fell * 0.6), 0.25, (x, z, r) => {
        const s = 0.5 + r * r * 1.6;
        this.put(out, K.Sapling, x, z, r * 6.28, s * (0.8 + r * 0.4), s, s * (0.8 + r * 0.4), 0, -0.08);
      });
    for (let i = 0; i < 2; i++)
      tryPut(K.Mound, 0.15 + woods * 0.3 + fell * 0.5, 0.6, (x, z, r) => {
        const s = 0.35 + r * 0.9;
        this.put(out, K.Mound, x, z, r * 6.28, s, s * (0.7 + r * 0.4), s * (0.8 + r * 0.5), 0.8, -0.05);
      });
    tryPut(K.Log, woods * 0.28 * (1 - fell), 1.2, (x, z, r) => {
      const L = 3 + r * 5,
        yaw = r * 31;
      // both ends clear
      const ex = Math.cos(yaw) * L * 0.5,
        ez = -Math.sin(yaw) * L * 0.5;
      if (!this.ok(x + ex, z + ez, 0.3) || !this.ok(x - ex, z - ez, 0.3)) return;
      this.put(out, K.Log, x, z, yaw, L, 1 + r * 0.4, 1 + r * 0.4, 0.9, -0.08);
    });
    // dwarf birch thickets on the open fell and at the treeline
    for (let i = 0; i < 5; i++)
      tryPut(K.Birch, fell * 0.6 + (e > 380 ? 0.12 : 0), 0.3, (x, z, r) => this.put(out, K.Birch, x, z, r * 6.28, 0.8 + r, 0.7 + r * 0.7, 0.8 + r, 0, -0.04));
    const items: CellItems = [];
    for (let k = 0; k < K.N; k++) items.push(new Float32Array(out[k]));
    return items;
  }

  /** far cell content: animal track lines and human traces */
  private buildFar(cx: number, cz: number, key: number): CellItems {
    const out: number[][] = [];
    for (let k = 0; k < K.N; k++) out.push([]);
    const x0 = cx * FAR_CELL,
      z0 = cz * FAR_CELL;
    const h = (i: number) => hash(cx * 7 + 3, cz * 13 + 5, i);
    const mx = x0 + FAR_CELL / 2,
      mz = z0 + FAR_CELL / 2;
    const dens = this.forest.densityAt(mx, mz);
    const e = this.hf.heightAt(mx, mz);
    const woods = dens > 0.08 || e > 400;
    if (!woods || Math.hypot(mx - VILLAGE.x, mz - VILLAGE.z) < VILLAGE.r) return this.pack(out);
    // --- animal track lines: hare (bounding groups of four), fox (a neat single file), moose (deep pairs)
    const lines = 1 + Math.floor(h(1) * 3 * DENS);
    for (let l = 0; l < lines; l++) {
      const kind = h(10 + l) < 0.5 ? 0 : h(10 + l) < 0.82 ? 1 : 2; // hare, fox, moose
      let x = x0 + h(20 + l) * FAR_CELL,
        z = z0 + h(30 + l) * FAR_CELL,
        yaw = h(40 + l) * 6.28;
      const len = 30 + h(50 + l) * 40;
      const stride = kind === 0 ? 1.6 : kind === 1 ? 0.55 : 1.1;
      for (let d = 0, n = 0; d < len; d += stride, n++) {
        yaw += (hash(cx + l, cz + n, 77) - 0.5) * (kind === 1 ? 0.25 : 0.4);
        const fx = -Math.sin(yaw),
          fz = -Math.cos(yaw);
        x += fx * stride;
        z += fz * stride;
        if (!this.ok(x, z, 0)) continue;
        const rx = -fz,
          rz = fx;
        if (kind === 0) {
          // hare: the two big hind feet side by side in front of the two small fore feet
          this.put(out, K.Print, x + rx * 0.09, z + rz * 0.09, yaw, 0.1, 1, 0.19);
          this.put(out, K.Print, x - rx * 0.09, z - rz * 0.09, yaw, 0.1, 1, 0.19);
          this.put(out, K.Print, x - fx * 0.3, z - fz * 0.3, yaw, 0.07, 1, 0.08);
          this.put(out, K.Print, x - fx * 0.45 + rx * 0.03, z - fz * 0.45 + rz * 0.03, yaw, 0.07, 1, 0.08);
        } else if (kind === 1) {
          this.put(out, K.Print, x + rx * 0.02 * (n % 2 ? 1 : -1), z + rz * 0.02 * (n % 2 ? 1 : -1), yaw, 0.09, 1, 0.11);
        } else {
          const sd = n % 2 ? 0.2 : -0.2;
          this.put(out, K.Print, x + rx * sd, z + rz * sd, yaw, 0.24, 1, 0.34);
        }
      }
    }
    // --- an old ski track: two shallow parallel grooves, a little wavy
    if (h(60) < 0.18 * DENS) {
      let x = x0 + h(61) * FAR_CELL,
        z = z0 + h(62) * FAR_CELL,
        yaw = h(63) * 6.28;
      for (let n = 0; n < 30; n++) {
        yaw += (hash(cx, cz + n, 88) - 0.5) * 0.12;
        const fx = -Math.sin(yaw),
          fz = -Math.cos(yaw),
          rx = -fz,
          rz = fx;
        x += fx * 1.6;
        z += fz * 1.6;
        if (!this.ok(x, z, 0)) continue;
        for (const s of [-0.11, 0.11]) this.put(out, K.Groove, x + rx * s, z + rz * s, yaw, 0.07, 1, 1.75, 0);
      }
    }
    // --- human traces (rare; never two big things in one cell)
    const r = h(70);
    const ax = x0 + 8 + h(71) * (FAR_CELL - 16),
      az = z0 + 8 + h(72) * (FAR_CELL - 16),
      ayaw = h(73) * 6.28;
    if (r < 0.012) {
      if (this.ok(ax, az, 3.5) && this.clearOfTrunks(ax, az, 3.2) && this.flat(ax, az, 3)) {
        this.put(out, K.Hut, ax, az, ayaw, 1, 1, 1, 0, -0.1);
        this.put(out, K.Woodpile, ax + Math.cos(ayaw) * 3.4, az - Math.sin(ayaw) * 3.4, ayaw + Math.PI / 2, 1, 1, 1, 0, -0.05);
        if (!this.solid.has(key))
          this.q.addBox(ax, az, 2.2, 1.7, ayaw),
            this.q.addBox(ax + Math.cos(ayaw) * 3.4, az - Math.sin(ayaw) * 3.4, 1.0, 0.5, ayaw + Math.PI / 2, 1.2),
            this.solid.add(key); // (solid) + its woodpile ((climb) 1.2 m)
      }
    } else if (r < 0.04) {
      if (this.ok(ax, az, 1.6) && this.clearOfTrunks(ax, az, 1.4)) {
        this.put(out, K.Tower, ax, az, ayaw, 1, 1, 1, 0, -0.1);
        if (!this.solid.has(key)) this.q.addBox(ax, az, 0.9, 0.9, ayaw), this.solid.add(key);
      }
    } else if (r < 0.085) {
      // a reindeer fence line across the cell
      const fenceNew = !this.solid.has(key); // (solid) the wire fence blocks (boxes added once per cell); walk round its end
      this.solid.add(key);
      let x = ax,
        z = az;
      const fx = Math.cos(ayaw),
        fz = -Math.sin(ayaw);
      let px = NaN,
        pz = NaN;
      for (let n = 0; n < 16; n++) {
        x += fx * 3.2 + (hash(cx, cz, 300 + n) - 0.5) * 0.4;
        z += fz * 3.2;
        if (!this.ok(x, z, 0.2)) {
          px = NaN;
          continue;
        }
        this.put(out, K.Post, x, z, 0, 1, 0.9 + hash(cx, cz, 400 + n) * 0.2, 1, 0, -0.1);
        if (Number.isFinite(px)) {
          const l = Math.hypot(x - px, z - pz);
          const y0 = this.hf.heightAt(px, pz),
            y1 = this.hf.heightAt(x, z);
          P.set((x + px) / 2, (y0 + y1) / 2 - 0.1, (z + pz) / 2);
          Q.setFromEuler(E.set(0, Math.atan2(-(z - pz), x - px), Math.atan2(y1 - y0, l), "YXZ"));
          S.set(l, 1, 1);
          M.compose(P, Q, S);
          for (let i = 0; i < 16; i++) out[K.Rail].push(M.elements[i]);
          if (fenceNew) this.q.addBox((x + px) / 2, (z + pz) / 2, l / 2, 0.06, Math.atan2(-(z - pz), x - px), 1.1); // (solid) (climb) vaultable
        }
        px = x;
        pz = z;
      }
    } else if (r < 0.12) {
      if (this.ok(ax, az, 1.2) && this.clearOfTrunks(ax, az, 1.1)) {
        this.put(out, K.Woodpile, ax, az, ayaw, 1, 1, 1, 0, -0.05);
        if (!this.solid.has(key)) this.q.addBox(ax, az, 1.0, 0.5, ayaw, 1.2), this.solid.add(key); // (solid) a stacked woodpile ((climb) 1.2 m)
      }
    }
    return this.pack(out);
  }
  private flat(x: number, z: number, r: number): boolean {
    const y = this.hf.heightAt(x, z);
    return (
      Math.abs(this.hf.heightAt(x + r, z) - y) < 1 &&
      Math.abs(this.hf.heightAt(x - r, z) - y) < 1 &&
      Math.abs(this.hf.heightAt(x, z + r) - y) < 1 &&
      Math.abs(this.hf.heightAt(x, z - r) - y) < 1
    );
  }
  private pack(out: number[][]): CellItems {
    const items: CellItems = [];
    for (let k = 0; k < K.N; k++) items.push(new Float32Array(out[k]));
    return items;
  }

  /** Rebuild the instance buffers when the camera crosses into a new cell. */
  update(camera: THREE.Camera): void {
    if (!FOREST_DRESSING) return;
    const cx = Math.floor(camera.position.x / CELL),
      cz = Math.floor(camera.position.z / CELL);
    const fcx = Math.floor(camera.position.x / FAR_CELL),
      fcz = Math.floor(camera.position.z / FAR_CELL);
    if (cx === this.ccx && cz === this.ccz && fcx === this.fcx && fcz === this.fcz) return;
    this.ccx = cx;
    this.ccz = cz;
    this.fcx = fcx;
    this.fcz = fcz;
    const px = camera.position.x,
      pz = camera.position.z;
    const n = new Int32Array(K.N);
    const write = (k: number, a: Float32Array) => {
      const m = this.meshes[k];
      const room = Math.min(a.length / 16, CAP[k] - n[k]);
      if (room <= 0) return;
      (m.instanceMatrix.array as Float32Array).set(room * 16 === a.length ? a : a.subarray(0, room * 16), n[k] * 16);
      n[k] += room;
    };
    const R = Math.ceil(NEAR_R / CELL);
    for (let dz = -R; dz <= R; dz++)
      for (let dx = -R; dx <= R; dx++) {
        const x = cx + dx,
          z = cz + dz;
        const ccx = x * CELL + CELL / 2,
          ccz = z * CELL + CELL / 2;
        if (Math.hypot(ccx - px, ccz - pz) > NEAR_R) continue;
        const key = (x + 32768) * 65536 + (z + 32768);
        let it = this.near.get(key);
        if (!it) this.near.set(key, (it = this.buildNear(x, z)));
        for (let k = 0; k < K.N; k++) if (it[k].length) write(k, it[k]);
      }
    const FR = Math.ceil(FAR_R / FAR_CELL);
    for (let dz = -FR; dz <= FR; dz++)
      for (let dx = -FR; dx <= FR; dx++) {
        const x = fcx + dx,
          z = fcz + dz;
        const ccx = x * FAR_CELL + FAR_CELL / 2,
          ccz = z * FAR_CELL + FAR_CELL / 2;
        const d = Math.hypot(ccx - px, ccz - pz);
        if (d > FAR_R + FAR_CELL * 0.7) continue;
        const key = (x + 32768) * 65536 + (z + 32768);
        let it = this.far.get(key);
        if (!it) this.far.set(key, (it = this.buildFar(x, z, key)));
        for (let k = 0; k < K.N; k++) {
          if (!it[k].length) continue;
          if ((k === K.Print || k === K.Groove) && d > PRINT_R + FAR_CELL * 0.7) continue;
          write(k, it[k]);
        }
      }
    // signs
    const sg = this.signs;
    for (let i = 0; i < sg.length; i += 3) {
      if (Math.hypot(sg[i] - px, sg[i + 1] - pz) > FAR_R || n[K.Sign] >= CAP[K.Sign]) continue;
      P.set(sg[i], this.hf.heightAt(sg[i], sg[i + 1]) - 0.1, sg[i + 1]);
      Q.setFromEuler(E.set(0, sg[i + 2], 0));
      M.compose(P, Q, S.set(1, 1, 1));
      M.toArray(this.meshes[K.Sign].instanceMatrix.array as Float32Array, n[K.Sign] * 16);
      n[K.Sign]++;
    }
    for (let k = 0; k < K.N; k++) {
      const m = this.meshes[k];
      m.count = n[k];
      m.visible = n[k] > 0;
      m.instanceMatrix.needsUpdate = true;
    }
    const names = ["shrub", "sapling", "mound", "log", "dwarfBirch", "print", "groove", "hut", "tower", "post", "rail", "woodpile", "sign"];
    for (let k = 0; k < K.N; k++) this.counts[names[k]] = n[k];
    // forget cells far away
    if (this.near.size > 900) for (const k of this.near.keys()) if (this.near.size > 500) this.near.delete(k);
    if (this.far.size > 400) for (const k of this.far.keys()) if (this.far.size > 200) this.far.delete(k);
  }
}
