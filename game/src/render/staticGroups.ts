// three.js marks an object's world matrix stale on every updateMatrix(), moved or not, and a stale matrix recomputes every descendant.
// The scene and the world's groups never move, yet that cost a quarter of the main thread, so groups go stale only when they move.
// A matrix written by hand (matrixAutoUpdate off) under an unmoving group needs matrixWorldNeedsUpdate = true.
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

// A child under an unmoving parent still needs its world matrix computed once; matrixAutoUpdate-off children would keep identity.
function addAndMark<T extends Object3D>(this: T, ...objects: Object3D[]): T {
  add.apply(this, objects);
  for (const o of objects) o.matrixWorldNeedsUpdate = true;
  return this;
}

function applyMatrix4AndMark<T extends Object3D>(this: T, m: Matrix4): void {
  applyMatrix4.call(this, m);
  this.matrixWorldNeedsUpdate = true;
}

// updateWorldMatrix (localToWorld, getWorldPosition) clears the object's stale flag without touching its children, which would stay where they were.
const worldBefore: number[] = new Array(16).fill(0);
const updateWorldMatrix = Object3D.prototype.updateWorldMatrix;

function updateWorldMatrixMarkingChildren(this: Object3D, updateParents = false, updateChildren = false, force = false): void {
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

const updateMatrixWorld = Object3D.prototype.updateMatrixWorld;

// A skipped node whose ancestors moved still has to recompute once it is shown again, so it keeps the flag.
function updateMatrixWorldIfVisible(this: Object3D, force?: boolean): void {
  if (this.visible) return updateMatrixWorld.call(this, force);
  if (force) this.matrixWorldNeedsUpdate = true;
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
  Object3D.prototype.updateMatrixWorld = updateMatrixWorldIfVisible;
}
