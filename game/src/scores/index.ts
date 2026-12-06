/**
 * (scores) Kunniataulu, the leaderboards. Game systems only ever call reportScore() (./report.ts); this module
 * listens and does the rest:
 *   - personal bests per character, kept in this browser (./store.ts): they work offline
 *   - submission to the global tables (worker/scores.ts, /api/scores) while online: batched, only scores that beat
 *     what was already sent today. Never from a ?debug / dev session (the whole game state is on window there):
 *     those keep personal bests only. Tests opt in with &scoretest, which only works on localhost / 127.0.0.1
 *   - rare, short toasts, nothing standing on the HUD: ONE toast when an activity ends with a real personal best
 *     (several bests of one run share it, and the server's "#1" / top-10 news rides along), one when you take a #1
 *   - rivalry: one room chat line when somebody takes a #1 (pushed by the server through the room socket), a toast
 *     if it was yours, and the phone app opens with who passed you since you last looked
 *   - the phone app (./app.ts): boards by group, today / this week / all time, top entries, your rank
 *
 * main.ts wiring (all marked "(scores)"):
 *   const scores = SCORES_ENABLED ? new Scores({ net, toast, char: () => profiles.playing, charIds: … }) : null;
 *   phone.scoresApp = scores.phoneApp();      and      scores.update(dt, state, playing) once a frame
 * Debug: window.__leviScores (with ?debug).
 */
import { notify } from "../ui/notif"; // (notif)
import type { SimState } from "../sim";
import type { Net } from "../net";
import { boardOf, BOARDS, type BoardDef } from "./boards";
import {
  better,
  cleanDetail,
  fmtScore,
  PERIOD_NAME,
  periodsAt,
  SCORES_BATCH,
  validScore,
  type BoardReply,
  type Period,
  type SubmitReply,
  type SummaryReply,
} from "./proto";
import { onScore, reportScore, type ScoreReport } from "./report";
import { ScoreStore, type CharScores, type Pb } from "./store";
import { ScoreWatch } from "./watch";
import { ScoresApp, type PhoneScoresApp } from "./app";

export interface ScoresOptions {
  net: Net;
  toast: (text: string, kind?: "info" | "good" | "bad") => void;
  /** the character being played (src/profiles Profiles.playing); null on the title screen */
  char: () => { id: string; name: string } | null;
  /** ids of the characters that exist (bests of deleted ones are dropped) */
  charIds?: () => string[];
}

interface Queued {
  char: string;
  v: number;
  d: string;
  /** performance.now() when it was earned */
  t: number;
}

const STALE_MS = 15 * 60_000;
/** a new best is announced only if it beats the old one by this much (0.5 %); smaller gains are kept quietly */
const REAL = 0.005;

/**
 * May this session send scores to the server? Not with ?debug or a dev build: window.__levi hands out the whole
 * game state there, so a record would be one console line. Tests add &scoretest, honoured on localhost only.
 */
