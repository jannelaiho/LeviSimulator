/**
 * (daily) Which challenges a day has. Deterministic: the same build gives everybody the same three (plus the bonus)
 * on the same Helsinki date, with no network. Pure, no DOM.
 *
 * The days form one chain from EPOCH, each day seeded from its number:
 *   - one easy, one medium, one spicy, and a multiplayer bonus;
 *   - nothing that was on yesterday's list (template ids, whatever the parameter);
 *   - the three are of three different kinds (no "ride lifts" + "fall off a lift" day);
 *   - templates that have not been on for a while weigh more (days since last use, squared, capped), so the whole
 *     pool comes round and nothing waits for months.
 * If a feature switch leaves a tier too small for a rule, the rule gives way (kinds first, then yesterday).
 */
import type { Flags, Tier, Tpl } from "./templates";
import { poolOf } from "./templates";

export interface Pick {
  id: string;
  /** the target */
  n: number;
}
export interface DayPlan {
  day: number;
  /** easy, medium, spicy */
  picks: Pick[];
  /** multiplayer-only, optional */
  bonus: Pick | null;
}

/** first day of the chain (2026-01-01); a day before it is drawn on its own */
export const EPOCH = Math.round(Date.UTC(2026, 0, 1) / 86_400_000);
const CAP = 40;

function rngOf(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const seedOf = (d: number) => Math.imul(d ^ 0x5bd1e995, 0x27d4eb2d) ^ 0x1e7151;

export class DailyGen {
  readonly pool: Tpl[];
  private byTier: Record<Tier, Tpl[]>;
  private plans = new Map<number, DayPlan>();
  /** chain state after the last computed day */
  private last = EPOCH - 1;
  private used = new Map<string, number>();

  constructor(flags: Flags) {
    this.pool = poolOf(flags);
    this.byTier = { easy: [], medium: [], spicy: [], bonus: [] };
    for (const t of this.pool) this.byTier[t.tier].push(t);
  }

  plan(day: number): DayPlan {
    if (day < EPOCH) return this.draw(day, null, new Map());
    const have = this.plans.get(day);
    if (have) return have;
    while (this.last < day) {
      const d = this.last + 1;
      const p = this.draw(d, this.plans.get(d - 1) ?? null, this.used);
      this.plans.set(d, p);
      for (const k of [...p.picks, ...(p.bonus ? [p.bonus] : [])]) this.used.set(k.id, d);
      this.last = d;
    }
    return this.plans.get(day)!;
  }

  private draw(day: number, prev: DayPlan | null, used: Map<string, number>): DayPlan {
    const rng = rngOf(seedOf(day));
    const yest = new Set(prev ? [...prev.picks, ...(prev.bonus ? [prev.bonus] : [])].map((p) => p.id) : []);
    const kinds = new Set<string>();
    const one = (tier: Tier): Pick | null => {
      const all = this.byTier[tier];
      let cand = all.filter((t) => !yest.has(t.id) && !kinds.has(t.kind));
      if (!cand.length) cand = all.filter((t) => !yest.has(t.id));
      if (!cand.length) cand = all;
      if (!cand.length) return null;
      const w = cand.map((t) => {
        const ago = used.has(t.id) ? Math.min(CAP, day - used.get(t.id)!) : CAP;
        return Math.max(1, ago) ** 2;
      });
      let v = rng() * w.reduce((a, b) => a + b, 0);
      let i = 0;
      while (i < cand.length - 1 && (v -= w[i]) >= 0) i++;
      const t = cand[i];
      kinds.add(t.kind);
      return { id: t.id, n: t.n[Math.floor(rng() * t.n.length) % t.n.length] };
    };
    const picks = (["easy", "medium", "spicy"] as Tier[]).map(one).filter((p): p is Pick => !!p);
    return { day, picks, bonus: one("bonus") };
  }
}
