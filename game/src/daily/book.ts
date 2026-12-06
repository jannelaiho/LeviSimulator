/**
 * (daily) The daily-challenge book of this browser: which day it is, what has been done, the streak, rewards still
 * owed. Pure TS (no DOM, no localStorage: ./index.ts loads and saves the plain data), so a Node test drives it.
 *
 * Per device, not per character: the three are the browser's, whoever plays. Progress made with any character adds
 * up, a challenge pays once, and the reward goes to whoever is playing when it completes. Switching slots therefore
 * can't farm a second set, and a friend sharing the laptop shares the streak (it is one person's game in practice).
 *
 * Clock guards (a local save; nothing heavier is sensible): the day only moves forward (`top` = the highest day seen;
 * a clock set back keeps today's list, it never re-opens an old day), a day's rewards are paid from the record of that
 * day only, and the streak counts calendar days with all three done (`lastAll`). Setting the clock forward just
 * starts a new day early; it still has to be played.
 */
import type { CharAch } from "../achievements/engine";
import { freshChar, cleanChar } from "../achievements/engine";
import type { DailyGen, Pick } from "./gen";
import { TPL_BY_ID, type Tier, type Tpl } from "./templates";

/** a reward still to hand over (packs wait while the bag is full) */
export interface DailyOwed {
  why: string;
  packs: number;
  money: number;
  /** a pity bump for the receiving character's next card: r = rare+, e = epic+, l = legendary, f = special finish */
  pity: "" | "r" | "e" | "l" | "f";
}

export interface DayRec {
  day: number;
  picks: Pick[];
  bonus: Pick | null;
  done: boolean[];
  bonusDone: boolean;
  all: boolean;
  /** the "today's three are up" line was shown */
  told: boolean;
}

export interface DailyData {
  v: 1;
  /** the highest day seen (clock guard) */
  top: number;
  cur: DayRec | null;
  /** today's metrics (the engine's record; emptied at each new day) */
  ach: CharAch;
  streak: number;
  best: number;
  /** last day with all three done */
  lastAll: number;
  /** days with all three done (the last 60) */
  hist: number[];
  owed: DailyOwed[];
  /** character id -> bufo packs opened, last seen (packs_opened is counted as a delta of this) */
  opened: Record<string, number>;
}

export const freshData = (): DailyData => ({ v: 1, top: 0, cur: null, ach: freshChar(), streak: 0, best: 0, lastAll: -1, hist: [], owed: [], opened: {} });

export function cleanData(x: unknown): DailyData {
  const d = (x && typeof x === "object" ? x : {}) as Partial<DailyData>;
  const f = freshData();
  const num = (v: unknown, def: number) => (typeof v === "number" && Number.isFinite(v) ? v : def);
  const cur = d.cur && typeof d.cur === "object" && Array.isArray(d.cur.picks) && Array.isArray(d.cur.done) ? d.cur : null;
  return {
    v: 1,
    top: num(d.top, 0),
    cur,
    ach: cleanChar(d.ach),
    streak: num(d.streak, 0),
    best: num(d.best, 0),
    lastAll: num(d.lastAll, -1),
    hist: Array.isArray(d.hist) ? d.hist.filter((n) => typeof n === "number").slice(-60) : [],
    owed: Array.isArray(d.owed) ? d.owed.filter((o) => o && typeof o.why === "string") : f.owed,
    opened: d.opened && typeof d.opened === "object" ? d.opened : {},
  };
}

/** what a tier pays (cards on: a pack and a little money; cards off: money only) */
export function rewardOf(tier: Tier, cards: boolean): { packs: number; money: number } {
  const money = { easy: 15, medium: 25, spicy: 30, bonus: 20 }[tier];
  return cards ? { packs: 1, money } : { packs: 0, money: money + 25 };
}
/** all three done */
export const allReward = (cards: boolean): Omit<DailyOwed, "why"> => (cards ? { packs: 1, money: 50, pity: "r" } : { packs: 0, money: 120, pity: "" });
/** streak milestones: 3, 7, 14, 30 and every 30 days after */
export function milestoneOf(streak: number, cards: boolean): Omit<DailyOwed, "why"> | null {
  const m = streak === 3 ? 0 : streak === 7 ? 1 : streak === 14 ? 2 : streak >= 30 && streak % 30 === 0 ? 3 : -1;
  if (m < 0) return null;
  if (!cards) return { packs: 0, money: [100, 200, 300, 500][m], pity: "" };
  return [
    { packs: 2, money: 0, pity: "" as const },
    { packs: 2, money: 0, pity: "f" as const },
    { packs: 3, money: 0, pity: "e" as const },
    { packs: 5, money: 0, pity: "l" as const },
  ][m];
}
export const PITY_TEXT = {
  r: "next card rare or better",
  e: "next card epic or better",
  l: "next card legendary",
  f: "next card with a special finish",
  "": "",
};

