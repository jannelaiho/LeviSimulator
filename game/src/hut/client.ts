import { type HutAct, type HutReply, readableHut, WARDEN_LOGS } from "./proto";
import type { SimState } from "../sim/types";
import { NO_LINE } from "./lines";
import { ownReply } from "./rules";

const STALE_MS = 60_000;
const NEWS_AGE_MS = 60 * 60_000;
const RETRY_MIN_MS = 20_000;
const RETRY_MAX_MS = 30 * 60_000;
const ANSWER_MS = 10_000;
const SAME_FIRE_MS = 4000;

export interface HutLink {
  call<T>(method: string, path: string, body?: unknown, q?: Record<string, string>): Promise<T | null>;
  online(): boolean;
  nick(): string;
  uploads: boolean;
}

export interface HutClientDeps {
  link: HutLink;
  who(): string;
  day(): number;
  heard(r: HutReply): void;
}

const NEVER_AGAIN = new Set([403, 404, 405]);

const NOTHING: HutReply["me"] = { left: 0, took: 0, line: NO_LINE };

const wasDone = (act: HutAct, before: HutReply["me"], after: HutReply["me"]): number => {
  if (act.a === "light") return after.took > before.took ? 1 : 0;
  if (act.a === "stack") return Math.max(0, after.left - before.left);
  return after.line === act.line && before.line !== act.line ? 1 : 0;
};

/** The hut as the server last told it. Without a server the player has a hut of their own, kept in the save. */
export class HutClient {
  private reply: HutReply | null = null;
  private owner = "";
  private readAt = 0;
  private failedAt = Number.NEGATIVE_INFINITY;
  private wait = RETRY_MIN_MS;
  private gone = false;
  private reading = false;
  private again = false;
  private acting = false;
  private acts = 0;

  constructor(private readonly d: HutClientDeps) {}

  get busy(): boolean {
    return this.acting;
  }

  shared(): boolean {
    return !this.gone && this.d.link.uploads && this.d.link.online();
  }

  /** What to show now; null while the shared hut has not answered yet. */
  now(s: SimState): HutReply | null {
    return this.shared() ? this.known() : ownReply(s, this.d.day(), this.d.link.nick());
  }

  woodNow(s: SimState): number {
    return this.shared() ? (this.known()?.wood ?? 0) : (s.hut?.own.wood ?? WARDEN_LOGS);
  }

  /** The last answer about this character. */
  known(): HutReply | null {
    return this.owner === this.d.who() ? this.reply : null;
  }

  /** For the main menu, where the player is not connected to a room yet. */
  readNews(): Promise<void> {
    return this.read(NEWS_AGE_MS, false);
  }

  /** With an age of 0 it always asks, and once more if it was already asking. */
  async read(maxAgeMs = STALE_MS, connected = true): Promise<void> {
    const { link } = this.d;
    if (this.gone || !link.uploads || (connected && !link.online())) return;
    if (this.reading) {
      if (!maxAgeMs) this.again = true;
      return;
    }
    if (this.acting) return;
    const who = this.d.who();
    const at = Date.now();
    if (this.known() && at - this.readAt < maxAgeMs) return;
    if (maxAgeMs && who === this.owner && at - this.failedAt < this.wait) return;
    await this.ask(who);
    if (!this.again) return;
    this.again = false;
    await this.read(0, connected);
  }

  private async ask(who: string): Promise<HutReply | null> {
    const { acts } = this;
    if (who !== this.owner) {
      this.owner = who;
      this.reply = null;
    }
    this.reading = true;
    try {
      const r = await this.call("GET", who);
      if (this.owner !== who || this.acts !== acts) return null;
      if (r) this.keep(r, who);
      return r;
    } finally {
      this.reading = false;
    }
  }

  private async call(method: string, who: string, body?: unknown): Promise<HutReply | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((done) => {
      timer = setTimeout(() => done(null), ANSWER_MS);
    });
    const r = await Promise.race([this.d.link.call<HutReply & { status?: number }>(method, "/hut", body, { c: who }), late]);
    clearTimeout(timer);
    if (readableHut(r)) {
      this.wait = RETRY_MIN_MS;
      this.failedAt = Number.NEGATIVE_INFINITY;
      return r;
    }
    if (NEVER_AGAIN.has((r as { status?: number } | null)?.status ?? 0)) this.gone = true;
    if (method === "GET") {
      if (this.failedAt > 0) this.wait = Math.min(RETRY_MAX_MS, this.wait * 2);
      this.failedAt = Date.now();
    }
    return null;
  }

  /** Null when nothing is known to have happened. An answer lost on the way is looked up before giving up. */
  async act(act: HutAct): Promise<HutReply | null> {
    const before = this.known();
    if (this.acting || !before) return null;
    const who = this.owner;
    this.acting = true;
    this.acts++;
    try {
      let r = await this.call("POST", who, { ...act, nick: this.d.link.nick() });
      if (!r && !this.gone) {
        const seen = await this.call("GET", who);
        const done = seen ? wasDone(act, seen.day === before.day ? before.me : NOTHING, seen.me) : 0;
        if (seen && done) r = { ...seen, done };
      }
      if (!r || who !== this.d.who()) return null;
      this.keep(r, who);
      return r;
    } finally {
      this.acting = false;
    }
  }

  private keep(r: HutReply, who: string): void {
    this.owner = who;
    this.reply = r;
    this.readAt = Date.now();
    this.d.heard(r);
  }

  /** Seconds the shared stove still burns, or null when the save already agrees. */
  fireChange(r: HutReply, s: SimState): number | null {
    if (!this.shared()) return null;
    const have = (s.hut?.fire ?? 0) * 1000;
    return Math.abs(have - r.fire) < SAME_FIRE_MS && have > 0 === r.fire > 0 ? null : r.fire / 1000;
  }
}
