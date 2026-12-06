/**
 * The Frostagram feed's SQLite tables (worker/feed.ts): creating and migrating them, and reading a listed post back.
 * Kept apart from the Durable Object so a unit test can run it on Node's SQLite against a database written before
 * a column existed (tests/feedtags-unit.mjs).
 */
import { type FeedPost, tagsFromColumn } from "../src/net/feedProto";

export type FeedRow = Record<string, unknown>;
/** Run one statement; rows for a query, [] otherwise. */
export type FeedExec = (sql: string, ...args: unknown[]) => FeedRow[];

/** Create what is missing and add columns that came later; safe to run on every start. */
export function migrateFeed(exec: FeedExec): void {
  exec(`CREATE TABLE IF NOT EXISTS posts(
    id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, who TEXT NOT NULL, nick TEXT NOT NULL, col INTEGER NOT NULL,
    cap TEXT NOT NULL, filter TEXT NOT NULL, place TEXT NOT NULL, gtime TEXT NOT NULL, img BLOB NOT NULL,
    likes INTEGER NOT NULL DEFAULT 0, reports INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0)`);
  exec(`CREATE TABLE IF NOT EXISTS likes(post INTEGER NOT NULL, who TEXT NOT NULL, PRIMARY KEY(post, who))`);
  // kind 0 = hidden by this player, 1 = reported (also hides it for them)
  exec(`CREATE TABLE IF NOT EXISTS flags(post INTEGER NOT NULL, who TEXT NOT NULL, kind INTEGER NOT NULL, PRIMARY KEY(post, who))`);
  // post times per key for the rate limit (survives deletes / rotation); pruned to the last hour
  exec(`CREATE TABLE IF NOT EXISTS ratelog(who TEXT NOT NULL, ts INTEGER NOT NULL)`);
  exec(`CREATE INDEX IF NOT EXISTS ratelog_who ON ratelog(who, ts)`);
  // rooms whose players used the feed recently: they get the live pushes
  exec(`CREATE TABLE IF NOT EXISTS rooms(name TEXT PRIMARY KEY, t INTEGER NOT NULL)`);
  // tags came later: rows written before have none (""), and code from before never names the column
  if (!exec(`PRAGMA table_info(posts)`).some((c) => c.name === "tags")) exec(`ALTER TABLE posts ADD COLUMN tags TEXT NOT NULL DEFAULT ''`);
  // who (a key hash, or "n:" + the author's lower-case nick) told whom (lower-case nick) they were tagged, for FEED_TAG_GAP_MS
  exec(`CREATE TABLE IF NOT EXISTS tagnotes(who TEXT NOT NULL, nick TEXT NOT NULL, ts INTEGER NOT NULL)`);
  // when each author nick ("n:" + lower case) last posted, for FEED_NOTIFY_GAP_MS whatever key they use
  exec(`CREATE TABLE IF NOT EXISTS notelog(src TEXT NOT NULL, ts INTEGER NOT NULL)`);
}

/** The feed page, newest first: params who, who, before, before, who, limit. */
export const LIST_SQL = `SELECT p.id, p.ts, p.nick, p.col, p.cap, p.filter, p.place, p.gtime, p.likes, p.tags, p.who = ? AS mine,
           EXISTS(SELECT 1 FROM likes l WHERE l.post = p.id AND l.who = ?) AS liked
         FROM posts p
         WHERE p.hidden = 0 AND (? = 0 OR p.id < ?) AND NOT EXISTS(SELECT 1 FROM flags f WHERE f.post = p.id AND f.who = ?)
         ORDER BY p.id DESC LIMIT ?`;

/** A LIST_SQL row as sent to clients: no tags field on an untagged post (and on every post from before tags). */
export function postFromRow(r: FeedRow): FeedPost {
  const tags = tagsFromColumn(r.tags);
  return {
    id: Number(r.id),
    ts: Number(r.ts),
    nick: String(r.nick),
    col: Number(r.col),
    cap: String(r.cap),
    filter: String(r.filter),
    place: String(r.place),
    gtime: String(r.gtime),
    likes: Number(r.likes),
    liked: !!r.liked,
    mine: !!r.mine,
    ...(tags.length ? { tags } : {}),
  };
}
