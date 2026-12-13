/**
 * Pure aggregation for the owner stats dashboard (worker/stats.ts): imports only the pure event-name list, no I/O, so the Node unit test
 * (tests/stats-unit.mjs) can load it directly. Everything here is an anonymous counter: no names, no IPs, no ids.
 */

import { place } from "../src/place/index.ts";
import { EVENT_KEYS } from "../src/telemetry/engage.ts";
import type { ErrReport } from "../src/telemetry/errors.ts";

export const LEN_EDGES_MIN = [1, 5, 15, 30, 60, 120] as const;
export const LEN_LABELS = ["<1m", "1–5m", "5–15m", "15–30m", "30–60m", "1–2h", "2h+"] as const;
export const MAP_CAP: Record<"dev" | "gfx" | "ver" | "f", number> = { dev: 8, gfx: 8, ver: 12, f: 64 };
export const ROOM_STALE_MS = 15 * 60_000;
export const HOURS_KEEP = 14 * 24;
export const DAYS_KEEP = 90;

export interface Agg {
  n: number;
  rc: number;
  /** peak concurrent players (max, never summed) */
  pk: number;
  /** finished-session seconds (sum) */
  sec: number;
  len: number[];
  dev: Record<string, number>;
  gfx: Record<string, number>;
  ver: Record<string, number>;
  f: Record<string, number>;
  rep: number;
}

export const emptyAgg = (): Agg => ({ n: 0, rc: 0, pk: 0, sec: 0, len: LEN_LABELS.map(() => 0), dev: {}, gfx: {}, ver: {}, f: {}, rep: 0 });

export function lenBucket(ms: number): number {
  const min = Math.max(0, ms) / 60_000;
  for (let i = 0; i < LEN_EDGES_MIN.length; i++) if (min < LEN_EDGES_MIN[i]) return i;
  return LEN_EDGES_MIN.length;
}

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.min(v, 1e9) : 0);

export function bump(m: Record<string, number>, k: string, n: number, cap: number): void {
  // the fixed engagement names never fall into "other" because clients chose the free-form keys first
  if (!(k in m) && !EVENT_KEYS.includes(k) && Object.keys(m).length >= cap) k = "other";
  m[k] = (m[k] ?? 0) + n;
}

/** dst += src (pk = max). src may come off the wire: everything is coerced and capped. */
export function mergeAgg(dst: Agg, src: Partial<Agg> | null | undefined): Agg {
  if (!src || typeof src !== "object") return dst;
  dst.n += num(src.n);
  dst.rc += num(src.rc);
  dst.pk = Math.max(dst.pk, num(src.pk));
  dst.sec += num(src.sec);
  dst.rep = (dst.rep ?? 0) + num(src.rep);
  if (Array.isArray(src.len)) for (let i = 0; i < dst.len.length; i++) dst.len[i] += num(src.len[i]);
  for (const k of ["dev", "gfx", "ver", "f"] as const) {
    const s = src[k];
    if (!s || typeof s !== "object") continue;
    for (const [key, v] of Object.entries(s)) if (/^[\w:.-]{1,40}$/.test(key) && num(v)) bump(dst[k], key, num(v), MAP_CAP[k]);
  }
  return dst;
}

export const hourKey = (ms: number): string => new Date(ms).toISOString().slice(0, 13).replace(/[-T]/g, "");
export const hourStart = (hk: string): number => Date.UTC(+hk.slice(0, 4), +hk.slice(4, 6) - 1, +hk.slice(6, 8), +hk.slice(8, 10));

