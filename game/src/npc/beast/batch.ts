import * as THREE from "three";
import { LOW_END } from "../../ui/device";
import type { Coat } from "./coats";
import { beastData, BONES, type BeastData, whenBeast } from "./data";
import type { BeastKind } from "./list";
import { beastDepth, beastMaterial, COAT_COLORS, TEXELS } from "./material";
import { solveBeast, type BeastPose } from "./pose";

const NEAR = 26;
const bones = Array.from({ length: BONES }, () => new THREE.Matrix4());
const M = new THREE.Matrix4();

/** Draws up to `capacity` animals of one species, one draw call per level of detail in use. */
export class BeastBatch {
  readonly group = new THREE.Group();
  /** Lit from within by this much of its own colour, for a dark film scene. */
  readonly glow = { value: 0 };
  private body: BeastData | null = null;
  private readonly stopWaiting: () => void;
  private readonly meshes: THREE.Mesh[] = [];
  private readonly rows: THREE.InstancedBufferAttribute[] = [];
  private readonly counts: number[] = [];
  private readonly array: Float32Array;
  private readonly texture: THREE.DataTexture;
  private readonly surface: THREE.MeshLambertMaterial;
  private readonly depth: THREE.MeshDepthMaterial;
  private n = 0;

  constructor(
    kind: BeastKind,
    private readonly capacity: number,
    name: string,
    /** Turns a pose into bones. A body that does not stand on four legs brings its own. */
    private readonly solve = solveBeast,
  ) {
    this.group.name = name;
    this.array = new Float32Array(TEXELS * capacity * 4);
    this.texture = new THREE.DataTexture(this.array, TEXELS, capacity, THREE.RGBAFormat, THREE.FloatType);
    const uniform = { value: this.texture };
    this.surface = beastMaterial(uniform, this.glow);
    this.depth = beastDepth(uniform);
    this.stopWaiting = whenBeast(kind, () => this.dress(beastData(kind), name));
  }

  private dress(body: BeastData, name: string): void {
    this.body = body;
    for (const level of body.levels) {
      const g = new THREE.InstancedBufferGeometry();
      g.index = level.index;
      for (const [k, a] of Object.entries(level.attributes)) g.setAttribute(k, a);
      const row = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity), 1);
      row.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute("aRow", row);
      g.instanceCount = 0;
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
      const m = new THREE.Mesh(g, this.surface);
      m.customDepthMaterial = this.depth;
      m.frustumCulled = false;
      m.userData.crowd = true;
      m.visible = false;
      m.name = `${name}-${this.meshes.length}`;
      this.rows.push(row);
      this.counts.push(0);
      this.meshes.push(m);
      this.group.add(m);
    }
  }

  begin(): void {
    this.n = 0;
    this.counts.fill(0);
  }

  static level(distance: number): number {
    return LOW_END || distance > NEAR ? 1 : 0;
  }

  /** `carry` is a point on the sculpted body that rides along with a bone: it comes back in world space. */
  add(world: THREE.Matrix4, pose: BeastPose, coat: Coat, wears = 0, level = 0, bone = 0, carry: THREE.Vector3 | null = null): void {
    if (!this.body || this.n >= this.capacity) return;
    this.solve(this.body, pose, bones);
    carry?.applyMatrix4(bones[bone]).applyMatrix4(world);
    const a = this.array;
    let o = this.n * TEXELS * 4;
    for (let b = 0; b < BONES; b++) {
      const e = M.multiplyMatrices(world, bones[b]).elements;
      for (let r = 0; r < 3; r++) {
        a[o++] = e[r];
        a[o++] = e[4 + r];
        a[o++] = e[8 + r];
        a[o++] = e[12 + r];
      }
    }
    for (let i = 0; i < COAT_COLORS; i++) {
      const c = coat[i];
      a[o++] = c.r;
      a[o++] = c.g;
      a[o++] = c.b;
      a[o++] = i ? 0 : wears;
    }
    const l = Math.min(level, this.meshes.length - 1);
    this.rows[l].array[this.counts[l]++] = this.n++;
  }

  end(): void {
    for (let i = 0; i < this.meshes.length; i++) {
      const m = this.meshes[i];
      const n = this.counts[i];
      (m.geometry as THREE.InstancedBufferGeometry).instanceCount = n;
      m.visible = n > 0;
      if (!n) continue;
      this.rows[i].clearUpdateRanges();
      this.rows[i].addUpdateRange(0, n);
      this.rows[i].needsUpdate = true;
    }
    if (this.n) this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.stopWaiting();
    for (const m of this.meshes) {
      // the shape's buffers are shared by every batch of the species: free only this batch's rows
      for (const k of Object.keys(m.geometry.attributes)) if (k !== "aRow") m.geometry.deleteAttribute(k);
      m.geometry.index = null;
      m.geometry.dispose();
    }
    this.texture.dispose();
    this.surface.dispose();
    this.depth.dispose();
  }
}

const V = new THREE.Vector3();
const N = new THREE.Vector3();
const SUM = new THREE.Vector3();
/** One posed animal as a plain mesh without colours, for a statue or a silhouette. */
export function frozenBeast(kind: BeastKind, pose: BeastPose, wears = 0, level = 0): THREE.BufferGeometry {
  const body = beastData(kind);
  solveBeast(body, pose, bones);
  const from = body.levels[level];
  const read = (k: string): THREE.BufferAttribute => from.getAttribute(k) as THREE.BufferAttribute;
  const [position, normal, part, bone, weight] = ["position", "normal", "aPart", "aBone", "aWeight"].map(read);
  const at = new Float32Array(position.count * 3);
  const facing = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const p = part.getX(i);
    if (p && !((wears >> (p - 1)) & 1)) continue;
    SUM.set(0, 0, 0);
    N.set(0, 0, 0);
    for (let k = 0; k < 4; k++) {
      const w = weight.getComponent(i, k);
      if (!w) continue;
      const b = bones[bone.getComponent(i, k)];
      SUM.addScaledVector(V.fromBufferAttribute(position, i).applyMatrix4(b), w);
      N.addScaledVector(V.fromBufferAttribute(normal, i).transformDirection(b), w);
    }
    SUM.toArray(at, i * 3);
    N.normalize().toArray(facing, i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(at, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(facing, 3));
  g.setIndex(from.index!.clone());
  g.computeBoundingSphere();
  return g;
}
