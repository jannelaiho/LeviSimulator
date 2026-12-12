/**
 * What a player's finished live races leave behind: one line per race, kept on the device per character. The day recap
 * counts the day's races from it and the Kunniataulu phone app lists the latest ones. Pure helpers plus the small
 * localStorage store, so the rules can be unit tested without a browser.
 */
import { fmtTime } from "../ghost/model";
import { ordinal, rank, type Race } from "./model";

export interface RaceResult {
  /** the in-game day the race finished on */
  day: number;
  /** course id and name as the race saw them */
  course: string;
  name: string;
  /** 1-based finishing place among the racers, and how many raced */
  place: number;
  of: number;
  /** seconds, start penalty included */
  time: number;
}

const KEY = "levi.race.results.";
/** the phone app lists the latest ones; older ones add nothing a player reads */
export const KEEP = 30;

/** The result of a race that ended with this player's finish, or null when they were out or raced alone. */
export function resultOf(r: Race, day: number, name: string): RaceResult | null {
  const t = r.me.time;
  if (t === null || r.me.out || r.racers.length < 2) return null;
  return { day, course: r.course, name, place: rank(r.racers).indexOf(r.me) + 1, of: r.racers.length, time: t };
}

export function cleanResults(v: unknown): RaceResult[] {
  if (!Array.isArray(v)) return [];
  const out: RaceResult[] = [];
  for (const o of v as Partial<Record<keyof RaceResult, unknown>>[]) {
    if (!o || typeof o !== "object") continue;
    const { day, course, name, place, of, time } = o;
    const n = (x: unknown, lo: number, hi: number): x is number => typeof x === "number" && Number.isFinite(x) && x >= lo && x <= hi;
    if (!n(day, 1, 1e6) || typeof course !== "string" || typeof name !== "string" || !n(place, 1, 99) || !n(of, 2, 99) || !n(time, 0, 1e5) || place > of)
      continue;
    out.push({ day, course: course.slice(0, 80), name: name.slice(0, 80), place, of, time });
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

/** One recap row for the day's races: the one race, or the count with the best placing. Null when there were none. */
export function raceRow(list: readonly RaceResult[]): { value: string; label: string } | null {
  if (!list.length) return null;
  const best = list.reduce((a, b) => (b.place / b.of < a.place / a.of || (b.place / b.of === a.place / a.of && b.time < a.time) ? b : a));
  if (list.length === 1) return { value: `${ordinal(best.place)} of ${best.of}`, label: `race · ${best.name} ${fmtTime(best.time)}` };
  return { value: String(list.length), label: `races · best ${ordinal(best.place)} of ${best.of}` };
}
