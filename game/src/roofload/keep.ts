import { dayOf } from "../daily/clock";
import type { QuestData, WireState } from "../net/protocol";
import { OVERDUE_DAYS } from "./snow";
import { isNearCm, MAX_CM, MAX_PARTS, MAX_ROOFS } from "./wire";

export const ROOF_ROOM_ID = -1;
const HALF = 12;
const DIGITS = 2;
const ROSTER_LENGTH = 5;

/** What came off one roof on one day. */
export interface Cleared {
  roof: number;
  day: number;
  door: boolean;
  /** per part: how deep the snow was that came down, in centimetres, 0 when none did */
  fell: number[];
}

export interface KeptRoof {
  roof: number;
  /** the day the door was last dug free, 0 when never */
  door: number;
  /** per part: the day it was last cleared, 0 when never, and how deep the snow was */
  days: number[];
  fell: number[];
}

const within = (v: unknown, from: number, to: number): v is number => Number.isInteger(v) && (v as number) >= from && (v as number) <= to;
const isDay = (v: unknown): v is number => within(v, 1, 1e6);
const isDepth = (v: unknown): v is number => within(v, 0, MAX_CM);
const pack = (cm: readonly number[]): string => cm.map((n) => n.toString(36).padStart(DIGITS, "0")).join("");
export const noParts = (): number[] => new Array<number>(MAX_PARTS).fill(0);

/** Snow cleared longer ago than this has all come back. */
export const isRecent = (day: number, today: number): boolean => day > today - OVERDUE_DAYS;

export const rosterOf = (c: Cleared): QuestData => [c.roof, c.day, c.door ? 1 : 0, pack(c.fell.slice(0, HALF)), pack(c.fell.slice(HALF))];

export function readRoster(data: readonly unknown[]): Cleared | null {
  const [roof, day, door, ...halves] = data;
  if (!within(roof, 0, MAX_ROOFS - 1) || !isDay(day) || !within(door, 0, 1) || halves.length !== 2) return null;
  const fell: number[] = [];
  for (const half of halves) {
    if (typeof half !== "string" || half.length !== HALF * DIGITS) return null;
    for (let i = 0; i < half.length; i += DIGITS) fell.push(Number.parseInt(half.slice(i, i + DIGITS), 36));
  }
  return fell.every(isDepth) ? { roof, day, door: door === 1, fell } : null;
}

/** A player's own roster of a roof, which ends with the place of that roof: [...roster, xCm, zCm]. */
export function readTold(data: readonly unknown[]): (Cleared & { x: number; z: number }) | null {
  const [x, z, ...more] = data.slice(ROSTER_LENGTH);
  const c = readRoster(data.slice(0, ROSTER_LENGTH));
  return c && Number.isInteger(x) && Number.isInteger(z) && !more.length ? { ...c, x: (x as number) / 100, z: (z as number) / 100 } : null;
}

export function validTold(data: QuestData, state: WireState | null): boolean {
  const c = readTold(data);
  return !!c && isNearCm(state, c.x * 100, c.z * 100);
}

function readKept(v: Partial<KeptRoof> | null): KeptRoof | null {
  if (!v || !within(v.roof, 0, MAX_ROOFS - 1) || !within(v.door, 0, 1e6)) return null;
  const parts = (list: unknown, good: (n: unknown) => boolean): boolean => Array.isArray(list) && list.length === MAX_PARTS && list.every(good);
  return parts(v.days, (n) => within(n, 0, 1e6)) && parts(v.fell, isDepth) ? { roof: v.roof, door: v.door, days: v.days!, fell: v.fell! } : null;
}

/** When the snow last came off each roof, for players who join later. */
export class RoofKeep {
  private roofs: KeptRoof[] = [];

  load(saved: unknown): void {
    const { day, roofs } = (saved ?? {}) as { day?: unknown; roofs?: unknown };
    if (!Array.isArray(roofs)) return;
    this.roofs = [];
    if (day === undefined) this.roofs = roofs.map(readKept).filter((r) => r !== null);
    // saved by an older version, which kept one day
    else if (isDay(day))
      for (const r of roofs)
        if (
          r &&
          within(r.roof, 0, MAX_ROOFS - 1) &&
          typeof r.door === "boolean" &&
          Array.isArray(r.fell) &&
          r.fell.length === MAX_PARTS &&
          r.fell.every(isDepth)
        )
          this.put({ ...r, day });
  }

  save(): { roofs: KeptRoof[] } {
    return { roofs: this.roofs };
  }

  /** `data` has passed the check of its op. True when there is something new to save. */
  hear(op: string, data: readonly unknown[], now: number): boolean {
    const day = dayOf(now);
    if (op === "prog") {
      const c = readTold(data);
      return !!c && c.day <= day && isRecent(c.day, day) && this.put(c);
    }
    const [roof, part, cm] = data as number[];
    if (op === "done") return this.put({ roof, day, door: true, fell: [] });
    return this.clear(roof, part, day, cm);
  }

  clear(roof: number, part: number, day: number, cm: number): boolean {
    const r = this.of(roof);
    if (r.days[part] >= day) return false;
    r.days[part] = day;
    r.fell[part] = cm;
    return true;
  }

  put(c: Cleared): boolean {
    const r = this.of(c.roof);
    let news = c.door && r.door < c.day;
    if (news) r.door = c.day;
    c.fell.forEach((cm, part) => {
      if (cm && this.clear(c.roof, part, c.day, cm)) news = true;
    });
    return news;
  }

  known(roof: number): KeptRoof | undefined {
    return this.roofs.find((r) => r.roof === roof);
  }

  joinMarks(now: number): QuestData[] {
    const today = dayOf(now);
    const out: QuestData[] = [];
    for (const { roof, door, days, fell } of this.roofs)
      for (const day of [...new Set([...days, door])].sort((a, b) => a - b))
        if (day <= today && isRecent(day, today))
          out.push(rosterOf({ roof, day, door: door === day, fell: fell.map((cm, part) => (days[part] === day ? cm : 0)) }));
    return out;
  }

  private of(roof: number): KeptRoof {
    let r = this.known(roof);
    if (!r) this.roofs.push((r = { roof, door: 0, days: noParts(), fell: noParts() }));
    return r;
  }
}
