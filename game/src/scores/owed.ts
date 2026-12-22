import { boardOf, type BoardDef } from "./boards";
import { better, periodsAt, SCORES_BATCH, SCORES_LATE_MS, type PeriodInfo } from "./proto";
import type { CharScores } from "./store";

export interface OwedNow {
  key: string;
  def: BoardDef;
  v: number;
  d: string;
  /** milliseconds since it was made, so that a late one still counts for its own day and week */
  age: number;
  at: PeriodInfo;
}

/** Keeps a score until the server has taken it; false when that day's sent or waiting one is as good. */
export function owe(c: CharScores, def: BoardDef, v: number, d: string, now: number): boolean {
  const day = periodsAt(now).d;
  const sent = c.sent[def.id];
  if (sent && sent[0] === day && !better(def, v, sent[1])) return false;
  const key = `${def.id}|${day}`;
  const has = c.owed[key];
  if (has && !better(def, v, has[0])) return false;
  c.owed[key] = [v, d, now];
  return true;
}

/** The next ones to send, oldest first. */
export function owedNow(c: CharScores, now: number): OwedNow[] {
  const out: OwedNow[] = [];
  for (const [key, o] of Object.entries(c.owed)) {
    const def = boardOf(key.split("|")[0]);
    if (!def || !Array.isArray(o) || typeof o[0] !== "number" || typeof o[2] !== "number") {
      delete c.owed[key];
      continue;
    }
    const age = Math.min(SCORES_LATE_MS, Math.max(0, Math.round(now - o[2])));
    out.push({ key, def, v: o[0], d: String(o[1]), age, at: periodsAt(now - age) });
  }
  return out.sort((a, b) => b.age - a.age).slice(0, SCORES_BATCH);
}

/** Forgets what was sent; a better score made while it was on its way stays. */
export function settle(c: CharScores, sent: readonly OwedNow[]): void {
  for (const q of sent) if (c.owed[q.key]?.[0] === q.v) delete c.owed[q.key];
}

/** Only the scorekeeper's own answer counts: a refusal from in front of it carries no error text. */
export const refusedForGood = (r: { status?: number; error?: string } | null): boolean => !!r?.error && (r.status === 400 || r.status === 413);
