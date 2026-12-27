import { placedList } from "../features/place";
import { apiAddress } from "../net/serverAddress";
import { notify } from "../ui/notif";
import type { SimState } from "../sim";
import type { Net } from "../net";
import { boardOf, BOARDS, type BoardDef } from "./boards";
import { better, cleanDetail, fmtScore, PERIOD_NAME, periodsAt, validScore, type BoardReply, type Period, type SubmitReply, type SummaryReply } from "./proto";
import { onScore, reportScore, type ScoreReport } from "./report";
import { ScoreStore, type CharScores, type Pb } from "./store";
import { owe, owedNow, refusedForGood, settle } from "./owed";
import { ScoreWatch } from "./watch";
import { ScoresApp, type PhoneExtra } from "./app";

export interface ScoresOptions {
  net: Net;
  toast: (text: string, kind?: "info" | "good" | "bad") => void;
  char: () => { id: string; name: string } | null;
  charIds?: () => string[];
}

const RETRY_S = 15;
const RETRY_MAX_S = 600;
const REAL = 0.005;

function mayUpload(): boolean {
  const q = location.search;
  const dev = !!(import.meta as { env?: { DEV?: boolean } }).env?.DEV;
  if (!dev && !/[?&]debug\b/.test(q)) return true;
  const local = location.hostname === "localhost" || location.hostname === "127.0.0.1";
  return local && /[?&]scoretest\b/.test(q);
}

interface Note {
  def: BoardDef;
  v: number;
  old?: number;
  rank?: string;
}

export class Scores {
  readonly store = new ScoreStore();
  private watch = new ScoreWatch();
  private base = apiAddress("/api/scores");
  private flushT = 0;
  private retryS = RETRY_S;
  private lastChar = "";
  private busy = false;
  private saveT = 0;
  readonly uploads = mayUpload();
  private notes = new Map<string, Note>();
  private noteT = 0;
  private sum: { t: number; char: string; data: SummaryReply } | null = null;
  private app: ScoresApp;
  readonly extras = placedList<PhoneExtra>();
  readonly link = {
    call: <T>(method: string, path: string, body?: unknown, q: Record<string, string> = {}) => this.api<T>(method, path, body, q),
    online: () => this.o.net.client.isOnline,
    char: () => this.o.char(),
    nick: () => this.o.net.id.nick,
    uploads: this.uploads,
  };
  /** the player has done better on a board or piste, and the server has taken it */
  onPlaced: (key: string, char: string) => void = () => {};
  /** what was beaten while the player was away, until the phone has shown it */
  awayNews: () => { board?: string; text: string }[] = () => [];
  readonly log: string[] = [];
  lastReply: SubmitReply | null = null;
  lastError = "";

  constructor(private o: ScoresOptions) {
    onScore((r) => this.onReport(r));
    o.net.onScores = (m) => this.onPush(m);
    const ids = o.charIds?.();
    if (ids && ids.length) this.store.keepOnly(ids);
    this.app = new ScoresApp({
      online: () => this.o.net.client.isOnline,
      uploads: this.uploads,
      char: () => this.o.char(),
      pbs: () => this.mine()?.pb ?? {},
      summary: (force) => this.summary(force),
      board: (id, p) => this.board(id, p),
      news: (s) => this.news(s),
      extras: () => this.extras,
    });
    if (location.search.includes("debug")) Object.assign(window, { __leviScores: this });
  }

  phoneApp(): ReturnType<ScoresApp["phoneApp"]> {
    return this.app.phoneApp();
  }

  report(board: string, value: number, detail?: string): void {
    reportScore(board, value, detail);
  }

  /** Who is ahead there has to be looked at anew. */
  placed(key: string, char: string): void {
    delete this.store.of(char).ahead[key];
    this.store.touch(char);
    this.onPlaced(key, char);
  }

  private mine(): CharScores | null {
    const c = this.o.char();
    return c ? this.store.of(c.id) : null;
  }

  private now(): number {
    return this.o.net.remotes.serverDate();
  }

  private onReport(r: ScoreReport): void {
    if (r.relaxed) return;
    const ch = this.o.char();
    const ok = validScore(r.board, r.value);
    if (!ch || !ok) return;
    const { def, value } = ok;
    const c = this.store.of(ch.id);
    const detail = cleanDetail(r.detail);
    const old: Pb | undefined = c.pb[def.id];
    if (!old || better(def, value, old.v)) {
      c.pb[def.id] = { v: value, d: detail, t: Date.now() };
      this.store.touch(ch.id);
      this.log.push(`pb ${def.id} ${value}`);
      if (!def.quiet && (!old || Math.abs(value - old.v) >= Math.abs(old.v) * REAL)) {
        this.notes.set(def.id, { def, v: value, old: this.notes.get(def.id)?.old ?? old?.v });
        this.noteT = this.uploads && this.o.net.client.isOnline ? 7 : 1;
      }
    }
    if (!this.uploads) return;
    if (!owe(c, def, value, detail, this.now())) return;
    this.store.touch(ch.id);
    if (this.flushT <= 0) this.flushT = 2.5;
  }

