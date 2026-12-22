import type { DailyData } from "../daily/book";
import type { StreakView } from "../daily/streak";

export interface TodayLine {
  id: string;
  order: number;
  text: () => string | null;
}

const lines: TodayLine[] = [];
const watchers = new Set<() => void>();

export function onTodayLines(fn: () => void): () => void {
  watchers.add(fn);
  return () => void watchers.delete(fn);
}

export function refreshTodayLines(): void {
  for (const fn of watchers) fn();
}

export function addTodayLine(line: TodayLine): () => void {
  lines.push(line);
  lines.sort((a, b) => a.order - b.order);
  refreshTodayLines();
  return () => {
    const i = lines.indexOf(line);
    if (i >= 0) lines.splice(i, 1);
    refreshTodayLines();
  };
}

export function todayTexts(max = 3): string[] {
  const out: string[] = [];
  for (const l of lines) {
    if (out.length >= max) break;
    try {
      const t = l.text();
      if (t) out.push(t);
    } catch (e) {
      console.warn(`today line ${l.id} failed`, e);
    }
  }
  return out;
}

export interface GoalsNow {
  known: boolean;
  done: number;
  of: number;
  streak: Pick<StreakView, "n" | "kept" | "forgiven">;
}

export function goalsNow(data: Pick<DailyData, "top" | "cur">, today: number, streak: GoalsNow["streak"]): GoalsNow {
  const done = data.cur?.day === today ? data.cur.done : null;
  return { known: data.top > 0, done: done ? done.filter(Boolean).length : 0, of: done ? done.length : 3, streak };
}

export function goalsLine(g: GoalsNow): string | null {
  if (!g.known) return null;
  const streak = g.streak.n > 0 ? `${g.streak.n} day streak` : "";
  if (g.of > 0 && g.done >= g.of && streak && !g.streak.kept) return `Today's goals done · play today to keep your ${streak}`;
  if (g.of > 0 && g.done >= g.of) return `Today's goals done${streak ? ` · ${streak}` : ""}`;
  const head = g.done > 0 ? `${g.done} of ${g.of} goals done today` : "Three new goals today";
  if (!streak) return head;
  if (g.streak.kept) return `${head} · ${streak}`;
  return `${head} · ${g.streak.forgiven ? "yesterday is forgiven, " : ""}keep your ${streak}`;
}
