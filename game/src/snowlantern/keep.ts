import { BUILT, LIT_BIT, MAX_MINE } from "./rules.ts";
import { ASK, GONE, LANTERN_ROOM_ID, PUT, SID_MAX } from "./wire.ts";

export const LANTERN_ROOM_CAP = 12;
export const LANTERN_STANDS_MS = 24 * 3_600_000;
export const CANDLE_BURNS_MS = 6 * 3_600_000;
/** A reloaded page is a leaver until its player is past the title again: so long a leaver's lanterns push out nobody else's. */
export const MAY_RETURN_MS = 2 * 60_000;
export const LIST_MAX = 200;

export interface KeptLantern {
  /** the builder's player number while they are in the room, then `LANTERN_ROOM_ID` */
  owner: number;
  sid: number;
  /** centimetres, as on the wire */
  x: number;
  z: number;
  state: number;
  /** when it was last told of, or when its builder left: its age counts from there, and stands still while `by` is set */
  at: number;
  tok?: string;
  /** the number its builder knows it by */
  osid: number;
  /** its builder's number after a reload, while they are in the room: until they leave it does not age or count as the room's */
  by?: number;
}

export interface LanternKeepSave {
  next: number;
  list: KeptLantern[];
}

export type LanternOut = [op: string, data: number[]];
export interface LanternHeard {
  /** false for a word the other players must not get */
  relay: boolean;
  /** what the room answers to the speaker alone, after the word was passed on */
  answer: LanternOut[];
}

const isBuilt = (e: KeptLantern): boolean => e.state % LIT_BIT >= BUILT;
const put = (e: KeptLantern): LanternOut => [PUT, [e.sid, e.x, e.z, e.state]];
const validKept = (e: KeptLantern): boolean =>
  !!e &&
  Number.isInteger(e.owner) &&
  Number.isInteger(e.sid) &&
  Number.isInteger(e.x) &&
  Number.isInteger(e.z) &&
  Number.isInteger(e.osid) &&
  typeof e.at === "number" &&
  (e.by === undefined || Number.isInteger(e.by)) &&
  (e.state === BUILT || e.state === BUILT + LIT_BIT);

/**
 * The room's memory of snow lanterns. A finished one becomes the room's own when its builder leaves, or asks the room anew
 * as a reloaded page does, and is handed back to a builder who tells of it again. Only finished ones are stored.
 * A builder has at most `MAX_MINE` in the room, kept ones included, and the room keeps `LANTERN_ROOM_CAP` of those who left for good.
 */
export class LanternKeep {
  list: KeptLantern[] = [];
  next = 1;
  dirty = false;
  private readonly out: LanternOut[] = [];

  load(s: LanternKeepSave | undefined | null): void {
    if (!s || !Array.isArray(s.list)) return;
    this.next = Number.isInteger(s.next) && s.next >= 1 && s.next <= SID_MAX ? s.next : 1;
    this.list = s.list.filter(validKept).slice(-LIST_MAX);
  }

  save(): LanternKeepSave {
    this.dirty = false;
    return { next: this.next, list: this.list.filter(isBuilt) };
  }

  /** What the room says to everyone since the last call, as its own words: after the player's word that caused them. */
  take(): LanternOut[] {
    return this.out.splice(0);
  }

  /** A player's word, already checked by `mayLantern`. */
  hear(id: number, tok: string | undefined, op: string, data: readonly unknown[], now: number): LanternHeard {
    const heard: LanternHeard = { relay: true, answer: [] };
    if (id <= 0) return heard;
    if (op === ASK) {
      if (tok) {
        this.handOver(id, now, true);
        this.backAgain(id, tok);
      } else this.forget(id);
      heard.answer = this.list.filter((e) => e.owner === LANTERN_ROOM_ID).map(put);
      return heard;
    }
    const sid = data[0] as number;
    const mine = this.list.find((e) => e.owner === id && e.sid === sid);
    const handed = mine ? undefined : this.handedOverBy(tok, sid);
    if (op === GONE) {
      if (mine) this.remove(mine);
      else if (handed) this.removeTold(handed);
      return heard;
    }
    const [, x, z, state] = data as number[];
    const back = handed && handed.x === x && handed.z === z;
    // pages take a word for the spot of the room's lantern as its builder back, which only the room can tell
    if (!back && this.list.some((e) => e.owner === LANTERN_ROOM_ID && e.x === x && e.z === z)) heard.relay = false;
    if (!heard.relay) return heard;
    if (mine) {
      if (mine.x !== x || mine.z !== z || mine.state === state) return heard;
      if (isBuilt(mine)) this.dirty = true;
      mine.state = state;
      mine.at = now;
      if (isBuilt(mine)) this.dirty = true;
      return heard;
    }
    if (handed && back) {
      this.out.push([GONE, [handed.sid]]);
      Object.assign(handed, { owner: id, sid, state, at: now, by: undefined });
      this.dirty = true;
      return heard;
    }
    if (this.list.length >= LIST_MAX) this.trimRoom(now, 0);
    if (this.list.length >= LIST_MAX || this.list.some((e) => e.x === x && e.z === z)) return heard;
    const theirs = this.list.filter((e) => e.owner === id);
    if (theirs.length >= MAX_MINE) this.remove(theirs[0]);
    const e: KeptLantern = { owner: id, sid, x, z, state, at: now, tok, osid: sid };
    this.list.push(e);
    if (isBuilt(e)) this.dirty = true;
    this.trimBuilder(tok);
    return heard;
  }