const fiDay = new Intl.DateTimeFormat("en-CA", { timeZone: place.timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
export const dayKey = (ms: number): string => fiDay.format(new Date(ms));

export function onlineTotal(rooms: Record<string, [number, number]>, now: number): number {
  let t = 0;
  for (const [k, [on, at]] of Object.entries(rooms)) {
    if (now - at > ROOM_STALE_MS || on <= 0) delete rooms[k];
    else t += on;
  }
  return t;
}

export interface Report {
  room: string;
  on: number;
  pk: number;
  a: Partial<Agg>;
}

export interface Cur {
  hk: string;
  h: Agg;
  rooms: Record<string, [number, number]>;
}

export function applyReport(cur: Cur, r: Report, now: number): { hk: string; h: Agg } | null {
  let done: { hk: string; h: Agg } | null = null;
  const hk = hourKey(now);
  if (cur.hk !== hk) {
    if (cur.hk) done = { hk: cur.hk, h: cur.h };
    cur.hk = hk;
    cur.h = emptyAgg();
  }
  const on = Math.min(500, num(r.on));
  const others = onlineTotal(cur.rooms, now) - (cur.rooms[r.room]?.[0] ?? 0);
  if (on > 0) cur.rooms[r.room] = [on, now];
  else delete cur.rooms[r.room];
  mergeAgg(cur.h, { ...r.a, pk: 0, rep: 1 });
  cur.h.pk = Math.max(cur.h.pk, others + Math.max(on, Math.min(500, num(r.pk))));
  return done;
}

/** one row per Finnish day and report hash: count, last message, builds and device classes seen (capped maps) */
const ERR_ROWS_PER_DAY = 100;

export interface ErrRow {
  k: string;
  m: string;
  n: number;
  b: Record<string, number>;
  d: Record<string, number>;
}

/** pure: add n reports of r to a day's rows (a full day drops new hashes, never grows) */
export function addErr(rows: Record<string, ErrRow>, r: ErrReport, n: number): void {
  let row = rows[r.h];
  if (!row) {
    if (Object.keys(rows).length >= ERR_ROWS_PER_DAY) return;
    row = rows[r.h] = { k: r.k, m: r.m, n: 0, b: {}, d: {} };
  }
  row.n += n;
  row.m = r.m;
  bump(row.b, r.b, n, 4);
  bump(row.d, r.d, n, 4);
}

/**
 * Unique-player sketch (HyperLogLog, 1024 one-byte registers, about 3% error). A player's id is hashed once and only
 * folded into the registers, so the ledger holds counts of zeros, never an id, a hash or a per-player row.
 */
export const HLL_M = 1024;

/** a register update from a SHA-256 digest: slot = register * 64 + rank (leading zeros of the next 32 bits, plus one) */
export function hllSlot(d: Uint8Array): number {
  const reg = ((d[0] << 8) | d[1]) & (HLL_M - 1);
  const rest = ((d[2] << 24) | (d[3] << 16) | (d[4] << 8) | d[5]) >>> 0;
  return reg * 64 + (rest === 0 ? 33 : Math.clz32(rest) + 1);
}

/** apply wire slots (untrusted) to registers; returns whether any register grew */
export function hllAdd(regs: number[], slots: unknown): boolean {
  let grew = false;
  if (!Array.isArray(slots)) return false;
  for (const s of slots.slice(0, HLL_M)) {
    if (typeof s !== "number" || !Number.isInteger(s) || s < 0 || s >= HLL_M * 64) continue;
    const r = s >> 6;
    const rank = s & 63;
    if (rank >= 1 && rank <= 33 && rank > (regs[r] ?? 0)) {
      regs[r] = rank;
      grew = true;
    }
  }
  return grew;
}

export const hllEmpty = (): number[] => new Array<number>(HLL_M).fill(0);

/** dst = max(dst, src) per register */
export function hllMerge(dst: number[], src: number[] | null | undefined): number[] {
  if (Array.isArray(src)) for (let i = 0; i < HLL_M; i++) dst[i] = Math.max(dst[i], Math.min(33, Math.max(0, Math.floor(Number(src[i])) || 0)));
  return dst;
}

export function hllCount(regs: number[]): number {
  let sum = 0;
  let zeros = 0;
  for (let i = 0; i < HLL_M; i++) {
    sum += 2 ** -(regs[i] ?? 0);
    if (!regs[i]) zeros++;
  }
  const e = ((0.7213 / (1 + 1.079 / HLL_M)) * HLL_M * HLL_M) / sum;
  return Math.round(e <= 2.5 * HLL_M && zeros > 0 ? HLL_M * Math.log(HLL_M / zeros) : e);
}

/** a hello whose info carries the trailing opt-out flag (src/telemetry/optout.ts) is left out of the join counters and session length; players online, peak and feature event counts still include it */
export function helloOptOut(v: unknown): boolean {
  return Array.isArray(v) && v[4] === 1;
}
