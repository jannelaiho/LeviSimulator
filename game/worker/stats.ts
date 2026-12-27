import {
  emptyAgg,
  addErr,
  mergeErrDays,
  bumpRelease,
  type ErrSummary,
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
import { Buckets, netOfReq, readCapped } from "./limits";
import { OWNER_HEADERS, ownerLock } from "./ownerLock";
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
  MODERATION_KEY?: string;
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
    } catch {}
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
        bumpRelease(this.a.ver, i.ver, 1, MAP_CAP.ver);
      }
      this.onChange();
    } catch {}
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
    } catch {}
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
    } catch {}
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
  const errs = await errTop(storage);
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
    errors: errs.top,
    releaseErrors: errs.releases,
    faultsToday: errs.hardToday,
    faultsNow: errs.now,
    ...(await fbPage(storage)),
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

const EV_FLUSH_MS = 15_000;
const EV_BODY_MAX = 1024;
const EV_PER_MIN = 120;
const EV_ERR_KEYS = 40;
const HLL_PEND_MAX = 256;
let evPend: Record<string, number> = {};
let evErr = new Map<string, ErrReport & { n: number }>();
let evUniq: number[] = [];
let evTimer = false;
const evRate = new Buckets();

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
    const extra = (errs.length ? 1 : 0) + (uniq.length ? 1 : 0);
    await Promise.all([
      Object.keys(f).length || extra ? send("/stats-add", { room: STATS_EV_ROOM, on: 0, pk: 0, a: { f }, calls: extra } satisfies Report) : null,
      errs.length ? send("/stats-err", { errs }) : null,
      uniq.length ? send("/stats-uniq", { u: uniq }) : null,
    ]);
  } catch {}
}

export async function statsEvent(req: Request, env: StatsEnv, ctx: ExecutionContext): Promise<Response> {
  const done = new Response(null, { status: 204 });
  if (!env.STATS_KEY || req.method !== "POST") return done;
  try {
    if (!evRate.take(netOfReq(req), EV_PER_MIN, 60_000 / EV_PER_MIN, Date.now())) return done;
    const text = await readCapped(req, EV_BODY_MAX);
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
    if (Object.keys(evPend).length || evErr.size || evUniq.length) flushSoon(env, ctx);
  } catch {}
  return done;
}

function flushSoon(env: StatsEnv, ctx: ExecutionContext): void {
  if (evTimer) return;
  ctx.waitUntil(new Promise<void>((r) => setTimeout(r, EV_FLUSH_MS)).then(() => flushEv(env)));
  evTimer = true;
}

/** One more of something the server itself saw, under a name that no player can send. */
export function statsCount(key: string, env: StatsEnv, ctx: ExecutionContext): void {
  if (!env.STATS_KEY) return;
  try {
    evPend[key] = (evPend[key] ?? 0) + 1;
    flushSoon(env, ctx);
  } catch (e) {
    console.warn("[stats] count", e);
  }
}

const U = "u:";
const U_ALL = "uall";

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
export const ERR_DAYS_KEEP = 14;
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

export async function errTop(storage: DurableObjectStorage): Promise<ErrSummary> {
  const now = Date.now();
  const days: [string, Record<string, ErrRow>][] = [];
  for (const [k, rows] of await storage.list<Record<string, ErrRow>>({ prefix: E })) days.push([k.slice(E.length), rows]);
  return mergeErrDays(days, dayKey(now - 6 * 86_400_000), dayKey(now), ERR_TOP);
}

const FB_BODY_MAX = 2048;
const FB_TEXT_MAX = 400;
const FB_PER_IP = 3;
const FB_REFILL_MS = 10 * 60_000;
const FB_PER_NET_DAY = 12;
const FB_PER_HOUR = 60;
export const FB_KEEP = 500;
export const FB_SHOW = 50;
const FB_ID_RE = /^\d{17}$/;
const F = "f:";
const fbRate = new Buckets();
const fbDay = new Buckets();
let fbHour = { t: 0, n: 0 };

export interface Feedback {
  t: number;
  r: number;
  x: string;
  v: string;
}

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

