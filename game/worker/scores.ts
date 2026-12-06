/**
 * (scores) Kunniataulu, the leaderboards: ONE global SQLite-backed Durable Object ("Scores", name "global")
 * for all rooms, like the Frostagram feed (worker/feed.ts). Boards come from the shared registry
 * (src/scores/boards.ts), limits and wire types from src/scores/proto.ts.
 *
 * Storage: one row per board × period × player, only that player's best:
 *   scores(board, period, who, nick, value, rv, detail, ts)   PRIMARY KEY(board, period, who)
 *     period  "a" (all time) · "w2026-49" (ISO week) · "d2026-12-05" (day), cut in Europe/Helsinki on the server clock
 *     who     SHA-256(browser key + "/" + character id), 24 hex chars: nothing personal is stored
 *     rv      rank value, smaller = better (−value on "max" boards), so every table is ORDER BY rv, ts
 *   The best SCORES_KEEP rows per board and period are kept; days older than 2 days and weeks older than 2 weeks
 *   are deleted (yesterday / last week stay for the "last winner" line).
 *   rooms(name, t): rooms whose players used the boards lately; they get the live "#1 taken" push.
 *
 * Routes (worker/index.ts forwards /api/scores*):
 *   POST /api/scores?room=            { nick, c, s: [[board, value, detail?], …] } -> SubmitReply
 *   GET  /api/scores/board?b=&p=&c=   one table (top SCORES_TOP + my row)           -> BoardReply
 *   GET  /api/scores/summary?c=       leaders + my ranks on every board             -> SummaryReply
 *   POST /api/scores/debug/fill?b=&n= only with the SCORES_DEBUG=1 var (wrangler dev --var SCORES_DEBUG:1);
 *                                     with it, ?now=<ms> also overrides the clock (period tests)
 * Anti-abuse: unknown boards and values outside a board's min / max are rejected, nicknames go through
 * cleanNick, POSTs are rate-limited per browser key and per IP (memory only). Scores are still client-reported:
 * this is a hobby game, the limits only keep the tables sane.
 */
import { DurableObject } from "cloudflare:workers";
import { cleanRoom } from "../src/net/protocol";
import { BOARDS, boardOf, type BoardDef } from "../src/scores/boards";
import {
  cleanDetail,
  cleanNick,
  PERIODS,
  periodsAt,
  SCORE_CHAR_RE,
  SCORE_KEY_RE,
  SCORES_BATCH,
  SCORES_BURST,
  SCORES_KEEP,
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

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** per IP (memory only): looser than per key (shared NATs), stops key cycling */
const IP_BURST = 30;
const IP_REFILL_MS = 1000;

const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const err = (status: number, error: string) => json({ error }, status);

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
  }

  private get debug(): boolean {
    return (this.env as unknown as { SCORES_DEBUG?: string }).SCORES_DEBUG === "1";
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
      // reading needs no identity; with one, "my" rows are marked
      const who = keyOk && SCORE_CHAR_RE.test(char) ? await hashWho(key, char) : "";
      if (path === "/board") return this.board(url.searchParams.get("b"), url.searchParams.get("p"), who, now);
      if (path === "/summary") return this.summary(who, now);
      return err(404, "Not found");
    }
    if (req.method !== "POST") return err(405, "Method not allowed");
    if (!keyOk) return err(400, "Missing score key");
    if (path === "/debug/fill") return this.debugFill(url.searchParams.get("b"), Number(url.searchParams.get("n")) || 0, now);
    if (path !== "/") return err(404, "Not found");
    return this.submit(req, key, now);
  }

  // ------------------------------------------------------------------ submit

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
    const wall = Date.now(); // rate limits always run on the real clock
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
    // a renamed player is renamed on every table
    this.sql.exec(`UPDATE scores SET nick = ? WHERE who = ? AND nick <> ?`, nick, who, nick);

    const res: SubmitResult[] = [];
    const pushes: { board: string; value: number; period: Period }[] = [];
    for (const e of list) {
      const a = Array.isArray(e) ? e : [];
      const ok = validScore(a[0], a[1]);
      if (!ok) {
        res.push({ b: String(a[0] ?? "").slice(0, 32), ok: false });
        continue;
      }
      const r = this.put(ok.def, ok.value, cleanDetail(a[2]), who, nick, now, P);
      res.push(r);
      // tell the rooms when a week's or the all-time #1 changed hands (not a first entry, not a day's lead: the chat is
      // for people, so only the rare ones): the widest period only
      const p = (["a", "w"] as const).find((q) => r.took?.[q]);
      if (p) pushes.push({ board: ok.def.id, value: ok.value, period: p });
    }
    this.prune(now);
    for (const p of pushes) this.push(p.board, nick, p.value, p.period, now);
    return json({ res } satisfies SubmitReply);
  }

  /** Store a score in the three periods where it beats my old one; report my ranks. */
  private put(def: BoardDef, value: number, detail: string, who: string, nick: string, now: number, P: PeriodInfo): SubmitResult {
    const rv = def.best === "max" ? -value : value;
    const out: SubmitResult = { b: def.id, ok: true, r: {}, up: [], took: {} };
    for (const p of PERIODS) {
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
        // a new row: keep only the best SCORES_KEEP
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
      if (rank > SCORES_KEEP) continue; // didn't make the cut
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

  /** Old days / weeks go (string compare works: the keys are zero-padded). At most once an hour. */
  private prune(now: number): void {
    if (Math.abs(now - this.pruned) < HOUR) return;
    this.pruned = now;
    this.sql.exec(`DELETE FROM scores WHERE period >= 'd' AND period < ?`, periodsAt(now - 2 * DAY).d);
    this.sql.exec(`DELETE FROM scores WHERE period >= 'w' AND period < ?`, periodsAt(now - 14 * DAY).w);
    this.sql.exec(`DELETE FROM rooms WHERE t <= ?`, now - 2 * HOUR);
  }

  /**
   * "nick is the new #1" (this week / all time) to every room that used the boards in the last 2 h. The Room DO
   * relays the text to its sockets through its existing Frostagram relay (worker/room.ts "/feed-notify", tag "F").
   */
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

  // ------------------------------------------------------------------ read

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

  /** Test hook (SCORES_DEBUG=1 only): n made-up rows on a board (all three periods), to exercise trimming and a full table. */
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
