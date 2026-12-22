import type { Happening } from "../events/schedule";

export interface Surprise {
  kind: string;
  over: boolean;
}

const OVER_MIN = 180;
const RUNS_PAST_END = new Set(["flight", "injured", "lost", "stranded", "wedding", "whiteout"]);

export function surpriseNews(plan: Happening[], now: number, done: ReadonlySet<string>): Surprise[] {
  const out: Surprise[] = [];
  for (const h of plan) {
    if (!h.surprise || now < h.start || now >= h.end + OVER_MIN) continue;
    const dealt = done.has(h.id);
    const ended = now >= h.end;
    if (ended && !dealt && RUNS_PAST_END.has(h.kind)) continue;
    out.push({ kind: h.kind, over: dealt || ended });
  }
  return out;
}
