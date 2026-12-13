/**
 * Private owner dashboard: anonymous aggregate counters, GET /api/stats (JSON) and GET /stats (page).
 *
 * Off unless the worker secret STATS_KEY is set (`npx wrangler secret put STATS_KEY`): without it rooms collect
 * nothing, send nothing, and both routes answer 404.
 *
 * Collection: each Room keeps a pending counter delta in memory (StatsPend) and sends it, fire-and-forget, to ONE
 * ledger Room instance named "~stats" (cleanRoom() can never produce it, so no player can join it; same trick as
 * "~voice-budget"), at most once a minute (plus when the room empties / its first player arrives, at least 5 s
 * apart). The ledger keeps one working row ("cur": this hour + per-room online counts), one row per finished UTC
 * hour (14 days) and one per Finnish day (90 days). Nothing here can break a room: every call is try/catch'd and
 * never awaited by game code.
 *
 * What is collected (counts only; no IPs, nicknames, chat text, tokens, cookies or per-player rows):
 *   connections, reconnects, peak concurrent players, finished-session seconds + length buckets,
 *   device class (desktop/tablet/phone), graphics tier, client build id, feature/error event counts,
 *   per-room online count (room names are the public ?room= names players typed).
 */
import {
  emptyAgg,
  addErr,
  type ErrRow,
  bump,
  MAP_CAP,
  lenBucket,
  applyReport,
  mergeAgg,
  hourKey,
  hourStart,
  dayKey,
  onlineTotal,
  HOURS_KEEP,
  DAYS_KEEP,
  LEN_LABELS,
  type Agg,
  type Cur,
  type Report,
  hllAdd,
  hllCount,
  hllEmpty,
  hllMerge,
  hllSlot,
} from "./statsAgg";
import { VOICE_DAY_GB, VOICE_MONTH_GB, type BudgetState } from "../src/voice/proto";
import { parseEvents, parseUid } from "../src/telemetry/engage";
import { place } from "../src/place";
import { parseErrors, type ErrReport } from "../src/telemetry/errors";
import STATS_PAGE from "./stats.html";

export const STATS_ROOM = "~stats";
export const STATS_EV_ROOM = "~ev";
export const STATS_BUDGET_ROOM = "~voice-budget";
const REPORT_MIN_MS = 60_000;
const FORCED_MIN_MS = 1_000;
const HEARTBEAT_MS = 5 * 60_000;

export interface StatsEnv {
  ROOMS: DurableObjectNamespace;
  STATS_KEY?: string;
  VOICE_MONTH_GB?: string;
  VOICE_DAY_GB?: string;
}

export function helloInfo(v: unknown): { dev: string; gfx: string; ver: string } {
  if (!Array.isArray(v)) return { dev: "unknown", gfx: "unknown", ver: "unknown" };
  const dev = v[1] === 1 ? "phone" : v[0] === 1 ? "tablet" : v[0] === 0 ? "desktop" : "unknown";
  const gfx = v[2] === 0 ? "low" : v[2] === 1 ? "medium" : v[2] === 2 ? "high" : "unknown";
  const ver = typeof v[3] === "string" && /^[\w.-]{1,16}$/.test(v[3]) ? v[3] : "unknown";
  return { dev, gfx, ver };
}

export interface StatsSnap {
  a: Agg;
  d: boolean;
  l: number;
  o: number;
  p: number;
}

export class StatsPend {
  private a: Agg = emptyAgg();
  private dirty = false;
  private last = 0;
  private lastOn = 0;
  private pk = 0;
  /** page-session tokens that left lately (tok -> ms), to tell a reconnect from a new session; memory only */
  private recent = new Map<string, number>();
  private retry: ReturnType<typeof setTimeout> | null = null;
  private env: StatsEnv;
  private ctx: DurableObjectState;
  onChange: () => void = () => {};

  constructor(env: StatsEnv, ctx: DurableObjectState) {
    this.env = env;
    this.ctx = ctx;
  }

  snapshot(): StatsSnap {
    return { a: this.a, d: this.dirty, l: this.last, o: this.lastOn, p: this.pk };
  }

  restore(s: StatsSnap | undefined): void {
    if (!s || typeof s !== "object" || !s.a) return;
    try {
      this.a = mergeAgg(emptyAgg(), s.a);
      this.a.pk = 0;
      this.dirty = !!s.d;
      this.last = Number(s.l) || 0;
      this.lastOn = Number(s.o) || 0;
      this.pk = Number(s.p) || 0;
    } catch {}
  }