  private announce(): void {
    this.noteT = 0;
    if (!this.notes.size) return;
    const notes = [...this.notes.values()];
    this.notes.clear();
    if (notes.length === 1) {
      const n = notes[0];
      const was = n.old !== undefined ? ` (was ${fmtScore(n.def, n.old, false)})` : "";
      return this.o.toast(`New personal best: ${n.def.title}, ${fmtScore(n.def, n.v)}${was}.${n.rank ? ` ${n.rank}` : ""}`, "good");
    }
    this.o.toast(
      `New personal bests: ${notes
        .slice(0, 4)
        .map((n) => `${n.def.title} ${fmtScore(n.def, n.v)}${n.rank ? ` (${n.rank.replace(/(, sorry .*)?[.!]$/, "")})` : ""}`)
        .join(", ")}.`,
      "good",
    );
  }

  update(dt: number, state: SimState, playing: boolean): void {
    const ch = playing ? this.o.char() : null;
    if (!ch) return;
    if (ch.id !== this.lastChar) {
      this.lastChar = ch.id;
      if (this.flushT <= 0) this.flushT = 5;
    }
    this.watch.update(state, dt, this.store.of(ch.id), () => this.store.touch(ch.id));
    if ((this.saveT += dt) > 3) {
      this.saveT = 0;
      this.store.flush();
    }
    if (this.flushT > 0 && (this.flushT -= dt) <= 0) void this.flush();
    if (this.noteT > 0 && (this.noteT -= dt) <= 0) this.announce();
  }

  private async flush(): Promise<void> {
    const ch = this.o.char();
    if (!ch || !this.uploads) return;
    const now = this.now();
    const items = owedNow(this.store.of(ch.id), now);
    if (!items.length) return;
    if (this.busy || !this.o.net.client.isOnline) {
      this.flushT = 5;
      return;
    }
    this.busy = true;
    const r = await this.api<SubmitReply>("POST", "", { nick: this.o.net.id.nick, c: ch.id, s: items.map((q) => [q.def.id, q.v, q.d, q.age]) });
    this.busy = false;
    const c = this.store.of(ch.id);
    const done = () => {
      settle(c, items);
      this.store.touch(ch.id);
    };
    if (!r || !Array.isArray(r.res)) {
      if (refusedForGood(r)) {
        console.warn("[scores] refused:", r?.error, items.map((q) => q.key).join());
        done();
      }
      this.flushT = this.retryS;
      this.retryS = Math.min(RETRY_MAX_S, this.retryS * 2);
      return;
    }
    this.retryS = RETRY_S;
    done();
    this.lastReply = r;
    this.sum = null;
    const today = periodsAt(now);
    for (const [i, res] of r.res.entries()) {
      const q = items[i];
      if (!q || q.def.id !== res.b) continue;
      const def = q.def;
      const day = q.at;
      if (!c.sent[def.id] || c.sent[def.id][0] <= day.d) c.sent[def.id] = [day.d, q.v];
      if (!res.ok) continue;
      const seen = (c.seen[def.id] ??= {});
      const was = seen.a;
      if (res.r?.a) seen.a = res.r.a;
      if (res.up?.includes("a")) this.placed(def.id, ch.id);
      if (res.r?.w && day.w === today.w) (seen.w = res.r.w), (seen.wk = day.w);
      // news worth telling: a #1 (the widest period; today's only if it was taken from somebody), or a better top-10 all-time rank
      const p = (["a", "w", "d"] as Period[]).find((x) => res.took && x in res.took && day[x] === today[x] && (x !== "d" || res.took[x]));
      let news = "";
      if (p) news = `#1 ${p === "a" ? "ALL TIME" : PERIOD_NAME[p].toLowerCase()}${res.took![p] ? `, sorry ${res.took![p]}` : ""}!`;
      else if (res.up?.includes("a") && res.r?.a && res.r.a <= 10 && (!was || res.r.a < was)) news = `#${res.r.a} all time.`;
      if (!news) continue;
      const note = this.notes.get(def.id);
      if (note && note.v === q.v) note.rank = news;
      else if (!def.quiet) this.o.toast(`${def.title}, ${fmtScore(def, q.v)}: ${news}`, "good");
    }
    this.announce();
    this.store.touch(ch.id);
    this.store.flush();
    if (Object.keys(c.owed).length) this.flushT = 2.5;
  }

