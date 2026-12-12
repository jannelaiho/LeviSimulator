// three.js walks every child of the scene three times a frame (world matrices, shadow casters, the draw list), and
// a hidden child still costs a visit each time. The world's chunk sets hide most of their thousands of chunks at
// any moment (far trees, props and yards), so at the village square two thirds of the ~8,500 objects were visits
// that drew nothing. A ParkingGroup keeps its hidden children out of `children`, where those walks cannot see them,
// and puts them back when shown. traverse() and the getObjectBy* lookups still reach them, so code that searches
// the world (shadow flags, the phone distance cull, tests reading chunk geometry) finds them as before.
import * as THREE from "three";

export class ParkingGroup extends THREE.Group {
  /** hidden children: their `parent` is still this group, but they are not in `children` */
  readonly parked: THREE.Object3D[] = [];

  /** Shows or hides a child. Only children hidden through here are parked; plain `visible` writes still work. */
  show(o: THREE.Object3D, on: boolean): void {
    const ud = o.userData;
    if (on) {
      o.visible = true;
      if (!ud.parked) return;
      ud.parked = false;
      swapRemove(this.parked, o);
      this.children.push(o);
      // its world matrix was not kept up to date while it was away
      o.matrixWorldNeedsUpdate = true;
      return;
    }
    o.visible = false;
    if (ud.parked || o.parent !== this) return;
    if (!swapRemove(this.children, o)) return;
    ud.parked = true;
    this.parked.push(o);
  }

  override remove(...objects: THREE.Object3D[]): this {
    for (const o of objects)
      if (o.userData.parked && o.parent === this) {
        // put it back first so three's remove() clears its parent and sends the usual events
        o.userData.parked = false;
        swapRemove(this.parked, o);
        this.children.push(o);
      }
    return super.remove(...objects);
  }

  override clear(): this {
    for (const o of this.parked) {
      o.userData.parked = false;
      this.children.push(o);
    }
    this.parked.length = 0;
    return super.clear();
  }

  override traverse(callback: (object: THREE.Object3D) => void): void {
    super.traverse(callback);
    for (const o of this.parked) o.traverse(callback);
  }

  override getObjectsByProperty(name: string, value: unknown, result: THREE.Object3D[] = []): THREE.Object3D[] {
    super.getObjectsByProperty(name, value, result);
    for (const o of this.parked) o.getObjectsByProperty(name, value, result);
    return result;
  }

  override getObjectByProperty(name: string, value: unknown): THREE.Object3D | undefined {
    const found = super.getObjectByProperty(name, value);
    if (found) return found;
    for (const o of this.parked) {
      const f = o.getObjectByProperty(name, value);
      if (f) return f;
    }
    return undefined;
  }
}

/** Shows or hides an object, parking it when its parent is a ParkingGroup. */
export function setShown(o: THREE.Object3D, on: boolean): void {
  const p = o.parent;
  if (p instanceof ParkingGroup) p.show(o, on);
  else o.visible = on;
}

function swapRemove(list: THREE.Object3D[], o: THREE.Object3D): boolean {
  const i = list.indexOf(o);
  if (i < 0) return false;
  const last = list.pop() as THREE.Object3D;
  if (last !== o) list[i] = last;
  return true;
}
