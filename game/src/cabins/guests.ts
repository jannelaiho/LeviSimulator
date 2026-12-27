import { isInt } from "../net/checks.ts";
import type { SimState } from "../sim/types";
import { FINDS, findsFromMask, type FindId } from "../fishnet/finds";
import { tinFromWire } from "../newyeartin/kept";
import { cabinOf, CABINS, DECOR, hasKey, ROOM_TOKEN, type DecorId } from "./catalogue";

/** Quest-relay id for decoration messages between a host and their guests (see net/protocol.ts). */
export const CABIN_QID = "cabin";
export const CABIN_ACT = "cabin";
/** Rooms whose host decorations are remembered; a few friends' cabins in one session at most. */
const DECOR_KEEP = 16;

export const roomId = (cabin: string, token: string): string => `${cabin}:${token}`;

/** The cabin a room id is in, or null. Allocation-free: prompt code calls it every frame. */
export function cabinOfRoom(id: string): string | null {
  for (const c of CABINS) {
    const n = c.id.length;
    if (id === c.id || (id.length > n && id.charCodeAt(n) === 58 && id.startsWith(c.id))) return c.id;
  }
  return null;
}

/** True in a room of a cabin this character holds a key to. Allocation-free: the prompt asks every frame. */
export function inOwnRoom(s: SimState, id: string): boolean {
  const cabin = cabinOfRoom(id);
  if (!cabin || !hasKey(s, cabin)) return false;
  if (id === cabin) return true;
  const tok = cabinOf(s).room;
  return tok !== undefined && id.length === cabin.length + 1 + tok.length && id.endsWith(tok);
}

/** The private rooms this character holds a key to; empty until a room token exists. */
export function ownRooms(s: SimState): string[] {
  const tok = cabinOf(s).room;
  return tok ? CABINS.filter((c) => hasKey(s, c.id)).map((c) => roomId(c.id, tok)) : [];
}

export function parseRoom(id: unknown): { cabin: string; token: string } | null {
  if (typeof id !== "string") return null;
  const i = id.indexOf(":");
  if (i < 0) return null;
  const cabin = id.slice(0, i),
    token = id.slice(i + 1);
  if (!CABINS.some((c) => c.id === cabin) || !ROOM_TOKEN.test(token)) return null;
  return { cabin, token };
}

/** Decorations as bits in DECOR order. DECOR is append-only, so a bit always means the same thing on the wire. */
export function decorMask(list: readonly DecorId[]): number {
  let m = 0;
  for (let i = 0; i < DECOR.length; i++) if (list.includes(DECOR[i].id)) m |= 1 << i;
  return m;
}

export function decorFromMask(mask: number): DecorId[] {
  const out: DecorId[] = [];
  for (let i = 0; i < DECOR.length; i++) if (mask & (1 << i)) out.push(DECOR[i].id);
  return out;
}

/** What a host sends of a room: older games read the first three and stop there. */
export const decorMessage = (room: string, mask: number, finds: number, tin: number): (string | number)[] =>
  tin ? [room, mask, finds, tin] : [room, mask, finds];

export interface Pass {
  host: number;
  nick: string;
  room: string;
  cabin: string;
}

/** An invitation whose host is not here, or not known yet after a reload; it holds again once they answer for the room. */
interface Waiting {
  nick: string;
  room: string;
  askAt: number;
  wait: number;
}
const WAITING_KEEP = 8;
const ASK_FIRST_S = 5;
const ASK_MOST_S = 300;

/** What a host owes the guests of their own rooms. */
export class Hosting {
  private keys: string[] = [];
  private readonly ended = new Set<string>();
  private readonly greeted = new Set<number>();
  private room = "";

  /** Tells guests about every room whose key is gone; a send that was refused is tried again on the next call. */
  tellEnded(now: string[], send: (room: string) => boolean): void {
    for (const room of this.keys) if (!now.includes(room)) this.ended.add(room);
    this.keys = now;
    for (const room of this.ended) if (now.includes(room) || send(room)) this.ended.delete(room);
  }

  /** A guest asked for a room of this character that it has no key to: they missed the message, so they get it again. */
  askedFor(room: string, token: string | undefined): void {
    if (token && parseRoom(room)?.token === token && !this.keys.includes(room)) this.ended.add(room);
  }

  /** True when somebody is in the host's room whom the host has not shown the decorations since coming in. */
  greet(room: string, guests: readonly number[]): boolean {
    if (room !== this.room) this.greeted.clear();
    this.room = room;
    if (!room) return false;
    for (const id of this.greeted) if (!guests.includes(id)) this.greeted.delete(id);
    const before = this.greeted.size;
    for (const id of guests) this.greeted.add(id);
    return this.greeted.size > before;
  }
}

export class Guests {
  readonly passes: Pass[] = [];
  private readonly decor = new Map<string, { mask: number; finds: number; tin: number }>();
  private waiting: Waiting[] = [];
  onDrop: ((room: string) => void) | null = null;
  onKeep: ((kept: string) => void) | null = null;

  /** Takes back the invitations of this page from before a reload, as `onKeep` gave them. */
  restore(kept: string | null): void {
    let list: unknown = null;
    try {
      list = JSON.parse(kept ?? "[]");
    } catch {
      return;
    }
    if (!Array.isArray(list)) return;
    for (const e of list.slice(-WAITING_KEEP)) if (Array.isArray(e) && typeof e[0] === "string" && parseRoom(e[1])) this.await(e[0], e[1]);
  }

