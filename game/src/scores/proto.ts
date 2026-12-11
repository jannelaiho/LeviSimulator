/**
 * Leaderboard limits, validation and wire types shared by the client (src/scores) and the worker
 * (worker/scores.ts). Pure TS like src/net/protocol.ts: no DOM, no Workers APIs.
 *
 * HTTP (worker/index.ts forwards /api/scores* to the one global `Scores` Durable Object):
 *   POST /api/scores?room=<room>            { nick, c, s: [[board, value, detail?], ...] }  -> SubmitReply
 *   GET  /api/scores/board?b=<id>&p=d|w|a&c=<char>                                           -> BoardReply
 *   GET  /api/scores/summary?c=<char>&room=<room>                                            -> SummaryReply
 * Every request carries X-Score-Key (random per browser, never shown); the server stores only a hash of
 * key + character id. Periods are cut on the server's clock in Lapland time (Europe/Helsinki): a day ends at
 * midnight, a week on Sunday night.
 * Live: when a board's #1 changes hands the rooms get ["F", "s", board, nick, value, period] on the game socket
 * (the room's existing Frostagram relay; Net.onScores).
 */
import { place } from "../place/index.ts";
import { cleanChat, cleanNick } from "../net/protocol";
import { boardOf, type BoardDef } from "./boards";

export { cleanNick };

export type Period = "d" | "w" | "a";
export const PERIODS: readonly Period[] = ["d", "w", "a"];
export const PERIOD_NAME: Record<Period, string> = { d: "Today", w: "This week", a: "All time" };

export const SCORES_KEEP = 100;
export const SCORES_TOP = 50;
export const SCORES_BATCH = 12;
export const SCORES_DETAIL_MAX = 28;
export const SCORES_BURST = 6;
export const SCORES_REFILL_MS = 5000;
export const SCORE_KEY_RE = /^[a-z0-9]{24,48}$/;
export const SCORE_CHAR_RE = /^[a-z0-9]{1,16}$/;

export function validScore(board: unknown, value: unknown): { def: BoardDef; value: number } | null {
  const def = boardOf(board);
  if (!def || typeof value !== "number" || !Number.isFinite(value)) return null;
  const k = 10 ** (def.digits ?? 0);
  const v = Math.round(value * k) / k;
  if (v < def.min || v > def.max) return null;
  return { def, value: v };
}

export const better = (def: BoardDef, a: number, b: number): boolean => (def.best === "max" ? a > b : a < b);

export function cleanDetail(raw: unknown): string {
  return [...cleanChat(raw)].slice(0, SCORES_DETAIL_MAX).join("");
}

/** "87.3 km/h", "412.5 kg", "2:07.4" (unit "time" = seconds shown as m:ss) */
export function fmtScore(def: BoardDef, v: number, unit = true): string {
  if (def.unit === "time") {
    const m = Math.floor(v / 60),
      s = v - m * 60;
    return `${m}:${s < 10 ? "0" : ""}${s.toFixed(def.digits ?? 0)}`;
  }
  const n = v.toFixed(def.digits ?? 0);
  return unit ? (def.unit.startsWith("/") ? n + def.unit : `${n} ${def.unit}`) : n;
}

const TZ = place.timeZone;
let fmt: Intl.DateTimeFormat | null = null;
/** Wall clock in Levi for a UTC ms timestamp. */
function local(ms: number): { y: number; mo: number; d: number; secs: number } {
  fmt ??= new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const p: Record<string, number> = {};
  for (const x of fmt.formatToParts(new Date(ms))) if (x.type !== "literal") p[x.type] = Number(x.value);
  return { y: p.year, mo: p.month, d: p.day, secs: (p.hour % 24) * 3600 + p.minute * 60 + p.second };
}
const p2 = (n: number) => String(n).padStart(2, "0");

export interface PeriodInfo {
  d: string;
  w: string;
  a: "a";
  /** ms until today / this week ends */
  dLeft: number;
  wLeft: number;
}

export function periodsAt(ms: number): PeriodInfo {
  const t = local(ms);
  const date = Date.UTC(t.y, t.mo - 1, t.d);
  const dow = (new Date(date).getUTCDay() + 6) % 7;
  const thu = date + (3 - dow) * 86_400_000;
  const wy = new Date(thu).getUTCFullYear();
  const week = 1 + Math.floor((thu - Date.UTC(wy, 0, 1)) / (7 * 86_400_000));
  const dLeft = (86_400 - t.secs) * 1000;
  return { d: `d${t.y}-${p2(t.mo)}-${p2(t.d)}`, w: `w${wy}-${p2(week)}`, a: "a", dLeft, wLeft: dLeft + (6 - dow) * 86_400_000 };
}

/** One row of a table: rank, nickname, value, detail, server ms, mine */
export type ScoreRow = [number, string, number, string, number, 0 | 1];

export interface BoardReply {
  board: string;
  period: Period;
  rows: ScoreRow[];
  me: { rank: number; value: number; detail: string } | null;
  total: number;
  /** ms until the period ends (0 for all time) */
  left: number;
  prev: [string, number] | null;
}

export interface SummaryReply {
  /** ms until today / this week ends */
  left: { d: number; w: number };
  boards: Record<string, { top: Partial<Record<Period, [string, number]>>; me: Partial<Record<Period, [number, number]>> }>;
}

export interface SubmitResult {
  b: string;
  ok: boolean;
  r?: Partial<Record<Period, number>>;
  up?: Period[];
  took?: Partial<Record<Period, string>>;
}
export interface SubmitReply {
  res: SubmitResult[];
}

export type ScorePush = ["s", string, string, number, Period];