export type DailyEvent =
  | { e: "done"; i: number; tpl: Tpl; pick: Pick; owed: DailyOwed }
  | { e: "bonus"; tpl: Tpl; pick: Pick; owed: DailyOwed }
  | { e: "all"; streak: number; owed: DailyOwed; milestone: DailyOwed | null };

export class DailyBook {
  constructor(
    public d: DailyData,
    private gen: DailyGen,
    public cards: boolean,
  ) {}

  /** today, as the book sees it (never before `top`) */
  get today(): number {
    return this.d.cur?.day ?? this.d.top;
  }

  /** the streak as it stands today (a missed day shows 0 before the next completion resets it) */
  streakNow(day = this.today): number {
    return this.d.lastAll >= day - 1 ? this.d.streak : 0;
  }

  /**
   * Move to `day` (from the clock). Returns true when a new day began. A day before `top` (clock set back) keeps
   * the current one.
   */
  roll(day: number): boolean {
    const d = this.d;
    if (!Number.isFinite(day)) return false;
    if (d.cur && day <= d.cur.day) return false;
    if (day < d.top) return false;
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
    // a new day counts from zero (the engine's record is emptied in place: the engine holds it)
    for (const k of Object.keys(d.ach.m)) delete d.ach.m[k];
    for (const k of Object.keys(d.ach.s)) delete d.ach.s[k];
    if (d.lastAll < day - 1) d.streak = 0;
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

  /** check today's list against the metrics; returns what just completed (rewards are queued in `owed`) */
  check(): DailyEvent[] {
    const c = this.d.cur;
    if (!c) return [];
    const out: DailyEvent[] = [];
    c.picks.forEach((p, i) => {
      const t = TPL_BY_ID.get(p.id);
      if (c.done[i] || !t || this.progress(p) < p.n) return;
      c.done[i] = true;
      const owed: DailyOwed = { why: t.name, ...rewardOf(t.tier, this.cards), pity: "" };
      this.d.owed.push(owed);
      out.push({ e: "done", i, tpl: t, pick: p, owed: { ...owed } }); // a copy: pay() empties the queued one
    });
    const b = c.bonus && TPL_BY_ID.get(c.bonus.id);
    if (c.bonus && b && !c.bonusDone && this.progress(c.bonus) >= c.bonus.n) {
      c.bonusDone = true;
      const owed: DailyOwed = { why: b.name, ...rewardOf("bonus", this.cards), pity: "" };
      this.d.owed.push(owed);
      out.push({ e: "bonus", tpl: b, pick: c.bonus, owed: { ...owed } });
    }
    if (!c.all && c.picks.length && c.done.every(Boolean)) {
      c.all = true;
      const d = this.d;
      if (!d.hist.includes(c.day)) {
        d.streak = d.lastAll === c.day - 1 ? d.streak + 1 : 1;
        d.lastAll = c.day;
        d.best = Math.max(d.best, d.streak);
        d.hist = [...d.hist, c.day].slice(-60);
        const owed: DailyOwed = { why: "All three", ...allReward(this.cards) };
        d.owed.push(owed);
        const ms = milestoneOf(d.streak, this.cards);
        const milestone = ms ? { why: `${d.streak}-day streak`, ...ms } : null;
        if (milestone) d.owed.push(milestone);
        out.push({ e: "all", streak: d.streak, owed: { ...owed }, milestone: milestone && { ...milestone } });
      }
    }
    return out;
  }

  /**
   * Hand over what fits. host.packs(n) returns how many packs fit (MAX_PACKS); pity(kind) bumps the receiving
   * character's next card. Returns what was handed over.
   */
  pay(host: { packs: (n: number) => number; money: (n: number) => void; pity: (k: "r" | "e" | "l" | "f") => void }): {
    packs: number;
    money: number;
    waiting: number;
  } {
    const got = { packs: 0, money: 0, waiting: 0 };
    for (const o of [...this.d.owed]) {
      if (o.money > 0) {
        host.money(o.money);
        got.money += o.money;
        o.money = 0;
      }
      if (o.pity) {
        host.pity(o.pity);
        o.pity = "";
      }
      if (o.packs > 0) {
        const n = Math.max(0, Math.min(o.packs, Math.floor(host.packs(o.packs))));
        o.packs -= n;
        got.packs += n;
      }
      if (!o.packs) this.d.owed.splice(this.d.owed.indexOf(o), 1);
    }
    for (const o of this.d.owed) got.waiting += o.packs;
    return got;
  }

  /** packs still waiting for room in the bag */
  waiting(): number {
    return this.d.owed.reduce((a, o) => a + o.packs, 0);
  }
}