  leave(id: number, now: number): void {
    if (id <= 0) return;
    this.handOver(id, now, false);
    this.trimRoom(now, MAY_RETURN_MS);
  }

  sweep(live: ReadonlySet<number>, now: number): void {
    for (const id of new Set(this.list.map((e) => e.by ?? e.owner))) if (id > 0 && !live.has(id)) this.handOver(id, now, false);
    this.trimRoom(now, MAY_RETURN_MS);
    for (const e of this.list.slice()) {
      if (e.owner !== LANTERN_ROOM_ID || e.by !== undefined) continue;
      if (now - e.at >= LANTERN_STANDS_MS) this.removeTold(e);
      else if (e.state > BUILT && now - e.at >= CANDLE_BURNS_MS) {
        e.state = BUILT;
        this.out.push(put(e));
        this.dirty = true;
      }
    }
  }

  /** A reloaded page's old connection closes before the new one asks, so by then the room took its lanterns for a leaver's. */
  private backAgain(id: number, tok: string): void {
    for (const e of this.list) {
      if (e.owner !== LANTERN_ROOM_ID || e.tok !== tok || e.by === id) continue;
      e.by = id;
      this.dirty = true;
    }
  }

  /** Without a page token nothing can be handed back, so what such a page may have lost is not kept. */
  private forget(id: number): void {
    for (const e of this.list.slice()) if (e.owner === id) this.remove(e);
  }

  private handedOverBy(tok: string | undefined, osid: number): KeptLantern | undefined {
    return tok ? this.list.find((e) => e.owner === LANTERN_ROOM_ID && e.tok === tok && e.osid === osid) : undefined;
  }

  private handOver(id: number, now: number, mayReturn: boolean): void {
    for (const e of this.list.slice()) {
      if (e.by === id && !mayReturn) {
        e.by = undefined;
        e.at = now;
        this.dirty = true;
      }
      if (e.owner !== id) continue;
      if (!isBuilt(e)) {
        this.remove(e);
        continue;
      }
      e.owner = LANTERN_ROOM_ID;
      e.sid = this.next;
      this.next = (this.next % SID_MAX) + 1;
      e.at = now;
      e.by = mayReturn ? id : undefined;
      this.dirty = true;
      this.out.push(put(e));
    }
  }

  private trimBuilder(tok: string | undefined): void {
    if (!tok) return;
    let theirs = 0;
    for (const e of this.list) if (e.tok === tok) theirs++;
    for (const e of this.list.slice()) {
      if (theirs <= MAX_MINE) return;
      if (e.tok !== tok || e.owner !== LANTERN_ROOM_ID) continue;
      this.removeTold(e);
      theirs--;
    }
  }

  private trimRoom(now: number, leftForMs: number): void {
    const kept = this.list.filter((e) => e.owner === LANTERN_ROOM_ID && e.by === undefined && now - e.at >= leftForMs).sort((a, b) => a.at - b.at);
    for (let i = 0; i < kept.length - LANTERN_ROOM_CAP; i++) this.removeTold(kept[i]);
  }

  private removeTold(e: KeptLantern): void {
    this.out.push([GONE, [e.sid]]);
    this.remove(e);
  }

  private remove(e: KeptLantern): void {
    const i = this.list.indexOf(e);
    if (i < 0) return;
    this.list.splice(i, 1);
    if (isBuilt(e)) this.dirty = true;
  }
}
