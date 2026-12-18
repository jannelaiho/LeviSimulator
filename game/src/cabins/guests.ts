/**
 * Cabin guests as plain data: the room id each key holder gets, the decorations a room is laid out with, and the
 * invitations that let a player through someone else's cabin door. No three.js, DOM or network here:
 * tests/cabins-unit.mjs runs it in Node. A pass is only for this session; it is never saved.
 */
import { CABINS, DECOR, ROOM_TOKEN, type DecorId } from "./catalogue";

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

export interface Pass {
  host: number;
  nick: string;
  room: string;
  cabin: string;
}

export class Guests {
  readonly passes: Pass[] = [];
  private readonly decor = new Map<string, number>();
  onDrop: ((room: string) => void) | null = null;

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
    return true;
  }

  withdrawn(host: number): void {
    for (let i = this.passes.length - 1; i >= 0; i--) if (this.passes[i].host === host) this.drop(i);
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
    for (let i = this.passes.length - 1; i >= 0; i--) if (!online(this.passes[i].host)) this.drop(i);
  }

  /**
   * A host's decorations for their room. Taken from the host who invited us; only for a room no pass leads to (a
   * guest who reloaded inside), from a player standing in it. True when the room must be laid out again.
   */
  decorFrom(sender: number, room: unknown, mask: unknown, senderInRoom: boolean): boolean {
    if (!parseRoom(room) || typeof mask !== "number" || !Number.isInteger(mask) || mask < 0 || mask >= 1 << DECOR.length) return false;
    const id = room as string;
    const fromHost = this.passes.some((p) => p.host === sender && p.room === id);
    if (!fromHost && !(senderInRoom && !this.hasPass(id))) return false;
    if (this.decor.get(id) === mask) return false;
    this.decor.delete(id);
    this.decor.set(id, mask);
    if (this.decor.size > DECOR_KEEP) this.decor.delete(this.decor.keys().next().value as string);
    return true;
  }

  decorOf(room: string): DecorId[] {
    return decorFromMask(this.decor.get(room) ?? 0);
  }
}
