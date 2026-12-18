import type { ScoreRow } from "../scores/proto";

export const AVANTO_BOARD = "town.avanto";
export const WOBBLE_S = 6;
export const WOBBLE_PACE = 0.5;
export const STEAM_S = 5;
export const PHOTO_S = 25;
export const LINE_S = 7;
export const FRESH_S = 60;

export interface Held {
  nick: string;
  value: number;
}

export interface Records {
  today: Held | null;
  all: Held | null;
}

export function stay(t: number): string {
  if (t < 60) return `${t.toFixed(1)} s`;
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s < 10 ? "0" : ""}${s.toFixed(1)}`;
}

export function leader(rows: readonly ScoreRow[] | undefined): Held | null {
  const r = rows?.[0];
  return r && typeof r[1] === "string" && typeof r[2] === "number" && Number.isFinite(r[2]) ? { nick: r[1], value: r[2] } : null;
}

const who = (h: Held): string => `${h.nick} ${stay(h.value)}`;

export function holeLabel(r: Records | null): string {
  const base = "Take the dare: stay in the ice hole";
  if (!r || (!r.today && !r.all)) return base;
  if (r.today && r.all && r.today.nick !== r.all.nick) return `${base} (today ${who(r.today)}, record ${who(r.all)})`;
  return r.today ? `${base} (record today ${who(r.today)})` : `${base} (record ${who(r.all!)})`;
}

const LEGS = ["Your legs have left the group chat.", "You walk like a newborn reindeer.", "Your knees are on strike.", "You steam like a kettle."];

export function climbLine(t: number, r: Records | null, pick: number): string {
  const all = r?.all;
  const day = r?.today;
  const rec = all && t > all.value ? "A new record!" : day && t > day.value ? `Best today, beating ${day.nick}.` : "";
  return `Out after ${stay(t)}. ${rec || LEGS[pick % LEGS.length]}`;
}

export function steamy(outAt: number, now: number): boolean {
  return outAt > 0 && now >= outAt && now - outAt <= PHOTO_S;
}

export function wobbleRoll(left: number, clock: number): number {
  return left <= 0 ? 0 : Math.sin(clock * 5.3) * 0.035 * Math.min(1, left / 2);
}

export function ownStay(t: number, lateBy: number): number {
  return Math.round(Math.max(0, t - lateBy) * 10) / 10;
}