  private get on(): boolean {
    return !!this.env.STATS_KEY;
  }

  f(k: string, n = 1): void {
    if (!this.on) return;
    try {
      bump(this.a.f, k, n, MAP_CAP.f);
      this.dirty = true;
      this.onChange();
    } catch {
      /* never matters */
    }
  }

  join(info: unknown, tok: string | undefined, ghost: boolean): void {
    if (!this.on) return;
    try {
      const now = Date.now();
      const left = tok ? this.recent.get(tok) : undefined;
      if (tok) this.recent.delete(tok);
      this.a.n++;
      this.dirty = true;
      if (ghost || (left !== undefined && now - left < 180_000)) this.a.rc++;
      else {
        const i = helloInfo(info);
        bump(this.a.dev, i.dev, 1, MAP_CAP.dev);
        bump(this.a.gfx, i.gfx, 1, MAP_CAP.gfx);
        bump(this.a.ver, i.ver, 1, MAP_CAP.ver);
      }
      this.onChange();
    } catch {
      /* never matters */
    }
  }

  leave(jt: number | undefined, tok: string | undefined): void {
    if (!this.on) return;
    try {
      const now = Date.now();
      if (tok) {
        this.recent.set(tok, now);
        if (this.recent.size > 100) for (const [k, t] of this.recent) if (now - t > 180_000 || this.recent.size > 100) this.recent.delete(k);
      }
      if (!jt || jt > now) return;
      const ms = now - jt;
      this.a.sec += Math.round(ms / 1000);
      this.a.len[lenBucket(ms)]++;
      this.dirty = true;
      this.onChange();
    } catch {
      /* never matters */
    }
  }

  tick(room: string, online: number, force = false): void {
    if (!this.on || !room) return;
    try {
      const now = Date.now();
      this.pk = Math.max(this.pk, online);
      const since = now - this.last;
      const changed = this.dirty || online !== this.lastOn;
      if (force && since < FORCED_MIN_MS) {
        if (!this.retry) this.retry = setTimeout(() => ((this.retry = null), this.tick(room, 0, true)), FORCED_MIN_MS - since + 50);
        return;
      }
      const due = force || (changed && since >= REPORT_MIN_MS) || (online > 0 && since >= HEARTBEAT_MS);
      if (!due || (!changed && !online)) return;
      const r: Report = { room, on: online, pk: this.pk, a: this.a };
      this.a = emptyAgg();
      this.dirty = false;
      this.last = now;
      this.lastOn = online;
      this.pk = online;
      this.onChange();
      const stub = this.env.ROOMS.get(this.env.ROOMS.idFromName(STATS_ROOM));
      this.ctx.waitUntil(
        stub.fetch("https://stats/stats-add", { method: "POST", body: JSON.stringify(r) }).then(
          (res) => void res.body?.cancel().catch(() => {}),
          () => {},
        ),
      );
    } catch {
      /* stats never break a room */
    }
  }
}

const H = "h:";
const D = "d:";

export async function statsAdd(storage: DurableObjectStorage, req: Request): Promise<Response> {
  let r: Report;
  try {
    r = (await req.json()) as Report;
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!r || typeof r.room !== "string" || !(r.room === STATS_EV_ROOM || /^[a-z0-9][a-z0-9-]{0,31}$/.test(r.room))) return new Response(null, { status: 400 });
  // from here on only storage awaits: the input gate keeps this read-modify-write atomic
  const now = Date.now();
  const cur: Cur = (await storage.get<Cur>("cur")) ?? { hk: "", h: emptyAgg(), rooms: {} };
  const done = applyReport(cur, r, now);
  if (done) {
    const day = D + dayKey(hourStart(done.hk));
    const d = mergeAgg((await storage.get<Agg>(day)) ?? emptyAgg(), done.h);
    await storage.put({ [H + done.hk]: done.h, [day]: d, cur });
    await prune(storage, now);
  } else await storage.put("cur", cur);
  return new Response(null, { status: 204 });
}

async function prune(storage: DurableObjectStorage, now: number): Promise<void> {
  for (const [p, cut] of [
    [H, H + hourKey(now - HOURS_KEEP * 3600_000)],
    [D, D + dayKey(now - DAYS_KEEP * 86_400_000)],
  ] as const) {
    const old = [...(await storage.list({ prefix: p, end: cut, limit: 128 })).keys()];
    if (old.length) await storage.delete(old);
  }
}

