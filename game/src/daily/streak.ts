export interface Streak {
  n: number;
  best: number;
  last: number;
  forgiven: number;
}

export interface StreakView {
  n: number;
  best: number;
  kept: boolean;
  forgiven: boolean;
  spare: boolean;
}

const KEY = "levisim.streak.v1";
const OLD_KEY = "levisim.daily.v1";
const WEEK = 7;

export const freshStreak = (): Streak => ({ n: 0, best: 0, last: 0, forgiven: 0 });

export function cleanStreak(x: unknown): Streak {
  const o = (x && typeof x === "object" ? x : {}) as Partial<Streak>;
  const whole = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  const n = whole(o.n);
  return { n, best: Math.max(n, whole(o.best)), last: whole(o.last), forgiven: whole(o.forgiven) };
}

export function oldStreak(x: unknown): Streak {
  const d = (x && typeof x === "object" ? x : {}) as { streak?: unknown; best?: unknown; lastAll?: unknown };
  return cleanStreak({ n: d.streak, best: d.best, last: d.lastAll });
}

// a day finished offline on a device whose clock ran ahead would otherwise freeze the streak until that date
function dated(s: Streak, day: number): Streak {
  if (s.last <= day + 1 && s.forgiven <= day) return s;
  return { ...s, last: s.last > day + 1 ? day - 1 : s.last, forgiven: s.forgiven > day ? 0 : s.forgiven };
}

const forgives = (s: Streak, missed: number): boolean => missed - s.forgiven >= WEEK;

export function streakOn(was: Streak, day: number): number {
  const s = dated(was, day);
  return s.last >= day - 1 || (s.last === day - 2 && forgives(s, day - 1)) ? s.n : 0;
}

export function keepDay(s: Streak, day: number): Streak | null {
  if (day <= s.last) return null;
  const had = streakOn(s, day);
  const n = had + 1;
  return { n, best: Math.max(s.best, n), last: day, forgiven: had && s.last === day - 2 ? day - 1 : s.forgiven };
}

export function mergeStreaks(a: Streak, b: Streak): Streak {
  const [old, late] = a.last <= b.last ? [a, b] : [b, a];
  const lateFrom = late.last - late.n + (late.forgiven > late.last - late.n ? 0 : 1);
  const from = Math.max(old.last + 1, lateFrom);
  const on = (from <= late.last ? keepDay(old, from) : null) ?? old;
  const won = on.n > late.n ? on : late;
  return { n: won.n, best: Math.max(a.best, b.best, won.n), last: late.last, forgiven: Math.max(a.forgiven, b.forgiven, won.forgiven) };
}

const datedAhead = (s: Streak, day: number): boolean => dated(s, day) !== s;

export function joinStreaks(a: Streak, b: Streak, day: number): Streak {
  const joined = mergeStreaks(a, b);
  // with both dated ahead, the clock of this device is the likelier one to be wrong
  if (datedAhead(a, day) === datedAhead(b, day)) return joined;
  const sure = datedAhead(a, day) ? b : a;
  return sure.n > joined.n && streakOn(sure, day) ? { ...sure, best: joined.best } : joined;
}

export function viewStreak(was: Streak, day: number): StreakView {
  const s = dated(was, day);
  const n = streakOn(s, day);
  const kept = s.last >= day;
  const pending = n > 0 && s.last === day - 2;
  return {
    n,
    best: s.best,
    kept,
    forgiven: pending || (n > 0 && s.forgiven === day - 1),
    spare: !pending && forgives(s, kept ? day + 1 : day),
  };
}

const days = (n: number): string => `${n} day${n === 1 ? "" : "s"}`;

export const streakTag = (v: StreakView): string => (v.n ? `streak ${v.n}${v.forgiven ? ", yesterday forgiven" : ""}` : "");

export const streakResult = (v: StreakView): string => (v.kept ? `Daily streak: ${days(v.n)}.${v.forgiven ? " Yesterday was forgiven." : ""}` : "");

export function streakRule(v: StreakView, run: boolean): string {
  const what = run ? "All three or the Run of the day" : "All three";
  if (!v.n) return `${what} will start a streak. One missed day a week is forgiven.`;
  if (!v.kept && v.forgiven) return `Yesterday is forgiven. ${what} today will keep your streak.`;
  const week = v.spare ? "One missed day a week is forgiven." : "This week's missed day is used: miss another and it starts again.";
  if (v.kept) return `Your streak is safe for today. ${week}`;
  return `${what} will keep your streak going. ${week}`;
}

function readOld(): Streak {
  try {
    return oldStreak(JSON.parse(localStorage.getItem(OLD_KEY) ?? "null"));
  } catch {
    return freshStreak();
  }
}

export interface Credit {
  n: number;
  forgave: boolean;
}

export class StreakStore {
  private all: Record<string, Streak>;
  saved = true;

  constructor(ids: readonly string[], old = readOld()) {
    const had = this.read();
    this.all = had ?? {};
    if (had) return;
    if (old.n || old.best) for (const id of ids) this.all[id] = { ...old };
    this.write();
  }

  private read(): Record<string, Streak> | null {
    try {
      const j: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
      if (!j || typeof j !== "object") return null;
      return Object.fromEntries(Object.entries(j).map(([id, s]) => [id, cleanStreak(s)]));
    } catch {
      return null;
    }
  }

  private write(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.all));
      this.saved = true;
    } catch (e) {
      this.saved = false;
      console.warn("[daily] could not save the streak", e);
    }
  }

  private put(id: string, s: Streak): void {
    // another tab may have saved another character's streak since this one read the list
    this.all = { ...this.all, ...this.read(), [id]: s };
    this.write();
  }

  peek(id: string): Streak | undefined {
    return this.all[id];
  }

  view(id: string, day: number): StreakView {
    return viewStreak(this.all[id] ?? freshStreak(), day);
  }

  keep(id: string, day: number, today = day): Streak | null {
    if (this.all[id] && !keepDay(dated(this.all[id], today), day)) return null;
    const next = keepDay(dated(this.read()?.[id] ?? this.all[id] ?? freshStreak(), today), day);
    if (next) this.put(id, next);
    else this.all = { ...this.all, ...this.read() };
    return next;
  }

  credit(id: string, today: number, threeDone: boolean, ran: (id: string, day: number) => boolean): Credit[] {
    const out: Credit[] = [];
    for (const day of [today - 1, today]) {
      const s = ran(id, day) || (threeDone && day === today) ? this.keep(id, day, today) : null;
      if (s) out.push({ n: s.n, forgave: s.forgiven === day - 1 });
    }
    return out;
  }

  adopt(id: string, x: unknown, day: number): void {
    const s = cleanStreak(x);
    const had = this.read()?.[id] ?? this.all[id];
    this.put(id, had ? joinStreaks(had, s, day) : s);
  }
}
