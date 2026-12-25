import * as THREE from "three";
import { box, C, cyl, deform, Proto, sphere, type Part } from "../world/mesh";
import { applyFlagCloth, flagDepthMaterial, hookFlagMesh } from "../render/flagCloth";
import { BeastBatch } from "../npc/beast/batch";
import { RED_NOSED_COATS } from "../npc/beast/coats";
import { deerPose } from "../npc/beast/deer";
import { DeerTracks } from "../npc/deerTracks";
import { newBeastPose } from "../npc/beast/pose";
import { bendyPoles, type InstancePart } from "../world/bendyPoles";
import { setThinSolids } from "../world/thinSolids";
import { artMaterial } from "../art/hooks";
import { bannerGeo, bannerHalf, bannerTexture, type BannerUse } from "./banner";

export function protoGeo(parts: Part[]): THREE.BufferGeometry {
  const p = new Proto(parts);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(p.pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(p.nor, 3));
  g.setAttribute("color", new THREE.BufferAttribute(p.col, 3));
  g.setIndex(new THREE.BufferAttribute(p.idx, 1));
  g.computeBoundingSphere();
  return g;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

export class InstBatch {
  readonly mesh: THREE.InstancedMesh;
  n = 0;
  gate: ((b: { mesh: { name: string } }, x: number, y: number, z: number) => boolean) | null = null;
  ok = false;
  solid: number[] | null = null;
  private sol: number[] = [];
  private solPub: number[] = [];
  solidH: number[] | null = null;
  private solH: number[] = [];
  private solHPub: number[] = [];
  constructor(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    readonly cap: number,
    name: string,
  ) {
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.name = name;
  }
  begin(): void {
    this.n = 0;
    this.sol.length = 0;
    this.solH.length = 0;
  }
  add(x: number, y: number, z: number, yaw = 0, sx = 1, sy = sx, sz = sx, pitch = 0, roll = 0): void {
    this.ok = false;
    if (this.n >= this.cap || (this.gate && !this.gate(this, x, y, z))) return;
    this.ok = true;
    _q.setFromEuler(_e.set(pitch, yaw, roll, "YXZ"));
    this.mesh.setMatrixAt(this.n++, _m.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz)));
    const f = this.solid;
    if (f && !pitch && !roll) {
      const c = Math.cos(yaw),
        si = Math.sin(yaw);
      for (let i = 0; i + 3 < f.length; i += 4) {
        const lx = f[i] * sx,
          lz = f[i + 1] * sz;
        this.sol.push(x + lx * c + lz * si, z - lx * si + lz * c, f[i + 2] * (f[i + 3] > 0 ? sx : Math.max(sx, sz)), f[i + 3] * sz, yaw);
        if (this.solidH) this.solH.push(y, (this.solidH[i >> 2] ?? 0) * sy);
      }
    }
  }
  end(): void {
    if (this.solid) {
      const t = this.solPub;
      this.solPub = this.sol;
      this.sol = t;
      const th = this.solHPub;
      this.solHPub = this.solH;
      this.solH = th;
      setThinSolids(this.mesh.name, this.solPub, this.solidH ? this.solHPub : undefined);
    }
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) this.mesh.instanceMatrix.needsUpdate = true;
  }
}

const lambert = () => artMaterial("things", new THREE.MeshLambertMaterial({ vertexColors: true }));
const snowMat = () => new THREE.MeshLambertMaterial({ vertexColors: true, emissive: new THREE.Color("#2a3550") });

const FLAG_ON_M = 1;

const UP = new THREE.Vector3(0, 1, 0);
function fullTaper(a: [number, number, number], b: [number, number, number], ra: number, rb: number, seg = 6): THREE.BufferGeometry {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = d.length();
  const g = new THREE.CylinderGeometry(rb, ra, len, seg, 1).translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()));
  return g.translate(a[0], a[1], a[2]);
}
function fullBlob(r: number, sx: number, sy: number, sz: number, x: number, y: number, z: number, seg = 8): THREE.BufferGeometry {
  return deform(sphere(r, seg, Math.max(5, seg - 2)), (v) => v.set(v.x * sx, v.y * sy, v.z * sz)).translate(x, y, z);
}