export async function statsGet(storage: DurableObjectStorage): Promise<Response> {
  const now = Date.now();
  const cur: Cur = (await storage.get<Cur>("cur")) ?? { hk: "", h: emptyAgg(), rooms: {} };
  const rooms = { ...cur.rooms };
  const online = onlineTotal(rooms, now);
  const hours: (Agg & { t: number })[] = [];
  for (const [k, v] of await storage.list<Agg>({ prefix: H })) hours.push({ ...v, t: hourStart(k.slice(2)) });
  const days = new Map<string, Agg>();
  for (const [k, v] of await storage.list<Agg>({ prefix: D })) days.set(k.slice(2), v);
  if (cur.hk) {
    hours.push({ ...cur.h, t: hourStart(cur.hk) });
    const dk = dayKey(hourStart(cur.hk));
    days.set(dk, mergeAgg(mergeAgg(emptyAgg(), days.get(dk)), cur.h));
  }
  return Response.json({
    t: now,
    online,
    rooms: Object.entries(rooms)
      .map(([room, [on, at]]) => ({ room, on, ago: Math.round((now - at) / 1000) }))
      .sort((a, b) => b.on - a.on),
    hours: hours.sort((a, b) => a.t - b.t),
    days: [...days].map(([day, v]) => ({ ...v, day })).sort((a, b) => (a.day < b.day ? -1 : 1)),
    lenLabels: LEN_LABELS,
    uniq: await uniqGet(storage, now),
    errors: await errTop(storage),
    feedback: await fbList(storage),
  });
}

export async function statsVoice(storage: DurableObjectStorage, env: StatsEnv): Promise<Response> {
  const st = (await storage.get<BudgetState>("voiceBudget")) ?? { days: {} };
  const now = Date.now();
  const today = new Date(now).toISOString().slice(0, 10);
  const cut = new Date(now - 29 * 86_400_000).toISOString().slice(0, 10);
  let month = 0;
  for (const [k, v] of Object.entries(st.days ?? {})) if (k >= cut) month += v;
  return Response.json({
    enabled: true,
    estMonth: month,
    estDay: st.days?.[today] ?? 0,
    realMonth: st.real ?? null,
    realDay: st.realDay ?? null,
    realT: st.realT ?? null,
    capMonth: Math.min(Number(env.VOICE_MONTH_GB) > 0 ? Number(env.VOICE_MONTH_GB) : VOICE_MONTH_GB, 950) * 1e9,
    capDay: Math.min(Number(env.VOICE_DAY_GB) > 0 ? Number(env.VOICE_DAY_GB) : VOICE_DAY_GB, 950) * 1e9,
  });
}

/**
 * POST /api/ev: the client's anonymous counters, either {"e":[names]} (first steps and returns, src/telemetry/engage.ts)
 * or {"x":[reports]} (client errors, src/telemetry/errors.ts). Only fixed names and re-cleaned short reports are
 * kept. Anyone can call it, so a request never costs a ledger write of its own: it is added up in this isolate and
 * flushed as ONE ledger call EV_FLUSH_MS later (a waitUntil timer, so a quiet spell doesn't strand the last events),
 * which bounds the cost whatever is sent. Each client address gets EV_PER_MIN requests a minute, counted in memory
 * only and never stored. Event names join the ledger under the report room "~ev", which holds no players and which
 * no player can pick (cleanRoom never makes a "~" name). Always answers 204 so the page never sees a difference when
 * stats are off.
 */
const EV_FLUSH_MS = 15_000;
const EV_BODY_MAX = 1024;
const EV_PER_MIN = 20;
const EV_ERR_KEYS = 40;
const HLL_PEND_MAX = 256;
let evPend: Record<string, number> = {};
let evErr = new Map<string, ErrReport & { n: number }>();
let evUniq: number[] = [];
let evTimer = false;
let evRate = new Map<string, { t: number; n: number }>();

/** the body as text, or null when it is larger than EV_BODY_MAX (read with a cap, never whole) */
async function readCapped(req: Request, max = EV_BODY_MAX): Promise<string | null> {
  if (Number(req.headers.get("content-length") ?? 0) > max || !req.body) return null;
  const rd = req.body.getReader();
  const dec = new TextDecoder();
  let out = "";
  let n = 0;
  for (;;) {
    const { done, value } = await rd.read();
    if (done) return out + dec.decode();
    n += value.byteLength;
    if (n > max) {
      void rd.cancel().catch(() => {});
      return null;
    }
    out += dec.decode(value, { stream: true });
  }
}

