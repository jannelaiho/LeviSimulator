import type { QuestOp } from "../net/protocol";
import type { Ev, Entry, Fight, Match } from "./fight";
import { GATHER_S, GONE } from "./fight";
import { modT } from "./proto";

/** Added to the last field of "roster" when the answering player did not see the whole match. */
const PARTIAL = 2;

/**
 * One line of a match's history is 8 characters: when, what, which fighter, and by whom (the player it happened to is
 * told once per message). A message holds up to 24 lines.
 */
const LINE = 8;
const LINES_PER_TEXT = 4;
const TEXTS = 6;
const ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const EARLY_MS = 2 * GATHER_S * 1000;
const OFF_MAX = 1 << 22;
const ID_MAX = 1 << 18;
const K = { join: 0, leave: 1, hitN: 2, hitP: 3, hitPByNpc: 4, grab: 5, cap: 6, drop: 7 } as const;

type Line = { roster?: Entry; ev?: Ev };

const text = (v: number, n: number): string => {
  let out = "";
  for (let i = n - 1; i >= 0; i--) out += ABC[(v >>> (i * 6)) & 63];
  return out;
};
const num = (s: string, from: number, n: number): number => {
  let v = 0;
  for (let i = from; i < from + n; i++) v = v * 64 + ABC.indexOf(s[i]);
  return v;
};

function line(key: number, t: number, kind: number, slot: number, head: boolean, by: number): string {
  const off = Math.round(t) - key + EARLY_MS;
  if (off < 0 || off >= OFF_MAX || by < 0 || by >= ID_MAX) return "";
  return text((off << 8) | (kind << 5) | (slot << 1) | (head ? 1 : 0), 5) + text(by, 3);
}

const leaveLine = (key: number, r: Entry): string => line(key, r.t, K.leave, r.team === GONE ? 1 : 0, false, 0);
const whose = (e: Ev): number => (e.k === "hitP" ? e.victim : e.k === "hitN" ? e.by : e.who);

function evLine(key: number, e: Ev): string {
  if (e.k === "hitN") return line(key, e.t, K.hitN, e.slot, e.head, 0);
  if (e.k === "hitP") return line(key, e.t, e.slot >= 0 ? K.hitPByNpc : K.hitP, Math.max(0, e.slot), e.head, e.slot >= 0 ? 0 : e.by);
  return line(key, e.t, K[e.k], e.team, false, 0);
}

export function historyMessages(m: Match, only?: number): (number | string)[][] {
  const lines = new Map<number, string[]>();
  const add = (id: number, l: string) => {
    if (!l || (only !== undefined && id !== only)) return;
    const have = lines.get(id);
    if (have) have.push(l);
    else lines.set(id, [l]);
  };
  for (const r of m.roster) add(r.id, r.team < 0 ? leaveLine(m.key, r) : line(m.key, r.t, K.join, r.team, false, 0));
  for (const e of m.log) add(whose(e), evLine(m.key, e));
  const out: (number | string)[][] = [];
  for (const [id, all] of lines)
    for (let i = 0; i < all.length; i += LINES_PER_TEXT * TEXTS) {
      const d: (number | string)[] = [modT(m.key), id];
      for (let k = i; k < Math.min(all.length, i + LINES_PER_TEXT * TEXTS); k += LINES_PER_TEXT) d.push(all.slice(k, k + LINES_PER_TEXT).join(""));
      out.push(d);
    }
  return out;
}

export function readHistory(key: number, d: readonly (number | string)[]): Line[] {
  const id = d[1] as number;
  const out: Line[] = [];
  for (let i = 2; i < d.length; i++) {
    const s = String(d[i]);
    for (let at = 0; at + LINE <= s.length; at += LINE) {
      const v = num(s, at, 5),
        by = num(s, at + 5, 3);
      const t = key - EARLY_MS + Math.floor(v / 256);
      const kind = (v >> 5) & 7,
        slot = (v >> 1) & 15,
        head = (v & 1) === 1;
      const team = slot ? 1 : 0;
      if (kind === K.join || kind === K.leave) out.push({ roster: { id, team: kind === K.join ? team : slot ? GONE : -1, t } });
      else if (kind === K.hitN) out.push({ ev: { t, k: "hitN", slot, by: id, head } });
      else if (kind === K.hitP) out.push({ ev: { t, k: "hitP", victim: id, by, slot: -1, head } });
      else if (kind === K.hitPByNpc) out.push({ ev: { t, k: "hitP", victim: id, by: 0, slot, head } });
      else out.push({ ev: { t, k: kind === K.grab ? "grab" : kind === K.cap ? "cap" : "drop", who: id, team } });
    }
  }
  return out;
}

