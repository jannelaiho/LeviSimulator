import type { Object3D } from "three";
import { ParkingGroup } from "./parking";

/** Visits the whole tree under `root` again and again, a part of it in each frame, once in every `period` seconds. */
export class SceneSweep {
  private readonly waiting: Object3D[] = [];
  private seen = 0;
  private size = Number.POSITIVE_INFINITY;

  constructor(
    private readonly root: Object3D,
    private readonly period: number,
    private readonly visit: (o: Object3D) => void,
  ) {}

  /** The next step visits everything at once. */
  restart(): void {
    this.waiting.length = 0;
    this.size = Number.POSITIVE_INFINITY;
  }

  step(dt: number): void {
    if (dt <= 0 && Number.isFinite(this.size)) return;
    const { waiting } = this;
    if (!waiting.length) {
      waiting.push(this.root);
      this.seen = 0;
    }
    const share = Number.isFinite(this.size) ? Math.ceil((this.size * dt) / this.period) : this.size;
    for (let n = 0; n < share && waiting.length; n++) {
      const o = waiting.pop() as Object3D;
      this.seen++;
      this.visit(o);
      this.push(o.children);
      if (o instanceof ParkingGroup) this.push(o.parked);
    }
    if (!waiting.length) this.size = this.seen;
  }

  private push(list: readonly Object3D[]): void {
    for (let i = 0; i < list.length; i++) this.waiting.push(list[i]);
  }
}