function overRate(ip: string, now: number): boolean {
  if (evRate.size > 2000) evRate = new Map();
  const r = evRate.get(ip);
  if (!r || now - r.t >= 60_000) {
    evRate.set(ip, { t: now, n: 1 });
    return false;
  }
  return ++r.n > EV_PER_MIN;
}

let hmacKey: { k: string; key: CryptoKey } | null = null;

async function uidDigest(uid: string, secret: string): Promise<Uint8Array> {
  if (hmacKey?.k !== secret) {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    hmacKey = { k: secret, key };
  }
  return new Uint8Array(await crypto.subtle.sign("HMAC", hmacKey.key, new TextEncoder().encode(`levi-uid:${uid}`)));
}

async function flushEv(env: StatsEnv): Promise<void> {
  const f = evPend;
  const errs = [...evErr.values()];
  const uniq = evUniq;
  evUniq = [];
  evPend = {};
  evErr = new Map();
  evTimer = false;
  const ledger = env.ROOMS.get(env.ROOMS.idFromName(STATS_ROOM));
  const post = async (path: string, body: unknown): Promise<void> => {
    const res = await ledger.fetch(`https://stats${path}`, { method: "POST", body: JSON.stringify(body) });
    void res.body?.cancel().catch(() => {});
  };
  try {
    const send = (path: string, body: unknown): Promise<void> => post(path, body).catch(() => {});
    await Promise.all([
      Object.keys(f).length ? send("/stats-add", { room: STATS_EV_ROOM, on: 0, pk: 0, a: { f } } satisfies Report) : null,
      errs.length ? send("/stats-err", { errs }) : null,
      uniq.length ? send("/stats-uniq", { u: uniq }) : null,
    ]);
  } catch {
    /* counters never matter to play */
  }
}

export async function statsEvent(req: Request, env: StatsEnv, ctx: ExecutionContext): Promise<Response> {
  const done = new Response(null, { status: 204 });
  if (!env.STATS_KEY || req.method !== "POST") return done;
  try {
    if (overRate(req.headers.get("cf-connecting-ip") ?? "?", Date.now())) return done;
    const text = await readCapped(req);
    if (text === null) return done;
    const body = JSON.parse(text);
    for (const k of parseEvents(body)) evPend[k] = (evPend[k] ?? 0) + 1;
    for (const r of parseErrors(body)) {
      const key = `${r.h}|${r.b}|${r.d}`;
      const e = evErr.get(key);
      if (e) e.n++;
      else if (evErr.size < EV_ERR_KEYS) evErr.set(key, { ...r, n: 1 });
    }
    const uid = parseUid(body);
    if (uid && evUniq.length < HLL_PEND_MAX) {
      // keyed with the owner secret so nobody can grind ids offline to fill high registers; the id and digest are dropped here
      evUniq.push(hllSlot(await uidDigest(uid, env.STATS_KEY)));
    }
    if (!evTimer && (Object.keys(evPend).length || evErr.size || evUniq.length)) {
      evTimer = true;
      ctx.waitUntil(new Promise<void>((r) => setTimeout(r, EV_FLUSH_MS)).then(() => flushEv(env)));
    }
  } catch {
    /* counters never matter to play */
  }
  return done;
}

const U = "u:";
const U_ALL = "uall";

/** POST /stats-uniq on the ledger: fold register slots into today's sketch and the all-time one */
export async function statsUniqAdd(storage: DurableObjectStorage, req: Request): Promise<Response> {
  let slots: unknown;
  try {
    slots = ((await req.json()) as { u?: unknown }).u;
  } catch {
    return new Response(null, { status: 400 });
  }
  const now = Date.now();
  const key = U + dayKey(now);
  const day = (await storage.get<number[]>(key)) ?? hllEmpty();
  const stored = await storage.get<{ r: number[]; since: string }>(U_ALL);
  const all = stored ?? { r: hllEmpty(), since: dayKey(now) };
  const g1 = hllAdd(day, slots);
  const g2 = hllAdd(all.r, slots);
  if (g1) await storage.put(key, day);
  if (g2 || !stored) await storage.put(U_ALL, all);
  const old = [...(await storage.list({ prefix: U, end: U + dayKey(now - DAYS_KEEP * 86_400_000), limit: 64 })).keys()];
  if (old.length) await storage.delete(old);
  return new Response(null, { status: 204 });
}

