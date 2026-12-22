import { dayOf } from "../daily/clock";
import type { QuestData } from "../net/protocol";
import { MAX_CM, MAX_PARTS, MAX_ROOFS } from "./wire";

export const ROOF_ROOM_ID = -1;
const HALF = 12;
const DIGITS = 2;

export interface KeptRoof {
  roof: number;
  door: boolean;
  /** per part: how deep the snow was that came down, in centimetres, 0 when it is still up there */
  fell: number[];
}

const within = (v: unknown, from: number, to: number): v is number => Number.isInteger(v) && (v as number) >= from && (v as number) <= to;
const pack = (cm: readonly number[]): string => cm.map((n) => n.toString(36).padStart(DIGITS, "0")).join("");
const newRoof = (roof: number): KeptRoof => ({ roof, door: false, fell: new Array<number>(MAX_PARTS).fill(0) });

const rosterOf = (r: KeptRoof, day: number): QuestData => [r.roof, day, r.door ? 1 : 0, pack(r.fell.slice(0, HALF)), pack(r.fell.slice(HALF))];

export function readRoster(data: readonly unknown[]): (KeptRoof & { day: number }) | null {
  const [roof, day, door, ...halves] = data;
  if (!within(roof, 0, MAX_ROOFS - 1) || !within(day, 1, 1e6) || !within(door, 0, 1) || halves.length !== 2) return null;
  const fell: number[] = [];
  for (const half of halves) {
    if (typeof half !== "string" || half.length !== HALF * DIGITS) return null;
    for (let i = 0; i < half.length; i += DIGITS) fell.push(Number.parseInt(half.slice(i, i + DIGITS), 36));
  }
  return fell.every((cm) => within(cm, 0, MAX_CM)) ? { roof, day, door: door === 1, fell } : null;
}

/** What came off the roofs today, for players who join later. */
export class RoofKeep {
  private day = 0;
  private roofs: KeptRoof[] = [];

  load(saved: unknown): void {
    const { day, roofs } = (saved ?? {}) as { day?: unknown; roofs?: unknown };
    if (!within(day, 1, 1e6) || !Array.isArray(roofs)) return;
    this.day = day;
    this.roofs = roofs.filter(
      (r) =>
        r &&
        within(r.roof, 0, MAX_ROOFS - 1) &&
        typeof r.door === "boolean" &&
        Array.isArray(r.fell) &&
        r.fell.length === MAX_PARTS &&
        r.fell.every((cm: unknown) => within(cm, 0, MAX_CM)),
    );
  }

  save(): { day: number; roofs: KeptRoof[] } {
    return { day: this.day, roofs: this.roofs };
  }

  /** `data` has passed validRoof. True when there is something new to save. */
  hear(op: string, data: readonly unknown[], now: number): boolean {
    this.turn(now);
    const [roof, part, cm] = data as number[];
    let r = this.roofs.find((q) => q.roof === roof);
    if (!r) this.roofs.push((r = newRoof(roof)));
    if (op === "done") {
      if (r.door) return false;
      r.door = true;
      return true;
    }
    if (r.fell[part]) return false;
    r.fell[part] = cm;
    return true;
  }

  joinMarks(now: number): QuestData[] {
    this.turn(now);
    return this.roofs.map((r) => rosterOf(r, this.day));
  }

  private turn(now: number): void {
    const day = dayOf(now);
    if (day === this.day) return;
    this.day = day;
    this.roofs = [];
  }
}
