import { fmtTime } from "../ghost/model";
import { ordinal, rank, type Race } from "./model";

export interface RaceResult {
  day: number;
  course: string;
  name: string;
  place: number;
  of: number;
  time: number;
  villagers?: true;
}

const KEY = "levi.race.results.";
export const KEEP = 30;

export function resultOf(r: Race, day: number, name: string): RaceResult | null {
  const t = r.me.time;
  if (t === null || r.me.out || r.racers.length < 2) return null;
  const res: RaceResult = { day, course: r.course, name, place: rank(r.racers).indexOf(r.me) + 1, of: r.racers.length, time: t };
  if (r.solo) res.villagers = true;
  return res;
}

export function cleanResults(v: unknown): RaceResult[] {
  if (!Array.isArray(v)) return [];
  const out: RaceResult[] = [];
  for (const o of v as Partial<Record<keyof RaceResult, unknown>>[]) {
    if (!o || typeof o !== "object") continue;
    const { day, course, name, place, of, time, villagers } = o;
    const n = (x: unknown, lo: number, hi: number): x is number => typeof x === "number" && Number.isFinite(x) && x >= lo && x <= hi;
    if (!n(day, 1, 1e6) || typeof course !== "string" || typeof name !== "string" || !n(place, 1, 99) || !n(of, 2, 99) || !n(time, 0, 1e5) || place > of)
      continue;
    out.push({ day, course: course.slice(0, 80), name: name.slice(0, 80), place, of, time, ...(villagers === true ? { villagers } : {}) });
  }
  return out.slice(-KEEP);
}

export function loadResults(char: string): RaceResult[] {
  try {
    return cleanResults(JSON.parse(localStorage.getItem(KEY + char) ?? "[]"));
  } catch {
    return [];
  }
}

export function addResult(char: string, r: RaceResult): void {
  try {
    localStorage.setItem(KEY + char, JSON.stringify([...loadResults(char), r].slice(-KEEP)));
  } catch {}
}

export function raceRow(list: readonly RaceResult[]): { value: string; label: string } | null {
  if (!list.length) return null;
  const best = list.reduce((a, b) => (b.place / b.of < a.place / a.of || (b.place / b.of === a.place / a.of && b.time < a.time) ? b : a));
  if (list.length === 1) return { value: `${ordinal(best.place)} of ${best.of}`, label: `race · ${best.name} ${fmtTime(best.time)}` };
  return { value: String(list.length), label: `races · best ${ordinal(best.place)} of ${best.of}` };
}
