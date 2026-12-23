import { DAYS_KEPT, takeDay, type DailyData, type DailyOwed, type DayPart, type DayRec } from "./book";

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
  for (const [k, items] of Object.entries(from.s)) if (Array.isArray(items)) to.s[k] = [...new Set([...(Array.isArray(to.s[k]) ? to.s[k] : []), ...items])];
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

/** Goes to the latest day that has come, or stays when none has. A clock set back finds a day it had begun as it was left. */
function openDay(mine: DailyData, waiting: DayPart[], today: number): boolean {
  const day = mine.cur?.day ?? Infinity;
  const come = waiting.filter((p) => p.cur!.day <= today).sort((a, b) => b.cur!.day - a.cur!.day)[0];
  if (!come || (day <= today && day > come.cur!.day)) return false;
  waiting.splice(waiting.indexOf(come), 1);
  const left = takeDay(mine);
  if (left.cur) waiting.push(left);
  mine.top = come.top;
  mine.cur = come.cur;
  joinCounts(mine, come);
  return true;
}

/** Takes in what another tab did of the day; what is owed is not touched. Returns whether the challenges look different now. */
export function joinDay(mine: DailyData, theirs: DailyData, today: number): boolean {
  mine.hist = [...new Set([...mine.hist, ...theirs.hist])].sort((a, b) => a - b).slice(-60);
  const waiting = [...mine.earlier, ...mine.later];
  let news = false;
  for (const { top, cur, ach } of [theirs, ...theirs.earlier, ...theirs.later]) {
    if (!cur) continue;
    const same = cur.day === mine.cur?.day ? mine : waiting.find((p) => p.cur?.day === cur.day);
    if (!same?.cur) {
      waiting.push({ top, cur, ach });
      continue;
    }
    same.top = Math.max(same.top, top);
    joinCounts(same, { top, cur, ach });
    if (joinDone(same.cur, cur) && same === mine) news = true;
  }
  // a tab without a connection may go by a device clock that runs ahead: its day waits until it is today here too
  if (openDay(mine, waiting, today)) news = true;
  const day = mine.cur?.day ?? -1;
  waiting.sort((a, b) => a.cur!.day - b.cur!.day);
  mine.earlier = waiting.filter((p) => p.cur!.day < day).slice(-DAYS_KEPT);
  const later = waiting.filter((p) => p.cur!.day > day);
  // the last one is the day that the tab furthest ahead is in
  mine.later = later.length > DAYS_KEPT ? [...later.slice(0, DAYS_KEPT - 1), later[later.length - 1]] : later;
  return news;
}