  private async api<T>(
    method: string,
    path: string,
    body?: unknown,
    q: Record<string, string> = {},
  ): Promise<(T & { error?: string; status?: number }) | null> {
    const qs = new URLSearchParams({ room: this.o.net.client.room, ...q }).toString();
    try {
      const res = await fetch(`${this.base}${path}?${qs}`, {
        method,
        headers: { "x-score-key": this.store.key, ...(body ? { "content-type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        cache: "no-store",
      });
      let j: Record<string, unknown> = {};
      try {
        j = (await res.json()) as Record<string, unknown>;
      } catch {
        j = {};
      }
      this.lastError = res.ok ? "" : String(j.error ?? res.status);
      return { ...(j as T), status: res.status } as T & { error?: string; status?: number };
    } catch {
      this.lastError = "network";
      return null;
    }
  }

  private async summary(force = false): Promise<SummaryReply | null> {
    const ch = this.o.char();
    if (!ch || !this.o.net.client.isOnline) return null;
    if (!force && this.sum && this.sum.char === ch.id && performance.now() - this.sum.t < 20_000) return this.sum.data;
    const r = await this.api<SummaryReply>("GET", "/summary", undefined, { c: ch.id });
    if (!r || !r.boards) return null;
    this.sum = { t: performance.now(), char: ch.id, data: r };
    return r;
  }

  private async board(id: string, p: Period): Promise<BoardReply | null> {
    const ch = this.o.char();
    if (!ch || !this.o.net.client.isOnline) return null;
    const r = await this.api<BoardReply>("GET", "/board", undefined, { b: id, p, c: ch.id });
    return r && Array.isArray(r.rows) ? r : null;
  }

  private news(s: SummaryReply): string[] {
    const ch = this.o.char();
    if (!ch) return [];
    const c = this.store.of(ch.id);
    const wk = periodsAt(this.now()).w;
    const away = this.awayNews();
    const out: string[] = [];
    for (const def of BOARDS) {
      const b = s.boards[def.id];
      if (!b) continue;
      const seen = (c.seen[def.id] ??= {});
      let told = away.some((n) => n.board === def.id);
      for (const p of ["a", "w"] as const) {
        const was = p === "a" ? seen.a : seen.wk === wk ? seen.w : undefined;
        const now = b.me[p]?.[0];
        if (was && now && now > was && !told) {
          told = true;
          const top = b.top[p];
          const scope = p === "a" ? "all time" : "this week";
          out.push(
            was === 1 && top
              ? `${top[0]} took your #1 on ${def.title} (${fmtScore(def, top[1])}, ${scope}).`
              : `${now - was} passed you on ${def.title} (${scope}): you are #${now} now.`,
          );
        }
        if (p === "a") seen.a = now ?? seen.a;
        else if (now) (seen.w = now), (seen.wk = wk);
      }
    }
    this.store.touch(ch.id);
    return [...away.map((n) => n.text), ...out.slice(0, 4)];
  }

  private onPush(m: unknown[]): void {
    const def = boardOf(m[1]);
    const nick = typeof m[2] === "string" ? m[2].slice(0, 16) : "";
    const value = m[3];
    const p = m[4] === "a" || m[4] === "w" || m[4] === "d" ? m[4] : null;
    if (m[0] !== "s" || !def || !nick || typeof value !== "number" || !p) return;
    this.sum = null;
    const scope = p === "a" ? "the all-time record" : p === "w" ? "this week's lead" : "today's lead";
    if (def.quiet) return;
    this.o.net.chat.line("sys", `Kunniataulu: ${nick} takes ${scope} on ${def.title} with ${fmtScore(def, value)}.`);
    if (nick === this.o.net.id.nick) return;
    const ch = this.o.char();
    const seen = ch && this.store.of(ch.id).seen[def.id];
    if (!seen) return;
    const mine = p === "a" ? seen.a === 1 : p === "w" ? seen.w === 1 && seen.wk === periodsAt(this.now()).w : false;
    if (!mine) return;
    if (p === "a") seen.a = 2;
    else seen.w = 2;
    this.store.touch(ch.id);
    if (notify({ app: "scores", key: "scores.beat", text: `${nick} took your #1 on ${def.title}`, item: def.id })) return;
    this.o.toast(`${nick} just took your #1 on ${def.title}: ${fmtScore(def, value)}.`, "bad");
  }
}