export interface SyncOptions {
  fight: Fight;
  now: () => number;
  selfId: () => number;
  online: () => boolean;
  /** Everybody else in the room; a player who left and came back is a new object, even under the same id. */
  others: () => ReadonlyMap<number, unknown>;
  send: (op: QuestOp, data: (number | string)[]) => boolean;
  /** For asking and for telling a match to who asks: may be refused, to leave room for what the player does. */
  tell: (op: QuestOp, data: (number | string)[]) => boolean;
}

interface Reply {
  askers: Set<number>;
  wait: number;
  told: boolean;
  again: boolean;
  /** What is still to be sent, one message at a time so that the answering player can keep throwing. */
  rest: (number | string)[][] | null;
}

interface Stream {
  from: number;
  whole: boolean;
  count: number;
  age: number;
  roster: Entry[];
  log: Ev[];
}

const ASK_EVERY_S = 5;
const ASKS = 3;
const REPLY_S = 0.3;
const RANK_S = 0.6;
const RUSTY_S = 2;
const SETTLE_S = 0.7;
const PACE_S = 0.7;
const STREAM_S = 6;
const ANSWER_MS = 45_000;
/** Who knows a part asks those who ask, but not again this soon after an answer: two such players would go on for ever. */
const ASK_BACK_MS = 30_000;
const TICK_S = 0.1;
const LOOK_EVERY_S = 0.5;
const GONE_MS = 20_000;
const SAME_LEAVE_MS = 5000;
const LATE_MS = 2000;

/**
 * Gives everybody in the room the same history of a snowball match. Who enters the room, or comes back to it, asks
 * ("prog"); the player with the lowest id who saw the whole match answers with the match ("roster"), its history
 * ("pass", one per player) and an end mark (a "pass" about nobody, with the number of messages before it). The same
 * "pass" on its own tells that a player left the room.
 */
export class FightSync {
  private room = "";
  private since = -Infinity;
  private lastOnline = 0;
  private resumed = false;
  private whole = new Set<number>();
  private saw = new Set<number>();
  private asks = 0;
  private askT = 0;
  private askRefused = false;
  private askedAt = -Infinity;
  private answeredAt = -Infinity;
  private lookT = 0;
  private tickT = 0;
  private replies = new Map<number, Reply>();
  private streams = new Map<number, Stream>();
  private present = new Map<number, unknown>();
  private gone = new Map<number, { t: number; wait: number }>();

  constructor(private o: SyncOptions) {}

  private knows(m: Match): boolean {
    return this.whole.has(m.key) || this.since <= m.key - GATHER_S * 1000;
  }

  welcome(room: string, resumed: boolean): void {
    const f = this.o.fight;
    if (room !== this.room) f.forget();
    for (const m of f.matches.values()) if (this.knows(m)) this.saw.add(m.key);
    this.room = room;
    this.resumed = resumed;
    this.whole.clear();
    this.replies.clear();
    this.streams.clear();
    const now = this.o.now();
    if (resumed) this.noteDepartures(this.lastOnline);
    const left = [...this.gone];
    this.present.clear();
    this.gone.clear();
    for (const m of f.matches.values()) {
      f.dropStray(m);
      m.fresh = null;
      if (resumed) {
        for (const [id, g] of left) f.gone(m, id, g.t);
        for (const d of historyMessages(m, this.o.selfId())) this.o.send("pass", d);
      } else f.allOut(m, Math.min(this.lastOnline, now));
    }
    f.joined = 0;
    if (resumed) for (const m of f.matches.values()) if (f.teamOf(m, this.o.selfId()) >= 0) f.joined = m.key;
    this.since = now;
    this.noteDepartures();
    this.asks = ASKS;
    this.askT = ASK_EVERY_S;
    this.askRefused = false;
    if (this.o.others().size) this.ask();
  }

  private ask(): void {
    this.askRefused = !this.o.tell("prog", [0]);
    if (this.askRefused) return;
    this.asks--;
    this.askT = ASK_EVERY_S;
    this.askedAt = this.o.now();
  }

  private turn(asker = 0): number {
    const me = this.o.selfId();
    let n = 0;
    for (const id of this.o.others().keys()) if (id < me && id !== asker) n++;
    return n;
  }

  receive(from: number, op: string, d: readonly (number | string)[], unwrap: (tMod: number) => number): boolean {
    // update() rests behind an open menu, but whoever is heard from is in the room
    this.lastOnline = this.o.now();
    if (op === "join") this.cameBack(from, unwrap(d[2] as number));
    if (op !== "prog" && op !== "roster" && op !== "pass") return false;
    if (op === "prog") this.onAsk(from);
    else if (typeof d[0] !== "number") return true;
    else if (op === "roster") this.onMatch(from, unwrap(d[0]), d as number[]);
    else this.onHistory(from, unwrap(d[0]), d);
    return true;
  }