export function sleigh(): THREE.BufferGeometry {
  const red = C("#b3121b"),
    deep = C("#8c0d15"),
    gold = C("#d9a441"),
    wood = C("#5b3a22"),
    sack = C("#7a5a3a");
  const parts: Part[] = [
    { geo: box(1.16, 0.4, 2.0).translate(0, 0.56, 0), color: red },
    { geo: box(1.2, 0.06, 2.02).translate(0, 0.35, 0), color: deep },
    { geo: box(1.16, 0.06, 0.6).translate(0, 0.35, 1.3), color: deep },
    { geo: box(1.2, 0.8, 0.2).translate(0, 0.98, 0.95), color: red },
    { geo: box(1.0, 0.15, 0.7).translate(0, 0.85, 0.3), color: C("#2a2a6a") },
    { geo: box(0.04, 0.04, 1.6).translate(0, 0.7, -1.7), color: wood },
    { geo: box(1.26, 0.07, 0.22).translate(0, 1.4, 0.95), color: gold },
    { geo: box(0.07, 0.07, 2.02).translate(-0.6, 0.78, 0), color: gold },
    { geo: box(0.07, 0.07, 2.02).translate(0.6, 0.78, 0), color: gold },
    { geo: fullBlob(0.27, 1, 1.15, 1, 0.05, 0.72, 1.28, 9), color: sack },
    { geo: box(0.28, 0.24, 0.28).translate(-0.4, 0.5, 1.3), color: C("#2e7d4f") },
    { geo: box(0.22, 0.2, 0.22).translate(0.42, 0.48, 1.28), color: C("#c9a227") },
    { geo: sphere(0.07, 6, 4, -0.52, 1.08, -0.98), color: C("#ffe9a8") },
    { geo: box(0.1, 0.05, 0.1).translate(-0.52, 1.0, -0.98), color: wood },
  ];
  const runner: [number, number][] = [
    [1.5, 0.14],
    [1.15, 0.1],
    [0.55, 0.1],
    [-0.1, 0.1],
    [-0.75, 0.1],
    [-1.15, 0.14],
    [-1.4, 0.3],
    [-1.42, 0.52],
  ];
  for (const sx of [-1, 1]) {
    for (let i = 0; i < runner.length - 1; i++)
      parts.push({ geo: fullTaper([sx * 0.55, runner[i][1], runner[i][0]], [sx * 0.55, runner[i + 1][1], runner[i + 1][0]], 0.045, 0.04, 5), color: gold });
    parts.push({ geo: sphere(0.065, 6, 5, sx * 0.55, 0.55, -1.42), color: gold });
    for (const z of [-0.65, 0.15, 0.85]) parts.push({ geo: box(0.06, 0.34, 0.06).translate(sx * 0.55, 0.3, z), color: wood });
    parts.push({ geo: fullTaper([sx * 0.5, 0.74, -0.95], [sx * 0.52, 1.0, -1.05], 0.05, 0.04, 5), color: red });
    parts.push({ geo: fullTaper([sx * 0.52, 1.0, -1.05], [sx * 0.3, 1.04, -1.12], 0.04, 0.035, 5), color: gold });
  }
  return protoGeo(parts);
}
function bus(): THREE.BufferGeometry {
  const lit = C("#ffe2a8"),
    frame = C("#16181c"),
    step = C("#3a3d44");
  const x = 2.55 / 2;
  return protoGeo([
    { geo: box(0.03, 2.25, 0.86).translate(x + 0.022, 1.78, -5.15), color: lit },
    { geo: box(0.26, 2.3, 0.04).translate(x + 0.14, 1.8, -5.62), color: frame },
    { geo: box(0.26, 2.3, 0.04).translate(x + 0.14, 1.8, -4.68), color: frame },
    { geo: box(0.3, 0.06, 0.86).translate(x + 0.15, 0.42, -5.15), color: step },
  ]);
}
function pole(): THREE.BufferGeometry {
  return protoGeo([{ geo: cyl(0.03, 0.03, 1.8, 5).translate(0, 0.9, 0), color: C("#ffffff") }]);
}
function gateFlag(): THREE.BufferGeometry {
  return protoGeo([{ geo: new THREE.BoxGeometry(0.9, 0.6, 0.02, 8, 4, 1).translate(0, 1.4, 0), color: C("#ffffff") }]);
}
function suitcase(): THREE.BufferGeometry {
  return protoGeo([
    { geo: box(0.4, 0.55, 0.22).translate(0, 0.32, 0), color: C("#ffffff") },
    { geo: box(0.04, 0.3, 0.04).translate(0, 0.72, 0), color: C("#222222") },
    { geo: box(0.36, 0.05, 0.05).translate(0, 0.03, 0), color: C("#222222") },
  ]);
}
function hut(): THREE.BufferGeometry {
  const wood = C("#7a4b2a"),
    roof = C("#3a2a20"),
    sign = C("#ffd21a");
  return protoGeo([
    { geo: box(3, 2.4, 2.4).translate(0, 1.2, 0), color: wood },
    { geo: box(3.4, 0.25, 2.9).translate(0, 2.5, 0), color: roof },
    { geo: box(2.4, 0.7, 0.06).translate(0, 2.0, -1.23), color: sign },
    { geo: box(1.8, 0.9, 0.06).translate(0, 1.3, -1.22), color: C("#1a2233") },
    { geo: box(3.1, 0.12, 0.5).translate(0, 0.95, -1.4), color: wood },
  ]);
}
function snowBlock(): THREE.BufferGeometry {
  return protoGeo([{ geo: box(1, 1, 1).translate(0, 0.5, 0), color: C("#f4f8ff") }]);
}
function sculptureGeos(): THREE.BufferGeometry[] {
  const w = C("#f4f8ff"),
    ice = C("#bfe4ff"),
    dk = C("#202a38");
  return [
    protoGeo([
      { geo: sphere(1.6, 12, 9).translate(0, 1.4, 0), color: w },
      { geo: sphere(1.15, 12, 9).translate(0, 3.4, 0), color: w },
      { geo: sphere(0.8, 10, 8).translate(0, 4.9, 0), color: w },
      { geo: box(1.2, 0.25, 0.12).translate(0, 5.05, -0.72), color: dk },
      {
        geo: cyl(0.02, 0.14, 0.7, 6)
          .rotateX(-Math.PI / 2)
          .translate(0, 4.8, -1.1),
        color: C("#ff7a1a"),
      },
    ]),
    protoGeo([
      { geo: deform(sphere(1, 10, 8), (v) => v.set(v.x * 0.9, v.y * 0.7, v.z * 1.8)).translate(0, 1.3, 0), color: w },
      { geo: cyl(0.25, 0.3, 1.4, 6).rotateX(-0.9).translate(0, 2.0, -1.4), color: w },
      { geo: sphere(0.45, 8, 6).translate(0, 2.6, -1.9), color: w },
      { geo: cyl(0.15, 0.15, 1.6, 6).rotateZ(0.4).translate(0.5, 0.6, 1.2), color: w },
      { geo: cyl(0.15, 0.15, 1.6, 6).rotateZ(-0.4).translate(-0.5, 0.6, 1.2), color: w },
      { geo: cyl(0.06, 0.08, 1.2, 5).rotateZ(0.6).translate(0.45, 3.3, -1.9), color: ice },
      { geo: cyl(0.06, 0.08, 1.2, 5).rotateZ(-0.6).translate(-0.45, 3.3, -1.9), color: ice },
      { geo: box(2.6, 0.15, 3.2).translate(0, 0.08, 0), color: C("#7a3aa0") },
    ]),
    protoGeo([
      { geo: box(2.2, 2.4, 2.2).translate(0, 1.2, 0), color: w },
      { geo: cyl(0.35, 0.35, 1.6, 8).translate(0, 3.2, 0), color: w },
      { geo: box(1.0, 0.7, 0.1).translate(0, 0.8, -1.12), color: ice },
      { geo: sphere(0.9, 8, 6).translate(0, 2.4, 0), color: C("#d0d8e8") },
    ]),
    protoGeo([
      { geo: box(1.6, 3.5, 1.8).translate(0, 1.75, 0.3), color: w },
      { geo: box(1.6, 1.2, 2.8).translate(0, 0.6, -0.6), color: w },
      { geo: box(1.7, 0.25, 1.9).translate(0, 2.6, 0.3), color: ice },
      { geo: box(1.7, 0.25, 1.9).translate(0, 1.6, 0.3), color: ice },
      { geo: box(1.62, 0.25, 3.0).translate(0, 0.12, -0.6), color: C("#c8d0e0") },
    ]),
  ];
}
function foamBlob(): THREE.BufferGeometry {
  return protoGeo([{ geo: new THREE.IcosahedronGeometry(1, 1), color: C("#ffffff") }]);
}
function stall(): THREE.BufferGeometry {
  const wood = C("#6b4528"),
    cloth = C("#1f6fd1");
  return protoGeo([
    { geo: box(2.6, 1.0, 0.9).translate(0, 0.5, 0), color: wood },
    { geo: box(0.08, 2.3, 0.08).translate(-1.25, 1.15, 0.4), color: wood },
    { geo: box(0.08, 2.3, 0.08).translate(1.25, 1.15, 0.4), color: wood },
    { geo: box(2.9, 0.12, 1.3).rotateX(0.2).translate(0, 2.3, 0.2), color: cloth },
    { geo: box(2.2, 0.45, 0.05).translate(0, 1.85, -0.25), color: C("#ffd21a") },
  ]);
}
function steamStack(): THREE.BufferGeometry {
  return protoGeo([{ geo: cyl(0.6, 0.8, 0.9, 8).translate(0, 0.45, 0), color: C("#3a3a40") }]);
}

