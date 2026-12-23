import type { CharAch } from "../achievements/engine";
import { freshChar, cleanChar } from "../achievements/engine";
import type { DailyGen, Pick } from "./gen";
import { TPL_BY_ID, type Tier, type Tpl } from "./templates";

export interface DailyOwed {
  why: string;
  money: number;
}

export interface DayRec {
  day: number;
  picks: Pick[];
  bonus: Pick | null;
  done: boolean[];
  bonusDone: boolean;
  all: boolean;
  told: boolean;
}

export interface DayPart {
  top: number;
  cur: DayRec | null;
  ach: CharAch;
}

export interface DailyData extends DayPart {
  v: 1;
  /** The last days before this one, for a tab that is still in one of them. */
  earlier: DayPart[];
  /** Days that tabs with a clock ahead of this one have begun. */
  later: DayPart[];
  hist: number[];
  owed: DailyOwed[];
}

export const freshData = (): DailyData => ({ v: 1, top: 0, cur: null, ach: freshChar(), earlier: [], later: [], hist: [], owed: [] });

function cleanDay(x: unknown): DayPart {
  const d = (x && typeof x === "object" ? x : {}) as Partial<DayPart>;
  const c = d.cur;
  const picks = (l: unknown): boolean => Array.isArray(l) && l.every((p) => p && typeof p === "object");
  const cur = c && typeof c === "object" && Number.isFinite(c.day) && picks(c.picks) && Array.isArray(c.done) ? c : null;
  return { top: typeof d.top === "number" && Number.isFinite(d.top) ? d.top : 0, cur, ach: cleanChar(d.ach) };
}

const cleanDays = (x: unknown): DayPart[] => (Array.isArray(x) ? x.map(cleanDay).filter((p) => p.cur) : []);

export function cleanData(x: unknown): DailyData {
  const d = (x && typeof x === "object" ? x : {}) as Partial<DailyData>;
  const f = freshData();
  return {
    v: 1,
    ...cleanDay(d),
    earlier: cleanDays(d.earlier),
    later: cleanDays(d.later),
    hist: Array.isArray(d.hist) ? d.hist.filter((n) => typeof n === "number").slice(-60) : [],
    owed: Array.isArray(d.owed) ? d.owed.filter((o) => o && typeof o.why === "string") : f.owed,
  };
}

export const DAYS_KEPT = 5;

/** The current day as a record of its own. The counts are emptied in place: the counting engine holds on to them. */
export function takeDay(d: DailyData): DayPart {
  const { top, cur, ach } = d;
  const part = { top, cur, ach: { ...ach, m: { ...ach.m }, s: { ...ach.s } } };
  for (const counts of [ach.m, ach.s]) for (const k of Object.keys(counts)) delete counts[k];
  return part;
}

export function rewardOf(tier: Tier): { money: number } {
  return { money: { easy: 40, medium: 50, spicy: 55, bonus: 45 }[tier] };
}
export const allReward = (): Omit<DailyOwed, "why"> => ({ money: 120 });
export function milestoneOf(streak: number): Omit<DailyOwed, "why"> | null {
  const m = streak === 3 ? 0 : streak === 7 ? 1 : streak === 14 ? 2 : streak >= 30 && streak % 30 === 0 ? 3 : -1;
  return m < 0 ? null : { money: [100, 200, 300, 500][m] };
}

export type DailyEvent =
  | { e: "done"; i: number; tpl: Tpl; pick: Pick; owed: DailyOwed }
  | { e: "bonus"; tpl: Tpl; pick: Pick; owed: DailyOwed }
  | { e: "all"; owed: DailyOwed };

export class DailyBook {
  constructor(
    public d: DailyData,
    private gen: DailyGen,
  ) {}

  roll(day: number): boolean {
    const d = this.d;
    if (!Number.isFinite(day)) return false;
    if (d.cur && day <= d.cur.day) return false;
    if (day < d.top) return false;
    const left = takeDay(d);
    if (left.cur) d.earlier = [...d.earlier, left].slice(-DAYS_KEPT);
    d.top = day;
    const plan = this.gen.plan(day);
    d.cur = {
      day,
      picks: plan.picks.map((p) => ({ ...p })),
      bonus: plan.bonus ? { ...plan.bonus } : null,
      done: plan.picks.map(() => false),
      bonusDone: false,
      all: false,
      told: false,
    };
    return true;
  }

  val(k: string): number {
    const s = this.d.ach.s[k];
    return s ? s.length : (this.d.ach.m[k] ?? 0);
  }
  progress(p: Pick): number {
    const t = TPL_BY_ID.get(p.id);
    if (!t) return 0;
    let v = 0;
    for (const k of t.m) v += this.val(k);
    return v;
  }

  /** Whether the next check would find something newly done. */
  due(): boolean {
    const c = this.d.cur;
    if (!c) return false;
    const reached = (p: Pick): boolean => TPL_BY_ID.has(p.id) && this.progress(p) >= p.n;
    return c.picks.some((p, i) => !c.done[i] && reached(p)) || (!!c.bonus && !c.bonusDone && reached(c.bonus));
  }

  check(): DailyEvent[] {
    const c = this.d.cur;
    if (!c) return [];
    const out: DailyEvent[] = [];
    c.picks.forEach((p, i) => {
      const t = TPL_BY_ID.get(p.id);
      if (c.done[i] || !t || this.progress(p) < p.n) return;
      c.done[i] = true;
      const owed: DailyOwed = { why: t.name, ...rewardOf(t.tier) };
      this.d.owed.push(owed);
      out.push({ e: "done", i, tpl: t, pick: p, owed: { ...owed } });
    });
    const b = c.bonus && TPL_BY_ID.get(c.bonus.id);
    if (c.bonus && b && !c.bonusDone && this.progress(c.bonus) >= c.bonus.n) {
      c.bonusDone = true;
      const owed: DailyOwed = { why: b.name, ...rewardOf("bonus") };
      this.d.owed.push(owed);
      out.push({ e: "bonus", tpl: b, pick: c.bonus, owed: { ...owed } });
    }
    if (!c.all && c.picks.length && c.done.every(Boolean)) {
      c.all = true;
      const d = this.d;
      if (!d.hist.includes(c.day)) {
        d.hist = [...d.hist, c.day].slice(-60);
        const owed: DailyOwed = { why: "All three", ...allReward() };
        d.owed.push(owed);
        out.push({ e: "all", owed: { ...owed } });
      }
    }
    return out;
  }

  milestone(streak: number): DailyOwed | null {
    const ms = milestoneOf(streak);
    if (!ms) return null;
    const owed: DailyOwed = { why: `${streak}-day streak`, ...ms };
    this.d.owed.push(owed);
    return { ...owed };
  }

  pay(host: { money: (n: number) => void }): { money: number } {
    let money = 0;
    for (const o of this.d.owed) {
      if (o.money <= 0) continue;
      host.money(o.money);
      money += o.money;
    }
    this.d.owed = [];
    return { money };
  }
}
