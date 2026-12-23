import { type FeedComment, type FeedPost, FEED_COMMENT_PAGE, tagsFromColumn } from "../src/net/feedProto";

/** What the owner said about a photo or comment, in the column `own`. "" is nothing: the reports decide. */
export const OWN_HIDE = "hide";
export const OWN_KEEP = "keep";

export type FeedRow = Record<string, unknown>;
export type FeedExec = (sql: string, ...args: unknown[]) => FeedRow[];

function addColumn(exec: FeedExec, table: string, column: string): void {
  if (!exec(`PRAGMA table_info(${table})`).some((c) => c.name === column)) exec(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);
}

export function migrateFeed(exec: FeedExec): void {
  exec(`CREATE TABLE IF NOT EXISTS posts(
    id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, who TEXT NOT NULL, nick TEXT NOT NULL, col INTEGER NOT NULL,
    cap TEXT NOT NULL, filter TEXT NOT NULL, place TEXT NOT NULL, gtime TEXT NOT NULL, img BLOB NOT NULL,
    likes INTEGER NOT NULL DEFAULT 0, reports INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0)`);
  exec(`CREATE TABLE IF NOT EXISTS likes(post INTEGER NOT NULL, who TEXT NOT NULL, PRIMARY KEY(post, who))`);
  exec(`CREATE TABLE IF NOT EXISTS flags(post INTEGER NOT NULL, who TEXT NOT NULL, kind INTEGER NOT NULL, PRIMARY KEY(post, who))`);
  exec(`CREATE TABLE IF NOT EXISTS ratelog(who TEXT NOT NULL, ts INTEGER NOT NULL)`);
  exec(`CREATE INDEX IF NOT EXISTS ratelog_who ON ratelog(who, ts)`);
  // tags, net and own came later: rows written before have none (""), and code from before never names these columns
  addColumn(exec, "posts", "tags");
  addColumn(exec, "posts", "own");
  addColumn(exec, "flags", "net");
  exec(`CREATE TABLE IF NOT EXISTS tagnotes(who TEXT NOT NULL, nick TEXT NOT NULL, ts INTEGER NOT NULL)`);
  exec(`CREATE TABLE IF NOT EXISTS notelog(src TEXT NOT NULL, ts INTEGER NOT NULL)`);
  exec(`CREATE TABLE IF NOT EXISTS comments(
    id INTEGER PRIMARY KEY AUTOINCREMENT, post INTEGER NOT NULL, ts INTEGER NOT NULL, who TEXT NOT NULL, nick TEXT NOT NULL,
    col INTEGER NOT NULL, text TEXT NOT NULL, reports INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0)`);
  exec(`CREATE INDEX IF NOT EXISTS comments_post ON comments(post, id)`);
  exec(`CREATE TABLE IF NOT EXISTS cflags(comment INTEGER NOT NULL, who TEXT NOT NULL, PRIMARY KEY(comment, who))`);
  addColumn(exec, "comments", "own");
  addColumn(exec, "cflags", "net");
  exec(`CREATE TABLE IF NOT EXISTS commentlog(who TEXT NOT NULL, ts INTEGER NOT NULL)`);
  exec(`CREATE INDEX IF NOT EXISTS commentlog_who ON commentlog(who, ts)`);
}

export function dropComments(exec: FeedExec, post: number, only: boolean): void {
  const op = only ? "=" : "<=";
  exec(`DELETE FROM cflags WHERE comment IN (SELECT id FROM comments WHERE post ${op} ?)`, post);
  exec(`DELETE FROM comments WHERE post ${op} ?`, post);
}

/** the `net` of a report that hides the comment for its sender only */
export const UNCOUNTED = "-";
const REPORTERS = `COUNT(DISTINCT CASE net WHEN '' THEN who ELSE net END) AS n`;
export const POST_REPORTS_SQL = `SELECT ${REPORTERS} FROM flags WHERE post = ? AND kind = 1`;
export const COMMENT_REPORTS_SQL = `SELECT ${REPORTERS} FROM cflags WHERE comment = ? AND net <> '${UNCOUNTED}'`;

export const COMMENT_COUNT_SQL = `SELECT COUNT(*) AS n FROM comments WHERE post = ? AND hidden = 0 AND own <> '${OWN_HIDE}'`;

export const COMMENTS_SQL = `SELECT c.id, c.ts, c.nick, c.col, c.text, c.who = ? AS mine FROM comments c
         WHERE c.post = ? AND c.hidden = 0 AND c.own <> '${OWN_HIDE}' AND NOT EXISTS(SELECT 1 FROM cflags f WHERE f.comment = c.id AND f.who = ?)
         ORDER BY c.id DESC LIMIT ${FEED_COMMENT_PAGE}`;

export function commentFromRow(r: FeedRow): FeedComment {
  return { id: Number(r.id), ts: Number(r.ts), nick: String(r.nick), col: Number(r.col), text: String(r.text), mine: !!r.mine };
}

export const LIST_SQL = `SELECT p.id, p.ts, p.nick, p.col, p.cap, p.filter, p.place, p.gtime, p.likes, p.tags, p.who = ? AS mine,
           (SELECT COUNT(*) FROM comments c WHERE c.post = p.id AND c.hidden = 0 AND c.own <> '${OWN_HIDE}') AS comments,
           EXISTS(SELECT 1 FROM likes l WHERE l.post = p.id AND l.who = ?) AS liked
         FROM posts p
         WHERE p.hidden = 0 AND (? = 0 OR p.id < ?) AND NOT EXISTS(SELECT 1 FROM flags f WHERE f.post = p.id AND f.who = ?)
         ORDER BY p.id DESC LIMIT ?`;

export function postFromRow(r: FeedRow): FeedPost {
  const tags = tagsFromColumn(r.tags);
  const comments = Number(r.comments) || 0;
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
    ...(comments ? { comments } : {}),
  };
}
