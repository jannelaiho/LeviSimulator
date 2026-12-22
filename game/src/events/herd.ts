import type { Vehicles } from "../npc/vehicles";
import { HERD_REACH } from "./kinds/registry";
import type { Places } from "./places";
import { HERD_SIZE, type Happening } from "./schedule";

const GAP = 3.5,
  LANE = 1.25,
  PASS = -0.5,
  EASE = 0.7;

const middle = (P: Places, h: Happening, now: number, i: number, out: number[]): number[] =>
  P.bus.path.at(P.bus.stop - HERD_REACH + 2 * HERD_REACH * Math.max(0, (now - h.start) / (h.end - h.start)) - i * GAP, out);

const lane = (aside: number): number => LANE + (PASS - LANE) * aside;

const shift = (out: number[], right: number): number[] => {
  out[0] -= out[3] * right;
  out[1] += out[2] * right;
  return out;
};

/** `aside`: 0 in the right-hand lane, 1 over the middle of the road, past a vehicle standing in that lane */
export const herdAt = (P: Places, h: Happening, now: number, i: number, out: number[], aside = 0): number[] =>
  shift(middle(P, h, now, i, out), lane(aside) + Math.sin(i * 2.3 + now * 0.2) * (1.3 - 1.15 * aside));

export class HerdWalk {
  private readonly aside = new Float32Array(HERD_SIZE);
  private readonly mid = [0, 0, 0, 0];

  place(P: Places, h: Happening, now: number, i: number, out: number[], dt: number, fresh: boolean, traffic: Pick<Vehicles, "laneTaken">): number[] {
    const m = middle(P, h, now, i, this.mid);
    const want = traffic.laneTaken(m[0], m[1], m[2], m[3]) ? 1 : 0;
    const most = fresh ? 1 : EASE * dt;
    this.aside[i] += Math.max(-most, Math.min(most, want - this.aside[i]));
    return herdAt(P, h, now, i, out, this.aside[i]);
  }

  /** The middle of the animal's lane, not the swaying animal: a car behind must not find a gap beside it. */
  block(i: number, out: number[]): void {
    const m = shift(this.mid, lane(this.aside[i]));
    out.push(m[0], m[1]);
  }
}
