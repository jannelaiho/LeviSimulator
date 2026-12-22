export const HEAP_ROOM_ID = -1;
export const HEAP_ROOM_CAP = 12;
const SAME_CM = 100;
const SAME_MS = 3000;

export interface KeptHeap {
  who: string;
  x: number;
  z: number;
  made: number;
  ready: number;
  until: number;
}

const seconds = (ms: number): number => Math.round(ms / 1000);
export const isSameCannon = (ax: number, az: number, bx: number, bz: number): boolean => Math.hypot(ax - bx, az - bz) < SAME_CM;
export const heapMark = (h: Omit<KeptHeap, "who">, now: number): number[] => [
  h.x,
  h.z,
  Math.max(0, seconds(now - h.made)),
  seconds(h.ready - now),
  Math.max(1, seconds(h.until - now)),
];

export class HeapKeep {
  list: KeptHeap[] = [];

  load(saved: unknown): void {
    if (!Array.isArray(saved)) return;
    this.list = saved.filter((h) => h && typeof h.who === "string" && [h.x, h.z, h.made, h.ready, h.until].every(Number.isFinite)).slice(-HEAP_ROOM_CAP);
  }

  /** `mark` has passed validHeapMark. `gone` are the marks that take heaps away, `kept` the one that stands at that cannon already. */
  hear(who: string, mark: readonly unknown[], now: number): { relay: boolean; gone: number[][]; kept?: number[] } {
    const [x, z, ago, ready, until] = mark as number[];
    const h: KeptHeap = { who, x, z, made: now - ago * 1000, ready: now + ready * 1000, until: now + until * 1000 };
    this.sweep(now);
    const there = this.list.find((k) => isSameCannon(k.x, k.z, x, z));
    if (there && there.who !== who) return { relay: false, gone: [], kept: heapMark(there, now) };
    if (there && Math.abs(there.ready - h.ready) < SAME_MS && Math.abs(there.until - h.until) < SAME_MS) return { relay: false, gone: [] };
    const stays = this.list.filter((k) => k.who !== who);
    const gone = this.list.filter((k) => k.who === who && k !== there);
    while (stays.length >= HEAP_ROOM_CAP) gone.push(stays.shift() as KeptHeap);
    this.list = [...stays, h];
    return { relay: true, gone: gone.map((k) => [k.x, k.z]) };
  }

  joinMarks(now: number): number[][] {
    this.sweep(now);
    return this.list.map((h) => heapMark(h, now));
  }

  private sweep(now: number): void {
    this.list = this.list.filter((h) => h.until > now);
  }
}