/** approximate unique browsers: today, the last 7 Finnish days, everything since counting began */
async function uniqGet(storage: DurableObjectStorage, now: number): Promise<{ today: number; d7: number; all: number; since: string } | null> {
  const all = await storage.get<{ r: number[]; since: string }>(U_ALL);
  if (!all) return null;
  const today = U + dayKey(now);
  const week = hllEmpty();
  let t = 0;
  for (const [k, regs] of await storage.list<number[]>({ prefix: U, start: U + dayKey(now - 6 * 86_400_000) })) {
    hllMerge(week, regs);
    if (k === today) t = hllCount(regs);
  }
  return { today: t, d7: hllCount(week), all: hllCount(all.r), since: all.since };
}

const E = "e:";
const ERR_DAYS_KEEP = 14;
const ERR_TOP = 25;

export async function statsErrAdd(storage: DurableObjectStorage, req: Request): Promise<Response> {
  let list: unknown[];
  try {
    const j = (await req.json()) as { errs?: unknown };
    list = Array.isArray(j.errs) ? j.errs.slice(0, 64) : [];
  } catch {
    return new Response(null, { status: 400 });
  }
  const key = E + dayKey(Date.now());
  const rows = (await storage.get<Record<string, ErrRow>>(key)) ?? {};
  for (const e of list) {
    const r = parseErrors({ x: [e] })[0];
    const n = Math.min(1000, Math.max(1, Math.floor(Number((e as { n?: unknown })?.n)) || 1));
    if (r) addErr(rows, r, n);
  }
  await storage.put(key, rows);
  const old = [...(await storage.list({ prefix: E, end: E + dayKey(Date.now() - ERR_DAYS_KEEP * 86_400_000), limit: 64 })).keys()];
  if (old.length) await storage.delete(old);
  return new Response(null, { status: 204 });
}

/** top errors over the kept days (the last 7 for the total), each with today's count */
export async function errTop(storage: DurableObjectStorage): Promise<unknown[]> {
  const today = E + dayKey(Date.now());
  const since = E + dayKey(Date.now() - 6 * 86_400_000);
  const all = new Map<string, ErrRow & { h: string; today: number }>();
  for (const [k, rows] of await storage.list<Record<string, ErrRow>>({ prefix: E, start: since })) {
    for (const [h, r] of Object.entries(rows)) {
      const a = all.get(h) ?? { ...r, h, n: 0, b: {}, d: {}, today: 0 };
      a.n += r.n;
      a.m = r.m;
      if (k === today) a.today += r.n;
      for (const [x, v] of Object.entries(r.b)) bump(a.b, x, v, 4);
      for (const [x, v] of Object.entries(r.d)) bump(a.d, x, v, 4);
      all.set(h, a);
    }
  }
  return [...all.values()].sort((x, y) => y.n - x.n).slice(0, ERR_TOP);
}

/**
 * POST /api/feedback: the in-game feedback form, {"r": 1..5, "t": short text, "v": build id}. Anonymous: only the
 * rating, the cleaned text and the build are kept, with the time; no address, name, id or room. Spam is bounded
 * three ways: FB_PER_IP per client address per FB_WINDOW_MS (counted in memory only, never stored), FB_PER_HOUR in
 * all per isolate, and the ledger keeps only the last FB_KEEP entries. Always answers 204 so the page sees no
 * difference when stats are off.
 */
const FB_BODY_MAX = 2048;
const FB_TEXT_MAX = 400;
const FB_PER_IP = 3;
const FB_WINDOW_MS = 10 * 60_000;
const FB_PER_HOUR = 60;
const FB_KEEP = 200;
const FB_SHOW = 50;
const F = "f:";
let fbRate = new Map<string, { t: number; n: number }>();
let fbHour = { t: 0, n: 0 };

export interface Feedback {
  t: number;
  r: number;
  x: string;
  v: string;
}

