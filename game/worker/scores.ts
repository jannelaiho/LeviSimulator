import { DurableObject } from "cloudflare:workers";
import ghostPistes from "./ghost-pistes.json";
import { dayOf } from "../src/daily/clock";
import type { DayReply } from "../src/dayrun/proto";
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
  BEATEN_BY,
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
  type BeatenOf,
  type BeatenReply,
  type BoardReply,
  type Period,
  type PeriodInfo,
  type ScoreRow,
  type SubmitReply,
  type SubmitResult,
  type SummaryReply,
} from "../src/scores/proto";
import { dayCourse, type DayExec, dayOpen, hasDayRun, migrateDayRuns, onCourse, putDayRun, readDay } from "./dayrunDb";
import {
  hiddenDay,
  keptOut,
  migrateHidden,
  pruneHidden,
  type ResultAsk,
  type ResultKey,
  type ResultList,
  resultLists,
  type ResultPage,
  resultPage,
  setResult,
} from "./scoresMod";
import { cameToday, cleanAct, HutBook, migrateHut } from "./hutDb";
import { Buckets, localTest, netOfReq, readObject } from "./limits";
import { DAY_MS, Quota } from "./quota";
import { err, json } from "./reply";
import { RoomBook } from "./roomBook";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NET_BURST = 40;
const NET_REFILL_MS = 3000;
const SCORES_BODY_MAX = 4096;
const GHOST_BODY_MAX = 120_000;
const HUT_BODY_MAX = 512;
export const NET_NAMES_PER_DAY = 40;
export const NET_GHOSTS_PER_DAY = 60;
export const NET_GHOSTS_PER_PISTE = 4;
export const NET_DAYRUNS_PER_DAY = 60;
export const NET_HUT_PER_DAY = 30;
const PISTE_M = new Map<string, number>(Object.entries(ghostPistes));

async function runId(who: string, piste: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`kunniataulu-ghost:${who}/${piste}`)));
  return Array.from(d.slice(0, 12), (x) => x.toString(16).padStart(2, "0")).join("");
}

async function hashWho(key: string, char: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`kunniataulu:${key}/${char}`)));
  return Array.from(d.slice(0, 12), (x) => x.toString(16).padStart(2, "0")).join("");
}

type Row = Record<string, SqlStorageValue>;

