import { smooth as ease } from "../math.ts";
import { megaProfile, type MegaShape } from "./megaJumps";

export interface HeapPlace {
  x: number;
  z: number;
  dx: number;
  dz: number;
}

export const HEAP: MegaShape = { L: 11, H: 2.1, K: 1.5, LD: 13 };
export const HEAP_HALF_W = 4.6;
const CREST_HALF_W = 1.5;
const LIP_CARRY = 0.6;
const REACH = HEAP.K + HEAP.LD + HEAP_HALF_W;

/** `d` metres downhill of the crest, `lat` metres to the side; the smooth form carries the ramp on past the lip, for normals. */
export function heapHeight(d: number, lat: number, smooth = false): number {
  const out = Math.abs(lat) / (HEAP_HALF_W + 0.35 * Math.sin(d * 0.8 + (lat < 0 ? 2 : 0)));
  if (out >= 1) return 0;
  const t = Math.max(0, (out - CREST_HALF_W / HEAP_HALF_W) / (1 - CREST_HALF_W / HEAP_HALF_W));
  const h = smooth && d >= 0 && d < LIP_CARRY ? HEAP.H + ((1.35 * HEAP.H) / HEAP.L) * d : megaProfile(HEAP, d);
  return h * (1 - ease(t));
}

export class HeapSlot {
  constructor(
    readonly place: HeapPlace,
    public grown: number,
  ) {}

  near(x: number, z: number): boolean {
    return Math.abs(x - this.place.x) < REACH && Math.abs(z - this.place.z) < REACH;
  }

  bump(x: number, z: number, smooth = false): number {
    const p = this.place;
    if (!this.near(x, z)) return 0;
    const rx = x - p.x,
      rz = z - p.z;
    return this.grown * heapHeight(rx * p.dx + rz * p.dz, rz * p.dx - rx * p.dz, smooth);
  }
}

export class SnowHeaps {
  private slots: HeapSlot[] = [];

  add(place: HeapPlace, grown: number): HeapSlot {
    const slot = new HeapSlot(place, grown);
    this.slots.push(slot);
    return slot;
  }

  remove(slot: HeapSlot): void {
    this.slots = this.slots.filter((s) => s !== slot);
  }

  near(x: number, z: number): boolean {
    for (const s of this.slots) if (s.near(x, z)) return true;
    return false;
  }

  bump(x: number, z: number, smooth = false): number {
    let h = 0;
    for (const s of this.slots) h = Math.max(h, s.bump(x, z, smooth));
    return h;
  }

  /** Runs `fn` on the ground as it is without any heap, so every player works out the same place for the next one. */
  without<T>(fn: () => T): T {
    const { slots } = this;
    this.slots = [];
    try {
      return fn();
    } finally {
      this.slots = slots;
    }
  }
}
