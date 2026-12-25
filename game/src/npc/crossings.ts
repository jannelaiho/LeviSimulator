import { dist2 } from "../sim/dist";

export const WAY_STEP_M = 1.5;
/** Places on a car's way that are looked at, the first is where it is now. */
export const WAY_STEPS = 18;
const NUMBERS = 4;
const SIDE_M = 0.15;
const BRAKE = 5;
const SLOWEST_V = 2;
/** When the car whose turn it is has stood this long, the other one goes. */
const TURN_LOST_S = 3;
/** Who has stood this long goes where it fits in before the other one. */
const LOOKS_AGAIN_S = 1;
const PULL_AWAY = 2;
/** Who has stood this long goes even where it may have to stop in the other one's way. */
const STAYS_ANYWAY_S = 12;

type Foot = readonly [number, number, number];

/** Which of two cars whose ways cross goes first, and how far the other one may drive. */
export class Crossings {
  private readonly ways: Float64Array;
  private readonly boxes: Float64Array;
  private readonly half: Float64Array;
  private readonly wide: Float64Array;
  private readonly speed: Float64Array;
  private readonly stood: Float64Array;
  private readonly room: Float64Array;
  private readonly coach: Uint8Array;
  private readonly on: Uint8Array;
  /** 1 when the car of the row goes before the car of the column. */
  private readonly first: Uint8Array;
  /** Metres each car may drive before it is in the way of one that goes first. */
  readonly free: Float64Array;
  /** The one that goes first, -1 for a coach. */
  readonly by: Int16Array;

  constructor(private readonly cars: number) {
    this.ways = new Float64Array(cars * WAY_STEPS * NUMBERS);
    this.boxes = new Float64Array(cars * 4);
    this.half = new Float64Array(cars);
    this.wide = new Float64Array(cars);
    this.speed = new Float64Array(cars);
    this.stood = new Float64Array(cars);
    this.room = new Float64Array(cars);
    this.coach = new Uint8Array(cars);
    this.on = new Uint8Array(cars);
    this.first = new Uint8Array(cars * cars);
    this.by = new Int16Array(cars);
    this.free = new Float64Array(cars).fill(Infinity);
  }

  leave(k: number): void {
    this.on[k] = 0;
    this.free[k] = Infinity;
    for (let o = 0; o < this.cars; o++) this.first[k * this.cars + o] = this.first[o * this.cars + k] = 0;
  }

  enter(k: number, foot: Foot, v: number, stood: number, room: number, coach: boolean): void {
    this.on[k] = 1;
    this.free[k] = Infinity;
    this.half[k] = (foot[1] + foot[2]) / 2;
    this.wide[k] = foot[0] + SIDE_M;
    this.speed[k] = v;
    this.stood[k] = stood;
    this.room[k] = room;
    this.coach[k] = coach ? 1 : 0;
    const at = k * 4;
    this.boxes[at] = this.boxes[at + 1] = Infinity;
    this.boxes[at + 2] = this.boxes[at + 3] = -Infinity;
  }

