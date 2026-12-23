import { COURSES } from "../src/dayrun/plan";
import { DAY_KEEP_DAYS } from "../src/dayrun/proto";
import { BOARDS, boardOf } from "../src/scores/boards";
import { fmtScore, periodsAt, SCORES_TOP } from "../src/scores/proto";
import { lapTime } from "../src/sim/lapTime";
import type { DayExec } from "./dayrunDb";

export type ResultKind = "score" | "ghost" | "day";

export interface ResultKey {
  kind: ResultKind;
  /** a board, a piste, or a run of the day as "day/course" */
  place: string;
  who: string;
  value: number;
}

export interface ResultItem extends ResultKey {
  nick: string;
  title: string;
  text: string;
  detail: string;
  when: string[];
  ts: number;
  hidden: boolean;
}

export interface ResultPage {
  items: ResultItem[];
  more: boolean;
}

export interface ResultList {
  kind: ResultKind;
  place: string;
  title: string;
}

export type ResultAsk = { kind: ResultKind; place: string } | { name: string } | { hidden: true };

type Row = Record<string, unknown>;

export const RESULTS_MAX = 200;
const DAY = 86_400_000;

/** Hidden rows live here instead of in their own tables, so no player's query has to know of them, nor does an older version of the game. */
export function migrateHidden(exec: DayExec): void {
  exec(`CREATE TABLE IF NOT EXISTS hidden(
    kind TEXT NOT NULL, place TEXT NOT NULL, who TEXT NOT NULL, period TEXT NOT NULL, rv REAL NOT NULL, value REAL NOT NULL,
    nick TEXT NOT NULL, detail TEXT NOT NULL, time REAL NOT NULL, run TEXT, ts INTEGER NOT NULL,
    PRIMARY KEY(kind, place, who, period, rv)) WITHOUT ROWID`);
  exec(`CREATE INDEX IF NOT EXISTS hidden_who ON hidden(who)`);
}

const rvOf = (kind: ResultKind, place: string, value: number): number => (kind === "score" && boardOf(place)?.best === "max" ? -value : value);

const dayPlace = (place: string): [number, string] => {
  const cut = place.indexOf("/");
  return [Number(place.slice(0, cut)), place.slice(cut + 1)];
};

/** What the owner hid, and anything better, stays out when it is sent again. A lesser result is a new one. */
export function keptOut(exec: DayExec, kind: ResultKind, place: string, who: string, rv: number): boolean {
  const worst = exec(`SELECT MAX(rv) AS rv FROM hidden WHERE kind IN (?1, ?1 || '.bar') AND place = ?2 AND who = ?3`, kind, place, who)[0]?.rv;
  return typeof worst === "number" && rv <= worst;
}

export function hiddenDay(exec: DayExec, day: number, course: string, who: string): { score: number; ts: number } | null {
  const r = exec(`SELECT value, ts FROM hidden WHERE kind = 'day' AND place = ? AND who = ? ORDER BY rv LIMIT 1`, `${day}/${course}`, who)[0];
  return r ? { score: Number(r.value), ts: Number(r.ts) } : null;
}

export function pruneHidden(exec: DayExec, now: number, today: number): void {
  exec(`DELETE FROM hidden WHERE kind IN ('score', 'score.under') AND period >= 'd' AND period < ?`, periodsAt(now - 2 * DAY).d);
  exec(`DELETE FROM hidden WHERE kind IN ('score', 'score.under') AND period >= 'w' AND period < ?`, periodsAt(now - 14 * DAY).w);
  exec(`DELETE FROM hidden WHERE kind IN ('day', 'day.under') AND CAST(place AS INTEGER) < ?`, today - DAY_KEEP_DAYS);
  exec(
    `DELETE FROM hidden WHERE kind = 'score.bar' AND NOT EXISTS(SELECT 1 FROM hidden h WHERE h.kind = 'score' AND h.place = hidden.place AND h.who = hidden.who)`,
  );
}

/** A player's own row in each table, as the columns of `hidden` from `place` on. */
const LIVE: Record<ResultKind, { row: string; cols: string; rv: string }> = {
  score: { row: `FROM scores WHERE board = ?1 AND who = ?2`, cols: `board, who, period, rv, value, nick, detail, 0, NULL, ts`, rv: "rv" },
  ghost: { row: `FROM ghosts WHERE piste = ?1 AND who = ?2`, cols: `piste, who, '', time, time, nick, '', time, run, ts`, rv: "time" },
  day: { row: `FROM dayruns WHERE day || '/' || course = ?1 AND who = ?2`, cols: `?1, who, '', score, score, nick, '', time, run, ts`, rv: "score" },
};
const INTO = `INSERT OR REPLACE INTO hidden(kind, place, who, period, rv, value, nick, detail, time, run, ts)`;
const THEIRS = `WHERE place = ?1 AND who = ?2`;

