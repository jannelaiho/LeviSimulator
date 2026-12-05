/**
 * (stats) Pure aggregation for the owner stats dashboard (worker/stats.ts): no imports, no I/O, so the Node unit test
 * (tests/stats-unit.mjs) can load it directly. Everything here is an anonymous counter: no names, no IPs, no ids.
 */

/** session length bucket upper bounds in minutes (last bucket = 120 min and longer) */
export const LEN_EDGES_MIN = [1, 5, 15, 30, 60, 120] as const;
export const LEN_LABELS = ["<1m", "1–5m", "5–15m", "15–30m", "30–60m", "1–2h", "2h+"] as const;
/** distinct keys kept per map in one row (more fold into "other"): a client can't grow a row without bound */
export const MAP_CAP: Record<"dev" | "gfx" | "ver" | "f", number> = { dev: 8, gfx: 8, ver: 12, f: 64 };
/** a room that has not reported for this long no longer counts as online (players idle the whole time: see stats.ts) */
export const ROOM_STALE_MS = 15 * 60_000;
export const HOURS_KEEP = 14 * 24;
export const DAYS_KEEP = 90;

/** one hour, one day, or one room's pending delta */
export interface Agg {
  /** connections accepted (hellos) */
  n: number;
  /** of those, reconnects of a page session seen moments ago (so n − rc ≈ sessions) */
  rc: number;
  /** peak concurrent players (max, never summed) */
  pk: number;
  /** finished-session seconds (sum) */
  sec: number;
  /** finished sessions by length bucket (LEN_LABELS) */
  len: number[];
  /** new sessions by device: desktop / tablet / phone / unknown */
  dev: Record<string, number>;
  /** new sessions by graphics tier: low / medium / high / unknown */
  gfx: Record<string, number>;
  /** new sessions by client build id */
  ver: Record<string, number>;
  /** feature / error counters by name */
  f: Record<string, number>;
  /** reports received by the stats instance (= storage writes, roughly) */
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
  if (!(k in m) && Object.keys(m).length >= cap) k = "other";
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
    for (const [key, v] of Object.entries(s)) if (/^[\w:.\-]{1,40}$/.test(key) && num(v)) bump(dst[k], key, num(v), MAP_CAP[k]);
  }
  return dst;
}

/** "2026120613" (UTC hour) */
export const hourKey = (ms: number): string => new Date(ms).toISOString().slice(0, 13).replace(/[-T]/g, "");
export const hourStart = (hk: string): number => Date.UTC(+hk.slice(0, 4), +hk.slice(4, 6) - 1, +hk.slice(6, 8), +hk.slice(8, 10));

const fiDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Helsinki", year: "numeric", month: "2-digit", day: "2-digit" });
/** "2026-12-06": the day in Finland (the game's home) that this moment belongs to */
export const dayKey = (ms: number): string => fiDay.format(new Date(ms));

/** sum of the fresh rooms' online counts; drops stale rooms from the map */
export function onlineTotal(rooms: Record<string, [number, number]>, now: number): number {
  let t = 0;
  for (const [k, [on, at]] of Object.entries(rooms)) {
    if (now - at > ROOM_STALE_MS || on <= 0) delete rooms[k];
    else t += on;
  }
  return t;
}

/** What a room sends: its name, players online now, the most online since the last report, and the counter delta. */
export interface Report {
  room: string;
  on: number;
  pk: number;
  a: Partial<Agg>;
}

/** The stats instance's working state (one storage row "cur"). */
export interface Cur {
  hk: string;
  h: Agg;
  rooms: Record<string, [number, number]>;
}

/**
 * Apply one report. Returns the finished hour (to be stored as its own row and folded into its day) when the hour
 * rolled over, else null.
 */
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
