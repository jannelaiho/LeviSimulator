import * as THREE from "three";
import { seesInstance, shapeSphere } from "../render/seenInstances";

const REACH = 24;
const MOST = 24;
const MOVE = 1;
/** Metres over which one model turns into the other. */
const FADE = 4;
/** The shader measures in single precision: the hole's edge keeps this far from every tree. */
const GAP = 0.01;

/** The few trees the player could touch, drawn from finer models. The near level leaves them out: a hole around the same spot. */
export class CloseTrees {
  /** Middle x, z and radius of the hole. */
  readonly hole = { value: new THREE.Vector3(0, 0, -1) };
  private readonly meshes: (THREE.InstancedMesh | null)[];
  private readonly dist = new Float64Array(MOST + 1);
  private readonly from: (THREE.InstancedMesh | null)[] = new Array(MOST + 1).fill(null);
  private readonly index = new Int32Array(MOST + 1);
  private readonly type = new Int32Array(MOST + 1);
  private found = 0;
  private taken = 0;
  private on = true;

  constructor(models: readonly (THREE.BufferGeometry | null)[], material: THREE.Material, group: THREE.Group) {
    this.dissolve(material, true);
    this.meshes = models.map((geometry) => {
      if (!geometry) return null;
      const mesh = new THREE.InstancedMesh(geometry, material, MOST);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 3), 3);
      mesh.name = "close-trees";
      mesh.count = 0;
      mesh.frustumCulled = false;
      // the near level still casts the shadow of every tree
      mesh.userData.noShadow = true;
      group.add(mesh);
      return mesh;
    });
  }

  /**
   * For the near level's material: a tree loses its triangles one by one on the way into the hole, while with `grows` the finer
   * model gains its own. Done by the corner, because a discarded pixel costs a Mac far more. The models must not be indexed.
   */
  dissolve(m: THREE.Material, grows: boolean): void {
    const base = m.onBeforeCompile;
    const key = m.customProgramCacheKey;
    m.customProgramCacheKey = () => `${key.call(m)}-${grows ? "grows" : "hole"}`;
    m.onBeforeCompile = (sh, renderer) => {
      base.call(m, sh, renderer);
      sh.uniforms.uHole = this.hole;
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform vec3 uHole;").replace(
        "#include <project_vertex>",
        `#include <project_vertex>
{
  vec2 stem = instanceMatrix[3].xz;
  float fine = distance(stem, uHole.xy) < uHole.z ? clamp((uHole.z - ${MOVE.toFixed(1)} - distance(stem, cameraPosition.xz)) / ${FADE.toFixed(1)}, 0.0, 1.0) : 0.0;
  // the finer model is whole before the other begins to go, or the stem would show holes
  bool turned = fract(float(gl_VertexID / 3) * 0.618034 + 0.001) < 2.0 * fine${grows ? "" : " - 1.0"};
  if (turned != ${grows}) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`,
      );
    };
  }

  /** True when the trees around x, z have to be looked up again: `clear`, `add` them, then `place`. */
  stale(x: number, z: number, on: boolean): boolean {
    const h = this.hole.value;
    if (on !== this.on) {
      this.on = on;
      for (const m of this.meshes) if (m) m.visible = on;
    }
    if (!on) {
      if (h.z >= 0) this.clear(x, z);
      return false;
    }
    return h.z < 0 || Math.hypot(x - h.x, z - h.y) >= MOVE;
  }

  clear(x: number, z: number): void {
    this.found = this.taken = 0;
    this.hole.value.set(x, z, -1);
    for (const m of this.meshes) if (m) m.count = 0;
  }

  get reach(): number {
    return REACH;
  }

  has(type: number): boolean {
    return this.meshes[type] !== null;
  }

  add(mesh: THREE.InstancedMesh, type: number): void {
    if (!this.meshes[type]) return;
    const a = mesh.instanceMatrix.array;
    const { x, y: z } = this.hole.value;
    for (let i = 0; i < mesh.instanceMatrix.count; i++) {
      const d = Math.hypot(a[i * 16 + 12] - x, a[i * 16 + 14] - z);
      if (d >= REACH || (this.found > MOST && d >= this.dist[MOST])) continue;
      let k = Math.min(this.found, MOST);
      for (; k > 0 && this.dist[k - 1] > d; k--) {
        this.dist[k] = this.dist[k - 1];
        this.from[k] = this.from[k - 1];
        this.index[k] = this.index[k - 1];
        this.type[k] = this.type[k - 1];
      }
      this.dist[k] = d;
      this.from[k] = mesh;
      this.index[k] = i;
      this.type[k] = type;
      this.found = Math.min(this.found + 1, MOST + 1);
    }
  }

  place(): void {
    let n = Math.min(this.found, MOST);
    let edge = this.found > MOST ? this.dist[MOST] : REACH;
    while (n > 0 && edge - this.dist[n - 1] < GAP) edge = this.dist[--n];
    this.hole.value.z = n ? (this.dist[n - 1] + edge) / 2 : 0;
    this.taken = n;
    this.draw(null);
  }

  /** Draws those of the taken trees that `view` can show, or all of them. */
  draw(view: THREE.Frustum | null): void {
    if (!this.taken) return;
    for (const mesh of this.meshes) if (mesh) mesh.count = 0;
    for (let k = 0; k < this.taken; k++) {
      const mesh = this.meshes[this.type[k]] as THREE.InstancedMesh;
      const source = this.from[k] as THREE.InstancedMesh;
      if (view && !seesInstance(view, source.instanceMatrix.array, this.index[k] * 16, shapeSphere(mesh.geometry))) continue;
      copy(source.instanceMatrix, this.index[k], mesh.instanceMatrix, mesh.count, 16);
      copy(source.instanceColor as THREE.InstancedBufferAttribute, this.index[k], mesh.instanceColor as THREE.InstancedBufferAttribute, mesh.count, 3);
      mesh.count++;
    }
    for (const mesh of this.meshes) {
      if (!mesh?.count) continue;
      mesh.instanceMatrix.needsUpdate = true;
      (mesh.instanceColor as THREE.InstancedBufferAttribute).needsUpdate = true;
    }
  }
}

function copy(from: THREE.InstancedBufferAttribute, i: number, to: THREE.InstancedBufferAttribute, k: number, size: number): void {
  for (let n = 0; n < size; n++) to.array[k * size + n] = from.array[i * size + n];
}
