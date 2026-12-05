/**
 * (feed) Frostagram feed: limits + text cleaning shared by the client (src/player/frostafeed.ts) and the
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
}

/** Socket push (room -> client): ["F", "p", id, nick] new post · ["F", "l", postId, likerNick, likes] a like. */
export type FeedPush = ["p", number, string] | ["l", number, string, number];