  /** Where the middle of car `k` is after `step` steps, and the way it points. */
  mark(k: number, step: number, x: number, z: number, yaw: number, foot: Foot): void {
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw),
      mid = (foot[1] - foot[2]) / 2,
      at = (k * WAY_STEPS + step) * NUMBERS,
      { ways, boxes } = this;
    ways[at] = x + fx * mid;
    ways[at + 1] = z + fz * mid;
    ways[at + 2] = fx;
    ways[at + 3] = fz;
    const box = k * 4;
    boxes[box] = Math.min(boxes[box], ways[at]);
    boxes[box + 1] = Math.min(boxes[box + 1], ways[at + 1]);
    boxes[box + 2] = Math.max(boxes[box + 2], ways[at]);
    boxes[box + 3] = Math.max(boxes[box + 3], ways[at + 1]);
  }

  /** Decides about every two whose ways cross. Coaches come after the cars, and see to each other themselves. */
  settle(): void {
    for (let a = 0; a < this.cars; a++) {
      if (!this.on[a] || this.coach[a]) continue;
      for (let b = a + 1; b < this.cars; b++) if (this.on[b]) this.pair(a, b);
    }
  }

  private pair(a: number, b: number): void {
    const { boxes, ways, cars, first, stood } = this;
    const reach = dist2(this.half[a], this.wide[a]) + dist2(this.half[b], this.wide[b]);
    const ab = a * cars + b,
      ba = b * cars + a,
      A = a * 4,
      B = b * 4;
    let toA = WAY_STEPS,
      toB = WAY_STEPS,
      aMeets = false,
      bMeets = false,
      endA = 0,
      endB = 0;
    if (boxes[A] < boxes[B + 2] + reach && boxes[B] < boxes[A + 2] + reach && boxes[A + 1] < boxes[B + 3] + reach && boxes[B + 1] < boxes[A + 3] + reach)
      for (let i = 0; i < WAY_STEPS; i++)
        for (let j = 0; j < WAY_STEPS; j++) {
          const p = (a * WAY_STEPS + i) * NUMBERS,
            q = (b * WAY_STEPS + j) * NUMBERS;
          const dx = ways[q] - ways[p],
            dz = ways[q + 1] - ways[p + 1];
          if (dx * dx + dz * dz > reach * reach || !this.touch(a, p, b, q, dx, dz)) continue;
          if (!i && !j) {
            first[ab] = first[ba] = 0;
            return;
          }
          toA = Math.min(toA, i);
          toB = Math.min(toB, j);
          endA = Math.max(endA, i);
          endB = Math.max(endB, j);
          aMeets ||= !j;
          bMeets ||= !i;
        }
    if (toA === WAY_STEPS || (aMeets && bMeets)) {
      first[ab] = first[ba] = 0;
      return;
    }
    let aFirst: boolean;
    const aStays = this.stays(a, endA),
      bStays = this.stays(b, endB);
    if (aMeets !== bMeets) aFirst = bMeets;
    else if (aStays !== bStays) aFirst = bStays;
    else if (first[ab] || first[ba]) {
      aFirst = first[ab] === 1;
      const goes = aFirst ? a : b,
        waits = aFirst ? b : a;
      const lost = stood[goes] > TURN_LOST_S && stood[waits] > LOOKS_AGAIN_S && stood[goes] >= stood[waits];
      if (lost || this.fitsBefore(waits, aFirst ? endB : endA, goes, aFirst ? toA : toB)) aFirst = !aFirst;
    } else {
      const aLate = this.passed(a, toA),
        bLate = this.passed(b, toB);
      aFirst = aLate !== bLate ? aLate : this.coach[b] ? stood[b] > TURN_LOST_S : this.arrives(a, toA) <= this.arrives(b, toB);
    }
    first[ab] = aFirst ? 1 : 0;
    first[ba] = aFirst ? 0 : 1;
    const waits = aFirst ? b : a;
    const free = Math.max(0, (aFirst ? toB : toA) - 1) * WAY_STEP_M;
    if (free >= this.free[waits]) return;
    this.free[waits] = free;
    this.by[waits] = this.coach[aFirst ? a : b] ? -1 : aFirst ? a : b;
  }

  /** Whether the car would have to stop in the other one's way, behind those ahead of it. */
  private stays(k: number, last: number): boolean {
    return this.stood[k] < STAYS_ANYWAY_S && last < WAY_STEPS - 1 && this.room[k] < (last + 1) * WAY_STEP_M;
  }

  /** In how many seconds it is there. */
  private arrives(k: number, steps: number): number {
    return (steps * WAY_STEP_M) / Math.max(SLOWEST_V, this.speed[k]);
  }

  /** Whether a car that stands is across before the other one comes. */
  private fitsBefore(k: number, last: number, other: number, steps: number): boolean {
    if (this.stood[k] < LOOKS_AGAIN_S) return false;
    const across = Math.sqrt(((last + 1) * WAY_STEP_M * 2) / PULL_AWAY);
    return (steps * WAY_STEP_M) / Math.max(SLOWEST_V, this.speed[other]) > across;
  }

  /** Whether the car is too near and too fast to stop before the other one's way. */
  private passed(k: number, steps: number): boolean {
    return this.speed[k] ** 2 / (2 * BRAKE) > (steps - 1) * WAY_STEP_M;
  }

  private touch(a: number, p: number, b: number, q: number, dx: number, dz: number): boolean {
    const { ways, half, wide } = this;
    const ax = ways[p + 2],
      az = ways[p + 3],
      bx = ways[q + 2],
      bz = ways[q + 3];
    const along = Math.abs(ax * bx + az * bz),
      cross = Math.abs(ax * bz - az * bx);
    return (
      Math.abs(dx * ax + dz * az) < half[a] + half[b] * along + wide[b] * cross &&
      Math.abs(dz * ax - dx * az) < wide[a] + half[b] * cross + wide[b] * along &&
      Math.abs(dx * bx + dz * bz) < half[b] + half[a] * along + wide[a] * cross &&
      Math.abs(dz * bx - dx * bz) < wide[b] + half[a] * cross + wide[a] * along
    );
  }
}