/**
 * False when it is gone. Run it in a transaction.
 * Beside the hidden rows the table holds two more kinds: "score.under" is a lesser result that a better one covers, for when the
 * better one is hidden again; "score.bar" remembers what was hidden after the day or week it was on is over.
 */
export function setResult(exec: DayExec, { kind, place, who, value }: ResultKey, hide: boolean): boolean {
  const rv = rvOf(kind, place, value);
  const { row, cols, rv: best } = LIVE[kind];
  if (hide) {
    exec(`${INTO} SELECT '${kind}', ${cols} ${row} AND ${best} <= ?3`, place, who, rv);
    if (!exec(`DELETE ${row} AND ${best} <= ?3 RETURNING who`, place, who, rv).length) return false;
    exec(`UPDATE OR REPLACE hidden SET kind = '${kind}' ${THEIRS} AND kind = '${kind}.under' AND rv <= ?3`, place, who, rv);
    if (kind === "score") exec(`${INTO} VALUES('score.bar', ?1, ?2, '', ?3, ?4, '', '', 0, NULL, 0)`, place, who, rv, value);
  } else {
    if (!exec(`UPDATE OR REPLACE hidden SET kind = '${kind}.under' ${THEIRS} AND kind = '${kind}' AND rv = ?3 RETURNING who`, place, who, rv).length)
      return false;
    exec(`${INTO} SELECT '${kind}.under', ${cols} ${row}`, place, who);
    if (kind === "score") lowerBar(exec, place, who, rv);
  }
  bringBack(exec, kind, place, who);
  if (kind === "score") nextBest(exec, place, who);
  return true;
}

/** What is still hidden keeps its bar; once nothing is, none is left. */
function lowerBar(exec: DayExec, place: string, who: string, rv: number): void {
  const still = exec(`SELECT rv, value FROM hidden ${THEIRS} AND kind = 'score' ORDER BY rv DESC LIMIT 1`, place, who)[0];
  if (!still) return void exec(`DELETE FROM hidden ${THEIRS} AND kind = 'score.bar'`, place, who);
  exec(`DELETE FROM hidden ${THEIRS} AND kind = 'score.bar' AND rv = ?3`, place, who, rv);
  exec(`${INTO} VALUES('score.bar', ?1, ?2, '', ?3, ?4, '', '', 0, NULL, 0)`, place, who, Number(still.rv), Number(still.value));
}

/** An honest result made while a false one held the all-time place is only on the lists of its day and week. */
function nextBest(exec: DayExec, place: string, who: string): void {
  exec(
    `INSERT INTO scores(board, period, who, nick, value, rv, detail, ts) SELECT board, 'a', who, nick, value, rv, detail, ts
     FROM scores WHERE board = ?1 AND who = ?2 ORDER BY rv, ts LIMIT 1
     ON CONFLICT(board, period, who) DO UPDATE SET value = excluded.value, rv = excluded.rv, detail = excluded.detail, ts = excluded.ts WHERE excluded.rv < rv`,
    place,
    who,
  );
}

function bringBack(exec: DayExec, kind: ResultKind, place: string, who: string): void {
  const from = `FROM hidden ${THEIRS} AND kind = '${kind}.under'`;
  if (kind === "score")
    exec(
      `INSERT INTO scores(board, period, who, nick, value, rv, detail, ts) SELECT place, period, who, nick, value, rv, detail, ts ${from}
       ON CONFLICT(board, period, who) DO UPDATE SET value = excluded.value, rv = excluded.rv, detail = excluded.detail, ts = excluded.ts WHERE excluded.rv < rv`,
      place,
      who,
    );
  else if (kind === "ghost")
    exec(
      `INSERT INTO ghosts(piste, who, nick, time, run, ts) SELECT place, who, nick, time, run, ts ${from}
       ON CONFLICT(piste, who) DO UPDATE SET time = excluded.time, run = excluded.run, ts = excluded.ts WHERE excluded.time < time`,
      place,
      who,
    );
  else
    exec(
      `INSERT INTO dayruns(day, course, who, nick, score, time, run, ts) SELECT ?3, ?4, who, nick, value, time, run, ts ${from}
       ON CONFLICT(day, course, who) DO UPDATE SET score = excluded.score, time = excluded.time, run = excluded.run, ts = excluded.ts WHERE excluded.score < score`,
      place,
      who,
      ...dayPlace(place),
    );
}

const SCORE_SQL = `SELECT 'score' AS kind, board AS place, who, period, value, rv, nick, detail, ts, 0 AS off FROM scores`;
const GHOST_SQL = `SELECT 'ghost' AS kind, piste AS place, who, '' AS period, time AS value, time AS rv, nick, '' AS detail, ts, 0 AS off FROM ghosts`;
const DAY_SQL = `SELECT 'day' AS kind, day || '/' || course AS place, who, '' AS period, score AS value, score AS rv, nick, '' AS detail, ts, 0 AS off FROM dayruns`;
const HIDDEN_SQL = `SELECT kind, place, who, period, value, rv, nick, detail, ts, 1 AS off FROM hidden WHERE kind IN ('score', 'ghost', 'day')`;

