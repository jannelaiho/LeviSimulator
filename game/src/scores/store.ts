/**
 * What the leaderboards remember in this browser (localStorage "levisim.scores.v1"):
 *   key     a random per-browser key (never shown; the server stores only a hash of key + character id)
 *   chars   per character id (src/profiles): personal bests, what was already sent today, the ranks last seen
 *           (for "X took your #1"), and the running totals of the current night (bar crawl, fun)
 * Personal bests work offline; nothing here ever leaves the device except through src/scores/index.ts submissions.
 */
import { SCORE_KEY_RE } from "./proto";

const KEY = "levisim.scores.v1";

export interface Pb {
  v: number;
  d: string;
  /** when (ms) */
  t: number;
}
export interface Night {
  g: number;
  fun: number;
  bars: string[];
}
export interface CharScores {
  pb: Record<string, Pb>;
  sent: Record<string, [string, number]>;
  seen: Record<string, { a?: number; w?: number; wk?: string }>;
  night?: Night;
}
interface Data {
  v: 1;
  key: string;
  chars: Record<string, CharScores>;
}

const newKey = (): string => Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => (b % 36).toString(36)).join("");

export class ScoreStore {
  private d: Data;
  private dirty = false;

  constructor() {
    let d: Partial<Data> = {};
    try {
      d = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Data>;
    } catch {}
    const fresh = !(typeof d.key === "string" && SCORE_KEY_RE.test(d.key));
    this.d = { v: 1, key: fresh ? newKey() : d.key!, chars: d.chars && typeof d.chars === "object" ? d.chars : {} };
    if (fresh) this.flush(true); // the key must be the same next time
    window.addEventListener("pagehide", () => this.flush());
  }

  get key(): string {
    return this.d.key;
  }

  of(char: string): CharScores {
    const c = (this.d.chars[char] ??= { pb: {}, sent: {}, seen: {} });
    c.pb ??= {};
    c.sent ??= {};
    c.seen ??= {};
    return c;
  }

  /** the character's personal bests, or undefined when it has none (they travel with codes and backups) */
  peekPb(char: string): Record<string, Pb> | undefined {
    const pb = this.d.chars[char]?.pb;
    return pb && Object.keys(pb).length ? pb : undefined;
  }

  /** a restored character's personal bests, replacing this one's; malformed entries are dropped */
  adoptPb(char: string, v: unknown): void {
    const pb: Record<string, Pb> = {};
    if (v && typeof v === "object" && !Array.isArray(v))
      for (const [b, e] of Object.entries(v as Record<string, unknown>)) {
        const o = e as Partial<Pb> | null;
        if (o && typeof o.v === "number" && Number.isFinite(o.v) && typeof o.d === "string" && typeof o.t === "number") pb[b] = { v: o.v, d: o.d, t: o.t };
      }
    this.of(char).pb = pb;
    this.flush(true);
  }

  keepOnly(ids: readonly string[]): void {
    for (const id of Object.keys(this.d.chars)) if (!ids.includes(id)) delete this.d.chars[id], (this.dirty = true);
  }

  touch(): void {
    this.dirty = true;
  }

  flush(force = false): void {
    if (!this.dirty && !force) return;
    this.dirty = false;
    try {
      localStorage.setItem(KEY, JSON.stringify(this.d));
    } catch {}
  }
}
