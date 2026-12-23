import * as THREE from "three";

export class ParkingGroup extends THREE.Group {
  readonly parked: THREE.Object3D[] = [];

  show(o: THREE.Object3D, on: boolean): void {
    const ud = o.userData;
    if (on) {
      o.visible = true;
      if (!ud.parked) return;
      ud.parked = false;
      this.unpark(o);
      this.children.push(o);
      o.matrixWorldNeedsUpdate = true;
      return;
    }
    o.visible = false;
    if (ud.parked || o.parent !== this) return;
    if (!swapRemove(this.children, o)) return;
    ud.parked = true;
    ud.parkedAt = this.parked.length;
    this.parked.push(o);
  }

  private unpark(o: THREE.Object3D): void {
    const last = this.parked.pop() as THREE.Object3D;
    if (last === o) return;
    const at: number = o.userData.parkedAt;
    this.parked[at] = last;
    last.userData.parkedAt = at;
  }

  override remove(...objects: THREE.Object3D[]): this {
    for (const o of objects)
      if (o.userData.parked && o.parent === this) {
        o.userData.parked = false;
        this.unpark(o);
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