  /** Somebody under a number that was just another's, or their own before a reload, joins: the old one left before that. */
  private cameBack(id: number, t: number): void {
    this.noteDepartures();
    const g = this.gone.get(id);
    if (g && g.t >= t) g.t = t - 1;
  }

  private onAsk(from: number): void {
    const now = this.o.now();
    for (const m of this.o.fight.matches.values()) {
      const full = this.knows(m);
      if (!full && !this.saw.has(m.key)) continue;
      if (this.o.fight.phase(m, now) === "gone") continue;
      const have = this.replies.get(m.key);
      if (have) {
        have.again ||= have.told;
        have.askers.add(from);
      } else
        this.replies.set(m.key, {
          askers: new Set([from]),
          wait: REPLY_S + this.turn(from) * RANK_S + (full ? 0 : RUSTY_S),
          told: false,
          again: false,
          rest: null,
        });
    }
  }

  private onMatch(from: number, key: number, d: number[]): void {
    const reply = this.replies.get(key);
    const whole = d[5] < PARTIAL;
    const known = this.o.fight.matches.get(key);
    // who asks and answers at once knows only a part, and still needs mine
    if (reply && !reply.told && (whole || ((!known || !this.knows(known)) && !reply.askers.has(from)))) this.replies.delete(key);
    if (!known && (this.o.now() - this.askedAt > ANSWER_MS || !this.o.fight.mayBeOn(key, d[3], d[4]))) return;
    const m = this.o.fight.ensure(d[1], key, d[2], d[3], d[4], (d[5] & 1) === 1);
    const have = this.streams.get(key);
    if (!m || this.knows(m) || (have && (have.whole || !whole))) return;
    m.fresh = { roster: [], log: [] };
    this.streams.set(key, { from, whole, count: 0, age: 0, roster: [], log: [] });
  }

  private onHistory(from: number, key: number, d: readonly (number | string)[]): void {
    const m = this.o.fight.matches.get(key);
    if (!m) return;
    const id = d[1] as number;
    const s = this.streams.get(key);
    if (s?.from === from) {
      if (id === 0) return this.finish(m, s, d[2] as number);
      s.count++;
      s.age = 0;
      for (const l of readHistory(key, d)) l.roster ? s.roster.push(l.roster) : l.ev && s.log.push(l.ev);
      return;
    }
    if (id === 0 || id === this.o.selfId()) return;
    this.noteDepartures();
    for (const l of readHistory(key, d)) {
      if (l.roster && (from === id || this.mayBeGone(l.roster))) {
        this.o.fight.enter(m, l.roster);
        const g = this.gone.get(id);
        if (from === id) this.gone.delete(id);
        else if (g && l.roster.t > g.t - SAME_LEAVE_MS) g.wait = Infinity;
      } else if (l.ev && from === id) this.o.fight.note(m, l.ev);
    }
  }

  private mayBeGone(r: Entry): boolean {
    if (r.team !== GONE) return false;
    const now = this.o.now();
    const g = this.gone.get(r.id);
    return r.t <= (this.o.others().has(r.id) ? (g ? g.t + LATE_MS : 0) : now + LATE_MS);
  }

  private finish(m: Match, s: Stream, count: number): void {
    const f = this.o.fight;
    const me = this.o.selfId();
    this.streams.delete(m.key);
    const fresh = m.fresh;
    m.fresh = null;
    if (s.count !== count) return;
    this.answeredAt = this.o.now();
    const merge = !s.whole && this.saw.has(m.key);
    const mine = (id: number, t: number) => id === me && (this.resumed || t >= this.since);
    const wasIn = m.roster.some((r) => r.id === me && r.team >= 0);
    const roster = [...(fresh?.roster ?? []), ...m.roster.filter((r) => (merge ? !this.stayed(r, s.roster) : mine(r.id, r.t)))];
    const log = [...(fresh?.log ?? []), ...m.log.filter((e) => merge || mine(whose(e), e.t))];
    const told = merge ? s.roster.filter((r) => !this.stayed(r, m.roster)) : s.roster;
    m.roster = [];
    m.log = [];
    m.dirty = true;
    for (const r of [...told, ...roster]) f.enter(m, r);
    for (const e of [...s.log, ...log]) f.note(m, e);
    (s.whole ? this.whole : this.saw).add(m.key);
    if (!s.whole) this.asks = Math.min(this.asks, 1);
    if (f.teamOf(m, me) < 0) {
      if (f.joined === m.key) f.joined = 0;
    } else if (this.resumed && wasIn) f.joined = m.key;
    else if (f.joined !== m.key) f.leave(m);
  }

