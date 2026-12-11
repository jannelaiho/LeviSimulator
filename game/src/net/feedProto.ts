/**
 * Frostagram feed: limits, text cleaning and the post push shared by the client (src/player/frostafeed.ts) and the
 * worker (worker/feed.ts). Kept out of protocol.ts so the game socket protocol stays untouched.
 */
import { cleanChat, cleanNick } from "./protocol";

export const FEED_CAP = 200;
export const FEED_IMG_MAX = 120 * 1024;
export const FEED_IMG_MIN_SIDE = 160;
export const FEED_IMG_MAX_SIDE = 800;
export const FEED_CAPTION_MAX = 80;
export const FEED_PLACE_MAX = 48;
export const FEED_GTIME_MAX = 24;
export const FEED_MIN_GAP_MS = 30_000;
export const FEED_PER_HOUR = 20;
export const FEED_REPORT_HIDE = 3;
export const FEED_PAGE = 10;

export function cleanCaption(raw: unknown): string {
  return [...cleanChat(raw)].slice(0, FEED_CAPTION_MAX).join("");
}

export function cleanShort(raw: unknown, max: number): string {
  return [...cleanChat(raw)].slice(0, max).join("");
}

export function cleanFilter(raw: unknown): string {
  return typeof raw === "string" && /^[A-Za-z0-9 ]{1,16}$/.test(raw) ? raw : "Raw";
}

export { cleanNick };

/** A random per-browser feed key (never shown; the server only stores a hash of it). */
export const FEED_KEY_RE = /^[a-z0-9]{24,48}$/;

export interface FeedPost {
  id: number;
  /** server ms */
  ts: number;
  nick: string;
  col: number;
  cap: string;
  filter: string;
  place: string;
  gtime: string;
  likes: number;
  liked: boolean;
  mine: boolean;
  tags?: string[];
  /** comments the post has; old servers send none, read as 0 */
  comments?: number;
}

export const FEED_COMMENT_MAX = 120;
/** a post takes no more comments after this many; keeps one post's thread readable on a phone */
export const FEED_COMMENTS_PER_POST = 100;
/** the newest this-many comments are listed under a post */
export const FEED_COMMENT_PAGE = 50;
export const FEED_COMMENT_GAP_MS = 4_000;
export const FEED_COMMENTS_PER_HOUR = 60;

export interface FeedComment {
  id: number;
  /** server ms */
  ts: number;
  nick: string;
  col: number;
  text: string;
  /** I wrote it */
  mine: boolean;
}

export function cleanComment(raw: unknown): string {
  return cleanShort(raw, FEED_COMMENT_MAX);
}

/**
 * Socket push from room to client. tags and quiet are optional trailing fields so old clients read only
 * the original tuple prefix and old servers may omit both fields without breaking newer clients.
 */
export type FeedPush = ["p", number, string] | ["p", number, string, string[], 0 | 1] | ["l", number, string, number] | ["c", number, string, number];

export const FEED_TAG_MAX = 3;
/** an author's post this soon after their previous one rings no banner for anybody (ms) */
export const FEED_NOTIFY_GAP_MS = 3 * 60_000;
/** an author tags the same nick with a notification at most once this often (ms); the tag still shows on the post */
export const FEED_TAG_GAP_MS = 10 * 60_000;
export const FEED_NOTIFY_PER_NET = 2;

/**
 * A new post rings no banner when its author posted within FEED_NOTIFY_GAP_MS under this key or this nick, or their
 * network already rang FEED_NOTIFY_PER_NET in that time. Times in ms; the post itself is not in the lists.
 */
export function postQuiet(byKey: readonly number[], byNick: readonly number[], byNet: readonly number[], now: number): boolean {
  const recent = (ts: readonly number[]) => ts.filter((t) => now - t < FEED_NOTIFY_GAP_MS).length;
  return recent(byKey) > 0 || recent(byNick) > 0 || recent(byNet) >= FEED_NOTIFY_PER_NET;
}

/** A tag tells its nick unless one of the author's keys / nicks did within FEED_TAG_GAP_MS, or the network did FEED_NOTIFY_PER_NET times. */
export function tagTells(byAuthor: readonly number[], byNet: readonly number[], now: number): boolean {
  const recent = (ts: readonly number[]) => ts.filter((t) => now - t < FEED_TAG_GAP_MS).length;
  return recent(byAuthor) === 0 && recent(byNet) < FEED_NOTIFY_PER_NET;
}

