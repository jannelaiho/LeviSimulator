/**
 * Frostagram feed: limits, text cleaning and the post push shared by the client (src/player/frostafeed.ts) and the
 * worker (worker/feed.ts). Kept out of protocol.ts so the game socket protocol stays untouched.
 */
import { cleanChat, cleanNick } from "./protocol";

/** posts kept (globally); older ones are deleted on insert */
export const FEED_CAP = 200;
/** decoded JPEG bytes */
export const FEED_IMG_MAX = 120 * 1024;
/** accepted image sides (px); the client sends a 560 or 480 square */
export const FEED_IMG_MIN_SIDE = 160;
export const FEED_IMG_MAX_SIDE = 800;
export const FEED_CAPTION_MAX = 80;
export const FEED_PLACE_MAX = 48;
export const FEED_GTIME_MAX = 24;
/** per player: one post every 30 s, 20 per hour */
export const FEED_MIN_GAP_MS = 30_000;
export const FEED_PER_HOUR = 20;
/** auto-hidden for everyone at this many reports */
export const FEED_REPORT_HIDE = 3;
export const FEED_PAGE = 10;

/** Caption: the chat cleaner (control / format chars stripped, whitespace collapsed), clipped to FEED_CAPTION_MAX code points. */
export function cleanCaption(raw: unknown): string {
  return [...cleanChat(raw)].slice(0, FEED_CAPTION_MAX).join("");
}

/** Short free text (place / game time), same cleaning. */
export function cleanShort(raw: unknown, max: number): string {
  return [...cleanChat(raw)].slice(0, max).join("");
}

export function cleanFilter(raw: unknown): string {
  return typeof raw === "string" && /^[A-Za-z0-9 ]{1,16}$/.test(raw) ? raw : "Raw";
}

export { cleanNick };

/** A random per-browser feed key (never shown; the server only stores a hash of it). */
export const FEED_KEY_RE = /^[a-z0-9]{24,48}$/;

/** One post as listed by GET /api/feed. */
export interface FeedPost {
  id: number;
  /** server ms */
  ts: number;
  nick: string;
  /** jacket colour (0xrrggbb) for the little avatar swatch */
  col: number;
  cap: string;
  filter: string;
  place: string;
  gtime: string;
  likes: number;
  /** liked by the requesting key */
  liked: boolean;
  /** posted by the requesting key (can delete) */
  mine: boolean;
  /** nicks the author tagged; absent on untagged posts and from servers older than tags */
  tags?: string[];
}

/**
 * Socket push (room -> client): ["F", "p", id, nick, tags?, quiet?] new post · ["F", "l", postId, likerNick, likes] a like.
 * tags (the nicks to tell they were tagged) and quiet (1 = no banner for this post) are trailing fields: servers from
 * before tags send ["p", id, nick], and clients from before tags read only the first three.
 */
export type FeedPush = ["p", number, string] | ["p", number, string, string[], 0 | 1] | ["l", number, string, number];

/** tagged players per post */
export const FEED_TAG_MAX = 3;
/** an author's post this soon after their previous one rings no banner for anybody (ms) */
export const FEED_NOTIFY_GAP_MS = 3 * 60_000;
/** an author tags the same nick with a notification at most once this often (ms); the tag still shows on the post */
export const FEED_TAG_GAP_MS = 10 * 60_000;
/**
 * One network (IP) rings at most this many banners per FEED_NOTIFY_GAP_MS, and tells one nick at most this many times
 * per FEED_TAG_GAP_MS, whatever keys and nicks it posts under. Not 1: friends on one hotel wifi each get their own.
 */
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

/** A token from the welcome or a post body; "" when missing or malformed. */
export function readFeedToken(raw: unknown): string {
  return typeof raw === "string" && FEED_TOKEN_RE.test(raw) ? raw : "";
}

/**
 * The Room's answer to the Feed DO: every nick in the room when `tok` is the token of the connection playing
 * `author` (case-insensitive), else none.
 */
export function rosterFor(players: readonly { nick: string; ft?: string }[], tok: string, author: string): string[] {
  if (!readFeedToken(tok) || !players.some((p) => p.ft === tok && p.nick.toLowerCase() === author.toLowerCase())) return [];
  return players.map((p) => p.nick);
}

/** A new-post push as the client reads it, from any server version. */
export interface PostPush {
  id: number;
  nick: string;
  /** nicks to tell they were tagged (only in the author's room); [] from an older server */
  tags: string[];
  /** the server asks for no banner (the author posted a moment ago) */
  quiet: boolean;
}

export function postPush(id: number, nick: string, tags: readonly string[], quiet: boolean): FeedPush {
  return ["p", id, nick, [...tags], quiet ? 1 : 0];
}

/** Read ["p", id, nick, tags?, quiet?]; null when it is not a well-formed new-post push. */
export function readPostPush(m: unknown[]): PostPush | null {
  if (m[0] !== "p" || typeof m[1] !== "number" || !Number.isInteger(m[1]) || m[1] <= 0 || typeof m[2] !== "string") return null;
  const tags = Array.isArray(m[3]) ? m[3].filter((t): t is string => typeof t === "string" && cleanNick(t) === t).slice(0, FEED_TAG_MAX) : [];
  return { id: m[1], nick: m[2], tags, quiet: m[4] === 1 };
}
