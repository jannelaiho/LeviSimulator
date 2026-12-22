import * as THREE from "three";
import type { RoofInfo } from "../world/roofs";
import { type Face, type LoadedRoof, partWidth } from "./faces";

const G = 9.81;
const GRIP = 0.12;
const DRAG = 0.16;
const ROW_DELAY_S = 0.13;
const LOOSE = 0.78;
const FADE_S = 0.35;
const UP = new THREE.Vector3(0, 1, 0);
const SLEEP = 0,
  SLIDE = 1,
  FALL = 2;

export interface Slab {
  roof: LoadedRoof | null;
  info: RoofInfo | undefined;
  face: Face | null;
  part: number;
  depth: number;
  mine: boolean;
  left: number;
  hitPlayer: boolean;
  /** What this slab has already landed on. */
  hit: unknown[];
}

const newSlab = (): Slab => ({ roof: null, info: undefined, face: null, part: -1, depth: 0, mine: false, left: 0, hitPlayer: false, hit: [] });

const pull = (slope: number, v: number): number => (G * (slope - GRIP)) / Math.hypot(1, slope) - DRAG * v * v;

/** Seconds until snow that lies `u` metres in from the eave goes over it. */
export function slideSeconds(u: number, slope: number): number {
  const dt = 0.02,
    level = 1 / Math.hypot(1, slope);
  let t = 0,
    v = 0;
  for (let left = u; left > 0 && t < 10; t += dt) {
    v += pull(slope, v) * dt;
    left -= v * level * dt;
  }
  return t;
}

function lumpGeometry(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1, 1, 1, 2, 1, 2);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const k = 1 + 0.2 * Math.sin(x * 9 + z * 5 + y * 2 + 1) * Math.cos(z * 7 + y * 3 + x);
    p.setXYZ(i, x * k, y * (y > 0 ? 1 - 0.25 * (x * x + z * z) : 1), z * k);
  }
  g.computeVertexNormals();
  return g;
}

export class Slabs {
  readonly mesh: THREE.InstancedMesh;
  private readonly slabs: Slab[];
  private readonly each: number;
  private readonly state: Uint8Array;
  private readonly u: Float32Array;
  private readonly s: Float32Array;
  private readonly v: Float32Array;
  private readonly wait: Float32Array;
  private readonly turn: Float32Array;
  private readonly spin: Float32Array;
  private readonly at: Float32Array;
  private readonly down: Float32Array;
  private readonly size: Float32Array;
  private readonly sag: Float32Array;
  private readonly skew: Float32Array;
  private readonly wide: Float32Array;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly tip = new THREE.Quaternion();
  private readonly yaw = new THREE.Quaternion();
  private readonly pos = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly along = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly out = new THREE.Vector3();
  private readonly bent = [0, 0, 0];
  private live = 0;

  constructor(
    material: THREE.Material,
    count: number,
    private readonly rows: number,
    private readonly cols: number,
    private readonly groundAt: (x: number, z: number, was: number) => number,
    private readonly landed: (slab: Slab, x: number, y: number, z: number) => void,
    private readonly over: (slab: Slab) => void,
  ) {
    this.each = rows * cols;
    const n = count * this.each;
    this.slabs = Array.from({ length: count }, newSlab);
    this.state = new Uint8Array(n);
    this.u = new Float32Array(n);
    this.s = new Float32Array(n);
    this.v = new Float32Array(n);
    this.wait = new Float32Array(n);
    this.turn = new Float32Array(n);
    this.spin = new Float32Array(n);
    this.at = new Float32Array(n * 3);
    this.down = new Float32Array(n);
    this.size = new Float32Array(n);
    this.sag = new Float32Array(n);
    this.skew = new Float32Array(n);
    this.wide = new Float32Array(n);
    this.mesh = new THREE.InstancedMesh(lumpGeometry(), material, n);
    this.mesh.name = "roof-slabs";
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.visible = false;
    this.m.makeScale(0, 0, 0);
    for (let i = 0; i < n; i++) this.mesh.setMatrixAt(i, this.m);
  }

  get busy(): boolean {
    return this.live > 0;
  }

  falling(roof: LoadedRoof, part = -1): boolean {
    for (const b of this.slabs) if (b.roof === roof && (part < 0 || b.part === part)) return true;
    return false;
  }

