import { DurableObject } from "cloudflare:workers";
import ghostPisteIds from "./ghost-pistes.json";
import { dayOf } from "../src/daily/clock";
import { plausibleScore } from "../src/dayrun/plan";
import { cleanRoom } from "../src/net/protocol";
import {
  GHOST_ID_RE,
  GHOST_KEEP,
  GHOST_PISTE_RE,
  GHOST_PISTES_MAX,
  GHOST_SHOW,
  plausibleRun,
  unpackRun,
  type GhostIndex,
  type GhostList,
  type GhostPutReply,
  type GhostRow,
  type GhostRun,
} from "../src/ghost/proto";
import { BOARDS, boardOf, type BoardDef } from "../src/scores/boards";
import {
  cleanDetail,
  cleanNick,
  lateBy,
  PERIODS,
  periodsAt,
  SCORE_CHAR_RE,
  SCORE_KEY_RE,
  SCORES_BATCH,
  SCORES_BURST,
  SCORES_KEEP,
  SCORES_LATE_MS,
  SCORES_REFILL_MS,
  SCORES_TOP,
  validScore,
  type BoardReply,
  type Period,
  type PeriodInfo,
  type ScoreRow,
  type SubmitReply,
  type SubmitResult,
  type SummaryReply,
} from "../src/scores/proto";
import { dayCourse, type DayExec, dayOpen, migrateDayRuns, onCourse, putDayRun, readDay } from "./dayrunDb";
import { cameToday, cleanAct, HutBook, migrateHut } from "./hutDb";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const IP_BURST = 30;
const IP_REFILL_MS = 1000;
const GHOST_BODY_MAX = 120_000;
const HUT_BODY_MAX = 512;
const HUT_NEW_BURST = 12;
const HUT_NEW_MS = 10 * 60_000;
const GHOST_PISTES = new Set<string>(ghostPisteIds);

const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const err = (status: number, error: string) => json({ error }, status);

async function runId(who: string, piste: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`kunniataulu-ghost:${who}/${piste}`)));
  return Array.from(d.slice(0, 12), (x) => x.toString(16).padStart(2, "0")).join("");
}

async function hashWho(key: string, char: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`kunniataulu:${key}/${char}`)));
  return Array.from(d.slice(0, 12), (x) => x.toString(16).padStart(2, "0")).join("");
}

type Row = Record<string, SqlStorageValue>;
interface Bucket {
  tok: number;
  t: number;
}

