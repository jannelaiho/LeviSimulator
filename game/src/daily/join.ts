import type { DailyData, DailyOwed, DayPart, DayRec } from "./book";

const LATER_KEPT = 5;

/** The list without one of its entries for each one in `gone`. */
export function without(list: readonly DailyOwed[], gone: readonly DailyOwed[]): DailyOwed[] {
  const left = [...gone];
  return list.filter((o) => {
    const i = left.findIndex((g) => g.why === o.why && g.money === o.money);
    if (i >= 0) left.splice(i, 1);
    return i < 0;
  });
}

function joinCounts(mine: DayPart, theirs: DayPart): void {
  const [to, from] = [mine.ach, theirs.ach];
  // the larger count, not the sum: the same block is joined again and again
  for (const [k, n] of Object.entries(from.m)) if (Number.isFinite(n)) to.m[k] = Math.max(to.m[k] ?? 0, n);
  for (const [k, items] of Object.entries(from.s)) if (Array.isArray(items)) to.s[k] = [...new Set([...(to.s[k] ?? []), ...items])];
}

function joinDone(mine: DayRec, theirs: DayRec): boolean {
  let news = false;
  const set = (i: number): void => {
    news ||= !mine.done[i];
    mine.done[i] = true;
  };
  // tabs of two versions may have drawn different challenges
  mine.picks.forEach((p, i) => theirs.done[theirs.picks.findIndex((q) => q.id === p.id)] && set(i));
  if (theirs.bonusDone && theirs.bonus?.id === mine.bonus?.id) {
    news ||= !mine.bonusDone;
    mine.bonusDone = true;
  }
  mine.all ||= theirs.all && mine.done.every(Boolean);
  mine.told ||= theirs.told;
  return news;
}

function joinPart(mine: DayPart, theirs: DayPart): boolean {
  const day = mine.cur?.day ?? -1;
  mine.top = Math.max(mine.top, theirs.top);
  if (!theirs.cur || theirs.cur.day < day) return false;
  if (!mine.cur || theirs.cur.day > day) {
    mine.cur = theirs.cur;
    // emptied in place: the counting engine holds on to them
    for (const counts of [mine.ach.m, mine.ach.s]) for (const k of Object.keys(counts)) delete counts[k];
    joinCounts(mine, theirs);
    return true;
  }
  joinCounts(mine, theirs);
  return joinDone(mine.cur, theirs.cur);
}

/** Takes in what another tab did of the day; what is owed is not touched. Returns whether the challenges look different now. */
export function joinDay(mine: DailyData, theirs: DailyData, today: number): boolean {
  mine.hist = [...new Set([...mine.hist, ...theirs.hist])].sort((a, b) => a - b).slice(-60);
  // a tab without a connection may go by a device clock that runs ahead: its day waits until it is today here too
  const reached = Math.max(mine.cur?.day ?? -1, today);
  const later: DayPart[] = [];
  let news = false;
  for (const { top, cur, ach } of [theirs, ...theirs.later, ...mine.later]) {
    const part = { top, cur, ach };
    if (!cur || cur.day <= reached) {
      if (joinPart(mine, part)) news = true;
      continue;
    }
    const same = later.find((l) => l.cur?.day === cur.day);
    if (same) joinPart(same, part);
    else later.push(part);
  }
  mine.later = later.sort((a, b) => (a.cur?.day ?? 0) - (b.cur?.day ?? 0)).slice(0, LATER_KEPT);
  return news;
}