/** a rating 1..5 and text with control characters and line runs removed, or null when it is not feedback */
export function parseFeedback(body: unknown, now: number): Feedback | null {
  if (!body || typeof body !== "object") return null;
  const b = body as { r?: unknown; t?: unknown; v?: unknown };
  const r = Math.round(Number(b.r));
  if (!(r >= 1 && r <= 5)) return null;
  const raw = typeof b.t === "string" ? b.t.replace(/\s+/g, " ") : "";
  const x = [...raw]
    .filter((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127)
    .join("")
    .trim()
    .slice(0, FB_TEXT_MAX);
  const v = typeof b.v === "string" && /^[\w.-]{1,16}$/.test(b.v) ? b.v : "unknown";
  return { t: now, r, x, v };
}

function fbOver(ip: string, now: number): boolean {
  if (now - fbHour.t >= 3600_000) fbHour = { t: now, n: 0 };
  if (fbHour.n >= FB_PER_HOUR) return true;
  if (fbRate.size > 2000) fbRate = new Map();
  const r = fbRate.get(ip);
  // the isolate-wide count only grows for an address still under its own limit, so one address cannot use it all up
  if (r && now - r.t < FB_WINDOW_MS && r.n >= FB_PER_IP) return true;
  if (!r || now - r.t >= FB_WINDOW_MS) fbRate.set(ip, { t: now, n: 1 });
  else r.n++;
  fbHour.n++;
  return false;
}

export async function statsFeedback(req: Request, env: StatsEnv, ctx: ExecutionContext): Promise<Response> {
  const done = new Response(null, { status: 204 });
  if (!env.STATS_KEY || req.method !== "POST") return done;
  try {
    const now = Date.now();
    if (fbOver(req.headers.get("cf-connecting-ip") ?? "?", now)) return done;
    const text = await readCapped(req, FB_BODY_MAX);
    const fb = text === null ? null : parseFeedback(JSON.parse(text), now);
    if (!fb) return done;
    const ledger = env.ROOMS.get(env.ROOMS.idFromName(STATS_ROOM));
    ctx.waitUntil(
      ledger.fetch("https://stats/stats-fb", { method: "POST", body: JSON.stringify(fb) }).then(
        (res) => void res.body?.cancel().catch(() => {}),
        () => {},
      ),
    );
  } catch {
    /* feedback never matters to play */
  }
  return done;
}

let fbSeq = 0;

export async function statsFbAdd(storage: DurableObjectStorage, req: Request): Promise<Response> {
  let fb: Feedback;
  try {
    // the Worker already cleaned it; re-clean through the same rules in the stored shape
    const b = (await req.json()) as Feedback;
    const c = parseFeedback({ r: b.r, t: b.x, v: b.v }, Date.now());
    if (!c) return new Response(null, { status: 400 });
    fb = c;
  } catch {
    return new Response(null, { status: 400 });
  }
  await storage.put(F + String(fb.t).padStart(14, "0") + String(fbSeq++ % 1000).padStart(3, "0"), fb);
  const keys = [...(await storage.list({ prefix: F, limit: FB_KEEP + 50 })).keys()];
  if (keys.length > FB_KEEP) await storage.delete(keys.slice(0, keys.length - FB_KEEP));
  return new Response(null, { status: 204 });
}

/** the newest feedback first */
export async function fbList(storage: DurableObjectStorage): Promise<Feedback[]> {
  return [...(await storage.list<Feedback>({ prefix: F, reverse: true, limit: FB_SHOW })).values()];
}

const BASE_HEADERS: Record<string, string> = {
  "cache-control": "no-store",
  "x-robots-tag": "noindex, nofollow, noarchive",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
};

async function keyOk(given: string, want: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(given)), crypto.subtle.digest("SHA-256", enc.encode(want))]);
  return crypto.subtle.timingSafeEqual(a, b);
}

export async function statsRoute(req: Request, env: StatsEnv, path: string): Promise<Response | null> {
  if (path !== "/stats" && path !== "/api/stats") return null;
  if (!env.STATS_KEY) return new Response("Not found", { status: 404, headers: BASE_HEADERS });
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { ...BASE_HEADERS, allow: "GET" } });
  if (path === "/stats") {
    const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
    return new Response(STATS_PAGE.replaceAll("__NONCE__", nonce).replaceAll("__TIMEZONE__", place.timeZone), {
      headers: {
        ...BASE_HEADERS,
        "content-type": "text/html; charset=utf-8",
        "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
      },
    });
  }
  const m = /^Bearer\s+(.+)$/.exec(req.headers.get("authorization") ?? "");
  if (!m || !(await keyOk(m[1].trim(), env.STATS_KEY)))
    return new Response("Unauthorized", { status: 401, headers: { ...BASE_HEADERS, "www-authenticate": "Bearer" } });
  const get = async (room: string, path: string): Promise<unknown> => {
    try {
      const r = await env.ROOMS.get(env.ROOMS.idFromName(room)).fetch(`https://stats${path}`);
      return r.ok ? await r.json() : null;
    } catch {
      return null;
    }
  };
  const [stats, voice] = await Promise.all([get(STATS_ROOM, "/stats-get"), get(STATS_BUDGET_ROOM, "/stats-voice")]);
  return Response.json({ ...((stats as object | null) ?? { error: "stats unavailable" }), voice }, { headers: BASE_HEADERS });
}