  /** I took a player for gone while my connection was down, but who answers saw them stay, or leave later. */
  private stayed(r: Entry, told: readonly Entry[]): boolean {
    if (r.team !== GONE) return false;
    let last: Entry | null = null;
    let next: Entry | null = null;
    for (const q of told) {
      if (q.id !== r.id) continue;
      if (q.t <= r.t) {
        if (!last || q.t >= last.t) last = q;
      } else if (!next || q.t < next.t) next = q;
    }
    if (!last || last.team === GONE) return false;
    return next ? next.team < 0 : this.o.others().has(r.id);
  }

  private noteDepartures(at = this.o.now()): void {
    const others = this.o.others();
    const now = this.o.now();
    for (const [id, who] of this.present) if (others.get(id) !== who) this.gone.set(id, { t: Math.round(at), wait: REPLY_S + this.turn() * RANK_S });
    this.present.clear();
    for (const [id, who] of others) this.present.set(id, who);
    for (const [id, g] of this.gone) if (now - g.t > GONE_MS && g.wait === Infinity) this.gone.delete(id);
  }

  private tellGone(dt: number): void {
    const f = this.o.fight;
    for (const r of this.replies.values()) if (r.told) return;
    for (const [id, g] of this.gone) {
      g.wait -= dt;
      if (g.wait > 0) continue;
      g.wait = Infinity;
      for (const m of f.matches.values()) {
        const left = f.gone(m, id, g.t);
        if (left) this.o.send("pass", [modT(m.key), id, leaveLine(m.key, left)]);
      }
    }
  }

  private answer(key: number, r: Reply, dt: number): void {
    const m = this.o.fight.matches.get(key);
    if (!m) return void this.replies.delete(key);
    r.wait -= dt;
    if (r.wait > 0) return;
    if (!r.told) {
      r.told = this.o.tell("roster", [modT(key), m.spot.id, m.seed, m.rounds, m.roundS, (m.sched ? 1 : 0) | (this.knows(m) ? 0 : PARTIAL)]);
      if (r.told) r.wait = SETTLE_S;
      return;
    }
    if (!r.rest) {
      this.noteDepartures();
      for (const [id, g] of this.gone) this.o.fight.gone(m, id, g.t);
      r.rest = historyMessages(m);
      r.rest.push([modT(key), 0, r.rest.length]);
    }
    if (!this.o.tell("pass", r.rest[0])) return;
    r.rest.shift();
    r.wait = PACE_S;
    if (r.rest.length) return;
    if (r.again) this.replies.set(key, { askers: r.askers, wait: REPLY_S, told: false, again: false, rest: null });
    else this.replies.delete(key);
    if (this.knows(m) || this.o.now() - this.answeredAt < ASK_BACK_MS) return;
    this.asks = Math.max(this.asks, 1);
    this.askT = SETTLE_S;
  }

  update(dt: number): void {
    if (!this.o.online()) return;
    this.lastOnline = this.o.now();
    this.tickT += dt;
    if (this.tickT < TICK_S) return;
    this.tick(this.tickT);
    this.tickT = 0;
  }

  private tick(dt: number): void {
    const f = this.o.fight;
    for (const [key, r] of this.replies) this.answer(key, r, dt);
    for (const [key, s] of this.streams) {
      s.age += dt;
      if (s.age < STREAM_S) continue;
      this.streams.delete(key);
      const m = f.matches.get(key);
      if (m) m.fresh = null;
      // whoever was telling it is busy: that was no answer
      this.asks = Math.max(this.asks, 1);
    }
    this.lookT -= dt;
    if (this.lookT <= 0) {
      this.lookT = LOOK_EVERY_S;
      if (f.matches.size) this.noteDepartures();
      else this.present.clear();
      for (const key of this.whole) if (!f.matches.has(key)) this.whole.delete(key);
      for (const key of this.saw) if (!f.matches.has(key)) this.saw.delete(key);
    }
    this.tellGone(dt);
    this.askT -= dt;
    if (this.streams.size) return;
    if (this.askRefused && this.o.others().size) return this.ask();
    if (this.askT > 0) return;
    this.askT = ASK_EVERY_S;
    let missing = false;
    for (const m of f.matches.values()) missing ||= !this.knows(m);
    if (!missing) return;
    if (this.asks > 0 && this.o.others().size) this.ask();
    else for (const key of f.matches.keys()) this.saw.add(key);
  }
}
