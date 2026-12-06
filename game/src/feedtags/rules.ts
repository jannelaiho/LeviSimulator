/**
 * Frostagram tags and post banners, the decisions: whom a new post should tell and how, which room-mates the tag
 * picker offers, and toggling a tag. Pure, so a unit test can call it; src/feedtags/tagger.ts does the DOM.
 */
import { FEED_TAG_MAX, type PostPush } from "../net/feedProto";

/** players offered in the tag picker, nearest first (most likely the ones in the photo) */
export const TAG_PICK_MAX = 6;

/** What the local player knows when a post arrives. */
export interface Viewer {
  nick: string;
  /** one of my own posts (by id) */
  mine(id: number): boolean;
  /** I muted this player (lower case compare) */
  muted(nick: string): boolean;
  /** the newest post id I have already seen in the feed */
  seen: number;
  /** the feed is on screen right now (its "New posts" pill says it) */
  viewOpen: boolean;
}

export type PostNotice = "tag" | "post" | null;

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * "tag" = tell me I was tagged; "post" = the plain new-post line; null = say nothing: my own post, a muted author
 * (tags included), a post the server marked quiet, one the open feed already shows, or one I have seen.
 */
export function postNotice(p: PostPush, me: Viewer): PostNotice {
  if (me.mine(p.id) || same(p.nick, me.nick) || me.muted(p.nick)) return null;
  if (p.tags.some((t) => same(t, me.nick))) return "tag";
  if (p.quiet || me.viewOpen || p.id <= me.seen) return null;
  return "post";
}

/** The nicks the picker offers: other players in the room, nearest first, at most TAG_PICK_MAX. */
export function tagCandidates(players: readonly { nick: string; x: number; z: number }[], x: number, z: number, self: string): string[] {
  return players
    .filter((p) => p.nick && !same(p.nick, self))
    .map((p) => ({ nick: p.nick, d: Math.hypot(p.x - x, p.z - z) }))
    .sort((a, b) => a.d - b.d || a.nick.localeCompare(b.nick))
    .slice(0, TAG_PICK_MAX)
    .map((p) => p.nick);
}

/** Toggle a nick in the picked tags; a new one past FEED_TAG_MAX is refused (false). */
export function toggleTag(picked: string[], nick: string): boolean {
  const i = picked.indexOf(nick);
  if (i >= 0) {
    picked.splice(i, 1);
    return true;
  }
  if (picked.length >= FEED_TAG_MAX) return false;
  picked.push(nick);
  return true;
}

/**
 * The chip Tab (dir 1) or Shift+Tab (dir -1) moves to from chip `from`, skipping disabled ones (a disabled button
 * cannot take focus); -1 = the caption, when no enabled chip is left that way.
 */
export function chipStep(enabled: readonly boolean[], from: number, dir: 1 | -1): number {
  for (let i = from + dir; i >= 0 && i < enabled.length; i += dir) if (enabled[i]) return i;
  return -1;
}

/** Where focus goes when chip `at` has just been disabled: the next enabled chip, else the previous one, else the caption (-1). */
export function chipRefuge(enabled: readonly boolean[], at: number): number {
  const next = chipStep(enabled, at, 1);
  return next >= 0 ? next : chipStep(enabled, at, -1);
}
