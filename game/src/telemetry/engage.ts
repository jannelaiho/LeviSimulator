export const STEPS = ["ski", "lift", "inside", "drink", "drive", "crash", "min5", "min15"] as const;
export type Step = (typeof STEPS)[number];

export const COHORTS = ["new", "d0", "d1", "d2", "d7"] as const;
export type Cohort = (typeof COHORTS)[number];

export const DEEDS = ["dayrun", "daycopy"] as const;

export const EVENT_KEYS: readonly string[] = [...COHORTS.map((c) => `v:${c}`), ...STEPS.map((s) => `s:${s}`), ...DEEDS.map((d) => `d:${d}`)];
export const EVENT_MAX = 4;

export interface EngageData {
  first: string;
  last: string;
  steps: string[];
  uid: string;
}

export const UID_RE = /^[0-9a-f]{32}$/;

const DAY_MS = 86_400_000;
const dayNum = (ymd: string): number => Date.parse(ymd + "T00:00:00Z") / DAY_MS;

export function cohortOf(first: string | null, today: string): Cohort {
  if (!first) return "new";
  const d = Math.round(dayNum(today) - dayNum(first));
  if (!(d > 0)) return "d0";
  return d === 1 ? "d1" : d < 7 ? "d2" : "d7";
}

export function visitEvent(data: EngageData, stored: boolean, today: string): string | null {
  if (stored && data.last === today) return null;
  const ev = `v:${cohortOf(stored ? data.first : null, today)}`;
  data.last = today;
  return ev;
}

export function cleanData(v: unknown, today: string): EngageData {
  const o = (v && typeof v === "object" ? v : {}) as Partial<EngageData>;
  const first = typeof o.first === "string" && /^\d{4}-\d{2}-\d{2}$/.test(o.first) && Number.isFinite(dayNum(o.first)) ? o.first : today;
  const ymdOk = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(dayNum(v));
  const last = ymdOk(o.last) ? o.last : "";
  const steps = Array.isArray(o.steps) ? o.steps.filter((s): s is string => (STEPS as readonly string[]).includes(s as string)) : [];
  const uid = typeof o.uid === "string" && UID_RE.test(o.uid) ? o.uid : "";
  return { first, last, steps: [...new Set(steps)], uid };
}

export function parseEvents(body: unknown): string[] {
  const e = (body as { e?: unknown } | null)?.e;
  if (!Array.isArray(e)) return [];
  return [...new Set(e.filter((k): k is string => typeof k === "string" && EVENT_KEYS.includes(k)))].slice(0, EVENT_MAX);
}

export function parseUid(body: unknown): string | null {
  const u = (body as { u?: unknown } | null)?.u;
  if (typeof u !== "string" || !UID_RE.test(u)) return null;
  return parseEvents(body).some((k) => k.startsWith("v:")) ? u : null;
}

export interface Progress {
  skied: number;
  lift: boolean;
  inside: boolean;
  drinks: number;
  drive: boolean;
  crashed: boolean;
  played: number;
}

const SKI_M = 50;

export function newSteps(data: EngageData, p: Progress): Step[] {
  const out: Step[] = [];
  const hit = (s: Step, ok: boolean): void => {
    if (ok && !data.steps.includes(s)) {
      data.steps.push(s);
      out.push(s);
    }
  };
  hit("ski", p.skied >= SKI_M);
  hit("lift", p.lift);
  hit("inside", p.inside);
  hit("drink", p.drinks > 0);
  hit("drive", p.drive);
  hit("crash", p.crashed);
  hit("min5", p.played >= 300);
  hit("min15", p.played >= 900);
  return out;
}