const dayName = (day: number): string => new Date(day * DAY).toISOString().slice(0, 10);

export function titleOf(kind: ResultKind, place: string): string {
  if (kind === "score") return boardOf(place)?.title ?? place;
  if (kind === "ghost") return `Ghost, ${place}`;
  const [day, id] = dayPlace(place);
  return `Run of the day ${dayName(day)}, ${COURSES.find((c) => c.id === id)?.title ?? id}`;
}

function textOf(kind: ResultKind, place: string, value: number): string {
  if (kind !== "score") return lapTime(value, 2);
  const def = boardOf(place);
  return def ? fmtScore(def, value) : String(value);
}

function items(rows: Row[], now: number): ResultItem[] {
  const P = periodsAt(now);
  const names: Record<string, string> = {
    [P.a]: "all time",
    [P.w]: "this week",
    [P.d]: "today",
    [periodsAt(now - DAY).d]: "yesterday",
    [periodsAt(now - 7 * DAY).w]: "last week",
  };
  const out = new Map<string, ResultItem>();
  for (const r of rows) {
    const kind = r.kind as ResultKind;
    const place = String(r.place);
    const value = Number(r.value);
    const key = `${r.off} ${kind} ${place} ${r.who} ${value}`;
    let it = out.get(key);
    if (!it) {
      it = {
        kind,
        place,
        who: String(r.who),
        value,
        nick: String(r.nick),
        title: titleOf(kind, place),
        text: textOf(kind, place, value),
        detail: String(r.detail),
        when: [],
        ts: Number(r.ts),
        hidden: Number(r.off) === 1,
      };
      out.set(key, it);
    }
    if (r.period) it.when.push(names[String(r.period)] ?? String(r.period).slice(1));
  }
  return [...out.values()];
}

function listed(exec: DayExec, kind: ResultKind, place: string, now: number): Row[] {
  const hidden = exec(`${HIDDEN_SQL} AND kind = ? AND place = ?`, kind, place);
  if (kind === "ghost") return [...exec(`${GHOST_SQL} WHERE piste = ? ORDER BY time, ts`, place), ...hidden];
  if (kind === "day") return [...exec(`${DAY_SQL} WHERE day = ? AND course = ? ORDER BY score, ts LIMIT ?`, ...dayPlace(place), RESULTS_MAX + 1), ...hidden];
  const P = periodsAt(now);
  const live = [P.a, P.w, P.d, periodsAt(now - 7 * DAY).w, periodsAt(now - DAY).d].flatMap((p) =>
    exec(`${SCORE_SQL} WHERE board = ? AND period = ? ORDER BY rv, ts LIMIT ?`, place, p, SCORES_TOP),
  );
  return [...live, ...hidden];
}

export function resultPage(exec: DayExec, ask: ResultAsk, now: number): ResultPage {
  let rows: Row[];
  if ("hidden" in ask) rows = exec(`${HIDDEN_SQL} ORDER BY ts DESC`);
  else if ("name" in ask) {
    const want = ask.name.toLowerCase();
    rows = [SCORE_SQL, GHOST_SQL, DAY_SQL, HIDDEN_SQL].flatMap((q) => exec(q).filter((r) => String(r.nick).toLowerCase().includes(want)));
  } else rows = listed(exec, ask.kind, ask.place, now).sort((a, b) => Number(a.rv) - Number(b.rv) || Number(a.ts) - Number(b.ts));
  const all = items(rows, now);
  return { items: all.slice(0, RESULTS_MAX), more: all.length > RESULTS_MAX };
}

/** Every list that has something on it. */
export function resultLists(exec: DayExec): ResultList[] {
  const one = (kind: ResultKind, place: string): ResultList => ({ kind, place, title: titleOf(kind, place) });
  const boards = new Set(exec(`SELECT DISTINCT board AS place FROM scores UNION SELECT place FROM hidden WHERE kind = 'score'`).map((r) => String(r.place)));
  const known = BOARDS.map((b) => b.id).filter((id) => boards.has(id));
  const days = exec(`SELECT DISTINCT day || '/' || course AS place FROM dayruns UNION SELECT place FROM hidden WHERE kind = 'day' ORDER BY place DESC`);
  const pistes = exec(`SELECT DISTINCT piste AS place FROM ghosts UNION SELECT place FROM hidden WHERE kind = 'ghost' ORDER BY place`);
  return [
    ...[...new Set([...known, ...boards])].map((id) => one("score", id)),
    ...days.map((r) => one("day", String(r.place))),
    ...pistes.map((r) => one("ghost", String(r.place))),
  ];
}
