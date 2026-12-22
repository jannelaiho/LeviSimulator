import { maySign, NO_LINE } from "../src/hut/lines";
import {
  BOOK_DAYS,
  BOOK_ROWS,
  FIRE_LOGS,
  FIRE_MS,
  type HutAct,
  type HutReply,
  type HutRow,
  PAGES_MAX,
  VISITS_DAY_MAX,
  WARDEN_LOGS,
  ARMS_MAX,
} from "../src/hut/proto";
import { fits, mayBurn } from "../src/hut/limits";
import type { DayExec } from "./dayrunDb";

export interface HutVisitor {
  who: string;
  nick: string;
  day: number;
  now: number;
}

const WARDEN = "warden";

export function migrateHut(exec: DayExec): void {
  exec(`CREATE TABLE IF NOT EXISTS hut(
    day INTEGER NOT NULL, who TEXT NOT NULL, nick TEXT NOT NULL, line INTEGER NOT NULL, stacked INTEGER NOT NULL, remain INTEGER NOT NULL,
    took INTEGER NOT NULL, warmed TEXT NOT NULL, warmedAt INTEGER NOT NULL, ts INTEGER NOT NULL, PRIMARY KEY(day, who)) WITHOUT ROWID`);
  exec(`CREATE INDEX IF NOT EXISTS hut_who ON hut(who)`);
  exec(`CREATE INDEX IF NOT EXISTS hut_ts ON hut(ts)`);
  exec(`CREATE TABLE IF NOT EXISTS hutfire(id INTEGER PRIMARY KEY, until INTEGER NOT NULL, nick TEXT NOT NULL)`);
}

const one = (exec: DayExec, sql: string, ...args: (string | number)[]): Record<string, unknown> | undefined => exec(sql, ...args)[0];
const num = (row: Record<string, unknown> | undefined, key: string): number => Number(row?.[key] ?? 0);

function wardenCame(exec: DayExec, day: number, now: number): void {
  if (one(exec, `SELECT 1 AS n FROM hut WHERE day >= ? LIMIT 1`, day - BOOK_DAYS)) return;
  exec(
    `INSERT OR IGNORE INTO hut(day, who, nick, line, stacked, remain, took, warmed, warmedAt, ts) VALUES(?, ?, 'The warden', 0, ?, ?, 0, '', 0, ?)`,
    day,
    WARDEN,
    WARDEN_LOGS,
    WARDEN_LOGS,
    now,
  );
}

const woodIn = (exec: DayExec, day: number): number => num(one(exec, `SELECT SUM(remain) AS n FROM hut WHERE day >= ?`, day - BOOK_DAYS), "n");

const fireNow = (exec: DayExec, now: number): { ms: number; nick: string } => {
  const f = one(exec, `SELECT until, nick FROM hutfire WHERE id = 1`);
  const ms = Math.max(0, num(f, "until") - now);
  return { ms, nick: ms ? String(f?.nick ?? "") : "" };
};

export const cameToday = (exec: DayExec, who: string, day: number): boolean => !!one(exec, `SELECT 1 AS n FROM hut WHERE day = ? AND who = ?`, day, who);

function visit(exec: DayExec, v: HutVisitor): { stacked: number; took: number } | null {
  const had = one(exec, `SELECT stacked, took FROM hut WHERE day = ? AND who = ?`, v.day, v.who);
  if (had) return { stacked: num(had, "stacked"), took: num(had, "took") };
  if (num(one(exec, `SELECT COUNT(*) AS n FROM hut WHERE day = ?`, v.day), "n") >= VISITS_DAY_MAX) return null;
  return { stacked: 0, took: 0 };
}

function open(exec: DayExec, v: HutVisitor): void {
  exec(
    `INSERT INTO hut(day, who, nick, line, stacked, remain, took, warmed, warmedAt, ts) VALUES(?, ?, ?, ?, 0, 0, 0, '', 0, ?)
     ON CONFLICT(day, who) DO UPDATE SET nick = excluded.nick, ts = excluded.ts`,
    v.day,
    v.who,
    v.nick,
    NO_LINE,
    v.now,
  );
}

function burn(exec: DayExec, v: HutVisitor): void {
  let need = FIRE_LOGS;
  for (const r of exec(`SELECT day, who, remain FROM hut WHERE day >= ? AND remain > 0 ORDER BY day, ts, who LIMIT ?`, v.day - BOOK_DAYS, FIRE_LOGS)) {
    const n = Math.min(need, Number(r.remain));
    exec(`UPDATE hut SET remain = remain - ? WHERE day = ? AND who = ?`, n, Number(r.day), String(r.who));
    if (r.who !== v.who) exec(`UPDATE hut SET warmed = ?, warmedAt = ? WHERE day = ? AND who = ?`, v.nick, v.now, Number(r.day), String(r.who));
    need -= n;
    if (!need) return;
  }
}

