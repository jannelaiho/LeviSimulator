/**
 * The avanto record: the longest stay in the ice hole is a Kunniataulu board (today and all time), the sauna shows
 * the record on the ice hole's prompt, and climbing out is a wobbly, steaming moment worth a Frostagram snap.
 * Pure helpers, no DOM: avanto.feature.ts does the fetching and the effects.
 */
import type { ScoreRow } from "../scores/proto";

export const AVANTO_BOARD = "town.avanto";
/** seconds the legs wobble after climbing out, and how fast they carry the player meanwhile */
export const WOBBLE_S = 6;
export const WOBBLE_PACE = 0.5;
/** seconds the sauna steams after a climb-out, and how long a snap still counts as the steaming climb-out */
export const STEAM_S = 5;
export const PHOTO_S = 25;
/** how long the climb-out line stays on the prompt line */
export const LINE_S = 7;
/** a fetched record is reused this long (seconds) */
export const FRESH_S = 60;

export interface Held {
  nick: string;
  value: number;
}

export interface Records {
  today: Held | null;
  all: Held | null;
}

/** "47.3 s", "1:12.4" */
export function stay(t: number): string {
  if (t < 60) return `${t.toFixed(1)} s`;
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s < 10 ? "0" : ""}${s.toFixed(1)}`;
}

/** the leader of a board reply, or null for an empty or malformed one */
export function leader(rows: readonly ScoreRow[] | undefined): Held | null {
  const r = rows?.[0];
  return r && typeof r[1] === "string" && typeof r[2] === "number" && Number.isFinite(r[2]) ? { nick: r[1], value: r[2] } : null;
}

const who = (h: Held): string => `${h.nick} ${stay(h.value)}`;

/** the ice hole's prompt line: the dare, with the record when there is one (the all-time one when today has none) */
export function holeLabel(r: Records | null): string {
  const base = "Take the dare: stay in the ice hole";
  if (!r || (!r.today && !r.all)) return base;
  if (r.today && r.all && r.today.nick !== r.all.nick) return `${base} (today ${who(r.today)}, record ${who(r.all)})`;
  return r.today ? `${base} (record today ${who(r.today)})` : `${base} (record ${who(r.all!)})`;
}

const LEGS = ["Your legs have left the group chat.", "You walk like a newborn reindeer.", "Your knees are on strike.", "You steam like a kettle."];

/** what the prompt line says right after climbing out: the stay, and how it stands against the record */
export function climbLine(t: number, r: Records | null, pick: number): string {
  const all = r?.all;
  const day = r?.today;
  const rec = all && t > all.value ? "A new record!" : day && t > day.value ? `Best today, beating ${day.nick}.` : "";
  return `Out after ${stay(t)}. ${rec || LEGS[pick % LEGS.length]}`;
}

/** a snap this soon after climbing out (steaming, wobbling) catches the steam-cloud moment */
export function steamy(outAt: number, now: number): boolean {
  return outAt > 0 && now >= outAt && now - outAt <= PHOTO_S;
}

/** the camera roll while the legs wobble, in radians, fading out over WOBBLE_S */
export function wobbleRoll(left: number, clock: number): number {
  return left <= 0 ? 0 : Math.sin(clock * 5.3) * 0.035 * Math.min(1, left / 2);
}

/** the player's own stay in tenths: a joiner's clock is the host's, which ran `lateBy` s before they went in */
export function ownStay(t: number, lateBy: number): number {
  return Math.round(Math.max(0, t - lateBy) * 10) / 10;
}