export function fbOver(net: string, now: number): boolean {
  if (now - fbHour.t >= 3600_000) fbHour = { t: now, n: 0 };
  if (fbHour.n >= FB_PER_HOUR) return true;
  // the isolate-wide count only grows for a network still under its own limits, so one network cannot use it all up
  if (!fbRate.take(net, FB_PER_IP, FB_REFILL_MS, now) || !fbDay.take(net, FB_PER_NET_DAY, (24 * 3600_000) / FB_PER_NET_DAY, now)) return true;
  fbHour.n++;
  return false;
}

export async function statsFeedback(req: Request, env: StatsEnv, ctx: ExecutionContext): Promise<Response> {
  const done = new Response(null, { status: 204 });
  if (!env.STATS_KEY || req.method !== "POST") return done;
  try {
    const now = Date.now();
    if (fbOver(netOfReq(req), now)) return new Response(null, { status: 429 });
    const text = await readCapped(req, FB_BODY_MAX);
    const fb = text === null ? null : parseFeedback(JSON.parse(text), now);
    if (!fb) return done;
    const ledger = env.ROOMS.get(env.ROOMS.idFromName(STATS_ROOM));
    const kept = ledger.fetch("https://stats/stats-fb", { method: "POST", body: JSON.stringify(fb) }).then(
      (res) => res.ok,
      () => false,
    );
    ctx.waitUntil(kept);
    if (!(await kept)) return new Response(null, { status: 503 });
  } catch {}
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

export interface FeedbackPage {
  feedback: (Feedback & { id: string })[];
  feedbackMore: boolean;
}

/** Newest first; `before` is the id of the last message already shown. */
export async function fbPage(storage: DurableObjectStorage, before = ""): Promise<FeedbackPage> {
  const rows = [...(await storage.list<Feedback>({ prefix: F, ...(before && { end: F + before }), reverse: true, limit: FB_SHOW + 1 }))];
  return { feedback: rows.slice(0, FB_SHOW).map(([k, f]) => ({ ...f, id: k.slice(F.length) })), feedbackMore: rows.length > FB_SHOW };
}

const keyTries = new Buckets();

export async function statsRoute(req: Request, env: StatsEnv, path: string): Promise<Response | null> {
  if (path !== "/stats" && path !== "/api/stats") return null;
  if (!env.STATS_KEY) return new Response("Not found", { status: 404, headers: OWNER_HEADERS });
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { ...OWNER_HEADERS, allow: "GET" } });
  if (path === "/stats") {
    const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
    return new Response(STATS_PAGE.replaceAll("__NONCE__", nonce).replaceAll("__TIMEZONE__", place.timeZone).replaceAll("__WORLD__", place.world), {
      headers: {
        ...OWNER_HEADERS,
        "content-type": "text/html; charset=utf-8",
        "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
      },
    });
  }
  const no = await ownerLock(req, env.STATS_KEY, keyTries);
  if (no) return no;
  const get = async (room: string, path: string): Promise<unknown> => {
    try {
      const r = await env.ROOMS.get(env.ROOMS.idFromName(room)).fetch(`https://stats${path}`);
      return r.ok ? await r.json() : null;
    } catch {
      return null;
    }
  };
  const before = new URL(req.url).searchParams.get("before");
  if (before !== null) {
    if (!FB_ID_RE.test(before)) return new Response("Bad request", { status: 400, headers: OWNER_HEADERS });
    const page = await get(STATS_ROOM, `/stats-fb?before=${before}`);
    return page ? Response.json(page, { headers: OWNER_HEADERS }) : new Response("Feedback unavailable", { status: 503, headers: OWNER_HEADERS });
  }
  const [stats, voice] = await Promise.all([get(STATS_ROOM, "/stats-get"), get(STATS_BUDGET_ROOM, "/stats-voice")]);
  return Response.json(
    { ...((stats as object | null) ?? { error: "stats unavailable" }), voice, moderation: !!env.MODERATION_KEY },
    { headers: OWNER_HEADERS },
  );
}
