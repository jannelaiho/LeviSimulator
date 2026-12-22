import type { SnowCannon } from "../world/props";
import type { HeapPlace } from "../world/snowHeaps";
import { validHeapMark } from "../net/protocol";
import { HEAP_ROOM_ID, heapMark, isSameCannon } from "./keep";
import type { HeapRecord } from "./rules";

export interface Standing {
  readonly record: HeapRecord;
  update(dt: number, viewH: number, x: number, z: number): void;
  dispose(): void;
}

export type HeapTimes = Pick<HeapRecord, "made" | "ready" | "until">;

export interface ShareDeps {
  cannons: readonly SnowCannon[];
  placeOf(c: SnowCannon): HeapPlace | null;
  build(h: HeapRecord): Standing;
  send(data: number[]): boolean;
  /** Another player's heap stands at my cannon in the room: mine takes its times, so all see the same. */
  adopt(times: HeapTimes): void;
}

const cm = (m: number): number => Math.round(m * 100);
const RETRY_S = 1;
/** Seconds in which a new room tells what it remembers, before I tell of my heap: its old times for mine then do not count as an answer. */
const JOIN_S = 3;
const SAME_MS = 2000;
const sameTimes = (a: HeapTimes, b: HeapTimes): boolean =>
  Math.abs(a.made - b.made) < SAME_MS && Math.abs(a.ready - b.ready) < SAME_MS && Math.abs(a.until - b.until) < SAME_MS;

export class SharedHeaps {
  private standing: { c: SnowCannon; heap: Standing }[] = [];
  private readonly places = new Map<SnowCannon, HeapPlace | null>();
  private mine: SnowCannon | null = null;
  private worked: SnowCannon | null = null;
  private waiting: HeapTimes | null = null;
  private untold = false;
  private retryT = 0;

  constructor(private readonly d: ShareDeps) {}

  at(x: number, z: number): SnowCannon | null {
    for (const c of this.d.cannons) if (isSameCannon(cm(c.x), cm(c.z), cm(x), cm(z))) return c;
    return null;
  }

  get count(): number {
    return this.standing.length;
  }

  has(c: SnowCannon): boolean {
    return !!this.heapAt(c);
  }

  growing(c: SnowCannon, now: number): boolean {
    const s = this.heapAt(c);
    return !!s && now < s.heap.record.ready;
  }

  /** A heap that another player makes at the cannon I am working on waits until I am done. */
  work(c: SnowCannon | null): void {
    const { worked, waiting } = this;
    this.waiting = null;
    this.worked = c && this.at(c.x, c.z);
    if (worked && waiting && worked !== this.mine) this.stand(worked, waiting);
  }

  hear(from: number, op: string, data: unknown[], now: number): void {
    const [x, z, ago, ready, until] = data as number[];
    if (from === HEAP_ROOM_ID && op === "mark" && data.length === 2) return this.goes(x / 100, z / 100);
    if (!validHeapMark(op, data as number[])) return;
    const c = this.at(x / 100, z / 100);
    if (!c || c.sprays) return;
    const times: HeapTimes = { made: now - ago * 1000, ready: now + ready * 1000, until: now + until * 1000 };
    if (c === this.mine) {
      if (from === HEAP_ROOM_ID && !this.untold) this.d.adopt(times);
    } else if (c === this.worked) this.waiting = times;
    else this.stand(c, times);
  }

  private goes(x: number, z: number): void {
    const c = this.at(x, z);
    if (!c) return;
    if (c === this.worked) this.waiting = null;
    this.drop(c);
  }

  private stand(c: SnowCannon, times: HeapTimes): void {
    const there = this.heapAt(c);
    if (there && sameTimes(there.heap.record, times)) return;
    this.drop(c);
    let place = this.places.get(c);
    if (place === undefined) {
      place = this.d.placeOf(c);
      this.places.set(c, place);
    }
    if (place) this.standing.push({ c, heap: this.d.build({ place, cannon: { x: c.x, z: c.z, yaw: c.yaw }, ...times }) });
  }

  setMine(h: HeapRecord | null): void {
    this.mine = h && this.at(h.cannon.x, h.cannon.z);
    this.untold = !!h;
    this.retryT = 0;
    if (this.mine) this.drop(this.mine);
  }

  /** A new room knows nothing of my heap, and tells me of its own. */
  joined(resumed: boolean): void {
    this.untold = !!this.mine;
    this.retryT = JOIN_S;
    if (!resumed) this.clear();
  }

  update(dt: number, viewH: number, x: number, z: number, mine: HeapRecord | null, online: boolean, now: number): void {
    for (let i = this.standing.length - 1; i >= 0; i--) {
      const { c, heap } = this.standing[i];
      if (now >= heap.record.until) this.drop(c);
      else heap.update(dt, viewH, x, z);
    }
    if (!this.untold || !mine || !online) return;
    this.retryT -= dt;
    if (this.retryT > 0) return;
    this.retryT = RETRY_S;
    const { cannon, made, ready, until } = mine;
    this.untold = !this.d.send(heapMark({ x: cm(cannon.x), z: cm(cannon.z), made, ready, until }, now));
  }

  clear(): void {
    this.waiting = null;
    for (const s of this.standing) s.heap.dispose();
    this.standing = [];
  }

  private heapAt(c: SnowCannon): { c: SnowCannon; heap: Standing } | undefined {
    for (const s of this.standing) if (s.c.x === c.x && s.c.z === c.z) return s;
    return undefined;
  }

  private drop(c: SnowCannon): void {
    const i = this.standing.findIndex((s) => s.c === c);
    if (i >= 0) this.standing.splice(i, 1)[0].heap.dispose();
  }
}
