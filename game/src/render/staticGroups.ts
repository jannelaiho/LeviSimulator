// three.js marks an object's world matrix stale every time updateMatrix() runs, whether or not the object moved, and a
// stale matrix forces every descendant's world matrix to be recomputed too. The scene and the world's container groups
// never move, yet each frame they forced all ~8,500 objects through a matrix multiply: a quarter of the main thread on
// a MacBook. Groups and scenes now mark it stale only when their own transform changed or a child was added.
import { Group, Object3D, Scene } from "three";

const before: number[] = new Array(16).fill(0);
const updateMatrix = Object3D.prototype.updateMatrix;
const add = Object3D.prototype.add;

function updateMatrixIfMoved(this: Object3D): void {
  const e = this.matrix.elements;
  for (let i = 0; i < 16; i++) before[i] = e[i];
  const stale = this.matrixWorldNeedsUpdate;
  updateMatrix.call(this);
  for (let i = 0; i < 16; i++) if (e[i] !== before[i]) return;
  this.matrixWorldNeedsUpdate = stale;
}

// a child added under an unmoving parent still needs its world matrix worked out once, as it did when every frame
// recomputed them all: a child whose own matrix is never marked (matrixAutoUpdate off) would otherwise keep identity
function addAndMark<T extends Object3D>(this: T, ...objects: Object3D[]): T {
  add.apply(this, objects);
  this.matrixWorldNeedsUpdate = true;
  return this;
}

let installed = false;

export function installStaticGroups(): void {
  if (installed) return;
  installed = true;
  for (const proto of [Group.prototype, Scene.prototype]) {
    proto.updateMatrix = updateMatrixIfMoved;
    proto.add = addAndMark;
  }
}
