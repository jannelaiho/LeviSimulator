import type { Happening } from "../events/schedule";

export interface Surprise {
  kind: string;
  over: boolean;
}

const OVER_MIN = 180;

export function surpriseNews(plan: Happening[], now: number, done: ReadonlySet<string>): Surprise[] {
  const out: Surprise[] = [];
  for (const h of plan) if (h.surprise && now >= h.start && now < h.end + OVER_MIN) out.push({ kind: h.kind, over: done.has(h.id) || now >= h.end });
  return out;
}