export function cleanAct(body: Record<string, unknown> | null): HutAct | null {
  if (body?.a === "light") return { a: "light" };
  if (body?.a === "stack" && Number.isInteger(body.n) && Number(body.n) >= 1 && Number(body.n) <= ARMS_MAX) return { a: "stack", n: Number(body.n) };
  if (body?.a === "sign" && Number.isInteger(body.line)) return { a: "sign", line: Number(body.line) };
  return null;
}

/** Returns how many logs moved, or 1 for a signature; 0 when it is not possible now, null when the book is full for today. */
export function actInHut(exec: DayExec, act: HutAct, v: HutVisitor): number | null {
  wardenCame(exec, v.day, v.now);
  const mine = visit(exec, v);
  if (!mine) return null;
  const wood = woodIn(exec, v.day);
  let done = 1;
  if (act.a === "light") {
    if (fireNow(exec, v.now).ms > 0 || !mayBurn(wood, mine.took)) return 0;
    open(exec, v);
    burn(exec, v);
    exec(`UPDATE hut SET took = took + ? WHERE day = ? AND who = ?`, FIRE_LOGS, v.day, v.who);
    exec(`INSERT OR REPLACE INTO hutfire(id, until, nick) VALUES(1, ?, ?)`, v.now + FIRE_MS, v.nick);
  } else if (act.a === "stack") {
    done = fits(act.n, wood, mine.stacked);
    if (!done) return 0;
    open(exec, v);
    exec(`UPDATE hut SET stacked = stacked + ?, remain = remain + ? WHERE day = ? AND who = ?`, done, done, v.day, v.who);
  } else {
    if (!maySign(act.line, mine.stacked > 0)) return 0;
    open(exec, v);
    exec(`UPDATE hut SET line = ? WHERE day = ? AND who = ?`, act.line, v.day, v.who);
  }
  exec(`DELETE FROM hut WHERE day < ?`, v.day - BOOK_DAYS);
  exec(`DELETE FROM hut WHERE ts < (SELECT ts FROM hut ORDER BY ts DESC LIMIT 1 OFFSET ?) AND remain = 0`, PAGES_MAX - 1);
  return done;
}

function sinceLast(exec: DayExec, who: string): HutReply["since"] {
  const last = num(one(exec, `SELECT MAX(ts) AS ts FROM hut WHERE who = ?`, who), "ts");
  if (!last) return null;
  const after = one(
    exec,
    `SELECT COUNT(DISTINCT who) AS n, COUNT(DISTINCT CASE WHEN stacked > 0 THEN who END) AS wood FROM hut WHERE ts > ? AND who <> ? AND who <> ?`,
    last,
    who,
    WARDEN,
  );
  const warmed = one(exec, `SELECT warmed FROM hut WHERE who = ? AND warmedAt > ? ORDER BY warmedAt DESC LIMIT 1`, who, last);
  return { n: num(after, "n"), wood: num(after, "wood"), warmed: String(warmed?.warmed ?? "") };
}

interface Page {
  day: number;
  wood: number;
  from: string;
  rows: Record<string, unknown>[];
}

/** Keeps what is the same for every reader in memory: the free plan counts every row a query looks at. */
export class HutBook {
  private page: Page | null = null;

  constructor(private readonly exec: DayExec) {}

  /** Something in the table changed. */
  turn(): void {
    this.page = null;
  }

  private open(day: number, now: number): Page {
    if (this.page?.day === day) return this.page;
    const { exec } = this;
    wardenCame(exec, day, now);
    const next = one(exec, `SELECT nick FROM hut WHERE day >= ? AND remain > 0 ORDER BY day, ts, who LIMIT 1`, day - BOOK_DAYS);
    const rows = exec(
      `SELECT day, who, nick, line, stacked, took, warmed FROM hut WHERE day >= ? AND (line >= 0 OR took > 0 OR stacked > 0) ORDER BY ts DESC, who LIMIT ?`,
      day - BOOK_DAYS,
      BOOK_ROWS,
    );
    this.page = { day, wood: woodIn(exec, day), from: String(next?.nick ?? ""), rows };
    return this.page;
  }

  act(act: HutAct, v: HutVisitor): number | null {
    const done = actInHut(this.exec, act, v);
    if (done) this.turn();
    return done;
  }

  read(who: string, day: number, now: number): HutReply {
    const { exec } = this;
    const { wood, from, rows } = this.open(day, now);
    const fire = fireNow(exec, now);
    const mine = who ? one(exec, `SELECT stacked, took, line FROM hut WHERE day = ? AND who = ?`, day, who) : undefined;
    return {
      day,
      wood,
      from,
      fire: fire.ms,
      lit: fire.nick,
      me: { left: num(mine, "stacked"), took: num(mine, "took"), line: mine ? num(mine, "line") : NO_LINE },
      rows: rows.map((r): HutRow => {
        const own = !!who && r.who === who;
        const signed = Number(r.line) >= 0;
        return [
          Number(r.day),
          signed || own ? String(r.nick) : "",
          Number(r.line),
          Number(r.stacked),
          Number(r.took),
          own ? 1 : 0,
          own ? String(r.warmed) : "",
        ];
      }),
      since: who ? sinceLast(exec, who) : null,
    };
  }
}