export class Scores extends DurableObject<Env> {
  private sql: SqlStorage;
  private keyRate = new Map<string, Bucket>();
  private ipRate = new Map<string, Bucket>();
  private pruned = 0;
  private readonly exec: DayExec = (q, ...args) => this.sql.exec<Row>(q, ...args).toArray();
  private readonly hut = new HutBook(this.exec);

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS scores(
      board TEXT NOT NULL, period TEXT NOT NULL, who TEXT NOT NULL, nick TEXT NOT NULL,
      value REAL NOT NULL, rv REAL NOT NULL, detail TEXT NOT NULL, ts INTEGER NOT NULL,
      PRIMARY KEY(board, period, who)) WITHOUT ROWID`);
    this.sql.exec(`CREATE INDEX IF NOT EXISTS scores_rank ON scores(board, period, rv, ts)`);
    this.sql.exec(`CREATE INDEX IF NOT EXISTS scores_who ON scores(who)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS rooms(name TEXT PRIMARY KEY, t INTEGER NOT NULL)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS ghosts(
      piste TEXT NOT NULL, who TEXT NOT NULL, nick TEXT NOT NULL, time REAL NOT NULL, run TEXT NOT NULL, ts INTEGER NOT NULL,
      PRIMARY KEY(piste, who)) WITHOUT ROWID`);
    this.sql.exec(`CREATE INDEX IF NOT EXISTS ghosts_rank ON ghosts(piste, time)`);
    this.sql.exec(`CREATE INDEX IF NOT EXISTS ghosts_who ON ghosts(who)`);
    migrateDayRuns(this.exec);
    migrateHut(this.exec);
  }

  private get localTest(): boolean {
    return (this.env as { FEED_DEBUG?: string }).FEED_DEBUG === "1";
  }

  private get debug(): boolean {
    return (this.env as { SCORES_DEBUG?: string }).SCORES_DEBUG === "1";
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/api\/scores/, "") || "/";
    let now = Date.now();
    if (this.debug && url.searchParams.has("now")) now = Number(url.searchParams.get("now")) || now;

    const key = req.headers.get("x-score-key") ?? "";
    const char = url.searchParams.get("c") ?? "";
    const keyOk = SCORE_KEY_RE.test(key);
    const room = cleanRoom(url.searchParams.get("room"));
    if (room && keyOk) this.sql.exec(`INSERT INTO rooms(name, t) VALUES(?, ?) ON CONFLICT(name) DO UPDATE SET t = excluded.t`, room, now);

    if (req.method === "GET") {
      const who = keyOk && SCORE_CHAR_RE.test(char) ? await hashWho(key, char) : "";
      if (path === "/board") return this.board(url.searchParams.get("b"), url.searchParams.get("p"), who, now);
      if (path === "/summary") return this.summary(who, now);
      if (path === "/ghost/index") return this.ghostIndex();
      if (path === "/ghost") return await this.ghostList(url.searchParams.get("p"), who);
      if (path === "/ghost/run") return await this.ghostRun(url.searchParams.get("p"), url.searchParams.get("id"));
      if (path === "/dayrun") return this.dayGet(url.searchParams, who, now);
      if (path === "/hut") return json(this.hut.read(who, dayOf(now), now));
      return err(404, "Not found");
    }
    if (req.method !== "POST") return err(405, "Method not allowed");
    if (!keyOk) return err(400, "Missing score key");
    if (path === "/debug/fill") return this.debugFill(url.searchParams.get("b"), Number(url.searchParams.get("n")) || 0, now);
    if (path === "/ghost") return this.ghostPut(req, key, char, now);
    if (path === "/dayrun") return this.dayPut(req, key, char, now);
    if (path === "/hut") return this.hutPost(req, key, char, now);
    if (path !== "/") return err(404, "Not found");
    return this.submit(req, key, now);
  }

  private take(map: Map<string, Bucket>, id: string, burst: number, refill: number, now: number): boolean {
    const b = map.get(id) ?? { tok: burst, t: now };
    b.tok = Math.min(burst, b.tok + Math.max(0, now - b.t) / refill);
    b.t = now;
    map.set(id, b);
    if (map.size > 5000) map.clear();
    if (b.tok < 1) return false;
    b.tok -= 1;
    return true;
  }

  private async submit(req: Request, key: string, now: number): Promise<Response> {
    const wall = Date.now();
    if (!this.take(this.keyRate, key, SCORES_BURST, SCORES_REFILL_MS, wall)) return err(429, "Easy now. The scorekeeper writes with a pencil.");
    if (!this.take(this.ipRate, req.headers.get("cf-connecting-ip") ?? "local", IP_BURST, IP_REFILL_MS, wall))
      return err(429, "Lots of records from your network. Try again in a bit.");
    if (Number(req.headers.get("content-length") ?? 0) > 4096) return err(413, "Too much.");
    let body: Record<string, unknown>;
    try {
      const text = await req.text();
      if (text.length > 4096) return err(413, "Too much.");
      body = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return err(400, "Bad request");
    }
    if (!body || typeof body !== "object") return err(400, "Bad request");
    const char = typeof body.c === "string" ? body.c : "";
    if (!SCORE_CHAR_RE.test(char)) return err(400, "Bad character id");
    const list = Array.isArray(body.s) ? body.s.slice(0, SCORES_BATCH) : [];
    if (!list.length) return err(400, "No scores");
    const who = await hashWho(key, char);
    const nick = cleanNick(body.nick) || "Tourist";
    const P = periodsAt(now);
    this.sql.exec(`UPDATE scores SET nick = ? WHERE who = ? AND nick <> ?`, nick, who, nick);
    this.sql.exec(`UPDATE ghosts SET nick = ? WHERE who = ? AND nick <> ?`, nick, who, nick);
    this.sql.exec(`UPDATE dayruns SET nick = ? WHERE who = ? AND nick <> ?`, nick, who, nick);
    if (this.exec(`UPDATE hut SET nick = ? WHERE who = ? AND nick <> ? RETURNING day`, nick, who, nick).length) this.hut.turn();

    const res: SubmitResult[] = [];
    const pushes: { board: string; value: number; period: Period }[] = [];
    for (const e of list) {
      const a = Array.isArray(e) ? e : [];
      const ok = validScore(a[0], a[1]);
      if (!ok) {
        res.push({ b: String(a[0] ?? "").slice(0, 32), ok: false });
        continue;
      }
      const age = lateBy(a[3]);
      const made = periodsAt(now - age);
      const r = this.put(ok.def, ok.value, cleanDetail(a[2]), who, nick, now, made, age < SCORES_LATE_MS ? PERIODS : ["a"]);
      res.push(r);
      const p = (["a", "w"] as const).find((q) => r.took?.[q] && made[q] === P[q]);
      if (p) pushes.push({ board: ok.def.id, value: ok.value, period: p });
    }
    this.prune(now);
    for (const p of pushes) this.push(p.board, nick, p.value, p.period, now);
    return json({ res } satisfies SubmitReply);
  }

  private put(def: BoardDef, value: number, detail: string, who: string, nick: string, now: number, P: PeriodInfo, periods = PERIODS): SubmitResult {
    const rv = def.best === "max" ? -value : value;
    const out: SubmitResult = { b: def.id, ok: true, r: {}, up: [], took: {} };
    for (const p of periods) {
      const pk = P[p];
      const lead = this.sql.exec<Row>(`SELECT who, nick FROM scores WHERE board = ? AND period = ? ORDER BY rv, ts LIMIT 1`, def.id, pk).toArray()[0];
      const mine = this.sql.exec<Row>(`SELECT rv, ts FROM scores WHERE board = ? AND period = ? AND who = ?`, def.id, pk, who).toArray()[0];
      let myRv = mine ? Number(mine.rv) : rv;
      let myTs = mine ? Number(mine.ts) : now;
      const improved = !mine || rv < myRv;
      if (improved) {
        this.sql.exec(
          `INSERT INTO scores(board, period, who, nick, value, rv, detail, ts) VALUES(?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(board, period, who) DO UPDATE SET nick = excluded.nick, value = excluded.value, rv = excluded.rv, detail = excluded.detail, ts = excluded.ts`,
          def.id,
          pk,
          who,
          nick,
          value,
          rv,
          detail,
          now,
        );
        myRv = rv;
        myTs = now;
        if (!mine)
          this.sql.exec(
            `DELETE FROM scores WHERE board = ? AND period = ? AND who IN (SELECT who FROM scores WHERE board = ? AND period = ? ORDER BY rv, ts LIMIT -1 OFFSET ?)`,
            def.id,
            pk,
            def.id,
            pk,
            SCORES_KEEP,
          );
      }
      const rank = this.rank(def.id, pk, myRv, myTs);
      if (rank > SCORES_KEEP) continue;
      out.r![p] = rank;
      if (improved) {
        out.up!.push(p);
        if (rank === 1 && (!lead || lead.who !== who)) out.took![p] = lead ? String(lead.nick) : "";
      }
    }
    return out;
  }

  private rank(board: string, pk: string, rv: number, ts: number): number {
    return (
      1 +
      Number(
        this.sql.exec<Row>(`SELECT COUNT(*) AS n FROM scores WHERE board = ? AND period = ? AND (rv < ? OR (rv = ? AND ts < ?))`, board, pk, rv, rv, ts).one()
          .n,
      )
    );
  }

  private prune(now: number): void {
    if (Math.abs(now - this.pruned) < HOUR) return;
    this.pruned = now;
    this.sql.exec(`DELETE FROM scores WHERE period >= 'd' AND period < ?`, periodsAt(now - 2 * DAY).d);
    this.sql.exec(`DELETE FROM scores WHERE period >= 'w' AND period < ?`, periodsAt(now - 14 * DAY).w);
    this.sql.exec(`DELETE FROM rooms WHERE t <= ?`, now - 2 * HOUR);
  }

  private push(board: string, nick: string, value: number, period: Period, now: number): void {
    const rooms = this.sql
      .exec<Row>(`SELECT name FROM rooms WHERE t > ? ORDER BY t DESC LIMIT 20`, now - 2 * HOUR)
      .toArray()
      .map((r) => String(r.name));
    const body = JSON.stringify(["F", "s", board, nick, value, period]);
    for (const name of rooms) {
      const stub = this.env.ROOMS.get(this.env.ROOMS.idFromName(name));
      this.ctx.waitUntil(
        stub.fetch("https://room/feed-notify", { method: "POST", body }).then(
          () => {},
          () => {},
        ),
      );
    }
  }

  private board(b: string | null, p: string | null, who: string, now: number): Response {
    const def = boardOf(b);
    const period = (PERIODS as readonly string[]).includes(p ?? "") ? (p as Period) : null;
    if (!def || !period) return err(400, "No such board");
    const P = periodsAt(now);
    const pk = P[period];
    const rows = this.sql
      .exec<Row>(`SELECT who, nick, value, detail, ts FROM scores WHERE board = ? AND period = ? ORDER BY rv, ts LIMIT ?`, def.id, pk, SCORES_TOP)
      .toArray();
    const out: ScoreRow[] = rows.map((r, i) => [i + 1, String(r.nick), Number(r.value), String(r.detail), Number(r.ts), who && r.who === who ? 1 : 0]);
    const total =
      rows.length < SCORES_TOP
        ? rows.length
        : Number(this.sql.exec<Row>(`SELECT COUNT(*) AS n FROM scores WHERE board = ? AND period = ?`, def.id, pk).one().n);
    let me: BoardReply["me"] = null;
    if (who) {
      const m = this.sql.exec<Row>(`SELECT value, rv, detail, ts FROM scores WHERE board = ? AND period = ? AND who = ?`, def.id, pk, who).toArray()[0];
      if (m) me = { rank: this.rank(def.id, pk, Number(m.rv), Number(m.ts)), value: Number(m.value), detail: String(m.detail) };
    }
    let prev: BoardReply["prev"] = null;
    if (period !== "a") {
      const before = period === "d" ? periodsAt(now - DAY).d : periodsAt(now - 7 * DAY).w;
      const w = this.sql.exec<Row>(`SELECT nick, value FROM scores WHERE board = ? AND period = ? ORDER BY rv, ts LIMIT 1`, def.id, before).toArray()[0];
      if (w) prev = [String(w.nick), Number(w.value)];
    }
    return json({ board: def.id, period, rows: out, me, total, left: period === "d" ? P.dLeft : period === "w" ? P.wLeft : 0, prev } satisfies BoardReply);
  }

  private summary(who: string, now: number): Response {
    const P = periodsAt(now);
    const boards: SummaryReply["boards"] = {};
    for (const def of BOARDS) {
      const e: SummaryReply["boards"][string] = { top: {}, me: {} };
      for (const p of PERIODS) {
        const t = this.sql.exec<Row>(`SELECT nick, value FROM scores WHERE board = ? AND period = ? ORDER BY rv, ts LIMIT 1`, def.id, P[p]).toArray()[0];
        if (t) e.top[p] = [String(t.nick), Number(t.value)];
      }
      boards[def.id] = e;
    }
    if (who) {
      const keyToP = new Map<string, Period>(PERIODS.map((p) => [P[p], p]));
      for (const m of this.sql.exec<Row>(`SELECT board, period, value, rv, ts FROM scores WHERE who = ?`, who).toArray()) {
        const p = keyToP.get(String(m.period));
        const e = boards[String(m.board)];
        if (p && e) e.me[p] = [this.rank(String(m.board), String(m.period), Number(m.rv), Number(m.ts)), Number(m.value)];
      }
    }
    return json({ left: { d: P.dLeft, w: P.wLeft }, boards } satisfies SummaryReply);
  }

  private async ghostPut(req: Request, key: string, char: string, now: number): Promise<Response> {
    const wall = Date.now();
    // one run is a few kilobytes and a player only improves a few times a session; the test worker lifts the address limit
    if (!this.take(this.keyRate, `g${key}`, 4, 20_000, wall)) return err(429, "Easy now. The ghost keeper is still writing the last one down.");
    if (!this.localTest && !this.take(this.ipRate, `g${req.headers.get("cf-connecting-ip") ?? "local"}`, 12, 5000, wall))
      return err(429, "Lots of ghosts from your network. Try again in a bit.");
    if (!SCORE_CHAR_RE.test(char)) return err(400, "Bad character id");
    if (Number(req.headers.get("content-length") ?? 0) > GHOST_BODY_MAX) return err(413, "Too much.");
    let body: Record<string, unknown>;
    try {
      const text = await req.text();
      if (text.length > GHOST_BODY_MAX) return err(413, "Too much.");
      body = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return err(400, "Bad request");
    }
    const piste = body && typeof body.p === "string" ? body.p : "";
    const time = body && typeof body.t === "number" ? Math.round(body.t * 100) / 100 : NaN;
    const run = unpackRun(body?.r, time);
    if (!GHOST_PISTE_RE.test(piste) || !GHOST_PISTES.has(piste)) return err(400, "No such piste");
    if (!run) return err(400, "That run is not readable");
    if (!plausibleRun(run)) return err(400, "That does not look like a run");
    const who = await hashWho(key, char);
    const nick = cleanNick(body.nick) || "Tourist";
    const have = this.sql.exec<Row>(`SELECT time FROM ghosts WHERE piste = ? AND who = ?`, piste, who).toArray()[0];
    const improved = !have || time < Number(have.time);
    if (improved) {
      this.sql.exec(
        `INSERT INTO ghosts(piste, who, nick, time, run, ts) VALUES(?, ?, ?, ?, ?, ?)
         ON CONFLICT(piste, who) DO UPDATE SET nick = excluded.nick, time = excluded.time, run = excluded.run, ts = excluded.ts`,
        piste,
        who,
        nick,
        time,
        body.r as string,
        now,
      );
      this.sql.exec(
        `DELETE FROM ghosts WHERE piste = ? AND who IN (SELECT who FROM ghosts WHERE piste = ? ORDER BY time, ts LIMIT -1 OFFSET ?)`,
        piste,
        piste,
        GHOST_KEEP,
      );
    }
    const mine = this.sql.exec<Row>(`SELECT time FROM ghosts WHERE piste = ? AND who = ?`, piste, who).toArray()[0];
    const rank = mine ? 1 + Number(this.sql.exec<Row>(`SELECT COUNT(*) AS n FROM ghosts WHERE piste = ? AND time < ?`, piste, Number(mine.time)).one().n) : 0;
    return json({ ok: improved && !!mine, rank } satisfies GhostPutReply);
  }

  private dayGet(q: URLSearchParams, who: string, now: number): Response {
    const day = Number(q.get("d"));
    const course = dayCourse(q.get("k"));
    if (!course || !dayOpen(day, dayOf(now))) return err(400, "No such run");
    return json(readDay(this.exec, day, course.id, who, q.get("g") === "1"));
  }

  private async dayPut(req: Request, key: string, char: string, now: number): Promise<Response> {
    const wall = Date.now();
    if (!this.take(this.keyRate, `d${key}`, 4, 20_000, wall)) return err(429, "Easy now. One run at a time.");
    if (!this.localTest && !this.take(this.ipRate, `d${req.headers.get("cf-connecting-ip") ?? "local"}`, 12, 5000, wall))
      return err(429, "Lots of runs from your network. Try again in a bit.");
    if (!SCORE_CHAR_RE.test(char)) return err(400, "Bad character id");
    if (Number(req.headers.get("content-length") ?? 0) > GHOST_BODY_MAX) return err(413, "Too much.");
    let body: Record<string, unknown> | null;
    try {
      const text = await req.text();
      if (text.length > GHOST_BODY_MAX) return err(413, "Too much.");
      body = JSON.parse(text) as Record<string, unknown> | null;
    } catch {
      return err(400, "Bad request");
    }
    const day = body?.d;
    const course = dayCourse(body?.k);
    if (!course || !dayOpen(day, dayOf(now))) return err(400, "That run is over");
    const time = typeof body?.t === "number" ? Math.round(body.t * 100) / 100 : NaN;
    const score = typeof body?.v === "number" ? Math.round(body.v * 100) / 100 : NaN;
    const run = unpackRun(body?.r, time);
    if (!run || !plausibleRun(run) || !onCourse(run, course.m) || !plausibleScore(course.rule, time, score)) return err(400, "That does not look like a run");
    const who = await hashWho(key, char);
    const put = putDayRun(this.exec, { day, id: course.id, who, nick: cleanNick(body?.nick) || "Tourist", score, time, run: body?.r as string, ts: now });
    if (put === "full") return err(409, "Today's table is full.");
    return json(readDay(this.exec, day, course.id, who, false));
  }

  private async hutPost(req: Request, key: string, char: string, now: number): Promise<Response> {
    const wall = Date.now();
    if (!this.take(this.keyRate, `h${key}`, 6, 3000, wall)) return err(429, "Easy now. The hut has been here for eighty years.");
    if (!this.localTest && !this.take(this.ipRate, `h${req.headers.get("cf-connecting-ip") ?? "local"}`, 20, 2000, wall))
      return err(429, "It is crowded in the hut. Try again in a bit.");
    if (!SCORE_CHAR_RE.test(char)) return err(400, "Bad character id");
    if (Number(req.headers.get("content-length") ?? 0) > HUT_BODY_MAX) return err(413, "Too much.");
    let body: Record<string, unknown> | null;
    try {
      const text = await req.text();
      if (text.length > HUT_BODY_MAX) return err(413, "Too much.");
      body = JSON.parse(text) as Record<string, unknown> | null;
    } catch {
      return err(400, "Bad request");
    }
    const act = cleanAct(body);
    if (!act) return err(400, "Nobody does that in the hut");
    const who = await hashWho(key, char);
    const day = dayOf(now);
    const ip = req.headers.get("cf-connecting-ip") ?? "local";
    const crowded = !this.localTest && !cameToday(this.exec, who, day) && !this.take(this.ipRate, `n${ip}`, HUT_NEW_BURST, HUT_NEW_MS, wall);
    const visitor = { who, nick: cleanNick(body?.nick) || "Tourist", day, now };
    const done = crowded ? null : this.ctx.storage.transactionSync(() => this.hut.act(act, visitor));
    return json({ ...this.hut.read(who, day, now), done: done ?? 0, ...(done === null && { full: 1 }) });
  }

  private ghostIndex(): Response {
    const pistes: GhostIndex["pistes"] = {};
    const rows = this.sql
      .exec<Row>(`SELECT piste, nick, MIN(time) AS time, COUNT(*) AS n FROM ghosts GROUP BY piste ORDER BY piste LIMIT ?`, GHOST_PISTES_MAX)
      .toArray();
    for (const r of rows) pistes[String(r.piste)] = [String(r.nick), Number(r.time), Number(r.n)];
    return json({ pistes } satisfies GhostIndex);
  }

  private async ghostList(piste: string | null, who: string): Promise<Response> {
    if (!piste || !GHOST_PISTE_RE.test(piste)) return err(400, "No such piste");
    const all = this.sql.exec<Row>(`SELECT who, nick, time FROM ghosts WHERE piste = ? ORDER BY time, ts LIMIT ?`, piste, GHOST_KEEP).toArray();
    const ids = await Promise.all(all.map((r) => runId(String(r.who), piste)));
    const rows = all.map((r, i): GhostRow => [i + 1, String(r.nick), Number(r.time), ids[i], who && r.who === who ? 1 : 0]);
    // the table shows the fastest few and always the player's own row and the one just ahead of it
    const mineAt = rows.findIndex((r) => r[4] === 1);
    const keep = new Set<number>(rows.slice(0, GHOST_SHOW - 2).map((_, i) => i));
    if (mineAt >= 0) {
      keep.add(mineAt);
      if (mineAt > 0) keep.add(mineAt - 1);
    }
    return json({ piste, rows: rows.filter((_, i) => keep.has(i)).slice(0, GHOST_SHOW) } satisfies GhostList);
  }

  private async ghostRun(piste: string | null, id: string | null): Promise<Response> {
    if (!piste || !GHOST_PISTE_RE.test(piste) || !id || !GHOST_ID_RE.test(id)) return err(400, "No such run");
    for (const r of this.sql.exec<Row>(`SELECT who, nick, time, run FROM ghosts WHERE piste = ? ORDER BY time LIMIT ?`, piste, GHOST_KEEP)) {
      if ((await runId(String(r.who), piste)) === id)
        return json({ piste, id, nick: String(r.nick), time: Number(r.time), run: String(r.run) } satisfies GhostRun);
    }
    return err(404, "That run is gone");
  }

  private debugFill(b: string | null, n: number, now: number): Response {
    if (!this.debug) return err(404, "Not found");
    const def = boardOf(b);
    if (!def) return err(400, "No such board");
    const P = periodsAt(now);
    const A = ["Tipsy", "Frosty", "Wobbly", "Turbo", "Sauna", "Polar", "Grumpy", "Soggy"],
      N = ["Lemming", "Moose", "Yeti", "Muikku", "Kicksled", "Ptarmigan", "Gnome"];
    for (let i = 0; i < Math.min(300, n); i++) {
      const f = ((i * 7919) % 1000) / 1000;
      // the lower 70 % of the board's range, so a real test score can still win
      const span = (def.max - def.min) * 0.7;
      const value = Math.round((def.best === "max" ? def.min + span * f : def.max - span * f) * 100) / 100;
      this.put(def, value, "", `fill${i}`, `${A[i % A.length]}${N[i % N.length]}${10 + (i % 90)}`, now - i * 1000, P);
    }
    const st = this.sql.exec<Row>(`SELECT COUNT(*) AS n FROM scores WHERE board = ?`, def.id).one();
    return json({ rows: Number(st.n), dbBytes: this.sql.databaseSize });
  }
}