export class Scores extends DurableObject<Env> {
  private sql: SqlStorage;
  private keyRate = new Buckets();
  private netRate = new Buckets();
  private pruned = 0;
  private readonly exec: DayExec = (q, ...args) => this.sql.exec<Row>(q, ...args).toArray();
  private readonly hut = new HutBook(this.exec);
  private readonly rooms: RoomBook;
  private readonly quota: Quota;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS scores(
      board TEXT NOT NULL, period TEXT NOT NULL, who TEXT NOT NULL, nick TEXT NOT NULL,
      value REAL NOT NULL, rv REAL NOT NULL, detail TEXT NOT NULL, ts INTEGER NOT NULL,
      PRIMARY KEY(board, period, who)) WITHOUT ROWID`);
    this.sql.exec(`CREATE INDEX IF NOT EXISTS scores_rank ON scores(board, period, rv, ts)`);
    this.sql.exec(`CREATE INDEX IF NOT EXISTS scores_who ON scores(who)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS ghosts(
      piste TEXT NOT NULL, who TEXT NOT NULL, nick TEXT NOT NULL, time REAL NOT NULL, run TEXT NOT NULL, ts INTEGER NOT NULL,
      PRIMARY KEY(piste, who)) WITHOUT ROWID`);
    this.sql.exec(`CREATE INDEX IF NOT EXISTS ghosts_rank ON ghosts(piste, time)`);
    this.sql.exec(`CREATE INDEX IF NOT EXISTS ghosts_who ON ghosts(who)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v INTEGER NOT NULL)`);
    // pruning looks at every row and the object sleeps between players: a time kept in memory alone would mean a scan at each wake
    this.pruned = Number(this.exec(`SELECT v FROM meta WHERE k = 'pruned'`)[0]?.v ?? 0);
    migrateDayRuns(this.exec);
    migrateHut(this.exec);
    migrateHidden(this.exec);
    this.rooms = new RoomBook(this.exec, this.localTest);
    this.quota = new Quota(this.exec);
  }

  private get localTest(): boolean {
    return localTest(this.env);
  }

  private get debug(): boolean {
    return (this.env as { SCORES_DEBUG?: string }).SCORES_DEBUG === "1";
  }

  // The owner's calls: only worker/moderate.ts makes them, after asking for the key
  modLists(): ResultList[] {
    return resultLists(this.exec);
  }

  modResults(ask: ResultAsk): ResultPage {
    return resultPage(this.exec, ask, Date.now());
  }

  modResult(key: ResultKey, hide: boolean): boolean {
    return this.ctx.storage.transactionSync(() => setResult(this.exec, key, hide));
  }

  /** The day's use of the language model (worker/villager.ts), kept here because this object is the one that everybody shares. */
  async villagerAnswer(net: string, most: { net: number; all: number }): Promise<{ net: number; all: number } | null> {
    const now = Date.now();
    // the free amount starts over at midnight UTC
    const kind = `villager:${Math.floor(now / DAY_MS)}`;
    const tag = await this.quota.tagOf(net, kind);
    const used = { net: this.quota.used(kind, tag, now), all: this.quota.used(kind, "all", now) };
    if (used.net >= most.net || used.all >= most.all) return null;
    this.quota.count(kind, tag, now);
    this.quota.count(kind, "all", now);
    return used;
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
    if (room && keyOk) this.rooms.seen(room, netOfReq(req), now);

    if (req.method === "GET") {
      const who = keyOk && SCORE_CHAR_RE.test(char) ? await hashWho(key, char) : "";
      if (path === "/board") return this.board(url.searchParams.get("b"), url.searchParams.get("p"), who, now);
      if (path === "/summary") return this.summary(who, now);
      if (path === "/beaten") return await this.beaten(who);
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
    return this.submit(req, key, now, room);
  }

  /** The network is asked first, so that one network cannot fill the list of keys. */
  private busy(req: Request, kind: string, key: string, perKey: [number, number], perNet: [number, number], texts: [string, string]): Response | null {
    const wall = Date.now();
    if (!this.localTest && !this.netRate.take(`${kind}${netOfReq(req)}`, ...perNet, wall)) return err(429, texts[1]);
    return this.keyRate.take(`${kind}${key}`, ...perKey, wall) ? null : err(429, texts[0]);
  }

  private async today(req: Request, kind: string, max: number): Promise<{ fits(): boolean; count(): void }> {
    if (this.localTest) return { fits: () => true, count: () => {} };
    const tag = await this.quota.tag(req, kind);
    return { fits: () => this.quota.fits(kind, tag, max, Date.now()), count: () => this.quota.count(kind, tag, Date.now()) };
  }

  private onBoards(who: string): boolean {
    return this.exec(`SELECT 1 FROM scores WHERE who = ? LIMIT 1`, who).length > 0;
  }

  private async submit(req: Request, key: string, now: number, room: string): Promise<Response> {
    const busy = this.busy(
      req,
      "",
      key,
      [SCORES_BURST, SCORES_REFILL_MS],
      [NET_BURST, NET_REFILL_MS],
      ["Easy now. The scorekeeper writes with a pencil.", "Lots of records from your network. Try again in a bit."],
    );
    if (busy) return busy;
    const got = await readObject(req, SCORES_BODY_MAX);
    if (got.status !== 200) return got.status === 413 ? err(413, "Too much.") : err(400, "Bad request");
    const { body } = got;
    const char = typeof body.c === "string" ? body.c : "";
    if (!SCORE_CHAR_RE.test(char)) return err(400, "Bad character id");
    const list = Array.isArray(body.s) ? body.s.slice(0, SCORES_BATCH) : [];
    if (!list.length) return err(400, "No scores");
    const who = await hashWho(key, char);
    const names = await this.today(req, "names", NET_NAMES_PER_DAY);
    const known = this.onBoards(who);
    if (!known && list.some((e) => Array.isArray(e) && validScore(e[0], e[1])) && !names.fits())
      return err(429, "Lots of new names from your network today. Try again tomorrow.");
    const nick = cleanNick(body.nick) || "Tourist";
    const P = periodsAt(now);
    this.sql.exec(`UPDATE scores SET nick = ? WHERE who = ? AND nick <> ?`, nick, who, nick);
    this.sql.exec(`UPDATE ghosts SET nick = ? WHERE who = ? AND nick <> ?`, nick, who, nick);
    this.sql.exec(`UPDATE dayruns SET nick = ? WHERE who = ? AND nick <> ?`, nick, who, nick);
    this.sql.exec(`UPDATE hidden SET nick = ? WHERE who = ? AND nick <> ?`, nick, who, nick);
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
    if (!known && this.onBoards(who)) names.count();
    this.prune(now);
    for (const p of pushes) this.push(p.board, nick, p.value, p.period, now, room);
    return json({ res } satisfies SubmitReply);
  }

  private put(def: BoardDef, value: number, detail: string, who: string, nick: string, now: number, P: PeriodInfo, periods = PERIODS): SubmitResult {
    const rv = def.best === "max" ? -value : value;
    const out: SubmitResult = { b: def.id, ok: true, r: {}, up: [], took: {} };
    if (keptOut(this.exec, "score", def.id, who, rv)) return out;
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
    if (Math.abs(now - this.pruned) < DAY) return;
    this.pruned = now;
    this.sql.exec(`DELETE FROM scores WHERE period >= 'd' AND period < ?`, periodsAt(now - 2 * DAY).d);
    this.sql.exec(`DELETE FROM scores WHERE period >= 'w' AND period < ?`, periodsAt(now - 14 * DAY).w);
    pruneHidden(this.exec, now, dayOf(now));
    this.sql.exec(`INSERT INTO meta(k, v) VALUES('pruned', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v`, now);
  }

  private push(board: string, nick: string, value: number, period: Period, now: number, room: string): void {
    const body = JSON.stringify(["F", "s", board, nick, value, period]);
    for (const name of this.rooms.told(now, room)) {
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

  private async beaten(who: string): Promise<Response> {
    const out: BeatenReply = { boards: {}, pistes: {} };
    if (!who) return json(out);
    const newer = (b: Row, ts: number): 0 | 1 => (Number(b.ts) > ts ? 1 : 0);
    for (const m of this.exec(`SELECT board, rv, value, ts FROM scores WHERE who = ? AND period = 'a'`, who)) {
      const [board, rv, ts] = [String(m.board), Number(m.rv), Number(m.ts)];
      const by = this.exec(
        `SELECT nick, value, ts FROM scores WHERE board = ? AND period = 'a' AND rv < ? ORDER BY rv DESC, ts DESC LIMIT ?`,
        board,
        rv,
        BEATEN_BY,
      );
      out.boards[board] = { r: this.rank(board, "a", rv, ts), v: Number(m.value), by: by.map((b) => [String(b.nick), Number(b.value), newer(b as Row, ts)]) };
    }
    for (const m of this.exec(`SELECT piste, time, ts FROM ghosts WHERE who = ?`, who)) {
      const [piste, time, ts] = [String(m.piste), Number(m.time), Number(m.ts)];
      const ahead = this.exec(`SELECT who, nick, time, ts FROM ghosts WHERE piste = ? AND time < ? ORDER BY time DESC, ts DESC`, piste, time);
      const by = ahead.map(
        async (b): Promise<BeatenOf["by"][number]> => [String(b.nick), Number(b.time), newer(b as Row, ts), await runId(String(b.who), piste)],
      );
      out.pistes[piste] = { r: 1 + ahead.length, v: time, by: await Promise.all(by) };
    }
    return json(out);
  }

  private async ghostPut(req: Request, key: string, char: string, now: number): Promise<Response> {
    // one run is a few kilobytes and a player only improves a few times a session
    const busy = this.busy(
      req,
      "g",
      key,
      [4, 20_000],
      [12, 5000],
      ["Easy now. The ghost keeper is still writing the last one down.", "Lots of ghosts from your network. Try again in a bit."],
    );
    if (busy) return busy;
    if (!SCORE_CHAR_RE.test(char)) return err(400, "Bad character id");
    const got = await readObject(req, GHOST_BODY_MAX);
    if (got.status !== 200) return got.status === 413 ? err(413, "Too much.") : err(400, "Bad request");
    const { body } = got;
    const piste = typeof body.p === "string" ? body.p : "";
    const time = typeof body.t === "number" ? Math.round(body.t * 100) / 100 : NaN;
    const run = unpackRun(body.r, time);
    const metres = PISTE_M.get(piste);
    if (!metres) return err(400, "No such piste");
    if (!run) return err(400, "That run is not readable");
    if (!plausibleRun(run) || !onCourse(run, metres)) return err(400, "That does not look like a run");
    const who = await hashWho(key, char);
    const nick = cleanNick(body.nick) || "Tourist";
    const ghosts = await this.today(req, "ghosts", NET_GHOSTS_PER_DAY);
    const here = await this.today(req, `ghosts:${piste}`, NET_GHOSTS_PER_PISTE);
    if (keptOut(this.exec, "ghost", piste, who, time)) return json({ ok: false, rank: 0 } satisfies GhostPutReply);
    const have = this.sql.exec<Row>(`SELECT time FROM ghosts WHERE piste = ? AND who = ?`, piste, who).toArray()[0];
    const last = this.sql.exec<Row>(`SELECT time FROM ghosts WHERE piste = ? ORDER BY time, ts LIMIT 1 OFFSET ?`, piste, GHOST_KEEP - 1).toArray()[0];
    const improved = have ? time < Number(have.time) : !last || time < Number(last.time);
    if (improved) {
      if ((!have && !here.fits()) || !ghosts.fits()) return err(429, "Lots of ghosts from your network today. Try again tomorrow.");
      ghosts.count();
      if (!have) here.count();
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
    return json(this.dayReply(day, course.id, who, q.get("g") === "1"));
  }

  /** A player whose run is hidden still gets their own place: without one the game would send the run again and again. */
  private dayReply(day: number, course: string, who: string, ghosts: boolean): DayReply {
    const r = readDay(this.exec, day, course, who, ghosts);
    const mine = r.me || !who ? null : hiddenDay(this.exec, day, course, who);
    if (!mine) return r;
    const ahead = this.exec(
      `SELECT COUNT(*) AS n FROM dayruns WHERE day = ? AND course = ? AND (score < ? OR (score = ? AND ts < ?))`,
      day,
      course,
      mine.score,
      mine.score,
      mine.ts,
    );
    return { ...r, n: r.n + 1, me: { score: mine.score, place: 1 + Number(ahead[0].n) } };
  }

  private async dayPut(req: Request, key: string, char: string, now: number): Promise<Response> {
    const busy = this.busy(req, "d", key, [4, 20_000], [12, 5000], ["Easy now. One run at a time.", "Lots of runs from your network. Try again in a bit."]);
    if (busy) return busy;
    if (!SCORE_CHAR_RE.test(char)) return err(400, "Bad character id");
    const got = await readObject(req, GHOST_BODY_MAX);
    if (got.status !== 200) return got.status === 413 ? err(413, "Too much.") : err(400, "Bad request");
    const { body } = got;
    const day = body.d;
    const course = dayCourse(body.k);
    if (!course || !dayOpen(day, dayOf(now))) return err(400, "That run is over");
    const time = typeof body.t === "number" ? Math.round(body.t * 100) / 100 : NaN;
    const score = typeof body.v === "number" ? Math.round(body.v * 100) / 100 : NaN;
    const run = unpackRun(body.r, time);
    if (!run || !plausibleRun(run) || !onCourse(run, course.m) || !plausibleScore(course.rule, time, score)) return err(400, "That does not look like a run");
    const who = await hashWho(key, char);
    const runs = await this.today(req, "dayruns", NET_DAYRUNS_PER_DAY);
    if (hiddenDay(this.exec, day, course.id, who)) return json(this.dayReply(day, course.id, who, false));
    if (!hasDayRun(this.exec, day, course.id, who) && !runs.fits()) return err(429, "Lots of runs from your network today. Try again tomorrow.");
    const put = putDayRun(this.exec, { day, id: course.id, who, nick: cleanNick(body.nick) || "Tourist", score, time, run: body.r as string, ts: now });
    if (put === "full") return err(409, "Today's table is full.");
    if (put === "new") runs.count();
    return json(this.dayReply(day, course.id, who, false));
  }

  private async hutPost(req: Request, key: string, char: string, now: number): Promise<Response> {
    const busy = this.busy(
      req,
      "h",
      key,
      [6, 3000],
      [20, 2000],
      ["Easy now. The hut has been here for eighty years.", "It is crowded in the hut. Try again in a bit."],
    );
    if (busy) return busy;
    if (!SCORE_CHAR_RE.test(char)) return err(400, "Bad character id");
    const got = await readObject(req, HUT_BODY_MAX);
    if (got.status !== 200) return got.status === 413 ? err(413, "Too much.") : err(400, "Bad request");
    const { body } = got;
    const act = cleanAct(body);
    if (!act) return err(400, "Nobody does that in the hut");
    const who = await hashWho(key, char);
    const day = dayOf(now);
    const visitors = await this.today(req, "hut", NET_HUT_PER_DAY);
    const came = cameToday(this.exec, who, day);
    const crowded = !came && !visitors.fits();
    const visitor = { who, nick: cleanNick(body.nick) || "Tourist", day, now };
    const done = crowded ? null : this.ctx.storage.transactionSync(() => this.hut.act(act, visitor));
    if (done && !came) visitors.count();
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
    for (const { who } of this.sql.exec<Row>(`SELECT who FROM ghosts WHERE piste = ? ORDER BY time LIMIT ?`, piste, GHOST_KEEP).toArray()) {
      if ((await runId(String(who), piste)) !== id) continue;
      const r = this.sql.exec<Row>(`SELECT nick, time, run FROM ghosts WHERE piste = ? AND who = ?`, piste, who).toArray()[0];
      if (r) return json({ piste, id, nick: String(r.nick), time: Number(r.time), run: String(r.run) } satisfies GhostRun);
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
