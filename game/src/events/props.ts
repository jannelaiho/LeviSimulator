/**
 * Cheap procedural props for happenings: one vertex-coloured InstancedMesh per prop type, filled each
 * frame only for events near the camera (count = 0 / invisible otherwise).
 */
import * as THREE from "three";
import { box, C, cyl, deform, Proto, sphere, type Part } from "../world/mesh";
import { applyFlagCloth, flagDepthMaterial, hookFlagMesh } from "../render/flagCloth";
import { setThinSolids } from "../world/thinSolids"; // (solid2)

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
  /** optional filter (ended-happening wind-down: drops instances once they're out of view) */
  gate: ((b: InstBatch, x: number, y: number, z: number) => boolean) | null = null;
  /** the last add() went in (tint() only colours added instances) */
  ok = false;
  /** (solid2) footprint in the instance frame, flat [lx, lz, hw, hd, …] (hd 0 = circle of radius hw): solid while drawn */
  solid: number[] | null = null;
  private sol: number[] = [];
  private solPub: number[] = [];
  /** (climb) optional top height per footprint (scaled by sy; 0 = solid, not climbable): stand on / vault it */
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
    this.sol.length = 0; // (solid2)
    this.solH.length = 0; // (climb)
  }
  add(x: number, y: number, z: number, yaw = 0, sx = 1, sy = sx, sz = sx, pitch = 0, roll = 0): void {
    this.ok = false;
    if (this.n >= this.cap || (this.gate && !this.gate(this, x, y, z))) return;
    this.ok = true;
    _q.setFromEuler(_e.set(pitch, yaw, roll, "YXZ"));
    this.mesh.setMatrixAt(this.n++, _m.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz)));
    const f = this.solid; // (solid2) world footprint of this instance
    if (f && !pitch && !roll) {
      const c = Math.cos(yaw),
        si = Math.sin(yaw);
      for (let i = 0; i + 3 < f.length; i += 4) {
        const lx = f[i] * sx,
          lz = f[i + 1] * sz;
        this.sol.push(x + lx * c + lz * si, z - lx * si + lz * c, f[i + 2] * (f[i + 3] > 0 ? sx : Math.max(sx, sz)), f[i + 3] * sz, yaw);
        if (this.solidH) this.solH.push(y, (this.solidH[i >> 2] ?? 0) * sy); // (climb)
      }
    }
  }
  end(): void {
    if (this.solid) {
      // (solid2) publish this frame's footprints (double-buffered: the sim may read them between frames)
      const t = this.solPub;
      this.solPub = this.sol;
      this.sol = t;
      const th = this.solHPub; // (climb)
      this.solHPub = this.solH;
      this.solH = th;
      setThinSolids(this.mesh.name, this.solPub, this.solidH ? this.solHPub : undefined); // (climb) heights
    }
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) this.mesh.instanceMatrix.needsUpdate = true;
  }
}

const lambert = () => new THREE.MeshLambertMaterial({ vertexColors: true });
/** Snow-white material that still reads at night. */
const snowMat = () => new THREE.MeshLambertMaterial({ vertexColors: true, emissive: new THREE.Color("#2a3550") });