function mayUpload(): boolean {
  const q = location.search;
  const dev = !!(import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV;
  if (!dev && !/[?&]debug\b/.test(q)) return true;
  const local = location.hostname === "localhost" || location.hostname === "127.0.0.1";
  return local && /[?&]scoretest\b/.test(q);
}

/** a personal best waiting to be announced (with what the server said about it, if it answered in time) */
interface Note {
  def: BoardDef;
  v: number;
  old?: number;
  rank?: string;
}

/** HTTP base: same origin as the game socket (?server= / VITE_NET_URL), else this origin (like the Frostagram feed). */
function apiBase(): string {
  const q = new URLSearchParams(location.search).get("server");
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_NET_URL;
  const ws = q || env;
  if (ws && /^wss?:\/\//.test(ws)) {
    const u = new URL(ws);
    return `${u.protocol === "wss:" ? "https:" : "http:"}//${u.host}/api/scores`;
  }
  return "/api/scores";
}

export class Scores {
  readonly store = new ScoreStore();
  private watch = new ScoreWatch();
  private base = apiBase();
  private pending = new Map<string, Queued>();
  private flushT = 0;
  private busy = false;
  private saveT = 0;
  /** false in a ?debug / dev session: personal bests only, nothing is sent (see mayUpload) */
  readonly uploads = mayUpload();
  private notes = new Map<string, Note>();
  private noteT = 0;
  private sum: { t: number; char: string; data: SummaryReply } | null = null;
  private app: ScoresApp;
  /** tests / debug: every report that counted, the last server reply and error */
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
    });
    if (location.search.includes("debug")) (window as unknown as Record<string, unknown>).__leviScores = this;
  }

  phoneApp(): PhoneScoresApp {
    return this.app.phoneApp();
  }

  /** debug / tests (window.__leviScores.report): the same road every game system takes */
  report(board: string, value: number, detail?: string): void {
    reportScore(board, value, detail);
  }

  private mine(): CharScores | null {
    const c = this.o.char();
    return c ? this.store.of(c.id) : null;
  }

  /** Server clock when we have one (the room socket keeps it), else this device's. */
  private now(): number {
    const t = this.o.net.remotes.serverNow();
    return Math.abs(t - Date.now()) < 6 * 3600_000 ? t : Date.now();
  }

  // ------------------------------------------------------------------ reports

  private onReport(r: ScoreReport): void {
    const ch = this.o.char();
    const ok = validScore(r.board, r.value);
    if (!ch || !ok) return;
    const { def, value } = ok;
    const c = this.store.of(ch.id);
    const detail = cleanDetail(r.detail);
    const old: Pb | undefined = c.pb[def.id];
    if (!old || better(def, value, old.v)) {
      c.pb[def.id] = { v: value, d: detail, t: Date.now() };
      this.store.touch();
      this.log.push(`pb ${def.id} ${value}`);
      // worth a toast: the first mark, or a real step up (not 0.1 km/h more than yesterday)
      if (!def.quiet && (!old || Math.abs(value - old.v) >= Math.abs(old.v) * REAL)) {
        // (cards) quiet boards: no toast
        this.notes.set(def.id, { def, v: value, old: this.notes.get(def.id)?.old ?? old?.v });
        // online, the server's answer (rank, #1) goes in the same toast: wait for it, but not for ever
        this.noteT = this.uploads && this.o.net.client.isOnline ? 7 : 1;
      }
    }
    if (!this.uploads) return;
    // to the server: only what beats everything already sent (or waiting to be sent) today
    const day = periodsAt(this.now()).d;
    const sent = c.sent[def.id];
    if (sent && sent[0] === day && !better(def, value, sent[1])) return;
    const q = this.pending.get(def.id);
    if (q && q.char === ch.id && !better(def, value, q.v)) return;
    this.pending.set(def.id, { char: ch.id, v: value, d: detail, t: performance.now() });
    if (this.flushT <= 0) this.flushT = 2.5; // a few results often come together (a run: speed + jump + trick)
  }

  /** One toast for everything that just became a personal best. */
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

  // ------------------------------------------------------------------ per frame

  update(dt: number, state: SimState, playing: boolean): void {
    const ch = playing ? this.o.char() : null;
    if (!ch) return;
    this.watch.update(state, dt, this.store.of(ch.id), () => this.store.touch());
    if ((this.saveT += dt) > 3) {
      this.saveT = 0;
      this.store.flush();
    }
    if (this.flushT > 0 && (this.flushT -= dt) <= 0) void this.flush();
    if (this.noteT > 0 && (this.noteT -= dt) <= 0) this.announce();
  }

  // ------------------------------------------------------------------ submit

  private async flush(): Promise<void> {
    const ch = this.o.char();
    const now = performance.now();
    for (const [b, q] of this.pending) if (now - q.t > STALE_MS || (ch && q.char !== ch.id)) this.pending.delete(b);
    if (!this.pending.size || !ch || !this.uploads) return;
    if (this.busy || !this.o.net.client.isOnline) {
      this.flushT = 5; // offline or a request under way: try again shortly (a score waits up to 15 minutes)
      return;
    }
    const items = [...this.pending].slice(0, SCORES_BATCH);
    for (const [b] of items) this.pending.delete(b);
    this.busy = true;
    const day = periodsAt(this.now());
    const r = await this.api<SubmitReply>("POST", "", { nick: this.o.net.id.nick, c: ch.id, s: items.map(([b, q]) => [b, q.v, q.d]) });
    this.busy = false;
    if (!r || !Array.isArray(r.res)) {
      // put them back (unless something better came in meanwhile) and wait a little
      const bad = r && r.status !== 429 && (r.status ?? 500) < 500; // 4xx: our fault, retrying won't help
      if (!bad)
        for (const [b, q] of items) {
          const def = boardOf(b);
          const cur = this.pending.get(b);
          if (def && (!cur || better(def, q.v, cur.v))) this.pending.set(b, q);
        }
      this.flushT = 15;
      return;
    }
    this.lastReply = r;
    this.sum = null; // the tables changed
    const c = this.store.of(ch.id);
    for (const res of r.res) {
      const def = boardOf(res.b);
      const q = items.find(([b]) => b === res.b)?.[1];
      if (!def || !q) continue;
      c.sent[def.id] = [day.d, q.v];
      if (!res.ok) continue;
      const seen = (c.seen[def.id] ??= {});
      const was = seen.a;
      if (res.r?.a) seen.a = res.r.a;
      if (res.r?.w) (seen.w = res.r.w), (seen.wk = day.w);
      // news worth telling: a #1 (the widest period; today's only if it was taken from somebody), or a better top-10 all-time rank
      const p = (["a", "w", "d"] as Period[]).find((x) => res.took && x in res.took && (x !== "d" || res.took[x]));
      let news = "";
      if (p) news = `#1 ${p === "a" ? "ALL TIME" : PERIOD_NAME[p].toLowerCase()}${res.took![p] ? `, sorry ${res.took![p]}` : ""}!`;
      else if (res.up?.includes("a") && res.r?.a && res.r.a <= 10 && (!was || res.r.a < was)) news = `#${res.r.a} all time.`;
      if (!news) continue;
      const note = this.notes.get(def.id);
      if (note && note.v === q.v) note.rank = news;
      else if (!def.quiet) this.o.toast(`${def.title}, ${fmtScore(def, q.v)}: ${news}`, "good"); // (cards) quiet boards: chat only // a #1 without a personal best (e.g. this week's lead)
    }
    this.announce();
    this.store.touch();
    this.store.flush();
    if (this.pending.size) this.flushT = 2.5;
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
        j = { error: `Server said ${res.status}` };
      }
      this.lastError = res.ok ? "" : String(j.error ?? res.status);
      return { ...(j as T), status: res.status } as T & { error?: string; status?: number };
    } catch {
      this.lastError = "network";
      return null;
    }
  }

  // ------------------------------------------------------------------ tables (for the app)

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

  // ------------------------------------------------------------------ rivalry

  /** What changed since I last looked (then remember the new ranks): "X took your #1", "2 passed you". */
  private news(s: SummaryReply): string[] {
    const c = this.mine();
    if (!c) return [];
    const wk = periodsAt(this.now()).w;
    const out: string[] = [];
    for (const def of BOARDS) {
      const b = s.boards[def.id];
      if (!b) continue;
      const seen = (c.seen[def.id] ??= {});
      let told = false;
      for (const p of ["a", "w"] as const) {
        const was = p === "a" ? seen.a : seen.wk === wk ? seen.w : undefined;
        const now = b.me[p]?.[0];
        if (was && now && now > was && !told) {
          told = true; // one line per board: the all-time loss says it all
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
    this.store.touch();
    return out.slice(0, 4);
  }

  /** Room push ["s", board, nick, value, period]: someone is the new #1. Chat line for everyone; a toast if it was mine. */
  private onPush(m: unknown[]): void {
    const def = boardOf(m[1]);
    const nick = typeof m[2] === "string" ? m[2].slice(0, 16) : "";
    const value = m[3];
    const p = m[4] === "a" || m[4] === "w" || m[4] === "d" ? m[4] : null;
    if (m[0] !== "s" || !def || !nick || typeof value !== "number" || !p) return;
    this.sum = null;
    const scope = p === "a" ? "the all-time record" : p === "w" ? "this week's lead" : "today's lead";
    if (def.quiet) return; // (cards) quiet boards: no chat line, no toast (the lead changes with every pack)
    this.o.net.chat.line("sys", `Kunniataulu: ${nick} takes ${scope} on ${def.title} with ${fmtScore(def, value)}.`);
    if (nick === this.o.net.id.nick) return;
    const c = this.mine();
    const seen = c?.seen[def.id];
    if (!seen) return;
    const mine = p === "a" ? seen.a === 1 : p === "w" ? seen.w === 1 && seen.wk === periodsAt(this.now()).w : false;
    if (!mine) return;
    if (p === "a") seen.a = 2;
    else seen.w = 2;
    this.store.touch();
    if (notify({ app: "scores", key: "scores.beat", text: `${nick} took your #1 on ${def.title}`, item: def.id })) return; // (notif) a phone notification; the toast when they're off
    this.o.toast(`${nick} just took your #1 on ${def.title}: ${fmtScore(def, value)}. Are you going to stand for that?`, "bad");
  }
}