  private await(nick: string, room: string): void {
    this.forget(nick);
    this.waiting.push({ nick, room, askAt: 0, wait: ASK_FIRST_S });
    if (this.waiting.length > WAITING_KEEP) this.waiting.shift();
  }

  private forget(nick: string, room?: string): boolean {
    const had = this.waiting.length;
    this.waiting = this.waiting.filter((w) => w.nick !== nick || (room !== undefined && w.room !== room));
    return this.waiting.length < had;
  }

  renamed(from: string, to: string): void {
    for (const p of this.passes) if (p.nick === from) p.nick = to;
    for (const w of this.waiting) if (w.nick === from) w.nick = to;
    this.keep();
  }

  private keep(): void {
    this.onKeep?.(JSON.stringify([...this.waiting, ...this.passes].map((p) => [p.nick, p.room])));
  }

  /** Asks for the rooms of absent hosts when somebody of that name is here, ever more rarely; the host answers with the decorations. */
  askAgain(nowS: number, here: (nick: string) => boolean, send: (room: string) => boolean): void {
    for (const w of this.waiting) {
      if (nowS < w.askAt || !here(w.nick) || !send(w.room)) continue;
      w.askAt = nowS + w.wait;
      w.wait = Math.min(ASK_MOST_S, w.wait * 2);
    }
  }

  /** Somebody answered for a room: when it is the host an invitation waits for, it holds again. */
  answered(host: number, nick: string, room: unknown): boolean {
    const w = this.waiting.find((q) => q.nick === nick && q.room === room);
    return !!w && this.invited(host, nick, w.room);
  }

  private drop(i: number): void {
    const room = this.passes[i].room;
    this.passes.splice(i, 1);
    if (this.hasPass(room)) return;
    this.decor.delete(room);
    this.onDrop?.(room);
  }

  /** True when some pass leads into this room. Allocation-free: the room resolver asks for every unknown id. */
  hasPass(room: string): boolean {
    for (const p of this.passes) if (p.room === room) return true;
    return false;
  }

  invited(host: number, nick: string, room: string): boolean {
    const r = parseRoom(room);
    if (!r) return false;
    // a host has one room, and a newer invitation from them replaces the older one
    for (let i = this.passes.length - 1; i >= 0; i--) if (this.passes[i].host === host && this.passes[i].room !== room) this.drop(i);
    for (let i = this.passes.length - 1; i >= 0; i--) if (this.passes[i].host === host) this.passes.splice(i, 1);
    this.passes.push({ host, nick, room, cabin: r.cabin });
    this.forget(nick);
    this.keep();
    return true;
  }

  withdrawn(host: number, nick = ""): void {
    for (let i = this.passes.length - 1; i >= 0; i--) if (this.passes[i].host === host) this.drop(i);
    this.forget(nick);
    this.keep();
  }

  /** The host's key to this room is gone (check-out, or another rent), so nobody follows the invitation any more. */
  ended(host: number, room: unknown, nick = ""): boolean {
    const had = this.passes.length;
    for (let i = this.passes.length - 1; i >= 0; i--) if (this.passes[i].host === host && this.passes[i].room === room) this.drop(i);
    const gone = this.passes.length < had;
    const waited = typeof room === "string" && this.forget(nick, room);
    if (gone || waited) this.keep();
    return gone || waited;
  }

  /** The newest pass into this cabin from a host who is still online, or null. Allocation-free. */
  passFor(cabin: string, online: (id: number) => boolean): Pass | null {
    for (let i = this.passes.length - 1; i >= 0; i--) {
      const p = this.passes[i];
      if (p.cabin === cabin && online(p.host)) return p;
    }
    return null;
  }

  prune(online: (id: number) => boolean): void {
    for (let i = this.passes.length - 1; i >= 0; i--) {
      const p = this.passes[i];
      if (online(p.host)) continue;
      this.drop(i);
      this.await(p.nick, p.room);
    }
  }

  decorFrom(sender: number, room: unknown, mask: unknown, senderInRoom: boolean, finds: unknown = 0, tin: unknown = 0): boolean {
    if (!parseRoom(room) || !isInt(mask, 0, (1 << DECOR.length) - 1)) return false;
    const id = room as string;
    const fromHost = this.passes.some((p) => p.host === sender && p.room === id);
    if (!fromHost && !(senderInRoom && !this.hasPass(id))) return false;
    const known = typeof finds === "number" && Number.isInteger(finds) && finds > 0 ? finds % (1 << FINDS.length) : 0;
    const had = this.decor.get(id);
    const lump = tinFromWire(tin);
    if (had?.mask === mask && had.finds === known && had.tin === lump) return false;
    this.decor.delete(id);
    this.decor.set(id, { mask, finds: known, tin: lump });
    if (this.decor.size > DECOR_KEEP) this.decor.delete(this.decor.keys().next().value as string);
    return true;
  }

  decorOf(room: string): DecorId[] {
    return decorFromMask(this.decor.get(room)?.mask ?? 0);
  }

  /** The host's kept New Year's tin as it came over the wire, 0 for none. */
  tinOf(room: string): number {
    return this.decor.get(room)?.tin ?? 0;
  }

  findsOf(room: string): FindId[] {
    return findsFromMask(this.decor.get(room)?.finds ?? 0);
  }
}