// ---------------------------------------------------------------- geometries
function reindeerBody(): THREE.BufferGeometry {
  const brown = C("#6b4a2e"),
    light = C("#d9cbb0"),
    dark = C("#3b2a1c"),
    antler = C("#c8b48a");
  const parts: Part[] = [
    { geo: deform(sphere(0.5, 10, 7), (v) => v.set(v.x * 0.75, v.y * 0.8, v.z * 1.6)).translate(0, 1.05, 0), color: brown },
    { geo: sphere(0.32, 8, 6).translate(0, 1.0, 0.55), color: light },
    { geo: cyl(0.16, 0.22, 0.7, 7).rotateX(-0.6).translate(0, 1.4, -0.75), color: brown },
    { geo: deform(sphere(0.22, 8, 6), (v) => v.set(v.x * 0.8, v.y * 0.8, v.z * 1.5)).translate(0, 1.72, -1.05), color: brown },
    { geo: sphere(0.07, 6, 4).translate(0, 1.68, -1.37), color: C("#c01818") },
    { geo: sphere(0.16, 6, 4).translate(0, 1.35, -0.85), color: light },
  ];
  for (const s of [-1, 1]) {
    parts.push({
      geo: cyl(0.035, 0.05, 0.6, 5)
        .rotateZ(s * 0.5)
        .translate(s * 0.15, 2.05, -0.95),
      color: antler,
    });
    parts.push({
      geo: cyl(0.03, 0.035, 0.35, 5)
        .rotateZ(-s * 0.4)
        .rotateX(0.6)
        .translate(s * 0.32, 2.3, -1.05),
      color: antler,
    });
    parts.push({
      geo: cyl(0.03, 0.03, 0.3, 5)
        .rotateX(-0.7)
        .translate(s * 0.22, 2.25, -0.85),
      color: antler,
    });
    parts.push({ geo: box(0.08, 0.05, 0.16).translate(s * 0.15, 1.85, -0.95), color: dark });
  }
  return protoGeo(parts);
}
/** One leg, pivot at the hip (y = 0 at hip, hangs down 0.95). */
function reindeerLeg(): THREE.BufferGeometry {
  return protoGeo([
    { geo: cyl(0.06, 0.08, 0.8, 5).translate(0, -0.4, 0), color: C("#5a3d26") },
    { geo: cyl(0.08, 0.07, 0.15, 5).translate(0, -0.85, 0), color: C("#e8e0d0") },
  ]);
}
function sleigh(): THREE.BufferGeometry {
  const red = C("#b3121b"),
    gold = C("#d9a441"),
    wood = C("#5b3a22");
  return protoGeo([
    { geo: box(1.2, 0.5, 2.0).translate(0, 0.55, 0), color: red },
    { geo: box(1.2, 0.7, 0.2).translate(0, 0.9, 0.95), color: red },
    { geo: box(1.22, 0.08, 2.02).translate(0, 0.82, 0), color: gold },
    { geo: box(1.0, 0.15, 0.7).translate(0, 0.85, 0.3), color: C("#2a2a6a") },
    { geo: box(0.08, 0.08, 2.6).translate(-0.55, 0.12, -0.1), color: gold },
    { geo: box(0.08, 0.08, 2.6).translate(0.55, 0.12, -0.1), color: gold },
    { geo: box(0.06, 0.35, 0.06).translate(-0.55, 0.3, 0.6), color: wood },
    { geo: box(0.06, 0.35, 0.06).translate(0.55, 0.3, 0.6), color: wood },
    { geo: box(0.06, 0.35, 0.06).translate(-0.55, 0.3, -0.6), color: wood },
    { geo: box(0.06, 0.35, 0.06).translate(0.55, 0.3, -0.6), color: wood },
    { geo: box(0.04, 0.04, 1.6).translate(0, 0.7, -1.7), color: wood },
  ]);
}
/**
 * (busfix) The tour coach's open front door (the coach itself is the traffic coach model now, src/events/bus.ts):
 * the lit doorway, the two leaves folded out, the step. In the coach's own frame (origin on the road under its
 * middle, forward = -z, the door on its right at z = -5.15), so it is added at the coach's pose.
 */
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
  // (flags) subdivided so the billow shader (render/flagCloth.ts, "gate") can bend it between the poles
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
function banner(): THREE.BufferGeometry {
  const pc = C("#333333");
  return protoGeo([
    { geo: cyl(0.06, 0.06, 4, 6).translate(-3, 2, 0), color: pc },
    { geo: cyl(0.06, 0.06, 4, 6).translate(3, 2, 0), color: pc },
    { geo: box(6, 0.9, 0.05).translate(0, 3.5, 0), color: C("#d11a2a") },
    { geo: box(5.6, 0.2, 0.06).translate(0, 3.5, 0), color: C("#ffffff") },
  ]);
}
function snowBlock(): THREE.BufferGeometry {
  return protoGeo([{ geo: box(1, 1, 1).translate(0, 0.5, 0), color: C("#f4f8ff") }]);
}
/** Four sculptures, built bottom-up (scaled in y by build progress). */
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

/** Big-air kicker: snow wedge, lip at z = 0, in-run ramp rising from z = +len; forward is -z. */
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
    // top (snow), facing up/back
    tri([-hw, y0, z0], [hw, y0, z0], [hw, y1, z1]);
    tri([-hw, y0, z0], [hw, y1, z1], [-hw, y1, z1]);
    // sides
    tri([-hw, base, z0], [-hw, y0, z0], [-hw, y1, z1]);
    tri([-hw, base, z0], [-hw, y1, z1], [-hw, base, z1]);
    tri([hw, base, z0], [hw, y1, z1], [hw, y0, z0]);
    tri([hw, base, z0], [hw, base, z1], [hw, y1, z1]);
  }
  // vertical front face under the lip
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

