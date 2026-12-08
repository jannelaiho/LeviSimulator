/**
 * Frostagram tags and post banners, the decisions: whom a new post should tell and how, which room-mates the tag
 * picker offers, and toggling a tag. Pure, so a unit test can call it; src/feedtags/tagger.ts does the DOM.
 */
import { FEED_TAG_MAX, type PostPush } from "../net/feedProto";

export const TAG_PICK_MAX = 6;

export interface Viewer {
  nick: string;
  mine(id: number): boolean;
  muted(nick: string): boolean;
  seen: number;
  viewOpen: boolean;
}

export type PostNotice = "tag" | "post" | null;

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function postNotice(p: PostPush, me: Viewer): PostNotice {
  if (me.mine(p.id) || same(p.nick, me.nick) || me.muted(p.nick)) return null;
  if (p.tags.some((t) => same(t, me.nick))) return "tag";
  if (p.quiet || me.viewOpen || p.id <= me.seen) return null;
  return "post";
}

export function tagCandidates(players: readonly { nick: string; x: number; z: number }[], x: number, z: number, self: string): string[] {
  return players
    .filter((p) => p.nick && !same(p.nick, self))
    .map((p) => ({ nick: p.nick, d: Math.hypot(p.x - x, p.z - z) }))
    .sort((a, b) => a.d - b.d || a.nick.localeCompare(b.nick))
    .slice(0, TAG_PICK_MAX)
    .map((p) => p.nick);
}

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

export function chipStep(enabled: readonly boolean[], from: number, dir: 1 | -1): number {
  for (let i = from + dir; i >= 0 && i < enabled.length; i += dir) if (enabled[i]) return i;
  return -1;
}

export function chipRefuge(enabled: readonly boolean[], at: number): number {
  const next = chipStep(enabled, at, 1);
  return next >= 0 ? next : chipStep(enabled, at, -1);
}