  release(roof: LoadedRoof, info: RoofInfo | undefined, face: Face, part: number, depth: number, mine: boolean): void {
    let k = this.slabs.findIndex((b) => !b.roof);
    if (k < 0) {
      k = this.slabs.reduce((best, b, i) => (b.left < this.slabs[best].left ? i : best), 0);
      this.finish(this.slabs[k]);
    }
    const b = this.slabs[k];
    Object.assign(b, { roof, info, face, part, depth, mine, left: this.each, hitPlayer: false });
    b.hit.length = 0;
    this.live++;
    const w = partWidth(face);
    for (let r = 0, i = k * this.each; r < this.rows; r++)
      for (let c = 0; c < this.cols; c++, i++) {
        this.state[i] = SLIDE;
        this.u[i] = ((r + 0.5 + (Math.random() - 0.5) * 0.35) / this.rows) * face.run;
        this.s[i] = (part - face.first + (c + 0.5 + (Math.random() - 0.5) * 0.25) / this.cols) * w;
        this.v[i] = 0;
        this.wait[i] = r * ROW_DELAY_S + Math.random() * 0.1;
        this.turn[i] = 0;
        this.spin[i] = 1 + Math.random() * 3.5;
        this.size[i] = 0.85 + Math.random() * 0.25;
        this.sag[i] = 0;
        this.skew[i] = (Math.random() - 0.5) * 0.5;
        this.wide[i] = 0.8 + Math.random() * 0.45;
      }
    this.mesh.visible = true;
  }

  update(dt: number): void {
    if (!this.live) return;
    for (let k = 0; k < this.slabs.length; k++) {
      const b = this.slabs[k];
      const f = b.face;
      if (!b.roof || !f) continue;
      const len = Math.hypot(1, f.slope);
      this.along.set(f.sx, 0, f.sz);
      this.up.set((f.nx * f.slope) / len, 1 / len, (f.nz * f.slope) / len);
      this.out.crossVectors(this.along, this.up);
      this.m.makeBasis(this.along, this.up, this.out);
      this.q.setFromRotationMatrix(this.m);
      const lean = this.out.x * f.nx + this.out.z * f.nz > 0 ? 1 : -1;
      for (let i = k * this.each, end = i + this.each; i < end; i++) if (this.state[i] !== SLEEP) this.move(b, f, i, dt, len, lean);
      if (b.left <= 0) this.finish(b);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (!this.live) this.mesh.visible = false;
  }

  private move(b: Slab, f: Face, i: number, dt: number, len: number, lean: number): void {
    const { at } = this;
    const j = i * 3;
    if (this.state[i] === SLIDE) {
      this.wait[i] -= dt;
      if (this.wait[i] <= 0) {
        this.v[i] = Math.max(0.3, this.v[i] + pull(f.slope, this.v[i]) * dt);
        this.u[i] -= (this.v[i] / len) * dt;
      }
      const u = this.u[i];
      at[j] = f.x + f.sx * this.s[i] - f.nx * u;
      at[j + 1] = f.eaveY + u * f.slope + b.depth * 0.5;
      at[j + 2] = f.z + f.sz * this.s[i] - f.nz * u;
      if (b.info?.bend) {
        this.bent[0] = at[j];
        this.bent[1] = at[j + 1];
        this.bent[2] = at[j + 2];
        b.info.bend(this.bent, 0);
        this.sag[i] = this.bent[1] - at[j + 1];
      }
      if (u <= 0) {
        this.state[i] = FALL;
        this.down[i] = (-this.v[i] * f.slope) / len;
        this.size[i] *= LOOSE;
      }
    } else {
      const was = at[j + 1];
      this.down[i] -= G * dt;
      at[j] += (f.nx * this.v[i] * dt) / len;
      at[j + 1] += this.down[i] * dt;
      at[j + 2] += (f.nz * this.v[i] * dt) / len;
      this.turn[i] += this.spin[i] * lean * dt;
      this.sag[i] *= Math.max(0, 1 - dt / FADE_S);
      const ground = this.groundAt(at[j], at[j + 2], was);
      if (at[j + 1] <= ground) {
        this.state[i] = SLEEP;
        b.left--;
        this.m.makeScale(0, 0, 0);
        this.mesh.setMatrixAt(i, this.m);
        this.landed(b, at[j], ground, at[j + 2]);
        return;
      }
    }
    this.tip.setFromAxisAngle(this.along, this.turn[i]).multiply(this.q).multiply(this.yaw.setFromAxisAngle(UP, this.skew[i]));
    const k = this.size[i];
    this.scale.set((partWidth(f) / this.cols) * k * this.wide[i], Math.max(0.12, b.depth) * k, ((f.run * len) / this.rows) * k * (2 - this.wide[i]));
    this.pos.set(at[j], at[j + 1] + this.sag[i], at[j + 2]);
    this.mesh.setMatrixAt(i, this.m.compose(this.pos, this.tip, this.scale));
  }

  private finish(b: Slab): void {
    if (!b.roof) return;
    const from = this.slabs.indexOf(b) * this.each;
    this.m.makeScale(0, 0, 0);
    for (let i = from; i < from + this.each; i++) {
      this.state[i] = SLEEP;
      this.mesh.setMatrixAt(i, this.m);
    }
    this.over(b);
    b.roof = b.face = null;
    this.live--;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}