/**
 * The tags a post asks for: each a valid nick, case-insensitively unique, never the author, at most FEED_TAG_MAX.
 * Anything that is not a list of strings is no tags.
 */
export function cleanTags(raw: unknown, author: string): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>([author.toLowerCase()]);
  for (const t of raw.slice(0, FEED_TAG_MAX * 2)) {
    const n = cleanNick(t);
    if (!n || seen.has(n.toLowerCase())) continue;
    seen.add(n.toLowerCase());
    out.push(n);
    if (out.length >= FEED_TAG_MAX) break;
  }
  return out;
}

/** Tags in the posts table: one text column, nicks separated by spaces (a nick never holds one). "" = none, as in old rows. */
export function tagsToColumn(tags: readonly string[]): string {
  return tags.join(" ");
}
export function tagsFromColumn(col: unknown): string[] {
  return typeof col === "string" && col ? col.split(" ").filter((t) => cleanNick(t) === t) : [];
}

/**
 * The feed token: a random string the Room hands each connection in its welcome (Welcome.ft) and the client sends
 * with a tagged post. The Feed DO asks the author's Room for its roster with it, so only the player on that
 * connection can tag in that player's name. Old servers send none (then the client sends none and tags are dropped);
 * old clients ignore it (they never tag).
 */
export const FEED_TOKEN_RE = /^[a-z0-9]{24}$/;

export function readFeedToken(raw: unknown): string {
  return typeof raw === "string" && FEED_TOKEN_RE.test(raw) ? raw : "";
}

export function rosterFor(players: readonly { nick: string; ft?: string }[], tok: string, author: string): string[] {
  if (!readFeedToken(tok) || !players.some((p) => p.ft === tok && p.nick.toLowerCase() === author.toLowerCase())) return [];
  return players.map((p) => p.nick);
}

export interface PostPush {
  id: number;
  nick: string;
  tags: string[];
  quiet: boolean;
}

export function postPush(id: number, nick: string, tags: readonly string[], quiet: boolean): FeedPush {
  return ["p", id, nick, [...tags], quiet ? 1 : 0];
}

export function readPostPush(m: unknown[]): PostPush | null {
  if (m[0] !== "p" || typeof m[1] !== "number" || !Number.isInteger(m[1]) || m[1] <= 0 || typeof m[2] !== "string") return null;
  const tags = Array.isArray(m[3]) ? m[3].filter((t): t is string => typeof t === "string" && cleanNick(t) === t).slice(0, FEED_TAG_MAX) : [];
  return { id: m[1], nick: m[2], tags, quiet: m[4] === 1 };
}

/**
 * A new comment, pushed as ["c", post id, commenter's nick, the post's comment count]. Clients from before comments
 * ignore an unknown kind; the count lets an open feed update the post without fetching it.
 */
export interface CommentPush {
  post: number;
  nick: string;
  count: number;
}

export function commentPush(post: number, nick: string, count: number): FeedPush {
  return ["c", post, nick, count];
}

export function readCommentPush(m: unknown[]): CommentPush | null {
  if (m[0] !== "c" || typeof m[1] !== "number" || !Number.isInteger(m[1]) || m[1] <= 0) return null;
  if (typeof m[2] !== "string" || typeof m[3] !== "number" || !Number.isInteger(m[3]) || m[3] < 0) return null;
  return { post: m[1], nick: cleanNick(m[2]) || "Someone", count: m[3] };
}

/**
 * Whether a comment may go up now: `mine` are this key's earlier comment times (ms, any order), `count` the post's
 * comments so far. An error a player can read, or "" when it may.
 */
export function commentRefusal(mine: readonly number[], count: number, now: number): string {
  if (count >= FEED_COMMENTS_PER_POST) return "That post has enough comments already.";
  if (mine.some((t) => now - t < FEED_COMMENT_GAP_MS)) return "One comment at a time.";
  if (mine.filter((t) => now - t < 3_600_000).length >= FEED_COMMENTS_PER_HOUR) return "That's a lot of comments this hour. Go ski a bit.";
  return "";
}
