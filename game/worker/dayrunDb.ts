import { STRIDE, type Run } from "../src/ghost/model";
import { COURSES } from "../src/dayrun/plan";
import { DAY_GHOSTS, DAY_KEEP_DAYS, DAY_ROWS_MAX, DAY_RUNS_FAST, DAY_RUNS_NEW, DAY_TOP, type DayGhost, type DayReply } from "../src/dayrun/proto";

export type DayExec = (sql: string, ...args: (string | number | null)[]) => Record<string, unknown>[];

export interface DayEntry {
  day: number;
  id: string;
  who: string;
  nick: string;
  score: number;
  time: number;
  run: string;
  ts: number;
}

export function migrateDayRuns(exec: DayExec): void {
  exec(`CREATE TABLE IF NOT EXISTS dayruns(
    day INTEGER NOT NULL, course TEXT NOT NULL, who TEXT NOT NULL, nick TEXT NOT NULL, score REAL NOT NULL, time REAL NOT NULL,
    run TEXT, ts INTEGER NOT NULL, PRIMARY KEY(day, course, who)) WITHOUT ROWID`);
  exec(`CREATE INDEX IF NOT EXISTS dayruns_who ON dayruns(who)`);
}

export const dayCourse = (id: unknown) => COURSES.find((c) => c.id === id) ?? null;

export const dayOpen = (day: unknown, today: number): day is number => day === today || day === today - 1;

const MISSED_M = 60;
const CUT = 0.7;

export function onCourse(run: Run, metres: number): boolean {
  const { d } = run;
  if (d[3] > MISSED_M) return false;
  if (d[d.length - STRIDE + 3] < metres - MISSED_M) return false;
  let path = 0;
  for (let i = STRIDE; i < d.length; i += STRIDE) path += Math.hypot(d[i] - d[i - STRIDE], d[i + 1] - d[i - STRIDE + 1]);
  return path >= (metres - MISSED_M) * CUT;
}

const count = (exec: DayExec, sql: string, ...args: (string | number)[]): number => Number(exec(sql, ...args)[0]?.n ?? 0);

export const hasDayRun = (exec: DayExec, day: number, id: string, who: string): boolean =>
  exec(`SELECT 1 AS n FROM dayruns WHERE day = ? AND course = ? AND who = ?`, day, id, who).length > 0;

export function putDayRun(exec: DayExec, e: DayEntry): "new" | "had" | "full" {
  if (hasDayRun(exec, e.day, e.id, e.who)) return "had";
  if (count(exec, `SELECT COUNT(*) AS n FROM dayruns WHERE day = ? AND course = ?`, e.day, e.id) >= DAY_ROWS_MAX) return "full";
  exec(
    `INSERT INTO dayruns(day, course, who, nick, score, time, run, ts) VALUES(?, ?, ?, ?, ?, ?, ?, ?)`,
    e.day,
    e.id,
    e.who,
    e.nick,
    e.score,
    e.time,
    e.run,
    e.ts,
  );
  exec(
    `UPDATE dayruns SET run = NULL WHERE day = ?1 AND course = ?2 AND run IS NOT NULL
       AND who NOT IN (SELECT who FROM dayruns WHERE day = ?1 AND course = ?2 AND run IS NOT NULL ORDER BY score, ts LIMIT ?3)
       AND who NOT IN (SELECT who FROM dayruns WHERE day = ?1 AND course = ?2 AND run IS NOT NULL ORDER BY ts DESC LIMIT ?4)`,
    e.day,
    e.id,
    DAY_RUNS_FAST,
    DAY_RUNS_NEW,
  );
  exec(`DELETE FROM dayruns WHERE day < ?`, e.day - DAY_KEEP_DAYS);
  return "new";
}

export function spread<T>(list: readonly T[], n: number): T[] {
  if (list.length <= n) return [...list];
  return Array.from({ length: n }, (_, i) => list[Math.round((i * (list.length - 1)) / (n - 1))]);
}

export function readDay(exec: DayExec, day: number, id: string, who: string, ghosts: boolean): DayReply {
  const rows = exec(`SELECT who, nick, score FROM dayruns WHERE day = ? AND course = ? ORDER BY score, ts LIMIT ?`, day, id, DAY_TOP);
  const n = count(exec, `SELECT COUNT(*) AS n FROM dayruns WHERE day = ? AND course = ?`, day, id);
  const m = who ? exec(`SELECT score, ts FROM dayruns WHERE day = ? AND course = ? AND who = ?`, day, id, who)[0] : undefined;
  const me = m && {
    score: Number(m.score),
    place:
      1 +
      count(
        exec,
        `SELECT COUNT(*) AS n FROM dayruns WHERE day = ? AND course = ? AND (score < ? OR (score = ? AND ts < ?))`,
        day,
        id,
        Number(m.score),
        Number(m.score),
        Number(m.ts),
      ),
  };
  const runs = ghosts
    ? exec(`SELECT nick, time, run FROM dayruns WHERE day = ? AND course = ? AND run IS NOT NULL AND who <> ? ORDER BY score, ts`, day, id, who)
    : [];
  return {
    day,
    id,
    n,
    me: me ?? null,
    rows: rows.map((r, i) => [i + 1, String(r.nick), Number(r.score), who && r.who === who ? 1 : 0]),
    ghosts: spread(runs, DAY_GHOSTS).map((r): DayGhost => [String(r.nick), Number(r.time), String(r.run)]),
  };
}
