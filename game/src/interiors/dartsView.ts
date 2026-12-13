/**
 * Other players' darts on the board in the room you stand in. A thrower's darts are told over the wire (barWire.ts)
 * as board offsets; each screen draws them on its own copy of the board with the thrower's own look: they fly from the
 * oche, stick for the rest of the turn and go when the thrower clears the board or after DART_STAY_S.
 */
import * as THREE from "three";
import type { SimState } from "../sim/types";
import type { BarCtx } from "./bargames";
import { boardFrame, FLIGHT, makeDart } from "./dartsKit";
import { scoreAt } from "./dartboard";
import { DARTS_SHOWN, DART_STAY_S } from "./barWire";

interface Shown {
  g: THREE.Group;
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number;
  age: number;
}

const COLORS = ["#2a6fdb", "#2faa5a", "#e0b020", "#8a4fd0", "#d8d8d8"];

export class FriendDarts {
  private by = new Map<number, Shown[]>();
  private room = "";
  private C = new THREE.Vector3();
  private right = new THREE.Vector3();
  private n = new THREE.Vector3();

  constructor(private ctx: Pick<BarCtx, "scene" | "layout">) {}

  /** a friend's dart landed; false when this room has no board to show it on */
  add(id: number, u: number, v: number, s: SimState): boolean {
    const it = s.interior;
    const lay = it ? this.ctx.layout(s) : null;
    const board = lay?.props.find((p) => p.t === "dartboard");
    const oche = lay?.props.find((p) => p.t === "oche");
    if (!it || !board || !oche) return false;
    if (this.room !== it.id) {
      this.clearAll();
      this.room = it.id;
    }
    const vyaw = boardFrame(board, this.C, this.right, this.n);
    const hit = scoreAt(u, v);
    const to = this.C.clone().addScaledVector(this.right, u);
    to.y += v;
    if (hit.mul === 0 && Math.hypot(u, v) > 0.225) to.addScaledVector(this.n, -0.02);
    const from = new THREE.Vector3(oche.x, 1.62, oche.z).addScaledVector(this.n, 0.12);
    const g = makeDart(COLORS[id % COLORS.length]);
    g.rotation.order = "YXZ";
    g.rotation.set(-0.24, vyaw, ((id * 131 + Math.round(u * 1000) + Math.round(v * 1000) * 7) % 628) / 100);
    g.position.copy(from);
    this.ctx.scene.add(g);
    let list = this.by.get(id);
    if (!list) this.by.set(id, (list = []));
    list.push({ g, from, to, t: 0, age: 0 });
    while (list.length > DARTS_SHOWN) list.shift()!.g.removeFromParent();
    return true;
  }

  clear(id: number): void {
    const list = this.by.get(id);
    if (!list) return;
    for (const d of list) d.g.removeFromParent();
    this.by.delete(id);
  }

  clearAll(): void {
    for (const list of this.by.values()) for (const d of list) d.g.removeFromParent();
    this.by.clear();
  }

  private dt = 0;
  private present: (id: number) => boolean = () => true;
  private step = (list: Shown[], id: number): void => {
    // a thrower who left the room cannot take the darts down, so they go with them
    if (!this.present(id)) {
      this.clear(id);
      return;
    }
    for (let i = list.length - 1; i >= 0; i--) {
      const d = list[i];
      d.age += this.dt;
      if (d.age > DART_STAY_S) {
        d.g.removeFromParent();
        list.splice(i, 1);
        continue;
      }
      if (d.t >= FLIGHT) continue;
      d.t = Math.min(FLIGHT, d.t + this.dt);
      const u = d.t / FLIGHT;
      d.g.position.lerpVectors(d.from, d.to, u);
      d.g.position.y += Math.sin(u * Math.PI) * 0.06;
    }
    if (!list.length) this.by.delete(id);
  };

  /** present: whether that thrower still stands in this room */
  frame(dt: number, s: SimState, present: (id: number) => boolean): void {
    if (!this.by.size) return;
    if (s.interior?.id !== this.room) return this.clearAll();
    this.dt = dt;
    this.present = present;
    this.by.forEach(this.step);
  }
}
