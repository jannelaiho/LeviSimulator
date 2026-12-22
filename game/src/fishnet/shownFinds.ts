import type * as THREE from "three";

const SHOWN_S = 9;
const PLACES = 3;

interface Shown {
  who: number;
  model: THREE.Group;
  place: number;
  t: number;
}

export class ShownFinds {
  private readonly list: Shown[] = [];

  constructor(private readonly free: (model: THREE.Group) => void) {}

  /** Returns the place it lies in, counted from the net. */
  show(who: number, model: THREE.Group): number {
    let old = this.list.findIndex((s) => s.who === who);
    if (old < 0 && this.list.length >= PLACES) old = 0;
    const place = old >= 0 ? this.drop(old) : this.freePlace();
    this.list.push({ who, model, place, t: SHOWN_S });
    return place;
  }

  update(dt: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) if ((this.list[i].t -= dt) <= 0) this.drop(i);
  }

  dispose(): void {
    while (this.list.length) this.drop(0);
  }

  private drop(i: number): number {
    const [s] = this.list.splice(i, 1);
    this.free(s.model);
    return s.place;
  }

  private freePlace(): number {
    let place = 0;
    while (this.list.some((s) => s.place === place)) place++;
    return place;
  }
}