export class EventProps {
  readonly group = new THREE.Group();
  readonly deer: InstBatch;
  readonly legs: InstBatch;
  readonly sleighs: InstBatch;
  readonly bus: InstBatch;
  readonly poles: InstBatch;
  readonly flags: InstBatch;
  readonly cases: InstBatch;
  readonly huts: InstBatch;
  readonly banners: InstBatch;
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
    const flagMat = new THREE.MeshLambertMaterial({ vertexColors: false, side: THREE.DoubleSide });
    const caseMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const snow = snowMat();
    this.deer = new InstBatch(reindeerBody(), lam, 16, "ev-deer");
    this.legs = new InstBatch(reindeerLeg(), lam, 64, "ev-deer-legs");
    this.sleighs = new InstBatch(sleigh(), lam, 10, "ev-sleigh");
    this.bus = new InstBatch(bus(), lam, 2, "ev-bus");
    this.poles = new InstBatch(pole(), lam, 80, "ev-poles");
    const gateCloth = { hw: 0.45, y0: 1.7, h: 0.6 };
    applyFlagCloth(flagMat, "gate", gateCloth);
    this.flags = new InstBatch(gateFlag(), flagMat, 40, "ev-flags");
    hookFlagMesh(this.flags.mesh, flagDepthMaterial("gate", gateCloth));
    this.cases = new InstBatch(suitcase(), caseMat, 40, "ev-cases");
    this.huts = new InstBatch(hut(), lam, 4, "ev-huts");
    this.banners = new InstBatch(banner(), lam, 6, "ev-banners");
    this.blocks = new InstBatch(snowBlock(), snow, 24, "ev-blocks");
    this.sculpt = sculptureGeos().map((g, i) => new InstBatch(g, snow, 1, "ev-sculpture-" + i));
    this.foam = new InstBatch(foamBlob(), new THREE.MeshLambertMaterial({ vertexColors: true, emissive: new THREE.Color("#556070") }), 160, "ev-foam");
    this.stalls = new InstBatch(stall(), lam, 4, "ev-stalls");
    this.stoves = new InstBatch(steamStack(), lam, 2, "ev-stoves");
    this.kickers = new InstBatch(kicker(), snow, 1, "ev-kicker");
    // (solid2) solid while drawn for walkers, skiers, vehicles, NPC skiers / walkers and animals (World.collide via
    // src/world/thinSolids.ts setThinSolids); kickers, gates, sleighs and suitcases stay walk-through
    this.stalls.solid = [0, 0, 1.3, 0.45, -1.25, 0.4, 0.06, 0, 1.25, 0.4, 0.06, 0];
    this.huts.solid = [0, 0, 1.5, 1.2, 0, -1.4, 1.55, 0.25];
    this.banners.solid = [-3, 0, 0.07, 0, 3, 0, 0.07, 0];
    this.blocks.solid = [0, 0, 0.5, 0.5];
    this.stalls.solidH = [1.0, 0, 0]; // (climb) counter top; posts / banner poles / stoves stay solid walls (a slap)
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
      this.deer,
      this.legs,
      this.sleighs,
      this.bus,
      this.poles,
      this.flags,
      this.cases,
      this.huts,
      this.banners,
      this.blocks,
      ...this.sculpt,
      this.foam,
      this.stalls,
      this.stoves,
      this.kickers,
    ];
    // per-instance colours for gate flags & suitcases
    for (const b of [this.flags, this.cases]) b.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(b.cap * 3), 3);
    for (const b of this.all) this.group.add(b.mesh);
  }

  begin(): void {
    for (const b of this.all) b.begin();
  }
  /** Filter for every batch's add() (null = draw everything). */
  setGate(g: InstBatch["gate"]): void {
    for (const b of this.all) b.gate = g;
  }
  end(): void {
    for (const b of this.all) b.end();
  }
  /** Per-instance colour for the instance just added. */
  tint(b: InstBatch, c: THREE.Color): void {
    const idx = b.n - 1;
    if (idx >= 0 && b.ok) {
      b.mesh.setColorAt(idx, c);
      b.mesh.instanceColor!.needsUpdate = true;
    }
  }

  /** A reindeer at (x,y,z) facing yaw, galloping with phase (0 = standing). */
  reindeer(x: number, y: number, z: number, yaw: number, phase: number, run: number): void {
    const bob = run * Math.abs(Math.sin(phase)) * 0.12;
    this.deer.add(x, y + bob, z, yaw, 1, 1, 1, run * Math.sin(phase) * 0.05);
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw),
      rx = Math.cos(yaw),
      rz = -Math.sin(yaw);
    let k = 0;
    for (const along of [-0.55, 0.55])
      for (const side of [-0.22, 0.22]) {
        const lx = x + fx * along + rx * side,
          lz = z + fz * along + rz * side;
        const sw = run * Math.sin(phase + (k++ % 2 ? Math.PI : 0) + (along > 0 ? 0.5 : 0)) * 0.7;
        this.legs.add(lx, y + 0.95 + bob, lz, yaw, 1, 1, 1, sw);
      }
  }
}