function kicker(len = 7, H = 1.9, W = 4.6): THREE.BufferGeometry {
  const N = 8;
  const prof: [number, number][] = [];
  for (let i = 0; i <= N; i++) {
    const z = len * (1 - i / N);
    prof.push([z, H * Math.pow(i / N, 1.6)]);
  }
  const P: number[] = [];
  const tri = (a: number[], b: number[], c: number[]) => P.push(...a, ...b, ...c);
  const hw = W / 2,
    base = -0.6;
  for (let i = 0; i < N; i++) {
    const [z0, y0] = prof[i],
      [z1, y1] = prof[i + 1];
    tri([-hw, y0, z0], [hw, y0, z0], [hw, y1, z1]);
    tri([-hw, y0, z0], [hw, y1, z1], [-hw, y1, z1]);
    tri([-hw, base, z0], [-hw, y0, z0], [-hw, y1, z1]);
    tri([-hw, base, z0], [-hw, y1, z1], [-hw, base, z1]);
    tri([hw, base, z0], [hw, y1, z1], [hw, y0, z0]);
    tri([hw, base, z0], [hw, base, z1], [hw, y1, z1]);
  }
  tri([-hw, base, 0], [-hw, H, 0], [hw, H, 0]);
  tri([-hw, base, 0], [hw, H, 0], [hw, base, 0]);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.computeVertexNormals();
  const lip = box(W + 0.05, 0.08, 0.12).translate(0, H + 0.02, 0.04);
  const markL = box(0.12, 0.6, 0.12).translate(-hw - 0.2, H - 0.1, 0.1);
  const markR = box(0.12, 0.6, 0.12).translate(hw + 0.2, H - 0.1, 0.1);
  return protoGeo([
    { geo: g, color: C("#f4f8ff") },
    { geo: lip, color: C("#1f6fd1") },
    { geo: markL, color: C("#ff8a1a") },
    { geo: markR, color: C("#ff8a1a") },
  ]);
}

