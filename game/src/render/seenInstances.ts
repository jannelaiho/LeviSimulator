import * as THREE from "three";

/** Shaders bend trees and stretch crowns a little, so an instance reaches past the sphere of its shape. */
const SLACK = 1.2;

/** Middle and radius of the shape an instance is drawn from. */
export function shapeSphere(geometry: THREE.BufferGeometry): THREE.Sphere {
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  return geometry.boundingSphere as THREE.Sphere;
}

/** Whether the instance whose matrix starts at `o` in `a` can show inside the frustum. */
export function seesInstance(view: THREE.Frustum, a: ArrayLike<number>, o: number, shape: THREE.Sphere): boolean {
  const { x, y, z } = shape.center;
  const cx = a[o] * x + a[o + 4] * y + a[o + 8] * z + a[o + 12];
  const cy = a[o + 1] * x + a[o + 5] * y + a[o + 9] * z + a[o + 13];
  const cz = a[o + 2] * x + a[o + 6] * y + a[o + 10] * z + a[o + 14];
  const sx = a[o] * a[o] + a[o + 1] * a[o + 1] + a[o + 2] * a[o + 2];
  const sy = a[o + 4] * a[o + 4] + a[o + 5] * a[o + 5] + a[o + 6] * a[o + 6];
  const sz = a[o + 8] * a[o + 8] + a[o + 9] * a[o + 9] + a[o + 10] * a[o + 10];
  const r = shape.radius * SLACK * Math.sqrt(Math.max(sx, sy, sz));
  const planes = view.planes;
  for (let k = 0; k < 6; k++) {
    const { normal: n, constant } = planes[k];
    if (n.x * cx + n.y * cy + n.z * cz + constant < -r) return false;
  }
  return true;
}

/** Keeps the start of an instance attribute on its way to the graphics card, without making anything new. */
class Upload {
  private readonly range = { start: 0, count: 0 };
  constructor(readonly attribute: THREE.InstancedBufferAttribute) {
    attribute.setUsage(THREE.DynamicDrawUsage);
  }
  send(instances: number): void {
    const { attribute, range } = this;
    range.start = 0;
    range.count = instances * attribute.itemSize;
    attribute.updateRanges.length = 0;
    attribute.updateRanges.push(range);
    attribute.needsUpdate = true;
  }
}

/**
 * One mesh that holds only the instances that can be seen, picked anew from larger sets: `clear`, `add` them, then `send`.
 * With `shade` it is left out of the picture and only throws shadows.
 */
export class SeenInstances {
  readonly mesh: THREE.InstancedMesh;
  private readonly matrices: Upload;
  private readonly colors: Upload | null;
  private n = 0;

  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, most: number, name: string, { colored = false, shade = false } = {}) {
    const mesh = new THREE.InstancedMesh(geometry, material, most);
    mesh.name = name;
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    if (shade) {
      mesh.castShadow = true;
      mesh.onBeforeShadow = () => {
        mesh.count = this.n;
      };
      mesh.onBeforeRender = () => {
        mesh.count = 0;
      };
    }
    // three sorts by its middle, and would measure it once from the first ones picked
    mesh.boundingSphere = new THREE.Sphere();
    this.mesh = mesh;
    this.matrices = new Upload(mesh.instanceMatrix);
    if (colored) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(most * 3), 3);
    this.colors = mesh.instanceColor ? new Upload(mesh.instanceColor) : null;
  }

  /** Where the mesh counts as standing when the picture is put in order. */
  get middle(): THREE.Vector3 {
    return (this.mesh.boundingSphere as THREE.Sphere).center;
  }

  clear(): void {
    this.n = 0;
  }

  add(matrices: ArrayLike<number>, colors: ArrayLike<number> | null, i: number): void {
    const to = this.matrices.attribute.array;
    if (this.n * 16 >= to.length) return;
    const at = this.n++;
    for (let k = 0; k < 16; k++) to[at * 16 + k] = matrices[i * 16 + k];
    if (!this.colors || !colors) return;
    const paint = this.colors.attribute.array;
    for (let k = 0; k < 3; k++) paint[at * 3 + k] = colors[i * 3 + k];
  }

  send(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    this.matrices.send(this.n);
    this.colors?.send(this.n);
  }
}
