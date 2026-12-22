import type { DayReply } from "./proto";

export interface Mine {
  who: string;
  day: number;
  id: string;
  score: number;
  note: string;
  unsent?: { time: number; run: string };
  refused?: string;
  table?: { n: number; place: number; rows: DayReply["rows"] };
}

export type Answer = (Partial<DayReply> & { status?: number; error?: string }) | null;

export const KEY = "levisim.dayrun.v1";
const REFUSED = [400, 409, 413];
const NO_ROUTE = [403, 404, 405];

export const RETRY_MIN_MS = 30_000;
export const RETRY_MAX_MS = 30 * 60_000;

export const readable = (r: Answer): r is DayReply & { status: number } =>
  r?.status === 200 && typeof r.day === "number" && typeof r.id === "string" && typeof r.n === "number" && Array.isArray(r.rows) && Array.isArray(r.ghosts);

export type Sent = { mine: Mine; retry: "no" | "later" | "never" };

export function settle(m: Mine, r: Answer): Sent {
  if (readable(r)) return r.me ? { mine: merged(m, r), retry: "no" } : { mine: m, retry: "later" };
  const status = r?.status ?? 0;
  if (REFUSED.includes(status)) {
    const { unsent: _, ...rest } = m;
    return { mine: { ...rest, refused: r?.error || "The scorekeeper did not take it." }, retry: "no" };
  }
  return { mine: m, retry: NO_ROUTE.includes(status) ? "never" : "later" };
}

export function merged(had: Mine, r: DayReply): Mine {
  const me = r.me!;
  return {
    who: had.who,
    day: r.day,
    id: r.id,
    score: me.score,
    note: Math.abs(had.score - me.score) < 0.02 ? had.note : "",
    table: { n: r.n, rows: r.rows, place: me.place },
  };
}

const keyOf = (who: string, day: number): string => `${who}|${day}`;

function read(): Record<string, Mine> {
  const out: Record<string, Mine> = {};
  try {
    const j = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, Partial<Mine> | null> | null;
    for (const [k, m] of Object.entries(j ?? {}))
      if (m && typeof m.who === "string" && typeof m.day === "number" && typeof m.id === "string" && typeof m.score === "number")
        out[k] = { ...m, note: String(m.note ?? "") } as Mine;
  } catch {}
  return out;
}

export class DayStore {
  private all = read();

  of(who: string, day: number): Mine | null {
    return this.all[keyOf(who, day)] ?? null;
  }

  // a run dated tomorrow comes from a device whose clock is fast: the server would refuse it today
  unsent(day: number): Mine | null {
    for (const k in this.all) if (this.all[k].unsent && this.all[k].day >= day - 1 && this.all[k].day <= day) return this.all[k];
    return null;
  }

  sync(): void {
    this.all = { ...this.all, ...read() };
  }

  putFirst(m: Mine): boolean {
    this.sync();
    if (this.of(m.who, m.day)?.id === m.id) return false;
    this.put(m);
    return true;
  }

  put(m: Mine): void {
    // another tab may have saved a run since this one read the list
    this.all = { ...this.all, ...read(), [keyOf(m.who, m.day)]: m };
    for (const [k, x] of Object.entries(this.all)) if (x.day < m.day - 1) delete this.all[k];
    try {
      localStorage.setItem(KEY, JSON.stringify(this.all));
    } catch (e) {
      console.warn("dayrun: could not save", e);
    }
  }
}