const MAX_DEER = 20;
export const DEER_SIZE = 1.12;
const BIG_ANTLERS = 0b0011;
const COW_ANTLERS = 0b1100;
const POSE = newBeastPose();
const MOOD = { phase: 0, v: 0, time: 0, seed: 0, graze: 0 };

export class EventProps {
  readonly group = new THREE.Group();
  private readonly deer = new BeastBatch("reindeer", MAX_DEER, "ev-deer");
  private readonly tracks = new DeerTracks(MAX_DEER);
  private time = 0;
  private readonly deerKey = { mesh: { name: "ev-deer" } };
  private gate: InstBatch["gate"] = null;
  private readonly viewer = new THREE.Vector3();
  readonly sleighs: InstBatch;
  readonly bus: InstBatch;
  readonly poles: InstBatch;
  readonly flags: InstBatch;
  readonly cases: InstBatch;
  readonly huts: InstBatch;
  readonly banners: Record<BannerUse, InstBatch>;
  readonly blocks: InstBatch;
  readonly sculpt: InstBatch[];
  readonly foam: InstBatch;
  readonly stalls: InstBatch;
  readonly stoves: InstBatch;
  readonly kickers: InstBatch;
  private all: InstBatch[];

  constructor() {
    this.group.name = "event-props";
    const lam = lambert();
    const fixed = new THREE.MeshLambertMaterial({ vertexColors: true });
    const flagMat = new THREE.MeshLambertMaterial({ vertexColors: false, side: THREE.DoubleSide });
    const caseMat = artMaterial("things", new THREE.MeshLambertMaterial({ vertexColors: true }));
    const snow = snowMat();
    this.sleighs = new InstBatch(sleigh(), lam, 16, "ev-sleigh");
    this.bus = new InstBatch(bus(), lam, 2, "ev-bus");
    this.poles = new InstBatch(pole(), fixed, 80, "ev-poles");
    const gateCloth = { hw: 0.45, y0: 1.7, h: 0.6 };
    applyFlagCloth(flagMat, "gate", gateCloth);
    this.flags = new InstBatch(gateFlag(), flagMat, 40, "ev-flags");
    hookFlagMesh(this.flags.mesh, flagDepthMaterial("gate", gateCloth));
    this.cases = new InstBatch(suitcase(), caseMat, 40, "ev-cases");
    this.huts = new InstBatch(hut(), fixed, 4, "ev-huts");
    const bannerMat = new THREE.MeshLambertMaterial({ vertexColors: true, map: bannerTexture() });
    const hang = (use: BannerUse) => new InstBatch(bannerGeo(use), bannerMat, 2, `ev-banner-${use}`);
    this.banners = { race: hang("race"), slalom: hang("slalom"), foam: hang("foam"), air: hang("air"), derby: hang("derby") };
    this.blocks = new InstBatch(snowBlock(), snow, 24, "ev-blocks");
    this.sculpt = sculptureGeos().map((g, i) => new InstBatch(g, snow, 1, "ev-sculpture-" + i));
    const foamMat = artMaterial("foam", new THREE.MeshLambertMaterial({ vertexColors: true, emissive: new THREE.Color("#556070") }));
    this.foam = new InstBatch(foamBlob(), foamMat, 160, "ev-foam");
    this.stalls = new InstBatch(stall(), fixed, 4, "ev-stalls");
    this.stoves = new InstBatch(steamStack(), fixed, 2, "ev-stoves");
    this.kickers = new InstBatch(kicker(), snow, 1, "ev-kicker");
    this.stalls.solid = [0, 0, 1.3, 0.45, -1.25, 0.4, 0.06, 0, 1.25, 0.4, 0.06, 0];
    this.huts.solid = [0, 0, 1.5, 1.2, 0, -1.4, 1.55, 0.25];
    for (const use of Object.keys(this.banners) as BannerUse[]) {
      const half = bannerHalf(use);
      this.banners[use].solid = [-half, 0, 0.07, 0, half, 0, 0.07, 0];
    }
    this.blocks.solid = [0, 0, 0.5, 0.5];
    this.stalls.solidH = [1.0, 0, 0];
    this.huts.solidH = [2.6, 1.0];
    this.blocks.solidH = [1.0];
    this.stoves.solid = [0, 0, 0.8, 0];
    const sculptSolid = [
      [0, 0, 1.5, 0],
      [0, 0, 0.9, 1.7],
      [0, 0, 1.1, 1.1],
      [0, -0.15, 0.8, 1.45],
    ];
    this.sculpt.forEach((b, i) => (b.solid = sculptSolid[i] ?? null));
    this.all = [
      this.sleighs,
      this.bus,
      this.poles,
      this.flags,
      this.cases,
      this.huts,
      ...Object.values(this.banners),
      this.blocks,
      ...this.sculpt,
      this.foam,
      this.stalls,
      this.stoves,
      this.kickers,
    ];
    for (const b of [this.flags, this.cases]) b.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(b.cap * 3), 3);
    for (const b of this.all) this.group.add(b.mesh);
    this.group.add(this.deer.group);
  }

  setViewer(p: THREE.Vector3): void {
    this.viewer.copy(p);
  }
  begin(dt: number): void {
    this.time += dt;
    this.tracks.begin(dt);
    for (const b of this.all) b.begin();
    this.deer.begin();
  }
  /** The flag between or on the poles of a gate: there is one for every two poles. */
  private readonly flagOf = (pole: number): InstancePart | null => {
    const index = pole >> 1;
    if (index >= this.flags.mesh.count) return null;
    const p = this.poles.mesh.instanceMatrix.array,
      f = this.flags.mesh.instanceMatrix.array;
    const far = Math.hypot(p[pole * 16 + 12] - f[index * 16 + 12], p[pole * 16 + 14] - f[index * 16 + 14]);
    return far < FLAG_ON_M ? { mesh: this.flags.mesh, index, range: null } : null;
  };
  setGate(g: InstBatch["gate"]): void {
    this.gate = g;
    for (const b of this.all) b.gate = g;
  }
  end(): void {
    for (const b of this.all) b.end();
    this.deer.end();
    bendyPoles.follow(this.poles.mesh, this.flagOf);
  }
  tint(b: InstBatch, c: THREE.Color): void {
    const idx = b.n - 1;
    if (idx >= 0 && b.ok) {
      b.mesh.setColorAt(idx, c);
      b.mesh.instanceColor!.needsUpdate = true;
    }
  }

  /** It walks, trots or gallops by how far it has moved since the last frame. */
  reindeer(x: number, y: number, z: number, yaw: number, who = 0, graze = 0): boolean {
    if (this.gate && !this.gate(this.deerKey, x, y, z)) return false;
    _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(0, yaw, 0, "YXZ")), _s.setScalar(DEER_SIZE));
    const track = this.tracks.at(x, z, DEER_SIZE, who * 0.27);
    MOOD.phase = track.phase;
    MOOD.v = track.v;
    MOOD.time = this.time;
    MOOD.seed = who;
    MOOD.graze = graze;
    const level = BeastBatch.level(Math.hypot(x - this.viewer.x, y - this.viewer.y, z - this.viewer.z));
    this.deer.add(_m, deerPose(POSE, MOOD), RED_NOSED_COATS[who % RED_NOSED_COATS.length], who % 3 === 2 ? COW_ANTLERS : BIG_ANTLERS, level);
    return true;
  }
}
