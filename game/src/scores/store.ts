import { KeptJson, readKept } from "../profiles/keptJson";
import { SCORE_KEY_RE } from "./proto";

const KEY = "levisim.scores.v1";

export interface Pb {
  v: number;
  d: string;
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
  /** Scores the server has not taken yet, by `board|day`: value, detail, when it was made. */
  owed: Record<string, Owed>;
}
export type Owed = [v: number, d: string, t: number];
interface Data {
  v: 1;
  key: string;
  chars: Record<string, CharScores>;
}

const newKey = (): string => Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => (b % 36).toString(36)).join("");

export class ScoreStore extends KeptJson<Data> {
  constructor() {
    const d = readKept(KEY) as Partial<Data>;
    const fresh = !(typeof d.key === "string" && SCORE_KEY_RE.test(d.key));
    super(KEY, { v: 1, key: fresh ? newKey() : d.key!, chars: d.chars && typeof d.chars === "object" ? d.chars : {} });
    if (fresh) this.flush(true); // the key must be the same next time
  }

  get key(): string {
    return this.d.key;
  }

  of(char: string): CharScores {
    const c = (this.d.chars[char] ??= { pb: {}, sent: {}, seen: {}, owed: {} });
    c.pb ??= {};
    c.sent ??= {};
    c.seen ??= {};
    c.owed ??= {};
    return c;
  }

  peekPb(char: string): Record<string, Pb> | undefined {
    const pb = this.d.chars[char]?.pb;
    return pb && Object.keys(pb).length ? pb : undefined;
  }

  adoptPb(char: string, v: unknown): void {
    const pb: Record<string, Pb> = {};
    if (v && typeof v === "object" && !Array.isArray(v))
      for (const [b, e] of Object.entries(v as Record<string, unknown>)) {
        const o = e as Partial<Pb> | null;
        if (o && typeof o.v === "number" && Number.isFinite(o.v) && typeof o.d === "string" && typeof o.t === "number") pb[b] = { v: o.v, d: o.d, t: o.t };
      }
    this.bringIn(() => (this.of(char).pb = pb));
  }

  keepOnly(ids: readonly string[]): void {
    for (const id of Object.keys(this.d.chars)) if (!ids.includes(id)) delete this.d.chars[id], (this.dirty = true);
  }
}
