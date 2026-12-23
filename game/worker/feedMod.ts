import type { FeedExec, FeedRow } from "./feedDb";

/** What the owner said about a photo or comment, in the column `own`. "" is nothing: the reports decide. */
export const OWN_HIDE = "hide";
export const OWN_KEEP = "keep";

export const hiddenAfter = (own: unknown, hidden: boolean, reports: number, limit: number): boolean =>
  own === OWN_HIDE || (own !== OWN_KEEP && (hidden || reports >= limit));

export const MOD_PAGE = 12;

export interface ModItem {
  id: number;
  ts: number;
  nick: string;
  text: string;
  reports: number;
  hidden: boolean;
  own: string;
}

export interface ModPost extends ModItem {
  comments: ModItem[];
}

export interface ModPage {
  posts: ModPost[];
  more: boolean;
}

const POSTS_SQL = `SELECT p.id, p.ts, p.nick, p.cap AS text, p.reports, p.hidden, p.own FROM posts p
  WHERE (? = 0 OR p.id < ?) AND (? = 0 OR p.reports > 0 OR p.hidden = 1
    OR EXISTS(SELECT 1 FROM comments c WHERE c.post = p.id AND (c.reports > 0 OR c.hidden = 1)))
  ORDER BY p.id DESC LIMIT ${MOD_PAGE + 1}`;
const COMMENTS_SQL = `SELECT id, ts, nick, text, reports, hidden, own FROM comments WHERE post = ? ORDER BY id`;

const item = (r: FeedRow): ModItem => ({
  id: Number(r.id),
  ts: Number(r.ts),
  nick: String(r.nick),
  text: String(r.text),
  reports: Number(r.reports),
  hidden: Number(r.hidden) === 1,
  own: String(r.own),
});

export function modPage(exec: FeedExec, before: number, reported: boolean): ModPage {
  const rows = exec(POSTS_SQL, before, before, reported ? 1 : 0);
  const posts = rows.slice(0, MOD_PAGE).map((r) => ({ ...item(r), comments: exec(COMMENTS_SQL, Number(r.id)).map(item) }));
  return { posts, more: rows.length > MOD_PAGE };
}

/** False when it is gone. `comment` 0 is the photo itself. */
export function modSet(exec: FeedExec, post: number, comment: number, hide: boolean): boolean {
  const own = hide ? OWN_HIDE : OWN_KEEP;
  const done = comment
    ? exec(`UPDATE comments SET hidden = ?, own = ? WHERE id = ? AND post = ? RETURNING id`, hide ? 1 : 0, own, comment, post)
    : exec(`UPDATE posts SET hidden = ?, own = ? WHERE id = ? RETURNING id`, hide ? 1 : 0, own, post);
  return done.length > 0;
}
