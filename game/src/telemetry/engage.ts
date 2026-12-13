/**
 * Anonymous engagement counters: which first steps a browser reaches and how long after its first visit it returns.
 * The browser keeps its own first-visit day and the steps it has reached in localStorage and sends only fixed event
 * names (below) to POST /api/ev, which adds them to the owner stats ledger (worker/stats.ts). No name, address or
 * timestamp is sent. The visit event also carries a random per-browser id: the worker hashes it into a unique-player
 * sketch (worker/statsAgg.ts) and keeps neither the id nor its hash, so a counter can't be tied to a person.
 * Plain TS with no DOM: the Node test loads it.
 */

/** first-time milestones, each counted once per browser */
export const STEPS = ["ski", "lift", "inside", "drink", "drive", "crash", "min5", "min15"] as const;
export type Step = (typeof STEPS)[number];

/** visit cohorts, one counted per page load */
export const COHORTS = ["new", "d0", "d1", "d2", "d7"] as const;
export type Cohort = (typeof COHORTS)[number];

export const EVENT_KEYS: readonly string[] = [...COHORTS.map((c) => `v:${c}`), ...STEPS.map((s) => `s:${s}`)];
export const EVENT_MAX = 4;

export interface EngageData {
  /** first visit, local date YYYY-MM-DD */
  first: string;
  /** the last day a visit was counted, so reloads and extra tabs count once a day */
  last: string;
  steps: string[];
  /** random 128-bit browser id (32 hex), only ever sent with the visit event; "" until made */
  uid: string;
}

export const UID_RE = /^[0-9a-f]{32}$/;

const DAY_MS = 86_400_000;
const dayNum = (ymd: string): number => Date.parse(ymd + "T00:00:00Z") / DAY_MS;

/** which cohort a page load belongs to. `fresh` = nothing stored yet. */
export function cohortOf(first: string | null, today: string): Cohort {
  if (!first) return "new";
  const d = Math.round(dayNum(today) - dayNum(first));
  if (!(d > 0)) return "d0";
  return d === 1 ? "d1" : d < 7 ? "d2" : "d7";
}

/** the visit event for this page load, or null when today's visit was already counted (records it) */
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

/** worker side: keep only known event names, at most EVENT_MAX of them */
export function parseEvents(body: unknown): string[] {
  const e = (body as { e?: unknown } | null)?.e;
  if (!Array.isArray(e)) return [];
  return [...new Set(e.filter((k): k is string => typeof k === "string" && EVENT_KEYS.includes(k)))].slice(0, EVENT_MAX);
}

/** worker side: the browser id of a visit request, or null when absent, malformed or sent without a visit event */
export function parseUid(body: unknown): string | null {
  const u = (body as { u?: unknown } | null)?.u;
  if (typeof u !== "string" || !UID_RE.test(u)) return null;
  return parseEvents(body).some((k) => k.startsWith("v:")) ? u : null;
}

/** What the player has done so far this page load; one object reused by the caller. */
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

/** the steps `p` has reached that `data` has not recorded yet; records them */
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
