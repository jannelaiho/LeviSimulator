// three.js marks an object's world matrix stale every time updateMatrix() runs, whether or not the object moved, and a
// stale matrix forces every descendant's world matrix to be recomputed too. The scene and the world's container groups
// never move, yet each frame they forced all ~8,500 objects through a matrix multiply: a quarter of the main thread on
// a MacBook. Groups and scenes now mark it stale only when their own transform changed.
// So a matrix written by hand (matrixAutoUpdate off) under an unmoving group needs matrixWorldNeedsUpdate = true.
import { Group, type Matrix4, Object3D, Scene } from "three";

const before: number[] = new Array(16).fill(0);
const updateMatrix = Object3D.prototype.updateMatrix;
const add = Object3D.prototype.add;
const applyMatrix4 = Object3D.prototype.applyMatrix4;

function updateMatrixIfMoved(this: Object3D): void {
  const e = this.matrix.elements;
  for (let i = 0; i < 16; i++) before[i] = e[i];
  const stale = this.matrixWorldNeedsUpdate;
  updateMatrix.call(this);
  for (let i = 0; i < 16; i++) if (e[i] !== before[i]) return;
  this.matrixWorldNeedsUpdate = stale;
}

// a child added under an unmoving parent still needs its world matrix worked out once, as it did when every frame
// recomputed them all: a child whose own matrix is never marked (matrixAutoUpdate off) would otherwise keep identity.
// Marking the child, not the parent, recomputes only the new subtree.
function addAndMark<T extends Object3D>(this: T, ...objects: Object3D[]): T {
  add.apply(this, objects);
  for (const o of objects) o.matrixWorldNeedsUpdate = true;
  return this;
}

// applyMatrix4 sets the matrix and its parts together, so the next updateMatrix would see no change
function applyMatrix4AndMark<T extends Object3D>(this: T, m: Matrix4): void {
  applyMatrix4.call(this, m);
  this.matrixWorldNeedsUpdate = true;
}

// updateWorldMatrix (what localToWorld and getWorldPosition call) works out this object's world matrix and clears its
// stale flag without touching the children. Stock three.js never noticed, because every updateMatrix re-marked the
// object, so the next updateMatrixWorld refreshed the subtree anyway. Now a moved group whose world matrix was already
// worked out earlier in the frame (a rider seated with root.localToWorld) would leave its meshes where they were:
// an invisible vehicle under a visible rider. When the world matrix changed, mark the children.
const worldBefore: number[] = new Array(16).fill(0);
const updateWorldMatrix = Object3D.prototype.updateWorldMatrix;

function updateWorldMatrixMarkingChildren(this: Object3D, updateParents = false, updateChildren = false, force = false): void {
  // the recursive calls below share worldBefore, so they run before it is filled; with updateChildren the subtree is refreshed anyway
  if (updateChildren) return updateWorldMatrix.call(this, updateParents, true, force);
  if (updateParents && this.parent) this.parent.updateWorldMatrix(true, false);
  const e = this.matrixWorld.elements;
  for (let i = 0; i < 16; i++) worldBefore[i] = e[i];
  updateWorldMatrix.call(this, false, false, force);
  for (let i = 0; i < 16; i++) {
    if (e[i] === worldBefore[i]) continue;
    for (const c of this.children) c.matrixWorldNeedsUpdate = true;
    return;
  }
}

let installed = false;

export function installStaticGroups(): void {
  if (installed) return;
  installed = true;
  for (const proto of [Group.prototype, Scene.prototype]) {
    proto.updateMatrix = updateMatrixIfMoved;
    proto.add = addAndMark;
    proto.applyMatrix4 = applyMatrix4AndMark;
    proto.updateWorldMatrix = updateWorldMatrixMarkingChildren;
  }
}
